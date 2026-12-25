import Foundation
import AVFoundation
import React
import MediaPlayer
import UIKit
import os.log

private let streamStartOSLog = OSLog(subsystem: "dev.laabs.audio", category: "StreamStart")

private enum AudioWidgetPlaybackIntentNotification {
	static let name = Notification.Name("LAABSAudioWidgetPlaybackIntent")
	static let targetKey = "target"
	static let playTarget = "laabs.audio.play"
	static let pauseTarget = "laabs.audio.pause"
	static let toggleTarget = "laabs.audio.toggle"
}

@objc(AudioPro)
class AudioPro: RCTEventEmitter {

	////////////////////////////////////////////////////////////
	// MARK: - Properties & Constants
	////////////////////////////////////////////////////////////

	private var player: AVPlayer?
	private var timer: Timer?
	private var hasListeners = false
	private let EVENT_NAME = "AudioProEvent"
	private let AMBIENT_EVENT_NAME = "AudioProAmbientEvent"
	private let CARPLAY_EVENT_NAME = "AudioProCarPlayEvent"
	private let WIDGET_EVENT_NAME = "AudioProWidgetEvent"

	private var ambientPlayer: AVPlayer?
	private var ambientPlayerItem: AVPlayerItem?
	private var ambientProgressTimer: Timer?
	private let ambientProgressIntervalSeconds: TimeInterval = 1.0


	// Event types
	private let EVENT_TYPE_STATE_CHANGED = "STATE_CHANGED"
	private let EVENT_TYPE_TRACK_ENDED = "TRACK_ENDED"
	private let EVENT_TYPE_PLAYBACK_ERROR = "PLAYBACK_ERROR"
	private let EVENT_TYPE_PROGRESS = "PROGRESS"
	private let EVENT_TYPE_SEEK_COMPLETE = "SEEK_COMPLETE"
	private let EVENT_TYPE_REMOTE_NEXT = "REMOTE_NEXT"
	private let EVENT_TYPE_REMOTE_PREV = "REMOTE_PREV"
	private let EVENT_TYPE_PLAYBACK_SPEED_CHANGED = "PLAYBACK_SPEED_CHANGED"

	// Seek trigger sources
	private let TRIGGER_SOURCE_USER = "USER"
	private let TRIGGER_SOURCE_SYSTEM = "SYSTEM"

	// Ambient audio event types
	private let EVENT_TYPE_AMBIENT_TRACK_ENDED = "AMBIENT_TRACK_ENDED"
	private let EVENT_TYPE_AMBIENT_ERROR = "AMBIENT_ERROR"
	private let EVENT_TYPE_AMBIENT_PROGRESS = "AMBIENT_PROGRESS"

	// States
	private let STATE_IDLE = "IDLE"
	private let STATE_STOPPED = "STOPPED"
	private let STATE_LOADING = "LOADING"
	private let STATE_PLAYING = "PLAYING"
	private let STATE_PAUSED = "PAUSED"
	private let STATE_ERROR = "ERROR"

	private let GENERIC_ERROR_CODE = 900
	private let requestedPlayback = RequestedPlaybackState()
    private var shouldBePlaying = false
	private var isRemoteCommandCenterSetup = false

	private var isRateObserverAdded = false
	private var isStatusObserverAdded = false

	private var currentPlaybackSpeed: Float = 1.0
	private var currentTrack: NSDictionary?
	private var lastArtworkUrl: URL?
	/// The last book tapped in the car, until it plays.
	private var tappedBook: CarPlayBook?
	/// The loaded track's Now Playing info, kept while the tapped book is shown in its place.
	private var displacedNowPlayingInfo: [String: Any]?
	/// The tapped book's small cover, made once per tap so that redrawing Now Playing does not reload it.
	private var tappedBookArtwork: MPMediaItemArtwork?
	private var isTappedBookHeard = false
	/// Set by a tap in the car while no play/pause handlers exist. See `isQueuedBeforeTap`.
	private var ignoreQueuedCommandsUntil: TimeInterval = 0
	private var lastPublishedCarPlayDefaultPlaybackRate: Float?
	// Mirrors the rate presets JS pushes via carPlaySetRates. CarPlay's
	// CPNowPlayingPlaybackRateButton only renders a real "N×" label when
	// changePlaybackRateCommand is enabled with supported rates; the default
	// list covers a cold CarPlay launch before the first JS push.
	private var carPlaySupportedPlaybackRates: [NSNumber] = [
		0.75, 1.0, 1.1, 1.25, 1.5, 1.75, 2.0, 2.5, 3.0, 3.5, 4.0,
	]

	private var settingDebug: Bool = false
	private var settingDebugIncludeProgress: Bool = false
	private var settingProgressInterval: TimeInterval = 1.0
	private var settingShowNextPrevControls = true
	private var settingShowSkipControls = false
	private var settingDisableLockScreenSeek = false
	private var settingLoopAmbient: Bool = true

	private var activeVolume: Float = 1.0
	private var activeVolumeAmbient: Float = 1.0

	private var isInErrorState: Bool = false
	private var lastEmittedState: String = ""
    private var lastEmittedReason: String = ""
	private var wasPlayingBeforeInterruption: Bool = false
	private var pendingStartTimeMs: Double? = nil
    private let listeningWriter = DispatchQueue(label: "dev.laabs.listening-position", qos: .utility)
    private var listeningLedger: ListeningPositionLedger?
    private var listeningLease: ListeningLease?
    private var listeningContext: [String: Any]?
    private var listeningReceipt: [String: Any]?
    private var listeningTimer: Timer?
    private var periodicSavePending = false
    private var captureEnabled = false
    private var persistenceFailed = false
    private var loadId: String?
    private var loadPositionIntent = "resume"
    private var loadPositionCommandId: String?
    private var loadSerial = 0
    private var isPreparingLoad = false
    private var initialSeekPending = false
    private var pendingSeekCommand: String?
    /// Whether `pendingSeekCommand` moves the listening position on purpose. Only read while it is set.
    private var pendingSeekIsIntentional = false
    private var interruptionActive = false
    // Options of the last prepared load, kept so a media-services reset can rebuild the dead AVPlayer in place.
    private var lastLoadOptions: NSDictionary?
    private var transportReason = "idle"
    private var timeControlObservation: NSKeyValueObservation?
    private var loadedTimeRangesObservation: NSKeyValueObservation?
    private var likelyToKeepUpObservation: NSKeyValueObservation?
    private var itemNotificationTokens: [NSObjectProtocol] = []
    private var noMovementSince = ProcessInfo.processInfo.systemUptime
    private var lastObservedPosition: Double = 0
    private var lastBufferProgressAt = ProcessInfo.processInfo.systemUptime
    private var lastTotalBufferedSeconds: Double = 0
    private var deferredArtworkTask: (() -> Void)?

    // Fast-start buffering & progress-aware prepare timeouts (Phase 2).
    private let remotePreferredForwardBufferSeconds: TimeInterval = 30.0
    private let prepareIdleTimeoutSeconds: TimeInterval = 25.0
    private let prepareMaxTimeoutSeconds: TimeInterval = 60.0
    private var isCurrentTrackRemote = false
    /// Playback is wanted but the buffer ran out; restart once RebufferPolicy allows it.
    private var awaitingBufferRecovery = false {
        didSet {
            if !awaitingBufferRecovery { unexplainedPauseAt = nil }
            if awaitingBufferRecovery != oldValue { updateRebufferBackgroundTask() }
        }
    }
    /// AVPlayer stopped with data still buffered, and nothing has explained it yet.
    private var unexplainedPauseAt: TimeInterval?
    private var rebufferPolicy = RebufferPolicy()
    private var rebufferBackgroundTask: UIBackgroundTaskIdentifier = .invalid
    private var hasObservedMovementForLoad = false
    private var lastBufferRecoveryAttemptAt: TimeInterval = 0
    private var loadStartedAt: TimeInterval = 0
    private var lastPrepareProgressAt: TimeInterval = 0
    private var lastPrepareBufferedSeconds: Double = 0
    private var lastPrepareBytesTransferred: Int64 = 0
    private var lastPrepareMediaRequests: Int = 0
    private var nativeReadyMs: Int? = nil
    private var seekStartedAt: TimeInterval? = nil
    private var seekMs: Int? = nil
    private var playingMs: Int? = nil
    private var firstMovementMs: Int? = nil
    private var loggedStreamStartOutcome = false


    // Legacy evidence is retained for diagnostics; ownerless records are never assigned to a user.
    private let interruptionResumeDefaultsKey = "AudioProInterruptionResumeRecord"
	private var settingSkipForwardIntervalMs: Double = 30000.0
	private var settingSkipBackwardIntervalMs: Double = 30000.0

	private func getDouble(_ value: Any?) -> Double? {
		if let number = value as? NSNumber {
			return number.doubleValue
		}
		if let doubleVal = value as? Double {
			return doubleVal
		}
		if let intVal = value as? Int {
			return Double(intVal)
		}
		return nil
	}

	private func getBool(_ value: Any?) -> Bool? {
		if let boolVal = value as? Bool {
			return boolVal
		}
		if let number = value as? NSNumber {
			return number.boolValue
		}
		if let intVal = value as? Int {
			return intVal != 0
		}
		return nil
	}

	////////////////////////////////////////////////////////////
	// MARK: - React Native Event Emitter Overrides
	////////////////////////////////////////////////////////////

	override func supportedEvents() -> [String]! {
		return [EVENT_NAME, AMBIENT_EVENT_NAME, CARPLAY_EVENT_NAME, WIDGET_EVENT_NAME]
	}

	override static func requiresMainQueueSetup() -> Bool {
		return false
	}

	override func startObserving() {
		hasListeners = true
	}

	override func stopObserving() {
		hasListeners = false
	}

	////////////////////////////////////////////////////////////
	// MARK: - CarPlay
	//
	// The CarPlay scene delegate (CarPlaySceneDelegate.swift) is created by
	// UIKit, not React Native, so it communicates with this emitter instance
	// via NotificationCenter. JS may also miss the CONNECTED event on a cold
	// launch from the car, so carPlayGetStatus exists for catch-up polling.
	//
	// IMPORTANT: the observers live for the module instance's lifetime
	// (init → deinit) and CarPlay events are sent WITHOUT the hasListeners
	// gate. Tying them to startObserving/stopObserving proved fragile: a
	// transient zero-listener moment (or a recycled module instance) detached
	// the observers and silently swallowed every subsequent CarPlay tap.
	////////////////////////////////////////////////////////////

	override init() {
		super.init()
        addCarPlayObservers()
        setupAudioSessionInterruptionObserver()
        NotificationCenter.default.addObserver(self, selector: #selector(handleAudioRouteChange(_:)),
            name: AVAudioSession.routeChangeNotification, object: nil)
        NotificationCenter.default.addObserver(self, selector: #selector(handleMediaServicesReset(_:)),
            name: AVAudioSession.mediaServicesWereResetNotification, object: nil)
		NotificationCenter.default.addObserver(
			self,
			selector: #selector(handleAudioWidgetPlaybackIntent(_:)),
			name: AudioWidgetPlaybackIntentNotification.name,
			object: nil
		)
		NotificationCenter.default.addObserver(
			self,
			selector: #selector(handleWidgetPlayRequestTimedOut),
			name: AudioWidgetBridge.playRequestTimedOut,
			object: nil
		)
		// Pin the emitter's internal listener count: RCTEventEmitter.sendEvent
		// drops events entirely while the count is zero, and the count can
		// transiently hit zero (or reset on a recycled module instance) even
		// though the JS-side subscription persists. One permanent native-side
		// registration keeps the pipe open for CarPlay control events.
		addListener(CARPLAY_EVENT_NAME)
		addListener(WIDGET_EVENT_NAME)
		NotificationCenter.default.addObserver(
			self,
			selector: #selector(handleWillTerminate),
			name: UIApplication.willTerminateNotification,
			object: nil
		)
		// Nothing plays yet at module creation. Clear a "playing" widget state
		// left by a process that stopped without publishing a pause, unless it is
		// the optimistic state of the widget Play tap that launched this process.
		AudioWidgetBridge.trace("AudioPro init pending=\(AudioWidgetBridge.hasPendingPlay)")
		if !AudioWidgetBridge.hasPendingPlay {
			AudioWidgetBridge.markWidgetPaused()
		}
	}

    deinit {
        endRebufferBackgroundTask()
        listeningTimer?.invalidate()
        timer?.invalidate()
        timeControlObservation = nil
        loadedTimeRangesObservation = nil
        likelyToKeepUpObservation = nil
        itemNotificationTokens.forEach { NotificationCenter.default.removeObserver($0) }
        removeCarPlayObservers()
        removeAudioSessionInterruptionObserver()
        NotificationCenter.default.removeObserver(self, name: AVAudioSession.routeChangeNotification, object: nil)
        NotificationCenter.default.removeObserver(self, name: AVAudioSession.mediaServicesWereResetNotification, object: nil)
		NotificationCenter.default.removeObserver(
			self,
			name: AudioWidgetPlaybackIntentNotification.name,
			object: nil
		)
		NotificationCenter.default.removeObserver(self, name: AudioWidgetBridge.playRequestTimedOut, object: nil)
		NotificationCenter.default.removeObserver(
			self,
			name: UIApplication.willTerminateNotification,
			object: nil
		)
	}

	@objc private func handleWillTerminate() {
		AudioWidgetBridge.markWidgetPaused()
	}

	/// JS cannot time out a hung widget start itself (no timers in a background launch).
	@objc private func handleWidgetPlayRequestTimedOut() {
		AudioWidgetBridge.trace("AudioPro forwarding PLAY_TIMEOUT to JS")
		sendEvent(withName: WIDGET_EVENT_NAME, body: ["type": "PLAY_TIMEOUT"])
	}

	@objc private func handleAudioWidgetPlaybackIntent(_ notification: Notification) {
		guard
			let target = notification.userInfo?[AudioWidgetPlaybackIntentNotification.targetKey]
				as? String
		else {
			return
		}
		let hasLoadedTrack = currentTrack != nil || requestedPlayback.targetId != nil
		// A target id can outlive its player (unload, error teardown); resume() has
		// nothing to play then, so JS must load the book again.
		let canResume = currentTrack != nil && player != nil
		AudioWidgetBridge.trace("AudioPro intent \(target) canResume=\(canResume)")

		switch target {
		case AudioWidgetPlaybackIntentNotification.pauseTarget:
			AudioWidgetBridge.clearPendingPlay()
			if hasLoadedTrack {
				pause()
			} else {
				// Nothing is playing; the widget only shows a stale "playing" state.
				AudioWidgetBridge.markWidgetPaused()
			}
		case AudioWidgetPlaybackIntentNotification.playTarget:
			if canResume {
				AudioWidgetBridge.clearPendingPlay()
				resume()
			} else {
				// No track loaded: JS must load the last book. The intent left the
				// request in UserDefaults; tell a running JS runtime to consume it.
				sendEvent(withName: WIDGET_EVENT_NAME, body: ["type": "PLAY_REQUEST"])
			}
		case AudioWidgetPlaybackIntentNotification.toggleTarget:
			guard canResume else { return }
			AudioWidgetBridge.clearPendingPlay()
			if requestedPlayback.playing {
				pause()
			} else {
				resume()
			}
		default:
			break
		}
	}

	/// JS could not start the book for a widget play request: show Play again and
	/// release the background task held for it.
	@objc(abandonWidgetPlayRequest)
	func abandonWidgetPlayRequest() {
		AudioWidgetBridge.trace("JS abandoned the play request")
		runOnMain {
			AudioWidgetBridge.markWidgetPaused()
			NotificationCenter.default.post(name: AudioWidgetBridge.playRequestDidEnd, object: nil)
		}
	}

	/// JS side of the `[WidgetStart]` cold-start traces.
	@objc(widgetTrace:)
	func widgetTrace(_ message: String) {
		AudioWidgetBridge.trace("JS \(message)")
	}

	@objc(consumePendingWidgetPlayRequest:withRejecter:)
	func consumePendingWidgetPlayRequest(
		_ resolve: @escaping RCTPromiseResolveBlock,
		withRejecter reject: RCTPromiseRejectBlock
	) {
		resolve(AudioWidgetBridge.consumePendingPlay())
	}

	private func addCarPlayObservers() {
		let center = NotificationCenter.default
		center.addObserver(
			self,
			selector: #selector(handleCarPlayConnected),
			name: CarPlayNotification.connected,
			object: nil
		)
		center.addObserver(
			self,
			selector: #selector(handleCarPlayDisconnected),
			name: CarPlayNotification.disconnected,
			object: nil
		)
		center.addObserver(
			self,
			selector: #selector(handleCarPlayItemSelected(_:)),
			name: CarPlayNotification.itemSelected,
			object: nil
		)
		center.addObserver(
			self,
			selector: #selector(handleCarPlayChapterSelected(_:)),
			name: CarPlayNotification.chapterSelected,
			object: nil
		)
		center.addObserver(
			self,
			selector: #selector(handleCarPlayRateSelected(_:)),
			name: CarPlayNotification.rateSelected,
			object: nil
		)
	}

	private func removeCarPlayObservers() {
		let center = NotificationCenter.default
		center.removeObserver(self, name: CarPlayNotification.connected, object: nil)
		center.removeObserver(self, name: CarPlayNotification.disconnected, object: nil)
		center.removeObserver(self, name: CarPlayNotification.itemSelected, object: nil)
		center.removeObserver(self, name: CarPlayNotification.chapterSelected, object: nil)
		center.removeObserver(self, name: CarPlayNotification.rateSelected, object: nil)
	}

	private func sendCarPlayEvent(_ body: [String: Any]) {
		// Deliberately not gated on hasListeners: CarPlay control events must
		// never be dropped. Worst case RN logs a "no listeners" warning.
		carPlayDebugLog("[CarPlay] emit \((body["type"] as? String) ?? "?") (hasListeners=\(hasListeners ? 1 : 0))")
		sendEvent(withName: CARPLAY_EVENT_NAME, body: body)
	}

