import { BookmarkSheetDraftProvider } from "@/components/bookComponents/book-addbookmark-draft-context";
import { BookAddBookmarkSheet } from "@/components/bookComponents/book-addbookmark-sheet";
import { PlayerSheetTheme } from "@/components/main-player/player-sheet-theme";

// A single-file route, not a folder with a layout: expo-router gives query params
// only to the leaf route, and both the draft provider (Read-Along's
// `clipStartSeconds`/`clipEndSeconds` seed a clip) and the root Stack's detent
// choice need to see them on this route.
const BookAddBookmarkRoute = () => (
  <PlayerSheetTheme>
    <BookmarkSheetDraftProvider>
      <BookAddBookmarkSheet />
    </BookmarkSheetDraftProvider>
  </PlayerSheetTheme>
);

export default BookAddBookmarkRoute;
