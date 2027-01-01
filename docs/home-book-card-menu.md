# Home Book Card Menu

This document summarizes the home-screen book-card menu behavior and the related progress rules.

## Home card menu

The home shelf book cover has a lower-right quick-action button.

- On iOS it uses `@expo/ui/swift-ui` `Menu`.
- On non-iOS platforms it falls back to a React Native alert menu.
- The menu fades out and stops accepting touches as the card approaches the header, to avoid the native menu trigger getting visually stuck in the header area.
- Menu overlays are deferred until after initial Home interactions. This keeps native menu setup and shelf membership option derivation out of the first Home Shelf Display path.

## Menu actions

A row across the top of the long-press menu, each an icon above its label:

- `Fav`: filled heart when the book is a favorite
- `Read`: filled check when the book is marked read; tapping it then marks the book unread
- `Share`

Book rows in lists, search and sheets have the same row in their long-press menu. Both menus get their items from `src/components/books/book-menu-items.ts`.

Below it, as a list:

- `Play` / `Pause`
- `Play Next` and `Add to Up Next`, or `Remove from Up Next` for a book already there (`Play Next` too, unless it is first). The loaded book and finished books can't be added. From `src/player/use-up-next.ts`; Up Next is not a shelf, so it is not in the Bookshelves submenu.
- `Bookshelves` submenu
- `View Author`: opens the author's books in the same sheet as Book Details, or a submenu of names when the book has several authors. Left out in the series and filter sheets, and for imported books.
- `Hide from Continue Listening` / `Show in Continue Listening`

### Bookshelves submenu

The submenu lists Home-context Shelf Membership options and acts as a membership toggle.

- Shelves the book is already in show a check icon and remove the book when selected.
- Shelves the book is not in show an empty circle icon and add the book when selected.
- Custom shelves use `addBookToCustomShelf(...)` and `removeBookFromCustomShelf(...)`
- Playlist shelves use `addBooksToPlaylistShelfOptimistic(...)` and `removeBooksFromPlaylistShelfOptimistic(...)`

Source:
- `src/hooks/use-shelf-membership-options.ts`
- `useBookMenuShelfOptions(libraryItemId)`, shared with the other book long-press menus

Home card menu rules:
- Include all custom shelves, whether or not they are on Home.
- Include all playlist shelves that are not suppressed and not missing on the server, whether or not they are on Home.
- The book detail sheet uses `useBookShelfManagementOptions(...)` instead, which also lists suppressed playlists and marks them as removed.
- Do not call `useHomeShelves()` from the card menu path; card menus are per-book and should not derive the full Home shelf model.

## Progress behavior

### Mark as Read

`Mark as Read` confirms with the user before writing progress.

When confirmed, the app:

- sets `currentTime` to the resolved book duration
- sets `isFinished` to `true`
- updates the local React Query cache immediately
- syncs to the server when online, or queues the update for later when offline

### Mark as Unread

When a book is already marked read, `Read` has a filled check and tapping it asks to mark the book unread.

When confirmed, the app:

- sets `currentTime` to `0`
- sets `isFinished` to `false`
- updates the local React Query cache immediately
- syncs to the server when online, or queues the update for later when offline

### Continue Listening visibility

The Continue Listening visibility action is treated separately from completion.

- `Hide from Continue Listening` sets `hideFromContinueListening = true`
- `Show in Continue Listening` sets `hideFromContinueListening = false`

Both paths go through `meApi.updateProgress(...)` and patch the local cached progress state.

The menu only shows this action for books that are actual Continue Listening candidates:

- `currentTime > 0` or `progressPercent > 0`
- `isFinished === false`

Within that eligible set:

- `Hide from Continue Listening` shows when `hideFromContinueListening === false`
- `Show in Continue Listening` shows when `hideFromContinueListening === true`

## Continue Listening shelf filter

The built-in Continue Listening shelf should only contain books with real progress.

A book is eligible only when all of the following are true:

- `currentTime > 0` or `progressPercent > 0`
- `isFinished === false`
- `hideFromContinueListening === false`

This prevents zero-progress `mediaProgress` entries from appearing in the shelf detail screen.
