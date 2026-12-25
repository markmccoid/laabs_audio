# What's New in LAABS Audio Since 1.7.7

> Covers work from the 1.7.7 App Store release (August 2026) through version 1.8.4 (November 2026).
> Source: git history from `06da3eb` (the version bump past 1.7.7, 2026-08-24) to `ddefb3d` (2026-11-05), `NEW_FEATURES.md`, and the design docs/ADRs in `docs/`.

## The Headline

Since 1.7.7, LAABS Audio has grown from a great Audiobookshelf player into a **listen-and-read** app. You can now follow along with the words as the narrator speaks them, in a transcript, in the book's own EPUB, or in a PDF. Transcripts can be generated on your iPhone. The app plays your own audio files with or without a server, talks to Siri, and plays from the Home Screen widget even when the app is closed.

**Top features for the release notes / App Store "What's New":**

1. **Read-Along**: follow the narration word by word in a transcript, the book's EPUB, or a PDF.
2. **Book Transcripts**: transcribe a whole audiobook on your iPhone (iOS 26).
3. **Imported Audiobooks**: play audiobooks from your own files, with or without Audiobookshelf.
4. **Siri, Shortcuts & Spotlight**: play, pause, search your library, bookmark and set sleep timers by voice.
5. **Clip straight from the text**: select sentences in Read-Along to make a clip.
6. **Widget plays even when the app is closed.**
7. **Bookmark sync across devices** through the optional LAABS Companion.
8. **Faster account and library switching**, plus much more reliable streaming playback.

---

## 1. Read-Along: Listen and Read at the Same Time

> Screenshot breadcrumb: `[IMAGE: READ_ALONG_TRANSCRIPT_FOLLOW]`

Read-Along shows the words of your audiobook while it plays and keeps your place for you. Open **Read Along** from the player and pick one of three ways to read:

| Surface | What you see | Where it comes from |
|---|---|---|
| **Transcript** | The words the narrator actually said, highlighted as they're spoken | A Book Transcript made on your iPhone, or one stored with the book on your Audiobookshelf server |
| **Book (EPUB)** | The publisher's own pages, with the narrated sentence highlighted | An EPUB in the book's Audiobookshelf folder plus an alignment file |
| **PDF** | The PDF's pages turning with the narration, with a highlight box on the current paragraph | A PDF in the book's folder plus a page map (and an optional paragraph map) |

The app only offers the surfaces a book actually has, and a switch at the top of the screen moves between them.

### Follow Mode

- The reader **scrolls itself** to keep the current sentence on screen.
- Scroll away to look back or skip ahead and following pauses. Your audio keeps playing and **doesn't jump**.
- A **Resume following** button takes you back to where the narrator is.
- Choose where the current sentence sits on screen: **Top, Middle, or Bottom**.

### Tap to Jump

- **Tap any sentence** in a transcript or EPUB to move the audio there.
- In a PDF, **Listen from page N** starts the narration at that page.
- Every jump shows a **Go back** button for 10 seconds, so a wrong tap is easy to undo.

### Make It Look the Way You Like

> Screenshot breadcrumb: `[IMAGE: READ_ALONG_APPEARANCE_MENU]`

The **Aa** menu changes how Read-Along looks:

- **Transcript:** text size, plus how the current word is marked: a soft **highlight bar** (the default), **color only**, **bold**, or **none**. Each option shows a preview of itself.
- **Word groups:** highlight **1, 2, 3, or 4 words** at a time. The highlight moves smoothly and fades between groups instead of jumping word by word.
- **EPUB:** text size (70%–200%), margins, theme, font, line spacing, and whether the sentence is highlighted or underlined. You can also turn off the publisher's styles if you'd rather use your own.
- On the EPUB page, the highlight **stays on through short pauses** in the narration, so it doesn't blink off between sentences.

### Change Speed Without Leaving the Reader

A **speed button** in the Read-Along controls offers quarter-step speeds from 0.75× to 2.5×, limited to the speed range you've set. **More…** opens the full speed controls. The speed you set is the book's own speed, the same one the main player uses.

