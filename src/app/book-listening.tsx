import { BookDetailSheetTheme } from "@/components/bookComponents/book-detail-sheet-theme";
import { BookListeningSheet } from "@/components/listening-stats/book-listening-sheet";

const BookListeningRoute = () => (
  <BookDetailSheetTheme nativeHeader>
    <BookListeningSheet />
  </BookDetailSheetTheme>
);

export default BookListeningRoute;
