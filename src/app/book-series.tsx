import { BookDetailSheetTheme } from "@/components/bookComponents/book-detail-sheet-theme";
import { BookSeriesSheet } from "@/components/bookComponents/book-series-sheet";

const BookSeriesRoute = () => {
  return (
    <BookDetailSheetTheme nativeHeader>
      <BookSeriesSheet />
    </BookDetailSheetTheme>
  );
};

export default BookSeriesRoute;
