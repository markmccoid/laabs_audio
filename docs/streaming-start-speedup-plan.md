# Faster streaming start — plan (AudioBooth-inspired)

Status: draft, 2026-12-08. Do this after PR #36 (no sync `asset.duration` on the main thread) is merged.

## Where we are

After PR #36, a cold start in Release takes about **2.0–2.7s** from `engine.load` to the native track being ready. The UI no longer freezes during that time. What remains is how long it takes before audio actually plays.

Our start chain today:

1. `playbackApi.getPlayInfo` creates a new server session on **every** load (`player-service.ts` ~1151).
2. Wait up to `LOAD_PROGRESS_FETCH_TIMEOUT_MS = 350` for fresh server progress (`player-service.ts:129`).
3. `engine.load`: artwork validation, with a timeout of up to `ARTWORK_TIMEOUT_MS = 2500` (`audio-engine.ts:127`).
4. Native: `AVURLAsset` with `AVURLAssetPreferPreciseDurationAndTimingKey: true` on every track (`AudioPro.swift:1062`).
5. Native: wait for `readyToPlay`, then `applyInitialSeek()`, then wait for the seek to finish, then report ready.
6. JS: `performPlay`, then `engine.play`, then `waitForPlaying` (15s timeout, retried once; `player-service.ts:2869/2878`).
7. `automaticallyWaitsToMinimizeStalling` is never set, so it keeps its default of `true`. AVPlayer then buffers more before it starts.

AudioBooth's approach, from their GitHub:
- Precise timing only for Opus.
- `automaticallyWaitsToMinimizeStalling = false`.
- Seek the item at zero tolerance, then call `play()` immediately, with no ready/seek/playing handshakes.
- `AVQueuePlayer` with up to 3 tracks queued.
- Reuse the session for the same item.
- Use local progress immediately.

## Rules for every step

- Make **one change per step**, behind a flag or as a small revertable commit.
- Measure each step with the `[diag]` logs, in Release, on the simulator and on a device.
- Measure two things: tap → first audible progress (`playing` event), and `engine.load` → native ready.
- Cover three cases: a cold start that resumes mid-book, a new book from 0, and a resume after a chapter boundary in a multi-file book.
- Record each result in this doc before starting the next step.
- Delegate testing to a sonnet agent (CLAUDE.md).

## Steps, ordered by expected gain vs. risk

### 1. Turn off `automaticallyWaitsToMinimizeStalling` (native, tiny)
- Set `player.automaticallyWaitsToMinimizeStalling = false` when the player is created.
- **Expected:** playback starts as soon as there is any buffered audio, instead of waiting for AVPlayer's "likely to keep up" estimate. Often the biggest single win on remote files.
- **Risk:** more mid-play stalls on slow networks. Our stream-recovery path must handle `.waitingToPlayAtSpecifiedRate` and `playbackStalled`.
- **Test:** network link conditioner set to 3G / Edge; check that the stall recovers on its own.

### 2. Scope precise timing (native, small)
- `AVURLAssetPreferPreciseDurationAndTimingKey` makes AVFoundation work harder before it reports ready. On VBR MP3 files without a Xing/VBRI table, it can scan the stream.
- Options, in order of preference:
  - (a) Turn it on only for MP3 tracks. AAC/M4B already has exact sample tables.
  - (b) Use it only when the initial seek is far into the file.
  - (c) Drop it, and correct Read-Along and clip timing with the transcript's own times.
- **Why it's there:** Read-Along, bookmark and clip accuracy on VBR MP3 (see `docs/precise-bookmark-bounds-plan.md`). Re-check those after the change.
- **Test:**
  - an M4B book and a VBR MP3 book: compare start time, then seek to bookmarks and check they land where they should;
  - a Read-Along highlight in sync at 1h+.

### 3. Collapse the ready → seek → play handshake (native + JS, medium)
- Do the initial seek on the `AVPlayerItem` **before** it is ready: `item.seek(to:toleranceBefore:.zero, toleranceAfter:.zero)`, or set `currentTime` from `forwardPlaybackEndTime`. Then let `play()` run while the seek is still in flight, the way AudioBooth does.
- On the JS side, `performPlay` should not wait for a separate native "ready after seek" event before calling `engine.play`.
- **Expected:** removes one or two round trips plus the time to finish the seek (about 200–600ms on remote files).
- **Risk:** a brief burst of audio from 0 before the seek lands. Guard this by keeping the rate at 0 until the seek finishes, inside native code, rather than through a JS round trip.
- **Test:** resume mid-book 10×; there must be no audible blip from the beginning.

