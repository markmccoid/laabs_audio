# Listening Stats: data, structure and statistics

Status: approved 2026-12-22 and built on `feat/listening-stats`; the yearly shelf (design C) is deferred. Mockups: <https://claude.ai/artifact/24NAEPE6TFfXF95CThQtdK> (private to Mark).

Endpoint behaviour below was read from the Audiobookshelf server source (`master`, latest release
v3.0.1). The routes also exist in v2.17.0, v2.26.0 and v2.30.0. Nothing was run against a live server.

## Summary

- Audiobookshelf stores one record per **playback session**. Everything we want can be computed from those.
- Its ready-made stats endpoints cannot answer "which books did I listen to this week", so we should
  sync slim session rows into SQLite and compute the statistics on the device.
- **Two problems affect the numbers and come first.** LAABS never reports listening time for
  downloaded books, and it over-reported streamed time before 2026-12-05.

## What the API offers

| Endpoint | Returns | Useful for | Limits |
|---|---|---|---|
| `GET /api/me/item/listening-sessions/:libraryItemId` | One book's sessions, newest first, paged | Single-book stats | None that matter |
| `GET /api/me/listening-sessions?page&itemsPerPage` | All sessions, sorted by `updatedAt`, newest first | Any period, any grouping | No date filter. Rows carry full book metadata |
| `GET /api/me/listening-stats` | All-time total, minutes per date, per weekday, per item | A quick first paint | Per-item totals are all-time only, and books and podcasts are mixed |
| `GET /api/me/stats/year/:year` | Year totals, top 3 authors and genres, top narrator, books finished | Cross-checking, a year in review | Whole years only |
| `GET /api/me` (already fetched) | `startedAt`, `finishedAt`, `currentTime` per book | Books finished, pace | Only the latest finish. Marking unread clears it |

Useful session fields: `id`, `libraryItemId`, `episodeId`, `libraryId`, `mediaType`, `timeListening`
(real seconds, not book seconds), `startTime` and `currentTime` (book positions), `startedAt`,
`updatedAt`, `duration`, `displayTitle`, `displayAuthor`, `mediaMetadata`, `deviceInfo`.

### Behaviour to design around

- **Server dates are not the listener's dates.** `date` and `dayOfWeek` use the server's timezone.
  Group by `startedAt` in the phone's timezone instead. LAABS totals may then differ slightly from the
  Audiobookshelf web page around midnight.
- **A session's span is not its listening time.** `updatedAt - startedAt` includes pauses. Use
  `timeListening` for amounts and the span only as an upper limit.
- **A session has no internal timeline.** One that crosses midnight, or an hour, can only be assigned to
  its start. Time-of-day charts should use wide buckets (3 hours).
- **Speed is derived.** `(currentTime - startTime) / timeListening` is wrong if the listener seeked.
  Drop sessions outside 0.5x to 4x, take a time-weighted figure, and label it "average speed".
- **Every page request makes the server load all of the user's sessions.** Use large pages (100: rows carry descriptions and chapters)
  and stop early, rather than many small ones.

## Fix first: the data is incomplete

### 1. Downloaded listening is never counted

Downloaded playback uses the session ID `"local"`. In
`src/progress/listening-position-sync.ts`, that branch calls `updateServer()`, which sends
position and finished state but no `timeListened`. `ListeningTimeTracker` has counted the time, then
discards it at the next reset. The app never calls `/api/session/local` or `/api/session/local-all`.

Someone who mostly listens to downloads would see close to zero.

**Proposal:** keep a durable local session row for each downloaded listen, and send rows to
`POST /api/session/local-all` when online. For an existing ID that endpoint *replaces*
`timeListening` with the total sent, so retries cannot double count. Points to settle:

- Use a UUID per session, and start a new one after a long pause (10 minutes, say) and at local midnight.
- The endpoint also updates progress when the session is newer than the server's progress. That must
  respect the ordering rules in ADR-0005 and ADR-0041.
- A finished local session must not reopen a book the listener has just marked finished.

Past downloaded listening cannot be recovered. `progress-log-store` holds at most 1,000 debug entries
and only when logging is on.

### 2. Older streamed time is inflated

