import { CoverImage } from "@/components/images/cover-image";
import { cancelBookDownload, retryBookDownload } from "@/downloads/book-downloads";
import { useDownloadBlockReason } from "@/downloads/download-conditions";
import { describeDownload } from "@/downloads/download-status";
import type { DownloadQueueItem } from "@/downloads/download-queue-store";
import { useDownloadProgress, useDownloadQueueItems } from "@/downloads/use-book-download";
import { useCachedBookSummary } from "@/hooks/abs-data-hooks";
import { getBookDetailHref } from "@/navigation/book-links";
import { useThemeColors } from "@/theme/use-app-theme";
import { router } from "expo-router";
import { SymbolView, type SFSymbol } from "expo-symbols";
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

const openBook = (item: DownloadQueueItem) => {
  router.back();
  // The sheet has to be on its way out before the book page can be pushed.
  setTimeout(() => {
    router.push(getBookDetailHref(item.libraryItemId, { routeSource: item.sourceBookRoute }));
  }, 0);
};

const RowButton = ({
  symbol,
  label,
  onPress,
  disabled = false,
}: {
  symbol: SFSymbol;
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) => {
  const themeColors = useThemeColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      hitSlop={4}
      onPress={onPress}
      style={({ pressed }) => ({
        width: 40,
        height: 40,
        borderRadius: 20,
        alignItems: "center",
        justifyContent: "center",
        opacity: disabled ? 0.35 : pressed ? 0.6 : 1,
      })}
    >
      <SymbolView name={symbol} size={18} tintColor={themeColors.textMuted} />
    </Pressable>
  );
};

const QueueRow = ({ item, isLast }: { item: DownloadQueueItem; isLast: boolean }) => {
  const themeColors = useThemeColors();
  const progress = useDownloadProgress(item.id);
  const blockReason = useDownloadBlockReason();
  const summary = useCachedBookSummary(item.libraryItemId);
  const title = item.title ?? summary?.title ?? "Audiobook";
  const isRunning = item.status === "downloading";
  const isCancelling = progress?.phase === "cancelling";

  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 4,
        borderBottomWidth: isLast ? 0 : StyleSheet.hairlineWidth,
        borderBottomColor: themeColors.border,
      }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={title}
        accessibilityHint="Opens the book"
        onPress={() => openBook(item)}
        style={({ pressed }) => ({
          flex: 1,
          flexDirection: "row",
          alignItems: "center",
          gap: 12,
          paddingVertical: 10,
          opacity: pressed ? 0.7 : 1,
        })}
      >
        <CoverImage
          libraryItemId={item.libraryItemId}
          coverUri={summary?.cover}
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
          <Text
            numberOfLines={item.status === "failed" ? 3 : 1}
            style={{
              color: themeColors.textMuted,
              fontSize: 13,
              fontVariant: ["tabular-nums"],
            }}
          >
            {item.status === "failed" ? "Failed: " : isRunning ? `${progress?.percent ?? 0}%  ·  ` : ""}
            {describeDownload(item, progress, blockReason)}
          </Text>
          {isRunning ? (
            <View
              style={{
                height: 4,
                borderRadius: 2,
                marginTop: 3,
                overflow: "hidden",
                backgroundColor: themeColors.border,
              }}
            >
              <View
                style={{
                  height: 4,
                  borderRadius: 2,
                  width: `${progress?.percent ?? 0}%`,
                  backgroundColor: themeColors.accent,
                }}
              />
            </View>
          ) : null}
        </View>
      </Pressable>
      {item.status === "failed" ? (
        <RowButton
          symbol="arrow.clockwise"
          label={`Try ${title} again`}
          onPress={() => retryBookDownload(item.id)}
        />
      ) : null}
      <RowButton
        symbol="xmark"
        label={isRunning ? `Cancel ${title}` : `Remove ${title} from the queue`}
        disabled={isCancelling}
        onPress={() => void cancelBookDownload(item.id)}
      />
    </View>
  );
};

export const DownloadQueueSheet = () => {
  const themeColors = useThemeColors();
  const insets = useSafeAreaInsets();
  const items = useDownloadQueueItems();
  // The book being downloaded first, then the waiting ones in order, then failures.
  const order = { downloading: 0, queued: 1, failed: 2 } as const;
  const sorted = [...items].sort((left, right) => order[left.status] - order[right.status]);

  const confirmCancelAll = () =>
    Alert.alert("Cancel all downloads?", "Unfinished books are removed from this device.", [
      { text: "Keep Downloading", style: "cancel" },
      {
        text: "Cancel All",
        style: "destructive",
        // Waiting books first, so none of them starts when the running one stops.
        onPress: () =>
          [...sorted].reverse().forEach((item) => void cancelBookDownload(item.id)),
      },
    ]);

  return (
    <ScrollView
      style={{ flex: 1 }}
      contentContainerStyle={{
        paddingHorizontal: 16,
        paddingTop: 28,
        paddingBottom: Math.max(24, insets.bottom + 12),
      }}
    >
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          minHeight: 36,
          marginBottom: 6,
        }}
      >
        <Text
          accessibilityRole="header"
          style={{ color: themeColors.text, fontSize: 20, fontWeight: "700" }}
        >
          Downloads
        </Text>
        {items.length > 1 ? (
          <Pressable accessibilityRole="button" hitSlop={10} onPress={confirmCancelAll}>
            <Text style={{ color: themeColors.accent, fontSize: 15, fontWeight: "600" }}>
              Cancel All
            </Text>
          </Pressable>
        ) : null}
      </View>
      {sorted.length === 0 ? (
        <Text style={{ color: themeColors.textMuted, fontSize: 15, paddingVertical: 24 }}>
          Nothing is downloading. Books you download appear here until they finish.
        </Text>
      ) : (
        sorted.map((item, index) => (
          <QueueRow key={item.id} item={item} isLast={index === sorted.length - 1} />
        ))
      )}
    </ScrollView>
  );
};
