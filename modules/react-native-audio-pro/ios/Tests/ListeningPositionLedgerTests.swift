import Foundation
import SQLite3

@main
struct LedgerTests {
    static let scope = ListeningScope(["ownerId": "owner-a", "libraryItemId": "book-a"])!
    static func require(_ condition: Bool, _ message: String) {
        if !condition { fatalError(message) }
    }
    static func save(_ ledger: ListeningPositionLedger, _ lease: ListeningLease, _ position: Double, command: String? = nil) throws -> [String: Any] {
        try ledger.commit(lease, positionMs: position, trackPositionMs: position, offsetMs: 0, trackId: "single-file", durationMs: 10000000, reason: "test", commandId: command)
    }
    static func unsynced(_ record: [String: Any]) -> Bool {
        (record["sequence"] as! NSNumber).int64Value > (record["syncedThroughSequence"] as! NSNumber).int64Value
    }
    /// Only listening, seeks and explicit commands may make the device look ahead of the server.
    static func unmovedSavesKeepTheirSyncState(path: String) throws {
        defer { for suffix in ["", "-wal", "-shm"] { try? FileManager.default.removeItem(atPath: path + suffix) } }
        var ledger = try ListeningPositionLedger(path: path)
        func capture(_ lease: ListeningLease, _ position: Double, _ reason: String, command: String? = nil, finished: Bool = false) throws -> [String: Any] {
            try ledger.commit(lease, positionMs: position, trackPositionMs: position, offsetMs: 0, trackId: "single-file",
                              durationMs: 10000000, finished: finished, reason: reason, commandId: command)
        }
        func acknowledge(_ record: [String: Any]) throws -> [String: Any] {
            try ledger.acknowledge(scope, sequence: (record["sequence"] as! NSNumber).int64Value, kind: "synced")!
        }
        var lease = try ledger.activate(scope)
        require(!unsynced(try capture(lease, 0, "initial-seek-complete")), "Loading a book counted as listening")
        require(!unsynced(try capture(lease, 0, "teardown")), "Closing an unplayed book counted as listening")
        require(!unsynced(try capture(lease, 900, "periodic")), "A save within tolerance counted as listening")
        // The tolerance is measured from the last evidence, so short steps still add up.
        let listened = try capture(lease, 1800, "periodic")
        require(unsynced(listened), "Listening in short steps was lost")
        require(unsynced(try capture(lease, 1800, "teardown")), "Closing the player hid unsynced listening")
        // The server's reply to the pause arrives after teardown has saved the same place again.
        require(!unsynced(try acknowledge(listened)), "Sync of the last change did not cover an unmoved save")
        lease = try ledger.activate(scope)
        require(!unsynced(try capture(lease, 2100, "initial-seek-complete")), "Reloading a synced book counted as listening")
        let offline = try capture(lease, 60000, "periodic")
        require(unsynced(offline), "Offline listening was not kept")
        ledger = try ListeningPositionLedger(path: path)
        require(unsynced(try ledger.read(scope)!), "Offline listening did not survive a restart")
        lease = try ledger.activate(scope)
        _ = try acknowledge(offline)
        lease = try ledger.beginRelocation(lease, target: 0, commandId: "back-to-start")
        let restarted = try capture(lease, 0, "seek-complete", command: "back-to-start")
        require(unsynced(restarted), "A deliberate seek back was not kept")
        require(unsynced(try acknowledge(offline)), "An older sync cleared a deliberate seek back")
        _ = try acknowledge(restarted)
        // Even a seek of under a second is a deliberate change.
        lease = try ledger.beginRelocation(lease, target: 500, commandId: "small-seek")
        let small = try capture(lease, 500, "seek-complete", command: "small-seek")
        require(unsynced(small), "A small deliberate seek was not kept")
        _ = try acknowledge(small)
        let failed = try ledger.beginRelocation(lease, target: 90000, commandId: "never-lands")
        require(!unsynced(try ledger.abandonRelocation(failed, commandId: "never-lands")!), "A failed seek counted as listening")
        require(unsynced(try capture(failed, 500, "natural-completion", finished: true)), "Finishing was not kept")
        // A record saved by an older build has no evidence marks.
        var raw: OpaquePointer?
        sqlite3_open(path, &raw)
        sqlite3_exec(raw, "UPDATE positions SET data=json_remove(json_set(data,'$.syncedThroughSequence',0),'$.evidenceSequence','$.evidencePositionMs')", nil, nil, nil)
        sqlite3_close(raw)
        require(unsynced(try capture(failed, 500, "teardown")), "An older build's unsynced record was dropped")
        let explicit = try ledger.setExplicit(scope, positionMs: 0, durationMs: 10000000, finished: false, reason: "mark-unread", commandId: "unread")
        require(unsynced(explicit), "Mark unread was not kept")
    }
    static func main() throws {
        let args = CommandLine.arguments
        if args.count > 2 {
            let ledger = try ListeningPositionLedger(path: args[2])
            if args[1] == "write-kill" {
                let lease = try ledger.activate(scope)
                let record = try save(ledger, lease, 2700000)
                print("COMMITTED:\((record["sequence"] as! NSNumber).int64Value)"); fflush(stdout)
                while true { Thread.sleep(forTimeInterval: 1) }
            }
            if args[1] == "verify" {
                let record = try ledger.read(scope)!
                require((record["positionMs"] as! NSNumber).doubleValue == 2700000, "Commit did not survive process kill")
                require((record["sequence"] as! NSNumber).int64Value == 1, "Sequence changed on read")
                print("Separate-process commit/kill/recovery passed")
                return
            }
            if args[1] == "before-commit" {
                var raw: OpaquePointer?
                sqlite3_open(args[2], &raw)
                sqlite3_exec(raw, "BEGIN IMMEDIATE", nil, nil, nil)
                sqlite3_exec(raw, "UPDATE positions SET data=json_set(data,'$.positionMs',180000)", nil, nil, nil)
                print("UNCOMMITTED"); fflush(stdout)
                while true { Thread.sleep(forTimeInterval: 1) }
            }
            if args[1] == "before-confirmation" {
                let lease = try ledger.activate(scope)
                _ = try ledger.beginRelocation(lease, target: 180000, commandId: "pending-kill")
                print("PENDING"); fflush(stdout)
                while true { Thread.sleep(forTimeInterval: 1) }
            }
        }
        let path = NSTemporaryDirectory() + "listening-ledger-\(UUID().uuidString).sqlite"
        defer { for suffix in ["", "-wal", "-shm"] { try? FileManager.default.removeItem(atPath: path + suffix) } }
        let ledger = try ListeningPositionLedger(path: path)
        let first = try ledger.activate(scope)
        let initial = try save(ledger, first, 180000)
        let progressed = try save(ledger, first, 2700000)
        require((progressed["sequence"] as! NSNumber).int64Value > (initial["sequence"] as! NSNumber).int64Value, "Sequences not ordered")
        let staleTick = try save(ledger, first, 180000)
        require((staleTick["positionMs"] as! NSNumber).doubleValue == 2700000, "Resume sample overwrote progress")
        let relocated = try ledger.beginRelocation(first, target: 180000, commandId: "rewind")
        require((try ledger.read(scope)!["positionMs"] as! NSNumber).doubleValue == 2700000, "Unconfirmed seek overwrote evidence")
        do { _ = try save(ledger, first, 2800000); fatalError("Old revision accepted") } catch ListeningLedgerError.stale {}
        do { _ = try save(ledger, relocated, 180000); fatalError("Unconfirmed periodic relocation accepted") } catch ListeningLedgerError.stale {}
        let rewind = try save(ledger, relocated, 180000, command: "rewind")
        require((rewind["positionMs"] as! NSNumber).doubleValue == 180000, "Deliberate backwards seek rejected")
        // A seek that never lands must not block later captures or lose the saved position.
        let failedSeek = try ledger.beginRelocation(relocated, target: 5000000, commandId: "failed-seek")
        do { _ = try save(ledger, failedSeek, 190000); fatalError("Capture accepted during a pending seek") } catch ListeningLedgerError.stale {}
        let restored = try ledger.abandonRelocation(failedSeek, commandId: "failed-seek")!
        require((restored["positionMs"] as! NSNumber).doubleValue == 180000, "Abandoned seek changed the saved position")
        require((restored["positionRevision"] as! NSNumber).int64Value == failedSeek.revision, "Abandoned seek left an older revision")
        require((try save(ledger, failedSeek, 0)["positionMs"] as! NSNumber).doubleValue == 180000, "Capture after a failed seek moved behind the saved position")
        require((try save(ledger, failedSeek, 181000)["positionMs"] as! NSNumber).doubleValue == 181000, "Playback after a failed seek was not saved")
        do { _ = try ledger.abandonRelocation(relocated, commandId: "rewind"); fatalError("Older seek abandoned a newer revision") } catch ListeningLedgerError.stale {}
        let retried = try ledger.beginRelocation(failedSeek, target: 180000, commandId: "failed-seek")
        _ = try save(ledger, retried, 180000, command: "failed-seek")
        let other = ListeningScope(["ownerId": "owner-b", "libraryItemId": "book-a"])!
        require(try ledger.read(other) == nil, "Owner leakage")
        let second = try ledger.activate(other)
        do { _ = try save(ledger, relocated, 3000000); fatalError("Superseded owner accepted") } catch ListeningLedgerError.stale {}
        _ = try save(ledger, second, 500000)
        _ = try ledger.acknowledge(scope, sequence: (rewind["sequence"] as! NSNumber).int64Value, kind: "projected")
        require((try ledger.read(scope)!["positionMs"] as! NSNumber).doubleValue == 180000, "Acknowledgement erased record")
        let restarted = try ListeningPositionLedger(path: path)
        require((try restarted.read(scope)!["positionMs"] as! NSNumber).doubleValue == 180000, "Paused second restart changed record")
        do { _ = try save(ledger, second, .nan); fatalError("Invalid sample accepted") } catch ListeningLedgerError.invalid {}
        // An actual SQLite lock must fail explicitly and leave last evidence unchanged.
        var competing: OpaquePointer?
        sqlite3_open(path, &competing)
        sqlite3_exec(competing, "BEGIN IMMEDIATE", nil, nil, nil)
        do { _ = try save(ledger, second, 600000); fatalError("Busy database reported success") } catch {}
        sqlite3_exec(competing, "ROLLBACK", nil, nil, nil); sqlite3_close(competing)
        require((try ledger.read(other)!["positionMs"] as! NSNumber).doubleValue == 500000, "Busy failure lost prior commit")
        // Inactive commands must not supersede the active owner's playback lease.
        let stateCommand = try ledger.setExplicit(scope, positionMs: 0, durationMs: 10000000, finished: false, reason: "mark-unread", commandId: "unread-1")
        let stillLive = try save(ledger, second, 700000)
        require((stillLive["positionMs"] as! NSNumber).doubleValue == 700000, "Inactive command stole live ownership")
        let repeated = try ledger.setExplicit(scope, positionMs: 0, durationMs: 10000000, finished: false, reason: "mark-unread", commandId: "unread-1")
        require((stateCommand["sequence"] as! NSNumber).int64Value == (repeated["sequence"] as! NSNumber).int64Value, "Command replay was not idempotent")
        // SQLite itself rejects a failed INSERT/UPDATE; API must not issue a receipt.
        sqlite3_open(path, &competing)
        sqlite3_exec(competing, "CREATE TRIGGER inject_write_failure BEFORE UPDATE ON positions BEGIN SELECT RAISE(ABORT, 'injected I/O failure'); END", nil, nil, nil)
        do { _ = try save(ledger, second, 800000); fatalError("SQLite failure reported success") } catch {}
        require((try ledger.read(other)!["positionMs"] as! NSNumber).doubleValue == 700000, "Failed transaction lost previous record")
        sqlite3_exec(competing, "DROP TRIGGER inject_write_failure", nil, nil, nil)
        sqlite3_close(competing)
        let latestLive = try save(ledger, second, 710000)
        let olderSequence = (stillLive["sequence"] as! NSNumber).int64Value
        let delayedAck = try ledger.acknowledge(other, sequence: olderSequence, kind: "synced")!
        require((delayedAck["sequence"] as! NSNumber).int64Value == (latestLive["sequence"] as! NSNumber).int64Value, "Delayed acknowledgement replaced latest sequence")
        require((delayedAck["positionMs"] as! NSNumber).doubleValue == 710000, "Delayed acknowledgement changed position")
        require((delayedAck["syncedThroughSequence"] as! NSNumber).int64Value < (delayedAck["sequence"] as! NSNumber).int64Value, "Old revision acknowledgement cleared latest intent")
        do { _ = try ledger.acknowledge(other, sequence: Int64.max, kind: "synced"); fatalError("Future acknowledgement accepted") } catch ListeningLedgerError.invalid {}
        require(try ledger.confirmedCommandRecord(scope, commandId: "unread-1") != nil, "Confirmed command identity lost")
        let replacementAdapter = try ListeningPositionLedger(path: path)
        let replaced = try replacementAdapter.activate(other)
        _ = try save(replacementAdapter, replaced, 720000)
        do { _ = try save(ledger, second, 730000); fatalError("Older adapter bypassed persisted ownership fence") } catch ListeningLedgerError.stale {}
        do { _ = try ledger.beginRelocation(second, target: 0, commandId: "stale-adapter-seek"); fatalError("Older adapter bypassed seek fence") } catch ListeningLedgerError.stale {}
        try unmovedSavesKeepTheirSyncState(path: NSTemporaryDirectory() + "listening-ledger-evidence-\(UUID().uuidString).sqlite")
        print("Ledger ownership, ordering, pending-command, rewind, acknowledgement, paused-restart, invalid-input and SQLite-busy tests passed")
    }
}
