import { BookDetailSheetTheme } from "@/components/bookComponents/book-detail-sheet-theme";
import { BookDownloadsSheet } from "@/components/bookComponents/book-downloads-sheet";

const BookDownloadsRoute = () => {
  return (
    <BookDetailSheetTheme>
      <BookDownloadsSheet />
    </BookDetailSheetTheme>
  );
};

export default BookDownloadsRoute;