Before commit `9641d3a` (2026-12-05), each sync resent the running total and the server added it again.
Those sessions remain on the server with inflated `timeListening`.

**Proposal:** when importing, use `min(timeListening, updatedAt - startedAt)`. A listener cannot hear
more real time than passed. It is a ceiling, not a repair: long pauses inside a session still leave
some excess. The server's own totals stay inflated, which is another reason to compute locally.

## Structure

```
Audiobookshelf sessions ──> session sync ──> SQLite listening_sessions ──> stat queries ──> screens
Local (downloaded) sessions ───────────────^        (one per user)
```

1. **`src/api/listening-sessions-api.ts`**: the two paged session endpoints and the local-session POST.
2. **`listening_sessions` table** in the shadow database, keyed by user and session ID. Store only
   the fields listed above plus author, narrator and genre names. Drop descriptions and chapters.
   `origin` marks local rows the server has not returned yet. The upload queue itself is in MMKV
   (`src/listening-stats/local-listening-sessions.ts`), whose writes finish before iOS suspends the app.
3. **Session sync.** First run: fetch every page. After that: fetch from page 0 until a page contains
   nothing newer than the saved `updatedAt` watermark less 7 days, because an open session keeps
   changing and other devices upload late. If totals then disagree, import everything again. Run when a stats surface opens, never during startup or while
   `isPreparingPlayback` is true.
4. **`src/listening-stats/`**: pure functions from rows to results (`computeBookListeningStats`, `computePeriodStats`), so the
   timezone, clamping and streak rules are unit tested without a database.
5. **Hooks**: `useBookListeningSessions(libraryItemId)` and `useAllListeningSessions()`. Both read SQLite
   first, so they work offline, then refresh.

The Book page does not need to wait for a full import. It can fetch its one endpoint and write the same table.

Scope: Imported Audiobooks belong to the Device Listener and never sync, so they stay out of version 1.
Podcast sessions are stored but filtered out of book statistics.

## Statistics

### One book

| Statistic | Source | Show? |
|---|---|---|
| Time listened | Sum of `timeListening` | Yes, the headline |
| Days listened, first listen | Distinct local days | Yes |
| Average per listening day | Time / days listened | Yes |
| Estimated finish | Book left, divided by book progress per calendar day over the last 7 | Yes, in progress only, and only with 3 or more listening days |
| Average speed | Derived, see above | Yes, on the detailed view |
| Session list | Rows | Yes, on the detailed view |
| Position over time | `currentTime` by day | Yes, in design B |
| Longest session | Max `timeListening` | Secondary |
| Percent complete | Already on the page | No, do not repeat it |

For a finished book, replace the estimate with "Finished Dec 7, in 6 days".

### A period (week, month, year)

| Statistic | Show? |
|---|---|
| Total time, compared with the same point in the previous period | Yes, the headline |
| Time per day (or per month for a year) | Yes, the main chart |
| Time per book, linking to the book | Yes |
| Books finished | Yes |
| Days listened, average per listening day | Yes |
| Current and longest streak | Yes, stated plainly. No reminders or lost-streak messages |
| Time of day, weekday average | Yes, on the habits view |
| Top authors, narrators, genres | Year and all time. Too thin for a week |
| Listening by device | No. Diagnostic rather than interesting |
| "Time saved" by speed | No. Built on the least reliable figure |

## Recommendation

- **Book page: A (inline card), opening B (sheet).** The card is last on the page, after the
  description, genres and tags. A costs little space and answers the common
  question. B gives the journey chart and sessions to those who want them.
- **Settings page: A (overview) as the page, then B's calendar as a second section.** C (year as a
  shelf) suits LAABS best visually, but it needs a long, trustworthy history. Keep it for a yearly view.

States each design still needs: not signed in, no listening yet, first import in progress, offline with
saved data, and dark mode.

## Suggested order

1. Record and upload downloaded sessions. It can ship alone, and every week without it is lost history.
2. Table, sync, clamping and the pure stat functions, with tests.
3. Book page card, then the sheet.
4. Settings page.

## Open questions

- Should podcasts get their own total on the Settings page, or stay out entirely?
- Should the week follow the phone's first weekday, or be the last 7 days? The mockups use the last 7.
- Is a one-line note about missing downloaded history enough, or should stats start from the release date?
