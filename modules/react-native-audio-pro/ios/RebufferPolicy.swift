import Foundation

/// Decides when a streamed player that stopped may be started again.
///
/// AVPlayer runs with `automaticallyWaitsToMinimizeStalling = false`, so it drops to rate 0
/// when its buffer empties and never restarts by itself. Restarting on the first scrap of data
/// makes a slow link stutter, so each stall in quick succession asks for a larger cushion.
struct RebufferPolicy {
    /// Below this much buffered media, a stop can be blamed on the buffer.
    static let emptyBufferSeconds: Double = 1.0
    /// How long a stop with data still buffered is left alone. A headphone disconnect pauses
    /// AVPlayer just before the route-change handler records the pause; restarting inside that
    /// gap would play through the speaker.
    static let unexplainedPauseGraceSeconds: TimeInterval = 1.5
    /// Cushions in seconds of listening: the initial start, then the first, second and later stalls.
    private static let cushions: [Double] = [0.5, 2, 5, 10]
    /// Must stay below the 30s forward buffer target, or fast speeds could wait forever.
    private static let maxCushionMediaSeconds: Double = 20
    /// Playing this long without a stall forgets the earlier ones.
    private static let stableSeconds: TimeInterval = 120
    /// If the loader stops adding data, a smaller cushion is all there will be.
    private static let noGrowthSeconds: TimeInterval = 5

    private(set) var recentStalls = 0
    private var lastStallAt: TimeInterval = 0

    mutating func reset() {
        recentStalls = 0
        lastStallAt = 0
    }

    mutating func recordStall(now: TimeInterval) {
        if recentStalls > 0 && now - lastStallAt >= Self.stableSeconds { recentStalls = 0 }
        recentStalls += 1
        lastStallAt = now
    }

    /// Buffered media needed before restarting. Faster speeds consume the buffer faster.
    func requiredSeconds(speed: Double) -> Double {
        let cushion = Self.cushions[min(recentStalls, Self.cushions.count - 1)]
        return min(cushion * max(1, speed), Self.maxCushionMediaSeconds)
    }

    func canRestart(
        bufferedAhead: Double,
        remaining: Double?,
        speed: Double,
        likelyToKeepUp: Bool,
        bufferFull: Bool,
        secondsSinceGrowth: TimeInterval
    ) -> Bool {
        // Before any stall, trust AVFoundation's own estimate and start fast.
        if recentStalls == 0 && likelyToKeepUp { return true }
        if bufferedAhead >= requiredSeconds(speed: speed) { return true }
        guard bufferedAhead > 0 else { return false }
        if bufferFull { return true }
        if let remaining, bufferedAhead >= remaining - 0.25 { return true }
        return bufferedAhead >= 0.5 && secondsSinceGrowth >= Self.noGrowthSeconds
    }

    static func isEmptyBuffer(bufferedAhead: Double, reportedEmpty: Bool) -> Bool {
        reportedEmpty || bufferedAhead < emptyBufferSeconds
    }
}
