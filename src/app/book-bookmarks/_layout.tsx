import { BookDetailSheetTheme } from "@/components/bookComponents/book-detail-sheet-theme";
import { PlayerSheetTheme } from "@/components/main-player/player-sheet-theme";
import { Stack } from "expo-router";

const BookBookmarksLayout = () => {
  return (
    <BookDetailSheetTheme>
      <PlayerSheetTheme>
        <Stack screenOptions={{ headerShown: false }}>
          <Stack.Screen name="index" />
        </Stack>
      </PlayerSheetTheme>
    </BookDetailSheetTheme>
  );
};

export default BookBookmarksLayout;
