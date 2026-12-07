# Review — Bookmark & Clip Tape Deck Plan

Reviews [bookmark-tape-deck-implementation-plan.md](bookmark-tape-deck-implementation-plan.md) and [ADR-0047](adr/0047-unified-bookmark-sheet-with-tape-deck-loupe.md) against the current code.

Prototypes that show the suggested changes:

| Prototype | What it tests |
| --- | --- |
| [A — Two-Detent Progressive Sheet](mockups/bookmark-v2-a-progressive-sheet.html) | Quick point capture at a medium detent, playback paused only on first touch, expansion to the full loupe, fit-to-clip zoom, fine scrub by dragging away from the tape, undo |
| [B — Speech-Aware Tape](mockups/bookmark-v2-b-speech-aware-tape.html) | Transcript lane, snap targets beyond transcripts (chapters, track boundaries), whole-second rounding, the states where a capability is missing (no transcript, streamed audio, not Active Playback, export across tracks) |
| [C — List → Detail → Export lifecycle](mockups/bookmark-v2-c-list-detail-lifecycle.html) | Upgraded Bookmark List (swipe actions, range bars), saved / dirty / exported states in Detail, auto-save on export, the guard on swipe-to-dismiss, the collision prompt |

The plan is sound in direction: one sheet, direct handles, a seam for the timeline data, unit tests first. The problems below are mostly **states and conflicts the plan doesn't define yet**. If those stay undefined they show up as bugs in Phase 3–4.

---

## 1. Conflicts with existing code (fix before building)

### 1.1 Pause-on-open conflicts with Auto-Rewind
`src/player/auto-rewind.ts` rewinds by default on resume: 1s after any pause, 15s after 10 min, 30s after 60 min. The plan says closing the sheet "restores exact Listening Position" and resumes. If the sheet's pause counts as an interruption, a 12-minute trim session resumes 15s back, which contradicts "exact". If it doesn't count, the user loses the rewind they would normally get.

**Suggestion:** decide this explicitly and test it. I recommend that the sheet session **suppresses auto-rewind when the sheet stays open less than about 60s**, and otherwise applies the normal rule. Put this in `beginBookmarkSheetSession` / `endBookmarkSheetSession` and cover it with a player-service test.

