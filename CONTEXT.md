# LAABS Audio

LAABS Audio is a spoken-word listening app for Audiobookshelf audiobook and podcast libraries, while preserving local user experience details that Audiobookshelf does not model directly.

## Language

**Audiobookshelf Server**:
The remote Audiobookshelf instance that owns libraries, users, audiobook catalog data, and server-side listening state.
_Avoid_: Server URL, backend

**Audiobookshelf User Identity**:
The durable globally unique user UUID returned by Audiobookshelf for a person using LAABS Audio.
_Avoid_: user key, username, login

**User Session**:
The app's authenticated relationship between one Audiobookshelf User Identity and one Audiobookshelf Server connection.
_Avoid_: Login, auth state

**Remembered User Session**:
A User Session whose Audiobookshelf User Identity, Audiobookshelf Server, and username are saved on the device so the user can restore that User Session without re-entering its server address or username.
_Avoid_: Saved server, account

**Server Connection Endpoint**:
The server URL currently used to make API calls for a User Session.
_Avoid_: User Session identity, user key

**Session Restoration**:
The attempt to make a Remembered User Session become the signed-in User Session again.
_Avoid_: Auto-login, switch login

**Session Entry Switch**:
A user-requested move from the current User Session to another Session Entry Option.
_Avoid_: logout, account deletion

**Session Label**:
The user-facing name for a Remembered User Session.
_Avoid_: Server name, account name

**Session Entry Option**:
A saved user-facing way to start Session Restoration through a particular Server Connection Endpoint and username.
_Avoid_: User Session identity, account

**User Session Entry**:
The act of establishing the signed-in User Session from either Session Restoration or credential submission: confirming the Audiobookshelf User Identity, crossing the User Session boundary, committing the new active session, and resolving its Active Library.
_Avoid_: Login, sign-in handler

**Session Entry Resolution**:
The outcome of User Session Entry that tells the caller what to do next: activate a resolved Active Library, present Library Selection, report no available Libraries, or report a failure with its reason.
_Avoid_: Login result, navigation result

**Library**:
An Audiobookshelf collection of media that the user may browse and play.
_Avoid_: Bookshelf, catalog

**Podcast**:
The series / container in a podcast Library — an Audiobookshelf library item that groups Episodes. A Podcast is not itself playable.
_Avoid_: Show, feed, series, podcast item

**Episode**:
One broadcast belonging to a Podcast. An Episode is the playable unit for podcast listening.
_Avoid_: Track, chapter (for podcasts), “podcast” when meaning one broadcast

**Episode Shelf**:
A user-managed Home shelf in a podcast Library whose members are Episodes. An Episode Shelf may be backed by an Audiobookshelf playlist or stored only on the device; it never contains whole Podcasts.
_Avoid_: Podcasts Shelf, show shelf, mixed podcast shelf

**Podcasts Shelf**:
The built-in Home shelf in a podcast Library whose members are Podcasts rather than Episodes. It is a derived browse projection, not a membership destination.
_Avoid_: Episode Shelf, podcast playlist, shows shelf

**Podcast Episode Order**:
The default Episode list ordering for a Podcast: chronological (oldest→newest) when the Podcast is serial, or reverse-chronological (newest→oldest) when it is episodic.
_Avoid_: Episode sort mode, feed order, podcast type alone as a UI label

**Podcast Series Index**:
The thin durable local projection of Podcasts in a podcast Library used for browse and Search of shows — not a store of Episodes.
_Avoid_: Podcast catalog mirror, full podcast SQLite catalog, series cache when meaning episodes

**Touched Episode**:
An Episode that has durable local listening, download-related, or Episode Shelf membership state, as opposed to Episodes known only from live server discovery. LAABS retains enough of a Touched Episode’s presentation metadata to represent that durable state without live server discovery.
_Avoid_: Cached episode, indexed episode, mirrored episode

**Collection**:
A server-defined, library-scoped group of Audiobooks that the user may browse as a read-only grouping. Its membership and metadata are owned by the Audiobookshelf Server.
_Avoid_: Collection shelf, local collection

**Active Library**:
The one Library currently selected for browsing, shelves, search, and library-scoped audiobook queries.
_Avoid_: Current library, selected library

**Search Result Set**:
The ordered Audiobook Identities from the Active Library that match the user's Search text, genre/tag filters, Favorite filter, Finished filter, and sort choice.
_Avoid_: Catalog, filtered books, search data

**Search Expression**:
The single SQL realization (joins, match clauses, sort, bind values) of a Search Result Set's matching criteria, built purely from an explicit user/library scope plus search params. Both the production Search reader and the Settings diagnostic sampler consume the same Search Expression so they cannot drift.
_Avoid_: Query builder, search SQL helper

**Library Selection**:
The user-facing choice of which Library becomes the Active Library for a User Session.
_Avoid_: Library picker, library prompt

**Library Activation**:
The transition that makes a chosen Library ready for browsing after Library Selection.
_Avoid_: Library load, library warmup

**Home Shelf Display**:
The first visible Home surface that shows the Active Library's small shelf projections. For an audiobook Active Library this includes shelves such as Continue Listening, Recently Added, Discover, Downloaded, device-only shelves, or Playlist Shelves. For a podcast Active Library this includes Continue Listening, Recent Episodes, the Podcasts Shelf, Downloaded, device-only Episode Shelves, and Playlist Episode Shelves according to the user's library-scoped visibility and order.
_Avoid_: Home bookshelf display, catalog display, Library display

**Shelf Membership**:
The relationship between an Audiobook or Episode and a user-managed shelf in its Active Library. Podcasts are never Shelf Membership subjects.
_Avoid_: Bookshelf selection, book assignment, Podcast assignment

**Up Next**:
The Audiobooks a listener picked to hear after the current one, in their order. It is kept on the device per User Session and Library, and a book leaves it when it is finished. While a book is loaded in the player it keeps its place but is not shown. Up Next is not a shelf, and has no Shelf Membership.
_Avoid_: Queue (the audio files of the loaded book, or the download queue), playlist, Up Next shelf

**Device-only Shelf**:
A user-managed shelf stored only by LAABS Audio for one Audiobookshelf User Identity and Library. It contains Audiobooks in an audiobook Library or Episodes in a podcast Library.
_Avoid_: Playlist Shelf, server shelf, unsynced playlist

**Playlist Shelf**:
A user-managed shelf backed by an Audiobookshelf playlist on the Audiobookshelf Server. It contains Audiobooks in an audiobook Library or Episodes in a podcast Library.
_Avoid_: Local playlist, app playlist

**Missing Playlist Shelf**:
A previously known Playlist Shelf whose backing Audiobookshelf playlist is no longer returned by the Audiobookshelf Server. The server is the source of truth, so Missing Playlist Shelves must not be offered in Home, Shelf Membership, or Settings surfaces.
_Avoid_: Deleted shelf option, orphaned playlist

**Library Resolution**:
The post-authentication determination of whether a User Session has zero, one, or multiple Libraries.
_Avoid_: Library fetch, picker decision

**Downloaded-Only Mode**:
The access state where locally downloaded audiobooks remain available without a signed-in User Session.
_Avoid_: Offline mode

**Signed-Out Required Sign-In**:
The app state with no usable User Session and no chosen Imported-Only Mode, where the Welcome Choice must be made before any audiobook browsing or playback.
_Avoid_: Downloaded-only mode, offline mode

**Downloaded Audio Asset**:
The local audio and cover files for a playable (audiobook or Episode) from a known Audiobookshelf Server stored on the device.
_Avoid_: Downloaded book (when meaning an Episode)

**Downloaded Audio Asset Owner**:
The Audiobookshelf User Identity whose local listening state should change when a Downloaded Audio Asset is used while no User Session is signed in.
_Avoid_: download entitlement, sync server

**Download Queue**:
The saved, ordered list of audiobooks an Audiobookshelf User Identity has asked to download on this device. One audiobook transfers at a time; an audiobook leaves the queue when it becomes a Downloaded Audio Asset or is removed. It runs only in that identity's own User Session.
_Avoid_: active download, download session

**Listening State Owner**:
Whoever's local listening state (Bookmark, Progress Sync Intent, Listening Position, Playback Rate, Listening Interruption) applies to an audiobook right now. For an Audiobookshelf audiobook it is an Audiobookshelf User Identity: the signed-in or remembered User Session identity when present, otherwise the audiobook's Downloaded Audio Asset Owner. For an Imported Audiobook it is always the Device Listener.
_Avoid_: current user, owner key

**Legacy Downloaded Audio Asset**:
A Downloaded Audio Asset created before LAABS Audio knew which Audiobookshelf Server owned it.
_Avoid_: Orphaned download

**Local Data Reset Notice**:
A user-facing explanation that LAABS Audio must discard old local user-scoped data because it cannot be trusted under the current identity model.
_Avoid_: migration prompt, repair flow

**Imported Audiobook**:
An audiobook whose audio came from the user's own files (iCloud Drive or on-device storage) rather than from an Audiobookshelf Server. It has no Audiobook Identity, never syncs to any Audiobookshelf Server, and is usable regardless of Session State.
_Avoid_: Local book, device book, sideloaded book, Downloaded Audio Asset (for imported audio)

**Audio Import**:
The user-initiated action that copies audio files from the user's own storage into LAABS Audio and creates an Imported Audiobook. The original file is never modified or removed.
_Avoid_: Upload, download (for imported audio), add file

**Imported Audiobook Metadata**:
The title, author, cover, and chapters of an Imported Audiobook, read from the audio file's embedded tags (falling back to the file name) and editable by the user.
_Avoid_: Library Item metadata (for imported audio)

**Device Listener**:
The Listening State Owner for every Imported Audiobook: one device-wide owner shared by all User Sessions and by no User Session at all.
_Avoid_: Anonymous user, local user, guest

**Imported-Only Mode**:
The Access Mode where the user has chosen to use LAABS Audio without any User Session; only Imported Audiobooks and Audio Import are available.
_Avoid_: Offline mode, Downloaded-Only Mode, guest mode

