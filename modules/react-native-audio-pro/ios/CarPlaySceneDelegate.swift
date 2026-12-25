import CarPlay
import Foundation
import UIKit
import os.log

////////////////////////////////////////////////////////////
// MARK: - CarPlay debug logging
//
// os_log, NOT NSLog: NSLog output does not relay through the device syslog
// service (idevicesyslog / Console streaming) on current iOS, which made
// hardware captures look like the native code wasn't running at all
// (2026-07-03). os_log at .default (Notice) level relays reliably.
////////////////////////////////////////////////////////////

let carPlayDebugOSLog = OSLog(subsystem: "laabs.carplay", category: "CarPlayDBG")

func carPlayDebugLog(_ message: String) {
	os_log("%{public}@", log: carPlayDebugOSLog, type: .default, message)
}

////////////////////////////////////////////////////////////
// MARK: - Notification bridge
//
// The scene delegate is instantiated by UIKit (from the Info.plist scene
// manifest) while AudioPro is instantiated by React Native, so the two sides
// never hold references to each other. NotificationCenter is the seam:
// the coordinator posts, the AudioPro emitter instance forwards to JS.
////////////////////////////////////////////////////////////

enum CarPlayNotification {
	static let connected = Notification.Name("AudioProCarPlayConnected")
	static let disconnected = Notification.Name("AudioProCarPlayDisconnected")
	static let itemSelected = Notification.Name("AudioProCarPlayItemSelected")
	static let chapterSelected = Notification.Name("AudioProCarPlayChapterSelected")
	static let rateSelected = Notification.Name("AudioProCarPlayRateSelected")
	static let itemIdKey = "id"
	static let bookKey = "book"
}

////////////////////////////////////////////////////////////
// MARK: - Payload models (parsed from the JS bridge)
////////////////////////////////////////////////////////////

struct CarPlayBook {
	let id: String
	let title: String
	let author: String?
	let detail: String?
	/// Time read/left line rendered under the cover in shelf image rows (iOS 26).
	let subtitle: String?
	let coverUrl: String?
	let isPlaying: Bool

	init?(_ dict: [String: Any]) {
		guard let id = dict["id"] as? String, !id.isEmpty else { return nil }
		self.id = id
		self.title = (dict["title"] as? String) ?? "Untitled"
		self.author = dict["author"] as? String
		self.detail = dict["detail"] as? String
		self.subtitle = dict["subtitle"] as? String
		self.coverUrl = dict["coverUrl"] as? String
		self.isPlaying = (dict["isPlaying"] as? Bool) ?? false
	}
}

struct CarPlayShelf {
	let id: String
	let title: String
	let books: [CarPlayBook]

	init?(_ dict: [String: Any]) {
		guard let id = dict["id"] as? String, !id.isEmpty else { return nil }
		self.id = id
		self.title = (dict["title"] as? String) ?? ""
		let rawBooks = (dict["books"] as? [[String: Any]]) ?? []
		self.books = rawBooks.compactMap { CarPlayBook($0) }
	}
}

struct CarPlayChapter {
	let id: Int
	let title: String
	let isCurrent: Bool

	init?(_ dict: [String: Any]) {
		guard let id = dict["id"] as? NSNumber else { return nil }
		self.id = id.intValue
		self.title = (dict["title"] as? String) ?? "Chapter"
		self.isCurrent = (dict["isCurrent"] as? Bool) ?? false
	}
}

struct CarPlayRateOption {
	let value: Double
	let label: String
	let isCurrent: Bool
	/// False for a rate set on the phone that isn't one of the car's choices.
	let isPreset: Bool

	init?(_ dict: [String: Any]) {
		guard let value = dict["value"] as? NSNumber else { return nil }
		self.value = value.doubleValue
		self.label = (dict["label"] as? String) ?? "\(value)×"
		self.isCurrent = (dict["isCurrent"] as? Bool) ?? false
		self.isPreset = (dict["isPreset"] as? Bool) ?? true
	}
}

////////////////////////////////////////////////////////////
// MARK: - Artwork loading
////////////////////////////////////////////////////////////

/// Loads and caches cover images (local file:// paths or remote URLs), resized
/// for CarPlay list cells. Main thread only; `onImageLoaded` fires there too.
///
/// Remote covers share a phone connection with the audio, so only a few load at
/// once and a failed one is retried: JS does not push unchanged shelves again.
final class CarPlayArtworkLoader {
	static let shared = CarPlayArtworkLoader()
	var onImageLoaded: (() -> Void)?

	private struct Request {
		let urlString: String
		let url: URL
		let maxSize: CGSize
		var attempt = 0
	}