### Bookmarks in the Margin

Your saved bookmarks and clips show up as **marks in the reader's margin**. Tap one to open it.

---

## 2. Book Transcripts: Your Audiobook as Text, Made on Your iPhone

> Screenshot breadcrumb: `[IMAGE: TRANSCRIBE_START_SHEET]`

On **iOS 26**, LAABS Audio can transcribe a whole downloaded audiobook **entirely on your iPhone** with Apple's speech recognition. Nothing is uploaded anywhere.

- **Fast:** transcription runs at about **25× real time** on device.
- **Start from the book page or the download sheet.** You can check a box to transcribe automatically once a download finishes.
- **Read before it's finished.** Read-Along shows text up to the point transcribed so far.
- **Picks up where it stopped.** Cancel it, force-quit the app, or let it be interrupted, and it resumes within a few seconds of where it left off instead of starting the file over.
- **Keeps going on the charger.** An unfinished transcript can continue in iOS background time while your phone is idle and charging. If you cancel it, it stays stopped until you press Resume.
- **Plays nicely with listening.** The screen stays awake only while you're transcribing with nothing playing. Once audio is playing, the screen is free to sleep.
- **Export to EPUB.** Share a finished transcript as an EPUB and open it in Apple Books or any e-reader.
- **Clear error messages.** If a file can't be read, the app tells you the likely cause and that your other books should still work.
- The **book details** screen now shows whether a transcript is available.

### Transcripts From Your Server

You don't have to transcribe on the phone. If a book's Audiobookshelf folder contains a **`laabs.transcript.json`** file, LAABS Audio picks it up automatically and opens it in Read-Along:

- No download needed, and it works on **iPhones that can't transcribe** (before iOS 26).
- It **stays available offline** and isn't removed when you delete the book's download.
- When a server transcript exists, the app stops offering on-device transcription for that book.

---

## 3. Clips Straight From the Text

> Screenshot breadcrumb: `[IMAGE: READ_ALONG_CLIP_SELECTION]`

Read-Along makes clipping a favorite passage feel like highlighting a book:

- **Long-press** a sentence to start a selection.
- **Tap** other sentences to make it longer or shorter. You can extend it backwards too.
- **Save** to name it. It becomes a regular **Clip Bookmark** that works everywhere other clips do.
- A selection can **cross chapter boundaries**.
- The page stops scrolling while you select, but the audio keeps playing.

### Clip Text, Better and Faster

- If a book has a transcript, a clip's text **comes straight from it**: instant, with better punctuation, and no speech-recognition permission prompt. The app only listens to the clip's audio when the transcript doesn't cover it yet.
- **Export all of a book's clips** as one Markdown document, in book order, with each clip's chapter, time range, text, and your notes.

---

## 4. Imported Audiobooks: Your Own Files, With or Without a Server

> Screenshot breadcrumb: `[IMAGE: LIBRARY_IMPORTED_SEGMENT]`

LAABS Audio isn't only for Audiobookshelf anymore. Import audiobooks from **iCloud Drive or Files** and listen to them right next to your server library, or **without any server at all**.

- **Formats:** m4b, m4a, mp3, aac, wav, and flac.
- **Tap "+ Import audio"** in the Library tab. The file is copied into the app with a progress indicator, and your original file is never changed.
- **Reads the book's own details:** title, author, cover art, and m4b chapter markers.
- **Edit details:** title, author, narrator, description, and cover (from Photos, Files, the embedded artwork, or **pasted from the clipboard**).
- **Where they show up:** an **Imported** shelf on Home, an **Imported** section in Library, Continue Listening, search, and **CarPlay**.
- **Full listening features:** saved position, speed, auto-rewind, sleep timer, bookmarks and clips, clip export and transcription, and on-device Book Transcripts.
- **Duplicates handled:** importing the same file again offers to open the existing copy or import a new one.
- **Remove and come back:** removing a book keeps its bookmarks and position by default, so re-importing it brings them back. After a device restore, a **Re-import** button makes a book with missing audio playable again.
- Imported books are clearly labeled **"Imported · not from Audiobookshelf"** and never touch your server.