**Welcome Choice**:
The entry surface shown in Signed-Out Required Sign-In that offers two equal paths: start User Session Entry for an Audiobookshelf Server, or enter Imported-Only Mode.
_Avoid_: Login screen, onboarding, first-run sign-in

**Missing Imported Audio**:
The state of an Imported Audiobook whose metadata and Device Listener state exist but whose imported audio is absent from the device, such as after restoring the device from a backup. Re-importing the same audio returns it to a playable state.
_Avoid_: Broken import, orphaned import, Legacy Downloaded Audio Asset

**Imported Shelf**:
A Home shelf that lists Imported Audiobooks.
_Avoid_: Local shelf, Downloaded shelf (for imported audio)

**Download Availability**:
The condition where a signed-in User Session may use a Downloaded Audio Asset because the User Session can access the same Audiobook Identity or Episode Identity on the Audiobookshelf Server.
_Avoid_: Download owner, download entitlement

**Offline User Session**:
A remembered User Session used while the device is offline.
_Avoid_: Logged out, downloaded-only mode

**Session Needs Sign-In**:
A remembered User Session whose server access is blocked until the user signs in again.
_Avoid_: Logged out, anonymous, downloaded-only mode

**Session State**:
The user's relationship to a User Session, independent of which app surfaces are available.
_Avoid_: Status

**Access Mode**:
The set of app surfaces currently available to the user.
_Avoid_: Status

**Favorite**:
A user-specific marker for a Library Item, identified in Audiobookshelf by a tag derived from the user's login name.
_Avoid_: Global favorite, app-only favorite

**Current Audiobook**:
The audiobook whose detail context the user is presently viewing.
_Avoid_: Selected book, current book

**Current Podcast**:
The Podcast whose show detail and episode list the user is presently viewing.
_Avoid_: Selected podcast, current show, Current Episode

**Episode Detail**:
The full-screen stack surface for reviewing an Episode without making that Episode a durable browse “current” context. On phone, primary tap of an Episode presentation opens Episode Detail; it is parallel in chrome to Current Audiobook detail, not a Current Episode.
_Avoid_: Episode Detail Sheet, Episode detail page, Current Episode, episode screen

**Book Action**:
A user-invoked command available for an Audiobook Identity from a book presentation, such as Play/Pause, Bookshelves, Favorite, Read/Unread, or Share.
_Avoid_: Menu item, row action

**Book Action Set**:
The context-specific collection of Book Actions offered from a book presentation, such as a Home Shelf Display or a library list.
_Avoid_: Book menu, universal menu

**Episode Action**:
A user-invoked command available for an Episode Identity from an Episode presentation, such as Play/Pause, Download/Remove Download, Bookshelves, or Open Podcast.
_Avoid_: Menu item, row action, Book Action

**Episode Action Set**:
The context-specific collection of Episode Actions offered from an Episode presentation, such as a Home episode shelf long-press menu or Current Podcast episode row long-press menu.
_Avoid_: Episode menu, universal menu, Book Action Set

**Book Presentation**:
A user-facing visual representation of an Audiobook Identity, such as a vertical list row, Home shelf card, or sortable grid tile.
_Avoid_: Book item, book component

**Episode Presentation**:
A user-facing visual representation of an Episode Identity, such as a Current Podcast episode row or a Home Continue / Recent / Downloaded episode tile.
_Avoid_: Episode item, episode card as a domain type

**Active Playback**:
The playable currently owned by the player for listening — either an audiobook or an Episode, never a Podcast. At most one Active Playback exists at a time.
_Avoid_: Current audiobook, selected playback, global player book, active episode playback

**Player Display**:
The playable (audiobook or Episode) whose title, author or host, and cover should be shown by player surfaces while playback is idle, loading, playing, paused, or failed. During a Playback Start Attempt, this is the attempted playable; otherwise it is Active Playback when one exists.
_Avoid_: Now playing, Player Display Audiobook, current player book, selected playback book

**Startup Active Playback Restore**:
The reopen-time attempt to bring the user's most recent Active Playback back as a loaded, paused Active Playback so the user can resume where they left off. It is governed by a user preference and never starts audio on its own.
_Avoid_: Auto-resume, resume on launch, reload last book

**Playback Rate**:
The listening speed preference for an audiobook, scoped to a User Session when the user is signed in.
_Avoid_: Global speed, book speed

**Playback Rate Range**:
The device-level preference that defines the slowest and fastest Playback Rate the app should offer or apply through user-facing player controls.
_Avoid_: Speed filter, rate preset list

**Ambient Playback Preference**:
A LAABS Audio local preference for an Audiobook Identity that remembers which imported ambient audio track should play with that audiobook, where that ambient track should resume, and how loud it should be for that audiobook.
_Avoid_: Ambient book metadata, global ambient settings, per-track volume

**Playback Start Attempt**:
A user-requested attempt to make an audiobook or Episode become Active Playback.
_Avoid_: Pending load, playback request, loading state

**Playback Preparation**:
The work that makes an audiobook or Episode ready for listening, independent of whether the user wants audio to play when it is ready.
_Avoid_: Playback Start Attempt when meaning preparation alone, cancellation when meaning a request to remain silent

**Playback Control Intent**:
A user-requested play, pause, or start action whose requested Audible Playback State has not yet been reached. A Playback Start Attempt is the start-playable form of Playback Control Intent.
_Avoid_: Transition, touch guard, pending command

**Requested Playback State**:
The user's latest choice for whether the targeted audiobook or Episode should play or remain silent, including while Playback Preparation or an audible transition is underway.
_Avoid_: Audible Playback State when meaning the user's choice, queued toggles

**Audible Playback State**:
The player condition where the user-facing audio engine has reached the requested listening state, such as playing or paused, even if follow-up progress or cache work is still running.
_Avoid_: Fully synced state, settled playback

**Listening Interruption**:
The time gap between an audiobook leaving Audible Playback State and that same audiobook returning to audible playback. It may begin when the audiobook is paused, interrupted, or stopped because the user switches to another audiobook.
_Avoid_: Pause duration, stopped duration, away time

**Auto Rewind Rule**:
A user preference that maps a minimum Listening Interruption, expressed in whole minutes, to the number of seconds LAABS Audio should move the Listening Position backward when the audiobook returns to audible playback.
_Avoid_: Pause range, rewind range, auto-skip rule

**Auto Rewind**:
An automatic Listening Position change applied when an audiobook returns to audible playback after a Listening Interruption that matches an Auto Rewind Rule.
_Avoid_: Manual rewind, skip back on pause

**Auto Rewind Preference**:
The device-level playback preference that enables Auto Rewind, stores Auto Rewind Rules, and chooses whether Auto Rewind may cross a chapter boundary.
_Avoid_: Per-book rewind settings, pause ranges

**Remote Command Mode**:
The device-level preference that chooses which secondary controls LAABS Audio exposes on system playback surfaces, such as chapter navigation, skip intervals, or neither.
_Avoid_: remove command mode, lock screen mode

**Bookmark**:
A saved reference to a meaningful place in an audiobook.

**Point Bookmark**:
A bookmark with exactly one audiobook position.
_Avoid_: Simple bookmark, regular bookmark

**Clip Bookmark**:
A bookmark with a start position and an end position.
_Avoid_: Advanced bookmark, audio clip

**Bookmark Position**:
The canonical whole-second audiobook position used for bookmark ordering and navigation.
_Avoid_: Timestamp, location

**Play from Bookmark**:
A user-initiated action that sets the Listening Position to a Bookmark's Bookmark Position and starts playback.
_Avoid_: Apply bookmark

**End Position**:
The canonical whole-second audiobook position where a Clip Bookmark's Clip Range ends.
_Avoid_: Duration lock

**Overview Rail**:
The coarse whole-book or Episode navigation bar above the Trim Window showing where the Clip Range and visible Trim Window sit within the full playable.
_Avoid_: Starting Position Scrubber, minimap slider

**Audiobook Duration**:
The total length of an audiobook used as the upper reference for whole-book position controls.
_Avoid_: Book duration

**Edge Audition**:
A brief automatic temporary preview played around a Clip Range's start or end boundary when the user releases a range handle, without changing the Listening Position.
_Avoid_: Handle preview, clip bounce

**Pause Snap**:
Optional magnetic snapping of a Clip Range boundary to a nearby speech pause or Transcript Segment boundary.
_Avoid_: Word snap, silence lock

**Listening Position**:
The position in the current playable (audiobook or Episode) where normal listening should continue. Native playback retains owner-scoped committed checkpoints independently of JavaScript; setup positions, temporary previews, and failed seeks do not replace a confirmed checkpoint. See ADR-0041.
_Avoid_: Playback cursor, episode cursor

**Displayed Listening Position**:
The playable position shown by player and browsing surfaces while LAABS Audio is resolving, starting, or playing an audiobook or Episode.
_Avoid_: Slider position, UI progress, playback cursor

**Chapter Scrubber**:
The main player's drag control for moving the Listening Position within the current chapter of an audiobook or Episode.
_Avoid_: Time slider, progress bar, seek bar

**Scrub Position**:
The tentative chapter position shown while the user is dragging the Chapter Scrubber, before anything has been sought.
_Avoid_: Draft position, slider value

**Scrub Commit**:
The moment the user lets go of the Chapter Scrubber and the Scrub Position becomes the new Listening Position.
_Avoid_: Sliding complete, release seek

**Fine Scrubbing**:
Slowing the Chapter Scrubber's response to finger movement in steps by dragging away from the track, so a precise Scrub Position can be reached in a long chapter.
_Avoid_: Precision mode, slow scrub

**Skip Burst**:
A group of repeated skip interval commands that the user intends as one accumulated Listening Position change.
_Avoid_: Multiple seeks, skip spam

**Resume Resolution**:
The decision that chooses the Listening Position when opening an audiobook from saved local, queued, or server progress.
_Avoid_: Truth, resume merge