### 4. Shorten or drop the `waitForPlaying` gate (JS, small)
- Once step 3 lands, report "playing" from the `timeControlStatus` observer, and stop blocking the transport action for up to 15s + retry.
- Keep a watchdog for a play that never starts, but don't make the UI wait on it.

### 5. Skip the 350ms fresh-progress wait when local progress is recent (JS, small)
- If the local progress for this item was written within N minutes and no other device has reported newer progress, start at local progress immediately. Reconcile with the server in the background, and only jump if the server is ahead by more than X seconds.
- **Expected:** up to 350ms saved on every cold resume.
- **Risk:** cross-device resumes. Keep a "jumped to newer position from another device" toast.

### 6. Reuse the playback session for the same item (JS, medium)
- Don't call `getPlayInfo` (which starts a new server session) when an open session already exists for the same item. Reuse it, and only re-fetch if a sync reports it closed.
- **Expected:** removes one server round trip (often 150–500ms) on resume or replay of the same book.
- **Risk:** stale session IDs; the server returns 404 on sync. Handle that by re-creating the session once.

### 7. Don't block load on artwork (JS, small)
- Load the track with no artwork, then set Now Playing artwork when validation finishes. Currently validation can take up to 2.5s.

### 8. Pre-queue the next tracks (native, larger — later)
- Multi-file books: use `AVQueuePlayer` (or preload the next `AVPlayerItem`) so chapter/file boundaries don't pay the whole ready cost again.
- Larger change; do it only after 1–7 are measured.

## Order of work

Do 1 → 7 → 5 → 2 → 3 + 4 → 6 → 8. The cheap, isolated wins come first; the handshake rework comes after the precise-timing decision, because both change when the seek happens.

## Load breakdown (2026-12-08, simulator Release, 6 cold restores)

A loadBook takes about 2.67s. Of that:
- The native stream opening, from item creation to `readyToPlay`, takes **~1.95s (73%)**.
  - The raw log shows why. For this MP3 (170 MB, 5.9h), AVFoundation fetches **almost the entire file** (169.7 MB in one range request) before reporting `readyToPlay`.
  - This is the cost of `AVURLAssetPreferPreciseDurationAndTimingKey`, which scans the whole stream to get exact timing.
  - On the simulator's ~840 Mbps local link that takes 1.6s. On a phone over cellular, or against a remote server, it would take many seconds to minutes, and it uses ~170 MB of data on every load. This matches "some streaming books take longer to load the first time".
- `capture-native-position` takes ~376ms. It waits on a native bridge call that competes with other startup work (library refresh, RevenueCat, imported-audiobook prep).
- The rest is small:
  - getPlayInfo ~50ms;
  - the fresh-progress wait ~31ms (it never hit the 350ms cap);
  - artwork ~40ms;
  - the seek ~0ms.
- Tap Play on a book that has already loaded: ~245ms.

**Consequence:** steps 5, 6 and 7 save little (well under 100ms each). Step 2 (precise timing) is the main lever, followed by `capture-native-position`.

## Results log

Key finding from step 1 testing: seeks and buffering are already fast (native seek→playing ~60ms, ready→playing ~270ms). Starting playback after a cold launch takes ~4.5–5s, and nearly all of that is waiting for `native-ready`. The work should go into the load path (steps 7, 5, 6, 2), not into buffering behaviour.


| Step | Date | tap→playing (before) | tap→playing (after) | Notes |
|------|------|----------------------|---------------------|-------|
| 1 (stall-wait off) | 2026-12-08 | median 265ms (248–398), Play tapped after native-ready | median 400ms (396–432) | Simulator Release, 5+5 interleaved runs. No gain in this flow: track was already buffered when Play was tapped. native-ready unchanged (~2.8s). 90s playback fine. Round 2: Play during load — tap→playing same within noise (1884 vs 2049ms; dominated by load), ready→playing ~135ms slower (272 vs 407ms). Unbuffered 20min+ chapter jumps: same (native seek→playing ~60ms both). **Reverted**; patch kept in scratchpad. Untested on a slow network. |
| 2 (precise timing off for streams, experiment) | 2026-12-08 | load-track 2222ms, loadBook 2764ms, 169.8 MB fetched before ready | load-track 510ms, loadBook 1082ms, 4.6 MB before ready | 4+4 interleaved Release runs. Resume position correct in all 8. 40-min chapter jumps fine. Tap→playing unchanged (357ms). Offline frame scan of this book: CBR 64 kbps, no Xing/VBRI header, so a non-precise seek errs by ≤0.05s anywhere in the 5.9h file. Precise timing bought nothing for this book. |

