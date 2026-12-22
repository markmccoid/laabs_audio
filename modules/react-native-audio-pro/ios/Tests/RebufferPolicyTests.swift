import Foundation

@main
struct RebufferPolicyTests {
    static func main() {
        func can(_ policy: RebufferPolicy, _ ahead: Double, remaining: Double? = 1000, speed: Double = 1,
                 keepUp: Bool = false, full: Bool = false, idle: TimeInterval = 0) -> Bool {
            policy.canRestart(bufferedAhead: ahead, remaining: remaining, speed: speed,
                              likelyToKeepUp: keepUp, bufferFull: full, secondsSinceGrowth: idle)
        }
        var policy = RebufferPolicy()
        precondition(can(policy, 0.5) && !can(policy, 0.4), "The initial start stays fast")
        precondition(!can(policy, 0.5, speed: 2) && can(policy, 1, speed: 2), "Cushions are listening time")
        precondition(can(policy, 0, keepUp: true), "The initial start trusts AVFoundation's estimate")

        policy.recordStall(now: 100)
        precondition(!can(policy, 1.9, keepUp: true) && can(policy, 2), "First stall waits for 2s")
        policy.recordStall(now: 110)
        precondition(!can(policy, 4.9) && can(policy, 5), "Second stall waits for 5s")
        policy.recordStall(now: 120)
        policy.recordStall(now: 130)
        precondition(!can(policy, 9.9) && can(policy, 10), "Later stalls wait for 10s")
        precondition(!can(policy, 19.9, speed: 3) && can(policy, 20, speed: 3), "Cushion stays below the buffer target")

        precondition(can(policy, 3, full: true), "A full buffer cannot grow any further")
        precondition(!can(policy, 0, full: true), "Nothing buffered is never enough")
        precondition(can(policy, 3, remaining: 3), "The end of the file needs no cushion")
        precondition(!can(policy, 3, idle: 4) && can(policy, 3, idle: 5), "A loader that stopped must not strand playback")
        precondition(!can(policy, 0.2, idle: 60), "Too little data waits for stream recovery")
        precondition(!can(policy, 3, remaining: nil), "An unknown duration is not the end")

        policy.recordStall(now: 249)
        precondition(policy.recentStalls == 5, "Stalls within two minutes accumulate")
        policy.recordStall(now: 369)
        precondition(policy.recentStalls == 1, "Two stable minutes forget earlier stalls")
        policy.reset()
        precondition(can(policy, 0.5), "A new load starts fast again")

        precondition(RebufferPolicy.isEmptyBuffer(bufferedAhead: 0.3, reportedEmpty: false))
        precondition(RebufferPolicy.isEmptyBuffer(bufferedAhead: 5, reportedEmpty: true))
        precondition(!RebufferPolicy.isEmptyBuffer(bufferedAhead: 5, reportedEmpty: false),
                     "A pause with data buffered is not a stall (headphones disconnected)")
        print("Rebuffer policy tests passed")
    }
}
