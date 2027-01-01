import { selectHasPlayableBookDownload, useDeviceBooksStore } from "@/store/device-books-store";
import { canUseAudiobookshelfServer } from "@/auth/server-connection";
import { useAuthStore } from "@/auth/auth-store";
import { CoverImage } from "@/components/images/cover-image";
import { useCachedBookSummary } from "@/hooks/abs-data-hooks";
import { isImportedAudiobookId } from "@/imported/imported-audiobook-identity";
import { resolveImportedCoverUri, useImportedBookRecord } from "@/imported/use-imported-books";
import { requestPlaybackToggleForIdentity } from "@/player/request-playback-toggle";
import { showPlaybackError } from "@/player/show-playback-error";
import type { UpNextItem } from "@/player/up-next-store";
import { usePlaybackControls } from "@/player/use-playback-controls";
import { useDangerColor, useThemeColors } from "@/theme/use-app-theme";
import { SymbolView } from "expo-symbols";
import { Pressable, StyleSheet, Text, View } from "react-native";
import ReanimatedSwipeable from "react-native-gesture-handler/ReanimatedSwipeable";
import Sortable from "react-native-sortables";

const ROW_HEIGHT = 73;
const REMOVE_WIDTH = 92;

type Props = {
  item: UpNextItem;
  width: number;
  isLast: boolean;
  onOpen: () => void;
  onRemove: () => void;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
};

/** Why the book can't be started now, if it can't. */
const useUnavailableReason = (libraryItemId: string) => {
  const isImported = isImportedAudiobookId(libraryItemId);
  const importedRecord = useImportedBookRecord(isImported ? libraryItemId : null);
  const isDownloaded = useDeviceBooksStore((state) =>
    selectHasPlayableBookDownload(state, libraryItemId),
  );
  const canStream = useAuthStore((state) => canUseAudiobookshelfServer(state));
  if (isImported) return importedRecord?.audioPresent ? null : "Audio missing";
  return isDownloaded || canStream ? null : "Not available offline";
};

export const UpNextRow = ({
  item,
  width,
  isLast,
  onOpen,
  onRemove,
  onMoveUp,
  onMoveDown,
}: Props) => {
  const themeColors = useThemeColors();
  const dangerColor = useDangerColor();
  const { libraryItemId } = item;
  const summary = useCachedBookSummary(libraryItemId);
  const importedRecord = useImportedBookRecord(libraryItemId);
  const unavailableReason = useUnavailableReason(libraryItemId);
  const controls = usePlaybackControls({ libraryItemId }, !unavailableReason);

  const book = importedRecord ?? summary;
  const title = book?.title ?? item.title ?? "Audiobook";
  const author = book?.author ?? item.author;
  const detail = [author, unavailableReason].filter(Boolean).join(" · ");

  const play = async () => {
    try {
      await requestPlaybackToggleForIdentity({ libraryItemId }, !unavailableReason);
    } catch (error) {
      showPlaybackError(error);
    }
  };

  const accessibilityHandlers: Record<string, (() => void) | undefined> = {
    moveUp: onMoveUp,
    moveDown: onMoveDown,
    remove: onRemove,
  };

  return (
    <ReanimatedSwipeable
      // The sortable list sizes each row to its content unless told otherwise.
      containerStyle={{ width }}
      friction={1}
      rightThreshold={REMOVE_WIDTH / 2}
      overshootRight={false}
      renderRightActions={() => (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Remove ${title}`}
          onPress={onRemove}
          style={({ pressed }) => ({
            width: REMOVE_WIDTH,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: dangerColor,
            opacity: pressed ? 0.8 : 1,
          })}
        >
          <Text style={{ color: themeColors.surface, fontSize: 15, fontWeight: "600" }}>
            Remove
          </Text>
        </Pressable>
      )}
    >
      <View
        style={{
          height: ROW_HEIGHT,
          flexDirection: "row",
          alignItems: "center",
          paddingLeft: 16,
          paddingRight: 4,
          backgroundColor: themeColors.surface,
        }}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={[title, detail].filter(Boolean).join(", ")}
          accessibilityHint="Opens the book"
          accessibilityActions={[
            ...(onMoveUp ? [{ name: "moveUp", label: "Move Up" }] : []),
            ...(onMoveDown ? [{ name: "moveDown", label: "Move Down" }] : []),
            { name: "remove", label: "Remove" },
          ]}
          onAccessibilityAction={({ nativeEvent }) =>
            accessibilityHandlers[nativeEvent.actionName]?.()
          }
          onPress={onOpen}
          style={({ pressed }) => ({
            flex: 1,
            height: "100%",
            flexDirection: "row",
            alignItems: "center",
            gap: 12,
            opacity: pressed ? 0.7 : 1,
          })}
        >
          <CoverImage
            libraryItemId={libraryItemId}
            coverUri={importedRecord ? resolveImportedCoverUri(importedRecord) : summary?.cover}
            variant="thumb"
            style={{ width: 52, height: 52, borderRadius: 8 }}
          />
          <View style={{ flex: 1, gap: 3 }}>
            <Text
              numberOfLines={1}
              style={{ color: themeColors.text, fontSize: 15, fontWeight: "600" }}
            >
              {title}
            </Text>
            {detail ? (
              <Text numberOfLines={1} style={{ color: themeColors.textMuted, fontSize: 13 }}>
                {detail}
              </Text>
            ) : null}
          </View>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Play ${title}`}
          disabled={!controls.canToggle}
          onPress={() => void play()}
          style={({ pressed }) => ({
            width: 44,
            height: "100%",
            alignItems: "center",
            justifyContent: "center",
            opacity: !controls.canToggle ? 0.35 : pressed ? 0.6 : 1,
          })}
        >
          <SymbolView name="play.fill" size={17} tintColor={themeColors.text} />
        </Pressable>
        <Sortable.Handle>
          <View
            accessibilityElementsHidden
            style={{
              width: 44,
              height: ROW_HEIGHT,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <SymbolView name="line.3.horizontal" size={18} tintColor={themeColors.textMuted} />
          </View>
        </Sortable.Handle>
        {isLast ? null : (
          <View
            pointerEvents="none"
            style={{
              position: "absolute",
              left: 80,
              right: 0,
              bottom: 0,
              height: StyleSheet.hairlineWidth,
              backgroundColor: themeColors.border,
            }}
          />
        )}
      </View>
    </ReanimatedSwipeable>
  );
};
