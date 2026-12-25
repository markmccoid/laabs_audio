# CarPlay Debugging Log

This tracks CarPlay hardware findings, attempted fixes, and the next logs to capture so fixes do
not reintroduce earlier regressions.

## 2026-12-24 — Rate choices and the current chapter in view

Build `attempt-ad-20261224`.

**Hardware run (build `attempt-ac`).** Mark said the chapter list looks good. The rate choices were a
`CPActionSheetTemplate` then, and his screen showed only 3 of its 6 buttons, so he asked for two columns
and speeds up to 2.25x.

- **Rate choices.** The rate button opens a "Playback Speed" list of tiles from 1x to 2.25x in steps of 0.25
  (`showRateChoices`). A rate set on the phone that isn't one of these still shows on the button, and the
  list says what it is. Mark tested build `attempt-ad` in the car and it works.
- **Columns.** CarPlay decides them, not the app. In the iOS 27.0 simulator's code, six condensed tiles take
  2 columns, or 3 on a wide landscape screen. An action sheet always has one column. Before iOS 26 there are
  no tiles, so the choices are a plain list.
- **Why the old picker failed, and why this one is safe.** Two things broke it, both fixed since: book
  switches removed the native listener for rate picks (Attempt E), and the system rate button cached its
  label (replaced by our own image).
- **Chapters open at the current one.** CarPlay has no way for an app to scroll a list. In the iOS 27.0
  simulator, its list screen (`CPSListTemplateViewController`) can only scroll to the top. So the list
  starts one chapter before the current one, under an "Earlier Chapters" row that goes back up to 10 at a
  time. If the car's row limit cuts the list off, a "Later Chapters" row leads to the rest.
- **Playing indicator.** It moved to the left side, because a long title pushed it off the right. When the
  chapter changes, only the indicator moves. The list is rebuilt only when its chapters change.

**What to look for in the next capture:** `rate chosen …`, then `emit RATE_SELECTED` and `setRates
current=…` with the same rate. No `push rate choices failed` or `leave rate choices failed`.

## 2026-12-24 — Accounts, chapters, and opening or closing the phone app

Build `attempt-x-20261224`. Found by reading the code.

- **Accounts.** Saved shelves (`carplay-shelves-snapshot-v2`) carry the account and library they belong
  to, and only show for those. Saved positions (`carplay-resume-snapshot-v2`) are kept per account:
  resuming takes the furthest one, so two accounts could get each other's place. Old positions are kept
  only when one account is remembered.
- **Opening the phone app.** It sent the car an empty shelf list for about 0.7 s while it read the
  library. Shelves now stay until its own are ready, unless the account or library changed.
- **Links after a launch from the car.** `Linking.getInitialURL()` returns null then, because React
  Native was started without the link. The root layout now also asks `getLinkingURL()`, and the scene
  delegate hands the link over before the window shows.
- **Closing the phone app.** The app delegate kept the closed window alive. It is now released.
- **Chapters.** A car limits list length and drops rows from the end, so a long book could lose the
  current chapter. The list now shows the chapters around it (`CarPlayChapterWindow.swift`; see the entry
  above for how it opens now).
- **Opening Maps during a start.** Without audio, iOS could suspend LAABS. A background task now covers
  a start, for the 30 s or so iOS allows.
- **Play pressed offline.** A failed Play press in the car now shows the same alert as a failed tap.
- The timer probe is gone: the 2026-12-24 `attempt-v` capture confirmed reliable timers.

**Hardware run, 2026-12-24 (build `attempt-x`, capture `carplay-20261224-103916.log`).**

- Two launches from the car, each followed by opening the phone app: every shelf update had all 6
  shelves, and all 38 covers loaded. Passed.
- After an account switch, Mark saw the old account's book stay on Now Playing. Play did nothing, and
  tapping another book cleared it. The book had been started by tapping it in the car. This is not in the
  capture.

**Cause, from the code (build `attempt-y-20261224`).** Native keeps the last book
tapped in the car (`tappedBook`) on Now Playing until it loads. Nothing ever forgot it, so unloading the
player made it look like it was loading again. JS had no book by then, so Play had nothing to start.
Closing a book (account switch, library switch, deleting an imported book, or closing it on
the phone) now calls `clearClosedBook`, which forgets it. Now Playing is then empty until another book is
tapped.

**Hardware run, 2026-12-24 (build `attempt-y`, capture `carplay-20261224-105357.log`).** Mark switched
accounts after tapping a book in the car, and Now Playing still showed the old book.

- At 10:54:11.911 LAABS cleared its Now Playing info. The car read it back as `<NULL>` and redrew the
  screen at 10:54:11.980 with no duration. The dashboard then moved on to another app.
- So the clearing works, but the Now Playing screen keeps its last title and cover when there is no new
  item. The log cannot show the title itself; that part is what Mark saw.

**Fix (build `attempt-aa-20261224`).** Mark tested it in the car and on the phone and it worked; there is no
capture of that run. Closing a book now also leaves Now Playing
and returns the car to the shelves (`leaveNowPlaying`). The next tap opens it with the new book. Review of
`attempt-z` found that an older tap could block this when the closed book was started on the phone;
`RequestedPlaybackState.closingEndsTap` now decides whether a tap outlives the closed book.

**What to look for in the next capture:**

- `book closed, leaving Now Playing` after an account switch, with no `leave now playing failed`.
- `start from the Play button`, then `requestStart failed latest …`, for Play pressed offline.
- No `setShelves: 0 shelves` when the phone app opens.
- `background time ran out while a book was starting` only for a start longer than about 30 s.

