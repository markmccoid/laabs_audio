# New Features and Fixes

Use this file as the tester-facing change log. When making a commit, add a new entry at the top with the commit date, short commit hash, a concise summary, and the main thing testers should verify.

## Recent Changes

- `2026-12-31` `pending` - Up Next: pick the books to hear after the current one. Nothing plays by itself yet; a book ending still stops.
  - Long-press a book on Home, in Lists or in Search, or open the "..." menu on its page. Play Next puts it first; Add to Up Next puts it last.
  - The player shows an "Up Next" pill beside the author, and Home shows a button, only while the list has books. Both open the list. The cover should stay the same size with the pill.
  - Drag to reorder, swipe left to remove, Clear to empty it. Close and reopen the app; the order should be kept.
  - Play a book from the list. It should move to Now playing and out of the list. Then play a different book: the first one should be back in its old place.
  - Finish a listed book, or mark it read. It should leave the list for good, and Now playing should be gone once the book ends.
  - Tap a book in the list, or Now playing. Its page should open inside the sheet, with Back to the list. Open another book from that page; Back should go one step at a time.

- `2026-12-31` `pending` - In the Original book page layout, a book with several authors shows each one as its own button.
  - Open a book with two or more authors. Tap each name; the sheet should list that author's books.
  - A book with one author should look the same as before.

- `2026-12-30` `pending` - View Author in the long-press menu of books on Home, in lists and in search.
  - Choose it on a book with one author: a sheet should list that author's books, including ones written with someone else. Tap one; its page should open in the same tab.
  - On a book with several authors, View Author should list each name.
  - In an author or series sheet, books that are favorites should show the heart, and Fav should remove the favorite.

- `2026-12-30` `pending` - Fav, Read and Share now sit in a row across the top of the menu you get by long-pressing a book on Home, in a list or in search results.
  - Long-press a Home cover, then a book row in Lists and in Search. The three should be side by side, each with its icon, above Play and Bookshelves.
  - Tap Fav, then long-press again. The heart should be filled; tapping it again removes the favorite. Read works the same way, after a confirmation.

- `2026-12-30` `pending` - A third book page layout, Open Folio, and descriptions that open and close smoothly in every layout.
  - Choose it in Settings → System → Display → Book details layout. Original and Folio should look the same as before.
  - In Open Folio, check the book title in the header, the blur as the page scrolls under it, the chapter line, and the Play and round action buttons.
  - Tap the cover. It should fill the screen; pinch to zoom, then close it with the X.
  - In each layout, open a long description, scroll to its end and close it. The page should glide back to the start of the description. Drag during the glide and the page should follow your finger.
  - Scroll down a book page in each layout. The tab bar should still shrink, with the mini player beside it.

- `2026-12-29` `pending` - Book links and Siri close any open sheet or the player before showing the book's page.
  - Open a sheet on a book page, then open a link to another book. The page should fill the screen, with a Back button, and the sheet should be gone.
  - With the player open, open a shared link to the book that is playing. Its page should show. Tapping the widget should still leave the player up.
  - Start a new bookmark, type a note, then open a link. The app should ask about saving and stay where it is; open the link again afterwards.

- `2026-12-29` `pending` - Opening a book from the Downloads sheet no longer stacks a second copy of its page.
  - On the page of a book that is downloading, tap the floating button, then that book. The sheet should close, and Back should leave the book in one tap.
  - Tap a different book in the sheet. Its page should open on top, in the same tab.

- `2026-12-29` `pending` - The download sheet is one card that follows the book: not downloaded, queued, downloading, failed or on this device.
  - Open the sheet in each state. A queued book says how many are ahead of it; a running one shows percent, size and files done.
  - Turn on airplane mode mid-download. The sheet should say it is waiting for a connection, then carry on.
  - Tick "Also transcribe after download" before or during a download, then reopen the sheet. The choice should still be there.
  - With several downloads, tap "Show all downloads" to switch to the queue.

- `2026-12-29` `pending` - See and manage downloads from anywhere: covers show each book's download state, and a floating button opens the queue.
  - Queue three books. Their covers show a clock while waiting, a filling ring while downloading and a cloud when done. Check Home, Lists, Search, the book page and related books.
  - Tap the round button above the mini player. Remove a waiting book, cancel the running one, and tap a book to open its page.
  - Check that the button never covers anything you need, with and without the mini player and after scrolling the tab bar away. It is hidden on the full player.

- `2026-12-28` `pending` - Book downloads keep going while the app is in the background or the phone is locked. Needs a new app build.
  - Start a large book, lock the phone for a few minutes, then open the app. The book should be finished or much further along.
  - Queue two books and lock the phone. The second should start once the first is done, though iOS may take its time.
  - Start a large book, then swipe the app away. iOS stops the download; reopening the app should carry on from the finished files.
  - With Wi-Fi only switched on, leave Wi-Fi mid-download. Nothing should download until Wi-Fi is back.

- `2026-12-28` `pending` - Queue several books to download. They download one after another, and the queue survives closing the app.
  - Download three books in a row, then remove the second from its download sheet. The first and third should finish and play offline.
  - Close the app from the app switcher mid-download and reopen it. The book should carry on, keeping the files it already had.
  - Turn on airplane mode mid-download, then turn it off. The queue should continue by itself.
  - Turn on Settings → System → Download books on Wi-Fi only, then switch to mobile data. The book should show "Waiting for Wi-Fi".
  - Download a book split into disc folders with repeated file names. Every part should play.

- `2026-12-28` `pending` - Sheets opened from book details show the same gradient as the book page, not one flat color.
  - Open Download, Chapters, Bookmarks, Shelves and Series from a book with a two-color cover, at both sheet heights, in light and dark mode.
  - Start a download, close the sheet and tap Open on the download message. The sheet should have the book's colors.
- `2026-12-28` `pending` - Siri starts a book without talking over it, and understands more natural play requests on iOS 27.
  - Say “Play [book title] in LAABS Audio”. The book should start with no “Playing …” announcement. Ask for a book you don't have and Siri should still say it couldn't find it.
  - Try “Play [title] by [author] in LAABS Audio” and “Play the audiobook [title] in LAABS Audio”.
  - Search for a book in Spotlight: it should appear once, with its cover, and open the book page without playing.

- `2026-12-27` `pending` - Sheets opened from book details match the book page's background color, header included.
  - In light and dark mode, open Chapters, Bookmarks, Shelves, Download and Series from a book. Check the header and body are one color and the text is readable.

- `2026-12-27` `pending` - Choose the original or Folio book details layout in Settings → System → Display.
  - Open a book in both layouts, then relaunch the app and verify it remembers the selected layout.

- `2026-12-27` `pending` - Long titles in Folio’s More by author carousel fit on one line beneath their covers.
  - Verify that a long title ends in an ellipsis and the neighboring cards stay aligned.

- `2026-12-27` `pending` - Folio shows listening progress inside the full-width playback button.
  - Check the darker fill against the percentage, tap the time underneath to switch modes, and open the full-width chapter row.
  - Verify Book Info shows transcript availability, audio file counts and formats, bitrate, total size and ebook details on books with different file types.

- `2026-12-27` `pending` - Folio places listening time beside playback and shows Transcribed when a transcript is available.
  - Tap the chapter title to open the chapter list. Toggle listened and remaining time and check both controls stay the same size when playback changes.

- `2026-12-27` `pending` - Folio shows continuous progress under the cover and groups Download, Bookmarks and Shelves in one compact row.
  - Verify a book with many chapters has no progress marks. Tap the blue listened time to switch to purple time left and back. Check download state, file size and saved counts.

- `2026-12-27` `pending` - Folio book details prototype
  - Tap the neighboring covers to browse a series, or choose the series name or an author to see more books. The synopsis now precedes the related book shelves.
  - Verify that Listen and Chapters sit together, the current chapter and elapsed or remaining time appear during listening, and Download shows the size, progress or downloaded state. Check a standalone book and a long series title.

- `2026-12-27` `pending` - Book Details redesign — Editorial Stage (Sample Design 1):
  - Centered cover artwork without the old side icon strip or floating speed pill, followed by tappable series kicker pills, bold display title, tappable author byline, compact metadata line (duration, published year, tappable narrator), inline status/format pills, and centered book rating.
  - Full-width primary Play/Pause button paired directly beside Chapters (showing chapter count), with a unified progress bar underneath and tappable elapsed/remaining listening time toggle.
  - Labeled 3-tile action strip for Download (showing Downloaded, live Downloading progress, Busy, or available size), Bookmarks (with saved count), and Shelves (with shelf membership count).
  - Inline "In This Series" (marking the current book) and "More by [Author]" horizontal cover carousels powered by local SQLite data, plus a cleaner About card, collapsible Genres/Tags chips, and populated-only Book Info rows.
  Tester focus: no native build needed. Open books that are unstarted, in progress, finished, downloaded, actively downloading, streaming-only, in a series, and by a multi-book author in light and dark mode. Check Play/Pause, Chapters, progress time toggle, Download/Bookmarks/Shelves tiles, Series and Author carousels with zoom transitions, scroll tab-bar minimization, and offline/signed-out states.
- `2026-12-27` `pending` - Add To Bookshelves sheet matches the new Bookshelf settings:
  - Shelves have the same colored band and icon for their type, and are grouped into On Home, Not on Home and Removed from App, in Home's order. A checkmark shows the shelves the book or episode is on.
  - Open Bookshelf Settings is now always at the bottom of the sheet, for books as well as episodes.
  Tester focus: no native build needed. Add and remove a book, an imported book and a podcast episode on device-only and playlist shelves, on and off Home, and in dark mode.