	private let cache = NSCache<NSString, UIImage>()
	/// Queued, loading, or waiting to retry.
	private var requested = Set<String>()
	/// Refused by the server (missing cover, not authorized): not retried until reconnect.
	private var refused = Set<String>()
	private var queue: [Request] = []
	private var activeCount = 0
	private let maxConcurrent = 4
	private let retryDelays: [TimeInterval] = [5, 20, 60]
	private let session: URLSession = {
		let configuration = URLSessionConfiguration.default
		configuration.timeoutIntervalForRequest = 15
		// Start as soon as a connection returns instead of failing in a dead zone.
		configuration.waitsForConnectivity = true
		configuration.timeoutIntervalForResource = 60
		// Cover URLs are versioned, so a stored copy is never stale.
		configuration.requestCachePolicy = .returnCacheDataElseLoad
		return URLSession(configuration: configuration)
	}()
	private init() {}

	func cachedImage(for urlString: String) -> UIImage? {
		cache.object(forKey: urlString as NSString)
	}

	func allowRefusedCovers() {
		refused.removeAll()
	}

	func load(_ urlString: String, maxSize: CGSize) {
		guard cachedImage(for: urlString) == nil,
			  !requested.contains(urlString),
			  !refused.contains(urlString),
			  let url = URL(string: urlString) else { return }
		requested.insert(urlString)
		queue.append(Request(urlString: urlString, url: url, maxSize: maxSize))
		startNext()
	}

	private func startNext() {
		while activeCount < maxConcurrent, !queue.isEmpty {
			let request = queue.removeFirst()
			activeCount += 1
			if request.url.isFileURL {
				DispatchQueue.global(qos: .userInitiated).async {
					let data = try? Data(contentsOf: Self.currentFileURL(request.url))
					self.finish(request, data: data, status: 0, error: nil)
				}
			} else {
				session.dataTask(with: request.url) { data, response, error in
					let status = (response as? HTTPURLResponse)?.statusCode ?? 0
					self.finish(request, data: data, status: status, error: error)
				}.resume()
			}
		}
	}

	/// Runs off the main thread, so decoding and resizing stay off it too.
	private func finish(_ request: Request, data: Data?, status: Int, error: Error?) {
		let isSuccess = request.url.isFileURL || (error == nil && (200..<300).contains(status))
		let image = isSuccess
			? data.flatMap { UIImage(data: $0) }.map { Self.resize($0, to: request.maxSize) }
			: nil
		DispatchQueue.main.async {
			self.activeCount -= 1
			if let image {
				self.requested.remove(request.urlString)
				self.cache.setObject(image, forKey: request.urlString as NSString)
				self.onImageLoaded?()
			} else {
				self.handleFailure(request, status: status, error: error)
			}
			self.startNext()
		}
	}

	private func handleFailure(_ request: Request, status: Int, error: Error?) {
		let isRefused = request.url.isFileURL
			|| (error == nil && (400..<500).contains(status) && status != 408 && status != 429)
		let willRetry = !isRefused && request.attempt < retryDelays.count
		// The cache policy ignores age, so a stored error would hide this cover for good.
		session.configuration.urlCache?.removeCachedResponse(for: URLRequest(url: request.url))
		// Never log the URL: it can carry the access token.
		carPlayDebugLog(
			"[CarPlay] cover failed local=\(request.url.isFileURL) status=\(status) "
				+ "errorCode=\((error as NSError?)?.code ?? 0) attempt=\(request.attempt + 1) willRetry=\(willRetry)"
		)
		guard willRetry else {
			requested.remove(request.urlString)
			if isRefused { refused.insert(request.urlString) }
			return
		}
		DispatchQueue.main.asyncAfter(deadline: .now() + retryDelays[request.attempt]) {
			var retry = request
			retry.attempt += 1
			self.queue.append(retry)
			self.startNext()
		}
	}

	/// The saved shelves hold absolute paths, but iOS moves the app's container on every update.
	private static func currentFileURL(_ url: URL) -> URL {
		guard !FileManager.default.fileExists(atPath: url.path),
			  let range = url.path.range(of: "/Documents/"),
			  let documents = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first
		else { return url }
		return documents.appendingPathComponent(String(url.path[range.upperBound...]))
	}

	private static func resize(_ image: UIImage, to maxSize: CGSize) -> UIImage {
		guard maxSize.width > 0, maxSize.height > 0 else { return image }
		let scale = min(maxSize.width / image.size.width, maxSize.height / image.size.height, 1)
		let target = CGSize(width: image.size.width * scale, height: image.size.height * scale)
		let renderer = UIGraphicsImageRenderer(size: target)
		return renderer.image { _ in image.draw(in: CGRect(origin: .zero, size: target)) }
	}
}

////////////////////////////////////////////////////////////
// MARK: - CarPlayCoordinator
////////////////////////////////////////////////////////////

/// Owns the CPInterfaceController for the lifetime of a CarPlay connection and
/// renders the shelf/chapter data last supplied from JS.
///
/// Template tree:
///   root CPListTemplate — one CPListImageRowItem per shelf (title + up to 8
///     tappable covers + chevron) → cover tap plays, row tap pushes the shelf
///   shelf CPListTemplate — one CPListItem per book (cover, title, detail,
///     now-playing indicator) → tap plays
///   CPNowPlayingTemplate — system-rendered; its Up Next button ("Chapters")
///     pushes the chapter list; chapter tap jumps and pops back.
///
/// All CPInterfaceController work happens on the main thread.
final class CarPlayCoordinator: NSObject {
	static let shared = CarPlayCoordinator()

