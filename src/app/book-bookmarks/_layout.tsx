import { PlayerSheetTheme } from "@/components/main-player/player-sheet-theme";
import { Stack } from "expo-router";

const BookBookmarksLayout = () => {
  return (
    <PlayerSheetTheme>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="index" />
      </Stack>
    </PlayerSheetTheme>
  );
};

export default BookBookmarksLayout;