**Progress Sync Intent**:
A local progress change for an audiobook or Episode that LAABS Audio still needs to apply to the Audiobookshelf Server.
_Avoid_: Pending progress, queued progress, episode progress intent

**Audiobook Identity**:
The server-scoped identity used to match local progress and server progress for the same audiobook.
_Avoid_: Book key, item match

**Episode Identity**:
The server-scoped identity used to match local progress and server progress for the same Episode, combining the Episode's server id with its parent Podcast's identity.
_Avoid_: Episode key, podcast item match, Audiobook Identity (for episodes)

**Unmatched Progress Sync Intent**:
A Progress Sync Intent whose audiobook is no longer present on the Audiobookshelf Server it belongs to.
_Avoid_: Orphaned progress, dead progress sync

**Streamed Playback Session**:
An Audiobookshelf playback session used while streaming an audiobook from the Audiobookshelf Server.
_Avoid_: Stream session, playback session

**Streamed Playback Start Failure**:
A failed attempt to begin streamed listening after a Streamed Playback Session has been created but before LAABS Audio confirms playable audio.
_Avoid_: Streaming timeout, bad connection, stuck loading

**Automatic Progress Sample**:
A Progress Sync Intent created from playback movement or app lifecycle handling rather than an explicit user command.
_Avoid_: Background progress, passive progress

**Explicit Progress Change**:
A Progress Sync Intent created by a user command such as marking an audiobook finished or unread.
_Avoid_: Manual progress, forced progress

**Preview Position**:
The temporary audiobook position used while inspecting a clip bookmark.
_Avoid_: Preview cursor, temporary playback position

**Bookmark Title**:
A required user-facing label for a bookmark.
_Avoid_: Clip name, bookmark name

**Server Bookmark**:
A bookmark stored by Audiobookshelf and returned in the user's server state.
_Avoid_: Remote bookmark

**Local Bookmark Record**:
An app-owned bookmark record that preserves LAABS Audio metadata across server refreshes.
_Avoid_: Bookmark attachment, bookmark metadata

**Unmatched Bookmark**:
A local bookmark record whose linked server bookmark is not present in the latest server state.
_Avoid_: Orphaned bookmark

**LAABS Companion**:
An optional self-hosted service that runs beside an Audiobookshelf Server and keeps LAABS Audio files in Audiobookshelf item folders on a user's behalf. LAABS Audio works fully without one.
_Avoid_: Sidecar API, bookmark server, companion container

**Bookmark Sidecar**:
A hidden file in an audiobook's or Podcast's Audiobookshelf item folder, its name starting with a dot, that holds one Audiobookshelf User Identity's Local Bookmark Records for that item. Audiobookshelf ignores it, and it travels with the item folder.
_Avoid_: Extended bookmarks, bookmark file, sidecar JSON

**Journal Sidecar**:
A hidden file beside the Bookmark Sidecar in an audiobook's Audiobookshelf item folder that holds one Audiobookshelf User Identity's thoughts about the book as a whole, such as their Book Rating. It is kept apart from the Bookmark Sidecar because it describes the book, not positions in its audio.
_Avoid_: Extras file, book notes file

**Book Rating**:
A user's own score for an audiobook, from one to five whole stars, kept in their Journal Sidecar. A cleared Book Rating is recorded as cleared rather than removed, so a stale device cannot bring it back.
_Avoid_: Stars, score, review

**Sidecar Adoption**:
A LAABS Companion taking over a Bookmark Sidecar or Journal Sidecar written for an earlier Audiobookshelf User Identity with the same username, after the Audiobookshelf Server's users were recreated.
_Avoid_: Migration, re-keying

**Audio Fingerprint**:
The description of an audiobook's or Episode's audio that a Bookmark Sidecar records to show its Bookmark Positions still point at the same audio. Title, author, and folder location are not part of it.
_Avoid_: Book fingerprint, book hash

**Bookmark List**:
A user-facing surface for reviewing saved Bookmarks for the Current Audiobook and choosing bookmark actions.
_Avoid_: Bookmarks view, bookmark manager

**Bookmark Detail**:
The unified bookmark sheet when opened on an existing saved Bookmark to review, trim, annotate, or export it.
_Avoid_: Edit bookmark screen, clip detail

**Bookmark Sheet**:
The single user-facing sheet for creating or editing a Point Bookmark or Clip Bookmark—combining Bookmark Title, Local Note, direct-manipulation Trim Window, live preview, and clip exports in one surface.
_Avoid_: Clip Editor screen, Add bookmark/clip toggle, Bookmark form

**Add Bookmark Sheet**:
The Bookmark Sheet when opened to create a new Bookmark, pre-filled with a smart default Bookmark Title and positioned with a brief reaction lookback from the current Listening Position.
_Avoid_: Add bookmark/clip toggle

**Clip Export**:
A user-initiated action that creates a shareable audio artifact from a Clip Bookmark's Clip Range.
_Avoid_: Audio export, clip share

**Clip Export File**:
The audio artifact created by a Clip Export.
_Avoid_: Shared clip, exported bookmark

**Clip Transcription**:
A user-initiated action that creates text from a Clip Bookmark's Clip Range. It has a Clip Text Source.
_Avoid_: Audio clip text, speech note

**Clip Text Source**:
Where a Clip Transcription's text came from: an existing Book Transcript, or speech recognized from the clip's audio.
_Avoid_: Transcription engine, recognizer

**Clip Transcript Export**:
A user-initiated action that creates a shareable text artifact from a Clip Transcription.
_Avoid_: Transcription export, speech note export

**Clip Transcript Export File**:
The text artifact created by a Clip Transcript Export.
_Avoid_: Transcription Source File, Clip Export File

**Transcription Source File**:
A temporary audio file created from a Clip Bookmark's Clip Range for Clip Transcription.
_Avoid_: Clip Export File, transcription export

**Book Transcript**:
The durable machine-generated text of one audiobook, organized by chapter and aligned in time with the audio.
_Avoid_: Clip Transcription, book text, subtitles

**Ingested Book Transcript**:
A Book Transcript that arrived as a file in the audiobook's Audiobookshelf item folder rather than being produced on this device.
_Avoid_: imported transcript, shipped transcript, aligned transcript

**Transcript Segment**:
One timed span of words within a Book Transcript.
_Avoid_: caption, subtitle line

**Read-Along**:
The reading experience that displays the audiobook's transcript or accompanying document synchronized with the Listening Position. Its surfaces are Transcript Read-Along, EPUB Read-Along, and PDF Read-Along.
_Avoid_: karaoke mode, follow-along

**Transcript Read-Along**:
The Read-Along surface that displays a Book Transcript — the words the narrator said.
_Avoid_: Read-Along (when the surface matters), transcript mode, ASR view

**EPUB Read-Along**:
The Read-Along surface that displays the audiobook's EPUB — the words the book says — highlighting each Text Unit as an Alignment Map times it.
_Avoid_: Read-Along (when the surface matters), reader mode, ebook mode, book view

**PDF Read-Along**:
The Read-Along surface that displays the audiobook's PDF and synchronizes its pages with the Listening Position using a PDF Page Map. An optional PDF Paragraph Map selects a translucent box around the narrated paragraph while following.
_Avoid_: EPUB Read-Along, PDF word highlighting, PDF transcript

**PDF Page Map**:
The correspondence between a PDF's physical pages and audiobook time ranges, produced by LAABS Align and supplied with that PDF. It records matched, interpolated, and unaligned pages; it is distinct from an EPUB Alignment Map.
_Avoid_: Alignment Map (when referring to PDF pages), PDF transcript, word alignment

**PDF Paragraph Map**:
The optional correspondence between paragraph bounds in a PDF and audiobook time ranges, produced by LAABS Align. It references a PDF Page Map for document identity and the audio-track manifest. It selects one paragraph box during Follow Mode; the PDF Page Map controls navigation. Missing or invalid paragraph maps leave page following available.
_Avoid_: word alignment, PDF Page Map (when referring to paragraph bounds)

**Follow Mode**:
The Read-Along state that keeps the displayed text or PDF page synchronized with the Listening Position. Manual browsing pauses following on every surface. Resume following returns the reader to the current Listening Position without seeking audio. PDF Read-Along changes the Listening Position only through an explicit Listen from page action. PDF page seeks and EPUB text taps offer a brief Go back action to restore the pre-seek Listening Position.
_Avoid_: auto-scroll, sticky scroll

**Alignment Map**:
The correspondence between an EPUB's Text Units and time ranges in the audiobook, arriving as a file in the audiobook's Audiobookshelf item folder. Derived from a Book Transcript plus an EPUB; never produced on this device.
_Avoid_: sync map, timing map, alignment file, aligned transcript

**Text Unit**:
One sentence of an EPUB — the unit an Alignment Map times and EPUB Read-Along highlights. Not a Transcript Segment: a Transcript Segment is what the narrator said, a Text Unit is what the book says.
_Avoid_: segment, sentence, chunk, Transcript Segment

**Quote Anchor**:
The `(before, highlight, after)` triple that locates a Text Unit in the rendered EPUB by matching its literal text. The only address a Text Unit carries.
_Avoid_: locator, CFI, offset, position, selector

**Resource**:
One spine document of an EPUB, as Readium reports it. A division of the book's text, orthogonal to a Section, which divides the book's audio.
_Avoid_: chapter, spine item, resource href, section

**Decoration Window**:
The set of Text Units EPUB Read-Along has painted into the reader at any moment.
_Avoid_: highlight set, active range, visible units

**Clip Selection**:
The contiguous run of Transcript Segments a reader is choosing in Read-Along before it becomes a Clip Bookmark.
_Avoid_: highlight, text selection, selection mode

**Bookmark Gutter**:
The Read-Along margin lane that marks where the audiobook's saved Bookmarks fall in the transcript.
_Avoid_: margin marks, bookmark rail, bookmark list

