import { PlayerSheetTheme } from "@/components/main-player/player-sheet-theme";
import { Stack } from "expo-router";

export default function EpisodeBookmarksLayout() {
  return (
    <PlayerSheetTheme>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="index" />
      </Stack>
    </PlayerSheetTheme>
  );
}