	@objc private func handleCarPlayConnected() {
		sendCarPlayEvent(["type": "CONNECTED"])
	}

	@objc private func handleCarPlayDisconnected() {
		sendCarPlayEvent(["type": "DISCONNECTED"])
	}

	@objc private func handleCarPlayItemSelected(_ notification: Notification) {
		guard let itemId = notification.userInfo?[CarPlayNotification.itemIdKey] as? String else { return }
		tappedBook = notification.userInfo?[CarPlayNotification.bookKey] as? CarPlayBook
		tappedBookArtwork = nil
		requestedPlayback.tapReceived()
		isTappedBookHeard = itemId == requestedPlayback.loadedTargetId && player?.timeControlStatus == .playing
		if !isRemoteCommandCenterSetup {
			ignoreQueuedCommandsUntil = ProcessInfo.processInfo.systemUptime + 0.5
		}
		sendCarPlayEvent(["type": "ITEM_SELECTED", "itemId": itemId])
		if let pendingBook { showPendingBook(pendingBook) }
	}

	@objc private func handleCarPlayChapterSelected(_ notification: Notification) {
		// Until the tapped book loads, the chapters are still the previous book's.
		guard let chapterId = notification.userInfo?[CarPlayNotification.itemIdKey] as? Int, pendingBook == nil else { return }
		sendCarPlayEvent(["type": "CHAPTER_SELECTED", "chapterId": chapterId])
	}

	@objc private func handleCarPlayRateSelected(_ notification: Notification) {
		guard let rate = notification.userInfo?[CarPlayNotification.itemIdKey] as? Double else { return }
		sendCarPlayEvent(["type": "RATE_SELECTED", "rate": rate])
	}

	@objc(carPlaySetShelves:)
	func carPlaySetShelves(_ shelves: NSArray) {
		CarPlayCoordinator.shared.setShelves((shelves as? [[String: Any]]) ?? [])
	}

	@objc(carPlaySetChapters:)
	func carPlaySetChapters(_ chapters: NSArray) {
		CarPlayCoordinator.shared.setChapters((chapters as? [[String: Any]]) ?? [])
	}

	@objc(carPlaySetRates:)
	func carPlaySetRates(_ rates: NSArray) {
		let parsed = (rates as? [[String: Any]]) ?? []
		let values = parsed.compactMap { $0["value"] as? NSNumber }
		if !values.isEmpty {
			carPlaySupportedPlaybackRates = values
			refreshCarPlayPlaybackRateCommand(values)
		}
		CarPlayCoordinator.shared.setRates(parsed)
	}

	/// Resolves after the delay. JS timers stop while the app is open in the car and the phone's
	/// screen is off; this one runs on the main queue (src/utils/reliable-timer.ts).
	@objc(wakeAfter:withResolver:withRejecter:)
	func wakeAfter(
		_ delayMs: Double,
		withResolver resolve: @escaping RCTPromiseResolveBlock,
		withRejecter reject: @escaping RCTPromiseRejectBlock
	) {
		DispatchQueue.main.asyncAfter(deadline: .now() + max(0, delayMs) / 1000) { resolve(nil) }
	}

	@objc(carPlayLog:)
	func carPlayLog(_ message: NSString) {
		// JS-side CarPlay breadcrumbs. console.log never reaches the device
		// syslog in Release builds (RCTLog's release threshold is error), so
		// the CarPlay service mirrors its logs through this method: one
		// unified `[CarPlay]` stream in Console/idevicesyslog on hardware.
		carPlayDebugLog("[CarPlay][JS] \(message)")
	}

	@objc(carPlayShowAlert:)
	func carPlayShowAlert(_ message: NSString) {
		CarPlayCoordinator.shared.showAlert(message as String)
	}

	@objc(carPlayBeginStart)
	func carPlayBeginStart() {
		CarPlayCoordinator.shared.beginStart()
	}

	@objc(carPlayEndStart)
	func carPlayEndStart() {
		CarPlayCoordinator.shared.endStart()
	}

	@objc(carPlayGetStatus:withRejecter:)
	func carPlayGetStatus(
		_ resolve: @escaping RCTPromiseResolveBlock,
		withRejecter reject: RCTPromiseRejectBlock
	) {
		resolve(["connected": CarPlayCoordinator.shared.isConnected])
	}

	private func setupAudioSessionInterruptionObserver() {
        removeAudioSessionInterruptionObserver()
		// Register for audio session interruption notifications
		NotificationCenter.default.addObserver(
			self,
			selector: #selector(handleAudioSessionInterruption(_:)),
			name: AVAudioSession.interruptionNotification,
			object: nil
		)

		log("Registered for audio session interruption notifications")
	}

	private func removeAudioSessionInterruptionObserver() {
		NotificationCenter.default.removeObserver(
			self,
			name: AVAudioSession.interruptionNotification,
			object: nil
		)
	}

    @objc private func handleAudioRouteChange(_ notice: Notification) {
        runOnMain {
            self.captureListeningPosition(reason: "route-change")
            if (notice.userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt) == AVAudioSession.RouteChangeReason.oldDeviceUnavailable.rawValue {
                self.pause()
            }
        }
    }

    @objc private func handleAudioSessionInterruption(_ notification: Notification) {
        runOnMain { [weak self] in
            guard let self, let userInfo = notification.userInfo,
                  let raw = userInfo[AVAudioSessionInterruptionTypeKey] as? UInt,
                  let type = AVAudioSession.InterruptionType(rawValue: raw) else { return }
            switch type {
            case .began:
                // iOS reports a suspension of an app with an active session as an interruption
                // that never ends. Latching it would block every later Play until relaunch.
                if self.isSuspensionInterruption(userInfo) {
                    self.listeningWriter.async { [weak self] in
                        self?.listeningLedger?.trace("interruption-ignored", ["reason": "app-was-suspended"])
                    }
                    return
                }
                if !self.interruptionActive {
                    self.interruptionActive = true
                    self.requestedPlayback.interrupted = true
                    self.wasPlayingBeforeInterruption = self.requestedPlayback.playing
                }
                self.transportReason = "interruption"
                self.awaitingBufferRecovery = false
                self.player?.pause()
                self.captureListeningPosition(reason: "interruption")
                self.stopTimer()
                self.sendPausedStateEvent()
                self.updateNowPlayingInfo(rate: 0, playbackState: .paused)
                // JS may not run again before iOS suspends the app (another app now
                // owns audio), so the widget must not keep claiming "playing".
                AudioWidgetBridge.markWidgetPaused()
            case .ended:
                guard self.interruptionActive else { return }
                self.interruptionActive = false
                let options = AVAudioSession.InterruptionOptions(rawValue: userInfo[AVAudioSessionInterruptionOptionKey] as? UInt ?? 0)
                let resume = self.wasPlayingBeforeInterruption && self.requestedPlayback.playing && options.contains(.shouldResume)
                self.wasPlayingBeforeInterruption = false
                self.requestedPlayback.endInterruption(shouldResume: resume)
                if resume { self.applyRequestedPlayback() }
                else {
                    self.shouldBePlaying = false
                    self.transportReason = "interruption-ended-paused"; self.sendPausedStateEvent()
                }
            @unknown default: break
            }
        }
    }

    private func isSuspensionInterruption(_ userInfo: [AnyHashable: Any]) -> Bool {
        if #available(iOS 14.5, *),
           let raw = userInfo[AVAudioSessionInterruptionReasonKey] as? UInt,
           AVAudioSession.InterruptionReason(rawValue: raw) == .appWasSuspended { return true }
        return (userInfo[AVAudioSessionInterruptionWasSuspendedKey] as? Bool) ?? false
    }

    /// An explicit Play ends any interruption whose `.ended` notice never arrived. If the
    /// interruption is still real, session activation fails and reports it instead of a silent no-op.
    private func clearStaleInterruption(_ source: String) {
        guard interruptionActive || requestedPlayback.interrupted else { return }
        interruptionActive = false
        requestedPlayback.interrupted = false
        wasPlayingBeforeInterruption = false
        listeningWriter.async { [weak self] in
            self?.listeningLedger?.trace("interruption-cleared", ["source": source])
        }
    }

    /// After a media-services reset every AVPlayer and the session configuration are invalid.
    /// Rebuild the current load in place at its last known position, preserving requested intent.
    @objc private func handleMediaServicesReset(_ notification: Notification) {
        runOnMain {
            self.interruptionActive = false
            self.requestedPlayback.interrupted = false
            self.wasPlayingBeforeInterruption = false
            let track = self.currentTrack
            let wasActiveLoad = track != nil && self.player != nil
            let receiptMs = self.listeningReceipt?["trackIdentity"] as? String == track?["id"] as? String
                ? self.getDouble(self.listeningReceipt?["trackPositionMs"]) : nil
            let positionMs = receiptMs ?? self.lastObservedPosition * 1000
            // Drop the dead player before reloading so no capture reads its invalid clock.
            self.listeningTimer?.invalidate(); self.listeningTimer = nil
            self.prepareForNewPlayback()
            self.player = nil
            self.transportReason = "media-services-reset"
            self.listeningWriter.async { [weak self] in
                self?.listeningLedger?.trace("media-services-reset", ["rebuild": wasActiveLoad, "positionMs": positionMs])
            }
            guard wasActiveLoad, let track, let lastOptions = self.lastLoadOptions else { return }
            let options = lastOptions.mutableCopy() as! NSMutableDictionary
            options["startTimeMs"] = positionMs
            options["positionIntent"] = "resume"
            options.removeObject(forKey: "positionCommandId")
            // Carry the current request so play() keeps user intent instead of resetting it.
            options["playbackRequestCommandId"] = self.requestedPlayback.commandId ?? UUID().uuidString
            options["playbackTargetId"] = self.requestedPlayback.loadedTargetId
            options["autoPlay"] = self.requestedPlayback.playing
            self.play(track: track, options: options)
        }
    }

