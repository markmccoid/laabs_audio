import { PlayerSheetTheme } from "@/components/main-player/player-sheet-theme";
import { Stack } from "expo-router";

/** The sheet has its own stack, so a book opened from the list goes back to the list. */
export default function UpNextLayout() {
  return (
    <PlayerSheetTheme>
      <Stack>
        <Stack.Screen name="index" options={{ headerShown: false, title: "Up Next" }} />
        <Stack.Screen
          name="[libraryItemId]"
          options={{ headerTransparent: true, headerTitle: "", headerBackTitle: "Up Next" }}
        />
      </Stack>
    </PlayerSheetTheme>
  );
}
