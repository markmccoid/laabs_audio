# Up Next: implementation plan

Status: phase 1 built 2026-12-31. Phases 2 to 4 not started.
Mockup: [mockups/up-next-player.html](./mockups/up-next-player.html) ("Author row" position).

Up Next is a list of Audiobooks the listener has chosen to hear after the current one, in their
order. Today a book that ends is marked finished and playback stops.

## Agreed

- **The listener chooses what is next.** The app never guesses from a series or shelf. With nothing
  in Up Next, a book ending behaves exactly as it does today.
- **Up Next is not a shelf.** It has its own store and screen. It never appears in Home Shelf
  Display, Shelf Membership options, or playlist sync.
- **On the player it is a pill in the author row**, so the cover keeps its full width.
- A book leaves the list when it is finished, not when it is started. While it is loaded in the
  player it is hidden from the list, and it is back in its place when another book is loaded.
- At the end of a book the app asks by default; playing the next one automatically is a setting.
- A sleep timer always prevents automatic play.
- The list stays on the device.

## Scope of version 1

In: audiobooks, including Imported Audiobooks; the player pill; the sheet; a Home toolbar button;
adding from long-press menus, book details, a series and a shelf; the end-of-book behavior.

Out: podcast Episodes, a CarPlay list, syncing between devices, notifications, a mini player shortcut.

## Name

Use **Up Next** in the UI, and `upNext` in code. `playbackStore.queue` already means the audio files
of the loaded book, and `downloadQueueStore` is the download queue, so avoid a bare `queue`. Add the
term to `CONTEXT.md` in phase 1. CarPlay's system "Up Next" button opens Chapters; that stays.

## Design

### Store: `src/player/up-next-store.ts`

A persisted vanilla Zustand store on `mmkvStorage`, following `download-queue-store.ts`. It must be
readable without React, because a CarPlay launch never mounts the phone UI.

```ts
type UpNextItem = { libraryItemId: string; title: string | null; author: string | null; addedAt: number };
type UpNextState = {
  itemsByScope: Record<string, UpNextItem[]>;
  /** Phase 2: a book ended and the listener has not answered yet. */
  pendingPrompt: { scopeKey: string; finishedLibraryItemId: string } | null;
};
// actions: playNext, addToEnd, remove, removeFromAllScopes, reorder, clear
// later: setPendingPrompt (phase 2), addMany (phase 3)
```

- Scope by `selectHomeShelfScopeKey` (sign-in and library, or local when signed out). Switching
  account or library shows that scope's own list.
- A book appears once. "Play Next" on a queued book moves it to the top; "Add to Up Next" on one
  leaves it where it is.
- Title and author are saved so rows still read correctly offline. Covers use the cached summary.
- Finished books are not offered for adding, since resuming one starts at its end. Marking a queued
  book read removes it.

### End of a book: `src/player/up-next-runtime.ts`

`handleTrackEnded` calls `finishActiveBook` when the last file ends. Only that **natural end**
triggers Up Next. `finishActiveBook` also runs for "mark as read" and for skipping past the last
file, so the hook must not go inside it.

1. Read the sleep timer state before finishing.
2. Let `finishActiveBook` commit finished progress as it does now.
3. If the listener started something else meanwhile (`playbackActionEpoch` changed), do nothing.
4. Nothing in this scope's list: stop, as today.
5. Setting is "Play next" and no sleep timer applies: start the top book with
   `playerService.requestStart`. It keeps its place until it is finished.
6. Otherwise: save `pendingPrompt`.

If the start fails, the book stays at the top and the normal playback error shows. The app does not
skip ahead to another book.

Built in phase 1: whenever the player reports a book in the list as ended, on any surface, it leaves
the list. So by step 4 the finished book is already gone.

Previewing a bookmark clip near the end of a book never triggers any of this; the existing temporary
playback branch returns first.

**Sleep timer race.** An "end of chapter" timer on the last chapter fires at almost the same moment
as the end of the book, and `sleep-timer-runtime.ts` clears the timer before it pauses. Checking only
`activeTimer` could therefore start the next book on someone asleep. The sleep runtime must also
record which book it just put to sleep, and step 1 must check that too.

### The question

A small coordinator in the phone UI shows `pendingPrompt` as an alert when the app is in front:
"Up Next: *Title*", with **Play** and **Not Now**. Not Now leaves the list unchanged. Starting any
book clears the prompt.

