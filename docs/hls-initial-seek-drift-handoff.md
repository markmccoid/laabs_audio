# Handoff: fix the failed first seek on HLS streams (iOS)

Written 2026-12-23, after PR 62 commit `18b21b3`.

> **Update, 2026-12-23: cause found, and fixed in JavaScript.**
> The CoreMedia log for all four failures shows AVPlayer opening at 0 s and getting 404 for every
> segment up to and including the one holding 21 s, before the item was ready. It started at the first
> segment that existed (24 s, or 30 s at 08:35), and the seek landed there because AVPlayer did not
> request the missing segment again. The segments were missing because the server's saved
> position was more than 30 s ahead of the app's.
>
> Checked in the simulator at full speed with HLS forced and the server ahead: with the wait turned
> off, 2 of 2 starts at 21 s failed and reloaded (landing at 630 s and 2454 s). With it on, 10 of 10
> landed on 21.016 s with one load, after waiting about 0.8 s.
> Repeated at a 2 Mbps limit: 10 of 10 again landed on 21.016 s with one load, and playback was seen
> moving each time (5.4-6.2 s from the request until 1.5 s of audio had played, against 8.2 s with the
> wait turned off). Pausing or switching books during the wait also behaved correctly. *The Institute*
> took 4.0 s from HLS load to moving playback. Not yet checked on a phone.
>
> - The fix is `src/player/hls-start-segment.ts`: wait for the segment before loading.
> - Step 2 below (seek again on the same item) is unlikely to work, for the same reason.
> - Step 3 is still worth trying for speed. Opening at 0 s makes the server restart its transcode.
> - When testing, set the app's and the server's positions separately.

## The problem

Some streamed books open over HLS, but the first jump to the saved position lands in the wrong
place. Native treats that as a failure. JavaScript works around it by loading the whole stream a
second time, which cost about 2.3 seconds in the one start where we have seen it work.

**Goal:** the first seek lands correctly without reloading the stream. Keep the JavaScript retry as
a last resort.

## What we know

From the simulator's `dev.laabs.audio` log on 2026-12-23, at a 2 Mbps limit. The book is *Invasion*
(`039354a5-4e34-4bc0-a9e2-d9a8b5cbdd4a`, 5.8 MB `moov`), saved position 21.016 s.

| Time | Ready after | Failed after ready | Result |
|---|---|---|---|
| 08:08:43 | 1723 ms | 133 ms | `seek-drift` |
| 08:09:09 | 1725 ms | 146 ms | `seek-drift` |
| 08:26:39 | 2044 ms | 131 ms | `seek-drift` |
| 08:35:05 | 1942 ms | 119 ms | `seek-drift` |
| 08:35:07 (JS retry, same server session) | 1611 ms | - | Played, `seekMs=342` |

- `seek-drift` means AVPlayer reported `completed == true`, but `currentTime()` was more than 2.0 s
  from the target. The seek was not cancelled.
- Every failure had `requests=1`, about 103 KB transferred, and nothing buffered.
- Every failure logged `CoreMediaErrorDomain -12938` (HTTP 404). *The Institute* logged the same error
  at 192-203 s and played, so a 404 alone does not explain the failure.
- **We do not know where the player landed.** The log does not record it.

### How Audiobookshelf serves these streams

From `server/objects/Stream.js` and `server/routers/HlsRouter.js` in `advplyr/audiobookshelf`, default
branch, read 2026-12-23. The version on our server was not checked.

- Segments are 6 s. The playlist lists every segment immediately, but FFmpeg creates them over time.
  A segment that does not exist yet returns 404; the server does not wait for it.
- FFmpeg starts 30 s before the session's start time, or at 0. At 21 s it starts at segment 0. At
  196 s it starts at segment 27.
- Requesting a segment **before** FFmpeg's starting segment, or more than 10 past the newest one, kills
  FFmpeg and restarts it near the requested segment.

If AVPlayer opens the stream at time 0 before we seek, a book resumed at 196 s would request segment
0, get a 404 and restart the transcode we warmed up. We have not confirmed that it does this.

## Possible causes (none confirmed)