**Transcript EPUB Export**:
A user-initiated action that creates a shareable EPUB from a Book Transcript.
_Avoid_: ebook export, Clip Transcript Export

**Book Clip Text Export**:
A user-initiated action that creates one shareable text document holding the text of every Clip Bookmark of one audiobook.
_Avoid_: Clip Transcript Export, bulk clip export, clip digest

**Book Clip Text Export File**:
The text document created by a Book Clip Text Export.
_Avoid_: Clip Transcript Export File, Bookmark Backup Export

**Bookmark Backup Export**:
A user-initiated metadata export of saved Bookmarks intended to support future restore or import.
_Avoid_: Clip export, audio export

**Clip Range**:
The selected start-to-end span of a Clip Bookmark inside the Bookmark Sheet.
_Avoid_: Trim range

**Trim Window**:
The zoomable, pannable span of playable time currently visible in the Bookmark Sheet's timeline while positioning a Point Bookmark or trimming a Clip Range.
_Avoid_: Five minute window, scrubber window

### Assistant surfaces

**Assistant Action**:
A user-invoked command that reaches LAABS Audio from a system surface outside the app's own UI — Siri, Shortcuts, Spotlight, Control Center, or the Action button — such as Play, Resume, Pause, Is-in-library, Books-by-author, Bookmark-here, or Sleep-timer.
_Avoid_: App Intent, Siri intent, shortcut, Playback Control Intent, Progress Sync Intent

**Assistant Book**:
The read-only projection of one Audiobook Identity as assistant surfaces see it: enough title, author, narrator, series, cover, and availability information to be found, spoken, and chosen. Not a Book Presentation.
_Avoid_: Book entity, Siri book, catalog entry, Library Item

**Assistant Catalog**:
The durable, app-owned set of Assistant Books for every audiobook Library the current Audiobookshelf User Identity has cached. It contains only that identity's projection and is kept in step with cached catalogs and retained downloads so Assistant Actions can search it without the app's UI or scripting runtime being awake.
_Avoid_: Siri index, shadow catalog, Search Result Set

**Pending Assistant Action**:
An Assistant Action that has been accepted from a system surface but cannot complete until LAABS Audio's playback machinery is awake, held durably so it survives the app being launched to serve it.
_Avoid_: queued intent, deferred command, Playback Control Intent

**Suggested Assistant Books**:
The short, ranked subset of the Assistant Catalog — in-progress, then downloaded, then Favorites — that Siri can recognise by name on devices without catalog-wide assistant search.
_Avoid_: Siri suggestions, recent books, shortcut parameters

**Assistant Reply**:
What an Assistant Action says and shows back on the system surface that invoked it: spoken text plus, where the surface allows, a small card with cover, title, and listening state.
_Avoid_: Siri response, dialog, snippet

## Relationships

