import { BookDetailSheetTheme } from "@/components/bookComponents/book-detail-sheet-theme";
import { BookFilterResultsSheet } from "@/components/bookComponents/book-filter-results-sheet";

const BookFilterResultsRoute = () => {
  return (
    <BookDetailSheetTheme>
      <BookFilterResultsSheet />
    </BookDetailSheetTheme>
  );
};

export default BookFilterResultsRoute;