1. **The target segment was missing.** AVPlayer got a 404 for segment 3 (18-24 s) and settled
   elsewhere. The successful reload fits this. Against it: in the 08:08 and 08:09 failures, HLS had
   probably been warming up for over 9 s.
2. **`currentTime()` was read too early**, before the item's time settled after the seek.
3. **The stricter tolerance.** PR 61 (`c99f0a9`) changed `toleranceBefore` from 0.5 s to zero.
   Alone, this should not cause a miss of more than 2 s.

## Where the code is

Line numbers are from `18b21b3`.

`modules/react-native-audio-pro/ios/AudioPro.swift`
- `applyInitialSeek()`, about 2126: runs when the item is `readyToPlay`, then calls `performSeek`.
- `performSeek(...)`, about 2012: seeks, then checks the 2.0 s limit at about 2042. The failure branch
  sets `STATE_ERROR` and emits "Audio seek did not complete; saved listening position retained".
- `logStreamStartSummary(...)`, about 790: writes the `StreamStart` log line.
- `checkInitialPrepareTimeout(...)`, about 827: the 60 s limit that still covers a pending first seek.

`src/player/player-service.ts`
- `isIncompleteSeekFailure`, 169: matches the native error text. **Changing that text disables the
  JavaScript retry.**
- `runHlsLoadWithSeekRetry`, 2540: the current workaround. It covers Play starts, not the silent restore
  at launch.

## Suggested approach

### Step 1: log where it lands

Before changing behavior, add these to the failure log: target, landed position, `loadedTimeRanges`,
and every `errorLog()` event with its URI and time. Remove tokens and query strings from URIs. Reproduce
once. This should separate the three causes.

### Step 2: retry the seek in place

On drift during the **first** seek of a **remote HLS** item, keep the item and seek again:

- Wait for `loadedTimeRanges` to change, or about 500 ms, then seek to the same target.
- Stop after about 8 s in total, then use the existing failure branch unchanged.
- Read `currentTime()` again after a short delay before calling it drift. If that alone fixes it, cause
  2 was right and the retry can be simpler.

### Step 3: consider seeking before the item is ready

Calling `item.seek(to:)` before attaching the item to the player may make AVPlayer request the target
segment first. That could avoid both the drift and the needless FFmpeg restart. It changes every HLS
start, so try it separately from step 2 and compare timings.

## What must not break

- **Never save a wrong position.** Position capture is blocked while the first seek is pending. Keep
  `initialSeekPending` true and do not call `captureListeningPosition` until the seek really lands.
- Re-check `loadSerial`, `pendingSeekCommand` and `player === self.player` before every retry, so an old
  retry cannot affect a newer book or seek.
- Pause during a retry must win. Only start playback if `requestedPlayback.mayStart` is still true.
- For a "relocate" start (Auto Rewind, for example), use the same command ID for every retry. Call
  `beginRelocation` once, and `abandonRelocation` only on the final failure.
- Keep `toleranceBefore: .zero`. It stops chapter jumps from landing in the previous chapter.
- Leave local files, DirectPlay and ordinary user seeks alone unless step 1 shows they need it.

## How to test

`CLAUDE.md` requires testing to be delegated to an agent using `model: "sonnet"`. A new native build is
needed.

1. In the simulator at a 2 Mbps limit, set *Invasion* to 21 s. Playing it moves the position, so reset it
   before each run.
2. Reload the app, play *The Institute*, then play *Invasion*.
3. Read the native log:

   ```bash
   xcrun simctl spawn booted log show --last 15m --style compact --predicate 'subsystem == "dev.laabs.audio"'
   ```

4. Also test positions of 0 s, about 200 s and over an hour, a multi-file book, an episode, Pause during
   the retry, and switching books during the retry.
5. Run the Jest suite and the Swift tests in `modules/react-native-audio-pro/ios/Tests`.
6. Check once on a phone over a slow connection.

## Done when

- *Invasion* starts from 21 s over HLS at 2 Mbps in 10 out of 10 tries, with one HLS `load-start` each and
  no `hls-seek-retry` trace.
- Playback starts within 2 s of the target, and the saved position is never wrong after a failure.
- *The Institute* starts no slower than now: about 6.0 s from HLS load to moving playback.
- `NEW_FEATURES.md` and ADR 0007 describe the new behavior.