- A **User Session** belongs to exactly one **Audiobookshelf User Identity** and one **Audiobookshelf Server** connection.
- A **User Session** cannot be established unless the **Audiobookshelf User Identity** is known.
- A **Remembered User Session** is identified by its **Audiobookshelf User Identity**.
- LAABS Audio treats **Audiobookshelf User Identity** collisions as outside the domain model.
- A **Server Connection Endpoint** may change without creating a new **Remembered User Session** when it reaches the same **Audiobookshelf User Identity**.
- Multiple **Session Entry Options** may restore the same **Remembered User Session** when they return the same **Audiobookshelf User Identity**.
- A **Session Entry Option** becomes remembered only after Session Restoration identifies an **Audiobookshelf User Identity**.
- The successful **Session Entry Option** determines the current **Server Connection Endpoint** for API calls.
- Removing a **Session Entry Option** does not remove the **Remembered User Session** when other Session Entry Options still restore the same **Audiobookshelf User Identity**.
- Removing the last **Session Entry Option** for an **Audiobookshelf User Identity** requires a separate decision about whether to forget that user's local state.
- A **Session Entry Switch** crosses a User Session boundary without clearing restoration material for the previous **Audiobookshelf User Identity**.
- A **Session Entry Switch** must durably capture local listening changes for the previous **Audiobookshelf User Identity** before crossing the User Session boundary.
- A **Session Entry Switch** must not block on remote sync for the previous **Audiobookshelf User Identity**.
- A **Session Entry Switch** is a **User Session Entry** that replaces a different signed-in **User Session**.
- **User Session Entry** confirms the **Audiobookshelf User Identity** before it crosses the **User Session** boundary.
- **User Session Entry** crosses the **User Session** boundary only after the new **Audiobookshelf User Identity** is confirmed.
- A failed **User Session Entry** leaves the previous **User Session** intact.
- **User Session Entry** persists the new **Remembered User Session** before tearing down the previous **User Session**'s live state.
- **User Session Entry** makes the new **User Session** active as a single final step.
- Crossing the **User Session** boundary tears down only live runtime state — **Active Playback**, the session query cache, and **Library Activation** — never durable **Audiobookshelf User Identity**-scoped data.
- **User Session Entry** produces a **Session Entry Resolution** and does not perform navigation or **Library Activation** itself.
- The caller maps a **Session Entry Resolution** to navigation and runs **Library Activation** when the resolution selects an **Active Library**.
- Durable user-owned app state, including **Bookmark** state, **Shelf Membership**, **Listening Position**, and **Progress Sync Intent** state, belongs to the **Audiobookshelf User Identity**.
- The **Listening State Owner** for an audiobook is the active **User Session**'s **Audiobookshelf User Identity** when signed in or remembered, otherwise the audiobook's **Downloaded Audio Asset Owner**.
- The **Server Connection Endpoint** is used for API calls, not for durable user-owned app state identity.
- An **Imported Audiobook**'s listening state belongs to the **Device Listener**, so it is the same across every **User Session** and without one.
- An **Imported Audiobook** is never a **Downloaded Audio Asset** and is never subject to **Download Availability**.
- **Imported Audiobooks** appear on the **Imported Shelf** and may also appear in Continue Listening; every surface marks them as not from Audiobookshelf.
- An **Imported Audiobook** is a book with an ordered list of one or more audio files; without embedded chapters, each file is one chapter.
- **Audio Import** of audio already imported offers to open the existing **Imported Audiobook** instead of creating a duplicate.
- Removing an **Imported Audiobook** deletes its imported audio but keeps its **Device Listener** state unless the user explicitly chooses to delete that too; re-importing the same audio restores that state.
- **Imported Audiobooks** support local **Bookmarks**, **Clip Bookmarks**, **Clip Export**, **Clip Transcription**, and **Book Transcripts**, but never **Server Bookmarks**, **Progress Sync Intents**, **Favorites**, **Collections**, **Playlist Shelves**, or **Read-Along**.
- Explicit logout enters **Imported-Only Mode** rather than **Signed-Out Required Sign-In** when **Imported Audiobooks** exist and no owned **Downloaded Audio Assets** do.
- Multiple **Remembered User Sessions** may belong to the same Audiobookshelf Server when they use different **Audiobookshelf User Identities**.
- Switching from one signed-in User Session to another crosses a User Session boundary.
- **Session Restoration** may use remembered tokens or remembered credentials for the same Remembered User Session.
- A **Remembered User Session** may remember its previous Active Library, but that Active Library is valid only if Audiobookshelf still returns it during Library Resolution.
- Removing a **Remembered User Session** prevents Session Restoration for it, but does not delete Downloaded Audio Assets, Progress Sync Intents, Local Bookmark Records, or other durable listening data scoped to that User Session.
- A **User Session** may have access to zero, one, or many **Libraries**.
- A **User Session** has at most one **Active Library**.
- A **Library** is a separate scope under a **User Session**, not part of the User Session identity.
- A **Podcast** belongs to a podcast **Library**.
- An **Episode** belongs to exactly one **Podcast**.
- A **Podcast** has a **Podcast Episode Order** derived from whether it is serial or episodic.
- A **Podcast** is not a playable for **Active Playback**.
- An **Episode** is identified by an **Episode Identity**.
- An **Episode Identity** includes its parent **Podcast**'s identity and is not an **Audiobook Identity**.
- A podcast **Library** has a **Podcast Series Index** of its **Podcast**s.
- A **Podcast Series Index** does not contain **Episode** lists; episode discovery for a **Podcast** is live server data.
- A **Touched Episode** is scoped by **Episode Identity**.
- Not every **Episode** is a **Touched Episode**.
- **Listening Position** and **Progress Sync Intent** for an audiobook are scoped by **Audiobook Identity**.
- **Listening Position** and **Progress Sync Intent** for an **Episode** are scoped by **Episode Identity**.
- **Active Playback** owns either an audiobook or an **Episode**, never a **Podcast**.
- **Library Resolution** happens before a User Session becomes browsable.
- An **Active Library** is chosen through **Library Selection**.
- A first-time **User Session** is not browsable until **Library Resolution** succeeds.
- If a **User Session** has zero Libraries, it remains valid but cannot have an **Active Library**.
- If a **User Session** has exactly one Library, that Library may become the **Active Library** without asking the user to choose.
- If a **User Session** has multiple Libraries, it must not have an **Active Library** until the user completes **Library Selection**.
- A remembered **Active Library** may be used when it belongs to the same **User Session**, but it stops being valid if Audiobookshelf no longer returns that Library.
- User-requested **Library Selection** may still show the available Libraries even when only one Library can become the **Active Library**.
- **Library Selection** chooses the Active Library; Library-scoped audiobook, shelf, progress, and playlist data belong to the Active Library after it is chosen.
- **Library Activation** happens after **Library Selection** and before the chosen Library is treated as browsable.
- **Library Activation** requires enough Library-scoped catalog data and User Session listening state to make browsing coherent.
- For a podcast **Library**, **Library Activation** requires **Podcast Series Index** readiness for that **User Session** and **Library**.
- For a podcast **Library**, **Episode** lists, Recent Episodes, and **Touched Episode** overlay refresh are not required for **Library Activation**.
- When the **Active Library** is a podcast **Library**, **Home Shelf Display** shows Continue Listening (**Episode**s), Recent Episodes, Podcasts from the **Podcast Series Index**, then Downloaded (**Episode**s), in that order.
- Podcast **Home Shelf Display** Continue Listening is projected from **Touched Episode** durable progress.
- Podcast **Home Shelf Display** Downloaded is projected from locally downloaded **Episode** **Downloaded Audio Asset**s.
- Podcast **Home Shelf Display** does not include Discover, custom shelves, playlist shelves, or audiobook Downloaded rows.
- **Progress Sync Intent** and **Resume Resolution** for an **Episode** are scoped by **Episode Identity**.
- A downloaded **Episode** is a **Downloaded Audio Asset** scoped by **Episode Identity**.
- Downloading an **Episode** makes it a **Touched Episode**.
- When the **Active Library** is a podcast **Library**, the Lists tab browses the **Podcast Series Index** (not book Series, Collections, or Playlist Shelves).
- Podcast Search browses **Podcast**s from the **Podcast Series Index**, not audiobook Search Result Sets.
- Podcast Search readiness follows **Podcast Series Index** readiness for the **Active Library**.
- Choosing a **Podcast** from podcast Search opens **Current Podcast**.
- Podcast Search does not search **Episode**s across the **Library**; **Episode** filtering belongs on **Current Podcast**.
- Remembered Library data may satisfy **Library Activation**.
- A remembered **Podcast Series Index** may satisfy podcast **Library Activation** when a fresh refresh is unavailable.
- **Library Activation** blocks other app interactions while it is in progress.
- After user-requested **Library Activation**, Home is the safe browsing surface for the newly Active Library.
- A return to a specific audiobook after **Library Activation** is valid only when that audiobook belongs to the newly Active Library.
- Failed **Library Activation** leaves the previous Active Library browsable when one exists.
- Failed **Library Activation** returns to **Library Selection** when no previous Active Library exists.
- Library-scoped enhancements may finish loading after **Library Activation**.
- A **Favorite** belongs to a **User Session** and a globally unique Library Item.
- A **Favorite** is identified in Audiobookshelf by the username from the current successful **Session Entry Option**.
- A **Favorite** may be discovered by querying Libraries, but Library-specific discovery does not make the Favorite belong to a Library.
- Library-scoped book lists may use User Session scoped Favorites as an overlay.
- A **Current Audiobook** may belong to an Audiobookshelf series with other audiobooks.
- A **Current Audiobook** may differ from **Active Playback**.
- A **Current Podcast** may differ from **Active Playback**.
- **Active Playback** may be an audiobook or an **Episode**.
- **Current Podcast** Episode lists are live server data for that **Podcast**, not part of the **Podcast Series Index**.
- **Current Podcast** presents **Episode**s in **Podcast Episode Order** by default.
- Filtering **Episode**s on **Current Podcast** uses the already-loaded list and does not create a separate search context.
- Reviewing an **Episode** on **Episode Detail** does not create a Current Episode browse context.
- On phone, primary tap of an **Episode** presentation opens **Episode Detail**; a **Playback Start Attempt** for that **Episode** is started from Episode Detail or from a long-press Play/Pause action, not from the primary tap.
- Choosing Play for an **Episode** (from **Episode Detail** or a long-press menu) may start a **Playback Start Attempt** for that **Episode**.
- A **Player Display** may differ from **Active Playback** during a **Playback Start Attempt**.
- Player surfaces may show the **Player Display** before it becomes **Active Playback**, but loaded-only player actions still belong to **Active Playback**.
- A **Playback Start Attempt** may become **Active Playback** only after playable audio is confirmed.
- A **Playback Start Attempt** for one playable may replace existing **Active Playback** for another playable before playable audio is confirmed.
- A failed **Playback Start Attempt** may leave no **Active Playback**.
- **Startup Active Playback Restore** brings back the most recent **Active Playback** as a loaded, paused Active Playback and never auto-plays.
- **Startup Active Playback Restore** is governed by a user preference and does nothing when the preference is disabled.
- **Startup Active Playback Restore** uses **Resume Resolution** to choose the restored **Listening Position**.
- **Startup Active Playback Restore** relies on **User Session** boundary teardown to clear the previous Active Playback, so it is not separately scoped to an **Audiobookshelf User Identity**.
- **Startup Active Playback Restore** is best-effort: a failed restore leaves the player idle rather than in an error state and preserves the saved last audiobook for a later attempt.
- Only one **Playback Control Intent** may be active at a time.
- Play and pause controls show the next action from **Requested Playback State**, while **Audible Playback State** describes the audio actually reached.
- Pause during **Playback Preparation** changes **Requested Playback State** to silent without cancelling preparation; selecting a different playable replaces preparation for the previous target.
- Follow-up progress or cache work does not block changes to **Requested Playback State**.
- A **Skip Burst** is not a **Playback Control Intent** because it changes **Listening Position**, not **Audible Playback State**.
- **Downloaded-Only Mode** allows local playback of Downloaded Audio Assets without a signed-in User Session.
- **Signed-Out Required Sign-In** is not an **Offline User Session**.
- A user in **Signed-Out Required Sign-In** is not signed in.
- **Signed-Out Required Sign-In** does not expose **Library Selection**, server browsing, bookmarks, or search.
- Explicit logout may enter **Downloaded-Only Mode** when **Downloaded Audio Assets** remain on the device.
- Explicit logout enters **Downloaded-Only Mode** immediately when owned playable **Downloaded Audio Assets** exist.
- Explicit logout does not delete **Downloaded Audio Assets**.
- Explicit logout clears restoration tokens for all **Session Entry Options** belonging to the signed-out **Audiobookshelf User Identity**.
- Explicit logout clears saved credentials for all **Session Entry Options** belonging to the signed-out **Audiobookshelf User Identity**.
- Explicit logout ends **Active Playback** and clears the **Current Audiobook** surface.
- Explicit logout records a **Progress Sync Intent** for **Active Playback** before ending playback when a known **User Session** exists.
- **Signed-Out Required Sign-In** must not read server-derived User Session snapshots or durable device audiobook state for display.
- **Playback Rate** belongs to a **User Session** when that session is known and must not be inherited by another User Session.
- Explicit logout records the **Listening Position** for **Active Playback** even when playback is paused or local, provided a known **User Session** exists.
- **Session Needs Sign-In** is not **Downloaded-Only Mode** because it retains the remembered **User Session** identity.
- **Session Needs Sign-In** allows remembered downloaded content only when the app can still associate it with the remembered **User Session**.
- **Session Needs Sign-In** blocks streaming, search, server-scoped browsing, and sync until the **User Session** is restored.
- A user in **Session Needs Sign-In** may explicitly log out and enter **Signed-Out Required Sign-In**.
- **Session Needs Sign-In** may use remembered downloaded content because progress and bookmarks still have a known **User Session** owner.
- A **Downloaded Audio Asset** may be available to multiple **User Sessions** through **Download Availability**.
- A **Downloaded Audio Asset** identity includes its **Audiobookshelf Server** and either an **Audiobook Identity** or an **Episode Identity**.
- A **Downloaded Audio Asset** has a **Downloaded Audio Asset Owner** when LAABS Audio knows which **Audiobookshelf User Identity** should receive its logged-out listening state.
- A **Downloaded Audio Asset** may have multiple **Downloaded Audio Asset Owners** when multiple **Audiobookshelf User Identities** can use the same local media.
- A signed-in **User Session** may become a **Downloaded Audio Asset Owner** only after Audiobookshelf shows that it can access the same **Audiobook Identity** or **Episode Identity**.
- A **Legacy Downloaded Audio Asset** is discarded after a **Local Data Reset Notice** rather than migrated or reassigned.
- A signed-in **User Session** sees **Downloaded Audio Assets** through **Download Availability**.
- A **Downloaded Audio Asset** may be shared as local media, but listening state such as **Listening Position**, **Bookmark**, and **Playback Rate** belongs to the current **User Session**.
- When no User Session is signed in, local **Listening Position** changes for a Downloaded Audio Asset belong to its **Downloaded Audio Asset Owner**.
- When no User Session is signed in, local **Bookmark** and **Clip Bookmark** records for a Downloaded Audio Asset may be shown when its **Downloaded Audio Asset Owner** is known.
- When no User Session is signed in, local **Bookmark** and **Clip Bookmark** records for a Downloaded Audio Asset may be changed when its **Downloaded Audio Asset Owner** is known.
- When no User Session is signed in, **Playback Rate** changes for a Downloaded Audio Asset belong to its **Downloaded Audio Asset Owner**.
- When no User Session is signed in and a Downloaded Audio Asset has multiple **Downloaded Audio Asset Owners**, each owner's downloaded audiobook experience is separate.
- **Downloaded-Only Mode** does not create a global signed-out user context.
- In **Downloaded-Only Mode**, each downloaded audiobook experience carries its **Downloaded Audio Asset Owner**.
- In **Downloaded-Only Mode**, **Active Playback** carries the **Downloaded Audio Asset Owner** for local listening state changes.
- **Session State** is distinct from **Access Mode**.
- **Session State** determines whether there is a signed-in, remembered, or absent **User Session**.
- **Access Mode** determines whether the user can browse server Libraries, use remembered downloaded content, or must sign in before app entry.
- **Signed-Out Required Sign-In** is an **Access Mode** where sign-in is required before app entry.
- **Session Needs Sign-In** uses an **Access Mode** where only downloads for the remembered **User Session** and account recovery surfaces are available.
- A first run with no **User Session** uses **Signed-Out Required Sign-In**.
- Choosing Imported-Only Mode at the **Welcome Choice** is remembered; the **Welcome Choice** is not shown again while **Imported-Only Mode** remains available.
- Explicit logout with no owned **Downloaded Audio Assets** and no **Imported Audiobooks** returns to the **Welcome Choice**.
- Connecting an **Audiobookshelf Server** from **Imported-Only Mode** runs ordinary **User Session Entry**; **Imported Audiobooks** are unaffected.
- A signed-in **User Session** with an **Active Library** uses an **Access Mode** where server browsing, streaming, search, and sync are available.
- App entry is guarded by **Access Mode**, not by **Session State** alone.
- Manual sign-in from **Session Needs Sign-In** is dismissible only when remembered downloaded content is available.
- Forced sign-in is used when no **User Session** and no playable **Downloaded Audio Assets** are available after explicit logout or first install.
- **Progress Sync Intent** records for downloaded audiobooks may survive explicit logout and sync when the same **User Session** is restored.
- **Progress Sync Intent** records are scoped to the **Audiobookshelf User Identity** they were created for when that identity is known.
- **Progress Sync Intent** records sync through the current **Server Connection Endpoint** when the signed-in **Audiobookshelf User Identity** matches their owner.
- Old local user-scoped data that cannot be associated with an **Audiobookshelf User Identity** is discarded after a **Local Data Reset Notice**.
- A **Local Data Reset Notice** may precede discarding all old user-scoped local app state for the previous identity model.
- A **Local Data Reset Notice** does not imply discarding unrelated app preferences.
- **Audiobook Identity** uses Audiobookshelf's library item identity first and may use media item identity to recover the same audiobook on the same Audiobookshelf Server for the same user.
- **Audiobook Identity** does not use title, author, or duration matching for progress sync.
- A **Progress Sync Intent** becomes an **Unmatched Progress Sync Intent** when its audiobook no longer exists on the Audiobookshelf Server it belongs to.
- An **Unmatched Progress Sync Intent** does not prevent downloaded playback or local progress tracking.
- An **Unmatched Progress Sync Intent** may become a **Progress Sync Intent** again when the same audiobook identity reappears on the same Audiobookshelf Server for the same user.
- An **Offline User Session** may keep its remembered **Active Library** while offline.
- A **Bookmark** is either a **Point Bookmark** or a **Clip Bookmark**.
- A **Point Bookmark** has exactly one **Bookmark Position**.
- A **Clip Bookmark** has a start **Bookmark Position** and an **End Position**.
- A **Clip Bookmark** uses its start **Bookmark Position** for ordering and navigation.
- A **Clip Bookmark** has a bounded duration so clips remain practical to play, export, and transcribe.
- A **Clip Bookmark** duration must be at least 5 seconds and no more than 1 hour.
- The **Add Bookmark Sheet** opens in **Point Bookmark** mode by default (or directly in **Clip Bookmark** mode when seeded from a **Read-Along** **Clip Selection**), pre-filled with a smart default **Bookmark Title** and a brief reaction lookback from the current **Listening Position**.
- Switching a fresh **Point Bookmark** draft to a **Clip Bookmark** in the **Bookmark Sheet** seeds a lookback **Clip Range** ending near the current point so it captures audio the listener just heard.
- A draft in the **Bookmark Sheet** may switch freely between **Point Bookmark** and **Clip Bookmark** in place without leaving the sheet; converting a **Clip Bookmark** back to a **Point Bookmark** preserves its start **Bookmark Position**.
- Opening the **Bookmark Sheet** while **Active Playback** is playing pauses **Active Playback** to protect the **Listening Position**, drives all in-sheet listening through transient preview state, and restores the **Listening Position** and prior playing/paused state on close.
- Editing an existing Bookmark seeds the **Bookmark Sheet** from the saved **Local Bookmark Record** and does not alter that record until the user saves or triggers an export that commits pending edits.
- A **Clip Export** belongs to exactly one Clip Bookmark.
- A **Clip Export File** contains the audio from a Clip Bookmark's Clip Range.
- A **Clip Transcription** belongs to exactly one Clip Bookmark.
- A **Clip Transcription** creates text from a Clip Bookmark's Clip Range.
- A **Clip Transcription** derives its text from the audiobook's **Book Transcript** whenever that transcript already covers the Clip Range; otherwise it recognizes speech from the clip's audio.
- A **Clip Transcription** that derives from a **Book Transcript** uses no **Transcription Source File** and may span tracks.
- A **Clip Transcription** that recognizes speech uses a **Transcription Source File** and cannot span tracks.
- A **Clip Transcription** with no words in its Clip Range produces empty text, which is an answer and not a failure.
- The user does not choose a **Clip Text Source**.
- A **Clip Transcript Export** belongs to exactly one Clip Transcription.
- A **Clip Transcript Export File** contains text from a Clip Transcription.
- A **Clip Transcript Export File** includes the Book Title, Bookmark Title, Clip Range, and transcribed text.
- A **Clip Transcript Export File** is temporary and is removed after sharing finishes.
- A **Transcription Source File** is not a **Clip Export File**.
- A **Clip Transcript Export File** is not a **Transcription Source File**.
- A **Book Transcript** belongs to exactly one audiobook.
- A **Book Transcript** is not a **Clip Transcription**.
- A **Transcript Segment** belongs to exactly one Book Transcript.
- A **Transcript EPUB Export** belongs to exactly one Book Transcript.
- A locally produced **Book Transcript** exists only while its audiobook has Downloaded Audio Assets; deleting the download deletes that Book Transcript, after the user is offered a Transcript EPUB Export.
- An **Ingested Book Transcript** belongs to the audiobook independently of Downloaded Audio Assets; deleting the download does not delete it.
- A **Transcript EPUB Export** is available only for a complete Book Transcript.
- **Transcript Read-Along** may display the completed sections of an incomplete Book Transcript; sections still being transcribed are shown as pending, not hidden.
- **Transcript Read-Along** seeks the Listening Position to a Transcript Segment's start when the user taps that segment's text.
- An **Alignment Map** belongs to exactly one audiobook and exactly one of its EPUBs.
- An **Alignment Map** belongs to the audiobook independently of Downloaded Audio Assets and of any **Book Transcript**; **EPUB Read-Along** opens without either.
- A **Text Unit** belongs to exactly one Alignment Map and is addressed only by its **Quote Anchor**.
- A **Text Unit** belongs to exactly one **Resource**; a **Transcript Segment** belongs to exactly one **Section**; neither division contains the other.
- **EPUB Read-Along** highlights at most one Text Unit as current, and highlights none while the Listening Position falls in a stretch the Alignment Map records as unaligned.
- **EPUB Read-Along** moves the reader to a new **Resource** when the Listening Position crosses into one, and scrolls within a Resource to keep the current **Text Unit** in view while **Follow Mode** holds.
- **EPUB Read-Along** seeks the Listening Position to a **Text Unit**'s start when the user taps that unit's text, and resumes **Follow Mode** when it does.
- **EPUB Read-Along** does nothing when the user taps text no **Text Unit** covers, rather than seeking to the nearest one.
- **EPUB Read-Along** and **Transcript Read-Along** keep separate reading-appearance settings; neither surface's text size, highlight style or theme follows the other's.
- A **Clip Selection** covers one or more consecutive Transcript Segments and may span sections of the Book Transcript.
- A **Clip Selection** suspends **Follow Mode** for as long as it exists.
- A **Clip Selection** becomes a **Clip Bookmark** only through the **Add Bookmark Sheet**, and produces no other kind of record.
- A **Clip Bookmark** created from a **Clip Selection** stores no transcript text; its words belong to the **Book Transcript**.
- The **Bookmark Gutter** marks both Point Bookmarks and Clip Bookmarks, and opens **Bookmark Detail** for the mark the reader presses.
- At most one **Book Transcript** may be in progress at a time.
- A **Book Clip Text Export** belongs to exactly one audiobook.
- A **Book Clip Text Export** covers the audiobook's Clip Bookmarks and no Point Bookmarks.
- A **Book Clip Text Export File** orders its clips by Clip Range start.
- A **Book Clip Text Export File** includes each clip's Bookmark Title, the Book Transcript section containing it, its Clip Range, its text, and its Local Note when one exists.
- A **Book Clip Text Export** takes text only from the **Book Transcript** and never recognizes speech.
- A **Book Clip Text Export File** marks each Clip Bookmark the Book Transcript does not yet cover, rather than omitting it.
- A **Book Clip Text Export** is refused when the **Book Transcript** covers none of the audiobook's Clip Bookmarks.
- A **Book Clip Text Export File** is temporary and is removed after sharing finishes.
- A **Book Clip Text Export** is not a **Bookmark Backup Export**.
- A **Bookmark Backup Export** may contain Point Bookmarks and Clip Bookmarks.
- A **Bookmark Backup Export** must include enough Bookmark Title, Bookmark Position, Clip Range, and Local Note data to support future restore.
- A **Clip Range** is the selected audio span of a Clip Bookmark.
- A **Clip Range** must remain within the playable's available duration.
- A **Clip Range** may be narrower or wider than the currently zoomed **Trim Window**; users pan the **Trim Window**, drag handles to auto-scroll its edges, zoom out up to 1 hour, or use the **Overview Rail** and live punch-in/out to span long ranges.
- Every **Bookmark** has a **Bookmark Title** before it can be saved.
- A **Clip Bookmark** uses the same **Bookmark Title** concept as a Point Bookmark; it does not have a separate clip title.
- A **Bookmark** may change between **Point Bookmark** and **Clip Bookmark** without becoming a different **Bookmark**.
- Editing a **Bookmark Position** changes the same Bookmark rather than creating a different Bookmark.
- **Play from Bookmark** sets the **Listening Position** to that Bookmark's **Bookmark Position** and starts playback.
- **Resume Resolution** chooses the **Listening Position** when opening an audiobook.
- After **Resume Resolution**, the **Displayed Listening Position** should show the chosen **Listening Position** before raw playback engine progress is trusted.
- Fresh server progress may advance the **Displayed Listening Position** during startup handoff, but it must not move it backward or override newer local listening evidence.
- Newer local listening evidence includes a user-initiated **Listening Position** change, playback progress that reaches the chosen **Listening Position**, a pause/stop/background sync point, or a new **Progress Sync Intent** for the audiobook.
- A user-initiated **Listening Position** change includes slider scrubbing, skip controls, chapter navigation, and **Play from Bookmark**.
- A user-initiated **Listening Position** change should update the **Displayed Listening Position** immediately while the playback engine catches up.
- A **Skip Burst** should update the **Displayed Listening Position** as the skip intervals accumulate.
- A **Skip Burst** changes the whole-audiobook **Listening Position**, not the current audio file's local position.
- A **Skip Burst** cannot move the **Listening Position** before the start or after the end of the audiobook.
- A **Skip Burst** may include both forward and backward skip interval commands.
- A pending **Skip Burst** should be applied before leaving **Active Playback** or recording lifecycle progress.
- A direct user position command replaces a pending **Skip Burst**.
- Applying a **Skip Burst** should preserve the current **Audible Playback State**.
- If a user-initiated **Listening Position** change fails, the **Displayed Listening Position** should return to the last trusted position.
- A failed **Skip Burst** should not replace a newer user-intended **Displayed Listening Position**.
- **Displayed Listening Position** is derived from saved and live progress evidence, not a separate durable listening state.
- Player and browsing surfaces should use the same **Displayed Listening Position** for **Active Playback**.
- A **Listening Interruption** begins when an audiobook leaves audible playback because it is paused, interrupted, or stopped while switching to another audiobook.
- Switching away from a paused audiobook preserves the existing **Listening Interruption** start time instead of replacing it with the later switch time.
- A loaded audiobook that has not been audibly playing does not create a **Listening Interruption** when it is unloaded or replaced.
- **Listening Interruption** is scoped per audiobook and **Listening State Owner**.
- Resuming one audiobook does not clear another audiobook's **Listening Interruption**.
- **Auto Rewind** applies only when resuming from the current saved **Listening Position** after a **Listening Interruption**.
- A user-initiated **Listening Position** change, including slider scrubbing, chapter navigation, and **Play from Bookmark**, takes precedence over **Auto Rewind** and clears the previous **Listening Interruption**.
- **Auto Rewind Preference** is device-global, not scoped to an audiobook or **Listening State Owner**.
- **Auto Rewind Preference** has a master enabled state; existing users start with it disabled.
- Disabled **Auto Rewind Preference** does not record new **Listening Interruptions**.
- Disabling **Auto Rewind Preference** clears stored **Listening Interruptions**.
- Enabling **Auto Rewind Preference** with no existing rules seeds default **Auto Rewind Rules** for zero, 10, and 60 minutes.
- Deleting the last **Auto Rewind Rule** disables **Auto Rewind Preference**.
- LAABS Audio may store at most 10 **Auto Rewind Rules**.
- **Auto Rewind Rules** are displayed as thresholds, not ranges.
- **Auto Rewind Rules** are displayed in ascending threshold order after saving.
- **Auto Rewind** uses the **Auto Rewind Rule** with the largest minimum **Listening Interruption** that is still satisfied.
- **Auto Rewind Rule** thresholds are unique whole-minute values from zero to 120; a threshold of zero means every **Listening Interruption** can match that rule.
- **Auto Rewind Rule** rewind amounts are whole-second values from zero to 300 seconds.
- **Auto Rewind** should apply before audible playback starts when the resume path is controlled by LAABS Audio.
- Applying or skipping **Auto Rewind** consumes the **Listening Interruption** for that audiobook.
- If no **Auto Rewind Rule** matches when an audiobook resumes, the **Listening Interruption** still ends.
- **Auto Rewind** is a real **Listening Position** change and should create local progress evidence before any server sync attempt.
- **Auto Rewind** is automatic and should not be treated as a user-initiated seek.
- **Auto Rewind** should not move the **Listening Position** before the current chapter start when the chapter limit preference is enabled and chapter data is available.
- **Auto Rewind** should not apply when the audiobook is already finished or resuming from the natural end threshold.
- **Remote Command Mode** may expose skip interval controls, next and previous controls, or no secondary controls on system playback surfaces.
- When **Remote Command Mode** exposes skip interval controls, those controls use the app's forward and backward skip interval preferences.
- Skip interval controls on system playback surfaces follow the same **Skip Burst** rules as in-app skip interval controls.
- When **Remote Command Mode** exposes next and previous controls, those controls change the **Listening Position** through chapter navigation only.
- If **Active Playback** has no chapter data, next and previous remote commands do not change the **Listening Position**.
- When **Active Playback** is an **Episode**, system Now Playing chapter / Up Next browse is not offered; show **Episode** lists stay in browse templates, not chapter navigation.
- System Now Playing for an **Episode** uses **Player Display**: **Episode** title with its parent **Podcast** as the secondary label.
- During a **Playback Start Attempt**, player surfaces may show the attempted audiobook's **Displayed Listening Position** before it becomes **Active Playback**.
- During a **Playback Start Attempt**, browsing surfaces should keep using **Active Playback** for live **Displayed Listening Position** until the attempted audiobook becomes **Active Playback**.
- For inactive audiobooks, an **Automatic Progress Sample** is display evidence but not an automatic winner over farther server progress.
- For inactive audiobooks, an **Explicit Progress Change** should be displayed even when server progress has not yet caught up.
- A **Streamed Playback Start Failure** belongs to one **Streamed Playback Session**.
- A **Streamed Playback Start Failure** does not change the **Listening Position**.
- A **Streamed Playback Start Failure** may close its **Streamed Playback Session** after user-facing playback has already reset.
- **Resume Resolution** may use server progress to advance the **Listening Position** for either streamed or downloaded audiobooks.
- **Resume Resolution** treats a **Progress Sync Intent** as a candidate, not as an automatic winner over farther server progress.
- A **Progress Sync Intent** is either an **Automatic Progress Sample** or an **Explicit Progress Change**.
- **Resume Resolution** treats an **Explicit Progress Change** to finished as stronger than a lower unfinished server position.
- A **Progress Sync Intent** for an explicit finished state remains pending until LAABS Audio syncs it to the Audiobookshelf Server.
- **Resume Resolution** treats an **Explicit Progress Change** to unread as stronger than a farther server position.
- **Resume Resolution** does not clear a finished state merely by opening an audiobook.
- Intentionally playing a finished audiobook starts from the beginning and creates an **Explicit Progress Change** to unread after playback starts.
- An **Automatic Progress Sample** at zero position must not erase meaningful **Listening Position** evidence.
- Downloaded and streamed audiobooks share **Resume Resolution** and **Progress Sync Intent** rules.
- Downloaded and streamed audiobooks may use different server sync paths for the same **Progress Sync Intent**.
- Downloaded and streamed **Episode**s share **Resume Resolution** and **Progress Sync Intent** rules scoped by **Episode Identity**.
- A **Playback Start Attempt** for an **Episode** prefers a local **Downloaded Audio Asset** when one exists, otherwise streams.
- A **Progress Sync Intent** makes direct progress sync take precedence over streamed session sync until the intent is resolved.
- A **Progress Sync Intent** remains pending until the Audiobookshelf Server confirms the intended progress state.
- App backgrounding or playback interruption creates a local **Progress Sync Intent** before any server sync attempt.
- Pausing playback creates a local **Progress Sync Intent** before any server sync attempt.
- Seeking to a new **Listening Position** creates a local **Progress Sync Intent** before any server sync attempt.
- A **Skip Burst** creates one **Progress Sync Intent** for the applied **Listening Position**.
- Stopping playback or switching audiobooks creates a local **Progress Sync Intent** before closing a **Streamed Playback Session**.
- Reaching the natural end of an audiobook creates an **Explicit Progress Change** to finished before any server sync attempt.
- Interval sync while playback continues does not create a **Progress Sync Intent** unless remote sync fails.
- A successful sync clears only the matching or older **Progress Sync Intent** for that audiobook.
- Pausing streamed playback preserves the **Streamed Playback Session**.
- Stopping streamed playback or switching audiobooks closes the **Streamed Playback Session**.
- Previewing a **Clip Bookmark** must not accidentally change the user's intended **Listening Position**.
- A **Preview Position** must not replace the user's **Listening Position**.
- The app stores **Preview Position** in transient preview state, not in the main playback state.
- Previewing in the **Bookmark Sheet** requires the viewed playable to already be **Active Playback**.
- A **Bookmark Detail** belongs to exactly one **Bookmark**.
- A **Local Bookmark Record** belongs to an **Audiobookshelf User Identity**.
- Both creating and editing a **Point Bookmark** or **Clip Bookmark** happen directly inside the **Bookmark Sheet** without navigating to a separate clip editor screen.
- An unsaved draft in the **Bookmark Sheet** is not represented as a **Local Bookmark Record** until the user saves it or starts an export that commits it.
- Previewing an unsaved draft uses transient preview state rather than creating a Local Bookmark Record.
- Releasing a **Clip Range** start or end handle in the **Bookmark Sheet** plays an automatic **Edge Audition** around that boundary when the playable is **Active Playback**.
- Starting a **Clip Export** or **Clip Transcript Export** from the **Bookmark Sheet** automatically saves any valid unsaved draft changes first (honoring the one-bookmark-per-second collision confirmation), restores the **Listening Position**, and keeps the sheet open after sharing.
- The **Trim Window** is zoomable and pannable independently of the **Clip Range**, while dragging a handle past the edge of the **Trim Window** auto-scrolls the window to expand the **Clip Range**.
- Playback inside the **Bookmark Sheet** must not accidentally change the user's intended **Listening Position**.
- When the **Bookmark Sheet** closes, LAABS Audio restores the **Listening Position** and the pre-open playing/paused state.
- Choosing **Play from Bookmark** is an explicit navigation action and takes precedence over preview restoration.
- The **Bookmark List** shows saved Bookmarks for the Current Audiobook.
- A saved **Bookmark** is reviewed and edited from **Bookmark Detail**.
- A **Local Bookmark Record** may be linked to a **Server Bookmark**.
- An audiobook holds at most one **Local Bookmark Record** per start second, because Audiobookshelf keys a **Server Bookmark** by its second; a Clip Bookmark is that Server Bookmark plus an end time.
- Every **Bookmark** shown by LAABS Audio is represented as a **Local Bookmark Record**.
- An **Unmatched Bookmark** remains a **Local Bookmark Record** until the user deletes it or it is linked to a **Server Bookmark** again.
- An **Unmatched Bookmark** may become matched again when LAABS Audio creates a replacement **Server Bookmark**.
- An **Assistant Action** is a user command; it is neither a **Playback Control Intent** nor a **Progress Sync Intent**, though performing one may create either.
- An **Assistant Book** is a projection of exactly one **Audiobook Identity**; it is never the source of truth for that audiobook.
- An **Assistant Book** keeps the same identity when its **Server Connection Endpoint** changes.
- The **Assistant Catalog** belongs to the current **Audiobookshelf User Identity** and stores every audiobook **Library** that identity has cached, not only the **Active Library**.
- Assistant search, books-by-author, play-by-name, **Suggested Assistant Books**, and system-search indexing answer only from the **Active Library** slice of the **Assistant Catalog**; with no **Active Library** they ask the user to open the app and choose one. Opening or resuming a specific **Assistant Book** by identity, and Resume, are not narrowed to the Active Library.
- A search **Assistant Action** that offers app results opens the app's Search surface for the **Active Library** with the spoken text prefilled; it never opens a separate results surface, and a request bound to another identity or Library is discarded.
- The **Assistant Catalog** does not contain **Podcasts** or **Episodes**.
- The **Assistant Catalog** carries each **Assistant Book**'s listening state: **Listening Position** progress, finished state, last played time, **Downloaded Audio Asset** presence, and **Favorite**.
- A retained audiobook **Downloaded Audio Asset** remains an **Assistant Book** when its server catalog row becomes missing, using its retained presentation metadata.
- The **Assistant Catalog** is rebuilt when a **Library** catalog refresh completes and patched when progress, **Favorite**, or **Downloaded Audio Asset** state changes.
- A **Session Entry Switch** physically replaces the **Assistant Catalog** with the new **Audiobookshelf User Identity**'s books; rows for the previous identity are not retained in the Assistant Catalog.
- Explicit logout clears the **Assistant Catalog** and disables assistant surfaces until **User Session Entry** chooses an identity again.
- **Suggested Assistant Books** are drawn from the **Active Library** slice of the **Assistant Catalog**, ordered in-progress first, then downloaded, then **Favorite**, and never exceed 25.
- A play **Assistant Action** for an **Assistant Book** is an ordinary **Playback Start Attempt**: **Resume Resolution** chooses the **Listening Position** and **Auto Rewind** may apply.
- A play **Assistant Action** whose spoken name uniquely matches one **Assistant Book** title plays that book. Multiple editions of the same title, or several plausible matches, stay ambiguous and use system disambiguation; if too many choices remain, the **Assistant Reply** asks for a narrower title or offers results. Discovery never collapses a broad match set to a single best-guess playback.
- A play **Assistant Action** that arrives before playback machinery is awake becomes a **Pending Assistant Action** and is performed once startup is settled.
- A **Pending Assistant Action** to play takes precedence over **Startup Active Playback Restore**'s never-auto-play rule, because it is a user command.
- A **Pending Assistant Action** that cannot be performed within its wait is answered with a failure **Assistant Reply** that offers to open the app; it does not linger.
- Read-only **Assistant Actions** (is-in-library, books-by-author) answer from the **Active Library** slice of the **Assistant Catalog** for a chosen **User Session**, including **Session Needs Sign-In** and an **Offline User Session**.
- In **Signed-Out Required Sign-In**, every **Assistant Action** replies that sign-in is required and offers to open the app.
- In **Downloaded-Only Mode** after explicit logout, assistant surfaces remain disabled until **User Session Entry** chooses an identity again.
- A play **Assistant Action** may start a **Downloaded Audio Asset** for the chosen **User Session**, and may stream only with a signed-in or **Offline User Session**.
- Resume, Pause, Bookmark-here, and Sleep-timer **Assistant Actions** act on **Active Playback**, whether it is an audiobook or an **Episode**.
- A Resume **Assistant Action** with no **Active Playback** and no most recent Active Playback opens the app instead of failing silently.
- A Bookmark-here **Assistant Action** creates a **Point Bookmark** at the current **Listening Position** with the spoken **Bookmark Title** when one was given, otherwise a title derived from the current chapter and position; it never creates a **Bookmark** without a **Bookmark Title**.
- A Sleep-timer **Assistant Action** may set a minutes timer, an end-of-chapter timer, an end-of-next-chapter timer, or cancel the timer; an unspecified duration uses the user's current in-app minutes choice.
- **Assistant Books** are indexed for system search from the **Active Library** slice of the **Assistant Catalog**; choosing one opens that audiobook as the **Current Audiobook** and does not start playback.
- A Control Center or Action-button **Assistant Action** toggles **Active Playback** between playing and paused and shows the **Player Display**; with nothing to resume it opens the app.
- Control Center and Action-button **Assistant Actions** are deferred beyond the first Assistant Actions release.
- An **Assistant Reply** speaks at most five **Assistant Books** for a list result and shows the rest.
- A play **Assistant Action** with no spoken title is a Resume **Assistant Action**.
- A play, Resume, or Pause **Assistant Action** that succeeds gives no **Assistant Reply**; the audio changing is the confirmation. Only a failure is spoken.
- Finding an **Assistant Book** by spoken text matches against title, author, series, and narrator; series and narrator are matching criteria, not list results, in the first release.