	private(set) var isConnected = false
	private var interfaceController: CPInterfaceController?

	private var shelves: [CarPlayShelf] = []
	private var chapters: [CarPlayChapter] = []
	private var rateOptions: [CarPlayRateOption] = []
	private var selectedRateValue: Double?
	private var nowPlayingRateButtonSignature: String?
	// False until JS pushes shelves at least once — distinguishes "JS still
	// booting" from "JS reported an empty library".
	private var hasReceivedShelves = false

	private let rootTemplate = CPListTemplate(title: "LAABS", sections: [])
	// The drill-down currently on the stack (if any), so data refreshes update
	// it in place instead of disturbing navigation.
	private var pushedShelfId: String?
	private var pushedShelfTemplate: CPListTemplate?
	private var chaptersTemplate: CPListTemplate?
	private var ratesTemplate: CPListTemplate?

	/// Covers in the lists now. The loader's cache can drop one at any time, and offline it can't be
	/// fetched again.
	private var shownCovers: [String: UIImage] = [:]
	private var previouslyShownCovers: [String: UIImage] = [:]

	private let maxRowImages = 8
	private var isArtworkRefreshScheduled = false

	// CarPlay throws if a navigation call fails without a completion handler, and
	// quick taps can ask for a second change while the first is still animating.
	private var navigationStartedAt: Date?
	/// CarPlay should always report back; don't block navigation forever if it doesn't.
	private let navigationTimeout: TimeInterval = 2
	private var isPresentingAlert = false

	private var startsInProgress = 0
	private var startBackgroundTask: UIBackgroundTaskIdentifier = .invalid

	private override init() {
		super.init()
	}

	////////////////////////////////////////////////////////////
	// MARK: Connection lifecycle
	////////////////////////////////////////////////////////////

	func connect(_ controller: CPInterfaceController) {
		carPlayDebugLog("[CarPlay] scene connected (hasShelves=\(shelves.isEmpty ? 0 : 1))")
		interfaceController = controller
		isConnected = true
		navigationStartedAt = nil
		isPresentingAlert = false
		CarPlayArtworkLoader.shared.allowRefusedCovers()
		CarPlayArtworkLoader.shared.onImageLoaded = { [weak self] in self?.scheduleArtworkRefresh() }

		let nowPlaying = CPNowPlayingTemplate.shared
		nowPlaying.isAlbumArtistButtonEnabled = false
		nowPlaying.upNextTitle = "Chapters"
		nowPlaying.isUpNextButtonEnabled = !chapters.isEmpty
		refreshNowPlayingRateButton(force: true)
		nowPlaying.add(self)

		rootTemplate.updateSections(buildRootSections())
		rootTemplate.emptyViewTitleVariants = ["Loading your books…"]
		rootTemplate.emptyViewSubtitleVariants = ["Open LAABS on your phone if this persists"]
		controller.setRootTemplate(rootTemplate, animated: false, completion: logResult("set root"))

		// If JS never reports in (e.g. a Debug build with no Metro reachable,
		// or a JS boot failure), replace the eternal spinner-message with an
		// actionable one so a stuck screen is diagnosable at a glance.
		DispatchQueue.main.asyncAfter(deadline: .now() + 20) { [weak self] in
			guard let self = self, self.isConnected, !self.hasReceivedShelves else { return }
			carPlayDebugLog("[CarPlay] no shelf data from JS 20s after connect — app JS likely not running")
			self.rootTemplate.emptyViewTitleVariants = ["LAABS couldn't load"]
			self.rootTemplate.emptyViewSubtitleVariants = [
				"Open the LAABS app on your phone, then try again"
			]
		}

		NotificationCenter.default.post(name: CarPlayNotification.connected, object: nil)
	}

	func disconnect(_ controller: CPInterfaceController) {
		carPlayDebugLog("[CarPlay] scene disconnected")
		// A quick reconnect may already have replaced this one.
		guard controller === interfaceController else { return }
		CPNowPlayingTemplate.shared.remove(self)
		interfaceController = nil
		isConnected = false
		pushedShelfId = nil
		pushedShelfTemplate = nil
		chaptersTemplate = nil
		ratesTemplate = nil
		selectedRateValue = nil
		NotificationCenter.default.post(name: CarPlayNotification.disconnected, object: nil)
	}

	////////////////////////////////////////////////////////////
	// MARK: Starting a book
	////////////////////////////////////////////////////////////