The app has no notifications. With the phone locked, "Ask" means playback stops in silence and the
question waits until the app is opened. In the car the same applies. The setting's description must
say so, because "Play next" is the hands-free choice.

### Player pill

In `main-player-screen.tsx`, in the author row, before the sleep timer pill and in the same style:
32 pt high, `controlStrong` fill, icon plus "Up Next 4".

- Hidden when the list is empty and during Episode playback.
- The author name truncates first; neither pill shrinks.
- Accessibility label names the next book and the count, since the pill does not show the title.
- Opens `/up-next`.

### Sheet: route `up-next`

- Now playing at the top, then the list. Now playing is left out once its book has ended, although the
  player still holds that book. Header has Clear, with a confirmation.
- Drag handle to reorder, using `react-native-sortables` as the bookshelf settings do.
- Swipe left to remove. VoiceOver gets Move Up, Move Down and Remove actions.
- Tapping a row, or Now playing, opens book details inside the sheet, which has its own stack, so Back
  returns to the list. Each row has its own Play button.
- Books opened from that page stay in the sheet too: `BookDetailRouteSource` has an `up-next` value.
  Cover zooms are off there, because they hide the whole sheet while they run.
- If playback started there should open the player, the sheet closes first (`use-open-player.ts`).
- A book that cannot play now (offline and not downloaded) says so in its row.
- Over the player it uses the player's colors; from Home, the app theme.

Register it in every place that lists sheets: the root stack in `_layout.tsx`,
`authenticated-route-state.ts`, `player-sheet-origin.ts`, `PLAYER_VISIBLE_PATHS`, and
`RESERVED_ROOT_SEGMENTS` in `book-links.ts`. Missing the last would treat `/up-next` as a book id.

### Other ways in

- **Home toolbar:** a button on the right, shown only when the list has books.
- **Long-press menus:** "Play Next" and "Add to Up Next", or "Remove from Up Next", as their own
  items outside the Bookshelves submenu. Add the action ids in `book-action-types.ts` and resolve
  them in `book-action-controller.ts`; Home covers and book rows then both get them.
- **Book details:** the same actions, in the "..." menu. Imported Audiobooks have them as buttons.
- The loaded book is not offered for adding.
- **Series and shelf screens:** "Add to Up Next" copies their unfinished books, in the order shown.
  It is a copy: later changes to the series or shelf do not change Up Next.

### Setting

Settings > Playback, "When a book ends": **Ask about the next book** (default) or **Play the next
book**. Stored in `settings-store.ts`.

## Phases

Each phase can ship on its own.

1. **List and pill.** Store, sheet, pill, Home button, long-press and book details actions, removal
   when finished. Useful alone: the listener opens the sheet and plays the next book.
2. **End of book.** Sleep timer record, the question, the setting, automatic play.
3. **Fill from a series or shelf.**
4. **Later, if wanted:** podcast Episodes, then a CarPlay list.

## Main risk: starting the next book on a locked phone

Finishing a book unloads the audio engine before the next one loads. During that gap nothing is
playing, so iOS may suspend the app, and a streamed book needs the network first. `finishActiveBook`
also waits for a server sync before it returns, which lengthens the gap.

Prove this at the start of phase 2, on a physical iPhone, before building the setting: locked phone,
downloaded to downloaded, then downloaded to streamed on a slow connection. If iOS suspends the app,
hold a native background task across the gap (`AudioPro.swift` already does this for rebuffering) and
start the next book without waiting for the sync, while still guaranteeing the finished progress is
saved.

## Tests

- Store: ordering, duplicates, scope separation, restoring damaged data.
- Natural end starts or asks; mark as read, skip past the end, and clip previews do neither.
- Every sleep timer mode blocks automatic play, including end of chapter on the last chapter.
- Starting a book, or failing to, keeps its place. Finishing it on any surface removes it.
- The finished book is saved as finished even when the next one starts at once.
- On screen: the pill with a long author name and the sleep timer pill, large text, a small iPhone,
  and the cover width staying the same with and without the pill.

## Documents to update while building

Done in phase 1: `CONTEXT.md` (the term), `home-book-card-menu.md`, and
[ADR-0049](./adr/0049-up-next-is-not-a-shelf.md). Phase 2: `audioPlayerFlow.md` and `sleep-timer.md`.