## Example dialogue

> **Dev:** "After sign-in, can we just pick the first collection Audiobookshelf returns?"
> **Domain expert:** "Only when there is exactly one **Library**. If there are multiple **Libraries**, the user needs **Library Selection** before browsing."

> **Dev:** "When a user saves a quote-sized passage, is that separate from bookmarks?"
> **Domain expert:** "No, it is a **Clip Bookmark**. It appears with other **Bookmarks**, but it also has an end position."

> **Dev:** "If Audiobookshelf no longer returns the bookmark that a clip was based on, should we hide the clip?"
> **Domain expert:** "No, it becomes an **Unmatched Bookmark** and remains visible because the **Local Bookmark Record** owns the clip details."

> **Dev:** "Should tapping a clip in the bookmark viewer preview the clip?"
> **Domain expert:** "No, **Play from Bookmark** updates the **Listening Position**. Use **Bookmark Detail** to review the Clip Bookmark, and use **Clip Editor** to trim the clip."

> **Dev:** "Is text created from a saved passage a separate note?"
> **Domain expert:** "No, it is a **Clip Transcription** created from the **Clip Bookmark**'s **Clip Range**."

> **Dev:** "Can the temporary audio used for transcription be treated as a Clip Export File?"
> **Domain expert:** "No, that is a **Transcription Source File** because it exists only to support **Clip Transcription**."

