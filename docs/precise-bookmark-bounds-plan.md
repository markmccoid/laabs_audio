# Precise Bookmark Bounds: implementation plan (LAABS Audio + LAABS Companion)

Status: **tabled (2026-12-08)**. Reviewed and judged not worth the risks for now. Kept for reference; nothing here is implemented.

## 1. Goal and scope

A Clip made from a Read-Along Clip Selection should keep the transcript's millisecond
timing for its start and end, on the device and in the Bookmark Sidecar. Today those
bounds are rounded outward to whole seconds (ADR 0035): the start is floored and the
end ceiled. That adds up to a second of unrelated audio at each end and can pull in a
word of the neighbouring sentence.

In scope:

- Local Bookmark Records, which live in the Zustand store and the shadow SQLite `payload_json`.
- The Bookmark Sidecar format, in the app and in the Companion.
- The places that consume a clip's range: playback, audio export, and transcript text.

Out of scope:

- Audiobookshelf Server Bookmarks. They stay whole seconds, keyed by second (ADR 0001).
- Manual editing on the Bookmark Sheet's Tape. It stays on whole seconds; see §4.4.
- Podcast Episode bookmarks. Read-Along is books only. The sidecar adapters still pass the new field through, so it is ready if Episodes gain Read-Along.

## 2. Design decision: an additive `precise` field, not fractional canonical seconds

Two designs were considered.

| | **A. Additive `precise` field (recommended)** | B. Make `startTimeSeconds` / `endTimeSeconds` fractional |
|---|---|---|
| ABS sync | Untouched. `startTimeSeconds` is still the server key. | `toBookmarkPayload` sends `record.startTimeSeconds` as `time`. Every boundary must floor it, and older app versions won't. |
| Identity / collision | Untouched: the "one record per second" rule and `findBookmarkAtStartSecond`. | Every identity site must floor consistently: `normalizeBookmarkSeconds`, `toPendingBookmarkId`, the server snapshot primary key, `areBookmarkDraftAndRecordEqual`. |
| Older app versions | Ignore the field, and drop it only if they edit the record. | Would read fractional seconds and could send them to ABS: `DELETE /bookmark/44.37`, whose behaviour is unverified. |
| Companion | Already preserves unknown record fields. Needs a type mirror, a hash tweak and validation. | Already accepts fractional numbers. No safety net for older clients. |
| Blast radius | The read-along handoff, the draft, `addBookmark`, the adapters, and the clip consumers. | Every bookmark code path, books and Episodes. |

**Recommendation: A.** It keeps the second-level identity that ABS forces on us. Precision becomes optional metadata that every consumer can fall back from. A reader that ignores the field still sees a correct, slightly looser clip.

## 3. Data model

### 3.1 Shape

```ts
/** Sub-second bounds from a transcript; whole-second fields stay canonical. */
export type PreciseBookmarkBounds = {
  startMs: number;          // integer ms, book timeline
  endMs: number | null;     // integer ms; null for a point bookmark
  source: "transcript";     // provenance; room for "manual" later
};
```

The field is added as `precise?: PreciseBookmarkBounds | null` on:

