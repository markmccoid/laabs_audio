internal import ExpoModulesCore
import Foundation

/// Downloads book files in a background URLSession, so they carry on while the
/// app is suspended and even after iOS has ended it. Each task carries its own
/// destination, which means a finished file reaches its place without JavaScript.
class BookDownloader: Module {
  func definition() -> ModuleDefinition {
    Name("BookDownloader")

    Events("onProgress")

    OnCreate {
      BookDownloadSession.shared.setProgressListener(owner: self) { [weak self] path, received, total in
        self?.sendEvent("onProgress", ["path": path, "receivedBytes": received, "totalBytes": total])
      }
    }

    OnDestroy {
      BookDownloadSession.shared.removeProgressListener(owner: self)
    }

    /// Resolves with the HTTP status, or null when cancelled. Joins the transfer
    /// already running for `path`, if there is one.
    AsyncFunction("download") { (request: BookDownloadRequest, promise: Promise) in
      guard let url = URL(string: request.url) else {
        promise.reject("ERR_URL", "Invalid download address")
        return
      }
      var urlRequest = URLRequest(url: url)
      request.headers.forEach { urlRequest.setValue($0.value, forHTTPHeaderField: $0.key) }
      urlRequest.allowsCellularAccess = request.allowsCellular
      BookDownloadSession.shared.download(urlRequest, to: request.path) { outcome in
        switch outcome {
        case .finished(let status): promise.resolve(["status": status])
        case .cancelled: promise.resolve(nil)
        case .failed(let message): promise.reject("ERR_DOWNLOAD", message)
        }
      }
    }

    /// Resolves once the transfer has stopped and can no longer write its file.
    AsyncFunction("cancel") { (path: String, promise: Promise) in
      BookDownloadSession.shared.cancel(where: { $0 == path }) { promise.resolve(nil) }
    }

    /// Stop transfers left over from an earlier run that nobody wants any more.
    AsyncFunction("cancelOutside") { (directories: [String], promise: Promise) in
      BookDownloadSession.shared.cancel(
        where: { path in !directories.contains { path.hasPrefix($0 + "/") } }
      ) { promise.resolve(nil) }
    }

    /// JavaScript has handled everything it was woken for.
    Function("releaseBackgroundTime") {
      BookDownloadSession.shared.releaseBackgroundTime()
    }
  }
}

struct BookDownloadRequest: Record {
  @Field var url: String = ""
  @Field var headers: [String: String] = [:]
  /// Destination relative to Documents, whose absolute path changes between installs.
  @Field var path: String = ""
  @Field var allowsCellular: Bool = true
}

final class BookDownloadSession: NSObject, URLSessionDownloadDelegate {
  enum Outcome {
    case finished(status: Int)
    case cancelled
    case failed(String)
  }

  typealias ProgressListener = (_ path: String, _ received: Int64, _ total: Int64) -> Void

  static let shared = BookDownloadSession()
  static let identifier = "\(Bundle.main.bundleIdentifier ?? "laabs").book-downloads"

  private static let progressInterval: TimeInterval = 0.25
  /// iOS allows about 30 seconds after waking the app.
  private static let backgroundTimeLimit: TimeInterval = 25

  /// Everything below is only touched on this queue; URLSession calls back on it too.
  private let queue = DispatchQueue(label: "com.markmccoid.laabs-audio.book-downloads")
  private var session: URLSession!
  private var waiters: [Int: (Outcome) -> Void] = [:]
  private var moveErrors: [Int: String] = [:]
  private var stopCallbacks: [Int: [() -> Void]] = [:]
  private var lastProgressAt: [Int: Date] = [:]
  private var progressListener: ProgressListener?
  private weak var progressOwner: AnyObject?
  private var backgroundCompletion: (() -> Void)?
  private var hasDeliveredBackgroundEvents = false

  private override init() {
    super.init()
    let configuration = URLSessionConfiguration.background(withIdentifier: Self.identifier)
    configuration.sessionSendsLaunchEvents = true
    configuration.isDiscretionary = false
    configuration.httpMaximumConnectionsPerHost = 3
    // How long iOS keeps retrying a file by itself, for example without a connection.
    configuration.timeoutIntervalForResource = 24 * 60 * 60
    let operationQueue = OperationQueue()
    operationQueue.maxConcurrentOperationCount = 1
    operationQueue.underlyingQueue = queue
    session = URLSession(configuration: configuration, delegate: self, delegateQueue: operationQueue)
  }

  // MARK: - Called by the module

  func setProgressListener(owner: AnyObject, _ listener: @escaping ProgressListener) {
    queue.async {
      self.progressOwner = owner
      self.progressListener = listener
    }
  }

  func removeProgressListener(owner: AnyObject) {
    let ownerId = ObjectIdentifier(owner)
    queue.async {
      // After a reload the new module may already have taken over.
      if let current = self.progressOwner, ObjectIdentifier(current) != ownerId { return }
      self.progressOwner = nil
      self.progressListener = nil
    }
  }