> **Dev:** "When the user shares transcribed clip text, is that the same as the temporary audio used for recognition?"
> **Domain expert:** "No, sharing transcribed text creates a **Clip Transcript Export File** from a **Clip Transcription**."

> **Dev:** "Is the podcast series itself what becomes Active Playback?"
> **Domain expert:** "No. A **Podcast** is the container. Only an **Episode** (or an audiobook) can be **Active Playback**."

> **Dev:** "When the user opens episode info from a list, is that a Current Episode?"
> **Domain expert:** "No. That is **Episode Detail**. Browse current context for shows is **Current Podcast** only."

## Flagged ambiguities

- "login" can mean either the credential submission or the broader **User Session** entry flow; resolved: use **User Session** for the authenticated relationship and describe credential submission separately when needed.
- "library picker" refers to the implementation surface; resolved: the domain action is **Library Selection**.
- "show" or "feed" for a podcast series; resolved: the canonical term is **Podcast**.
- "podcast" used for a single broadcast; resolved: that is an **Episode**.
- "Player Display Audiobook" for player chrome metadata; resolved: the canonical term is **Player Display** (audiobook or Episode).
- "advanced bookmark" was used to mean a bookmark with a start and end position; resolved: the canonical term is **Clip Bookmark**.
- "orphaned bookmark" was used to mean a local bookmark whose server counterpart is missing; resolved: the canonical term is **Unmatched Bookmark**.
- "clip name" and "bookmark name" were used for the user-facing label; resolved: the canonical term is **Bookmark Title**.
- "clip details page" and "edit bookmark screen" were used for the saved bookmark review/edit surface; resolved: the canonical term is **Bookmark Detail**.
- "shared clip controls" was used for the reusable create/edit surface; resolved: the canonical term is **Clip Editor**.
- "share clip" and "export clip" were used for creating shareable audio from a Clip Bookmark; resolved: the canonical term is **Clip Export**.
- "audio clip text" and "speech note" were used for text created from a Clip Bookmark's audio; resolved: the canonical term is **Clip Transcription**.
- "transcription export" was used for temporary audio created for transcription; resolved: the canonical term is **Transcription Source File**.
- "export clip transcription" was used for sharing transcribed text; resolved: the canonical term is **Clip Transcript Export**.
- "trim range" was used ambiguously for both the selected clip span and visible editing span; resolved: the selected span is **Clip Range**.
- "five minute window" and "scrubber window" were used for the visible editing span; resolved: the canonical term is **Trim Window**.
- "truth" was used for choosing between local and server audiobook progress; resolved: the canonical term is **Resume Resolution**.
- "pending progress" and "queued progress" were used for local audiobook progress changes waiting to sync; resolved: the canonical term is **Progress Sync Intent**.
- "orphaned progress" was used for unsyncable progress whose audiobook is missing from its server; resolved: the canonical term is **Unmatched Progress Sync Intent**.
- "intent" / "App Intent" (Apple's framework term) collides with **Playback Control Intent** and **Progress Sync Intent**; resolved: a command arriving from Siri, Shortcuts, Spotlight, or Control Center is an **Assistant Action**, and "intent" alone is never used for it in domain documents.