    // MARK: Native listening position ledger
    private func ledgerOnWriter() throws -> ListeningPositionLedger {
        if let listeningLedger { return listeningLedger }
        let base = try FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
        let directory = base.appendingPathComponent("AudioProListeningPosition", isDirectory: true)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true,
                                               attributes: [.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication])
        let path = directory.appendingPathComponent("positions.sqlite").path
        let ledger = try ListeningPositionLedger(path: path)
        for suffix in ["", "-wal", "-shm"] where FileManager.default.fileExists(atPath: path + suffix) {
            try FileManager.default.setAttributes([.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication], ofItemAtPath: path + suffix)
        }
        listeningLedger = ledger
        return ledger
    }
    private func metadata() -> [String: Any] {
        var fields: [String: Any] = ["loadId": loadId as Any? ?? NSNull(), "initialSeekPending": initialSeekPending || pendingSeekCommand != nil,
                                   "reason": transportReason, "shouldBePlaying": shouldBePlaying,
                                   "interruptionActive": interruptionActive,
                                   "requestedPlaybackState": requestedPlayback.playing ? "playing" : "paused",
                                   "playbackRequestCommandId": requestedPlayback.commandId as Any? ?? NSNull(),
                                   "playbackRequestRevision": requestedPlayback.revision,
                                   "playbackTargetId": requestedPlayback.targetId as Any? ?? NSNull(),
                                   "monotonicTimeMs": ProcessInfo.processInfo.systemUptime * 1000,
                                   "positionSequence": listeningReceipt?["sequence"] ?? 0]
        if let nativeReadyMs { fields["nativeReadyMs"] = nativeReadyMs }
        if let seekMs { fields["seekMs"] = seekMs }
        if let playingMs { fields["playingMs"] = playingMs }
        if let lease = listeningLease {
            fields.merge(lease.scope.fields) { _, new in new }
            fields["playbackGeneration"] = lease.generation; fields["positionRevision"] = lease.revision
        }
        return fields
    }
    private func snapshot() -> [String: Any] {
        let info = getPlaybackInfo()
        let item = player?.currentItem
        let transfer = accessLogTransferStats(for: item)
        let isRecoveringBuffer = (awaitingBufferRecovery || unexplainedPauseAt != nil) && shouldBePlaying && requestedPlayback.mayStart && !interruptionActive
        var fields = metadata()
        fields["state"] = isInErrorState || persistenceFailed ? STATE_ERROR : initialSeekPending ? STATE_LOADING : transportReason == "stalled" ? STATE_LOADING : interruptionActive ? STATE_PAUSED : player?.timeControlStatus == .playing ? STATE_PLAYING : (player?.timeControlStatus == .waitingToPlayAtSpecifiedRate || isRecoveringBuffer) ? STATE_LOADING : currentTrack == nil ? STATE_IDLE : STATE_PAUSED
        fields["position"] = info.position; fields["duration"] = info.duration
        fields["trackId"] = currentTrack?["id"] ?? NSNull()
        fields["monotonicTimeMs"] = ProcessInfo.processInfo.systemUptime * 1000
        fields["bufferedEndMs"] = Int(round(totalBufferedDurationSeconds(for: item) * 1000))
        fields["bytesTransferred"] = transfer.bytes
        fields["mediaRequests"] = transfer.requests
        return fields
    }
    private func savingFailed(_ error: Error, generation: Int64?) {
        guard generation == nil || listeningLease?.generation == generation else { return }
        isPreparingLoad = false
        initialSeekPending = false
        pendingSeekCommand = nil
        persistenceFailed = true; shouldBePlaying = false; player?.pause()
        transportReason = "position-save-failed"; sendStateEvent(state: STATE_ERROR, track: currentTrack)
        emitPlaybackError("Unable to save listening position. Playback paused to preserve your place.", code: 901)
    }
    private func captureListeningPosition(reason: String, commandId: String? = nil,
                                          completion: ((Result<[String: Any]?, Error>) -> Void)? = nil) {
        guard captureEnabled, let lease = listeningLease, (!initialSeekPending || reason == "initial-seek-complete"), let player,
              player.currentTime().seconds.isFinite else { completion?(.success(nil)); return }
        if pendingSeekCommand != nil && reason != "initial-seek-complete" && reason != "seek-complete" {
            completion?(.success(nil)); return
        }
        if reason == "periodic" && periodicSavePending { return }
        if reason == "periodic" { periodicSavePending = true }
        let trackMs = reason == "natural-completion" && getPlaybackInfo().duration > 0
            ? Double(getPlaybackInfo().duration) : max(0, player.currentTime().seconds * 1000)
        let offset = getDouble(listeningContext?["trackStartOffsetMs"]) ?? 0
        let duration = getDouble(listeningContext?["durationMs"]) ?? Double(getPlaybackInfo().duration)
        let identity = currentTrack?["id"] as? String ?? ""
        let capturedAt = Date().timeIntervalSince1970 * 1000
        let capturedMonotonic = ProcessInfo.processInfo.systemUptime
        let finished = reason == "natural-completion" && duration > 0 && offset + trackMs >= duration - 1000
        var backgroundTask: UIBackgroundTaskIdentifier = .invalid
        if reason != "periodic" && UIApplication.shared.applicationState != .active {
            backgroundTask = UIApplication.shared.beginBackgroundTask(withName: "Listening position") {
                if backgroundTask != .invalid { UIApplication.shared.endBackgroundTask(backgroundTask); backgroundTask = .invalid }
            }
        }
        listeningWriter.async { [weak self] in
            guard let self else { return }
            let result: Result<[String: Any]?, Error>
            do { result = .success(try self.ledgerOnWriter().commit(lease, positionMs: offset + trackMs,
                    trackPositionMs: trackMs, offsetMs: offset, trackId: identity, durationMs: duration,
                    finished: finished, reason: reason, commandId: commandId,
                    capturedAt: capturedAt, capturedMonotonic: capturedMonotonic)) }
            catch { result = .failure(error) }
            DispatchQueue.main.async {
                if reason == "periodic" { self.periodicSavePending = false }
                if backgroundTask != .invalid { UIApplication.shared.endBackgroundTask(backgroundTask); backgroundTask = .invalid }
                switch result {
                case .success(let record):
                    if self.listeningLease?.generation == lease.generation && self.listeningLease?.revision == lease.revision { self.listeningReceipt = record }
                case .failure(let error):
                    if case ListeningLedgerError.stale = error {
                        if self.listeningLease?.generation == lease.generation && self.listeningLease?.revision == lease.revision &&
                           self.pendingSeekCommand == nil && !self.isPreparingLoad {
                            self.shouldBePlaying = false; self.player?.pause()
                            self.transportReason = "ownership-superseded"; self.sendPausedStateEvent()
                        }
                        break
                    }
                    self.savingFailed(error, generation: lease.generation)
                }
                completion?(result)
            }
        }
    }
    private func totalBufferedDurationSeconds(for item: AVPlayerItem?) -> Double {
        guard let item else { return 0 }
        var total: Double = 0
        for value in item.loadedTimeRanges {
            let range = value.timeRangeValue
            let duration = range.duration.seconds
            if duration.isFinite && duration > 0 {
                total += duration
            }
        }
        return total
    }
    private func bufferedAheadSeconds(for item: AVPlayerItem?, at position: Double) -> Double {
        guard let item, position.isFinite else { return 0 }
        var maxAhead: Double = 0
        for value in item.loadedTimeRanges {
            let range = value.timeRangeValue
            let start = range.start.seconds
            let duration = range.duration.seconds
            guard start.isFinite, duration.isFinite, duration > 0 else { continue }
            let end = start + duration
            // Allow 0.5s tolerance for keyframe/packet boundary alignment around the playhead.
            if start <= position + 0.5 && end > position {
                maxAhead = max(maxAhead, end - position)
            }
        }
        return maxAhead
    }
    private func accessLogTransferStats(for item: AVPlayerItem?) -> (bytes: Int64, requests: Int) {
        guard let events = item?.accessLog()?.events, !events.isEmpty else { return (0, 0) }
        var totalBytes: Int64 = 0
        var totalRequests = 0
        for event in events {
            if event.numberOfBytesTransferred > 0 {
                totalBytes += event.numberOfBytesTransferred
            }
            if event.numberOfMediaRequests > 0 {
                totalRequests += event.numberOfMediaRequests
            }
        }
        return (totalBytes, totalRequests)
    }
    private func describeItemStatus(_ item: AVPlayerItem?) -> String {
        guard let item else { return "nil" }
        switch item.status {
        case .unknown: return "unknown"
        case .readyToPlay: return "readyToPlay"
        case .failed: return "failed"
        @unknown default: return "other"
        }
    }
    private func describeTimeControlStatus(_ player: AVPlayer?) -> String {
        guard let player else { return "nil" }
        switch player.timeControlStatus {
        case .paused: return "paused"
        case .waitingToPlayAtSpecifiedRate: return "waiting"
        case .playing: return "playing"
        @unknown default: return "other"
        }
    }
    private func logStreamStartSummary(outcome: String, stage: String? = nil, reason: String? = nil) {
        guard !loggedStreamStartOutcome, loadStartedAt > 0 else { return }
        loggedStreamStartOutcome = true
        let elapsedMs = Int(round((ProcessInfo.processInfo.systemUptime - loadStartedAt) * 1000))
        let item = player?.currentItem
        let currentPos = player?.currentTime().seconds ?? 0
        let totalBufferedMs = Int(round(totalBufferedDurationSeconds(for: item) * 1000))
        let bufferedAheadMs = Int(round(bufferedAheadSeconds(for: item, at: currentPos) * 1000))
        let transfer = accessLogTransferStats(for: item)
        let trackId = (currentTrack?["id"] as? String) ?? "unknown"
        let readyStr = nativeReadyMs.map(String.init) ?? "nil"
        let seekStr = seekMs.map(String.init) ?? "nil"
        let playingStr = playingMs.map(String.init) ?? "nil"
        let moveStr = firstMovementMs.map(String.init) ?? "nil"
        var parts = [
            "outcome=\(outcome)",
            "track=\(trackId)",
            "elapsedMs=\(elapsedMs)",
            "nativeReadyMs=\(readyStr)",
            "seekMs=\(seekStr)",
            "playingMs=\(playingStr)",
            "firstMovementMs=\(moveStr)",
            "itemStatus=\(describeItemStatus(item))",
            "tc=\(describeTimeControlStatus(player))",
            "bufferedAheadMs=\(bufferedAheadMs)",
            "totalBufferedMs=\(totalBufferedMs)",
            "bytes=\(transfer.bytes)",
            "requests=\(transfer.requests)"
        ]
        if let stage { parts.append("stage=\(stage)") }
        if let reason { parts.append("reason=\(reason)") }
        if let errEvent = item?.errorLog()?.events.last {
            parts.append("errCode=\(errEvent.errorStatusCode)")
            if let comment = errEvent.errorComment { parts.append("errComment=\(comment)") }
        }
        os_log("[AudioPro][stream-start] %{public}@", log: streamStartOSLog, type: .default, parts.joined(separator: " "))
    }
    private func checkInitialPrepareTimeout(now: TimeInterval) {
        guard initialSeekPending, !isInErrorState, !persistenceFailed, loadStartedAt > 0 else { return }
        let item = player?.currentItem
        let totalBuffered = totalBufferedDurationSeconds(for: item)
        let transfer = accessLogTransferStats(for: item)
        if totalBuffered > lastPrepareBufferedSeconds + 0.05 ||
            transfer.bytes > lastPrepareBytesTransferred ||
            transfer.requests > lastPrepareMediaRequests {
            lastPrepareBufferedSeconds = max(lastPrepareBufferedSeconds, totalBuffered)
            lastPrepareBytesTransferred = max(lastPrepareBytesTransferred, transfer.bytes)
            lastPrepareMediaRequests = max(lastPrepareMediaRequests, transfer.requests)
            lastPrepareProgressAt = now
        }
        let totalElapsed = now - loadStartedAt
        let idleElapsed = now - lastPrepareProgressAt
        // For progressive HTTP files (M4B/MP3 direct-play), AVFoundation leaves both
        // loadedTimeRanges and accessLog() empty until item.status transitions from
        // .unknown to .readyToPlay (while downloading headers / tail moov atom).
        // Do not apply the shorter idle kill-switch during .unknown; let AVFoundation
        // either fail natively or finish within prepareMaxTimeoutSeconds (60s).
        let itemIsReady = item?.status == .readyToPlay
        let idleExceeded = itemIsReady && idleElapsed >= prepareIdleTimeoutSeconds
        let maxExceeded = totalElapsed >= prepareMaxTimeoutSeconds
        if maxExceeded || idleExceeded {
            let reason = maxExceeded ? "prepare-max-timeout" : "prepare-idle-timeout"
            let stage = nativeReadyMs == nil ? "readyToPlay" : "initialSeek"
            logStreamStartSummary(outcome: "failed", stage: stage, reason: reason)
            shouldBePlaying = false
            awaitingBufferRecovery = false
            player?.pause()
            transportReason = "initial-seek-timeout"
            sendStateEvent(state: STATE_ERROR, track: currentTrack)
            emitPlaybackError("Audio did not become ready; saved listening position retained")
            isInErrorState = true
            // The seek may still land later. It must find its command gone, so it can
            // neither save a position nor start playback.
            releaseFailedSeek()
            // After the release: cancelling runs the seek's completion handler.
            item?.cancelPendingSeeks()
        }
    }
    private func remainingSeconds(for item: AVPlayerItem?, at position: Double) -> Double? {
        guard let duration = item?.duration.seconds, duration.isFinite, position.isFinite else { return nil }
        return max(0, duration - position)
    }
    /// Counts one stall per interruption of audible playback, never the initial buffering.
    private func armBufferRecovery() {
        if !awaitingBufferRecovery && hasObservedMovementForLoad {
            rebufferPolicy.recordStall(now: ProcessInfo.processInfo.systemUptime)
        }
        awaitingBufferRecovery = true
    }
    private func restartIfBuffered(player: AVPlayer, item: AVPlayerItem, position: Double, now: TimeInterval) {
        guard player.timeControlStatus != .playing, now - lastBufferRecoveryAttemptAt >= 0.5,
              rebufferPolicy.canRestart(
                bufferedAhead: bufferedAheadSeconds(for: item, at: position),
                remaining: remainingSeconds(for: item, at: position),
                speed: Double(currentPlaybackSpeed),
                likelyToKeepUp: item.isPlaybackLikelyToKeepUp,
                bufferFull: item.isPlaybackBufferFull,
                secondsSinceGrowth: now - lastBufferProgressAt) else { return }
        lastBufferRecoveryAttemptAt = now
        player.playImmediately(atRate: currentPlaybackSpeed)
        noMovementSince = now
        lastBufferProgressAt = now
    }
    /// A silent app loses its background audio time, so iOS could suspend it before the buffer
    /// refills. Hold the short extra time iOS grants for as long as playback is rebuffering.
    private func updateRebufferBackgroundTask() {
        if awaitingBufferRecovery {
            guard rebufferBackgroundTask == .invalid else { return }
            rebufferBackgroundTask = UIApplication.shared.beginBackgroundTask(withName: "Audio rebuffering") { [weak self] in
                self?.endRebufferBackgroundTask()
            }
        } else {
            endRebufferBackgroundTask()
        }
    }
    private func endRebufferBackgroundTask() {
        guard rebufferBackgroundTask != .invalid else { return }
        UIApplication.shared.endBackgroundTask(rebufferBackgroundTask)
        rebufferBackgroundTask = .invalid
    }
    private func handleBufferProgressUpdate(for item: AVPlayerItem) {
        guard player?.currentItem === item, !isInErrorState, !persistenceFailed else { return }
        let now = ProcessInfo.processInfo.systemUptime
        let totalBuffered = totalBufferedDurationSeconds(for: item)
        if totalBuffered > lastTotalBufferedSeconds + 0.05 {
            lastTotalBufferedSeconds = totalBuffered
            lastBufferProgressAt = now
        }
        if initialSeekPending && totalBuffered > lastPrepareBufferedSeconds + 0.05 {
            lastPrepareBufferedSeconds = totalBuffered
            lastPrepareProgressAt = now
        }
        guard awaitingBufferRecovery,
              shouldBePlaying,
              requestedPlayback.mayStart,
              !interruptionActive,
              !isPreparingLoad,
              !initialSeekPending,
              pendingSeekCommand == nil,
              let player else { return }
        let position = player.currentTime().seconds
        restartIfBuffered(player: player, item: item, position: position, now: now)
    }
    private func startListeningCapture() {
        listeningTimer?.invalidate()
        let now = ProcessInfo.processInfo.systemUptime
        noMovementSince = now
        lastBufferProgressAt = now
        lastTotalBufferedSeconds = totalBufferedDurationSeconds(for: player?.currentItem)
        lastObservedPosition = player?.currentTime().seconds ?? 0
        listeningTimer = Timer(timeInterval: 1, repeats: true) { [weak self] _ in
            guard let self else { return }
            let now = ProcessInfo.processInfo.systemUptime
            if self.initialSeekPending {
                self.checkInitialPrepareTimeout(now: now)
                return
            }
            let position = self.player?.currentTime().seconds ?? 0
            if position.isFinite && abs(position - self.lastObservedPosition) > 0.05 {
                let movedForward = position > self.lastObservedPosition + 0.05
                self.lastObservedPosition = position
                self.noMovementSince = now
                self.lastBufferProgressAt = now
                // The position may have moved just before a stall; only running audio ends one.
                let isPlayingNow = self.player?.timeControlStatus == .playing
                if isPlayingNow { self.awaitingBufferRecovery = false }
                // Only count real audible forward movement while playing — never an initial
                // seek jump or a paused seek landing — as the first playback movement.
                if !self.hasObservedMovementForLoad && movedForward && isPlayingNow {
                    self.hasObservedMovementForLoad = true
                    if self.loadStartedAt > 0 {
                        self.firstMovementMs = Int(round((now - self.loadStartedAt) * 1000))
                        self.logStreamStartSummary(outcome: "playing")
                    }
                    if let artworkTask = self.deferredArtworkTask {
                        self.deferredArtworkTask = nil
                        artworkTask()
                    }
                }
                if self.transportReason == "stalled" || self.transportReason == "buffering" {
                    self.publishTransport()
                }
            } else if self.shouldBePlaying && self.requestedPlayback.mayStart && !self.isPreparingLoad && !self.interruptionActive {
                let item = self.player?.currentItem
                let totalBuffered = self.totalBufferedDurationSeconds(for: item)
                if totalBuffered > self.lastTotalBufferedSeconds + 0.05 {
                    self.lastTotalBufferedSeconds = totalBuffered
                    self.lastBufferProgressAt = now
                }
                // With automaticallyWaitsToMinimizeStalling = false, an empty buffer at
                // startup or mid-playback drops AVPlayer to rate 0 / .paused and does not
                // auto-resume without an explicit playImmediately() once data arrives.
                if let player = self.player,
                   let item,
                   !self.persistenceFailed,
                   self.pendingSeekCommand == nil,
                   player.timeControlStatus != .playing {
                    // Nothing claimed this stop as a pause, so playback is still wanted.
                    if let pausedAt = self.unexplainedPauseAt,
                       now - pausedAt >= RebufferPolicy.unexplainedPauseGraceSeconds {
                        self.unexplainedPauseAt = nil
                        self.awaitingBufferRecovery = true
                    }
                    if self.awaitingBufferRecovery {
                        self.restartIfBuffered(player: player, item: item, position: position, now: now)
                    }
                }
                // Before the first audible movement of a new load, waitForNativeMovement
                // supervises the initial start budget (20s idle / 30s max). Avoid firing
                // the 5s mid-playback "stalled" recovery loop during initial buffering.
                if self.hasObservedMovementForLoad {
                    let bufferGrowing = now - self.lastBufferProgressAt < 5
                    let isActivelyBuffering =
                        self.awaitingBufferRecovery ||
                        self.player?.timeControlStatus == .waitingToPlayAtSpecifiedRate ||
                        self.transportReason == "buffering" ||
                        item?.isPlaybackBufferEmpty == true ||
                        bufferGrowing
                    let stallThreshold: TimeInterval = isActivelyBuffering ? 15 : 5
                    let idleReference = isActivelyBuffering ? self.lastBufferProgressAt : self.noMovementSince
                    if now - self.noMovementSince >= 5 && now - idleReference >= stallThreshold {
                        self.transportReason = "stalled"
                        self.sendStateEvent(state: self.STATE_LOADING, track: self.currentTrack)
                    }
                }
            }
            if self.player?.timeControlStatus == .playing { self.captureListeningPosition(reason: "periodic") }
        }
        if let listeningTimer { RunLoop.main.add(listeningTimer, forMode: .common) }
    }
    @objc(getListeningPosition:withResolver:withRejecter:)
    func getListeningPosition(_ payload: NSDictionary, resolve: @escaping RCTPromiseResolveBlock, reject: @escaping RCTPromiseRejectBlock) {
        guard let scope = ListeningScope(payload as? [String: Any] ?? [:]) else { reject("INVALID_SCOPE", "Listening position requires owner and playable identity", nil); return }
        listeningWriter.async { [weak self] in
            do { resolve(try self?.ledgerOnWriter().read(scope) ?? NSNull()) }
            catch { reject("POSITION_READ_FAILED", "Unable to read saved listening position", error) }
        }
    }
    @objc(getPlaybackSnapshot:withRejecter:)
    func getPlaybackSnapshot(_ resolve: @escaping RCTPromiseResolveBlock, reject: @escaping RCTPromiseRejectBlock) {
        runOnMain { resolve(self.snapshot()) }
    }
    @objc(checkpointListeningPosition:withResolver:withRejecter:)
    func checkpointListeningPosition(_ reason: String, resolve: @escaping RCTPromiseResolveBlock, reject: @escaping RCTPromiseRejectBlock) {
        runOnMain {
            self.captureListeningPosition(reason: reason) { result in
                switch result { case .success(let record): resolve(record as Any? ?? NSNull())
                case .failure(let error): reject("POSITION_SAVE_FAILED", "Listening position was not committed", error) }
            }
        }
    }
    @objc(setListeningPositionCaptureEnabled:withResolver:withRejecter:)
    func setListeningPositionCaptureEnabled(_ enabled: Bool, resolve: @escaping RCTPromiseResolveBlock, reject: @escaping RCTPromiseRejectBlock) {
        runOnMain {
            if enabled { self.captureEnabled = self.listeningLease != nil; resolve(true); return }
            self.captureListeningPosition(reason: "temporary-preview") { result in
                switch result { case .success: self.captureEnabled = false; resolve(true)
                case .failure(let error): reject("POSITION_SAVE_FAILED", "Cannot enter preview until listening position is saved", error) }
            }
        }
    }
    @objc(setListeningPosition:withResolver:withRejecter:)
    func setListeningPosition(_ payload: NSDictionary, resolve: @escaping RCTPromiseResolveBlock, reject: @escaping RCTPromiseRejectBlock) {
        let fields = payload as? [String: Any] ?? [:]
        guard let scope = ListeningScope(fields), let position = getDouble(fields["positionMs"]), position.isFinite, position >= 0 else { reject("INVALID_POSITION", "Invalid listening position", nil); return }
        runOnMain {
            let live = self.listeningLease
            if live?.scope == scope { self.player?.pause(); self.shouldBePlaying = false }
            self.listeningWriter.async {
                do {
                    let ledger = try self.ledgerOnWriter()
                    let record = try ledger.setExplicit(scope, positionMs: position,
                        durationMs: self.getDouble(fields["durationMs"]) ?? 0,
                        finished: self.getBool(fields["isFinished"]) ?? false,
                        reason: fields["reason"] as? String ?? "explicit-command",
                        commandId: fields["commandId"] as? String ?? UUID().uuidString)
                    DispatchQueue.main.async {
                        if live?.scope == scope, self.listeningLease?.generation == live?.generation {
                            if let generation = (record["playbackGeneration"] as? NSNumber)?.int64Value,
                               let revision = (record["positionRevision"] as? NSNumber)?.int64Value {
                                self.listeningLease = ListeningLease(scope: scope, generation: generation, revision: revision)
                            }
                            self.listeningReceipt = record
                            // State commands alter saved progress; old live samples must not overwrite it.
                            self.captureEnabled = false
                        }
                        resolve(record)
                    }
                } catch { reject("POSITION_SAVE_FAILED", "Listening position command was not committed", error) }
            }
        }
    }
    @objc(acknowledgeListeningPosition:withResolver:withRejecter:)
    func acknowledgeListeningPosition(_ payload: NSDictionary, resolve: @escaping RCTPromiseResolveBlock, reject: @escaping RCTPromiseRejectBlock) {
        let fields = payload as? [String: Any] ?? [:]
        guard let scope = ListeningScope(fields), let sequence = fields["sequence"] as? NSNumber, let kind = fields["kind"] as? String else { reject("INVALID_ACK", "Invalid listening position acknowledgement", nil); return }
        listeningWriter.async {
            do { resolve(try self.ledgerOnWriter().acknowledge(scope, sequence: sequence.int64Value, kind: kind) as Any? ?? NSNull()) }
            catch { reject("POSITION_ACK_FAILED", "Unable to acknowledge listening position", error) }
        }
    }
    @objc(getListeningPositionDiagnostics:withRejecter:)
    func getListeningPositionDiagnostics(_ resolve: @escaping RCTPromiseResolveBlock, reject: @escaping RCTPromiseRejectBlock) {
        listeningWriter.async {
            do {
                let ledger = try self.ledgerOnWriter()
                let legacy = UserDefaults.standard.dictionary(forKey: self.interruptionResumeDefaultsKey)
                let legacyIdentity = legacy?["trackId"] as? String
                let quarantine: [String: Any] = [
                    "positionMs": self.getDouble(legacy?["positionMs"]) as Any? ?? NSNull(),
                    "timestamp": self.getDouble(legacy?["timestamp"]) as Any? ?? NSNull(),
                    "trackIdentity": legacyIdentity?.contains("://") == true ? "redacted" : legacyIdentity as Any? ?? NSNull(),
                    "ownerAssociation": "unproven"
                ]
                resolve(["entries": ledger.diagnostics, "failedWrites": ledger.failedWrites, "storage": "sqlite-wal-full",
                         "legacyUnscopedEvidenceRetained": legacy != nil,
                         "legacyUnscopedEvidence": legacy != nil ? quarantine as Any : NSNull()])
            }
            catch { reject("POSITION_DIAGNOSTICS_FAILED", "Unable to open listening position diagnostics", error) }
        }
    }

	////////////////////////////////////////////////////////////
	// MARK: - Debug Logging Helper
	////////////////////////////////////////////////////////////

	private func log(_ items: Any...) {
		guard settingDebug else { return }

		if !settingDebugIncludeProgress && items.count > 0 {
			if let firstItem = items.first, "\(firstItem)" == EVENT_TYPE_PROGRESS {
				return
			}
		}

		print("~~~ [AudioPro]", items.map { "\($0)" }.joined(separator: " "))
	}

	private func sendEvent(type: String, track: Any?, payload: [String: Any]?) {
		guard hasListeners else { return }

		var body: [String: Any] = [
			"type": type,
			"track": track as Any
		]

		if let payload = payload {
			var enriched = payload
            enriched.merge(metadata()) { _, new in new }
            body["payload"] = enriched
		}

		log(type)

		sendEvent(withName: EVENT_NAME, body: body)
	}


	////////////////////////////////////////////////////////////
	// MARK: - Timers & Progress Updates
	////////////////////////////////////////////////////////////

	private func startProgressTimer() {
		DispatchQueue.main.async {
			self.timer?.invalidate()
			self.sendProgressNoticeEvent()
			let timer = Timer(timeInterval: self.settingProgressInterval, repeats: true) { [weak self] _ in
				self?.sendProgressNoticeEvent()
			}
			self.timer = timer
			RunLoop.main.add(timer, forMode: .common)
		}
	}

	private func stopTimer() {
		DispatchQueue.main.async {
			self.timer?.invalidate()
			self.timer = nil
		}
	}

	private func sendProgressNoticeEvent() {
        guard pendingSeekCommand == nil, !initialSeekPending,
              let player = player, let _ = player.currentItem, player.rate != 0 else { return }
		let info = getPlaybackInfo()

		let payload: [String: Any] = [
			"position": info.position,
			"duration": info.duration
		]
		sendEvent(type: EVENT_TYPE_PROGRESS, track: info.track, payload: payload)

		// Keep MPNowPlayingInfoCenter truthful while playing. Consumers that
		// don't extrapolate reliably (CarPlay Now Playing, some head units)
		// otherwise show a frozen progress bar, and a stale rate makes the
		// play/pause button state wrong.
		let currentTime = player.currentTime().seconds
		if currentTime.isFinite {
			updateNowPlayingInfo(time: currentTime, rate: player.rate)
		}
	}

	////////////////////////////////////////////////////////////
	// MARK: - Playback Control (Play, Pause, Resume, Stop)
	////////////////////////////////////////////////////////////

	/// Prepares the player for new playback without emitting state changes or destroying the media session
	/// - This function:
	/// - Pauses the player if it's playing
	/// - Removes KVO observers from the previous AVPlayerItem
	/// - Stops the progress timer
	/// - Does not emit any state or clear currentTrack
	/// - Does not destroy the media session
	private func prepareForNewPlayback() {
        deferredArtworkTask = nil
        awaitingBufferRecovery = false
        hasObservedMovementForLoad = false
        timeControlObservation = nil
        loadedTimeRangesObservation = nil
        likelyToKeepUpObservation = nil
        itemNotificationTokens.forEach { NotificationCenter.default.removeObserver($0) }
        itemNotificationTokens.removeAll()
        // Pause the player if it's playing
		player?.pause()

		// Stop the progress timer
		stopTimer()

		// Remove KVO observers from the previous AVPlayerItem
		if let player = player {
			if isRateObserverAdded {
				player.removeObserver(self, forKeyPath: "rate")
				isRateObserverAdded = false
			}
			if let currentItem = player.currentItem, isStatusObserverAdded {
				currentItem.removeObserver(self, forKeyPath: "status")
				isStatusObserverAdded = false
			}
		}

		// Remove playback ended notification observer
		NotificationCenter.default.removeObserver(self, name: .AVPlayerItemDidPlayToEndTime, object: player?.currentItem)
	}

	@objc(play:withOptions:)
    func play(track: NSDictionary, options: NSDictionary) {
        AudioWidgetBridge.trace("AudioPro play() load start autoPlay=\(options["autoPlay"] ?? "nil")")
        runOnMain {
            self.loadSerial += 1
            let serial = self.loadSerial
            self.isPreparingLoad = true
            let autoPlay = self.getBool(options["autoPlay"]) ?? true
            // Freeze initial intent before asynchronous disk work; a later pause must win.
            if autoPlay { self.clearStaleInterruption("load") }
            self.requestedPlayback.loadedTargetId = options["playbackTargetId"] as? String
            if let requestCommandId = options["playbackRequestCommandId"] as? String {
                if autoPlay {
                    // Authorize native auto-start once initial seek/ledger commit finishes
                    // ONLY IF this command is still the latest Play request (ADR-0042).
                    // A user/remote Pause or target change revokes startAllowed before start.
                    _ = self.requestedPlayback.allowStart(commandId: requestCommandId)
                } else {
                    self.requestedPlayback.startAllowed = false
                }
            } else {
                self.shouldBePlaying = autoPlay
                self.requestedPlayback.request(self.shouldBePlaying)
                self.requestedPlayback.startAllowed = self.shouldBePlaying
            }
            self.shouldBePlaying = self.requestedPlayback.playing
            self.player?.pause()
            self.captureListeningPosition(reason: "source-switch") { result in
                if case .failure(let error) = result {
                    if case ListeningLedgerError.stale = error {} else {
                        self.savingFailed(error, generation: self.listeningLease?.generation); return
                    }
                }
                guard self.loadSerial == serial else { return }
                let context = options["listeningContext"] as? [String: Any]
                let scope = context.flatMap { ListeningScope($0) }
                let enabled = self.getBool(context?["captureEnabled"]) ?? false
                if enabled && scope == nil { self.savingFailed(ListeningLedgerError.invalid, generation: nil); return }
                self.listeningWriter.async {
                    do {
                        let lease = scope != nil ? try self.ledgerOnWriter().activate(scope!) : nil
                        let record = scope != nil ? try self.ledgerOnWriter().read(scope!) : nil
                        let preparedOptions = options.mutableCopy() as! NSMutableDictionary
                        if let scope, options["positionIntent"] as? String == "relocate",
                           let command = options["positionCommandId"] as? String,
                           let confirmed = try self.ledgerOnWriter().confirmedCommandRecord(scope, commandId: command) {
                            // Retrying an already completed rewind must resolve current evidence, not rewind twice.
                            guard confirmed["trackIdentity"] as? String == track["id"] as? String else {
                                throw ListeningLedgerError.stale
                            }
                            preparedOptions["startTimeMs"] = confirmed["trackPositionMs"]
                            preparedOptions["positionIntent"] = "resume"
                        }
                        DispatchQueue.main.async {
                            guard self.loadSerial == serial else { return }
                            self.listeningLease = lease; self.listeningReceipt = record
                            self.listeningContext = context; self.captureEnabled = enabled
                            self.persistenceFailed = false
                            self.loadId = options["loadId"] as? String ?? UUID().uuidString
                            self.loadPositionIntent = preparedOptions["positionIntent"] as? String ?? "resume"
                            self.loadPositionCommandId = preparedOptions["positionCommandId"] as? String
                            self.initialSeekPending = true; self.pendingSeekCommand = nil
                            self.transportReason = "source-load"
                            self.playPrepared(track: track, options: preparedOptions)
                        }
                    } catch { DispatchQueue.main.async { self.savingFailed(error, generation: nil) } }
                }
            }
        }
    }
    private func playPrepared(track: NSDictionary, options: NSDictionary) {
        isPreparingLoad = false
        displacedNowPlayingInfo = nil
        lastLoadOptions = options
        let loadStartNow = ProcessInfo.processInfo.systemUptime
        loadStartedAt = loadStartNow
        lastPrepareProgressAt = loadStartNow
        lastPrepareBufferedSeconds = 0
        lastPrepareBytesTransferred = 0
        lastPrepareMediaRequests = 0
        awaitingBufferRecovery = false
        hasObservedMovementForLoad = false
        lastBufferRecoveryAttemptAt = 0
        rebufferPolicy.reset()
        nativeReadyMs = nil
        seekStartedAt = nil
        seekMs = nil
        playingMs = nil
        firstMovementMs = nil
        loggedStreamStartOutcome = false
		// Reset error state when playing a new track
		isInErrorState = false
		// Reset last emitted state when playing a new track
		lastEmittedState = ""
		// New session: force the next now-playing write to (re)publish the
		// CarPlay default playback rate so the rate label reflects this book,
		// not a stale value carried over from the previous one.
		lastPublishedCarPlayDefaultPlaybackRate = nil
		currentTrack = track
		settingDebug = getBool(options["debug"]) ?? false
		settingDebugIncludeProgress = getBool(options["debugIncludesProgress"]) ?? false
		let speed = Float(getDouble(options["playbackSpeed"]) ?? 1.0)
		let volume = Float(getDouble(options["volume"]) ?? 1.0)
		let autoPlay = getBool(options["autoPlay"]) ?? true
		pendingStartTimeMs = getDouble(options["startTimeMs"])

        // Resolve before choosing a file in JS. A resume may use this record only for the same file.
        if options["positionIntent"] as? String == "resume",
           listeningReceipt?["trackIdentity"] as? String == track["id"] as? String,
           let saved = getDouble(listeningReceipt?["trackPositionMs"]),
           ((listeningReceipt?["sequence"] as? NSNumber)?.int64Value ?? 0) > ((listeningReceipt?["syncedThroughSequence"] as? NSNumber)?.int64Value ?? 0),
           saved > (pendingStartTimeMs ?? 0) { pendingStartTimeMs = saved }
        pendingStartTimeMs = pendingStartTimeMs ?? 0

		applyConfigurationSettings(options)

		if let progressIntervalMs = getDouble(options["progressIntervalMs"]) {
			let intervalSeconds = progressIntervalMs / 1000.0
			settingProgressInterval = intervalSeconds
		} else {
			settingProgressInterval = 1.0
		}

		currentPlaybackSpeed = speed
		activeVolume = volume
		log("Play", track["title"] ?? "Unknown", "speed:", speed, "volume:", volume, "autoPlay:", autoPlay)

		if player != nil {
            prepareForNewPlayback()
		}

		guard
			let urlString = track["url"] as? String,
			let url = URL(string: urlString),
			let title = track["title"] as? String
		else {
			onError("Invalid track data")
			cleanup()
			return
		}
		// Artwork is cosmetic: a missing or malformed URI must not abort playback.
		let artworkUrl = (track["artwork"] as? String).flatMap { URL(string: $0) }

			do {
				let contentType = options["contentType"] as? String ?? "MUSIC"
				let mode: AVAudioSession.Mode = (contentType == "SPEECH") ? .spokenAudio : .default
				try AVAudioSession.sharedInstance().setCategory(.playback, mode: mode)

				// Set up audio session interruption observer
			setupAudioSessionInterruptionObserver()
		} catch {
			onError("Audio session setup failed: \(error.localizedDescription)")
			return
		}

		sendStateEvent(state: STATE_LOADING, position: 0, duration: 0, track: currentTrack)
        // shouldBePlaying was set when this load was requested. Do not overwrite a newer pause.

		let album = track["album"] as? String
		let artist = track["artist"] as? String

		// Update now playing info without resetting the entire dictionary
		// (on main — see updateNowPlayingInfo for why).
		let metadataLoadSerial = loadSerial
		DispatchQueue.main.async {
			guard self.loadSerial == metadataLoadSerial else { return }
			var nowPlayingInfo = MPNowPlayingInfoCenter.default().nowPlayingInfo ?? [String: Any]()
			nowPlayingInfo[MPMediaItemPropertyTitle] = title
			// The previous track's duration must not linger on the lock screen / CarPlay while
			// this one loads; the status observer publishes the new one at readyToPlay.
			nowPlayingInfo.removeValue(forKey: MPMediaItemPropertyPlaybackDuration)
			// Clear the prior cover when switching to a different artwork URI (or none) so a
			// failed/slow fetch never leaves the previous book's cover on Now Playing.
			if artworkUrl == nil || artworkUrl != self.lastArtworkUrl {
				// The small CarPlay cover stands in until this book's own artwork arrives.
				let tappedBook = self.tappedBook.flatMap { $0.id == self.requestedPlayback.loadedTargetId ? $0 : nil }
				nowPlayingInfo[MPMediaItemPropertyArtwork] = tappedBook.flatMap(self.carPlayArtwork(for:))
				self.lastArtworkUrl = nil
			}
			if let album = album {
				nowPlayingInfo[MPMediaItemPropertyAlbumTitle] = album
			}
			if let artist = artist {
				nowPlayingInfo[MPMediaItemPropertyArtist] = artist
			}
			MPNowPlayingInfoCenter.default().nowPlayingInfo = nowPlayingInfo
		}

		DispatchQueue.main.async {
			UIApplication.shared.beginReceivingRemoteControlEvents()
			self.setupRemoteTransportControls()
		}

		// Precise timing makes seeks land where the clock says they did. Without it,
		// AVFoundation seeks a VBR MP3 that lacks a Xing table by its average
		// bitrate, and on a book with long silences that lands many seconds past
		// the reported time — so everything keyed to position (Read-Along,
		// bookmarks, clips) trails the audio after any seek or resume.
		//
		// But on a remote file it makes AVFoundation read nearly the whole stream before
		// readyToPlay (~170 MB for a 6h MP3). Only VBR MP3s need it, so JS probes each
		// streamed file and passes preciseTiming: false for the rest. Local files keep it.
		let preciseTiming = url.isFileURL || (getBool(options["preciseTiming"]) ?? true)
		var assetOptions: [String: Any] = [AVURLAssetPreferPreciseDurationAndTimingKey: preciseTiming]

		// Check if audio headers are provided
		if let headers = options["headers"] as? NSDictionary, let audioHeaders = headers["audio"] as? NSDictionary {
			// Convert headers to Swift dictionary
			var headerFields = [String: String]()
			for (key, value) in audioHeaders {
				if let headerField = key as? String, let headerValue = value as? String {
					headerFields[headerField] = headerValue
				}
			}
			assetOptions["AVURLAssetHTTPHeaderFieldsKey"] = headerFields
		}

		let item = AVPlayerItem(asset: AVURLAsset(url: url, options: assetOptions))

		// Pin the time-pitch algorithm so rates above 2.0 keep producing audio.
		// The pre-iOS-15 linkage default (LowQualityZeroLatency) snaps rates to a
		// fixed set capped at 2.0; timeDomain supports 1/32–32x and suits speech.
		item.audioTimePitchAlgorithm = .timeDomain

		// On remote streams, pair fast-start (automaticallyWaitsToMinimizeStalling = false)
		// with a 30s forward buffer target so playback starts as soon as initial frames arrive
		// while steady-state buffering builds a healthy cushion on slow links.
		isCurrentTrackRemote = !url.isFileURL
		if isCurrentTrackRemote {
			item.preferredForwardBufferDuration = remotePreferredForwardBufferSeconds
			let trackId = (track["id"] as? String) ?? "unknown"
			os_log(
				"[AudioPro][stream-start] stage=load-start track=%{public}@ startTimeMs=%d autoPlay=%{public}@",
				log: streamStartOSLog,
				type: .default,
				trackId,
				Int(round(pendingStartTimeMs ?? 0)),
				autoPlay ? "true" : "false"
			)
		}

		// Add observer to the new item
		item.addObserver(self, forKeyPath: "status", options: [.new], context: nil)
		isStatusObserverAdded = true

		// Create the AVPlayer if it doesn't exist, otherwise just replace the item
		if player == nil {
			// Create a new AVPlayer instance
			player = AVPlayer(playerItem: item)
			player?.automaticallyWaitsToMinimizeStalling = false
		} else {
			player?.automaticallyWaitsToMinimizeStalling = false
			// Replace the current item with the new one
			player?.replaceCurrentItem(with: item)
		}

		// Add rate observer to the player
		player?.addObserver(self, forKeyPath: "rate", options: [.new], context: nil)
		isRateObserverAdded = true

		// Set up volume to ensure it's applied before playback starts
		player?.volume = activeVolume

		// Do NOT read item.asset.duration here. It is a synchronous AVAsset load on the main
		// thread, and with AVURLAssetPreferPreciseDurationAndTimingKey a remote VBR file can make
		// AVFoundation scan the stream before it answers: the whole UI and every touch froze for
		// 5-9s on a cold-start restore. Omitting duration falls back to item.duration, which never
		// blocks (indefinite until ready); the status observer publishes it at readyToPlay.
		updateNowPlayingInfo(
			time: 0,
            rate: 0,
            playbackState: .paused
		)

		// Add notification observer for track completion to the new item
		NotificationCenter.default.addObserver(
			self,
			selector: #selector(playerItemDidPlayToEndTime(_:)),
			name: .AVPlayerItemDidPlayToEndTime,
			object: item
		)

        // Playback begins only after initial seek completion has committed the applied position.
        // Initial prepare/seek timeouts are enforced by listeningTimer's progress-aware watchdog
        // (20s idle without loadedTimeRanges/accessLog growth, 60s outer cap).
        player?.pause()
        observeTransport(player!, item: item)
        startListeningCapture()
        if item.status == .readyToPlay {
            let now = ProcessInfo.processInfo.systemUptime
            lastPrepareProgressAt = now
            if nativeReadyMs == nil && loadStartedAt > 0 {
                nativeReadyMs = Int(round((now - loadStartedAt) * 1000))
            }
            if isCurrentTrackRemote {
                let trackId = (currentTrack?["id"] as? String) ?? "unknown"
                os_log(
                    "[AudioPro][stream-start] stage=readyToPlay track=%{public}@ nativeReadyMs=%d",
                    log: streamStartOSLog,
                    type: .default,
                    trackId,
                    nativeReadyMs ?? -1
                )
            }
            applyInitialSeek()
        }

		// Fetch artwork asynchronously and update Now Playing info.
		// Artwork is cosmetic: a failed or slow fetch must never stop playback, and a
		// late result from a superseded load must not stamp the wrong cover on Now Playing.
		let artworkLoadSerial = loadSerial
		guard let artworkUrl else {
			log("Artwork URL missing or invalid; continuing without it")
			return
		}
		let applyArtwork: (Data?) -> Void = { [weak self] data in
			guard let data, let image = UIImage(data: data) else {
				self?.log("Artwork unavailable; continuing without it")
				DispatchQueue.main.async {
					guard let self, self.loadSerial == artworkLoadSerial else { return }
					// The previous book's cover was already cleared when this load began.
					self.lastArtworkUrl = nil
				}
				return
			}
			let mpmArtwork = Self.newArtwork(from: image)
			DispatchQueue.main.async {
				guard let self, self.loadSerial == artworkLoadSerial else { return }
				self.lastArtworkUrl = artworkUrl
				if self.displacedNowPlayingInfo != nil {
					self.displacedNowPlayingInfo?[MPMediaItemPropertyArtwork] = mpmArtwork
					return
				}
				var currentInfo = MPNowPlayingInfoCenter.default().nowPlayingInfo ?? [String: Any]()
				currentInfo[MPMediaItemPropertyArtwork] = mpmArtwork
				MPNowPlayingInfoCenter.default().nowPlayingInfo = currentInfo
			}
		}
		deferredArtworkTask = nil
		if artworkUrl.isFileURL {
			DispatchQueue.global(qos: .utility).async {
				applyArtwork(try? Data(contentsOf: artworkUrl))
			}
		} else {
			var request = URLRequest(url: artworkUrl, cachePolicy: .returnCacheDataElseLoad, timeoutInterval: 15)
			if let headers = options["headers"] as? NSDictionary, let artworkHeaders = headers["artwork"] as? NSDictionary {
				for (key, value) in artworkHeaders {
					if let headerField = key as? String, let headerValue = value as? String {
						request.setValue(headerValue, forHTTPHeaderField: headerField)
					}
				}
			}
			if let cached = URLCache.shared.cachedResponse(for: request), UIImage(data: cached.data) != nil {
				applyArtwork(cached.data)
			} else {
				request.cachePolicy = .reloadIgnoringLocalCacheData
				let artworkRequest = request
				// Defer remote cover downloads until the stream is playing (or settled paused)
				// so artwork never competes with initial audio bytes on a slow network.
				let fetchArtwork: () -> Void = { [weak self] in
					self?.fetchRemoteArtwork(artworkRequest, loadSerial: artworkLoadSerial, attempt: 0, apply: applyArtwork)
				}
				if !initialSeekPending && (player?.timeControlStatus == .playing || !requestedPlayback.playing) {
					fetchArtwork()
				} else {
					deferredArtworkTask = fetchArtwork
				}
			}
		}
	}

	/// A cover shares a slow connection with the audio and can time out, so try again a few
	/// times while the same track stays loaded.
	private func fetchRemoteArtwork(_ request: URLRequest, loadSerial serial: Int, attempt: Int, apply: @escaping (Data?) -> Void) {
		let retryDelays: [TimeInterval] = [5, 20, 60]
		URLSession.shared.dataTask(with: request) { [weak self] data, response, error in
			let status = (response as? HTTPURLResponse)?.statusCode ?? 0
			if error == nil, (200..<300).contains(status), let data, UIImage(data: data) != nil {
				apply(data)
				return
			}
			// A missing cover or a refused request fails the same way every time.
			let isPermanent = error == nil && (400..<500).contains(status) && status != 408 && status != 429
			let retryDelay = !isPermanent && attempt < retryDelays.count ? retryDelays[attempt] : nil
			// Never log the URL: it carries the access token.
			os_log(
				"[AudioPro][artwork] outcome=failed attempt=%d status=%d errorCode=%d willRetry=%{public}@",
				log: streamStartOSLog,
				type: .default,
				attempt + 1, status, (error as NSError?)?.code ?? 0,
				retryDelay == nil ? "false" : "true"
			)
			guard let retryDelay else {
				apply(nil)
				return
			}
			DispatchQueue.main.asyncAfter(deadline: .now() + retryDelay) {
				guard let self, self.loadSerial == serial else { return }
				self.fetchRemoteArtwork(request, loadSerial: serial, attempt: attempt + 1, apply: apply)
			}
		}.resume()
	}

	@objc(updateConfiguration:)
	func updateConfiguration(options: NSDictionary) {
		DispatchQueue.main.async { [weak self] in
			guard let self = self else { return }
			self.applyConfigurationSettings(options)
			UIApplication.shared.beginReceivingRemoteControlEvents()
			self.applyRemoteTransportControlSettings(MPRemoteCommandCenter.shared())
			self.refreshNowPlayingInfoForCurrentConfiguration()
		}
	}

	private func applyConfigurationSettings(_ options: NSDictionary) {
		if let debug = getBool(options["debug"]) {
			settingDebug = debug
		}

		if let debugIncludesProgress = getBool(options["debugIncludesProgress"]) {
			settingDebugIncludeProgress = debugIncludesProgress
		}

		if let remoteCommandMode = options["remoteCommandMode"] as? String {
			switch remoteCommandMode {
			case "next-prev":
				settingShowNextPrevControls = true
				settingShowSkipControls = false
			case "skip-intervals":
				settingShowNextPrevControls = false
				settingShowSkipControls = true
			case "none":
				settingShowNextPrevControls = false
				settingShowSkipControls = false
			default:
				break
			}
		} else {
			if let showNextPrevControls = getBool(options["showNextPrevControls"]) {
				settingShowNextPrevControls = showNextPrevControls
			}
			if let showSkipControls = getBool(options["showSkipControls"]) {
				settingShowSkipControls = showSkipControls
			}
			if settingShowNextPrevControls && settingShowSkipControls {
				settingShowSkipControls = false
			}
		}

		if let disableLockScreenSeek = getBool(options["disableLockScreenSeek"]) {
			settingDisableLockScreenSeek = disableLockScreenSeek
		}

		if let skipIntervalMs = getDouble(options["skipIntervalMs"]) {
			settingSkipForwardIntervalMs = skipIntervalMs
			settingSkipBackwardIntervalMs = skipIntervalMs
		}

		if let skipForwardIntervalMs = getDouble(options["skipForwardIntervalMs"]) {
			settingSkipForwardIntervalMs = skipForwardIntervalMs
		}

		if let skipBackwardIntervalMs = getDouble(options["skipBackwardIntervalMs"]) {
			settingSkipBackwardIntervalMs = skipBackwardIntervalMs
		}

		log(
			"Remote command settings:",
			"nextPrev=\(settingShowNextPrevControls)",
			"skip=\(settingShowSkipControls)",
			"seekDisabled=\(settingDisableLockScreenSeek)",
			"forwardMs=\(settingSkipForwardIntervalMs)",
			"backwardMs=\(settingSkipBackwardIntervalMs)"
		)
	}

	/// Run on the main thread (immediately if already there, else async).
	/// pause()/resume() bodies run through this so JS-initiated calls (RN
	/// bridge queue) take exactly the same path as CarPlay/lock-screen remote
	/// commands (main thread) — MediaRemote/CarPlay track the session state
	/// unreliably when the player is driven from a background thread.
		private func runOnMain(_ block: @escaping () -> Void) {
		if Thread.isMainThread {
			block()
			} else {
				DispatchQueue.main.async(execute: block)
			}
		}

    private func activateAudioSessionForPlayback() -> Bool {
        let otherAudioWasPlaying = AVAudioSession.sharedInstance().isOtherAudioPlaying
        let activeLoadId = loadId ?? "none"
        do {
            // A Play command is an explicit request to take audio ownership,
            // including when another app is currently playing.
            try AVAudioSession.sharedInstance().setActive(true)
            AudioWidgetBridge.trace("AudioPro session activated otherAudio=\(otherAudioWasPlaying)")
            listeningWriter.async { [weak self] in
                self?.listeningLedger?.trace("audio-session-activation", [
                    "loadId": activeLoadId, "otherAudioWasPlaying": otherAudioWasPlaying,
                    "result": "success"
                ])
            }
            return true
        } catch {
            let errorCode = (error as NSError).code
            AudioWidgetBridge.trace("AudioPro session activation FAILED code=\(errorCode)")
            listeningWriter.async { [weak self] in
                self?.listeningLedger?.trace("audio-session-activation", [
                    "loadId": activeLoadId, "otherAudioWasPlaying": otherAudioWasPlaying,
                    "result": "failure", "errorCode": errorCode
                ])
            }
            shouldBePlaying = false
            player?.pause()
            transportReason = "activation-failed"
            sendPausedStateEvent()
            emitPlaybackError("Unable to activate audio session: \(error.localizedDescription)")
            return false
        }
    }

		@objc(pause)
	func pause() {
		runOnMain { [weak self] in
			guard let self = self else { return }
            self.requestedPlayback.request(false)
            self.shouldBePlaying = false
            self.publishRequestedPlayback()
            self.pauseRequested()
        }
    }

    @objc(setRequestedPlaybackState:commandId:targetId:)
    func setRequestedPlaybackState(_ state: String, commandId: String, targetId: String?) {
        runOnMain {
            self.requestedPlayback.request(state == "playing", commandId: commandId, targetId: targetId)
            self.shouldBePlaying = self.requestedPlayback.playing
            // JS must explicitly release the prepared source. Requesting B cannot play A.
            self.requestedPlayback.startAllowed = false
            self.publishRequestedPlayback()
            if state == "paused" || self.requestedPlayback.targetId != self.requestedPlayback.loadedTargetId {
                self.pauseRequested()
            } else if self.displacedNowPlayingInfo != nil {
                self.refreshNowPlayingInfoForCurrentConfiguration()
            }
        }
    }

    private func publishRequestedPlayback() {
        sendEvent(type: "REQUESTED_PLAYBACK_STATE_CHANGED", track: currentTrack, payload: [:])
    }

    @objc(resumeRequested:)
    func resumeRequested(_ commandId: String) {
        runOnMain {
            self.clearStaleInterruption("resume-requested")
            guard self.requestedPlayback.allowStart(commandId: commandId) else { return }
            self.applyRequestedPlayback()
        }
    }

    @objc(pauseRequested)
    func pauseRequested() {
        runOnMain { [weak self] in
            guard let self else { return }
            self.requestedPlayback.startAllowed = false
            self.awaitingBufferRecovery = false
            self.player?.pause()
            self.transportReason = "user-pause"
            self.captureListeningPosition(reason: "pause")
			self.stopTimer()
			self.sendPausedStateEvent()
			self.updateNowPlayingInfo(
				time: self.player?.currentTime().seconds,
				rate: 0,
				playbackState: .paused
			)
		}
	}

	@objc(resume)
	func resume() {
		runOnMain { [weak self] in
			guard let self = self else { return }
            self.clearStaleInterruption("resume")
            self.requestedPlayback.request(true)
            self.shouldBePlaying = true
            self.requestedPlayback.startAllowed = true
            self.publishRequestedPlayback()
            self.applyRequestedPlayback()
        }
    }

    private func applyRequestedPlayback() {
        runOnMain { [weak self] in
            guard let self else { return }
            guard self.requestedPlayback.mayStart, !self.isPreparingLoad, !self.persistenceFailed, !self.initialSeekPending, self.pendingSeekCommand == nil, !self.interruptionActive else { return }
            self.shouldBePlaying = true
            self.transportReason = "resume-requested"
            let now = ProcessInfo.processInfo.systemUptime
            self.noMovementSince = now
            self.lastBufferProgressAt = now
            self.lastTotalBufferedSeconds = self.totalBufferedDurationSeconds(for: self.player?.currentItem)
            guard self.activateAudioSessionForPlayback() else { return }

            // Restore committed evidence if the item lost its time during a system interruption.
            if self.captureEnabled, let saved = self.getDouble(self.listeningReceipt?["trackPositionMs"]),
               self.listeningReceipt?["trackIdentity"] as? String == self.currentTrack?["id"] as? String,
               let current = self.player?.currentTime().seconds, current.isFinite,
               current * 1000 < saved - 1000 {
                self.performSeek(to: saved, intentional: false)
                return
            }
            if let player = self.player {
                let currentPos = player.currentTime().seconds
                let ahead = self.bufferedAheadSeconds(for: player.currentItem, at: currentPos)
                self.awaitingBufferRecovery = self.isCurrentTrackRemote && ahead < 0.5 && player.currentItem?.isPlaybackLikelyToKeepUp != true
                player.playImmediately(atRate: self.currentPlaybackSpeed)
            }

            // Requested play is not proof that native transport started.
            self.publishTransport()

			// Note: We don't need to call sendPlayingStateEvent() here because
			// the rate change will trigger observeValue which now calls sendPlayingStateEvent()
		}
	}

	/// stop is meant to halt playback and update the state without destroying persistent info
	/// such as artwork and remote control settings. This allows the lock screen/Control Center
	/// to continue displaying the track details for a potential resume.
    @objc func stop() {
        if !Thread.isMainThread { runOnMain { self.stop() }; return }
		// Reset error state when explicitly stopping
		isInErrorState = false
		// Reset last emitted state when stopping playback
		lastEmittedState = ""
        shouldBePlaying = false
        requestedPlayback.request(false)
        publishRequestedPlayback()

        pendingStartTimeMs = nil
        awaitingBufferRecovery = false

        player?.pause()
        captureListeningPosition(reason: "stop")
        // Keep the live position; a stop is not a command to reset listening progress.
		stopTimer()
		// Do not set currentTrack = nil as STOPPED state should preserve track metadata
		sendStoppedStateEvent()

		// Update now playing info to reflect a stopped state but keep the artwork intact.
		updateNowPlayingInfo(time: 0, rate: 0)
	}

	/// Resets the player to IDLE state, fully tears down the player instance,
	/// and removes all media sessions.
	@objc(clear)
	func clear() {
		log("Clear called")
		resetInternal(STATE_IDLE)
	}

	/// clear() for a start or stream that failed while its book stays selected: Now Playing keeps
	/// showing that book, paused, so Play can retry it.
	@objc(clearKeepingNowPlaying)
	func clearKeepingNowPlaying() {
		log("Clear called, keeping Now Playing")
		resetInternal(STATE_IDLE, keepNowPlaying: true)
	}

	/// clear() for a book the user is done with, for example after switching accounts. Plain clear() also
	/// runs while a book tapped in the car is starting, so it keeps that book on Now Playing.
	@objc(clearClosedBook)
	func clearClosedBook() {
		log("Clear called, book closed")
		runOnMain {
			// A book tapped since then is not the one being closed.
			if self.requestedPlayback.closingEndsTap(on: self.tappedBook?.id) {
				self.tappedBook = nil
				self.tappedBookArtwork = nil
			}
			self.resetInternal(self.STATE_IDLE)
			CarPlayCoordinator.shared.leaveNowPlaying(while: { [weak self] in self?.tappedBook == nil })
		}
	}

	/// Shared internal function that performs the teardown and emits the correct state.
	/// Used by both clear() and error transitions.
	/// - Parameter finalState: The state to emit after resetting (IDLE or ERROR)
	/// - Parameter keepNowPlaying: Keep the loaded book on Now Playing if it is still the requested one
    private func resetInternal(_ finalState: String, keepNowPlaying: Bool = false) {
        if !Thread.isMainThread { runOnMain { self.resetInternal(finalState, keepNowPlaying: keepNowPlaying) }; return }
        loadSerial += 1
        let resetSerial = loadSerial
        shouldBePlaying = false
        requestedPlayback.startAllowed = false
        player?.pause()
        captureListeningPosition(reason: finalState == STATE_ERROR ? "player-error" : "teardown") { result in
            if case .failure(let error) = result { self.savingFailed(error, generation: self.listeningLease?.generation); return }
            guard self.loadSerial == resetSerial else { return }
            self.resetAfterCheckpoint(finalState, keepNowPlaying: keepNowPlaying)
        }
    }
    private func resetAfterCheckpoint(_ finalState: String, keepNowPlaying: Bool) {
        captureEnabled = false
        isPreparingLoad = false
        initialSeekPending = false
        pendingSeekCommand = nil
		// Reset error state
		isInErrorState = finalState == STATE_ERROR
		// Reset last emitted state
		lastEmittedState = ""

		// Reset volume to default
		activeVolume = 1.0

		pendingStartTimeMs = nil

		// Stop playback
		player?.pause()

		// Clear track and stop timers
		stopTimer()
		currentTrack = nil

		// Release resources and remove observers
		// We've already cleared currentTrack, so we don't need to do it again in cleanup
		cleanup(emitStateChange: false, clearTrack: false, keepNowPlaying: keepNowPlaying)

		// Emit the final state
		// Explicitly pass nil as the track parameter to ensure the state is emitted consistently
		sendStateEvent(state: finalState, position: 0, duration: 0, track: nil)
	}

	/// cleanup fully tears down the player instance and removes observers and remote controls.
	/// This is used when switching tracks or recovering from an error.
	/// - Parameter emitStateChange: Whether to emit a STOPPED state change event (default: true)
	/// - Parameter clearTrack: Whether to clear the currentTrack (default: true)
	/// - Parameter keepNowPlaying: Keep the loaded book on Now Playing if it is still the requested one
	@objc func cleanup(emitStateChange: Bool = true, clearTrack: Bool = true, keepNowPlaying: Bool = false) {
		log("Cleanup", "emitStateChange:", emitStateChange, "clearTrack:", clearTrack)

        listeningTimer?.invalidate(); listeningTimer = nil
        deferredArtworkTask = nil
        awaitingBufferRecovery = false
        hasObservedMovementForLoad = false
        timeControlObservation = nil
        loadedTimeRangesObservation = nil
        likelyToKeepUpObservation = nil
        itemNotificationTokens.forEach { NotificationCenter.default.removeObserver($0) }
        itemNotificationTokens.removeAll()
        // Reset pending start time
        pendingStartTimeMs = nil
        shouldBePlaying = false
        requestedPlayback.startAllowed = false

        // Remove ONLY the main player's end-of-track observer. The previous
		// blanket removeObserver(self) also tore down the CarPlay
		// NotificationCenter observers registered in init — cleanup() runs on
		// every book switch (clear() → resetInternal), so after the FIRST
		// switch every CarPlay tap/rate pick posted to a dead observer and was
		// silently dropped ("stuck on current book", hardware 2026-07-03). It
		// also killed the ambient player's end-of-track observer.
		if let currentItem = player?.currentItem {
			NotificationCenter.default.removeObserver(
				self,
				name: .AVPlayerItemDidPlayToEndTime,
				object: currentItem
			)
		}

        // Interruption and route observation survives teardown during metadata preparation.

		if let player = player {
			if isRateObserverAdded {
				player.removeObserver(self, forKeyPath: "rate")
				isRateObserverAdded = false
			}
			if let currentItem = player.currentItem, isStatusObserverAdded {
				currentItem.removeObserver(self, forKeyPath: "status")
				isStatusObserverAdded = false
			}
		}

		player?.pause()
		player = nil

		stopTimer()

		// Only clear the track if requested
		if clearTrack {
			currentTrack = nil
		}

		// Only emit state change if requested and not in error state
		if emitStateChange && !isInErrorState {
			sendStoppedStateEvent()
		}

		// Clear the now playing info and remote control events
		DispatchQueue.main.async {
			self.lastArtworkUrl = nil
			// After an error the loaded book is still selected in JS, so a failed start can return to it.
			if !self.isInErrorState { self.displacedNowPlayingInfo = nil }
			// Loading, or failed with nothing to go back to: keep its title, cover and Play button.
			if let pendingBook = self.pendingBook {
				self.showPendingBook(pendingBook)
				return
			}
			// Without this, a stream that dies on a lost network blanks the car screen and removes Play.
			let isRequestedBook = self.requestedPlayback.loadedTargetId == self.requestedPlayback.targetId
			if self.isInErrorState || (keepNowPlaying && isRequestedBook) {
				self.updateNowPlayingInfo(rate: 0, playbackState: .paused)
				return
			}
			MPNowPlayingInfoCenter.default().nowPlayingInfo = [:]
			UIApplication.shared.endReceivingRemoteControlEvents()
			self.removeRemoteTransportControls()
			self.isRemoteCommandCenterSetup = false
		}
	}

	////////////////////////////////////////////////////////////
	// MARK: - Seeking Methods
	////////////////////////////////////////////////////////////

	/// Common seek implementation used by all seek methods
    private func performSeek(to position: Double, isAbsolute: Bool = true, intentional: Bool = true) {
        runOnMain {
            guard let player = self.player, let item = player.currentItem else { self.emitPlaybackError("Cannot seek: no item loaded"); return }
            let duration = item.duration.seconds
            let current = player.currentTime().seconds
            guard position.isFinite, duration.isFinite, current.isFinite else { self.emitPlaybackError("Cannot seek: invalid timing"); return }
            let target = max(0, min(isAbsolute ? position / 1000 : current + position / 1000, duration))
            let command = self.initialSeekPending ? (self.loadPositionCommandId ?? UUID().uuidString) : UUID().uuidString
            let serial = self.loadSerial
            let lease = self.captureEnabled && intentional ? self.listeningLease : nil
            self.pendingSeekCommand = command
            self.pendingSeekIsIntentional = intentional
            self.stopTimer()
            let execute: (ListeningLease?) -> Void = { next in
                if let next, self.loadSerial == serial, self.pendingSeekCommand == nil {
                    // The start timed out while this relocation was being written, so the timeout
                    // could not abandon it. Left pending, it would block a retry of the same command.
                    self.listeningLease = next
                    self.abandonRelocation(next, commandId: command)
                    return
                }
                guard self.loadSerial == serial, self.pendingSeekCommand == command else { return }
                if let next { self.listeningLease = next }
                item.cancelPendingSeeks()
                // Never snap backward before the requested target (toleranceBefore: .zero) so
                // chapter-boundary seeks cannot land in the previous chapter. Remote streams still
                // allow up to 0.5s forward tolerance for fast packet/segment alignment.
                let toleranceAfter = self.isCurrentTrackRemote
                    ? CMTime(seconds: 0.5, preferredTimescale: 1000)
                    : .zero
                player.seek(
                    to: CMTime(seconds: target, preferredTimescale: 1000),
                    toleranceBefore: .zero,
                    toleranceAfter: toleranceAfter
                ) { completed in
                    self.runOnMain {
                        guard self.player === player, self.loadSerial == serial, self.pendingSeekCommand == command else { return }
                        guard completed, player.currentTime().seconds.isFinite, abs(player.currentTime().seconds - target) <= 2.0 else {
                            if self.initialSeekPending {
                                self.logStreamStartSummary(outcome: "failed", stage: "initialSeek", reason: completed ? "seek-drift" : "seek-cancelled")
                            }
                            self.releaseFailedSeek()
                            self.player?.pause(); self.shouldBePlaying = false; self.awaitingBufferRecovery = false
                            self.transportReason = "seek-failed"; self.sendStateEvent(state: self.STATE_ERROR, track: self.currentTrack)
                            self.emitPlaybackError("Audio seek did not complete; saved listening position retained"); return
                        }
                        let wasInitialSeek = self.initialSeekPending
                        self.captureListeningPosition(reason: wasInitialSeek ? "initial-seek-complete" : "seek-complete", commandId: intentional ? command : nil) { result in
                            guard self.loadSerial == serial, self.pendingSeekCommand == command else { return }
                            if case .failure = result {
                                self.pendingSeekCommand = nil
                                if wasInitialSeek { self.initialSeekPending = false }
                                return
                            }
                            let now = ProcessInfo.processInfo.systemUptime
                            if wasInitialSeek, let seekStart = self.seekStartedAt {
                                self.seekMs = Int(round((now - seekStart) * 1000))
                            }
                            let settledPosition = player.currentTime().seconds
                            if settledPosition.isFinite {
                                self.lastObservedPosition = settledPosition
                            }
                            self.initialSeekPending = false
                            self.pendingSeekCommand = nil
                            self.transportReason = "seek-complete"
                            self.completeSeekingAndSendSeekCompleteNoticeEvent(newPosition: settledPosition * 1000)
                            if self.requestedPlayback.mayStart && !self.interruptionActive && !self.persistenceFailed {
                                guard self.activateAudioSessionForPlayback() else { return }
                                let currentPos = player.currentTime().seconds
                                let ahead = self.bufferedAheadSeconds(for: player.currentItem, at: currentPos)
                                self.awaitingBufferRecovery = self.isCurrentTrackRemote && ahead < 0.5 && player.currentItem?.isPlaybackLikelyToKeepUp != true
                                player.playImmediately(atRate: self.currentPlaybackSpeed)
                                self.noMovementSince = now
                                self.lastBufferProgressAt = now
                                self.lastTotalBufferedSeconds = self.totalBufferedDurationSeconds(for: player.currentItem)
                            }
                            self.publishTransport()
                        }
                    }
                }
            }
            if let lease {
                self.listeningWriter.async {
                    do {
                        let next = try self.ledgerOnWriter().beginRelocation(lease, target: (self.getDouble(self.listeningContext?["trackStartOffsetMs"]) ?? 0) + target * 1000, commandId: command)
                        DispatchQueue.main.async { execute(next) }
                    } catch {
                        DispatchQueue.main.async {
                            if self.loadSerial == serial, self.pendingSeekCommand == command {
                                self.pendingSeekCommand = nil
                            }
                            self.savingFailed(error, generation: lease.generation)
                        }
                    }
                }
            } else { execute(nil) }
        }
    }
    /// Ends a seek that did not land, keeping the saved listening position.
    private func releaseFailedSeek() {
        // The item never reached its start position, so teardown must not save where it sits.
        // Disable capture first: a pending initial seek is what blocks captures until here.
        if initialSeekPending { captureEnabled = false }
        if let command = pendingSeekCommand, pendingSeekIsIntentional, let lease = listeningLease {
            abandonRelocation(lease, commandId: command)
        }
        initialSeekPending = false
        pendingSeekCommand = nil
    }
    /// Later captures queue behind this on the same writer, so they always see the released command.
    private func abandonRelocation(_ lease: ListeningLease, commandId: String) {
        listeningWriter.async {
            do {
                let record = try self.ledgerOnWriter().abandonRelocation(lease, commandId: commandId)
                DispatchQueue.main.async {
                    guard let record, self.listeningLease?.generation == lease.generation,
                          self.listeningLease?.revision == lease.revision else { return }
                    self.listeningReceipt = record
                }
            } catch ListeningLedgerError.stale {
                // A newer load or seek already owns the position.
            } catch {
                DispatchQueue.main.async { self.savingFailed(error, generation: lease.generation) }
            }
        }
    }
    private func applyInitialSeek() {
        guard initialSeekPending, pendingSeekCommand == nil, let target = pendingStartTimeMs,
              let player, player.currentItem?.status == .readyToPlay else { return }
        pendingStartTimeMs = nil
        seekStartedAt = ProcessInfo.processInfo.systemUptime
        if target <= 50 && loadPositionIntent != "relocate" {
            let serial = loadSerial
            captureListeningPosition(reason: "initial-seek-complete") { result in
                // The start may have timed out while this save was queued.
                guard self.loadSerial == serial, self.initialSeekPending else { return }
                if case .failure = result { return }
                let now = ProcessInfo.processInfo.systemUptime
                if let seekStart = self.seekStartedAt {
                    self.seekMs = Int(round((now - seekStart) * 1000))
                }
                let settledPosition = player.currentTime().seconds
                if settledPosition.isFinite {
                    self.lastObservedPosition = settledPosition
                }
                self.initialSeekPending = false
                self.transportReason = "seek-complete"
                self.completeSeekingAndSendSeekCompleteNoticeEvent(newPosition: settledPosition * 1000)
                if self.requestedPlayback.mayStart && !self.interruptionActive && !self.persistenceFailed {
                    guard self.activateAudioSessionForPlayback() else { return }
                    let currentPos = player.currentTime().seconds
                    let ahead = self.bufferedAheadSeconds(for: player.currentItem, at: currentPos)
                    self.awaitingBufferRecovery = self.isCurrentTrackRemote && ahead < 0.5 && player.currentItem?.isPlaybackLikelyToKeepUp != true
                    player.playImmediately(atRate: self.currentPlaybackSpeed)
                    self.noMovementSince = now
                    self.lastBufferProgressAt = now
                    self.lastTotalBufferedSeconds = self.totalBufferedDurationSeconds(for: player.currentItem)
                }
                self.publishTransport()
            }
            return
        }
        performSeek(to: target, intentional: loadPositionIntent == "relocate")
    }
    private func observeTransport(_ observed: AVPlayer, item: AVPlayerItem) {
        timeControlObservation = observed.observe(\.timeControlStatus, options: [.new]) { [weak self, weak observed] _, _ in
            self?.runOnMain { [weak self, weak observed] in
                guard let self, let observed, self.player === observed else { return }
                self.publishTransport()
            }
        }
        loadedTimeRangesObservation = item.observe(\.loadedTimeRanges, options: [.new]) { [weak self, weak item] _, _ in
            self?.runOnMain { [weak self, weak item] in
                guard let self, let item else { return }
                self.handleBufferProgressUpdate(for: item)
            }
        }
        likelyToKeepUpObservation = item.observe(\.isPlaybackLikelyToKeepUp, options: [.new]) { [weak self, weak item] _, _ in
            self?.runOnMain { [weak self, weak item] in
                guard let self, let item else { return }
                self.handleBufferProgressUpdate(for: item)
            }
        }
        let center = NotificationCenter.default
        itemNotificationTokens.append(center.addObserver(forName: .AVPlayerItemPlaybackStalled, object: item, queue: .main) { [weak self] _ in
            guard let self, self.player?.currentItem === item else { return }
            // Treat transient AVFoundation rebuffering as "buffering", not a fatal "stalled"
            // teardown. Arm buffer recovery so loadedTimeRanges / isPlaybackLikelyToKeepUp KVO
            // resumes playback immediately when data arrives under automaticallyWaitsToMinimizeStalling = false.
            if self.shouldBePlaying && self.requestedPlayback.mayStart && !self.interruptionActive {
                self.armBufferRecovery()
            }
            self.transportReason = "buffering"; self.captureListeningPosition(reason: "buffering")
            self.sendStateEvent(state: self.STATE_LOADING, track: self.currentTrack)
        })
        itemNotificationTokens.append(center.addObserver(forName: .AVPlayerItemFailedToPlayToEndTime, object: item, queue: .main) { [weak self] _ in
            guard let self, self.player?.currentItem === item else { return }
            self.transportReason = "item-failed"; self.onError("The audio stream failed")
        })
    }
    private func publishTransport() {
        guard !initialSeekPending, !isInErrorState, !persistenceFailed, let player else { return }
        // With automaticallyWaitsToMinimizeStalling = false, an empty buffer on a remote stream
        // drops AVPlayer to timeControlStatus == .paused (rate 0) even while playback is still
        // requested. Keep reporting LOADING ("buffering") and arm buffer recovery instead of
        // falsely reporting PAUSED and stranding playback. A stop with data still buffered has
        // another cause: also report LOADING, but do not restart until its cause can arrive.
        let stoppedWhileWanted =
            !interruptionActive &&
            shouldBePlaying &&
            requestedPlayback.mayStart &&
            player.timeControlStatus == .paused &&
            isCurrentTrackRemote
        if player.timeControlStatus == .playing {
            unexplainedPauseAt = nil
        } else if stoppedWhileWanted && !awaitingBufferRecovery {
            let item = player.currentItem
            let position = player.currentTime().seconds
            // An empty buffer at the end of a file is normal; its completion event follows.
            let isEnding = remainingSeconds(for: item, at: position).map { $0 < 0.5 } ?? false
            if !isEnding && RebufferPolicy.isEmptyBuffer(
                bufferedAhead: bufferedAheadSeconds(for: item, at: position),
                reportedEmpty: item?.isPlaybackBufferEmpty == true) {
                armBufferRecovery()
            } else if unexplainedPauseAt == nil {
                unexplainedPauseAt = ProcessInfo.processInfo.systemUptime
            }
        }
        let state: String
        if interruptionActive {
            state = STATE_PAUSED
        } else if player.timeControlStatus == .playing {
            state = STATE_PLAYING
        } else if player.timeControlStatus == .waitingToPlayAtSpecifiedRate || stoppedWhileWanted || (awaitingBufferRecovery && shouldBePlaying && requestedPlayback.mayStart) {
            state = STATE_LOADING
        } else {
            state = STATE_PAUSED
        }
        transportReason = interruptionActive ? "interruption" : state == STATE_LOADING ? "buffering" : state == STATE_PLAYING ? "transport-playing" : "transport-paused"
        if state == STATE_PLAYING && playingMs == nil && loadStartedAt > 0 {
            playingMs = Int(round((ProcessInfo.processInfo.systemUptime - loadStartedAt) * 1000))
            if !isCurrentTrackRemote {
                logStreamStartSummary(outcome: "playing")
            }
        }
        let diagnostic = snapshot()
        listeningWriter.async { [weak self] in self?.listeningLedger?.trace("transport", diagnostic) }
        sendStateEvent(state: state, track: currentTrack)
        updateNowPlayingInfo(rate: state == STATE_PLAYING ? player.rate : 0, playbackState: state == STATE_PLAYING ? .playing : .paused)
        if state == STATE_PLAYING { startProgressTimer() } else { stopTimer() }
        if state == STATE_PLAYING && tappedBook?.id == requestedPlayback.loadedTargetId { isTappedBookHeard = true }
        if ((state == STATE_PLAYING && (!isCurrentTrackRemote || hasObservedMovementForLoad)) || (state == STATE_PAUSED && !requestedPlayback.playing)),
           let artworkTask = deferredArtworkTask {
            deferredArtworkTask = nil
            artworkTask()
        }
        if state == STATE_PLAYING {
            AudioWidgetBridge.trace("AudioPro playing")
            AudioWidgetBridge.clearPendingPlay()
            NotificationCenter.default.post(name: AudioWidgetBridge.playRequestDidEnd, object: nil)
        }
    }

	@objc(seekTo:)
	func seekTo(position: Double) {
		performSeek(to: position, isAbsolute: true)
	}

	@objc(seekForward:)
	func seekForward(amount: Double) {
		performSeek(to: amount, isAbsolute: false)
	}

	@objc(seekBack:)
	func seekBack(amount: Double) {
		performSeek(to: -amount, isAbsolute: false)
	}


	private func completeSeekingAndSendSeekCompleteNoticeEvent(newPosition: Double) {
		if hasListeners {
			let info = getPlaybackInfo()

			let payload: [String: Any] = [
				"position": info.position,
				"duration": info.duration,
				"triggeredBy": TRIGGER_SOURCE_USER
			]
			sendEvent(type: EVENT_TYPE_SEEK_COMPLETE, track: info.track, payload: payload)
		}
		if player?.rate != 0 {
			// Resume progress timer after a short delay to ensure UI is in sync
			DispatchQueue.main.asyncAfter(deadline: .now() + 0.10) {
				self.startProgressTimer()
			}
		}
	}

	////////////////////////////////////////////////////////////
	// MARK: - Playback Speed
	////////////////////////////////////////////////////////////

	@objc(setPlaybackSpeed:)
    func setPlaybackSpeed(speed: Double) {
        if !Thread.isMainThread { runOnMain { self.setPlaybackSpeed(speed: speed) }; return }
		currentPlaybackSpeed = Float(speed)

		guard let player = player else {
			// Rate is configuration while source preparation is still creating
			// the player. Keep it for readiness/resume without resetting the load.
			return
		}

		log("Setting playback speed to ", speed)
		// Only drive the live rate when already playing: assigning a non-zero
		// rate to AVPlayer STARTS playback, so doing it while paused silently
		// un-paused tracks (e.g. right after a load with autoPlay:false).
		// While paused, the speed is recorded above and applied by resume().
		let isPlaying = player.rate != 0
		if isPlaying && abs(player.rate - Float(speed)) > 0.001 {
			player.rate = Float(speed)
		}

		// Momentary rate stays 0 while paused; the user-chosen speed reaches
		// consumers via MPNowPlayingInfoPropertyDefaultPlaybackRate.
		updateNowPlayingInfo(rate: isPlaying ? Float(speed) : 0, playbackState: isPlaying ? .playing : .paused)
		// A paused now-playing metadata write does not reliably repaint
		// CPNowPlayingPlaybackRateButton; refreshing the command state nudges
		// CarPlay without setting AVPlayer.rate and accidentally resuming audio.
		refreshCarPlayPlaybackRateCommand()

		if hasListeners {
			let playbackInfo = getPlaybackInfo()
			let payload: [String: Any] = ["speed": speed]
			sendEvent(type: EVENT_TYPE_PLAYBACK_SPEED_CHANGED, track: playbackInfo.track, payload: payload)
		}
	}

	@objc(setVolume:)
    func setVolume(volume: Double) {
        if !Thread.isMainThread { runOnMain { self.setVolume(volume: volume) }; return }
		activeVolume = Float(volume)

		guard let player = player else {
			log("Cannot set volume: no track is playing")
			return
		}

		log("Setting volume to ", volume)
		player.volume = Float(volume)
	}

	////////////////////////////////////////////////////////////
	// MARK: - KVO & Notification Handlers
	////////////////////////////////////////////////////////////

	/**
	 * Handles track completion according to the contract in logic.md:
	 * - Native is responsible for detecting the end of a track
	 * - Native must pause the player, seek to position 0, and emit both:
	 *   - STATE_CHANGED: STOPPED
	 *   - TRACK_ENDED
	 */
	@objc private func playerItemDidPlayToEndTime(_ notification: Notification) {
        guard let ended = notification.object as? AVPlayerItem, ended === player?.currentItem else { return }

		if isInErrorState {
			log("Ignoring track end notification while in ERROR state")
			return
		}

        let info = getPlaybackInfo()
        transportReason = "natural-completion"
        captureListeningPosition(reason: "natural-completion")
        isInErrorState = false
		lastEmittedState = ""
		shouldBePlaying = false
        awaitingBufferRecovery = false

        player?.pause()
        stopTimer()

		updateNowPlayingInfo(time: 0, rate: 0)

		sendStateEvent(state: STATE_STOPPED, position: 0, duration: info.duration, track: currentTrack)

		if hasListeners {
			let payload: [String: Any] = [
				"position": info.duration,
				"duration": info.duration
			]
			sendEvent(type: EVENT_TYPE_TRACK_ENDED, track: currentTrack, payload: payload)
		}
	}

	override func observeValue(
		forKeyPath keyPath: String?,
		of object: Any?,
		change: [NSKeyValueChangeKey: Any]?,
		context: UnsafeMutableRawPointer?
	) {
		// Guard against state changes while in error state
		guard !isInErrorState else {
			log("Ignoring state change while in ERROR state")
			return
		}

		guard let keyPath = keyPath else { return }

		switch keyPath {
		case "status":
            if let item = object as? AVPlayerItem, item === player?.currentItem {
				switch item.status {
				case .readyToPlay:
					log("Player item ready to play")
					let readyNow = ProcessInfo.processInfo.systemUptime
					lastPrepareProgressAt = readyNow
					if nativeReadyMs == nil && loadStartedAt > 0 {
						nativeReadyMs = Int(round((readyNow - loadStartedAt) * 1000))
					}
					if isCurrentTrackRemote {
						let trackId = (currentTrack?["id"] as? String) ?? "unknown"
						os_log(
							"[AudioPro][stream-start] stage=readyToPlay track=%{public}@ nativeReadyMs=%d",
							log: streamStartOSLog,
							type: .default,
							trackId,
							nativeReadyMs ?? -1
						)
					}
					// Non-blocking now that the item is ready (see the load path for why the
					// asset's duration is never read synchronously).
					let readyDuration = item.duration.seconds
					if readyDuration.isFinite { updateNowPlayingInfo(duration: readyDuration) }
                    applyInitialSeek()
				case .failed:
					if let error = item.error {
						let nsError = error as NSError
						onError("Player item failed (\(nsError.domain) \(nsError.code)): \(error.localizedDescription)")
					} else {
						onError("Player item failed with unknown error")
					}
				case .unknown:
					break
				@unknown default:
					break
				}
			}
        case "rate":
            if let observed = object as? AVPlayer, observed === player { publishTransport() }
		default:
			super.observeValue(forKeyPath: keyPath, of: object, change: change, context: context)
		}
	}

	////////////////////////////////////////////////////////////
	// MARK: - Private Helpers & Error Handling
	////////////////////////////////////////////////////////////

	private func getPlaybackInfo() -> (position: Int, duration: Int, track: NSDictionary?) {
		guard let player = player, let currentItem = player.currentItem else {
			return (0, 0, currentTrack)
		}
		let currentTimeSec = player.currentTime().seconds
		let durationSec = currentItem.duration.seconds
		let validCurrentTimeSec = (currentTimeSec.isNaN || currentTimeSec.isInfinite) ? 0 : currentTimeSec
		let validDurationSec = (durationSec.isNaN || durationSec.isInfinite) ? 0 : durationSec

		// Calculate position and duration in milliseconds
		let positionMs = Int(round(validCurrentTimeSec * 1000))
		let durationMs = Int(round(validDurationSec * 1000))

		// Sanitize negative values
		let sanitizedPositionMs = positionMs < 0 ? 0 : positionMs
		let sanitizedDurationMs = durationMs < 0 ? 0 : durationMs

		return (position: sanitizedPositionMs, duration: sanitizedDurationMs, track: currentTrack)
	}

	private func sendStateEvent(state: String, position: Int? = nil, duration: Int? = nil, track: NSDictionary? = nil) {
		guard hasListeners else { return }

		// When in error state, only allow ERROR or IDLE states to be emitted
		// IDLE is allowed because clear() should reset the player regardless of previous state
		if isInErrorState && state != STATE_ERROR && state != STATE_IDLE {
			log("Ignoring \(state) state after ERROR")
			return
		}

		// Filter out duplicate state emissions
		// This prevents rapid-fire transitions of the same state being emitted repeatedly
        if state == lastEmittedState && transportReason == lastEmittedReason {
			log("Ignoring duplicate \(state) state emission")
			return
		}

		// Use provided values or get from getPlaybackInfo() which already sanitizes values
		let info = position == nil || duration == nil ? getPlaybackInfo() : (position: position!, duration: duration!, track: track)

		let payload: [String: Any] = [
			"state": state,
			"position": info.position,
			"duration": info.duration
		]
		sendEvent(type: EVENT_TYPE_STATE_CHANGED, track: info.track ?? track, payload: payload)

		// Track the last emitted state
        lastEmittedState = state
        lastEmittedReason = transportReason
	}

	private func sendStoppedStateEvent() {
		sendStateEvent(state: STATE_STOPPED, position: 0, duration: 0, track: currentTrack)
	}

	private func sendPlayingStateEvent() {
        guard player?.timeControlStatus == .playing, !initialSeekPending, !interruptionActive else { return }
		sendStateEvent(state: STATE_PLAYING, track: currentTrack)
	}

	private func sendPausedStateEvent() {
		sendStateEvent(state: STATE_PAUSED, track: currentTrack)
	}

	/// Stops playback without emitting a state change event
	/// Used for error handling to avoid emitting STOPPED after ERROR
	private func stopPlaybackWithoutStateChange() {
		// Use the cleanup method with emitStateChange set to false
		cleanup(emitStateChange: false)
	}

	/// The tapped book while it is requested but not loaded. Now Playing then belongs to it, while any
	/// loaded track is still the previous book.
	private var pendingBook: CarPlayBook? {
		guard let tappedBook else { return nil }
		if let targetId = requestedPlayback.targetId, targetId != tappedBook.id { return nil }
		let isLoaded = player != nil && currentTrack != nil && requestedPlayback.loadedTargetId == tappedBook.id
		return isLoaded ? nil : tappedBook
	}

	private func carPlayArtwork(for book: CarPlayBook) -> MPMediaItemArtwork? {
		if tappedBookArtwork == nil {
			tappedBookArtwork = CarPlayCoordinator.shared.loadedCover(for: book).map(Self.newArtwork(from:))
		}
		return tappedBookArtwork
	}

	/// CarPlay remembers a cover request that failed, and shows no cover whenever that image returns. A
	/// request fails when the book changes before CarPlay has the cover. iOS identifies a cover by its
	/// pixels, so colour a corner, hidden by the rounded corners, to make CarPlay ask again.
	private static func newArtwork(from image: UIImage) -> MPMediaItemArtwork {
		let format = UIGraphicsImageRendererFormat()
		format.scale = image.scale
		format.preferredRange = .standard
		let marked = UIGraphicsImageRenderer(size: image.size, format: format).image { context in
			image.draw(at: .zero)
			let channel = { CGFloat.random(in: 0...1) }
			UIColor(red: channel(), green: channel(), blue: channel(), alpha: 1).setFill()
			context.fill(CGRect(x: 0, y: 0, width: 2 / image.scale, height: 2 / image.scale))
		}
		return MPMediaItemArtwork(boundsSize: marked.size, requestHandler: { _ in marked })
	}

	private func showPendingBook(_ book: CarPlayBook) {
		let center = MPNowPlayingInfoCenter.default()
		if displacedNowPlayingInfo == nil, currentTrack != nil {
			displacedNowPlayingInfo = center.nowPlayingInfo
		}
		var info: [String: Any] = [
			MPMediaItemPropertyTitle: book.title,
			MPNowPlayingInfoPropertyPlaybackRate: 0,
			MPNowPlayingInfoPropertyDefaultPlaybackRate: currentPlaybackSpeed,
		]
		info[MPMediaItemPropertyArtist] = book.author
		info[MPMediaItemPropertyArtwork] = carPlayArtwork(for: book)
		center.nowPlayingInfo = info
		center.playbackState = .paused
		setupRemoteTransportControls()
	}

	/// Updates Now Playing Info with specified parameters, preserving existing values.
	/// Always writes on the main thread: MPNowPlayingInfoCenter writes from a
	/// background thread (the RN bridge queue, for JS-initiated pause/resume)
	/// intermittently fail to propagate to external observers — lock screen and
	/// especially CarPlay — while main-thread writes (remote-command handlers,
	/// the progress timer) do. Values are captured before hopping threads.
	private func updateNowPlayingInfo(
		time: Double? = nil,
		rate: Float? = nil,
		duration: Double? = nil,
		track: NSDictionary? = nil,
		playbackState: MPNowPlayingPlaybackState? = nil
	) {
		let resolvedRate = rate ?? player?.rate ?? 0
		if !Thread.isMainThread {
			DispatchQueue.main.async { [weak self] in
				self?.updateNowPlayingInfoOnMain(
					time: time,
					rate: resolvedRate,
					duration: duration,
					track: track,
					playbackState: playbackState
				)
			}
			return
		}
		updateNowPlayingInfoOnMain(
			time: time,
			rate: resolvedRate,
			duration: duration,
			track: track,
			playbackState: playbackState
		)
	}

	private func updateNowPlayingInfoOnMain(
		time: Double?,
		rate: Float,
		duration: Double?,
		track: NSDictionary?,
		playbackState: MPNowPlayingPlaybackState?
	) {
		if let pendingBook {
			showPendingBook(pendingBook)
			return
		}
		var nowPlayingInfo = displacedNowPlayingInfo ?? MPNowPlayingInfoCenter.default().nowPlayingInfo ?? [String: Any]()
		if displacedNowPlayingInfo != nil,
		   let artwork = nowPlayingInfo[MPMediaItemPropertyArtwork] as? MPMediaItemArtwork,
		   let cover = artwork.image(at: artwork.bounds.size) {
			nowPlayingInfo[MPMediaItemPropertyArtwork] = Self.newArtwork(from: cover)
		}
		displacedNowPlayingInfo = nil
		let previousDefaultRate = lastPublishedCarPlayDefaultPlaybackRate

		nowPlayingInfo[MPNowPlayingInfoPropertyPlaybackRate] = rate
		// The user-chosen speed, independent of the momentary rate (which is 0
		// while paused). CarPlay's CPNowPlayingPlaybackRateButton renders THIS
		// key as its label — without it the button reads "0x" forever.
		nowPlayingInfo[MPNowPlayingInfoPropertyDefaultPlaybackRate] = currentPlaybackSpeed
		if previousDefaultRate == nil || abs((previousDefaultRate ?? 0) - currentPlaybackSpeed) > 0.0001 {
			lastPublishedCarPlayDefaultPlaybackRate = currentPlaybackSpeed
			carPlayDebugLog(String(format: "[CarPlay] nowPlaying rates playback=%.2f default=%.2f", rate, currentPlaybackSpeed))
		}

		applyNowPlayingSeekMetadata(&nowPlayingInfo, time: time, duration: duration)

		// Ensure we have the basic track info from either provided track or current track
		let trackInfo = track ?? currentTrack
		if let trackInfo = trackInfo {
			if nowPlayingInfo[MPMediaItemPropertyTitle] == nil, let title = trackInfo["title"] as? String {
				nowPlayingInfo[MPMediaItemPropertyTitle] = title
			}
			if nowPlayingInfo[MPMediaItemPropertyArtist] == nil, let artist = trackInfo["artist"] as? String {
				nowPlayingInfo[MPMediaItemPropertyArtist] = artist
			}
			if nowPlayingInfo[MPMediaItemPropertyAlbumTitle] == nil, let album = trackInfo["album"] as? String {
				nowPlayingInfo[MPMediaItemPropertyAlbumTitle] = album
			}
		}

		let center = MPNowPlayingInfoCenter.default()
		center.nowPlayingInfo = nowPlayingInfo
		if let playbackState = playbackState {
			center.playbackState = playbackState
		}
	}

	private func applyNowPlayingSeekMetadata(
		_ nowPlayingInfo: inout [String: Any],
		time: Double? = nil,
		duration: Double? = nil
	) {
		if let time = time {
			nowPlayingInfo[MPNowPlayingInfoPropertyElapsedPlaybackTime] = time
		}

		if let duration = duration {
			if !duration.isNaN && !duration.isInfinite {
				nowPlayingInfo[MPMediaItemPropertyPlaybackDuration] = duration
			}
		} else if let currentItem = player?.currentItem {
			let itemDuration = currentItem.duration.seconds
			if !itemDuration.isNaN && !itemDuration.isInfinite {
				nowPlayingInfo[MPMediaItemPropertyPlaybackDuration] = itemDuration
			}
		}
	}

	private func refreshNowPlayingInfoForCurrentConfiguration() {
		let currentTime = player?.currentTime().seconds
		let validCurrentTime = currentTime?.isFinite == true ? currentTime : nil
		let duration = player?.currentItem?.duration.seconds
		let validDuration = duration?.isFinite == true ? duration : nil

		updateNowPlayingInfo(
			time: validCurrentTime,
			rate: player?.rate,
			duration: validDuration,
			track: currentTrack
		)
	}

	private func updateNowPlayingInfoWithCurrentTime(_ time: Double) {
		updateNowPlayingInfo(time: time)
	}

	/**
	 * Emits a PLAYBACK_ERROR event without transitioning to the ERROR state.
	 * Use this for non-critical errors that don't require player teardown.
	 *
	 * According to the contract in logic.md:
	 * - PLAYBACK_ERROR and ERROR state are separate and must not be conflated
	 * - PLAYBACK_ERROR can be emitted with or without a corresponding state change
	 * - Useful for soft errors (e.g., image fetch failed, headers issue, non-fatal network retry)
	 */
	func emitPlaybackError(_ errorMessage: String, code: Int = 900) {
		if hasListeners {
			let errorPayload: [String: Any] = [
				"error": errorMessage,
				"errorCode": code
			]
			sendEvent(type: EVENT_TYPE_PLAYBACK_ERROR, track: currentTrack, payload: errorPayload)
		}
	}

	/**
	 * Handles critical errors according to the contract in logic.md:
	 * - onError() should transition to ERROR state
	 * - onError() should emit STATE_CHANGED: ERROR and PLAYBACK_ERROR
	 * - onError() should clear the player state just like clear()
	 *
	 * This method is for unrecoverable player failures that require player teardown.
	 * For non-critical errors that don't require state transition, use emitPlaybackError() instead.
	 */
    func onError(_ errorMessage: String) {
        if !Thread.isMainThread { runOnMain { self.onError(errorMessage) }; return }
        AudioWidgetBridge.trace("AudioPro error: \(errorMessage)")
        if !loggedStreamStartOutcome && loadStartedAt > 0 {
            let stage = nativeReadyMs == nil ? "readyToPlay" : initialSeekPending ? "initialSeek" : "transport"
            logStreamStartSummary(outcome: "failed", stage: stage, reason: errorMessage)
        }
		// If we're already in an error state, just log and return
		if isInErrorState {
			log("Already in error state, ignoring additional error: \(errorMessage)")
			return
		}

		if hasListeners {
			// First, emit PLAYBACK_ERROR event with error details
			let errorPayload: [String: Any] = [
				"error": errorMessage,
				"errorCode": GENERIC_ERROR_CODE
			]
			sendEvent(type: EVENT_TYPE_PLAYBACK_ERROR, track: currentTrack, payload: errorPayload)
		}

		// Then use the shared resetInternal function to:
		// 1. Clear the player state (like clear())
		// 2. Emit STATE_CHANGED: ERROR
		resetInternal(STATE_ERROR)
	}

	////////////////////////////////////////////////////////////
	// MARK: - Remote Control Commands & Magic Tap Support
	////////////////////////////////////////////////////////////

	private func applyRemoteTransportControlSettings(_ commandCenter: MPRemoteCommandCenter) {
		commandCenter.skipForwardCommand.preferredIntervals = [remoteCommandIntervalSeconds(settingSkipForwardIntervalMs)]
		commandCenter.skipBackwardCommand.preferredIntervals = [remoteCommandIntervalSeconds(settingSkipBackwardIntervalMs)]

		// Remove both controls first (reset state)
		commandCenter.nextTrackCommand.isEnabled = false
		commandCenter.previousTrackCommand.isEnabled = false
		commandCenter.skipForwardCommand.isEnabled = false
		commandCenter.skipBackwardCommand.isEnabled = false

		if settingShowNextPrevControls {
			// Enable next/prev, skip stays disabled
			commandCenter.nextTrackCommand.isEnabled = true
			commandCenter.previousTrackCommand.isEnabled = true
		} else if settingShowSkipControls {
			// Enable skip only if next/prev are NOT shown
			commandCenter.skipForwardCommand.isEnabled = true
			commandCenter.skipBackwardCommand.isEnabled = true
		}

		// Always enable play, pause, and toggle. The lock screen scrubber is configurable.
		commandCenter.playCommand.isEnabled = true
		commandCenter.pauseCommand.isEnabled = true
		commandCenter.togglePlayPauseCommand.isEnabled = true
		commandCenter.changePlaybackPositionCommand.isEnabled = !settingDisableLockScreenSeek

		// CarPlay's CPNowPlayingPlaybackRateButton derives its "N×" label from
		// this command's state; with it disabled the label renders "0×" even
		// when MPNowPlayingInfoPropertyDefaultPlaybackRate is correct.
		commandCenter.changePlaybackRateCommand.isEnabled = true
		commandCenter.changePlaybackRateCommand.supportedPlaybackRates = carPlaySupportedPlaybackRates
	}

	private func refreshCarPlayPlaybackRateCommand(_ rates: [NSNumber]? = nil) {
		let supportedRates = rates ?? carPlaySupportedPlaybackRates
		DispatchQueue.main.async {
			let command = MPRemoteCommandCenter.shared().changePlaybackRateCommand
			command.isEnabled = true
			command.supportedPlaybackRates = supportedRates
		}
	}

	private func remoteCommandIntervalSeconds(_ intervalMs: Double) -> NSNumber {
		let intervalSeconds = max(1.0, intervalMs / 1000.0)
		return NSNumber(value: intervalSeconds)
	}

	private func setupRemoteTransportControls() {
		let commandCenter = MPRemoteCommandCenter.shared()

		applyRemoteTransportControlSettings(commandCenter)

		if isRemoteCommandCenterSetup { return }

		// Register with MediaRemote so external now-playing consumers
		// (CarPlay in particular) associate this app with the session.
		DispatchQueue.main.async {
			UIApplication.shared.beginReceivingRemoteControlEvents()
		}

		// Skip, seek and next/previous do nothing while the tapped book loads (they would move the
		// previous one) or after a failure left no player.
		// Register command targets as before (disabling just hides/prevents UI, targets are safe to always register)
		commandCenter.skipForwardCommand.addTarget { [weak self] event in
			guard let self = self, self.canMovePosition, let skipEvent = event as? MPSkipIntervalCommandEvent else { return .commandFailed }
			self.seekForward(amount: skipEvent.interval * 1000.0)
			return .success
		}

		commandCenter.skipBackwardCommand.addTarget { [weak self] event in
			guard let self = self, self.canMovePosition, let skipEvent = event as? MPSkipIntervalCommandEvent else { return .commandFailed }
			self.seekBack(amount: skipEvent.interval * 1000.0)
			return .success
		}

		// Play/pause are idempotent: if the requested state already holds,
		// report success instead of .commandFailed. A consumer with a stale
		// button state (e.g. CarPlay Now Playing) otherwise gets a dead button —
		// its tap routes to the "wrong" command, which then refuses to act.
		commandCenter.playCommand.addTarget { [weak self] _ in
            guard let self, !self.isQueuedBeforeTap else { return .commandFailed }
            return self.playFromRemoteCommand()
		}

		commandCenter.pauseCommand.addTarget { [weak self] _ in
            guard let self, !self.isQueuedBeforeTap else { return .commandFailed }
            self.pause()
			return .success
		}

		// Magic Tap Support: Toggle Play/Pause command
		// This enables VoiceOver Magic Tap (two-finger double-tap) functionality
		commandCenter.togglePlayPauseCommand.addTarget { [weak self] _ in
			guard let self, !self.isQueuedBeforeTap else { return .commandFailed }

			self.log("Magic Tap (togglePlayPause) triggered")

			if self.requestedPlayback.playing {
				// Currently playing → pause
				self.pause()
				self.log("Magic Tap: Paused")
				return .success
			} else if self.currentTrack != nil || self.requestedPlayback.targetId != nil {
				// Has track but paused → resume
				self.log("Magic Tap: Resumed")
				return self.playFromRemoteCommand()
			}

			return .commandFailed
		}

		commandCenter.nextTrackCommand.addTarget { [weak self] _ in
			guard let self = self, self.canMovePosition else { return .commandFailed }
			self.sendEvent(type: self.EVENT_TYPE_REMOTE_NEXT, track: self.currentTrack, payload: ["state": self.lastEmittedState])
			return .success
		}

		commandCenter.previousTrackCommand.addTarget { [weak self] _ in
			guard let self = self, self.canMovePosition else { return .commandFailed }
			self.sendEvent(type: self.EVENT_TYPE_REMOTE_PREV, track: self.currentTrack, payload: ["state": self.lastEmittedState])
			return .success
		}

		// System-initiated rate changes (Siri, CarPlay rate cycling). Route
		// through the same notification pipeline as the CarPlay rate picker so
		// JS applies the rate and persists the per-book preference.
		commandCenter.changePlaybackRateCommand.addTarget { event in
			guard let rateEvent = event as? MPChangePlaybackRateCommandEvent else {
				return .commandFailed
			}
			carPlayDebugLog(String(format: "[CarPlay] changePlaybackRateCommand fired rate=%.2f", rateEvent.playbackRate))
			NotificationCenter.default.post(
				name: CarPlayNotification.rateSelected,
				object: nil,
				userInfo: [CarPlayNotification.itemIdKey: Double(rateEvent.playbackRate)]
			)
			return .success
		}

		commandCenter.changePlaybackPositionCommand.addTarget { [weak self] event in
			guard let self = self, self.canMovePosition, let positionEvent = event as? MPChangePlaybackPositionCommandEvent else {
				return .commandFailed
			}
			self.seekTo(position: positionEvent.positionTime * 1000)
			if self.hasListeners {
				let positionMs = positionEvent.positionTime * 1000
				let info = self.getPlaybackInfo()
				let payload: [String: Any] = [
					"position": Int(positionMs),
					"duration": info.duration,
					"triggeredBy": self.TRIGGER_SOURCE_SYSTEM
				]
				self.sendEvent(type: self.EVENT_TYPE_SEEK_COMPLETE, track: self.currentTrack, payload: payload)
			}
			return .success
		}

		isRemoteCommandCenterSetup = true
	}

	private var canMovePosition: Bool { player != nil && pendingBook == nil }

	/// CarPlay shows its Pause button as soon as Play is pressed, and iOS corrects it only when audio
	/// starts or stops. So Play must not report success until the tapped book is heard: if that book then
	/// fails, the previous one comes back paused but with a Pause button. The request itself still counts.
	private func playFromRemoteCommand() -> MPRemoteCommandHandlerStatus {
		let isPending = pendingBook != nil
		let isUnheard = tappedBook != nil && tappedBook?.id == requestedPlayback.targetId && !isTappedBookHeard
		if !isPending || !requestedPlayback.playing { resume() }
		return isPending || isUnheard ? .commandFailed : .success
	}

	/// iOS holds play/pause presses while no handler is registered, and delivers them the moment one is.
	/// A tap in the car registers the handlers, so an old Pause would stop the book just tapped.
	private var isQueuedBeforeTap: Bool {
		ProcessInfo.processInfo.systemUptime < ignoreQueuedCommandsUntil
	}

	private func removeRemoteTransportControls() {
		let commandCenter = MPRemoteCommandCenter.shared()
		commandCenter.playCommand.removeTarget(nil)
		commandCenter.pauseCommand.removeTarget(nil)
		commandCenter.togglePlayPauseCommand.removeTarget(nil) // Magic Tap cleanup
		commandCenter.nextTrackCommand.removeTarget(nil)
		commandCenter.previousTrackCommand.removeTarget(nil)
		commandCenter.changePlaybackPositionCommand.removeTarget(nil)
		commandCenter.changePlaybackRateCommand.removeTarget(nil)
		commandCenter.skipForwardCommand.removeTarget(nil)
		commandCenter.skipBackwardCommand.removeTarget(nil)
	}

	////////////////////////////////////////////////////////////
	// MARK: - Ambient Audio Methods
	////////////////////////////////////////////////////////////

	/**
	 * Play an ambient audio track
	 * This is a completely isolated system from the main audio player
	 */
	@objc(ambientPlay:)
	func ambientPlay(options: NSDictionary) {
		// Get the URL from options
		guard let urlString = options["url"] as? String, let url = URL(string: urlString) else {
			onAmbientError("Invalid URL provided to ambientPlay()")
			return
		}

		// Get loop option, default to true if not provided
		settingLoopAmbient = getBool(options["loop"]) ?? true

		log("Ambient Play", urlString, "loop:", settingLoopAmbient)

		// Stop any existing ambient playback
		ambientStop()

		// Create a new player item
		ambientPlayerItem = AVPlayerItem(url: url)

		// Create a new player
		ambientPlayer = AVPlayer(playerItem: ambientPlayerItem)
		ambientPlayer?.volume = activeVolumeAmbient

		// Add observer for track completion
		NotificationCenter.default.addObserver(
			self,
			selector: #selector(ambientPlayerItemDidPlayToEndTime(_:)),
			name: .AVPlayerItemDidPlayToEndTime,
			object: ambientPlayerItem
		)

		// Start playback immediately
		ambientPlayer?.play()
		startAmbientProgressTimer()
	}

	/**
	 * Stop ambient audio playback
	 */
	@objc(ambientStop)
	func ambientStop() {
		log("Ambient Stop")

		stopAmbientProgressTimer()

		// Remove observer for track completion
		if let item = ambientPlayerItem {
			NotificationCenter.default.removeObserver(
				self,
				name: .AVPlayerItemDidPlayToEndTime,
				object: item
			)
		}

		// Stop and release the player
		ambientPlayer?.pause()
		ambientPlayer = nil
		ambientPlayerItem = nil
	}

	/**
	 * Set the volume of ambient audio playback
	 */
	@objc(ambientSetVolume:)
	func ambientSetVolume(volume: Double) {
		activeVolumeAmbient = Float(volume)
		log("Ambient Set Volume", activeVolumeAmbient)

		// Apply volume to player if it exists
		ambientPlayer?.volume = activeVolumeAmbient
	}

	/**
	 * Pause ambient audio playback
	 * No-op if already paused or not playing
	 */
	@objc(ambientPause)
	func ambientPause() {
		log("Ambient Pause")

		// Pause the player if it exists
		ambientPlayer?.pause()

		// Emit the paused position before the ticker stops so JS records the
		// exact place we stopped rather than extrapolating past it.
		sendAmbientProgressEvent(force: true)
		stopAmbientProgressTimer()
	}

	/**
	 * Resume ambient audio playback
	 * No-op if already playing or no active track
	 */
	@objc(ambientResume)
	func ambientResume() {
		log("Ambient Resume")

		// Resume the player if it exists
		guard let ambientPlayer = ambientPlayer else { return }
		ambientPlayer.play()
		startAmbientProgressTimer()
	}

	/**
	 * Seek to position in ambient audio track
	 * Silently ignore if not supported or no active track
	 *
	 * @param positionMs Position in milliseconds
	 */
	@objc(ambientSeekTo:)
	func ambientSeekTo(positionMs: Double) {
		guard let ambientPlayer = ambientPlayer else { return }

		// A resume position saved across loops can exceed the file length, and
		// seeking past the end lands on the last frame (which immediately fires
		// end-of-item). Wrap it into the track instead. Duration is 0 until the
		// item is ready, in which case the caller's value is used as-is.
		var targetMs = max(0, positionMs)
		let durationMs = ambientDurationMs()
		if durationMs > 0, targetMs >= durationMs {
			targetMs = targetMs.truncatingRemainder(dividingBy: durationMs)
		}

		log("Ambient Seek To", positionMs, "resolved:", targetMs)

		let time = CMTime(seconds: targetMs / 1000.0, preferredTimescale: 1000)
		ambientPlayer.seek(to: time) { [weak self] _ in
			self?.sendAmbientProgressEvent(force: true)
		}
	}

	/**
	 * Handle ambient track completion
	 */
	@objc private func ambientPlayerItemDidPlayToEndTime(_ notification: Notification) {
		log("Ambient Track Ended")

		if settingLoopAmbient {
			// If looping is enabled, seek to beginning and continue playback
			ambientPlayer?.seek(to: CMTime.zero)
			ambientPlayer?.play()

			// Report the wrap right away so JS does not keep extrapolating past
			// the end of the file until the next tick.
			sendAmbientProgressEvent(force: true)
		} else {
			// If looping is disabled, stop playback and emit event
			ambientStop()
			sendAmbientEvent(type: EVENT_TYPE_AMBIENT_TRACK_ENDED, payload: nil)
		}
	}

	/**
	 * Duration of the loaded ambient item in milliseconds, or 0 while unknown
	 * (the item reports NaN/indefinite until it is ready to play).
	 */
	private func ambientDurationMs() -> Double {
		guard let item = ambientPlayerItem else { return 0 }
		let seconds = item.duration.seconds
		guard seconds.isFinite, seconds > 0 else { return 0 }
		return seconds * 1000
	}

	/**
	 * Emit the ambient player's real position and duration.
	 *
	 * Ambient audio has no state tracking, so JS previously had to estimate the
	 * position from a wall clock — which never wrapped at the end of a looping
	 * file and drifted whenever the player was not actually advancing.
	 *
	 * @param force Emit even when the player is not currently playing (used for
	 *              pause and seek, where the resting position is what matters).
	 */
	private func sendAmbientProgressEvent(force: Bool = false) {
		guard let player = ambientPlayer else { return }
		guard force || player.rate != 0 else { return }

		let positionSeconds = player.currentTime().seconds
		let positionMs = positionSeconds.isFinite ? max(0, positionSeconds * 1000) : 0

		let payload: [String: Any] = [
			"position": positionMs,
			"duration": ambientDurationMs()
		]
		sendAmbientEvent(type: EVENT_TYPE_AMBIENT_PROGRESS, payload: payload)
	}

	private func startAmbientProgressTimer() {
		DispatchQueue.main.async {
			self.ambientProgressTimer?.invalidate()
			self.sendAmbientProgressEvent(force: true)
			let timer = Timer(timeInterval: self.ambientProgressIntervalSeconds, repeats: true) {
				[weak self] _ in
				self?.sendAmbientProgressEvent()
			}
			self.ambientProgressTimer = timer
			RunLoop.main.add(timer, forMode: .common)
		}
	}

	private func stopAmbientProgressTimer() {
		DispatchQueue.main.async {
			self.ambientProgressTimer?.invalidate()
			self.ambientProgressTimer = nil
		}
	}

	/**
	 * Emit an ambient error event
	 */
	private func onAmbientError(_ message: String) {
		log("Ambient Error:", message)

		// Stop playback
		ambientStop()

		// Emit error event
		let payload: [String: Any] = ["error": message]
		sendAmbientEvent(type: EVENT_TYPE_AMBIENT_ERROR, payload: payload)
	}

	/**
	 * Send an ambient event to JavaScript
	 */
	private func sendAmbientEvent(type: String, payload: [String: Any]?) {
		guard hasListeners else { return }

		var body: [String: Any] = ["type": type]

		if let payload = payload {
			var enriched = payload
            enriched.merge(metadata()) { _, new in new }
            body["payload"] = enriched
		}

		sendEvent(withName: AMBIENT_EVENT_NAME, body: body)
	}
}
