import { PlayerSheetTheme } from "@/components/main-player/player-sheet-theme";
import { UpNextSheet } from "@/components/up-next/up-next-sheet";

export default function UpNextRoute() {
  return (
    <PlayerSheetTheme>
      <UpNextSheet />
    </PlayerSheetTheme>
  );
}