- `2026-12-26` `pending` - Main player: touch and hold the cover for a menu:
  - Share Book opens the same share sheet as the book page.
  - Mark as Favorite adds the book to your favorites, or removes it if it is already one. It is greyed out when you are offline or signed out.
  - Book Details closes the player and opens the book's page in the tab you came from. If that page is already open under the player, the player just closes.
  - Imported books only show Book Details. Podcast episodes have no menu.
  Tester focus: no native build needed. Try each option with the player opened from Home, Lists, Search, Settings and the book's own page, and check that Back never shows a duplicate page. Check that a normal tap on the cover does nothing, and that quick and slow swipes down on the cover still close the player. Try an imported book and a podcast episode.
- `2026-12-25` `pending` - Bookshelf settings in one list, and no more shelves with the same name:
  - Settings > Bookshelves is now one list in two parts, On Home and Not on Home. A colored band and icon show each shelf's type: Built-in, Device-only or Playlist. The minus and plus buttons take a shelf off Home or put it on.
  - There is no separate editor page. Tapping a shelf opens a menu with its settings, and a shelf is named right in its row.
  - The + menu adds shelves. For a Playlist Shelf it lists the playlists you removed from the app, so you can add one back instead of making a second one with the same name.
  - Two shelves can't have the same name. Capitals and extra spaces don't count as a difference, and built-in shelves and playlists removed from the app count too. This also covers renaming a playlist in the Lists tab, Make Playlist and Restore.
  - New shelves go to the top and are shown on Home. Before, a new playlist shelf in a book library started hidden.
  Tester focus: no native build needed. Remove a playlist from the app, try to make a shelf with its name in other capitals, then add it back from the + menu. Make a playlist on the Audiobookshelf website, then try to make one with the same name in the app. Convert a device-only shelf to a playlist. Add, rename, reorder and delete shelves in a book library and a podcast library, and in dark mode.
- `2026-12-25` `pending` - Sign-ins, new Wallet screens:
  - Settings > Sign-Ins shows each sign-in as a card in its own color. The active card is on top, with its libraries under it.
  - Tapping another card lifts it to the top to look at it, without switching. Switch, or any of its libraries, makes it active and opens Home.
  - The card's top corner shows the sign-in's state and the action that changes it: Active with Sign Out, Switch, or Signed out with Sign In. Edit and Delete are in a small card set into the lifted card, in the same place for every sign-in.
  - Add and Edit show the card changing as the form is filled in.
  Tester focus: no native build needed. With two, three and more sign-ins, lift active, inactive and signed-out cards, use each action, and open libraries from active and inactive cards. Repeat with a long sign-in name, with large text and in dark mode.
- `2026-12-24` `pending` - Sign-ins: see and open any sign-in's libraries, and safer switching:
  - A sign-in's libraries can be listed without switching to it, and picking one switches to that sign-in and library in one step.
  - If switching fails partway (for example the server stops answering), the app goes back to the sign-in you were using. Before, it could stay on the new one with only an error message.
  - Changing a sign-in's name or color no longer sends you Home, and no longer hides a "sign in needed" warning. A changed password is checked with the server before it is saved.
  - Adding a user who has no libraries shows an error and no longer leaves an unusable sign-in in the list.
  - Signing out, or deleting the active sign-in, now says when it also signs out another sign-in for the same user. A wrong password says so instead of "Auth request failed (401)".
  - Switching from Settings > Sign-Ins no longer opens a second hidden copy of the whole app each time. Those copies used memory, and could freeze the app when an accessibility tool read the screen after a switch.
  - A new sign-in gets a color that no other sign-in uses, until all eight are taken.
  - Signing out of, or deleting, the active sign-in keeps you on Sign-Ins so you can pick another one. Before, it always ended on the Welcome screen.
  - A sign-in with several libraries and none picked now opens Sign-Ins instead of the library sheet. If you leave without picking one, Home shows "No Library Selected" with a button, instead of an empty screen.
  Tester focus: no native build needed. Switch sign-ins from Home and from Settings > Sign-Ins, with the server running and stopped, and confirm a failed switch leaves you where you were.
- `2026-12-25` `pending` - Search: the keyboard gets out of the way, and results start at the top:
  - Dragging the book or podcast results dismisses the keyboard. Opening the filter sheet dismisses it too, and it no longer comes back when the sheet closes.
  - After the results change, the list goes back to its true top instead of leaving its header under the status bar.
  Tester focus: no native build needed. On iOS 26 and iOS 27, search for a book, drag the results, open and close the filter sheet, then change the search text and the filters. Repeat in a podcast library, and in grid and list view.
- `2026-12-24` `pending` - Player sheets match the main player's cover color:
  - Rate, Sleep Timer, Ambient, Chapters, Bookmarks, Add Bookmark, Bookmark Details and the episode bookmark screens now use the main player's cover color, with light text and white main buttons, in both light and dark mode.
  - Opened from a book page or Read Along, these sheets keep the normal light or dark theme.
  - Clip editor: the start, end and playhead markers have clearly different colors, and handle grips, the Point/Clip switch and the selected time are easier to see. The end marker is also darker in the light theme.
  - Error text in dark mode and text fields on the episode Bookmark Details screen are readable again.
  Tester focus: no native build needed. In light and dark mode, open every sheet from the player with a few differently colored covers, and check that all text and the grab handle are easy to see. Trim a clip and check the handles, playhead and selected times. Open Chapters and Bookmarks from a book page and confirm they use the normal theme. Repeat the bookmark screens with a podcast episode.
- `2026-12-23` `pending` - Send a seek to the server soon after it is made, also while paused:
  - Moving the slider, skipping, or jumping to a chapter saved the new position on the device, but the app could mistake the end of its own seek for a newer one and never send it. The server then got it only at the next pause, regular sync, or app launch.
  - Now the position is sent as soon as the seek is saved, for books and podcast episodes. During quick repeated seeks or skips, a seek that a newer one replaces is not sent.
  - If the server cannot be reached, the seek is queued. That failed request also starts the automatic server check, so the position is sent when the server answers again, including a seek back to the start.
  - Seeking and skipping do not wait for the server.
  Tester focus: no native build needed for this change. Open the app with a downloaded book restored and, without pressing Play, drag the slider: the server should show the new position within a few seconds. Stop only the server, seek back while paused, start the server, and confirm the position arrives within about 30 seconds without pressing Play. Repeat with a podcast episode and with a seek to the very start. Skip several times quickly, with the server running and stopped, and confirm the position does not jump back.
- `2026-12-23` `86b7143` - Listening stats, and listening time for downloaded books:
  - Listening to downloaded audiobooks and episodes is now recorded on the device and sent to Audiobookshelf. Before, only streamed listening counted. Past downloaded listening cannot be recovered.
  - Book pages show a "Your listening" card after the description, genres and tags. It opens a sheet with position over time, speed, longest session and the session list. Each session shows its start and end position and chapters; tap it for the end time, amount covered, approximate speed and how it played. Every other session is shaded, in light and dark mode, so rows are easier to tell apart.
  - Settings > Listening Stats shows the last 7 days, month or year, streaks, books, a calendar, and time-of-day and weekday habits.
  Tester focus: play a downloaded book for a few minutes, pause, and confirm the time appears once in Audiobookshelf's own listening sessions and in LAABS. Repeat offline, then reconnect. Mark a downloaded book finished and confirm it stays finished. Open a book's sessions and check the positions and chapters against what you listened to. Open Listening Stats for the first time on an account with a long history, then again offline.

- `2026-12-23` `pending` - Clear the "Audiobookshelf unavailable" banner by itself after reconnecting:
  - Right after airplane mode is turned off, or when returning to the app, a request can fail before the network is usable. That one failure used to leave the banner up, and streamed books unavailable, until you pressed Play or Retry.
  - Now, while the app is open and the server looks unavailable, the app checks it again on its own: at once when you return to the app or the network changes, otherwise after 1 second and then at longer gaps up to 30 seconds. The banner clears as soon as the server answers.
  - The banner now waits 5 seconds before it appears, so a short failure does not show it. The "Device offline" banner still appears at once.
  - Offline listening, bookmarks, and playlist changes that could not be sent because of that failure are sent again when the server answers.
  Tester focus: no native build needed for this change. Turn on airplane mode, use the app, leave it, turn airplane mode off, and return: the banner should not stay, and offline listening should reach the server without pressing Play. Repeat using Control Center without leaving the app. Stop the server and confirm the banner appears after a few seconds, then start it and confirm the banner clears within about 30 seconds.

- `2026-12-23` `pending` - Stop an old position on the device from replacing newer progress on the server:
  - Loading or closing a book saves its position on the device. Those saves used to count as new listening even when nothing had moved, so a book you had only opened, or had already synced, could start from its old position and then save that over newer progress from another device.
  - Now only real changes count: listening, seeking, finishing, or marking a book read or unread. Starting at the server's position counts as already synced.
  - When the app reconnects and the server accepts your offline listening, that position now counts as synced, for books and podcast episodes. Before, it could still replace newer progress made later on another device.
  - Opening the app online, or reconnecting, now also sends a position that was saved on the device but never queued: the last stretch when the app was closed while playing offline, and a seek made while paused offline. Before, those stayed on the device and could replace newer progress made later on another device.
  - Loading a streamed book or episode again while its stream is still open now uses the current server position. Before, it could jump back to where that stream was first opened.
  - Offline listening and seeking backward still win over the server, as before. If you listen offline on one device and then on another, the first device's offline position still wins when it is used again.
  - A never-played book that an older iOS version left at the start is ignored. Other books an older version left marked as unsynced can still use the device's position once more.
  Tester focus: a new native build is needed (`ListeningPositionLedger.swift` and `ListeningPositionStore.kt` changed). Play a book, pause it, open a different book, then listen further in the first book on another device; back in LAABS Audio, confirm it resumes from the newer position, both streamed and downloaded. Listen in airplane mode, restart the app, reconnect, and confirm the offline position is kept. Then listen further on another device and confirm LAABS Audio resumes from there; repeat with a podcast episode. Seek back to the start while offline and confirm the book stays there. Force-close the app while playing in airplane mode, reconnect, open the app without pressing Play, and confirm the server gets the last position; repeat with a seek made while paused.