  func download(_ request: URLRequest, to path: String, completion: @escaping (Outcome) -> Void) {
    withActiveTasks { tasks in
      let existing = tasks.first { $0.taskDescription == path }
      if let existing, existing.originalRequest?.allowsCellularAccess == request.allowsCellularAccess {
        self.waiters[existing.taskIdentifier] = completion
        return
      }
      existing?.cancel()
      let task = self.session.downloadTask(with: request)
      task.taskDescription = path
      // Playback shares this connection and matters more.
      task.priority = URLSessionTask.lowPriority
      self.waiters[task.taskIdentifier] = completion
      task.resume()
    }
  }

  func cancel(where matches: @escaping (String) -> Bool, completion: @escaping () -> Void) {
    withActiveTasks { tasks in
      let group = DispatchGroup()
      for task in tasks where matches(task.taskDescription ?? "") {
        group.enter()
        self.stopCallbacks[task.taskIdentifier, default: []].append { group.leave() }
        task.cancel()
      }
      group.notify(queue: self.queue, execute: completion)
    }
  }

  private func withActiveTasks(_ body: @escaping ([URLSessionTask]) -> Void) {
    session.getAllTasks { tasks in
      self.queue.async {
        body(tasks.filter { $0.state == .running || $0.state == .suspended })
      }
    }
  }

  // MARK: - Background wake-ups

  /// Called by the AppDelegate. Returns false for sessions that belong to someone else.
  @objc static func handleBackgroundEvents(
    identifier: String,
    completionHandler: @escaping () -> Void
  ) -> Bool {
    guard identifier == Self.identifier else { return false }
    shared.queue.async {
      shared.finishBackgroundWork()
      shared.backgroundCompletion = completionHandler
      shared.hasDeliveredBackgroundEvents = false
      shared.queue.asyncAfter(deadline: .now() + backgroundTimeLimit) { shared.finishBackgroundWork() }
    }
    return true
  }

  func releaseBackgroundTime() {
    queue.async {
      if self.hasDeliveredBackgroundEvents { self.finishBackgroundWork() }
    }
  }

  private func finishBackgroundWork() {
    guard let completion = backgroundCompletion else { return }
    backgroundCompletion = nil
    DispatchQueue.main.async(execute: completion)
  }

  func urlSessionDidFinishEvents(forBackgroundURLSession session: URLSession) {
    hasDeliveredBackgroundEvents = true
    // Without JavaScript there is nothing more to do: the files are in place.
    if progressListener == nil { finishBackgroundWork() }
  }

  // MARK: - URLSessionDownloadDelegate

  func urlSession(
    _ session: URLSession,
    downloadTask: URLSessionDownloadTask,
    didWriteData bytesWritten: Int64,
    totalBytesWritten: Int64,
    totalBytesExpectedToWrite: Int64
  ) {
    guard let listener = progressListener, let path = downloadTask.taskDescription else { return }
    let now = Date()
    if let last = lastProgressAt[downloadTask.taskIdentifier],
      now.timeIntervalSince(last) < Self.progressInterval { return }
    lastProgressAt[downloadTask.taskIdentifier] = now
    listener(path, totalBytesWritten, totalBytesExpectedToWrite)
  }

  func urlSession(
    _ session: URLSession,
    downloadTask: URLSessionDownloadTask,
    didFinishDownloadingTo location: URL
  ) {
    // An error page is not audio; leave it to be thrown away.
    guard let path = downloadTask.taskDescription, let status = Self.status(of: downloadTask),
      (200..<300).contains(status) else { return }
    do {
      let files = FileManager.default
      let documents = try files.url(
        for: .documentDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
      let destination = documents.appendingPathComponent(path)
      try files.createDirectory(
        at: destination.deletingLastPathComponent(), withIntermediateDirectories: true)
      if files.fileExists(atPath: destination.path) { try files.removeItem(at: destination) }
      try files.moveItem(at: location, to: destination)
    } catch {
      moveErrors[downloadTask.taskIdentifier] = error.localizedDescription
    }
  }

  func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
    let id = task.taskIdentifier
    lastProgressAt[id] = nil
    let moveError = moveErrors.removeValue(forKey: id)
    let outcome: Outcome
    if let error {
      outcome = (error as? URLError)?.code == .cancelled
        ? .cancelled : .failed(error.localizedDescription)
    } else if let moveError {
      outcome = .failed(moveError)
    } else if let status = Self.status(of: task) {
      outcome = .finished(status: status)
    } else {
      outcome = .failed("The server did not answer.")
    }
    waiters.removeValue(forKey: id)?(outcome)
    stopCallbacks.removeValue(forKey: id)?.forEach { $0() }
  }

  private static func status(of task: URLSessionTask) -> Int? {
    (task.response as? HTTPURLResponse)?.statusCode
  }
}