	/// Until audio plays, opening Maps lets iOS suspend the app and stall the start. iOS allows about
	/// 30 seconds.
	func beginStart() {
		DispatchQueue.main.async {
			self.startsInProgress += 1
			guard self.startBackgroundTask == .invalid else { return }
			self.startBackgroundTask = UIApplication.shared.beginBackgroundTask(withName: "LAABSCarPlayStart") {
				carPlayDebugLog("[CarPlay] background time ran out while a book was starting")
				self.endStartBackgroundTask()
			}
		}
	}

	func endStart() {
		DispatchQueue.main.async {
			self.startsInProgress = max(0, self.startsInProgress - 1)
			if self.startsInProgress == 0 { self.endStartBackgroundTask() }
		}
	}

	private func endStartBackgroundTask() {
		guard startBackgroundTask != .invalid else { return }
		UIApplication.shared.endBackgroundTask(startBackgroundTask)
		startBackgroundTask = .invalid
	}

	////////////////////////////////////////////////////////////
	// MARK: Data intake (called from AudioPro bridge methods)
	////////////////////////////////////////////////////////////

	func setShelves(_ rawShelves: [[String: Any]]) {
		DispatchQueue.main.async {
			self.hasReceivedShelves = true
			self.shelves = rawShelves.compactMap { CarPlayShelf($0) }
			let rowBooks = self.shelves.flatMap { $0.books.prefix(self.maxRowImages) }
			carPlayDebugLog(
				"[CarPlay] setShelves: \(self.shelves.count) shelves, \(rowBooks.count) covers, "
					+ "\(rowBooks.filter { $0.coverUrl == nil }.count) without a URL, "
					+ "\(rowBooks.filter { $0.coverUrl != nil && self.loadedCover(for: $0) == nil }.count) not loaded"
			)
			self.prefetchArtwork()
			self.refreshTemplates()
		}
	}

	func setChapters(_ rawChapters: [[String: Any]]) {
		DispatchQueue.main.async {
			let previous = self.chapters
			self.chapters = rawChapters.compactMap { CarPlayChapter($0) }
			CPNowPlayingTemplate.shared.isUpNextButtonEnabled = !self.chapters.isEmpty
			guard let template = self.chaptersTemplate else { return }
			// Ids are only positions in the book, so two books can share them. Compare titles too.
			guard self.chapters.elementsEqual(previous, by: { $0.id == $1.id && $0.title == $1.title }) else {
				template.updateSections(self.buildChapterSections())
				return
			}
			// Same book: only move the indicator, so no row shifts under the driver's finger.
			let currentId = self.chapters.first { $0.isCurrent }?.id
			for case let item as CPListItem in template.sections.flatMap(\.items) {
				guard let id = item.userInfo as? Int else { continue }
				let isCurrent = id == currentId
				if item.isPlaying != isCurrent { item.isPlaying = isCurrent }
			}
		}
	}

	func setRates(_ rawRates: [[String: Any]]) {
		DispatchQueue.main.async {
			self.rateOptions = rawRates.compactMap { CarPlayRateOption($0) }
			if let current = self.rateOptions.first(where: { $0.isCurrent }) {
				self.selectedRateValue = current.value
				carPlayDebugLog(String(format: "[CarPlay] setRates current=%@ value=%.2f", current.label, current.value))
			}
			self.refreshNowPlayingRateButton()
			self.ratesTemplate?.updateSections(self.buildRateSections())
		}
	}

	func showAlert(_ message: String) {
		DispatchQueue.main.async {
			guard let controller = self.interfaceController, !self.isPresentingAlert else { return }
			self.isPresentingAlert = true
			// CarPlay allows one presented template, so a newer message replaces the old one.
			guard controller.presentedTemplate != nil else {
				self.presentAlert(message, on: controller)
				return
			}
			controller.dismissTemplate(animated: false) { success, error in
				self.logNavigation("replace alert", success, error)
				guard success else {
					self.isPresentingAlert = false
					return
				}
				self.presentAlert(message, on: controller)
			}
		}
	}

	/// Stays up until the driver taps OK: a start can fail a minute after the tap.
	private func presentAlert(_ message: String, on controller: CPInterfaceController) {
		let dismiss = CPAlertAction(title: "OK", style: .default) { [weak self, weak controller] _ in
			guard let self, let controller else { return }
			controller.dismissTemplate(animated: true, completion: self.logResult("dismiss alert"))
		}
		let template = CPAlertTemplate(titleVariants: [message], actions: [dismiss])
		controller.presentTemplate(template, animated: true) { success, error in
			self.isPresentingAlert = false
			self.logNavigation("present alert", success, error)
		}
	}

	/// Show the system Now Playing screen (no-op if it is already on top).
	func showNowPlaying() {
		DispatchQueue.main.async {
			guard let controller = self.interfaceController else { return }
			let nowPlaying = CPNowPlayingTemplate.shared
			if controller.topTemplate === nowPlaying { return }
			// CarPlay's own Now Playing button can leave it lower in the stack; pushing it again fails.
			if controller.templates.contains(where: { $0 === nowPlaying }) {
				self.navigate("return to now playing") {
					controller.pop(to: nowPlaying, animated: true, completion: $0)
				}
			} else {
				self.push(nowPlaying, "now playing", on: controller)
			}
		}
	}

