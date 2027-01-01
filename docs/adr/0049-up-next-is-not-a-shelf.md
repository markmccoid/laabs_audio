---
status: accepted
---

# Up Next is not a shelf

Up Next is the list of Audiobooks a listener picked to hear after the current one. An ordered
Playlist Shelf could have done the job, but a shelf keeps its books until the user moves them, while
Up Next is used up: finishing a book removes it. As a shelf it would also need exceptions in Home
order, Shelf Membership menus and playlist sync.

- It has its own store (`src/player/up-next-store.ts`) and sheet, and never appears among shelves.
- It is kept on the device, one list per User Session and Library. Syncing it would need an
  Audiobookshelf playlist, which every client would show as one.
- Only the listener fills it. The app does not guess the next book from a series or a shelf.
- A book stays until it is finished, not until it is started. Listeners move between books, and an
  accidental tap must not cost a book its place. The loaded book is hidden from the list and shown
  again, in the same place, when another book is loaded.
- A book can end with only the car connected, so the removal is a store subscription started with the
  player (`src/player/up-next-runtime.ts`), not a component.