### 1.2 Preview only works when the item is Active Playback
`startTemporaryPlayback` → `resolveTemporaryPlaybackAvailability` throws when the target is not the loaded item. Bookmark Detail opened from the Bookmark List of a **different** book (or an Episode that isn't loaded) therefore has no preview, no Edge Audition and no Mark In/Out. The plan mentions "when item is Active Playback" in passing but has no UI for the opposite case.

**Suggestion:** define a `previewCapability: "available" | "not-active" | "loading"` on the sheet. In `not-active`, hide the transport, keep the handles editable, and show one inline line: *"Preview needs this book playing — Play from here"*. That action is an explicit relocation. Prototype B shows this.

### 1.3 Positions are whole seconds
CONTEXT.md defines Bookmark Position and End Position as **canonical whole seconds**, and there is a one-bookmark-per-second collision rule. The plan snaps to transcript boundaries and plays 2.5s auditions at sub-second precision without saying how values round. A pause boundary at `49:12.6` that rounds to `49:13` cuts the first syllable.

**Suggestion:** add `quantizeClipRange({ start, end })` to `tape-deck-geometry.ts`. It rounds **start down** and **end up**, so speech is never cut. Show the quantized values on the handles while dragging, not the raw float. Snap targets should come with padding (`segmentStart − 0.25s`, `segmentEnd + 0.3s`) because transcript timestamps from ASR are often off by ±300–800 ms. Prototype B shows the rounding.

### 1.4 `TemporaryPlaybackSurface` has no surface for the sheet
The store currently only knows `"bookmark-list" | "clip-editor"`, and `startTemporaryPlayback` only switches in place for `bookmark-list`. Every Edge Audition on the `clip-editor` surface runs `returnFromTemporaryPlaybackSession` first, which means a seek back to the Listening Position followed by a seek forward, for each handle release.

**Suggestion:** add a `"bookmark-sheet"` surface that **switches in place** (as `bookmark-list` does) and owns one restore state for the whole sheet session. Auditions then only seek within the preview. This is also the natural place for `beginBookmarkSheetSession`. Without it, rapid handle releases will also run into the race that `clip-preview-race.test.ts` guards.

### 1.5 Reuse the scrubber you just built
`src/components/sliders/scrubber.tsx` (shipped in PR #32) already has relative drag, **Fine Scrubbing** (drag away from the track vertically to go ½ → ¼ → ⅛ speed), a value bubble, haptics and release-drift removal. The plan builds its own drag-plus-loupe bubble from scratch and adds zoom chips and ±1s/±10s nudges for precision.

**Suggestion:** extract the rate/drift logic from `scrubber.tsx` into a shared worklet hook and use it for the `[ IN` / `OUT ]` handles. Fine Scrubbing then gives sub-second precision at any zoom, so the chips become secondary. This keeps one precision gesture across the app. Prototype A shows it.

### 1.6 formSheet together with gestures and the unsaved-changes guard
Four things meet in one surface: a pan gesture inside a native formSheet, the sheet's own swipe-to-dismiss, vertical movement during Fine Scrub (which looks like a dismiss swipe), and `usePreventRemove` on a native-stack formSheet (unreliable across react-native-screens versions).

**Suggestion:** add a **Phase 0 spike** of about one day. Build an empty formSheet with a pan-plus-vertical-drag view, the keyboard, and a dirty guard, and confirm on device that (a) dragging the tape never dismisses the sheet, (b) dismissing a dirty sheet is blocked or prompts, and (c) detents behave. If (b) fails, set `gestureEnabled: false` while dirty and rely on Cancel.

---

## 2. Workflow gaps

### 2.1 The quick Point Bookmark is the most common case, and the plan makes it heavier
Opening a 0.92 sheet that pauses playback, then resuming on close, is a lot for "mark this spot". Each quick mark adds an audible stop/start (plus auto-rewind, see 1.1).

**Suggestions:**
- **Two detents** `[0.5, 0.92]`. The medium detent shows the title, a compact tape with the pin, `Point | Clip`, and **Save**. Switching to Clip, touching a handle, or dragging up opens the large detent with the full loupe and export. Prototype A shows this.
- **Pause on first touch of the tape, not on open.** Playback continues while the user reads or edits the title. The draft is fixed at `pos − 3s`, so nothing drifts that matters. Saving a point without touching the tape never interrupts audio.
- Leave the Action Bar alone as planned, but have the sheet controller accept `{ intent: "quick-save" }` so the later Catch & Stretch work can save without opening the sheet.

### 2.2 Define "anchor" for converting Point → Clip
The plan seeds `[pos − 15, pos]` on the first conversion. If the user dragged the pin first, should the clip follow the pin or the original position? It isn't specified.

**Suggestion:** keep `anchorSeconds` = the position when the sheet opened. If the pin hasn't moved, seed `[anchor − 15, anchor]`. If it has moved, seed `[pin, pin + 15]`, because the user has said "it starts here". Add a unit test for both.

### 2.3 Auto-save on export changes what Cancel means
After an export auto-saves a **new** draft, the record exists. Cancel then has to become **Done**; it must not delete the record or ask about discarding. Later edits compare against the auto-saved snapshot. The plan says the sheet "promotes to the new bookmarkId" but doesn't cover the button label, the dirty baseline, or the case where the user only wanted to share and not keep a bookmark.

**Suggestion:** write a small pure state machine in Phase 1: `draft(new) → saved(clean) ⇄ saved(dirty) → exporting → saved(clean)`. Header buttons come from that state: `Cancel/Save` → `Done` → `Revert/Save`. Show a one-time toast after the first auto-save: *"Saved to bookmarks so it can be shared · Undo"*. Prototype C walks through every transition.

### 2.4 The smart title shouldn't change while the user is reading it
"Tracks range changes until user edits" means the title moves on every drag frame, which causes layout jitter and extra reflow.

**Suggestions:**
- Recompute only when a handle is released, with a short cross-fade.
- For a transcript, use the **sentence that contains the start**, trimmed to whole words, not the first 6–7 words of the range. A range often starts mid-sentence, giving titles like "and then he said that the…".
- Show a small ✦ marker while the title is auto, so users know it will change. Typing removes the marker.

### 2.5 Edge Audition on every release is noisy
Releasing a handle five times while adjusting plays five overlapping clips, possibly through the phone speaker in a quiet room.

**Suggestions:** wait for about 350 ms of no handle activity before auditioning. Replace an audition that's already running instead of queueing a second one. Add an **Audition on release** toggle next to Pause Snap and remember the choice. The IN audition should play `[start, start + 2.5]` and the OUT audition `[end − 2.5, end]`, which is what the plan has. Also show a moving playhead during either one, so the audio and the tape stay visually in sync.

### 2.6 Too many controls for a 375pt-wide sheet
In one screen: segmented mode, snap toggle, 5 zoom chips, pinch, LCD with tappable nudge drawers, overview rail, tape, Mark In / Play / Mark Out, note, two share buttons, title, Save. That fails the one-handed test.

**Suggestions:**
- **Fit-to-clip zoom by default:** after each release, the window animates to `clip × 1.6`, snapped to a preset. Replace the five chips with one zoom readout pill (`1m ▾`) that opens the presets. Keep pinch.
- Make Fine Scrubbing (1.5) the main precision tool. Keep ±1s nudges for accessibility (2.8), opened from the readout.
- Put Note and Export below the fold of the large detent.

### 2.7 Snap targets shouldn't depend on transcripts alone
v1 Pause Snap only works when a Book Transcript covers the window, which excludes most books, all Episodes and all streamed audio.

**Suggestion:** in v1, snap to **chapter boundaries** for every item, and to **track/file boundaries** for downloaded multi-file books. Track boundaries are the real reason an export is unavailable for a cross-track clip, so showing them on the tape explains the disabled Share button before the user taps it. Rename the toggle from "Pause Snap" to **Snap** and list the target types in the UI.

### 2.8 Accessibility is missing from the plan
Handles need `accessibilityRole="adjustable"` with increment/decrement actions (1s, or 10s with a rotor), a label like "Clip start, 49 minutes 12 seconds", and an announcement after release. Auto-scroll and the auto-zoom animation should respect Reduce Motion. The handle colours (accent vs amber) also need a shape difference, `[` vs `]`, for colour-blind users. The plan already has that, so keep it.

### 2.9 No undo inside the sheet
A mis-drag on a 1-hour clip at `60m` zoom is expensive to fix.

**Suggestion:** keep a short in-memory history of range snapshots (one per release) with an undo arrow next to the readout. In Detail, add **Revert to saved**. It's cheap and fits the draft model.

### 2.10 Bookmark List interactions
`•••` is fine, but iOS users expect **swipe actions**: swipe left for Delete, swipe right for Move Progress Here. Long-press could show a preview context menu. Each Clip row should show a **mini range bar** (its position in the book) so long lists can be scanned. Prototype C shows all three.

---

## 3. Plan and sequencing changes

1. **Phase 0 (new):** formSheet + gesture + dirty-guard spike (1.6), and the auto-rewind decision (1.1).
2. **Phase 1, additions:** `quantizeClipRange` (1.3), anchor rules (2.2), the sheet lifecycle state machine (2.3), the preview/audition state machine (`idle | scrubbing | previewing | auditioning | exporting`) with debounce rules (2.5), and snap-target merging across transcript, chapter and track sources (2.7).
3. **Phase 2:** add the `bookmark-sheet` temporary-playback surface that switches in place (1.4) before writing `playClipEdgeAudition`.
4. **Phase 3:** extract the scrubber's Fine Scrub worklet (1.5) and build the loupe on top of it. Build the medium-detent layout first; it alone covers about 80% of uses.
5. **Phase 4:** dead-code removal goes into its **own commit after** the new sheet has run for a build, so the old editor can be restored quickly.
6. **Verification, additions:** auto-rewind after short and long sessions; a non-active-book Detail with no transcript; streamed Episode Detail; a cross-track clip with the track boundary visible; VoiceOver adjustment of both handles; Reduce Motion; a sheet swipe during Fine Scrub; Cancel → Done after an export.
7. **Unspecified:** what happens to the sheet if playback ends, the user is switched (account switching), or a download finishes or is deleted while the sheet is open? Export availability is recomputed "debounced during drags", but the plan doesn't say what triggers a recompute on external events. Subscribe to download-store changes as well.

## 4. Smaller notes

- `computeInitialTrimWindow` "fits an existing clip with ~25% padding". For a 1-hour clip that's 75 min, larger than the 60m maximum zoom. Clamp it, and let the Overview Rail cover the remainder.
- Edge auto-scroll uses a 12% edge zone. Make the speed grow with how far into the zone the finger is (proportional, not constant), and cap it at about 1 window width per second.
- Transcript queries during a pan: fetch the window ± one window and cache by window bucket now, not only in Phase 6.
- The default `{Chapter} · {time}` title should use chapter-relative time (`Ch 12 · 4:31`). Absolute time in a 30-hour book isn't meaningful to people.
- The `Share Text` button should explain *why* it's disabled (no transcript covers this range) in the same way the ADR-0002 states do for audio.