	/// Go back to the shelves when the book on Now Playing is closed. Clearing the Now Playing info is not
	/// enough: CarPlay resets the progress bar but keeps the old title and cover on screen.
	/// - Parameter isClosed: Checked again before each try, so a book tapped since then stays on screen
	func leaveNowPlaying(while isClosed: @escaping () -> Bool) {
		DispatchQueue.main.async {
			let nowPlaying = CPNowPlayingTemplate.shared
			guard isClosed(), let controller = self.interfaceController,
				  controller.templates.contains(where: { $0 === nowPlaying }) else { return }
			carPlayDebugLog("[CarPlay] book closed, leaving Now Playing")
			let isStarted = self.navigate("leave now playing") {
				controller.popToRootTemplate(animated: true, completion: $0)
			}
			guard !isStarted else { return }
			DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { self.leaveNowPlaying(while: isClosed) }
		}
	}

	////////////////////////////////////////////////////////////
	// MARK: Navigation
	////////////////////////////////////////////////////////////

	private typealias NavigationCompletion = (Bool, Error?) -> Void

	private func logNavigation(_ name: String, _ success: Bool, _ error: Error?) {
		guard !success || error != nil else { return }
		carPlayDebugLog("[CarPlay] \(name) failed: \(error?.localizedDescription ?? "no error given")")
	}

	private func logResult(_ name: String) -> NavigationCompletion {
		{ [weak self] success, error in self?.logNavigation(name, success, error) }
	}

	/// Runs one stack change at a time; a tap made during the animation is dropped.
	@discardableResult
	private func navigate(_ name: String, _ change: (@escaping NavigationCompletion) -> Void) -> Bool {
		if let startedAt = navigationStartedAt, Date().timeIntervalSince(startedAt) < navigationTimeout {
			carPlayDebugLog("[CarPlay] skipped \(name): another screen change is in progress")
			return false
		}
		let startedAt = Date()
		navigationStartedAt = startedAt
		change { [weak self] success, error in
			if self?.navigationStartedAt == startedAt { self?.navigationStartedAt = nil }
			self?.logNavigation(name, success, error)
		}
		return true
	}

	@discardableResult
	private func push(_ template: CPTemplate, _ name: String, on controller: CPInterfaceController) -> Bool {
		navigate("push \(name)") { controller.pushTemplate(template, animated: true, completion: $0) }
	}

	////////////////////////////////////////////////////////////
	// MARK: Template building
	////////////////////////////////////////////////////////////

	private func refreshTemplates() {
		previouslyShownCovers = shownCovers
		shownCovers = [:]
		defer { previouslyShownCovers = [:] }
		rootTemplate.updateSections(buildRootSections())
		if hasReceivedShelves && shelves.isEmpty {
			rootTemplate.emptyViewTitleVariants = ["No books yet"]
			rootTemplate.emptyViewSubtitleVariants = ["Add books in LAABS on your phone"]
		}
		// Keep an open drill-down current (it may have been reordered/emptied).
		if let shelfId = pushedShelfId, let template = pushedShelfTemplate {
			if let shelf = shelves.first(where: { $0.id == shelfId }) {
				template.updateSections(buildShelfSections(shelf))
			}
		}
	}