## 2026-12-24 — Network handling when the car starts the app

Build `attempt-w-20261224`. Found by reading the code.

**Cause.** The network listener, server recovery, sign-in refresh and sending of saved progress all
lived in the `useAuthBootstrap` hook. A launch from the car never mounts the phone UI, so none of it
ran: `isOnline` stayed `null`, and progress saved offline waited for the phone UI to open.

**Fix.**

- That work moved to `src/auth/session-runtime.ts`, which has no React in it. A CarPlay connection
  starts it, and so does the phone UI. Only the first start does anything.
- Its waits, server recovery, sidecar sync and `waitUntilPlaybackNotPreparing` use reliable timers.
- `yieldToNextFrame` continues after 100 ms without a frame, so catalog and overlay refreshes finish
  with the phone's screen off.
- The sleep timer moved out of React too (`src/player/sleep-timer-runtime.ts`). Playback position
  updates drive it, and those come from native code.
- The phone UI restores the cached server progress that guards against sending an old position. Without
  that cache, an automatic position is now checked against the server first.
- In the car that cache holds only the books played there. When the phone UI opened, it replaced the
  full saved copy. `savedQueriesPersister` now combines the two as the phone UI restores. The saved copy
  is deliberately not loaded in the car: it can be old, and would switch off the server check above.

**Hardware run, 2026-12-24 (build `attempt-v`, capture `carplay-20261224-094721.log`).** Mark reported:

- Progress saved offline reached the server without opening the phone app. Passed.
- The sleep timer paused the book with the phone's screen off. Passed.
- After airplane mode went off, Play on Now Playing did nothing, and the shelf showed the book as
  "Untitled" with no cover. Tapping it there played it. This happened before the capture began.

The capture shows a launch from the car with no phone window. The book was tapped offline at 09:47:41,
Wi-Fi was back by 09:48:28, the server was `reachable` at 09:48:30, and the book played at 09:48:33. The
VPN was on (`utun4`), so `online` stayed `true` and there was no early "No connection" alert. Reliable
timers fired on time. Plain JS timers waited 43 s.

**Cause, from the code (build `attempt-w`).**

- Dead Play button: when a book failed to start twice in a row, the second failure left the request at
  "playing". Native passes Play on only if it isn't already wanted, so it ignored every later press. A
  failed retry now sets the request back to paused.
- "Untitled": a failed start leaves a position but no title, cover or duration, and that was written
  over the book on the shelf. Shelves now ignore playback with no duration.

**Hardware run, 2026-12-24 (build `attempt-w`, capture `carplay-20261224-100128.log`, VPN off).**

- `online` followed airplane mode, and a book tapped offline failed within 0.1 s with an alert.
- Play pressed only after the connection was back: playing 2.5 s later.
- Play pressed twice while offline: each press started a new attempt. Before this build the second one
  would have been ignored. After the connection was back, Play had the book playing 2.4 s later.

LAABS was already running when this capture began, so it does not show a launch from the car.

**What to look for in the next capture**, launched from the car with the phone's screen off:

- `[CarPlay][JS] connection online=true server=…` soon after connecting.
- `connection online=false` when the network drops, unless a VPN is on: a VPN keeps iOS reporting a
  connection. Then `online=true`, and `server=reachable` once the server answers.
- Settings > Progress Logs: a `queue_sync` entry (`reconnect_flush`) from before the phone app opened.
- A sleep timer set on the phone pauses the book in the car at its end time.

## 2026-12-23 — No covers, and a hang starting a book on 5G

Reported from the car on 5G: no cover images, and a book that hung on start until some retrying.
Causes below come from reading the code, not from a capture of that drive.

**Covers.** Every cover on every shelf was requested at once with blocking calls. A failed cover was
never retried, because JS does not push unchanged shelves again. Saved shelves also hold absolute
`file://` paths, which iOS invalidates on each app update, so downloaded covers were missing on a
car-only launch. Now four covers load at a time, the visible ones first, with a 15 s timeout,
retries after 5/20/60 s, and file paths corrected to the current container.

**Taps.** A tap was dropped while another book was starting, so a hung start blocked every book.
Each tap now goes straight to `requestStart`, which cancels the start it replaces, and only the
latest book may show an alert. A streamed book tapped on a cold launch waits for the stored sign-in.

**Crash risk.** CarPlay throws if a navigation call fails without a completion handler. All calls
now have one, run one at a time, and log failures as `[CarPlay] <change> failed`.

**Timers.** Build `attempt-p-20261223` only measured JS timers, with the `timer probe` lines.

**Hardware result (CarPlay Simulator, iPhone, cellular, launched from the car).** Shelves reached
CarPlay about 0.1 s after connecting, no cover failed (most came from saved copies), and three
streamed starts played in 4 to 5 s each. Neither timer probe fired in the 34 s before the capture
ended, with `app=active`. The phone's screen had turned off 3 s before the launch.

**Fix for the timers (build `attempt-q-20261223`).** React Native drives JS timers from the phone's
display while the app is active. CarPlay keeps LAABS active with the phone's screen off, and then no
timer fires. So no timeout, retry delay, poll or fallback to HLS in the start path could fire,
and a slow or stalled start hung. Those waits now use `src/utils/reliable-timer.ts`, which also asks
native for a wake-up (`AudioPro.wakeAfter`) and takes whichever comes first. It covers
`player-service.ts`, `audio-engine.ts`, the start helpers beside them, `playback-api.ts`,
`auth-fetch.ts` and `auth-service.ts`. New waits in those paths must use it too.