### Step 2 decision notes
- Precise timing was added in ba2d987 for **VBR MP3s without a Xing table**. On those files, an average-bitrate seek can land many seconds off.
- Those are the only files that need it:
  - CBR MP3 is exact without it, as is an MP3 with an "Info" tag.
  - M4B/AAC is exact from its sample tables.
- Proposed rule: decide per file from a small header probe, a range request for the ID3 header plus the first few frames.
  - If the file has an Info tag, or the first N frames all have the same bitrate: no precise timing.
  - If it has Xing/VBRI, or the bitrate varies: keep precise timing, and accept the slow load only for those books. Alternatively, build our own seek table.
- Analyzer: `mp3_seek_error.py` (scratchpad). Worth moving into `scripts/` if we keep this approach.
| 2 (per-file header check, built) | 2026-12-08 | load-track 2222ms, ~170 MB before ready | First load: probe 167ms (one 131 KB range request), load-track 1065ms, 0.23 MB before ready. Cached loads: load-track 487–535ms, loadBook 0.85–1.03s, 2.9–4.2 MB before ready | Simulator Release, 4 cold starts. CBR verdict cached after the first load. Resume correct; 40-min chapter jump fine. `src/player/mp3-timing-probe.ts`. |

## Critical-path pass (2026-12-09)

These suggestions came from a review of the full streamed-start waterfall. Each one was checked against the code, and some were changed:

| Suggestion | Verdict | What shipped |
|---|---|---|
| Blocking cover `GET` before `AudioPro.play()` | Valid. Native killed playback on an artwork failure, so JS had to pre-validate. | Native artwork failure is now non-fatal and scoped to its load (audio-pro Change 20). JS validation is removed. Artwork never gates start. |
| Full-resolution cover downloaded 3× | Valid. | The Now Playing / CarPlay / widget cover is capped at `width=600` (`buildNowPlayingArtworkUrl`). Native uses `URLCache`. The widget cache keys files by cover version (`v=`) and skips the download when that version is already on disk. Unversioned URLs still refresh. |
| `/me/progress` runs after `/play` | Valid. | Books and episodes start the progress read alongside `/play`. The book cap stays 350ms, measured from the same point as before, so the wait is never longer. |
| Episode progress wait unbounded | Valid: it waited out the full request timeout. | Capped at 1500ms. That is longer than books get, because episodes have no persisted server cache to fall back to. |
| Skip the progress wait when local evidence wins | Valid. `resolveNativeResumePosition` ignores the fallback when native has unsynced evidence or an explicit mark-unread is pending. | `nativeResumeOverridesServer` mirrors that rule. The wait is skipped, and the fetch still merges into caches in the background. |
| Use `session.currentTime` from `/play` as a fallback | Not done. The cached server state already covers this, and session time is not a distinct source of truth. | — |
| Mini player (`TabLayout`) fetches item details + author | Valid: an always-mounted network query fired at load. | Uses `useCachedBookSummary` (SQLite) plus queue author and local artwork fallbacks. No network. |
| `MainPlayerScreen` `useGetItemDetails` | Not changed. It mounts only when the player is opened (not on the start path), and it needs chapters and authors from details. | — |
| Sidecar pull at load | Valid. | Deferred until the item leaves `loading` (capped at 10s). Pulls outside a load are unchanged. |
| Probe runs on Android | Valid: ExoPlayer ignores `preciseTiming`. | Short-circuited off iOS. |
| Shrink probe range 128 KB → 32 KB | **Rejected.** CBR is judged by uniform bitrate across the frames read. 32 KB is ~4s of audio at 64 kbps, so a VBR file with a steady intro would be misjudged as CBR, and that verdict is cached forever (wrong seeks, Read-Along drift). The probe runs once per file. | — |
| Pre-probe track N+1 | Valid. | After each track loads, the next file's verdict is warmed (fire and forget, cached). |
| Engine wait on the probe was not cancellable | Found while testing: a superseded load sat out the probe's own 2.5s timeout. | The wait is now bounded by the load's abort signal. |
| Wider `supportedMimeTypes` | Partly valid. `audio/x-m4a`/`x-m4b`/`wav` are never sent by Audiobookshelf, which labels m4a/m4b as `audio/mp4`. `audio/aac` (raw ADTS) is unsafe: it has no seek index, AVFoundation would need precise timing, and ExoPlayer cannot seek it by default. | iOS adds `audio/x-aiff`, `audio/x-caf`. Android adds `audio/ogg` (ogg/oga/opus), `audio/webm`. |
