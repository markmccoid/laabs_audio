import { ambientService } from "@/ambient/ambient-service";
import { usePlaybackStore } from "@/player";
import {
  selectActiveAmbientTrack,
  selectAttachedAmbientTrackForBook,
  selectAvailableAmbientTracks,
  useAmbientStore,
} from "@/store/store-ambient";
import { COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER } from "@/theme/text-scaling";
import { router } from "expo-router";
import { SymbolView } from "expo-symbols";
import { Pressable, Text, View } from "react-native";
import type { PlayerColors } from "./main-player-colors";

type MainPlayerAmbientControlProps = {
  libraryItemId?: string;
  playerColors: PlayerColors;
};

const ROW_HEIGHT = 48;

/**
 * `isAvailable`: ambient can be used with this book, so the tools row offers it.
 * `hasTrack`: a track is attached, so the playback row below the author shows too.
 */
export const useAmbientControlState = (libraryItemId?: string) => {
  const activeLibraryItemId = usePlaybackStore((state) => state.libraryItemId);
  const hasLoadedBook = usePlaybackStore((state) =>
    Boolean(libraryItemId && state.libraryItemId === libraryItemId && state.queue.length > 0),
  );
  const isEnabled = useAmbientStore((state) => state.isEnabled);
  const availableTrackCount = useAmbientStore(
    (state) => selectAvailableAmbientTracks(state).length,
  );
  const hasAttachedTrack = useAmbientStore((state) =>
    Boolean(selectAttachedAmbientTrackForBook(state, libraryItemId)),
  );

  const isAvailable =
    Boolean(libraryItemId) &&
    activeLibraryItemId === libraryItemId &&
    hasLoadedBook &&
    isEnabled &&
    availableTrackCount > 0;

  return { isAvailable, hasTrack: isAvailable && hasAttachedTrack };
};

/** Playback row for the attached ambient track. Choosing one starts from the tools row. */
const MainPlayerAmbientControl = ({
  libraryItemId,
  playerColors,
}: MainPlayerAmbientControlProps) => {
  const { isAvailable } = useAmbientControlState(libraryItemId);
  const attachedTrack = useAmbientStore((state) =>
    selectAttachedAmbientTrackForBook(state, libraryItemId),
  );
  const activeTrack = useAmbientStore(selectActiveAmbientTrack);
  const ambientActiveLibraryItemId = useAmbientStore((state) => state.activeLibraryItemId);
  const ambientPlaybackState = useAmbientStore((state) => state.playbackState);

  if (!libraryItemId || !isAvailable || !attachedTrack) return null;

  const isActiveForCurrentBook =
    activeTrack?.id === attachedTrack.id && ambientActiveLibraryItemId === libraryItemId;
  const isPlaying = isActiveForCurrentBook && ambientPlaybackState === "playing";
  const isPaused = isActiveForCurrentBook && ambientPlaybackState === "paused";

  return (
    <View
      style={{
        minHeight: ROW_HEIGHT,
        borderRadius: 999,
        borderCurve: "continuous",
        backgroundColor: playerColors.control,
        paddingHorizontal: 4,
        paddingVertical: 4,
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
      }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={isPlaying ? "Pause ambient track" : "Play ambient track"}
        onPress={() => {
          if (isPlaying) {
            ambientService.pauseTrack();
            return;
          }

          if (isPaused) {
            ambientService.resumeTrack();
            return;
          }

          ambientService.loadAttachedTrackForBook(libraryItemId);
        }}
        style={({ pressed }) => ({
          width: 40,
          height: 40,
          borderRadius: 20,
          borderCurve: "continuous",
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: playerColors.controlStrong,
          opacity: pressed ? 0.8 : 1,
        })}
      >
        <SymbolView
          name={isPlaying ? "pause.fill" : "play.fill"}
          size={16}
          tintColor={playerColors.text}
        />
      </Pressable>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Open ambient picker for ${attachedTrack.fileName}`}
        onPress={() => router.push("/player-ambient")}
        style={({ pressed }) => ({
          flex: 1,
          minHeight: 40,
          borderRadius: 10,
          borderCurve: "continuous",
          justifyContent: "center",
          paddingHorizontal: 6,
          opacity: pressed ? 0.78 : 1,
        })}
      >
        <Text
          maxFontSizeMultiplier={COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER}
          selectable
          numberOfLines={1}
          style={{ color: playerColors.text, fontSize: 15, fontWeight: "600" }}
        >
          {attachedTrack.fileName}
        </Text>
      </Pressable>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Remove ambient track ${attachedTrack.fileName}`}
        onPress={() => ambientService.detachTrackFromBook(libraryItemId)}
        style={({ pressed }) => ({
          width: 40,
          height: 40,
          borderRadius: 20,
          borderCurve: "continuous",
          alignItems: "center",
          justifyContent: "center",
          opacity: pressed ? 0.75 : 1,
        })}
      >
        <SymbolView name="xmark" size={15} tintColor={playerColors.text} />
      </Pressable>
    </View>
  );
};

export default MainPlayerAmbientControl;
