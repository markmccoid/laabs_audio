import { BookDetailSheetTheme } from "@/components/bookComponents/book-detail-sheet-theme";
import { BookBookshelvesSheet } from "@/components/bookComponents/book-bookshelves-sheet";

const BookBookshelvesRoute = () => {
  return (
    <BookDetailSheetTheme nativeHeader>
      <BookBookshelvesSheet />
    </BookDetailSheetTheme>
  );
};

export default BookBookshelvesRoute;