- `2026-12-23` `pending` - Show playback sooner and sync after Auto Rewind:
  - With Auto Rewind on, resuming a loaded book now sends the rewound position to the Audiobookshelf server. Before, that sync could be skipped without any error, and the server caught up only at the next pause or regular sync. It runs in the background, so audio does not wait for the server. The app still rewinds and saves the new position on the device first.
  - Streamed books show as playing, and the full player opens (if that setting is on), as soon as the player reports playing. Before, both waited until the position had visibly moved. The check that audio really started still runs, and seek and skip buttons stay locked until it passes.
  - If audio is reported as playing but never moves, the error can now appear in the full player instead of on the book page. A start that fails earlier still keeps you on the book page.
  - Pausing in the first moment of a start no longer counts as an interruption, so the next Play does not rewind.
  Tester focus: no native build needed. Turn on Auto Rewind, pause a streamed book, then tap Play on a slow connection: audio should resume promptly from the rewound position, and the server should show that position shortly after. Start a streamed and a downloaded book from the book page and confirm the full player opens once, as audio starts. Tap Play then Pause quickly during a start and confirm it stays paused. Start a book with the server unreachable and confirm you stay on the book page with an error.

- `2026-12-23` `pending` - Stop a late seek from acting after a stalled start has timed out:
  - Native iOS: when a book fails to start in time, its unfinished jump to the saved position is now cancelled and fully cleaned up. Before, if that jump finished after the error was shown, it could save a listening position and start playing on its own.
  - The saved listening position is kept, and loading the book again works as usual. Error messages and timeout lengths are unchanged.
  Tester focus: a new native iOS build is needed (`AudioPro.swift` changed). Start a streamed book from a saved position on a connection that stalls until the error appears, then restore the connection. Confirm nothing starts playing by itself and the saved position is unchanged, then tap Play and confirm the book resumes from that position and seeking works.

- `2026-12-23` `pending` - Wait for the starting audio before opening an HLS stream:
  - When the app's position was more than about 30 seconds behind the position saved on the server, the server had not transcoded the audio at the app's position. The first seek landed several seconds too late, failed, and the stream had to be loaded again. LAABS Audio now asks the server for that piece of audio and waits up to 6 seconds for it before loading. If it does not arrive, the stream loads as before and the existing retry still applies.
  - A new `[player-service][hls-start-segment]` log shows the app's and the server's positions for each HLS load, and `[player-service][stream-start]` includes `hlsStartSegmentWait` when there was a wait.
  Tester focus: no native build needed. On a ~2 Mbps connection, leave a large M4B well ahead on the server (for example at 5 minutes), move the app back to about 21 seconds without syncing, and play it. Confirm it starts at the right place, with no `hls-seek-retry` trace. Pause during loading and confirm it stays paused.

