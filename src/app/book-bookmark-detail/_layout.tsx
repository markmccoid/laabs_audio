import { BookmarkSheetDraftProvider } from "@/components/bookComponents/book-addbookmark-draft-context";
import { PlayerSheetTheme } from "@/components/main-player/player-sheet-theme";
import { Slot } from "expo-router";

// One screen, no inner stack: the sheet itself is the root route, so its
// unsaved-changes guard sees the swipe-to-dismiss.
const BookBookmarkDetailLayout = () => (
  <PlayerSheetTheme>
    <BookmarkSheetDraftProvider>
      <Slot />
    </BookmarkSheetDraftProvider>
  </PlayerSheetTheme>
);

export default BookBookmarkDetailLayout;