### Use LAABS Audio Without Audiobookshelf

> Screenshot breadcrumb: `[IMAGE: WELCOME_CHOICE]`

New users choose between **Connect to Audiobookshelf** and **Use my own audio files** at first launch. In files-only mode the app shows Home, Library, Search, and Settings, and you can connect a server any time later.

### Better When Signed Out

- **Signing out** keeps you listening: you go to your downloaded books, then your imported books, before you're asked to sign in again.
- While signed out, **Continue Listening** and your **custom bookshelves** still work, including reordering, show/hide, and adding books.
- **Book details** and **search** work for downloaded and imported books.
- If the server rejects your sign-in, the app keeps your session and shows a **Sign in again** banner instead of dropping you back to the welcome screen.

---

## 5. Siri, Shortcuts & Spotlight

> Screenshot breadcrumb: `[IMAGE: SIRI_LIBRARY_SEARCH_CARD]`

LAABS Audio now works with Siri, the Shortcuts app, and Spotlight:

- **"Play [book] in LAABS Audio"**, **Resume**, and **Pause**. Playback commands finish quietly, so Siri's own voice doesn't pause the book it just started.
- **Search your library by voice:** "Search my library in LAABS Audio", "What books do I have by Stephen King in LAABS Audio?"
- **On iOS 26, Siri result cards are interactive:** tap **Play** to start the book without opening the app, or **Open** (or the cover or title) to go straight to the book's page.
- **"Show all results"** opens the Search tab with your words already filled in.
- **Bookmark by voice:** "Save my place in LAABS Audio" works for audiobooks and podcast episodes.
- **Sleep timer by voice**, with all sleep-timer modes.
- **Spotlight** finds your books and opens their detail pages.
- Results only include the **library you have open**, and signing out clears everything Siri and Spotlight know about your library.

> Note: The app now requires **iOS 17.4 or later** (it previously required 16.4). Interactive Siri result cards need iOS 26.

---

## 6. Home Screen Widget: Play With the App Closed

> Screenshot breadcrumb: `[IMAGE: WIDGET_PLAY_COLD]`

- Tap **Play** on the widget **even when LAABS Audio isn't running**. Your last book starts in the background without opening the app.
- The widget **updates right away** after a tap, and the play/pause button is **bigger**.
- The widget **keeps showing your last book** after a restart.
- **Play/Pause is always accurate**: it shows Play after a phone call, Siri, or another app takes over the audio, and if a stream can't connect (for example while a VPN is still starting) it goes back to Play instead of getting stuck on Pause.
- Tapping the widget while the player is open no longer pushes a book page over the player.

---

## 7. Bookmark Sync Across Devices (LAABS Companion)

> Screenshot breadcrumb: `[IMAGE: COMPANION_SETTINGS]`

For self-hosters who want more, the optional **LAABS Companion**, a small Docker service that runs next to Audiobookshelf, keeps **all of your LAABS bookmarks and clips** in sync across devices. That includes clip end times, titles, notes, and podcast episode bookmarks.

- Bookmarks are stored **in the book's own folder on your server**, so they **survive an Audiobookshelf database rebuild** and follow the book through renames and moves.
- They're private: each user can only reach their own bookmarks.
- Sync happens **automatically** when you open or play a book and when you return to the app. Edits made offline sync later.
- If a book's audio has changed, the app asks before merging, and it **never wipes your device bookmarks**.
- One bookmark per second: saving where a bookmark already exists asks **Replace** or **Cancel**, so syncing doesn't create duplicates.
- **Completely optional.** Without a Companion, LAABS Audio works exactly as before and shows no errors.

---

## 8. Player Improvements

> Screenshot breadcrumb: `[IMAGE: MAIN_PLAYER_GRABBER]`

