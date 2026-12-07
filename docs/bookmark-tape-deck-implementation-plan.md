# Bookmark & Clip Workflow Redesign — Two-Detent Bookmark Sheet Plan

**Branch:** `feature/bookmark-sheet-two-detent` (supersedes `feature/bookmark-tape-deck-workflow`)
**ADR:** [ADR-0047](adr/0047-unified-bookmark-sheet-with-tape-deck-loupe.md)
**Review that revised this plan:** [bookmark-tape-deck-plan-review.md](bookmark-tape-deck-plan-review.md)
**Chosen reference prototype:** [bookmark-v2-a-progressive-sheet.html](mockups/bookmark-v2-a-progressive-sheet.html) — two-detent progressive sheet
**Ideas held for later phases:** [bookmark-v2-b-speech-aware-tape.html](mockups/bookmark-v2-b-speech-aware-tape.html) (transcript lane, snap targets), [bookmark-v2-c-list-detail-lifecycle.html](mockups/bookmark-v2-c-list-detail-lifecycle.html) (list rows, swipe actions)

## Goal

Replace the two-screen bookmark/clip flow (locked `fullScreenModal` + title-before-trim gate + 12-nudge-button `BookmarkClipEditor`) with one **Bookmark Sheet** that has two detents:

- **Medium detent — the quick path.** Opens over the Main Player, **pauses playback**, pre-fills the title, drops the pin 3s before "now", and saves in one tap.
- **Large detent — the deep path.** Drag up (or keep scrolling) for the full editor: the **Tape** (zoomable **Trim Window** with IN/OUT brackets or a pin), transport with **Mark In · Reset · Play · Last 5s · Mark Out**, a red playhead with a draggable dot, zoom presets + **Fit**, **Local Note**, and **Share Audio / Share Text** for clips.

The same sheet serves Add and Detail, for Audiobooks, **Imported Audiobooks** and Read-Along **Clip Selections**; **Episodes** move onto it next (Phase 4b).

---

## Decisions From The Review (supersede the original locks where they conflict)

