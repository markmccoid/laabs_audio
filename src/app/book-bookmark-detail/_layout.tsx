import { BookDetailSheetTheme } from "@/components/bookComponents/book-detail-sheet-theme";
import { BookmarkSheetDraftProvider } from "@/components/bookComponents/book-addbookmark-draft-context";
import { PlayerSheetTheme } from "@/components/main-player/player-sheet-theme";
import { Slot } from "expo-router";

// One screen, no inner stack: the sheet itself is the root route, so its
// unsaved-changes guard sees the swipe-to-dismiss.
const BookBookmarkDetailLayout = () => (
  <BookDetailSheetTheme>
    <PlayerSheetTheme>
      <BookmarkSheetDraftProvider>
        <Slot />
      </BookmarkSheetDraftProvider>
    </PlayerSheetTheme>
  </BookDetailSheetTheme>
);

export default BookBookmarkDetailLayout;