- **The player opens automatically** when you start a book from its page. You can turn this off under Playback settings with **Open player when playback starts**.
- **A clear way to close the player:** a grabber bar and a down-chevron button at the top of the main player.
- **Book Details from the mini player:** tap the mini-player cover and choose **Book Details**.
- **Ambient sounds:** the ambient sheet now shows the **live position** of the ambient track with a **scrubber**, and the layout puts the current track, volume, and position first.
- **Clip previews:** pressing Play after a preview finishes starts the clip from the beginning again.

---

## 9. Library & Browsing

- **Ebook indicators:** books with an ebook show a badge in lists and search, and there's a new **"Has ebook"** filter.
- **Smooth library switching:** Home **fades** between libraries instead of sliding.
- **Pull to refresh** fixed in Library, including Collections, Playlists, and Series.
- **iOS 27 support:** the Search tab uses the new iOS 27 search tab style.

---

## 10. Faster and More Reliable

### Much Faster Account & Library Switching

- Switching accounts went from **about 10.7 seconds to 1.7–2.9 seconds**.
- The first visit to a new account shows **Continue Listening in about 3.5 seconds** instead of 8–9.
- Switching accounts quickly, one after another, stays responsive.

### Rock-Solid Playback

- **Streaming recovers** from network stalls on its own, with limited retries, and Play stays available if it fails.
- **Your place is protected:** listening position is saved on the device and survives crashes, interruptions, force-quits, and restarts.
- **Interruptions:** AirPods announcements, calls, and other apps taking the audio are handled cleanly, and the player rebuilds itself if iOS resets its media services.
- **Multi-file books** move from one file to the next without a gap, a repeat, or a flash of the Play button.
- **Finishing a book** resets the button to Play and marks the book finished, even offline.
- **Accurate seeking** in MP3s with long silences, so Read-Along, bookmarks, and clips stay in time with the audio.
- **Play/Pause always does what you pressed last**, whether you used the app, the lock screen, or the widget.
- **Scrubbing** the time slider quickly no longer causes errors.

### Native Sign-In Screens

- **Manage Sign-Ins** is rebuilt with native iOS screens. Your current sign-in is at the top, with other accounts under **Switch To**.
- Add and Edit include an **https/http switch** next to the server address, and the account name defaults to your username.
- After signing out or removing an account, you stay on Manage Sign-Ins so you can pick another.
- Restoring a saved sign-in reuses a still-valid login, which makes switching noticeably faster.

### Under the Hood

- Moved to **Expo SDK 58** (React Native 0.88), with **CarPlay** and widget fixes for cold launches.

---

## Requirements & Fine Print (for accurate marketing copy)

| Feature | Requirement |
|---|---|
| App overall | iOS **17.4+** (raised from 16.4; iPhone 8 / X / 1st-gen SE on iOS 16 are no longer supported) |
| On-device Book Transcripts | iOS **26** and a **downloaded** book |
| Interactive Siri result cards | iOS **26** (on iOS 17–25 search results are display-only) |
| Transcript Read-Along from server | `laabs.transcript.json` in the book's Audiobookshelf folder (any supported iOS) |
| EPUB Read-Along | iOS only; EPUB + `laabs.<name>.alignment.json` in the item folder |
| PDF Read-Along | iOS only; PDF + `laabs.*.pdf-pages.json` (optional `laabs.*.pdf-paragraphs.json` for paragraph highlight) |
| Imported Audiobooks | iOS only; m4b, m4a, mp3, aac, wav, flac. One file per book for now. mp3 chapter markers aren't read, so each mp3 is one chapter. No Read-Along, server sync, favorites, collections, or Siri yet. |
| Bookmark Sidecar sync | Optional self-hosted **LAABS Companion** (Docker) running next to Audiobookshelf |
| Audiobookshelf server | v2.3.0+ (unchanged) |

**Version history covered:** 1.7.8 → 1.7.9 → 1.8.0 → 1.8.1 → 1.8.3 → 1.8.4.