- `LocalBookmarkRecord` (`src/store/device-books-store.ts`)
- `SidecarBookmarkRecord` (`src/bookmark-sidecar/sidecar-format.ts`, mirrored in the Companion's `src/shared/sidecar-format.ts`)
- `BookmarkDraftState` and `BookmarkDraftContextValue` (`book-addbookmark-draft-context.tsx`)

The field holds integer milliseconds, not fractional seconds, for three reasons: the values are exact, there is no float noise in the content hash, and it matches `TranscriptSegmentTextRow.startMs/endMs`.

### 3.2 Invariant (the whole-second fields are derived)

```
startTimeSeconds === Math.floor(precise.startMs / 1000)
endTimeSeconds   === Math.ceil(precise.endMs / 1000)       (clips)
```

This is enforced in one pure helper, `src/bookmarks/precise-bounds.ts`, which provides:

- `toWholeSecondRange(precise)` derives the canonical fields from `precise`.
- `isPreciseConsistent(record)` checks the invariant.
- `sanitizePrecise(record)` returns the record with `precise` removed if the invariant fails. It runs on every read from a sidecar and on hydration.
- `effectiveClipRangeMs(record)` returns `precise` when it is consistent, otherwise the whole seconds × 1000. **Every consumer reads ranges through this.**

A stale `precise` can come from a manual edit to the sidecar, a bug, or a future writer. `sanitizePrecise` guarantees it never wins over the canonical seconds.

### 3.3 Lead-in and tail (replaces the outward-rounding pad)

Transcript timings tend to put a word's start slightly late. In `deriveClipSelectionRange`, the precise range is computed as:

- `startMs = max(0, first.startMs - 150, midpoint(prevSegment.endMs, first.startMs))`
- `endMs = min(last.endMs + 250, midpoint(last.endMs, nextSegment.startMs))`

So the pad never crosses halfway into a neighbouring sentence. This is the "drags in a neighbouring sentence" failure that ADR 0035 rejected a fixed pad for. The 5s minimum and the maximum clip length still apply to `precise` (end extended or trimmed). The whole-second fields are derived from the padded precise range.

The pad values are constants in `read-along-clip-selection.ts`. Tune them on device.

## 4. LAABS Audio changes

### 4.1 Read-Along selection → Bookmark Sheet

- **`src/read-along/read-along-clip-selection.ts`:** `deriveClipSelectionRange` adds a `precise: { startMs, endMs }` result alongside the whole-second range, using the §3.3 pad. It needs the neighbouring segments, which `segments[startIndex - 1]` and `segments[endIndex + 1]` already provide. The existing whole-second fields keep their meaning, derived from `precise`.
- **`src/components/read-along/read-along-screen.tsx`:** `handleSaveSelection` also passes `clipStartMs` and `clipEndMs` route params. The saved-clip check (`wasSaved`) keeps comparing whole seconds, which stays correct.
- **`src/components/bookComponents/book-addbookmark-draft-context.tsx`:** parses `clipStartMs` and `clipEndMs`. When they are consistent with the second-level params, it seeds `draft.precise`. The provider rounds whole seconds with `Math.round`; it must agree with `floor`/`ceil`, so it takes the whole seconds from `toWholeSecondRange(precise)` when `precise` is present.
- **The sheet's selection bar duration label** (`read-along-selection-bar.tsx`) can show tenths, e.g. "9.6s", from `precise`.

### 4.2 Draft and editing rules (Bookmark Sheet)

`precise` survives only while the range is untouched:

- `setClipRange`, `setPointPosition`, `convertToClipDraft` and `removeClip` clear `precise`. The `commit` in `use-bookmark-sheet-range.ts` already funnels every Tape edit (drag, nudge, Mark In/Out, kind switch) through these.
- `seedFromBookmark` copies `precise` from the record, so detail mode keeps it.
- Revert restores the record's `precise`.
- `isDraftEqualToRecord` / `areBookmarkDraftAndRecordEqual` (`src/bookmarks/bookmark-contracts.ts`) compare `precise` too. Otherwise a precise-only difference can't be saved and doesn't trigger the unsaved-changes guard.
- Display: the sheet's IN/OUT readouts and "Clip length" show tenths when `precise` is present. The Tape keeps whole-second rendering; the brackets are drawn at the precise positions, which the Tape's math already handles as floats.
- `useSuggestedTitle` reads its transcript slice starting at `precise.startMs` when present.

### 4.3 Persistence

- **`addBookmark`** (`device-books-store.ts` ~line 1373) builds `nextRecord` from scratch, so it needs a new `options.precise`. It writes the field only when it is consistent with the normalized start and end, else omits it. The sheet's `persist` (`book-bookmark-sheet.tsx` ~line 199) passes `draft.precise`.
- **Server reconciliation** (~line 1236) and pending-create success (~line 1505) already spread `...existingRecord` and keep `startTimeSeconds` on the same second, so `precise` survives with no change. Add a test to lock this in.
- **`areLocalBookmarkRecordsEqual`** (~line 806) compares `precise`.
- **Zustand persist:** the field is optional, so no migration is needed and the `version: 11` bump is not required. Hydration runs `sanitizePrecise`.
- **Shadow SQLite** (`overlay-writes.ts`, `local_bookmarks`): `payload_json` already stores the whole record, so `precise` rides along. No schema change. The `INTEGER` `start_time_seconds` / `end_time_seconds` columns stay whole seconds.
- **ABS boundary** (`toBookmarkPayload`, pending creates): unchanged. Only `startTimeSeconds` is sent.

### 4.4 Consumers (where precision is used)

All of these switch to `effectiveClipRangeMs(record)`:

| Consumer | File | Change |
|---|---|---|
| Bookmark-list clip playback | `player-service.ts` `playBookmarkTemporarily` | Pass ms. `startTemporaryPlayback` already converts to `endMs` internally. |
| Sheet preview / Play | `use-bookmark-sheet-playback.ts` → `playBookmarkSheetPreview` | Same. |
| **Clip end-stop accuracy** | `player-service.ts` ~line 4979 | **Required, or precision is inaudible.** The end is detected from progress events every `UPDATE_INTERVAL_MS = 1000` (`audio-engine.ts:121`), so playback can overrun by up to 1s. Add a one-shot timer, `(endMs - positionMs) / rate`, armed on play or seek and cleared on pause, that stops at `endMs`. The progress check stays as a backstop. |
| Audio export | `src/sharing/clip-export.ts` | `normalizeSeconds` rounds the clip bounds **and the track offsets** to whole seconds. Switch the source plan to ms throughout. Check that the native trim (AVAssetExportSession time range) is given sub-second values. |
| Clip transcript text | `clip-text-from-transcript.ts` `deriveClipTextForRange`, `book-clip-text-export.ts`, `clip-transcript-export.ts` | Already ms internally (`toMs`). Pass the precise range so the neighbouring sentence is no longer included. |
| Read-Along gutter markers | `read-along-bookmark-markers.ts` | Map by the precise range, so the marker spans exactly the selected sentences. |
| Bookmark list / detail labels | `bookmark-list-view.tsx`, the sheet | Optional: show tenths for the clip length. |
| Assistant actions | `assistant-action-handlers.ts` | No change. It creates whole-second bookmarks. |

### 4.5 Sidecar sync (app side)

- **`sidecar-record-adapters.ts`:** `bookRecordToSidecar` and `episodeRecordToSidecar` emit `precise` only when present. `sidecarToBookRecord` and `sidecarToEpisodeRecord` copy it, then `sanitizePrecise`.
- **`sidecar-merge.ts`** (shared with the Companion): `recordContentHash` appends `precise` **only when present**. Records without it hash exactly as today, so the upgrade causes no mass re-sync or `updatedAt` churn.
- **`BOOKMARK_SIDECAR_SCHEMA_VERSION` stays 1.** The field is optional and additive. A bump would make every older Companion refuse writes with 409 (`sidecar-store.ts:80`), and an older app would treat a v2 file as unwritable (`isSidecarSchemaWritable`).

## 5. LAABS Companion changes (`../laabs-companion`)

The Companion stores what it is given. Its changes are small, but the `src/shared/` copies must stay identical to the app's (README §15).

1. **`src/shared/sidecar-format.ts`:** add the `PreciseBookmarkBounds` type and `precise?` on `SidecarBookmarkRecord`, as a verbatim copy.
2. **`src/shared/sidecar-merge.ts`:** the `recordContentHash` change from §4.5, as a verbatim copy.
3. **`src/validate.ts`** (`validateRecord`): if `precise` is present and not null, require:
   - an object
   - `startMs` a non-negative integer
   - `endMs` null or an integer ≥ `startMs`
   - `source` a string

   Reject with 422 otherwise. The invariant against the whole seconds is **not** enforced here; the app sanitizes on read. That keeps the Companion tolerant of rounding-rule changes.
4. **Tests:** `test/unit.test.ts` covers the hash being stable for records without `precise` and different with it. `test/api.test.ts` covers that `precise` round-trips through PUT merge and PUT replace, and that a malformed `precise` returns 422.
5. **Optional:** a drift test that diffs `src/shared/*` against the app's copies, if both repos are checked out side by side. Today it is a manual rule.

The Companion needs no schema-version change, migration or new endpoint.

## 6. Compatibility matrix

| Writer → reader | Outcome |
|---|---|
| New app → new Companion → new app | Full precision round-trips. |
| New app → **old Companion** | Works. The old Companion preserves unknown record fields and merges whole records, so `precise` is stored. Only its validation and hash are unaware of it. A sidecar write that changes only `precise` with the same `updatedAt` can't happen, because edits bump `updatedAt`. |
| Sidecar with `precise` → **old app** | The old app's adapter drops `precise` and plays the clip with whole-second padding. Fine. |
| Old app pushes that record back, **unedited** | Its hash matches its last sync, so `updatedAt` is unchanged. The merge tie favours the stored copy (`pickNewer` returns `remote`), so `precise` survives. |
| Old app **edits** the record (title, range) | Its newer copy, without `precise`, wins, and precision is lost. Whole seconds stay consistent, so nothing breaks. **Accepted.** |
| Old app runs a **Replace** sync for that scope | `precise` is lost for the replaced records. Same consequence as above; accepted. |
| Hand-edited sidecar moves the seconds but leaves `precise` | `sanitizePrecise` drops the stale field on read. |
| ABS server | Never sees `precise`. Unchanged. |

## 7. Implications to review

1. **Two sources of truth.** The whole-second fields and `precise` must agree. The design makes `precise` subordinate: derived seconds, sanitize on read, clear on any edit. A missed edit path would keep a stale `precise`, which sanitize catches only if the second changed. Mitigation: one helper module, and a test for every draft mutator.
2. **Manual edits lose precision.** Touching the Tape snaps a transcript clip back to whole seconds. This is deliberate for v1. Possible later step: "precise until touched, per edge" (`source: "manual"`, finer nudge steps).
3. **The clip end-stop timer is a player change**, in a delicate area (temporary playback, interruption handling, rate changes). It is required for the feature to be audible. It is the riskiest item and is worth its own PR.
4. **Export plan rework.** Moving `resolveClipExportSourcePlan` to ms touches the cross-track contiguity checks, and the tests must be updated.
5. **Revisits ADR 0035's "the rounding is the padding".** It needs a new ADR, or an amendment to ADR 0035 plus a note in ADR 0046 for the sidecar field.
6. **Collisions stay per second.** Two transcript clips starting in the same second still trigger "Replace?". This is an ABS constraint and is unchanged by this plan.
7. **Companion version skew is benign** in both directions; see §6. The Companion can ship before or after the app.

## 8. Suggested order of work

1. **Model + helpers.**
   - `precise-bounds.ts` with unit tests.
   - The `PreciseBookmarkBounds` type in the app's sidecar format and record types.
   - The `recordContentHash` change and adapter pass-through, with tests.
   - Mirror these to the Companion, with its validation and tests.
2. **Capture.**
   - `deriveClipSelectionRange` precise + pad, with tests.
   - Route params, the draft, `addBookmark`, and the equality functions.

   After this step, saved clips carry `precise`, though nothing uses it yet. That is safe.
3. **Consumers.**
   - The transcript text, markers and labels.
   - Playback through `effectiveClipRangeMs`.
4. **Player end-stop timer** (separate PR) and **ms export** (separate PR).
5. **ADR update** and on-device tuning of the 150/250 ms pad.

Each step leaves the app shippable. Older clients and the Companion keep working throughout.
