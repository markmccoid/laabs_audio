import { BookAddBookmarkDraftProvider } from "@/components/bookComponents/book-addbookmark-draft-context";
import { Slot } from "expo-router";

// One screen, no inner stack: the sheet itself is the root route, so its
// unsaved-changes guard sees the swipe-to-dismiss.
const BookBookmarkDetailLayout = () => (
  <BookAddBookmarkDraftProvider>
    <Slot />
  </BookAddBookmarkDraftProvider>
);

export default BookBookmarkDetailLayout;