- `2026-12-22` `pending` - Harden streamed starts and failed seeks (follow-up to PR #61):
  - A dropped connection or server error no longer marks a book as unable to DirectPlay for 30 days. Only real decode or format errors do, and replacing the file on the server now clears the mark. Marks saved by the previous version are discarded, but the book header sizes it learned are kept.
  - Starting a book with a small header no longer makes fast Wi-Fi look slow and sends the next large book to HLS. A small header that was clearly slow to download still counts, so later large books on a slow connection go straight to HLS.
  - After one large M4B times out on a slow connection, other large M4Bs on that network go straight to HLS instead of each waiting 6 seconds. Before, the timeout itself was saved as a speed several times too fast.
  - If an HLS stream opens but fails to jump to the saved position, it is loaded once more before an error is shown.
  - Fixed the check for server HLS sessions (`playMethod` 2, not 3), so an open HLS session can be reused and a replaced file is noticed.
  - The check that finds a book's header size now gets 4 seconds instead of 1.5, so on a ~2 Mbps connection a large M4B can switch to HLS at 6 seconds instead of waiting the full 12.
  - The `[player-service][stream-start]` log now includes `moovSizeBytes`, `estimatedKBps` and `directPlayAbandonedMs`.
  - The HLS warm-up now runs beside the DirectPlay session instead of closing it on the server, so listening time is still reported. It also waits up to 6 seconds instead of 2.5 when DirectPlay is already progressing, or when the book has a small header and the connection recently measured fast, which avoids needless server transcodes. Slow or unmeasured connections keep the 2.5-second warm-up.
  - When LAABS Audio chooses HLS itself and HLS fails, it now tries DirectPlay before showing an error.
  - Native iOS: after a failed seek, Play keeps playing instead of pausing again about a second later, and the saved position is kept.
  Tester focus: install a new native iOS build (`AudioPro.swift` and `ListeningPositionLedger.swift` changed). Drop the connection while a book is starting, reconnect, and confirm the next start uses DirectPlay. Start a small book and then a large M4B on fast Wi-Fi and confirm both use DirectPlay. Listen to a book that took more than 2.5 seconds to start and confirm its listening time appears in Audiobookshelf. With Auto Rewind off, make a seek fail while offline, reconnect, tap Play, and confirm it keeps playing and saving.

- `2026-12-22` `pending` - Fix native seek state leaks, chapter-boundary landing, and slow-stream seek timeouts:
  - Native iOS `AudioPro.swift` now always clears `pendingSeekCommand` (and `initialSeekPending`) on failed or drifted seeks and checkpoint/relocation errors so subsequent seeks and position captures are never stranded.
  - Native remote seeks now use `toleranceBefore: .zero` with `toleranceAfter: 0.5s` so jumping to a chapter boundary never lands in the previous chapter.
  - Increased the JS seek timeout for normal remote streams from 5 seconds to 12 seconds (so slow links and HLS FFmpeg jumps finish cleanly), while keeping 5 seconds for local files and Auto Rewind's fast dead-session detection.
  Tester focus: install a new native iOS build (`AudioPro.swift` changed). Jump to multiple chapter boundaries on streamed books and confirm the player always lands inside the selected chapter; scrub far ahead on a throttled ~2 Mbps or HLS stream and confirm 6–10s seeks succeed; trigger a failed seek while briefly offline, reconnect, and confirm subsequent seeks and progress saves continue normally.

- `2026-12-22` `761e190` - Recover stale streamed sessions when resuming after a long pause without Auto Rewind:
  - Standalone streamed resumes in `performPlay` now try in place for up to 8 seconds and, if the server session has gone stale while Play is still requested, automatically close the old session and rebuild from a fresh server session instead of timing out at 20 seconds and resetting to an error.
  - Pressing Pause at any point during recovery still wins and leaves the player paused.
  Tester focus: disable Auto Rewind in Settings, pause a streamed book long enough for the server session/TCP stream to expire, then tap Play; confirm playback recovers automatically without an error, and confirm tapping Pause during recovery keeps playback paused.

- `2026-12-22` `aa8f8ab` - Smart DirectPlay-vs-HLS startup for large-`moov` streamed books:
  - Added fail-open MP4 `moov` box probing (`stream-hls-policy.ts`) paired with a per-server throughput tracker that resets automatically on `NetInfo` network changes, so large-header M4B books (such as *The Institute*) skip the 12-second DirectPlay wait on slow cellular or hotel Wi-Fi while returning to DirectPlay automatically on fast Wi-Fi.
  - Added a 2.5-second staggered HLS warm-up hedge (closing the unused session if DirectPlay wins), tightened large-`moov` cold-link cutover to 6 seconds, and added a 6-second progress grace window when native has already reached `readyToPlay`.
  - Fixed HLS fallback error classification so native timeout/seek errors containing `"saved listening position retained"` (and media errors mentioning `"required"`) fall back to HLS cleanly, and fixed native `AudioPro.swift` so initial seeks are no longer counted as first audible playback movement.
  Tester focus: install a new native iOS build (`AudioPro.swift` changed). On a ~2 Mbps link, confirm *The Institute* switches cleanly to HLS on first play and starts directly on HLS on repeat starts on the same network; switch back to fast Wi-Fi and confirm it returns to DirectPlay automatically.

- `2026-12-21` `pending` - Phase 3 slow-network streaming startup optimizations & automatic HLS fallback:
  - Added automatic DirectPlay → HLS (`forceTranscode: true`) fallback for streamed books and episodes (both active Play starts and silent cold-start restores): if a DirectPlay stream has not reached `readyToPlay` within 12 seconds (such as large-`moov` M4B files like *The Institute* on a 2 Mbps link) or fails with a media/decode error, LAABS Audio unloads the stalled item immediately to free bandwidth, closes the DirectPlay session, requests an HLS transcoded session, and starts from small HLS segments inside the existing 60-second prepare budget.
  - Paused competing background network traffic (`refreshShadowLibraryCatalog` library pages, startup `fetchReconciledUserServerState` warmup, and pending progress/bookmark/sidecar sync flushes) whenever `isPreparingPlayback` is true so stream startup gets full bandwidth on slow connections.
  - Stopped firing a competing `GET /api/me/progress/:id` (and episode progress GET) during streamed startup when `POST /play` already returns `session.currentTime` (guarded against finished/stale-zero conflicts) or when local native evidence already decides the resume position.
  - Wired proactive JWT token refresh (`shouldRefreshSoon()`) on app foreground and a 60-second active interval (yielding during playback preparation) so Play taps avoid surprise `/auth/refresh` stalls on the critical path.
  - Updated `POST /api/items/:id/play` requests to send Audiobookshelf's expected `deviceInfo` (`deviceId` persisted per device, `clientName`, `clientVersion`, `manufacturer`, `model`) and `mediaPlayer`, reused open streamed sessions on transient stream recovery before opening a fresh session (preserving ADR-0007 fresh-source retry after start failure), and added live native `load-start` / `readyToPlay` `os_log` breadcrumbs in `AudioPro.swift`.
  Tester focus: install a new native iOS build (`AudioPro.swift` changed). Under Network Link Conditioner at ~2 Mbps, cold-start and play large M4B books (such as *The Institute* and *The You I've Never Known*): confirm DirectPlay books with small headers still start directly, confirm huge-`moov` books automatically switch to HLS around 12s and begin playing shortly after instead of hanging for 60s, confirm library refresh/sync does not starve startup, and check `[player-service][stream-start]` (`hlsFallbackTriggered`, `reusedSession`) and `[AudioPro][stream-start]` (`stage=load-start` / `stage=readyToPlay`) logs.

- `2026-12-21` `65a2785` - Phase 2 slow-network streaming startup improvements:
  - Native iOS `AudioPro.swift` enables fast-start buffering (`automaticallyWaitsToMinimizeStalling = false`) paired with a 30-second `preferredForwardBufferDuration` cushion on remote streams, KVO-driven `loadedTimeRanges` / `isPlaybackLikelyToKeepUp` auto-recovery when a non-cached stream hits an empty buffer right after start/seek (preventing false `PAUSED` states and 5s premature `"stalled"` loops before first audio movement), and 0.5s seek tolerance on remote streams.
  - Collapsed the `load → seek → play` bridge handshake for `autoPlay: true`: native now starts playback directly once the initial seek and `ListeningPositionLedger` commit succeed (still honoring ADR-0041 durability and ADR-0042 Pause-during-preparation cancellation), eliminating the paused-load → `readNativeSnapshot` → redundant `setRate` → `performPlay` → `readNativeSnapshot` → `resumeRequested` round-trips.
  - Replaced the shared 20-second wall-clock kill-switch with stage-aware and progress-aware start budgets (`POST /api/items/:id/play` 25s timeout with 1 automatic transient retry; native prepare allows the full 60s outer cap while `AVPlayerItem.status == .unknown` downloads progressive M4B/MP3 headers/`moov` atoms where `loadedTimeRanges` and `accessLog` are empty, plus 25s idle / 60s max once ready; 90s outer attempt ceiling and 95s stale-intent guard).
  - Kept the “Still loading audio…” toast visible throughout slow-network connecting/buffering until playback starts, pauses, fails, or switches targets instead of dismissing after 4 seconds, deferred remote artwork until actual audio movement begins, and added concise per-stage startup timing logs (`playInfoMs`, `playMethod`, `mimeType`, `nativeReadyMs`, `seekMs`, `playingMs`, `firstMovementMs`, and failure stage/reason/AVFoundation error codes) in both JS and native `os_log`.
  Tester focus: install a new native iOS build (`AudioPro.swift` changed). On a throttled ~2 Mbps link (Network Link Conditioner or slow cellular), test M4B books with large metadata atoms (such as *The You I've Never Known* and *Boost Your Brain Power*) from both 0:00 and mid-book; confirm they load and start without premature 20s timeouts, confirm the “Still loading audio…” toast stays visible until audio starts or fails, confirm tapping Pause while loading keeps the book paused, and check `[player-service][stream-start]` / `[AudioPro][stream-start]` logs for stage timing breakdowns.

- `2026-12-20` `pending` - Phase 1 slow-network streaming startup hardening:
  - Remote streams now always open with fast start (`AVURLAssetPreferPreciseDurationAndTimingKey = false`, matching AudioBooth) with zero pre-flight MP3 range probes, eliminating the 100–200+ MB full-file scan that prevented VBR/Xing MP3s from loading below ~50 Mbps. Local downloaded files keep precise timing.
  - Explicit Play taps while online now clear a stale `serverConnectionStatus = "unreachable"` latch so retries actually hit the server, and timed-out `meApi.getProgress` / `getEpisodeProgress` reads are aborted instead of lingering on slow links.
  - Native iOS `AudioPro.swift`: treats `.AVPlayerItemPlaybackStalled` as transient `"buffering"` instead of immediately triggering `recoverStream()` teardown loops, distinguishes active buffering (`loadedTimeRanges` advancing) from true stalls (15s no buffer growth vs. 5s), clears sticky `"stalled"` state as soon as playback moves, skips redundant `player.rate` writes and redundant zero-tolerance seeks at `0:00`, relaxes post-seek verification tolerance from `0.1s` to `2.0s`, and defers uncached remote Now Playing cover downloads until audio starts playing.
  - `BookControls` and `EpisodeControls` keep skip/chapter buttons steady during brief mid-playback rebuffering instead of flashing disabled/enabled, and `"loading"` → `"playing"` transitions no longer re-run auto-rewind.
  Tester focus: install a new native iOS build (`AudioPro.swift` changed). Under Network Link Conditioner (3G / Very Bad Network) or slow cellular, start an MP3 book (such as *Salem's Lot*) and an M4B book from both 0:00 and mid-book; verify playback starts well below LTE speeds without controls flashing disabled/enabled, confirm Lock Screen artwork appears once playing, and confirm tapping Play after a transient timeout retries cleanly.

- `2026-12-10` `pending` - Streamed-start critical-path hardening and PR #41 review fixes. Artwork fetch failures and missing/malformed artwork URLs on iOS no longer stop playback, and stale Now Playing covers are cleared when switching books or when artwork fails to load. Background server-progress fetches can no longer overwrite the displayed position when local evidence (mark-unread or unsynced rewind) wins; episode loads skip wasted progress requests and clear timeout timers cleanly. The mini player uses the cached thumbnail cover and preserves downloaded-only and imported-book metadata fallbacks when the queue is empty, and Bookmark Sidecar pulls stay deferred through streamed preparation and skip failed loads.
  Tester focus: install a new native iOS build (native `AudioPro.swift` changed). Mark a streamed book unread or rewind offline, then press Play and confirm the slider stays at the local position while loading. Switch between books (including one with missing cover art) and verify Lock Screen / CarPlay artwork never shows the prior book's cover and playback still starts. Check the mini player cover and title/author in normal, downloaded-only, and imported-only modes.

- `2026-12-06` `pending` - Bookmark Sheet review fixes. Closing the sheet right after opening it now still resumes the book. Saving with no book loaded, or with an empty title, now says why instead of doing nothing. Episode clip sharing now uses the same share code as books. Behind the scenes, the sheet is split into focused pieces, and the clip-length and Fine Scrubbing rules are shared rather than copied. Suggested titles now show times as `01:05` (the app's usual format) instead of `1:05`.
  Tester focus: while a book plays, open the bookmark sheet and close it at once; playback should resume. Share a clip's audio and text from a saved episode clip, and from a book clip. Fine Scrubbing on the Chapter Scrubber should still slow at the same distances.

- `2026-12-06` `pending` - Replace the audiobook bookmark and clip screens with one two-detent Bookmark Sheet. Opening it pauses playback. Half height is the quick path: a suggested title, the pin 3s before "now", and one-tap Save. Drag up for the full editor: a zoomable tape with IN/OUT brackets, Fine Scrubbing, edge auto-scroll, Mark In/Out, a red playhead you can drag by its dot (its time is always shown above the tape), Reset (back to the clip start or the bookmark), Last 5s, the note and Share. Sharing an unsaved clip saves it first and keeps the sheet open. Closing returns to the Listening Position and resumes if the book was playing; Auto-Rewind applies only after a visit longer than a minute. Episodes still use the old editor.
  Tester focus: add a bookmark while a book plays; playback should pause, and Save should take one tap and resume playback. Switch to Clip: it should cover the last 15s heard. Drag the brackets and move the finger up to slow the drag; hold a bracket near the tape edge and the tape should scroll. Play a clip and press Reset; it should restart from the IN bracket. Drag the playhead dot while previewing; listening should continue from where you let go. Last 5s should play the ending. Edit a saved clip, swipe down, and choose Discard; the sheet should close. Share Audio on a new clip, then check the Replace prompt by starting a bookmark on the same second as an existing one.

- `2026-10-01` `d021916` - Add iOS PDF Read-Along with audio-following pages and a single translucent box that follows the narrated paragraph. Optional paragraph maps are validated and cached separately; manual browsing clears the box, and Resume following restores it at the current Listening Position.
  Tester focus: open a mapped PDF during playback and confirm pages and paragraph boxes follow narration. Pause and resume, seek, change speed, and check paragraph boundaries and gaps. Browse to another page and verify audio does not move; Resume following should return to the current page and paragraph. Confirm a missing or mismatched paragraph map leaves page following available.

- `2026-09-30` `86c2268` - Fortify streamed playback recovery and make Play/Pause follow the latest request across app and system controls. Natural audiobook completion now resets the control to Play and records the book as finished, including offline.
  Tester focus: start streamed and downloaded books, pause or resume during preparation, and confirm the latest request takes effect without cancelling reusable preparation. Stall a stream and verify recovery is bounded and Play remains available after failure. Play multi-file audiobooks through file boundaries and then through the book's end; transitions should keep playing, while natural completion shows Play and marks the audiobook finished, even offline.

- `2026-09-28` `pending` - Use an existing ABS book transcript instead of offering on-device transcription in the download sheet, and add Book Details to the mini-player cover menu.
  Tester focus: open the download sheet for a book with `laabs.transcript.json` on ABS and confirm there is no after-download transcription checkbox or Transcribe/Retry action. Confirm the transcript remains available in Read-Along offline. For a book without a server transcript, verify the usual transcription controls remain. During book playback, tap the mini-player cover and choose Book Details; confirm it opens that book. During episode playback, the book action should be absent.

- `2026-09-27` `2345be7` - Fade between Home libraries when the user changes the active library, keeping the browsing screen in place while the new library loads.
  Tester focus: use Change Library from both audiobook and podcast Home screens. Confirm the old library fades under the loading overlay, then the newly selected library fades in without sliding from the right.

- `2026-09-26` `pending` - Protect audiobook and Episode Listening Position with native SQLite checkpoints, preserve interruption recovery through restart, reject stale seek/load/sync results, and stop showing playing when the stream is loading or failed. Stream recovery retries are bounded and explicit unread/finished changes remain durable offline.
  Tester focus: install a new native build. Stream a single-file book from 3:00, listen much further with the phone locked, let AirPods announce a text, and force-quit/reopen twice. Verify the saved position, interruption resume, offline recovery, deliberate rewind, bookmark preview return, and account switching. Detailed checks: `docs/debug/listening-position-hardening-verification.md`.

- `2026-09-27` `4a69d68` - Make Open on Siri result cards deliver the selected book directly from Swift to the app, retain the request until its detail route is visible, and clear completed requests so later Open actions are not blocked.
  Tester focus: install a fresh native build (a JS reload is not enough). Open a Siri result with the app cold, backgrounded, and already running; it should show that book without minimizing and reopening. Open another book, return Home, then open the same book again. Returning to the app after leaving a completed book detail should not reopen that book. Play should still work.

- `2026-09-23` `pending` - Make Siri Play, Resume, and Pause finish without a spoken reply, so Siri’s own voice no longer pauses the book it just started. Pause of a book Siri already interrupted stays paused when Siri leaves.
  Tester focus: with a book playing, say “Pause LAABS Audio”; it should stay paused and Siri should dismiss quietly. Say “Play LAABS Audio” or “Resume LAABS Audio”; playback should start and keep going after Siri leaves. With nothing loaded, Pause should still say nothing is playing.

- `2026-09-23` `pending` - Scope Siri search, author lists, play-by-name, Suggested books, and Spotlight to the currently open library, and send “show all results” / “Search … in LAABS Audio” into the normal Search tab with the spoken text filled in. Open from a Siri card retries a late pending destination so it no longer lands on Home. Spoken phrases no longer interpolate a book or author name (those only knew the top 25 titles/authors). Bookmark phrases no longer use the word “book,” so “find books by …” is not heard as a bookmark. Tapping Siri’s app-icon link for a found title opens that book.
  Tester focus: install this build (a JS reload is not enough). Confirm “Search Stephen King in LAABS Audio” opens the Search tab with that text, only in the open library. Say “Find books by an author in LAABS Audio,” then give the name when asked; empty results should offer to open Search. Open from a result card should land on the book even on a cold launch. “Save my place in LAABS Audio” still bookmarks; “Find books by Tim Ferriss in LAABS Audio” must not bookmark.

- `2026-09-21` `pending` - Make the Play and Open buttons (and cover/title taps) on Siri library-search result cards actually work on iOS 26 by delivering the card through an interactive `SnippetIntent`. The app's minimum iOS is now 17.4 (was 16.4); iPhone 8/X/first-gen SE on iOS 16 are no longer supported. On iOS 17–25 the search card is display-only and the search phrases are not offered to Siri.
  Tester focus: on an iOS 26 iPhone with a fresh install of this build, say “Search my library in LAABS Audio” and “Books by [author] in LAABS Audio”. On the result card, Play should start that title without opening the app; Open, tapping the cover, or tapping the title should open the app on that book's detail screen (not Home). Confirm “Play [book] in LAABS Audio”, Pause, Resume, Bookmark, and Sleep Timer still work. If an iOS 17–25 device is available, confirm the app installs and the search actions still appear under Shortcuts > Apps > LAABS Audio.

- `2026-09-20` `pending` - Teach Siri to search the cached LAABS Audio library by title or author, including “Books by [author]” phrases that do not require picking an author entity first. Result-card Play and Open persist the chosen book so the app can open that title instead of Home.
  Tester focus: install this `codex/assistant-actions` build, open LAABS Audio once so the catalog is current, then ask “What books do I have by Stephen King in LAABS Audio?”, “Search my library in LAABS Audio”, and “Find an audiobook in LAABS Audio”. Siri should list catalog matches, not say it could not find the book. After a match, Play should start that title and Open should land on its detail screen.

- `2026-09-20` `pending` - Keep audiobook search and list rows constrained to the available screen width after the Expo 57 iOS menu-host sizing change, including wrapping long titles and preserving long-press book actions.
  Tester focus: search or browse a list containing long and short titles; every row should span the screen cleanly, long titles should wrap or truncate within the row, and long-press actions should still open.

- `2026-09-17` `pending` - Add production Assistant Actions for Siri, Shortcuts, and Spotlight under the LAABS Audio app name, backed by a session-isolated Assistant Catalog with iOS 18 Books-schema and iOS 27 Audio-schema support. Actions can play or resume audiobooks, pause, search the cached library, list books by author, add audiobook or Episode bookmarks, and manage sleep timers; explicit logout clears all Assistant surfaces until a session is chosen again.
  Tester focus: install on a physical iPhone, open LAABS Audio once, and confirm Shortcuts > Apps lists LAABS Audio with the production actions (not Playback Spike). Exercise named-book play, force-quit Resume, active-Episode Resume, Pause, library/author search, Bookmark Here, all sleep-timer modes, Spotlight detail opening without playback, offline downloaded playback, session switching, and explicit logout. More than three title matches should choose the best match and say so; requests that expire or cross a session change must not start playback later or use the wrong identity.

- `2026-09-17` `pending` - Publish the chosen user, access mode, streaming eligibility, and exact shadow-database path to the native Assistant runtime at startup and whenever authentication state changes.
  Tester focus: switch remembered sessions, enter downloaded-session mode, and explicitly log out; Assistant Actions should always use the chosen identity and should become unavailable after explicit logout rather than leaking another session's catalog.

- `2026-09-17` `pending` - Add the first Assistant Actions vertical slice: a background-capable iOS App Shortcut can cold-launch the React Native runtime and resume the most recent audiobook through a timeout-safe native bridge. The app and its Shortcuts entry are now named LAABS Audio.
  Tester focus: launch LAABS Audio and play or pause a book once, force-quit the app, then run Shortcuts > Apps > LAABS Audio > Playback Spike. Playback should resume without foregrounding the app, concurrent requests should be refused, and explicit logout should require choosing a session again.

- `2026-09-16` `pending` - Upgrade LAABS Audio to Expo SDK 57 and React Native 0.86.3, preserve the iOS 16.4 deployment floor and native widget/CarPlay fixes, and document the approved Assistant Actions architecture plus continued-task transcription research.
  Tester focus: build and launch the iOS app on the supported device range, exercise dropdown menus, widget play/pause, CarPlay appearance/dev-menu behavior, and existing Book Transcript flows. This commit documents Assistant Actions but does not yet add Siri, Shortcuts, Spotlight, or Control Center behavior.

- `2026-09-10` `pending` - Keep native Readium page taps from revealing the app's Expo Router header inside EPUB Read-Along.
  Tester focus: tap several locations in an EPUB Read-Along page, including after turning a page. The custom reader header should remain in control and no native/Expo Router navigation bar should appear.

- `2026-09-10` `pending` - Keep multi-file audiobooks playing continuously when the audio engine advances between files, without flashing the Play icon or accepting stale end-of-file state from the outgoing track.
  Tester focus: play both streamed and downloaded multi-file books through several file boundaries, including a boundary in the middle of a chapter. The Pause icon should remain visible throughout each transition, narration should continue into the next file without replaying the previous file's ending, and chapter/progress displays should continue forward.

- `2026-09-09` `pending` - Add configurable Read-Along Follow Mode positioning with Top, Middle, and Bottom alignment in the transcript appearance menu. The readable viewport ends above the playback controls so each position remains usable and switching positions re-anchors the active sentence immediately.
  Tester focus: open a transcript's Aa menu, try Top, Middle, and Bottom while narration is following, and confirm the active sentence moves immediately to the selected position without sitting behind the header or playback controls. Close and reopen the reader and confirm the selected position persists.

- `2026-09-08` `pending` - Smooth Transcript Read-Along highlighting with rounded, fading highlight transitions and fixed, sentence-bounded word groups. The Aa appearance menu now lets readers highlight 1, 2, 3, or 4 words at a time, with 3 as the default.
  Tester focus: play several transcript passages at different speeds and confirm the highlight moves between stable groups without sliding one word at a time. Try all four group sizes, including sentences whose final group is shorter than the chosen size, and confirm the choice updates immediately and survives restarting the app. Check wrapped lines, punctuation, light and dark themes, and Reduce Motion.

- `2026-09-03` `pending` - Ingest a Book Transcript from `laabs.transcript.json` in the Audiobookshelf item folder and open it in Read-Along, with no EPUB and without waiting for on-device transcription.
  Tester focus: put `laabs.transcript.json` in a book's item folder on the server, open the book in LAABS, then open Read-Along — highlighting should track playback, including word highlight. Confirm this works without downloading the book and on a device that cannot transcribe (pre-iOS 26). Delete the download of a book that was transcribed on-device and confirm that transcript disappears; delete the download of a book whose transcript was ingested and confirm Read-Along still has the text. Open Read-Along on a book that is currently being transcribed on-device while a shipped file also exists — the in-progress run must keep going, not be replaced.

- `2026-09-01` `pending` - Make clips from the Read-Along reader, and show saved bookmarks in its margin. Long-press a sentence to start a selection, tap other sentences to grow or shrink it, then Save to name it as a clip. Saved clips and bookmarks now appear as marks in the reader's left margin and open their detail screen when tapped. Saving onto a second that already has a bookmark now asks whether to replace it or keep both — this also affects the normal Add Bookmark flow from the player, which used to overwrite silently.
  Tester focus: long-press a sentence, then tap several sentences you have **not** tapped before — every one should grow the selection, and none should jump playback (a tap that seeks instead of selecting is the bug this shipped to fix). Cancel a selection, long-press somewhere else, then tap another sentence: only the sentences between those two should highlight, with nothing left over from the cancelled selection. Tap before the sentence you long-pressed to extend backwards, and tap inside the selection to shrink it. Check the selection survives Cancel on the naming screen but clears after a successful Save, and that the new clip's margin rule covers the sentences you picked. Clip one short sentence and confirm the bar says it was extended to the minimum length. Select across a chapter heading — that is allowed; export limits are reported later on the clip's own screen. While selecting, the page should stop auto-scrolling but audio should keep playing. Make a second clip starting from the same sentence as an earlier one and confirm you are asked Replace / Save as new, and that "Save as new" leaves both clips in the bookmark list. Repeat the same collision from the player's Add Bookmark screen. Finally, tap a margin mark and confirm it opens that bookmark, and that tapping the text beside it still seeks.

- `2026-08-31` `2874f51` - Add a speed control to the Read-Along footer, so changing narration speed no longer means leaving the reader. The pill shows the book's current speed and opens a list of quarter-step speeds; a "More…" row opens the full speed sheet for anything outside that range.
  Tester focus: change speed from the reader and confirm the main player agrees — it is the book's own speed, not a reader-only setting. Narrow your speed range in Settings and confirm the list shrinks to match; set the minimum above 2.5x and confirm only "More…" remains. If your current speed is not one of the offered steps, no row should be ticked and the pill must still show the true speed rather than rounding to the nearest one. Open the speed menu while the "Resume following" pill is showing and confirm the two do not overlap. With the menu open, play/pause and the skip buttons should still work without closing it. Tap the transcript to dismiss the menu and confirm that tap does not also jump playback.

- `2026-08-31` `9c16141` - Let the reader choose how the current word is marked in Read-Along: a highlight bar (new default), colour only, bold, or no word marking at all. The previous bold-only treatment made the line reflow on every word, which was distracting at speed.
  Tester focus: try all four styles from the Aa menu in the reader's header and confirm each sample row previews its own style. Watch a fast passage in "highlight" and confirm the text no longer shifts as the word advances — only "bold" should reflow. Confirm the sentence's own background tint and its fade behave identically in all four, including "none". Pick "none", and confirm the reader still tracks the narration a sentence at a time; switching back to a word style should resume at the next sentence rather than mid-sentence. Check both light and dark themes, and confirm the choice survives closing the app.

- `2026-08-31` `pending` - Add Book Transcripts and Read-Along: on-device whole-audiobook transcription (iOS 26 only), a synced read-along reader, EPUB transcript export, and background transcription that survives the screen turning off.
  Tester focus: transcribe a downloaded book and confirm the screen stays awake only when nothing is playing — start playback and the screen should be allowed to sleep while transcription continues. Force-quit or cancel mid-file and resume: it should pick up within a few seconds of where it stopped, with no repeated or missing sentences, not restart the file. Open Read-Along during and after a transcription and confirm text appears up to the point transcribed so far, with later sections shown as pending rather than hidden; tap a line to seek, and check Follow Mode keeps up. Try a book with a damaged audio file and confirm the failure names a likely bad file rather than failing silently. Start a second book while one is transcribing (and again after relaunching the app mid-transcription) — both should be refused with "another book is being transcribed". Cancel a transcription and leave the phone on a charger overnight: it must stay stopped until you press Resume. Export a completed transcript to EPUB and open it in Apple Books. Delete a book mid-transcription and confirm its transcript goes with it. On iOS 25 or earlier, the feature should be cleanly unavailable rather than broken.

- `2026-08-13` `pending` - Add optional iOS tip support through RevenueCat with a Settings support screen, feedback email, App Store rating link, and app version 1.7.6.
  Tester focus: open Settings > Support LAABS Audio, confirm tip tiers load from RevenueCat Sandbox, complete each sandbox tip purchase, verify cancellation and retry states behave correctly, send feedback opens an addressed email, and Rate LAABS Audio opens the App Store review flow.

- `2026-08-06` `29e3723` - Improve podcast episode browsing/progress and bookmark clip editing, including centered bookmark actions, title validation, and switch-based clip creation.
  Tester focus: browse podcast episodes and verify progress remains accurate; add or edit a bookmark, confirm the title field focuses with required-field feedback, use Create as Clip, Edit Clip, and Remove Clip, and verify Cancel/Save placement.

- `2026-08-04` `933c990` - Bump the app release version to 1.7.3.
  Tester focus: confirm the built app reports version 1.7.3 while existing runtime behavior remains unchanged.

- `2026-08-04` `cd44257` - Add non-destructive bookmark and clip playback with a protected return
  position, prominent in-sheet controls, explicit paused progress relocation, and 15-second Undo.
  Tester focus: from active audiobook and podcast Episode bookmark sheets, play and switch point
  bookmarks/clips without changing progress, use the row menu and full trailing Play/Pause corner,
  return or close to restore the original paused position, and verify Move Progress plus Undo.

- `2026-08-02` `pending` - Define the implementation plan for Episode-specific ambient audio using full media identity while preserving existing Book associations and reserving Podcast-level fallback for a future enhancement.
  Tester focus: review the planned behavior for separate Episode track, volume, and ambient-position preferences, including migration of existing Book associations; no runtime behavior changes are included in this commit.

- `2026-08-02` `pending` - Add configurable podcast Home shelves and shared bookshelf settings, including sortable episode shelves and reliable Home reordering.
  Tester focus: in a Podcast Library, reorder shelves in Settings and confirm Home returns to the top in the new order; open an Episode Shelf and verify episode titles, drag handles, and shelf contents render correctly.

- `2026-08-01` `pending` - Differentiate Podcast Home Episode cards with a footer, native action pill, progress display, and Continue Listening removal.
  Tester focus: in a Podcast Library, confirm Continue Listening, Recent Episodes, and Downloaded Episodes share the larger Episode card with title/footer, accent progress bar, and fading ellipsis pill; use an eligible menu to remove an Episode from Continue Listening without removing its duplicate cards elsewhere.

- `2026-07-30` `pending` - Finalize the Small and Medium iOS audiobook widget release as app version 1.7.2.
  Tester focus: verify Small and Medium widgets on a physical iPhone, including cover art, metadata, progress, deep linking, and background play/pause; the Large widget is deferred to a later release.

- `2026-07-30` `41fb233` - Keep simulator startup working when native iOS widget timeline storage is unavailable.
  Tester focus: launch the app in an iOS simulator and confirm the root route loads without a widget HostFunction error or missing-default-export warning; confirm physical-device widgets still update.

- `2026-07-30` `20e8530` - Enlarge the Medium iOS widget's square audiobook cover and align it flush with the widget's left edge.
  Tester focus: add or refresh the Medium widget and confirm the square cover uses nearly all of the available vertical space with no margin along its left edge.

- `2026-07-29` `54bfaef` - Show the loaded audiobook in Small and Medium iOS widgets with square shared cover art, title, author, minute progress, deep linking, and background play/pause.
  Tester focus: open the app with an audiobook loaded or paused, then verify Small shows its cover and control; Medium shows a square cover, title, author, current progress, and control; tap outside the control to open that book’s detail page.

- `2026-07-29` `a208487` - Replace the iOS widget placeholder with a live, JSON-safe initial timeline when the app opens.
  Tester focus: open the app once, return to the Home Screen, and confirm the LAABS Audio widget shows its play/pause control instead of the redacted skeleton placeholder.

- `2026-07-29` `588f070` - Route iOS widget playback taps directly to the loaded native audiobook player without opening the app.
  Tester focus: on a physical iPhone, load an audiobook, background the app, and confirm the widget button pauses and resumes it while the app remains in the background; repeat after iOS suspends the app.

- `2026-07-29` `059b5ca` - Define the privacy-safe, versioned state and minute timeline used by iOS audio widgets.
  Tester focus: no visible widget change yet; verify widget snapshot tests cover empty, playing, paused, playback-rate, duration-clamping, and minute-update behavior.

- `2026-07-29` `e9af63b` - Scaffold the iOS Home Screen widget extension without publishing placeholder playback data.
  Tester focus: create an iOS development build and confirm the LAABS Audio widget is available in the Home Screen widget gallery without changing audiobook playback or app startup behavior.

- `2026-07-28` `21f87e5` - Clean up Current Podcast episode rows and move episode actions to the long-press menu.
  Tester focus: open a Current Podcast and confirm rows show only episode information, tapping a row opens Episode Detail, and long-press offers Play plus Download or Remove Download without an episode title header.

- `2026-07-28` `pending` - Add local Episode bookmark/clip workflows and keep loaded playback aligned with download state changes.
  Tester focus: create, edit, view, and export Episode bookmarks/clips; while an Episode or audiobook is loaded, download/remove its local audio and confirm playback reloads with the same position and playing/paused state.

- `2026-07-25` `pending` - Optimistically promote the playing Episode to the front of podcast Continue Listening.
  Tester focus: start an Episode from Current Podcast or Recent; return to Home and confirm Continue Listening appears (or updates) with that Episode first before progress sync settles.

- `2026-07-25` `pending` - Fix podcast Home Continue Listening empty shelf from SQLite `current_time` collision.
  Tester focus: in a podcast Library with in-progress Episodes, confirm Home shows Continue Listening above Recent Episodes; play/pause an Episode and verify it appears with real progress (not missing after listening).

- `2026-07-25` `pending` - Complete the podcast-slice hardening pass without changing Book behavior.
  Tester focus: run the Book activation, browsing, playback, background sync, and Episode-to-Book handoff checks alongside podcast activation, offline playback, Search, downloads, and reconnect progress tests.

- `2026-07-25` `pending` - Route Active Libraries through one safe Book, Podcast, or unresolved experience.
  Tester focus: switch and restore both Library types, confirming Home, Search, Lists, and details show only the matching experience; during unresolved/failed podcast activation, confirm no Book UI or catalog refresh appears.

- `2026-07-25` `pending` - Require remembered podcast Libraries to finish activation before browsing.
  Tester focus: relaunch into a remembered podcast Library and confirm its Podcast Series Index prepares before Home appears; cancel a failed offline activation and verify no book catalog is shown, while remembered book Libraries still open immediately.

- `2026-07-25` `pending` - Remember the Active Library media type with each sign-in.
  Tester focus: restart the app and switch among remembered sign-ins, confirming book Libraries still open as books and podcast Libraries retain their podcast browsing mode.

- `2026-07-25` `pending` - Preserve Episode intent library scope and protect its SQLite mirror from sync races.
  Tester focus: switch or reconnect while Episode progress is being recorded and confirm the newest Episode position remains queued with its originating Library scope rather than being removed by an older sync completion.

- `2026-07-25` `pending` - Retry durable Episode progress after startup or reconnect.
  Tester focus: record Episode progress offline, restart or reconnect, and confirm it reaches Audiobookshelf once; a newer local update must remain queued during an older sync, transient failures must retry later, and deleted server Episodes must be retained locally as unmatched.

- `2026-07-25` `pending` - Keep background Episode progress out of the audiobook sync queue.
  Tester focus: play or pause an Episode, background the app, and confirm Episode progress resumes/syncs independently; repeat with an audiobook and confirm its existing background progress behavior is unchanged.

- `2026-07-25` `pending` - Give Episodes dedicated main-player controls and actions.
  Tester focus: play a downloaded Episode offline and confirm main-player play/pause and skip controls work; confirm Episode playback shows only Sleep Timer and Rate actions, while audiobook chapter controls and bookmark actions remain unchanged.

- `2026-07-25` `pending` - Keep Book identity authoritative when playback starts after an Episode.
  Tester focus: play a Podcast Episode, then start an audiobook and confirm the main player immediately switches to Book artwork/metadata while loading instead of retaining the prior Episode identity.

- `2026-07-25` `pending` - Persist lean expanded Podcast details for offline restarts.
  Tester focus: open a Podcast while online, fully close the app, relaunch offline, and verify its header and Episode list remain browsable without duplicating the expanded server media payload in the cache.

- `2026-07-25` `pending` - Scope the Podcast Downloaded shelf to its Active Library.
  Tester focus: with the same sign-in and two podcast Libraries, download an episode in each and verify each Home Downloaded shelf shows only its own Library's episode; existing legacy downloads remain directly playable but stay off Library shelves.

- `2026-07-25` `pending` - Keep Podcast Search on podcast-native show presentations.
  Tester focus: in a podcast Library, search in list and grid modes and verify tapping a result only opens Current Podcast; long-press must not expose audiobook Play, Favorite, Finished, Bookshelves, Share, or download actions.

- `2026-07-25` `pending` - Add Book Library regression contracts before podcast hardening.
  Tester focus: no intended behavior change; verify audiobook queue metadata and Book progress synchronization continue using the existing Book-only paths while podcast isolation fixes are integrated.

- `2026-07-25` `32c8274` - Stretch Current Podcast episode rows to full list width.
  Tester focus: open a Current Podcast show and confirm each episode row spans the content width (title + compact download control), with long-press actions still available.

- `2026-07-25` `a8ce925` - Episode Detail Book-shaped UI nested in tab stacks (mini player stays visible).
  Tester focus: open Episode Detail from Home Continue/Recent/Downloaded or Current Podcast and confirm Book-like layout (blurred cover, large artwork, download rail → sheet, Book-style play button, HTML description); mini player remains above Episode Detail; Open Podcast stays in the toolbar menu; offline shows known metadata and plays downloaded episodes only.

- `2026-07-24` `883f33e` - Episode Detail stack presentation and phone Episode Action Set.
  Tester focus: tap a Current Podcast episode row or a Home Continue / Recent / Downloaded tile and confirm full-screen Episode Detail opens (not a sheet); Play/Pause, download, and Open Podcast work on Detail; long-press the same presentations for Play/Pause, Download/Remove Download, and Open Podcast (Open Podcast omitted on Current Podcast); confirm info and trailing play glyphs are gone; CarPlay episode taps still play.

- `2026-07-24` `4b568fa` - Episode downloads and Home Downloaded shelf.
  Tester focus: from Current Podcast, download an episode via the row Download control and via the info Episode Detail Sheet; confirm the row shows Downloaded, Home order is Continue → Recent → Podcasts → Downloaded, and playing a downloaded episode works offline from the Downloaded shelf (prefers local file online too); audiobook downloads/maps stay unchanged.

- `2026-07-24` `b6fb1ca` - Recent Episodes Home shelf from ABS recent-episodes with offline snapshot.
  Tester focus: on a podcast Library Home, verify Continue → Recent Episodes → Podcasts order; Recent loads after Home is already browsable; the same episode may appear in Continue and Recent; pull-to-refresh updates Recent (and Continue overlays from that feed) plus a stale Podcasts index without touching audiobook catalog refresh; go offline after a successful load and confirm Recent still shows the last snapshot; while an episode plays, Home tiles for that episode reflect live position.

- `2026-07-24` `pending` - Stream Episode play with Episode-scoped Progress Sync Intent and Continue Listening.
  Tester focus: from Current Podcast tap an episode and verify streamed playback starts with episode title + podcast secondary on mini/main player; pause/seek creates local progress that syncs; Home Continue Listening appears for unfinished episodes (newest first) and hides when empty; chapter UI / CarPlay Up Next stay empty for episodes; audiobook play/progress unchanged.

- `2026-07-23` `pending` - Browse Podcasts from the series index on Home, Lists, and Search; open Current Podcast with live episodes, order, reverse, and title filter.
  Tester focus: activate a podcast Library and verify Home shows a Podcasts shelf (newest-added first); Lists browses shows (not Series/Collections/Playlists); Search finds shows by title/author with no book filter rail; opening a show loads episodes ordered by podcast type, reverse toggle and title filter work, and offline keeps the header while hiding episodes until the show was opened online; audiobook Libraries keep prior Home/Lists/Search behavior.

- `2026-07-23` `pending` - Podcast Library Activation waits for Podcast Series Index readiness (empty OK; offline uses remembered index).
  Tester focus: switch to a podcast Library online and confirm Activation completes into Home; try offline with no prior podcast index and confirm Activation fails without switching; with a previously loaded podcast Library offline, confirm Activation still succeeds; verify audiobook Library Activation/Search still work and podcast Activation does not run book catalog ingest.

- `2026-07-23` `pending` - Fix CarPlay chapter seeking and replace the Speed picker with a compact cycling playback-rate button.
  Tester focus: start a book from CarPlay, select a different chapter and verify playback moves there; then repeatedly tap the Now Playing rate button and verify it cycles `1x` → `1.2x` → `1.5x` → `1.7x` → `2x` → `1x`, remains readable, preserves paused playback, and never displays `0x`.

- `2026-07-23` `pending` - Record podcast Library architecture decisions (ADRs 0024–0030, reuse inventory, glossary).
  Tester focus: no app behavior change; docs only for upcoming podcast Library work.

- `2026-07-20` `pending` - Reset Home to the top after bookshelf reordering and make the first shelf's book cards larger with a configurable multiplier.
  Tester focus: scroll Home down, reorder shelves in Settings, return Home, and verify the first shelf is correctly inset at the top without a UI pause; verify its cards are 25% larger than the selected Small, Medium, or Large size and adjust `FIRST_SHELF_BOOK_SIZE_MULTIPLIER` to test other differences.

- `2026-07-19` `pending` - Keep compact player, shelf, library, and settings text readable at large iOS text sizes.
  Tester focus: enable iOS Display Zoom and larger accessibility text, then verify the inline mini-player keeps its play button; Home shelf headings use the available width; and compact Home, Lists, Search, Settings, and player labels remain visible without bottom clipping.

- `2026-07-19` `pending` - Preserve cached libraries while Audiobookshelf is unreachable and restrict playback to downloads.
  Tester focus: with the device online but Audiobookshelf unavailable, verify Home keeps cached shelves visible, displays the Audiobookshelf-unavailable banner, and allows only downloaded audiobooks to play; retry after restoring Audiobookshelf and verify normal streaming resumes.

- `2026-07-16` `pending` - Add editable Collections and accurate Series duration metadata.
  Tester focus: verify Collections and Playlists can be renamed, reordered, and have books removed through the shared editor; verify cached Series appear immediately while refreshing; verify Duration sorting orders Series correctly after refresh; and verify a Series detail screen shows its total as `Series duration N h N m` above the book list.
- `2026-07-15` `pending` - Enhance Lists browsing and add complete playlist editing.
  Tester focus: verify Series, Collections, and Playlists can switch between list and grid layouts; verify Series sorting and stacked artwork; then open a playlist, rename it, reorder or remove books, and confirm the checkmark applies changes immediately without a spinner and restores the prior state if Audiobookshelf rejects the update.
- `2026-07-15` `pending` - Build out Lists browsing with Series, Collections, and Playlists.
  Tester focus: verify the former Library tab appears as Lists; verify Series, Collections, and Playlists load from Audiobookshelf and cached SQLite data; verify Series rows show stacked covers and book counts, pull-down search filters series names, and opening any list pushes a normal card with the shared book list rows and actions.
- `2026-07-13` `pending` - Refresh cached cover artwork when server images change.
  Tester focus: change a book cover on the server, refresh or switch libraries, and verify home shelves, library/search lists, detail views, and player artwork update to the new image; downloaded local covers should still keep their local artwork until they are replaced.
- `2026-07-09` `pending` - Fix malformed iOS share sheet after CarPlay scene setup.
  Tester focus: open a book action menu, choose Share Book, and verify the iOS share sheet appears as a normal full-width bottom sheet instead of a clipped right-side panel; verify the phone app still launches normally with CarPlay support enabled.
- `2026-07-05` `pending` - Refresh CarPlay shelf time-left labels during headless playback.
  Tester focus: start LAABS only from CarPlay, play a book for at least 10 seconds, return to the CarPlay root shelf, and verify the visible time-left label updates without opening the phone app; verify old CarPlay shelf snapshots still render.
- `2026-07-05` `pending` - Initialize player progress handling during headless CarPlay launches.
  Tester focus: start LAABS only from CarPlay, play a book, switch to another book, then return to the first book and verify it resumes near the CarPlay-listened position; also verify normal phone playback, pause, and book switching still update progress once.
- `2026-07-05` `pending` - Add configurable playback rate limits for player, mini-player, and CarPlay controls.
  Tester focus: verify Playback settings can set minimum and maximum speed, player speed controls only show allowed speeds, saved audiobook speeds outside the range clamp to the nearest boundary, CarPlay rate choices respect the same limits, and the build reports version 1.6.1.
- `2026-07-01` `pending` - Fix deleting an active downloaded audiobook by pausing, syncing, unloading local playback, and restarting on stream.
  Tester focus: verify that removing the currently playing downloaded audiobook saves the current position, stops local playback cleanly, deletes the offline files, and resumes the same book as a stream when online; verify that deleting a different downloaded book still just removes the files.
- `2026-06-30` `pending` - Add Auto Rewind on resume playback settings and behavior.
  Tester focus: verify Playback settings show Auto Rewind below Lock Screen Controls; enabling it seeds default rules; editing rules respects the 0-120 minute and 0-300 second limits; rules sort after closing an edited row; pausing or switching away from a playing book records an interruption and resuming applies the matching rewind without crossing the current chapter when that option is enabled.
- `2026-06-14` `pending` - Update typecheck remediation plan status and remaining scope.
  Tester focus: no app behavior change expected; verify the planning docs identify completed prerequisite work and the remaining TypeScript cleanup targets.
- `2026-06-13` `4b86b67` - Refine sign-in session handling and refresh the Search filter experience.
  Tester focus: verify saved sign-ins can still be selected and switched without cross-user state leaks; verify Search filtering still works for genres, tags, favorites, finished status, sorting, and grid/list modes; verify the filter bottom sheet uses the updated glass/accent styling and remains readable in light and dark mode.
- `2026-06-11` `pending` - Stabilize rapid skip controls during playback.
  Tester focus: while audio is playing, rapidly tap skip forward/backward and verify the slider moves to the accumulated target without jumping back, playback stays in the correct play/pause state, and pressing pause immediately after skipping actually stops audio.
- `2026-06-09` `pending` - Enhance settings UI with new Lock Screen controls, active Sign-Ins display, and resolve Auth/API module circular dependencies.
  Tester focus: Under System Settings, verify the "Lock Screen Controls" section has a working options Picker ("Skip by Seconds", "Skip by Chapters", "None") and does not crash when clicked. Verify the main Settings home page shows the active username/server URL in the "Sign-Ins" subtitle. Verify the app builds and runs without circular dependency warnings.
- `2026-06-09` `pending` - Make lock screen progress visible when seeking is disabled on iOS.
  Tester focus: verify that enabling "disable lock screen seek" keeps the progress slider visible and advancing on the lock screen, but the user cannot interact with it to seek.
- `2026-06-09` `04629ce` - Fix custom skip intervals and lock screen slider seeking on iOS in AudioPro.
  Tester focus: verify that custom skip forward and backward intervals (e.g. 30s forward, 15s backward) are correctly applied and displayed on the lock screen instead of defaulting to 15s. Verify that enabling "disable lock screen seek" correctly disables and hides the progress scrubber/slider on the iOS lock screen.
- `2026-06-09` `8acccbc` - Optimize initial sync speed, fix iOS UI lockup, and fix streaming/download bug.
  Tester focus: verify that active library sync completes much faster with SQLite bulk upserts and the UI remains responsive (no lockups) during sync. Verify that initial library loading doesn't lock up touch interactions on iOS. Verify that after loading a library for the first time, books can be successfully streamed or downloaded without any server/file errors.
- `2026-06-08` `648b517` - Optimize library catalog refresh using In-Memory Diffing.
  Tester focus: verify that active library catalog refresh completes significantly faster (sub-second on subsequent runs); verify that adding/removing books on the ABS server still synchronizes correctly to the app shelves.
- `2026-06-08` `b43a3a8` - Add Diagnostics Timing Logs for Startup, Library Switching, and Login.
  Tester focus: verify "Shadow SQLite" settings screen has a "Diagnostics Timing Logs" section with Refresh, Export, and Clear buttons; verify initial app startup, library switching, and login events are logged with realistic durations; verify Export opens the native share modal with the logs formatted as JSON.
- `2026-06-08` `9ea5a28` - Ensure progress consistency between playing and idle states.
  Tester focus: verify that when stopping a book or starting a new book, the previous book's progress pill on the home shelf does not revert to a stale value and matches the player slider position exactly.
- `2026-06-08` `cf43646` - Fix home screen progress pills not showing.
  Tester focus: verify that every book card with listening progress on any home shelf (e.g. Recently Added, Continue Listening, playlist or custom shelves) displays a progress pill with time elapsed/remaining, and the progress line displays correctly.
- `2026-06-07` `pending` - Refine ambient audio sheet controls.
  Tester focus: verify selecting ambient audio keeps the sheet open, the selected track appears first with its position at sheet open, Fine Volume limits ambient volume to 50% per book, and the local AudioPro package still resolves for development builds.
- `2026-06-07` `pending` - Add AudioPro remote command mode settings.
  Tester focus: verify System Settings can switch lock screen controls between skip intervals, chapter next/previous, and none; verify skip intervals use the configured forward/backward values; verify remote next/previous moves chapters only and does nothing for books without chapter data.
- `2026-06-06` `pending` - Store ambient volume per audiobook.
  Tester focus: verify two books can use the same ambient track with different volumes, switching ambient tracks on one book keeps that book's volume, and imported ambient track rows no longer show a default volume.
- `2026-06-05` `pending` - Improve cache-first Search responsiveness.
  Tester focus: verify Search typing is debounced, genre/tag selections show immediately in dark and light mode, filters still honor AND/OR, favorite, finished, and sort choices, and large Search result lists remain responsive.
- `2026-06-05` `pending` - Close playback correctly when switching sign-ins.
  Tester focus: verify streamed books close on sign-in changes, downloaded books keep playing only when switching between sign-ins for the same Audiobookshelf user, and different-user switches unload the active book.
- `2026-06-04` `pending` - Fix bookmark and clip editor dark mode styling.
  Tester focus: verify Add Bookmark, Create Clip, and Clip editor inputs, cards, controls, and sliders use readable dark-mode colors.
- `2026-06-04` `2c9fb48` - Use ABS user UUID for local state.
  Tester focus: verify local listening state, downloads, bookmarks, and progress stay tied to the correct Audiobookshelf user after sign-in, sign-out, and user switching.
- `2026-06-04` `ebaaa02` - Restore home book action menus after auth hydration.
  Tester focus: verify home screen book menus appear and work after app launch, session restore, and login.
- `2026-06-03` `9aa64e1` - Add remembered sign-in switching.
  Tester focus: verify saved server/user sessions can be selected and switched without leaking another user's local state.
- `2026-06-03` `1c80f09` - Improve home startup shelf handling.
  Tester focus: verify the home screen loads the expected shelf data on cold launch and after library changes.
- `2026-05-31` `c0af1b2` - Bump app version to 1.3.9.
  Tester focus: verify the build reports version 1.3.9 where app version metadata is shown.
- `2026-05-29` `0d77561` - Harden player progress display.
  Tester focus: verify player progress renders correctly while streaming, resuming, seeking, and recovering from partial progress data.
- `2026-05-28` `475b650` - Cancel session queries on logout.
  Tester focus: verify logout stops in-flight account/library requests and does not show stale user data afterward.
- `2026-05-28` `04c0af9` - Add playback control intents.
  Tester focus: verify play, pause, seek, skip, and related controls settle on the correct player state.
- `2026-05-28` `c5e0b52` - Document playback control intent plan.
  Tester focus: no app behavior change expected; verify documentation reflects the playback control direction.
- `2026-05-28` `9e7ee6e` - Version bump.
  Tester focus: verify app version metadata changed as expected for the build.
- `2026-05-28` `7d9e33a` - Fix logout session boundaries.
  Tester focus: verify logout clears protected session access and requires sign-in before playback or account-specific browsing.
- `2026-05-27` `57a05ce` - Checkpoint auth and playback flow updates.
  Tester focus: verify login, library selection, playback start, and playback resume still work together.
- `2026-05-25` `d83f48a` - Improve clip editor scroll and preview messaging.
  Tester focus: verify clip editing scroll behavior and preview messages on small and large screens.
- `2026-05-25` `d751203` - Refine bookmark sheet navigation.
  Tester focus: verify bookmark sheet navigation, selection, and dismissal flows.
- `2026-05-24` `1a500ac` - Bump version.
  Tester focus: verify app version metadata changed as expected for the build.
- `2026-05-24` `b80d5f7` - Refine book series sheet current item handling.
  Tester focus: verify the current book is identified correctly in series-related sheets.
- `2026-05-24` `2cee200` - Update bookmark actions menu.
  Tester focus: verify bookmark menu actions are present, correctly labeled, and perform the expected action.
- `2026-05-24` `1e72048` - Add finished search filter.
  Tester focus: verify search filtering can include or isolate finished books as intended.
- `2026-05-24` `8e5a3d2` - Scope bookmark counts to active user.
  Tester focus: verify bookmark counts change correctly when switching users and do not include another user's bookmarks.
- `2026-05-24` `1097027` - Deepen listening position sync.
  Tester focus: verify listening position sync across app restart, streaming playback, downloaded playback, and server updates.
