import { BookDetailSheetTheme } from "@/components/bookComponents/book-detail-sheet-theme";
import { BookTranscribeSheet } from "@/components/bookComponents/book-transcribe-sheet";

const BookTranscribeRoute = () => {
  return (
    <BookDetailSheetTheme>
      <BookTranscribeSheet />
    </BookDetailSheetTheme>
  );
};

export default BookTranscribeRoute;