The network and server recovery, catalog and overlay refreshes, sidecar sync and the sleep timer still
stalled in the car after this build. See 2026-12-24 above.

**Second hardware run (same setup, build `attempt-q`, phone screen ON).** Plain JS timers fired on
time, so the phone's screen decides it, not a car-only launch. This run therefore does not show the
fix working. It does show:

- A second book tapped 2.5 s into the first one's load replaced it at once and played. Its direct
  stream was dropped after 6 s for HLS, and it was playing 8.5 s after the tap.
- In airplane mode, requests got no answer for about 20 s. A progress request was ended by its 15 s
  timeout. The book tapped meanwhile waited, then played by itself 22 s after the tap, once the
  network was back. No alert, because the answer came before the 25 s request limit.
- iOS never reported the network as gone, because the VPN kept the path "satisfied".
- No navigation, cover or start failure was logged.

- Now Playing kept the old book's title and cover until the server answered, and the controls acted on
  it: a skip pressed during the wait moved the old book.

**Third hardware run (build `attempt-q`, airplane mode left on).** A book tapped at 22:59:10 failed
after 54 s (two 25 s request limits). The alert closed itself 4 s later. The failure also unloaded the
old book and emptied Now Playing, so it had no title or cover, and the next book tapped started from
that empty screen. No shelf cover was requested or logged as failed, so the missing covers in the
report were most likely Now Playing's; the log could not rule out the shelves.

**Fix (build `attempt-r-20261223`).**

- Now Playing shows the tapped book's title, author and shelf cover at once. Skip, seek, next/previous
  and chapter picks are ignored until it loads.
- If the start fails before the new book replaces the old one, the old book comes back, paused
  (`requestStart(id, { keepLoadedOnFailure: true })`, used only by CarPlay). Otherwise the failed book
  stays on screen and Play retries it.
- The alert stays until the driver taps OK.
- Shelf covers on screen are kept even if the image cache drops them, and `setShelves` logs how many
  covers have no URL or are not loaded.

**Fourth hardware run (build `attempt-r`, phone screen off, app already running).** From the log
`carplay-20261223-231654.log`:

- Reconnecting pushed 6 shelves and 38 covers, none missing.
- The 3000 ms `reliable` timer fired after 3202 ms with the phone's screen off. No `js` timer line was
  logged at all.
- Each tapped book's title and cover were on Now Playing within about 0.15 s, online and offline.
- A start with no network failed after 33 s (DNS error -1003). The alert stayed until it was dismissed
  8 s later.
- **Fault 1.** The old book came back, then Now Playing went blank 0.5 s later. The old book's own
  stream had failed on the same dead network, and native error teardown cleared Now Playing and removed
  the remote commands.
- **Fault 2.** A downloaded book tapped next loaded but stayed paused until Play was pressed. Pause had
  been pressed 6 s earlier on the blank screen. With no handler registered, iOS held it and delivered it
  1 ms after the tap registered the handlers again.

**Fix (build `attempt-s-20261223`).**

- A native error keeps the book on Now Playing, paused, with Play available. A failed start or recovery
  does too (`engine.unload({ keepNowPlaying: true })`). Closing a book still clears the screen.
- Play on a book whose stream failed while paused now loads a fresh stream. Before, native had no
  player to start and JS did not know.
- Play/pause presses delivered within 0.5 s of a tap that had to register the handlers are ignored.

**Fifth hardware run (expected build `attempt-s`; the log does not show it).** From the logs
`carplay-20261223-232857.log` and `carplay-20261223-233027.log`, phone screen off for the offline part:

- Offline start of a streamed book: alert after 34 s, shown until dismissed. The old book came back
  paused with its title, and stayed.
- A downloaded book tapped next started without pressing Play, in under 0.5 s.
- That book, "Micropractice", was missing its large cover (`artworkImage (null)` at 23:31:26), although
  LAABS had sent it. The sixth run explains why.
- With no connection from the first request, both 25 s play requests ran out: 54 s until the alert.
  With the connection lost mid-request it was 34 s. iOS adds up to about 7% to these waits.
- **Fault.** Play was pressed while a book loaded. When that start failed, the old book came back with a
  Pause button and no sound, for 8 s, until Pause was pressed. CarPlay switches the button as soon as
  Play is pressed. iOS still said `Paused`, because it follows the audio, not the published rate.

**Fix (build `attempt-t-20261223`).** Play pressed while the tapped book loads
returns `.commandFailed`, so CarPlay is no longer told that it worked.

**Sixth hardware run (build `attempt-t`).** From the log `carplay-20261223-234345.log`:

- Play pressed five times while two books loaded: each time `CommandFailed`, then the Play button again.
- Both failed starts showed the alert after 32 s, and the old book came back paused.
- The failed book, tapped again once online, played after 2.4 s.
- Play on the returned streamed book started at once. Its stream had not died, so it was not reloaded.
- **Fault.** The returned downloaded book had no cover, also after Play. The tap opened Now Playing, and
  CarPlay asked for the old book's 480 px cover. The book changed before it got an answer (`Got nil items
  for artwork request`). CarPlay cached that as "no cover" under the artwork id and reused it. A cover it
  had already loaded at that size is not affected.

A simulator test showed that the artwork id depends only on the pixels: a new object or an unchanged
redraw keeps it, and one changed pixel gives a new id.

**Fix (build `attempt-u-20261223`).**

- Each load, and each return after a failed start, sends the cover with a recoloured corner, so CarPlay
  asks again.
- Play keeps returning `.commandFailed` until the tapped book is heard. Before, it reported success once
  the player existed, so a failure while buffering could still leave a wrong Pause button.
- The build is now logged with each `book selected` line from JavaScript.

**Manual check, 2026-12-24 (expected build `attempt-u`; no log was captured).** Mark ran both tests by
hand and reported that everything came back good:

- Missing cover: after a failed offline start, the downloaded book returns paused with its cover, and
  keeps it after Play.
- Dead stream: a streamed book whose stream died offline carries on once the connection is back.

Still untested: a failure while buffering.

What to look for in the next capture, with the phone's screen off (`Screen On: 0` in the log):

- After a failed start, no `No available artwork catalog to load for song title (null)`.
- Play after the network returns starts the old book (`loadBook:start` with its id).
- A downloaded book tapped after a failed start plays without pressing Play.
- Play pressed while a book loads: `status=CommandFailed`, then `Showing play button`, also after the
  start fails.
- After a failed start, `new artworkImage` is an image, not `(null)`, even if `Got nil items for artwork
  request` appeared at the tap.
- `setShelves: … not loaded` is 0 after a failed start. If covers are missing anyway, note which screen.
- `cover failed local=… status=… errorCode=…`: why a cover is missing. Status 401 or 403 means the
  server wants a token for covers, which CarPlay does not send.
- `requestStart result accepted latest <id>` for the last book tapped.

## 2026-07-22 — Compact cycling playback-rate button

The custom Now Playing rate image now draws its complete label and cycles directly through
`1x`, `1.2x`, `1.5x`, `1.7x`, and `2x` instead of pushing a Speed list. Rendering uses a
condensed font, the full CarPlay button-image width, and the connected vehicle's display scale.
The selected value updates optimistically before the existing `RATE_SELECTED` bridge event so
rapid taps advance instead of repeatedly selecting the same rate. Build marker:
`attempt-o-20260722`.

## 2026-07-22 — Chapter selections did not seek

A captured hardware trace showed the complete selection path through
`emit CHAPTER_SELECTED` and the JavaScript `chapter selected` handler, followed by no
`seekTo` trace. The chapter ID was valid; the request was silently rejected by
`playerService.jumpToChapter` because `playbackControlIntent` was still present.

Headless CarPlay freezes JavaScript timers, so a completed intent's 350 ms cleanup timer may
never remove it. Book-start requests already treated a completed intent past its settle window
(or an intent older than the stale threshold) as inactive, but chapter jumps used a raw
presence check. Intent blocking rules now live in one tested helper, and chapter seeking clears
a completed/stale intent before proceeding. Build marker: `attempt-n-20260722`.

## Status (2026-07-03, end of Attempt F) — verified working on hardware

Verified with CarPlay Simulator + physical iPhone (workflow section below): headless cold
launch, downloaded book playback with saved-progress resume, book→book switching (A→B→C),
per-book rate changes with a correct rate label, and a failed stream-only selection that leaves
the current book playing. Shipped fixes, in dependency order:

| Fix | Root cause | Where |
| --- | --- | --- |
| Book switches died after the first one | `cleanup()` blanket `removeObserver(self)` destroyed the CarPlay NotificationCenter observers on every switch | `AudioPro.swift` (Change 12) |
| Taps/rates dead-ended headless | JS `setTimeout` never fires in a background/headless CarPlay launch — retries, intent settle-clear, and engine timeouts were all timer-based | `player-service` (`finishedAt` settle + 22 s stale-clear), `carplay-service` (store-tick retries), `audio-engine` (event-enforced deadlines) |
| Rate label `0×` | `changePlaybackRateCommand` never enabled; the CarPlay rate button derives its label from that command's state | `AudioPro.swift` (Change 10) |
| Wrong rate right after a switch | `AudioPro.play()` read the previous book's rate from the module store; rate now set before `play()` | `audio-engine.ts` |
| Now Playing title showed a filename | Queue items carried per-file track titles | `queue.ts`, `player-service.ts` |
| Failed stream selection killed current audio | Teardown ran before the new session was known startable; now preflight-then-commit | `player-service.loadBook` |
| Cold-start resume at 0 | No local per-book resume candidate before hydration | `carplay-resume-snapshot.ts` + resume resolution |

Diagnostics that must stay: build marker `attempt-f-20260703` (`CARPLAY_SERVICE_BUILD`), os_log
(`carPlayDebugLog`) for all native CarPlay logging — NSLog does not relay through
`idevicesyslog` — and the `[CarPlay][trace]` console breadcrumbs. Capture with
`scripts/carplay-log-capture.sh`.

## 2026-07-03 hardware follow-up

### Hardware results before follow-up fix

- Cold launch from the car showed shelves.
- Cold-start downloaded book playback worked.
- Opening LAABS on the phone while CarPlay was connected no longer crashed.
- Streamed books failed from headless cold launch, but worked after the phone app was opened.
- CarPlay rate picker changed audio speed, but the Now Playing rate label still showed `0×`.
- Cold-start downloaded playback could start at 0 instead of saved progress.

### Attempt A: resume snapshot + stream prompt + rate-button refresh

Implemented:

- `carplay-resume-snapshot-v1` in MMKV, used as a `carplay_resume_snapshot` resume candidate.
- Stream failures for non-downloaded books changed to `Open LAABS on your phone to stream this book`.
- Added native rate metadata logs.
- Tried reinstalling `CPNowPlayingPlaybackRateButton` when default rate metadata changed.

Hardware regression reported after Attempt A:

- Rate label still showed `0×`.
- Rate picker no longer changed speed.
- Saved per-book rate was not pulled in.
- Cold-start downloaded book started at correct progress.
- Switching to a different book from CarPlay got stuck on the first started book.

Follow-up action:

- Reverted the risky `CPNowPlayingPlaybackRateButton` reinstall/cache-bust. That was the only
  Attempt A change that altered the previously-working rate picker mechanics.
- Kept passive native rate metadata logging.
- Made `src/carplay/carplay-service.ts` logs emit outside `__DEV__` so hardware logs can show
  `ITEM_SELECTED`, `RATE_SELECTED`, and `requestStart` outcomes.

### Attempt B: rate command, book-title metadata, selection-window + intent hardening

User-confirmed still broken after Attempt A's revert: rate label not showing the real rate,
book switching inconsistent, Now Playing title showing the audio filename.

Root causes found by code inspection and the fixes applied:

1. **Rate label `0×`** — `MPRemoteCommandCenter.changePlaybackRateCommand` was never enabled and
   `supportedPlaybackRates` never set. `CPNowPlayingPlaybackRateButton` derives its label from
   that command's state; `MPNowPlayingInfoPropertyDefaultPlaybackRate` alone is not enough.
   Fix (`AudioPro.swift`): enable the command with supported rates (defaults mirror the JS
   presets; refreshed from every `carPlaySetRates` push) and register a target that posts the
   existing `rateSelected` notification so Siri/system rate changes flow through
   `playerService.setRate` like picker taps. The `CPNowPlayingPlaybackRateButton` installation
   itself was NOT touched (that reinstall regressed the picker in Attempt A).
2. **Title showed filename** — queue items were titled with the per-file track title
   (`detailsTrack?.title || track.filename || fallbackTitle` downloaded,
   `track.title || title` streamed) and `audio-engine` forwards that as the Now Playing title.
   Fix: queue items now carry the book title in both `player-service.ts`
   (`toDownloadedQueueItem`) and `queue.ts`. No phone UI consumed per-track titles.
3. **Book switching inconsistent** — three compounding problems:
   - The CarPlay selection retry loop gave up after 10 × 700 ms = 7 s, but a competing start
     can hold the playback-control intent for up to the 20 s streamed-start timeout. Every tap
     inside that window dead-ended. `SELECTION_MAX_ATTEMPTS` raised to 40 (28 s window).
   - `requestStart` ran `seedDisplayedResumePositionForLoad` outside its `try/finally`; a throw
     there leaked the intent and silently blocked every later tap until app restart. Moved
     inside the `try`.
   - No stale-intent recovery existed. `beginPlaybackControlIntent` now discards an active
     intent older than 30 s and proceeds, so a leaked intent self-heals on the next tap.

### Attempt C: atomic rate on switch + retry/intent state-machine hardening

Hardware result after Attempt B: **first** book was fully correct (rate showed, rate change
applied and re-displayed). On switching to a **second** book the rate label stayed `1×`, and a
**third** switch did nothing. Progressive degradation (1st perfect → 2nd partial → 3rd fails)
points at state that accumulates or is not reset per switch.

Findings and fixes:

1. **Rate not re-seeded on the new session.** `AudioPro.play()` reads its `playbackSpeed` from
   the module's internal JS store, which still held the *previous* book's rate; `engine.load`
   only corrected it with a *follow-up* `setPlaybackSpeed`. So at the moment CarPlay establishes
   the new Now Playing session (and seeds the rate button from
   `MPNowPlayingInfoPropertyDefaultPlaybackRate`), the rate was briefly wrong, and CarPlay can
   cache that label. Fix (`audio-engine.ts`): call `setPlaybackSpeed(rate)` **before** `play()`
   (updates the internal store so `play()` seeds the session at the right rate — the native call
   is safely skipped while there is no player) and again after. Native (`AudioPro.swift`): reset
   `lastPublishedCarPlayDefaultPlaybackRate = nil` at the top of `play()` so the new book's rate
   is definitively re-published.
2. **Third-book switch dead-end — retry attempt-counter carry-over.** The CarPlay selection
   retry re-read the mutable `pendingSelectionId` inside its `setTimeout`, so a book tapped while
   a previous selection was still retrying inherited the previous item's attempt count and could
   exhaust retries immediately. Fix (`carplay-service.ts`): the retry now carries its own
   `itemId` + `attempt`; supersession is handled only by the guard at the top of
   `runPendingSelection`.
3. **Intent-leak window vs. retry window misaligned.** Attempt B set the stale-intent threshold
   to 30 s but the CarPlay retry window is ~28 s, so a leaked intent would outlast the retries
   (dead-end) *and* jam the phone's transport controls for 30 s. Fix (`player-service.ts`):
   lowered `PLAYBACK_CONTROL_INTENT_STALE_MS` to 22 s (just above the 20 s streamed-start
   timeout, below the ~28 s retry window) so a leaked intent self-heals before the retry loop
   gives up and a genuinely slow start is not preempted.

Diagnostics added: `[CarPlay] changePlaybackRateCommand fired rate=…` (system/Siri rate changes),
`[CarPlay] selection retries exhausted <id>` (retry give-up). Combined with the existing
`requestStart result <status> attempt <n>` and `nowPlaying rates …` logs, the next hardware
capture should show exactly where a switch stalls.

### 2026-07-03 evening capture: STALE BUILD on device — test invalid, one real finding

First capture with `scripts/carplay-log-capture.sh` + CarPlay Simulator
(`logs/carplay/carplay-20260703-230041.log`). Analysis showed the phone was running an **old
Debug build** with none of the Attempt B/C fixes:

- Zero native `[CarPlay]` NSLogs (`scene connected`, `setShelves:`, `book selected:`,
  `emit …`) — all committed in HEAD — while the CarPlay scene demonstrably ran.
- JS `[CarPlay]` logs printed even though HEAD gates them behind `__DEV__` → Debug build.
- No `requestStart result` success logs (committed in HEAD) after a book that audibly played.

Countermeasure: `carplay-service` now logs `service initialized <CARPLAY_SERVICE_BUILD>`
(currently `attempt-c-20260703`). **Every future capture must show this marker near app start;
otherwise the install is stale and the test is invalid.** Bump the constant on every
CarPlay-affecting change.

Real finding that survives the stale build: on a headless cold launch, tapping a second book
failed in ~50 ms with `requestStart failed AuthUnavailableError: Missing server URL`
(`MISSING_SERVER_URL` is thrown by `auth-fetch` when `authStore` has no server URL). Timing
shows book 2 resolved as **not downloaded** → streamed path → `playbackApi.getPlayInfo` →
immediate throw. Two candidate explanations to distinguish on the next (valid) run:

1. Book 2 genuinely was not downloaded — then current code's alert ("Open LAABS on your
   phone…") is the correct behavior and the tester should pick downloaded books.
2. Book 2 WAS downloaded but `resolveDownloadedSession` returned null headless — the new
   `trace loadBook:session-resolved <id> kind=streamed` line would prove it (kind=streamed for
   a downloaded book = bug in downloaded-session resolution, e.g. device-books hydration or
   ino mapping).

### Attempt D (2026-07-03 late): headless timer freeze — the root cause of stuck switches

Second CarPlay-Simulator capture (`logs/carplay/carplay-20260703-231223.log`), build marker
`attempt-c-20260703` present → current JS. Two systemic bugs proven, plus a tooling correction.

**Tooling correction first: NSLog does not relay through idevicesyslog on current iOS.** The
whole capture contains zero uncategorized app log lines — from any process. The "stale native
build" conclusion drawn from missing NSLogs in the earlier capture was partly an artifact of
this. All native `[CarPlay]` logging is now `os_log` (subsystem `laabs.carplay`, category
`CarPlayDBG`, helper `carPlayDebugLog` in `CarPlaySceneDelegate.swift`) which relays reliably;
`carPlayTrace` in `player-service` now always `console.log`s (RCTLog→os_log Info relays even in
Release — verified in this capture).

**Bug 1 — JS timers do not fire in a headless CarPlay launch.** Book B's selection retry
(`setTimeout`, 700 ms) provably never fired: `requestStart result ignored attempt 0` was logged
for B and later C with no attempt 1+ in the following 6+ seconds. Everything timer-based is
dead in this state: selection retries, the 350 ms intent settle-clear, and every engine
`waitForState` timeout.

**Bug 2 — book A's `requestStart` never resolved.** No `requestStart result` line for A ever
appeared even though audio played and rate change worked. With frozen timers, a single missed
event in `waitForPlaying`/`waitForState` hangs forever, holding the playback-control intent —
so B and C were `ignored` ("stuck on book A").

Fixes (all in this attempt):

- `playback-store` / `player-service`: intents now carry `finishedAt`; the gate treats an
  intent whose settle window has passed as cleared (time-based check at the next request, no
  timer needed). The 22 s stale-clear stays as the backstop for hung requests.
- `carplay-service`: selection retries are additionally driven by playbackStore updates —
  native progress events tick the store ~1 Hz during playback, giving an event-driven retry
  clock that works headless (`maybeRetryPendingSelection`). Attempt state moved to module vars;
  a `pendingSelectionBusy` flag prevents overlap.
- `audio-engine`: `waitForState` deadlines are also enforced inside `settleStateWaiters` on
  every incoming event, so an expired waiter is rejected at the next audio event instead of
  hanging forever.
- New traces to pinpoint any remaining hang: `loadTrack:engine-load`,
  `performPlay:waiting-for-playing`, `performPlay:playing-wait-retry`,
  `performPlay:playing-confirmed` — all via console.log (visible in Release).

Expected next capture: `[CarPlay][trace] …` lines bracketing every switch step, plus native
`[CarPlay]` lines (os_log) for scene/emit/rate metadata. If a switch still stalls, the last
trace line names the stage.

### Attempt E (2026-07-03, capture 3): ROOT CAUSE — cleanup() removed the CarPlay observers

Capture `logs/carplay/carplay-20260703-232512.log`, marker `attempt-d-20260703`. The Attempt-D
fixes verified on hardware: A→B switch worked end-to-end (`intent:settle-expired-cleared` →
full `loadBook` trace → `requestStart result accepted`). Then:

- Rate change on book B: rate rows posted `rateSelected`, but **no `emit RATE_SELECTED`** ever
  appeared — nothing reached JS. Rate change dead.
- Book C tap: native `[CarPlay] book selected: <C>` logged, then **no `emit ITEM_SELECTED`** —
  the selection died inside NotificationCenter. Stuck on B.

Root cause: `AudioPro.cleanup()` called the blanket `NotificationCenter.default.removeObserver(self)`,
which removes **every** observer for the instance — including the five CarPlay observers
registered in `init` (connected/disconnected/itemSelected/chapterSelected/rateSelected).
`cleanup()` runs on every book **switch** (`engine.unload()` → `clear()` → `resetInternal` →
`cleanup`). So:

- Cold start → book A: no transition, no cleanup → observers alive → A works, its rate picker
  works, and a switch to B works.
- The A→B switch itself runs `cleanup()` → observers gone → every subsequent CarPlay tap and
  rate pick posts to nobody. Explains ALL prior "stuck after the first switch" and
  "rate stopped working after switching" reports, and their inconsistency (any path that
  triggered `clear()` before the first tap — e.g. persisted-book unload — killed taps
  immediately).

Fix: `cleanup()` now removes only the main player's `AVPlayerItemDidPlayToEndTime` observer
(object-scoped). The blanket form also killed the ambient player's end-of-track observer — a
latent ambient bug fixed by the same change. CarPlay observers remain init→deinit as designed.

Build marker bumped to `attempt-e-20260703`. Verify matrix next run: A→B→C→A with a rate change
on each book between switches; every tap must produce the full
`book selected → emit → event → trace loadBook:* → accepted` chain.

### Attempt F (2026-07-03): failed stream selection must not kill current playback

Attempt E verified on hardware: books load, switches work, rate changes apply per book. New
issue: selecting a NON-downloaded (stream-only) book from a headless CarPlay session showed the
correct `Open LAABS on your phone to stream this book` alert, but dismissing it left the
previous book in a zombie state — Now Playing progress advancing with **no audio**, pause dead.
Re-selecting the book from the list recovered.

Cause: `loadBook` tore down current playback (`closeActiveBookForTransition` → engine unload →
`AudioPro.clear()`) BEFORE discovering the new book couldn't start (streamed session fetch
throws `MISSING_SERVER_URL` headless). The stale `MPNowPlayingInfo` kept "progressing" on the
car screen with no player behind it.

Fix (`player-service.loadBook`): session resolution is now a **preflight** — the downloaded
session resolve and, for non-downloaded books, the streamed `getPlayInfo` fetch happen BEFORE
the old book is closed. Teardown only happens at the commit point once the new session is in
hand. A preflight failure throws without touching playback state
(`trace loadBook:preflight-failed-kept-playing`): the current book keeps playing, CarPlay shows
the alert, phone shows the toast. Marker bumped to `attempt-f-20260703`.

Verify: while a downloaded book plays via CarPlay (headless), select a stream-only book →
alert appears → OK → the downloaded book must still be audibly playing with working
pause/resume. Then confirm normal downloaded→downloaded switches still work.

### Attempt G (2026-07-04): startup-autoplay regression fix + headless streaming (Phases 1–2)

**Startup autoplay regression.** After `bdbff49`, the app-startup restore
(`_layout.tsx` → `loadBook(autoPlay:false)`) audibly started playing any book with a saved
rate ≠ 1×. Root cause: assigning a non-zero `rate` to `AVPlayer` IS the play command, and two
native spots did it regardless of pause state — `play()` pre-rolled the rate BEFORE its
`autoPlay` check, and `setPlaybackSpeed()` assigned `player.rate` unconditionally. Latent until
the CarPlay rate fix started seeding the real book rate before `play()`. Fixed by gating both
(changes doc Change 13); paused rate changes now apply on `resume()`, which already re-applies
`currentPlaybackSpeed`.

**Headless streaming (docs/carplay-cold-start-streaming.md Phases 1–2, implemented):**

- Phase 1: `hydrateFromStorage` is single-flighted in `auth-store` and now also called at
  bundle scope from `carplay-init.ts`, so a car-initiated cold launch hydrates
  serverUrl/tokens without React. Expected capture lines: `hydrate:start` near boot, then a
  streamed selection reaching `loadBook:session-resolved … kind=streamed`.
- Phase 2: SecureStore secrets now use `AFTER_FIRST_UNLOCK` keychain accessibility (readable
  during a locked-phone car session); a v3 migration delete-and-rewrites existing secrets to
  adopt the class, skipping (and retrying next hydrate) if the Keychain is unavailable.
  Token-refresh persist failures no longer discard freshly rotated in-memory tokens.

Build marker: `attempt-g-20260704`. Hardware checks: (1) headless cold launch, phone unlocked,
stream a non-downloaded book from CarPlay — should play; (2) same with the phone LOCKED (after
having unlocked once since boot) — should also play; (3) startup restore with a 1.25× book —
must load paused; (4) regression pass on the A→B→C switch + rate matrix.

## CarPlay Simulator + physical iPhone test workflow (2026-07-03)

Repeatable desk setup — no car needed. Uses **CarPlay Simulator.app** (installed in
`/Applications`, from Apple's "Additional Tools for Xcode") driving the real phone over USB,
with a live log capture the agent can read.

### One-time setup (done)

- `brew install libimobiledevice` — provides `idevicesyslog` / `idevice_id`.
- `scripts/carplay-log-capture.sh` — streams the phone syslog (USB preferred, Wi-Fi pairing
  fallback), filters to `CarPlay|LAABS|AudioPro`, tees to `logs/carplay/<timestamp>.log`
  (gitignored).
- JS logs are mirrored into the device syslog via the native `carPlayLog` bridge method
  (`AudioPro.swift`/`AudioPro.mm`): `console.log` never reaches the phone log in Release
  builds, so `carplay-service` mirrors every `[CarPlay]` line as `[CarPlay][JS] …` and
  `player-service` emits `[CarPlay][JS] trace loadBook:* / intent:*` breadcrumbs.

### Per-session procedure

1. Plug the iPhone into the Mac via USB (CarPlay Simulator requires USB). Trust if prompted.
2. Build/install the current code: `npx expo run:ios --device --configuration Release`.
3. Terminal A: `./scripts/carplay-log-capture.sh` — leave it running for the whole session.
4. Open `/Applications/CarPlay Simulator.app` and connect the phone; the CarPlay screen
   appears in its window.
5. Run the test matrix below, then hand the captured `logs/carplay/*.log` to the agent.

### Test matrix (book-switch + rate focus)

Use three DOWNLOADED books A/B/C with different saved rates if possible.

- **T1 cold start**: swipe LAABS away on the phone, reconnect in CarPlay Simulator, open
  LAABS on the CarPlay screen, start book A. Expect saved resume position and A's rate on
  the Now Playing rate button.
- **T2 rate change**: change the rate from CarPlay. Label must update and audio speed change.
- **T3 switch A→B**: from a shelf, tap B. Now Playing must show B's title/cover and B's rate.
- **T4 switch B→C, then C→A**: repeat twice more — the 3rd+ switch is where failures were
  reported.
- **T5 rapid taps**: while A is playing, tap B and then C within a second or two. C must win.

### Expected log sequence for a healthy switch (T3/T4)

```text
[CarPlay] book selected: <id>              ← native row/cover tap
[CarPlay] emit ITEM_SELECTED (hasListeners=1)
[CarPlay][JS] event ITEM_SELECTED
[CarPlay][JS] book selected <id>
[CarPlay][JS] trace loadBook:start <id> (from=<prev id>)
[CarPlay][JS] trace loadBook:transition-closed <prev id>
[CarPlay][JS] trace loadBook:session-resolved <id> kind=downloaded tracks=<n>
[CarPlay][JS] trace loadBook:track-loaded <id> track=<i> rate=<r>
[CarPlay][JS] trace loadBook:play-result <id> state=playing
[CarPlay][JS] requestStart result accepted latest <id>
[CarPlay] nowPlaying rates playback=<r> default=<r>
```

Failure signatures:

- `book selected` with no `requestStart result` or `requestStart failed` after it → the start is
  hung; check the last `trace loadBook:*` line.
- `trace loadBook:error <id> <message>` → the load path failed; the message says where.
- `trace loadBook:play-result … state=paused|loading` → engine started but never reached
  playing (watchdog/fallback territory).
- Healthy trace but rate label wrong → check the nearest `nowPlaying rates … default=` value;
  if it is correct, the issue is CarPlay-side label rendering.

## Useful phone logs

For hardware/TestFlight/device builds, use **Console.app** or **Xcode > Devices and Simulators >
Open Console** with the iPhone selected. Filter for:

```text
[CarPlay]
```

Also useful filters:

```text
AudioProCarPlayEvent
requestStart result
rate selected
setRate failed
nowPlaying rates
setRates current
book selected
emit ITEM_SELECTED
emit RATE_SELECTED
```

For simulator builds, this predicate has worked:

```sh
xcrun simctl spawn <udid> log stream --level info --predicate 'processImagePath CONTAINS "LAABS" AND eventMessage CONTAINS "CarPlay"'
```

## What to capture next

### Rate picker regression check

Steps:

1. Start a downloaded book from CarPlay.
2. Open Now Playing.
3. Tap the rate button.
4. Pick a different rate.

Expected log sequence:

```text
[CarPlay] setRates current=...
[CarPlay] emit RATE_SELECTED (hasListeners=1)
[CarPlay] event RATE_SELECTED
[CarPlay] rate selected <rate>
[CarPlay] nowPlaying rates playback=<rate> default=<rate>
[CarPlay] refreshed Now Playing rate button label=<rate>
```

Interpretation:

- Missing `emit RATE_SELECTED`: native button/list handler did not fire.
- `emit RATE_SELECTED` present but missing `event RATE_SELECTED`: RN event bridge/listener problem.
- `rate selected` present but no speed change: `playerService.setRate` or native `setPlaybackSpeed`
  path problem.
- Correct `setRates current=...` but missing `refreshed Now Playing rate button label=...`:
  native `CarPlayCoordinator.setRates` did not refresh the custom image button.
- Refresh log present but the visible button is stale: capture the current button image path;
  the app should be using `CPNowPlayingImageButton`, not `CPNowPlayingPlaybackRateButton`.

### Book switch regression check

Steps:

1. Cold launch LAABS from CarPlay.
2. Start downloaded book A.
3. Drill into a shelf.
4. Tap downloaded book B.

Expected log sequence:

```text
[CarPlay] book selected: <book B id>
[CarPlay] emit ITEM_SELECTED (hasListeners=1)
[CarPlay] event ITEM_SELECTED
[CarPlay] book selected <book B id>
[CarPlay] requestStart result accepted latest <book B id>
```

Interpretation:

- Missing native `book selected`: CarPlay row/cover tap did not hit the intended item.
- Native `book selected` present but missing `emit ITEM_SELECTED`: NotificationCenter bridge issue.
- `emit ITEM_SELECTED` present but missing JS `event ITEM_SELECTED`: RN event bridge/listener issue.
- JS event present but no `requestStart result`: the start is hung (see the failure signatures above).
- `accepted` present but Now Playing stays on A: player transition/load path issue after
  `requestStart`.

### Cold-start progress check

Enable progress logging in the app, then after a cold-start CarPlay test open:

```text
Settings > Progress Logs
```

Look for a `progress_resolution` entry for the selected book. The candidate list should include
`carplay_resume_snapshot`; if it is chosen, the book should start at that timestamp.