| # | Area | Decision | Why |
| --- | --- | --- | --- |
| R1 | **Playback handoff** | *(Revised after first device test.)* Opening the sheet **pauses Active Playback** (`playerService.pauseForBookmarkSheet`). Previews then use the paused engine. On close, the **Listening Position** is restored and, if audio was playing at open, playback resumes. | Keeping audio running until the first preview was confusing in practice: you couldn't tell where you were when you went to preview. |
| R2 | **Auto-Rewind conflict** | The sheet's pause consumes the **Listening Interruption** it would record. On resume: visit **< 60s → no rewind**; **≥ 60s → record the interruption at the open time and let the listener's Auto-Rewind rules apply**. (`resolveSheetResume`, `playerService.resumeAfterBookmarkSheet`.) | "Restore the exact position" and "rewind after a pause" were both locked; this makes both true. |
| R3 | **Preview needs Active Playback** | When the item isn't Active Playback, the Tape still edits and saves; Play / Stop / Last 5s / Mark In / Mark Out are disabled with the reason *"Previews need this book playing. You can still edit and save."* | `startTemporaryPlayback` throws otherwise; the plan had no UI for it. |
| R4 | **Whole-second storage** | The Tape moves in fractional seconds; on release `quantizeClipRange` **floors the start and ceils the end** (min 5s, max 3600s). Pins round. | Positions are canonical whole seconds; rounding must never cut a syllable. |
| R5 | **Preview surface** | New temporary-playback surface **`bookmark-sheet`** that switches previews **in place** (like `bookmark-list`), via `playerService.playBookmarkSheetPreview`. An ended preview's track index is taken from the restored engine. | The `clip-editor` surface hopped back to the Listening Position between every audition. |
| R6 | **Fine Scrubbing** | Handles reuse the Chapter Scrubber's rule: drag the finger away from the tape → ½, ¼, ⅛ speed (50/100/150pt). No ±1s/±10s nudge drawer by default — tap an IN/OUT readout to reveal −10 / −1 / +1 / +10. | One precision model across the app; fewer always-visible buttons. |
| R7 | **Point → Clip seed** | Pin untouched → clip is the **last 15s heard** `[anchor−15, anchor]`. Pin moved (or a saved point) → `[pin, pin+15]`. | The original rule ignored a moved pin. |
| R8 | **Lifecycle** | `new` (Cancel / Save) · `clean` (Done) · `dirty` (Revert / Save, swipe-dismiss guard: Save / Discard / Keep Editing) · `busy`. A new draft is guarded only after the user changed something. | Defines what Cancel means after an auto-saved export. |
| R9 | **Smart title** | Suggested title (✦ AUTO) = first 7 words of transcript text at the start, else `{Chapter} · {time}`, else `Bookmark/Clip · {time}`. Recomputed **only on release / mark / mode switch**, never mid-drag; any typing locks it. | Titles flickering during drags was distracting. |
| R10 | **No Edge Audition; Last 5s + Stop instead** | *(Revised after first device test.)* Releasing a handle plays nothing. **Last 5s** previews the clip's tail; **Reset** (⏮) returns the playhead to the clip start (or the pin) — restarting the preview from there if it is playing, otherwise ending it so the next Play starts from the top. | Automatic auditions were less useful than hearing the ending on demand and having a reliable "back to the start". |
| R14 | **Draggable playhead** | *(Added after first device test.)* The red playhead rises above the track into the ruler and ends in a dot. Dragging the dot moves it (with Fine Scrubbing and edge auto-scroll); releasing while previewing keeps listening from there. Tapping the track still places it. Its position is always shown in a live red readout above the Tape (PLAYHEAD / PLAYING), red tuned per theme (`#c62828` light, `#ff6b5e` dark); no bubble while dragging it. | Direct control over where Play and Mark In/Out act, and you always know where that is. |
| R13 | **No Overview Rail** | *(Revised after first device test.)* The whole-book rail above the Tape is removed; zoom chips, **Fit** and panning the Tape cover navigation. | It added confusion without helping. |
| R11 | **Snap targets** | v1 snaps to **chapter boundaries** for every book (zoom-scaled radius `clamp(span×0.025, 0.5, 4)`, medium haptic). Transcript sentences and track boundaries join in Phase 2. | Snapping shouldn't require a transcript. |
| R12 | **Navigation** | `book-addbookmark` / `book-bookmark-detail` are `formSheet` with detents **[0.62, 0.95]**; a Read-Along clip opens at the large detent. The inner Stacks became `Slot`s and the two `clip-editor` routes were deleted. Every close (header or the dismiss prompt's Save/Discard) lifts the guard, then calls `router.back()` two frames later — re-dispatching the blocked action re-triggered the prompt. | One sheet; the dismiss guard sees the native swipe. |

---

## Original Locked Product Decisions (from `/grill-with-docs`) — see R1–R12 above for what changed

| Area | Decision |
| --- | --- |
| **Clip Range bounds** | `5s` min, `3600s` (1 hour) max (unchanged from `clip-timing.ts`). |
| **Enlarging & navigating** | Zoomable/pannable **Trim Window** (`15s` · `1m` · `5m` · `15m` · `60m` + pinch), drag-to-edge auto-scroll, thin **Overview Rail** above the tape, live **`[ Mark In` / `Mark Out ]`**, plus compact `±1s / ±10s` nudges when tapping the `IN` or `OUT` readout. |
| **Surface structure** | Single unified **Bookmark Sheet** (`formSheet`) for both Add and Detail across Books & Episodes; removes all 4 `/clip-editor` sub-routes. |
| **Default Bookmark Title** | Pre-filled smart default (transcript opening ~6–7 words when covered, else `{Chapter or Episode} · {time}`), no `autoFocus` keyboard on open, tracks range changes until user edits, non-empty validation kept. |
| **Initial lookback & audition** | Fresh **Point Bookmark** at `max(0, pos - 3s)`; converting fresh point to clip seeds `[max(0, pos - 15s), max(5, pos)]`. Releasing `[ IN` or `OUT ]` plays automatic ~2.5s **Edge Audition** when item is **Active Playback**. |
| **Playback handoff** | Opening the sheet pauses **Active Playback** (freezing **Listening Position**); all in-sheet listening uses protected temporary preview; closing restores exact **Listening Position** + pre-open playing/paused state. |
| **Clip Export & Transcription** | Live directly on the unified sheet in Clip mode (new & edited); tapping **Share Audio** or **Share Text** auto-saves valid pending edits first (keeping 1-per-second collision confirmation), keeps the sheet open after sharing, and retains ADR-0002's visible disabled states. |
| **Scope boundary** | Includes upgraded **Bookmark List** (direct tap-to-edit, Point vs Clip distinction, visible `•••` menu for Move Progress/Delete, header `+` button). Leaves **Main Player Action Bar** untouched for the subsequent Catch & Stretch milestone. |

---

## Implementation Phases (revised order)

Status key: ✅ done on `feature/bookmark-sheet-two-detent` · ⏳ next · 🔜 later

### Phase 0 — Spike the sheet on device ⏳ (folded into first device test)
Prove on a real iPhone that a `formSheet` with two detents, the Tape's pan (`activeOffsetX ±4`, `failOffsetY ±14`), vertical Fine Scrubbing, and `usePreventRemove` all coexist: the sheet must not steal a handle drag, and the swipe-dismiss guard must fire. The implementation below is built to this shape; the first manual test is the spike.

### Phase 1 — Pure model, unit-tested ✅
`src/bookmarks/bookmark-sheet-model.ts` (+ 23 tests): seeds (R7), `clampClipRange` / `resolveEdgeBounds`, `quantizeClipRange` (R4), Trim Window (`resolveInitialWindow`, `fitWindowToRange`, `zoomWindowAround`, `clampWindowStart`, `resolveTickSteps`), `resolveEdgeAutoScroll` (12% zones), `resolveFineScrubRate` (R6), `snapToNearestBoundary` (R11), `resolvePreviewTailRange` (R10), `resolveBookmarkSheetLifecycle` (R8), `resolveSheetResume` (R2), `resolveDefaultBookmarkTitle` (R9). UI-thread helpers are worklets.

*Deferred from the original Phase 1:* the `TimelineSource` seam (`visualKind: ruler | transcript | waveform`) — v1 renders the ruler + chapter marks directly; the seam is introduced with the transcript lane in Phase 2 so it is shaped by a real second source.

### Phase 2a — Player handoff ✅
- `bookmark-sheet` surface, in-place switching, `playBookmarkSheetPreview` (point = open-ended, clip = bounded) (R5).
- `pauseForBookmarkSheet(libraryItemId)`: pause if this book is playing and consume the interruption the pause recorded (R1, R2).
- `resumeAfterBookmarkSheet({ applyAutoRewind, takenOverAtMs })`: restore, optionally record the interruption at the open time, clear the post-preview status guard, `requestPlay()` (R1, R2).

### Phase 3 — Two-detent sheet UI ✅
- `src/components/bookmarks/bookmark-tape.tsx`: the Tape. One pan gesture hit-tests the brackets/pin (26pt) and otherwise pans the window; a competing tap places the playhead. Ticks, labels, clip fill, handles, listening marker and playhead all run on the UI thread; React hears whole-second changes and the release. Edge auto-scroll via a frame callback, only in the direction the finger last moved and after 8pt of travel.
- `src/components/bookmarks/bookmark-sheet-view.tsx`: header driven by lifecycle, title with ✦ AUTO, Point/Clip segmented control + chapter label, IN · length · OUT readouts (tap for nudges), Tape, transport (**Pin Here · Reset · Play · Make Clip** for points, **Mark In · Reset · Play · Last 5s · Mark Out** for clips), zoom chips + Fit; below the fold: Local Note, Share Audio / Share Text.
- Theme-aware throughout (fixes the hard-coded `#FFFFFF` field background).

### Phase 4a — Book controllers & routes ✅
- `src/components/bookComponents/book-bookmark-sheet.tsx` is the single controller for add + detail. `book-addbookmark-sheet.tsx` / `book-bookmark-detail-sheet.tsx` are thin wrappers.
- Auto-save on export: a new or dirty clip is saved first (with the 1-per-second **Replace** prompt), toast *"Saved to Bookmarks so it can be shared"*, the sheet stays open and becomes `clean` (a new draft adopts the saved record's id).
- Export availability is computed live against the current draft range (transcript coverage debounced 300ms).
- Draft provider: fresh pin = `pos − 3s`; remembers `anchorSeconds` for R7.

### Phase 4b — Episodes onto the same sheet ⏳
`episode-bookmark-editor-screen.tsx` still uses `BookmarkEditorView` + `BookmarkClipEditor`. Move it onto `BookmarkSheetView` with an episode controller (preview `episodeId`, `resolveEpisodeClipExportSourcePlan`, episode store save), switch `episode-addbookmark` / `episode-bookmark-detail` to the same detents, delete the episode `clip-editor` routes, then delete `bookmark-editor-view.tsx`, `bookmark-clip-editor.tsx` (+ test), `clip-editor-timing-control-group.tsx`, `clip-range-editor.tsx`, `clip-range-scrubber.tsx`, `clip-trim-window-slider.tsx`, `use-clip-range-draft.ts`, `episode-bookmark-clip-editor-screen.tsx`.

### Phase 2b — Speech-aware tape 🔜
Introduce `TimelineSource`; transcript speech blocks on the Tape; sentence snap targets with padding (−0.25s start / +0.3s end) for transcript drift; tap a sentence to set the clip, tap another to extend (prototype B); track-boundary snap targets for downloaded multi-file books, and a one-tap fix when a clip crosses a track and can't be exported.

### Phase 5 — Upgraded Bookmark List 🔜
Header `+`, row tap opens the sheet, point vs clip icons, duration pill + mini range bar, visible `•••` (Move Progress Here with 15s Undo, Delete with confirm), swipe actions (prototype C).

### Phase 6 — Native RMS waveforms & silence Pause Snap 🔜
Unchanged from the original plan: `AVAssetReader` RMS peaks per Trim Window, silence valleys as snap targets, LRU peak cache, `visualKind: "waveform"` for local audio; streamed audio keeps the ruler.

### Also open
- **Accessibility pass:** VoiceOver adjustable actions on the handles (increment/decrement by 1s), Reduce Motion for window animations.
- **Undo** within a session (beyond Revert).
- **Pinch to zoom** on the Tape (chips + Fit ship first).

---

## Verification Plan

- **Unit tests (Jest):** ✅ `bookmark-sheet-model.test.ts` (seeds, clamps, quantize, windows, ticks, auto-scroll, fine scrub, snapping, last-5s range, lifecycle, resume, titles). Full suite green. ⏳ player-service tests for `pauseForBookmarkSheet` / `resumeAfterBookmarkSheet` (short vs long visit) and in-place `bookmark-sheet` switching after an ended preview on a multi-track book.
- **Typecheck:** no new `tsc` errors (the existing errors on `master` are unrelated).
- **Manual iOS checklist (first device run = Phase 0 spike):**
  1. Playing a book → Add Bookmark: sheet opens at medium and **playback pauses**; title pre-filled (✦ AUTO), pin ≈3s back → **Save** → closes and playback resumes where it was.
  2. Point → **Clip** without touching the pin → clip is the last 15s heard. Releasing a handle plays nothing.
  3. Drag a handle and move the finger up ~60/110/160pt → bubble shows Half / Quarter / Fine.
  4. Hold a handle near the tape edge → window scrolls with it.
  5. **Play** a clip, then **Reset** → it restarts from the IN bracket; Reset while paused moves the playhead to IN. **Last 5s** plays the tail.
  5b. Drag the playhead's dot (above the track) → bubble shows the time; release while previewing → listening continues from there. Tapping the track still moves it.
  6. Tap the tape while previewing → listening jumps there; **Mark In / Mark Out** set the edges at the playhead.
  7. Close after a short visit → resumes exactly where you were; after >60s (with Auto-Rewind on) → resumes with your rule's rewind.
  8. Edit a saved clip → header shows **Revert / Save**; swipe down → Save / Discard / Keep Editing; **Discard closes the sheet**, Save saves and closes.
  9. **Share Audio** on a brand-new clip → saved first (toast), share sheet opens, sheet stays open and shows **Done**.
  10. Move a start onto an existing bookmark's second → **Replace** prompt on Save and on Share.
  11. Open Bookmark Detail for a book that isn't playing → editing works, preview controls disabled with the reason.
  12. Read-Along selection → **Save Clip** → opens at the large detent in Clip mode with a transcript title.
  13. Dark mode contrast; chapter marks dashed on the tape; snapping to a chapter start gives a haptic.
- **Changelog:** update `NEW_FEATURES.md` when the branch merges.
