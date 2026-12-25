import PlayerAmbientSheet from "@/components/main-player/player-ambient-sheet";
import { PlayerSheetTheme } from "@/components/main-player/player-sheet-theme";

export default function PlayerAmbientRoute() {
  return (
    <PlayerSheetTheme>
      <PlayerAmbientSheet />
    </PlayerSheetTheme>
  );
}