	/// Cover size for shelf image rows. The legacy row-item constant was
	/// deprecated in iOS 26 in favor of per-element sizes.
	private var rowImageMaxSize: CGSize {
		if #available(iOS 26.0, *) {
			return CPListImageRowItemRowElement.maximumImageSize
		}
		return CPListImageRowItem.maximumImageSize
	}

	private func buildRootSections() -> [CPListSection] {
		guard !shelves.isEmpty else { return [] }
		let items: [CPListTemplateItem] = shelves.map { shelf in
			let rowBooks = Array(shelf.books.prefix(maxRowImages))
			let item: CPListImageRowItem
			if #available(iOS 26.0, *) {
				// Row elements render title + time read/left under each cover
				// (same presentation Audible uses on the iOS 26 CarPlay home).
				let elements = rowBooks.map { book in
					CPListImageRowItemRowElement(
						image: coverImage(for: book, maxSize: rowImageMaxSize),
						title: book.title,
						subtitle: book.subtitle
					)
				}
				item = CPListImageRowItem(
					text: shelf.title,
					elements: elements,
					allowsMultipleLines: false
				)
			} else {
				let images = rowBooks.map { coverImage(for: $0, maxSize: rowImageMaxSize) }
				item = CPListImageRowItem(text: shelf.title, images: images)
			}
			// Tap on an individual cover: play that book.
			item.listImageRowHandler = { [weak self] _, index, completion in
				if index < rowBooks.count {
					self?.selectBook(rowBooks[index])
				}
				completion()
			}
			// Tap on the row itself: open the full shelf list.
			item.handler = { [weak self] _, completion in
				self?.pushShelf(shelf.id)
				completion()
			}
			return item
		}
		return [CPListSection(items: items)]
	}

	private func buildShelfSections(_ shelf: CarPlayShelf) -> [CPListSection] {
		let cap = min(shelf.books.count, CPListTemplate.maximumItemCount)
		let items: [CPListTemplateItem] = shelf.books.prefix(cap).map { book in
			let item = CPListItem(
				text: book.title,
				detailText: book.detail,
				image: coverImage(for: book, maxSize: CPListItem.maximumImageSize)
			)
			item.isPlaying = book.isPlaying
			item.playingIndicatorLocation = .trailing
			item.handler = { [weak self] _, completion in
				self?.selectBook(book)
				completion()
			}
			return item
		}
		return [CPListSection(items: items)]
	}

	/// A pushed list, because Apple allows no other template on top of Now Playing. CarPlay's popups show
	/// one column, which leaves half of the choices off a small screen.
	private func showRateChoices() {
		guard let controller = interfaceController, rateOptions.contains(where: { $0.isPreset }) else { return }
		let template = CPListTemplate(title: "Playback Speed", sections: buildRateSections())
		guard push(template, "rate choices", on: controller) else { return }
		ratesTemplate = template
	}

	private func buildRateSections() -> [CPListSection] {
		let presets = rateOptions.filter { $0.isPreset }.sorted { $0.value < $1.value }
		let current = currentRateOption()
		func image(for option: CarPlayRateOption) -> UIImage {
			let symbol = option.value == current?.value ? "checkmark.circle.fill" : "circle"
			return UIImage(systemName: symbol) ?? UIImage()
		}
		let choose: (CarPlayRateOption) -> Void = { [weak self] option in
			self?.selectRate(option)
			self?.leave(self?.ratesTemplate, "rate choices")
		}
		// A rate set on the phone may not be one of the choices, so say what it is.
		let customRate = current.flatMap { $0.isPreset ? nil : "Now \($0.label)" }

		guard #available(iOS 26.0, *) else {
			let items = presets.map { option in
				let item = CPListItem(text: option.label, detailText: nil, image: image(for: option))
				item.handler = { _, completion in
					choose(option)
					completion()
				}
				return item
			}
			return [CPListSection(items: items, header: customRate, sectionIndexTitle: nil)]
		}
		let tiles = presets.map { option in
			CPListImageRowItemCondensedElement(
				image: image(for: option),
				imageShape: .circular,
				title: option.label,
				subtitle: nil,
				accessorySymbolName: nil
			)
		}
		let row = CPListImageRowItem(text: customRate, condensedElements: tiles, allowsMultipleLines: true)
		row.listImageRowHandler = { _, index, completion in
			if presets.indices.contains(index) { choose(presets[index]) }
			completion()
		}
		return [CPListSection(items: [row])]
	}

	private func selectRate(_ option: CarPlayRateOption) {
		guard option.value != currentRateOption()?.value else { return }
		selectedRateValue = option.value
		refreshNowPlayingRateButton(force: true)
		carPlayDebugLog(String(format: "[CarPlay] rate chosen %.2f", option.value))
		NotificationCenter.default.post(
			name: CarPlayNotification.rateSelected,
			object: nil,
			userInfo: [CarPlayNotification.itemIdKey: option.value]
		)
	}

	private func currentRateOption() -> CarPlayRateOption? {
		if let selectedRateValue = selectedRateValue,
		   let selected = rateOptions.first(where: { abs($0.value - selectedRateValue) < 0.001 }) {
			return selected
		}
		return rateOptions.first(where: { $0.isCurrent })
	}

	private func refreshNowPlayingRateButton(force: Bool = false) {
		let current = currentRateOption()
		let label = formatRateButtonLabel(current)
		let signature = "\(current?.value ?? -1):\(label)"
		guard force || signature != nowPlayingRateButtonSignature else { return }

		nowPlayingRateButtonSignature = signature
		let numberButton = CPNowPlayingImageButton(image: makeRateNumberButtonImage(rate: current)) { [weak self] _ in
			self?.showRateChoices()
		}
		CPNowPlayingTemplate.shared.updateNowPlayingButtons([numberButton])
		carPlayDebugLog("[CarPlay] refreshed Now Playing rate button label=\(label)")
	}

	private func formatRateButtonLabel(_ rate: CarPlayRateOption?) -> String {
		guard let rate = rate else { return "Rate" }
		if !rate.label.isEmpty { return rate.label }
		let rounded = (rate.value * 100).rounded() / 100
		return String(format: "%gx", rounded)
	}

	private func makeRateNumberButtonImage(rate: CarPlayRateOption?) -> UIImage {
		let maxSize = CPNowPlayingButtonMaximumImageSize
		let size = CGSize(
			width: maxSize.width > 0 ? maxSize.width : 44,
			height: maxSize.height > 0 ? maxSize.height : 44
		)
		let rendererFormat = UIGraphicsImageRendererFormat()
		rendererFormat.scale = interfaceController?.carTraitCollection.displayScale ?? UIScreen.main.scale
		let renderer = UIGraphicsImageRenderer(size: size, format: rendererFormat)
		return renderer.image { _ in
			guard let rate = rate else {
				let attributes: [NSAttributedString.Key: Any] = [
					.font: UIFont.systemFont(ofSize: 17, weight: .semibold),
					.foregroundColor: UIColor.black,
				]
				let text = "Rate"
				let textSize = text.size(withAttributes: attributes)
				text.draw(
					at: CGPoint(x: (size.width - textSize.width) / 2, y: (size.height - textSize.height) / 2),
					withAttributes: attributes
				)
				return
			}

			let label = formatRateButtonLabel(rate)
			let safeWidth = size.width - 4
			let safeHeight = min(size.height - 4, 30)
			var fontSize: CGFloat = 23
			var attributes = makeRateTextAttributes(fontSize: fontSize, kern: -0.3)
			var textSize = label.size(withAttributes: attributes)

			while (textSize.width > safeWidth || textSize.height > safeHeight) && fontSize > 10 {
				fontSize -= 1
				attributes = makeRateTextAttributes(fontSize: fontSize, kern: -0.3)
				textSize = label.size(withAttributes: attributes)
			}

			label.draw(at: CGPoint(
				x: (size.width - textSize.width) / 2,
				y: (size.height - textSize.height) / 2
			), withAttributes: attributes)
		}.withRenderingMode(.alwaysTemplate)
	}

	private func makeRateTextAttributes(fontSize: CGFloat, kern: CGFloat) -> [NSAttributedString.Key: Any] {
		let font: UIFont
		if #available(iOS 16.0, *) {
			font = UIFont.systemFont(ofSize: fontSize, weight: .semibold, width: .condensed)
		} else {
			font = UIFont.systemFont(ofSize: fontSize, weight: .semibold)
		}
		return [
			.font: font,
			.foregroundColor: UIColor.black,
			.kern: kern,
		]
	}

	/// CarPlay lists always open at the top and can't be scrolled by the app, so the list starts just before
	/// the current chapter. The first and last rows lead to the chapters that aren't listed.
	private func buildChapterSections(from start: Int) -> [CPListSection] {
		let limit = Int(CPListTemplate.maximumItemCount)
		let shown = CarPlayChapterWindow.range(count: chapters.count, start: start, limit: limit)
		func moreRow(_ text: String, _ symbol: String, from newStart: Int) -> CPListItem {
			let item = CPListItem(text: text, detailText: nil, image: UIImage(systemName: symbol))
			item.handler = { [weak self] _, completion in
				if let self { self.chaptersTemplate?.updateSections(self.buildChapterSections(from: newStart)) }
				completion()
			}
			return item
		}
		var items: [CPListTemplateItem] = []
		if shown.lowerBound > 0 {
			let newStart = CarPlayChapterWindow.earlierStart(before: shown.lowerBound, limit: limit)
			items.append(moreRow("Earlier Chapters", "chevron.up", from: newStart))
		}
		items += chapters[shown].map { chapter in
			let item = CPListItem(text: chapter.title, detailText: nil)
			item.userInfo = chapter.id
			item.isPlaying = chapter.isCurrent
			// On the trailing side a long title pushes it off the screen.
			item.playingIndicatorLocation = .leading
			item.handler = { [weak self] _, completion in
				NotificationCenter.default.post(
					name: CarPlayNotification.chapterSelected,
					object: nil,
					userInfo: [CarPlayNotification.itemIdKey: chapter.id]
				)
				// Return to Now Playing after choosing a chapter.
				self?.leave(self?.chaptersTemplate, "chapters")
				completion()
			}
			return item
		}
		if shown.upperBound < chapters.count {
			items.append(moreRow("Later Chapters", "chevron.down", from: shown.upperBound))
		}
		return [CPListSection(items: items)]
	}

	private func buildChapterSections() -> [CPListSection] {
		let current = chapters.firstIndex { $0.isCurrent }
		return buildChapterSections(from: CarPlayChapterWindow.openingStart(current: current))
	}

	////////////////////////////////////////////////////////////
	// MARK: Actions
	////////////////////////////////////////////////////////////

	private func selectBook(_ book: CarPlayBook) {
		carPlayDebugLog("[CarPlay] book selected: \(book.id)")
		NotificationCenter.default.post(
			name: CarPlayNotification.itemSelected,
			object: nil,
			userInfo: [CarPlayNotification.itemIdKey: book.id, CarPlayNotification.bookKey: book]
		)
		showNowPlaying()
	}

	/// Goes back from a list opened over Now Playing.
	private func leave(_ template: CPListTemplate?, _ name: String) {
		// A second quick tap must not pop Now Playing as well.
		guard let controller = interfaceController, let template,
			  controller.topTemplate === template else { return }
		navigate("leave \(name)") { controller.popTemplate(animated: true, completion: $0) }
	}

	private func pushShelf(_ shelfId: String) {
		guard let controller = interfaceController,
			  let shelf = shelves.first(where: { $0.id == shelfId }) else { return }
		let template = CPListTemplate(title: shelf.title, sections: buildShelfSections(shelf))
		guard push(template, "shelf", on: controller) else { return }
		pushedShelfId = shelfId
		pushedShelfTemplate = template
		loadArtwork(for: shelf.books)
	}

	////////////////////////////////////////////////////////////
	// MARK: Artwork
	////////////////////////////////////////////////////////////

	private func coverImage(for book: CarPlayBook, maxSize: CGSize) -> UIImage {
		guard let coverUrl = book.coverUrl, let cover = loadedCover(for: book) else {
			return placeholderImage(maxSize: maxSize)
		}
		shownCovers[coverUrl] = cover
		return cover
	}

	func loadedCover(for book: CarPlayBook) -> UIImage? {
		guard let coverUrl = book.coverUrl else { return nil }
		return CarPlayArtworkLoader.shared.cachedImage(for: coverUrl)
			?? shownCovers[coverUrl]
			?? previouslyShownCovers[coverUrl]
	}

	/// Loads the covers on screen; the rest of a shelf loads when it is opened.
	private func prefetchArtwork() {
		if let openShelf = shelves.first(where: { $0.id == pushedShelfId }) {
			loadArtwork(for: openShelf.books)
		}
		for shelf in shelves {
			loadArtwork(for: Array(shelf.books.prefix(maxRowImages)))
		}
	}

	private func loadArtwork(for books: [CarPlayBook]) {
		for coverUrl in books.compactMap(\.coverUrl) {
			CarPlayArtworkLoader.shared.load(coverUrl, maxSize: rowImageMaxSize)
		}
	}

	/// Coalesces covers that land close together into one rebuild.
	private func scheduleArtworkRefresh() {
		guard !isArtworkRefreshScheduled else { return }
		isArtworkRefreshScheduled = true
		DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) {
			self.isArtworkRefreshScheduled = false
			self.refreshTemplates()
		}
	}

	private func placeholderImage(maxSize: CGSize) -> UIImage {
		let side = min(max(40, maxSize.height), maxSize.width > 0 ? maxSize.width : maxSize.height)
		let size = CGSize(width: side, height: side)
		let renderer = UIGraphicsImageRenderer(size: size)
		return renderer.image { context in
			UIColor.darkGray.setFill()
			context.fill(CGRect(origin: .zero, size: size))
			if let glyph = UIImage(systemName: "book.closed.fill") {
				let inset = side * 0.25
				glyph.withTintColor(.lightGray, renderingMode: .alwaysOriginal)
					.draw(in: CGRect(x: inset, y: inset, width: side - inset * 2, height: side - inset * 2))
			}
		}
	}
}

