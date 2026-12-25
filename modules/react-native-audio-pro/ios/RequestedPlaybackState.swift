import Foundation

/// User intent is independent of transport and survives asynchronous preparation.
final class RequestedPlaybackState {
    private(set) var playing = false
    private(set) var commandId: String?
    private(set) var targetId: String?
    private(set) var revision: Int64 = 0
    var loadedTargetId: String?
    var startAllowed = false
    var interrupted = false
    /// A book was tapped in the car and JS has not asked for any book since.
    private(set) var isTapWaiting = false

    func request(_ playing: Bool, commandId: String? = nil, targetId: String? = nil) {
        self.playing = playing
        if let commandId { self.commandId = commandId }
        if let targetId {
            self.targetId = targetId
            isTapWaiting = false
        }
        revision += 1
        if !playing { startAllowed = false }
    }

    func tapReceived() {
        isTapWaiting = true
    }

    /// Whether closing the current book also ends this tap. Only a newer tap on another book survives; an
    /// older one may name a different book, if the current one was started on the phone.
    func closingEndsTap(on bookId: String?) -> Bool {
        !isTapWaiting || bookId == targetId
    }

    var mayStart: Bool {
        playing && startAllowed && !interrupted && targetId == loadedTargetId
    }

    func allowStart(commandId: String) -> Bool {
        guard self.commandId == commandId, playing else { return false }
        startAllowed = true
        return mayStart
    }

    func endInterruption(shouldResume: Bool) {
        interrupted = false
        if !shouldResume { request(false) }
    }
}