////////////////////////////////////////////////////////////
// MARK: - Now Playing template observer
////////////////////////////////////////////////////////////

extension CarPlayCoordinator: CPNowPlayingTemplateObserver {
	func nowPlayingTemplateUpNextButtonTapped(_ nowPlayingTemplate: CPNowPlayingTemplate) {
		DispatchQueue.main.async {
			guard let controller = self.interfaceController, !self.chapters.isEmpty else { return }
			let template = CPListTemplate(title: "Chapters", sections: self.buildChapterSections())
			guard self.push(template, "chapters", on: controller) else { return }
			self.chaptersTemplate = template
		}
	}
}

////////////////////////////////////////////////////////////
// MARK: - CarPlaySceneDelegate
////////////////////////////////////////////////////////////

/// Referenced by plain ObjC name from Info.plist
/// (UISceneDelegateClassName = "CarPlaySceneDelegate" — the @objc attribute
/// keeps the runtime name free of the Swift module prefix).
@objc(CarPlaySceneDelegate)
final class CarPlaySceneDelegate: UIResponder, CPTemplateApplicationSceneDelegate {
	func templateApplicationScene(
		_ templateApplicationScene: CPTemplateApplicationScene,
		didConnect interfaceController: CPInterfaceController
	) {
		// On a car cold launch no phone scene connects, so React Native would never start and the
		// templates would wait forever for shelf data. LAABSReactRuntime lives in the app target
		// (plugins/carplay/SceneDelegate.swift); it no-ops when the phone scene already started JS.
		if let runtime = NSClassFromString("LAABSReactRuntime") as? NSObject.Type {
			runtime.perform(NSSelectorFromString("startWithoutWindowIfNeeded"))
		} else {
			carPlayDebugLog("[CarPlay] LAABSReactRuntime missing; JS may not start on car cold launch")
		}
		CarPlayCoordinator.shared.connect(interfaceController)
	}

	func templateApplicationScene(
		_ templateApplicationScene: CPTemplateApplicationScene,
		didDisconnectInterfaceController interfaceController: CPInterfaceController
	) {
		CarPlayCoordinator.shared.disconnect(interfaceController)
	}
}
