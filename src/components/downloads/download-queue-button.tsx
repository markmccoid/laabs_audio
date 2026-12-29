import { useDownloadBlockReason } from "@/downloads/download-conditions";
import { useDownloadPercent, useDownloadQueueItems } from "@/downloads/use-book-download";
import { useThemeColors } from "@/theme/use-app-theme";
import { router, useSegments } from "expo-router";
import { Pressable, Text, View } from "react-native";
import Animated, { FadeIn, FadeOut } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { DownloadRing } from "./download-ring";

const SIZE = 48;
/** Clears the tab bar and the mini player above it, whether or not either is showing. */
const BOTTOM_OFFSET = 124;

/** Screens that own the whole display. Sheets cover the button by themselves. */
const HIDDEN_ON = new Set(["login", "main-player", "read-along"]);

/** Floats above every tab while books are queued, and opens the queue. */
export const DownloadQueueButton = () => {
  const themeColors = useThemeColors();
  const insets = useSafeAreaInsets();
  const rootSegment = useSegments()[0];
  const items = useDownloadQueueItems();
  const blockReason = useDownloadBlockReason();
  const running = items.find((item) => item.status === "downloading");
  const percent = useDownloadPercent(running?.id);
  const waitingCount = items.filter((item) => item.status !== "failed").length;

  if (items.length === 0 || HIDDEN_ON.has(rootSegment as string)) return null;

  const hasOnlyFailures = waitingCount === 0;
  const count = hasOnlyFailures ? items.length : waitingCount;
  const description = hasOnlyFailures
    ? `${count} failed`
    : running
      ? `${percent} percent, ${count} in the queue`
      : `${count} waiting`;

  return (
    <Animated.View
      entering={FadeIn.duration(180)}
      exiting={FadeOut.duration(180)}
      style={{ position: "absolute", right: 16, bottom: insets.bottom + BOTTOM_OFFSET }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Downloads"
        accessibilityValue={{ text: description }}
        accessibilityHint="Opens the download queue"
        testID="download-queue-button"
        hitSlop={6}
        onPress={() => router.push("/download-queue")}
        style={({ pressed }) => ({
          width: SIZE,
          height: SIZE,
          borderRadius: SIZE / 2,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: themeColors.surface,
          boxShadow: "0 6px 16px rgba(15, 23, 42, 0.28)",
          opacity: pressed ? 0.8 : 1,
        })}
      >
        <DownloadRing
          percent={percent}
          size={SIZE - 8}
          strokeWidth={3.5}
          color={themeColors.accent}
          trackColor={themeColors.border}
          symbol={
            hasOnlyFailures
              ? "exclamationmark"
              : running && blockReason !== "offline"
                ? "arrow.down"
                : "pause.fill"
          }
          symbolSize={16}
        />
      </Pressable>
      {count > 1 ? (
        <View
          pointerEvents="none"
          style={{
            position: "absolute",
            top: -3,
            right: -3,
            minWidth: 20,
            height: 20,
            paddingHorizontal: 5,
            borderRadius: 10,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: themeColors.accent,
          }}
        >
          <Text
            maxFontSizeMultiplier={1}
            style={{
              color: themeColors.accentForeground,
              fontSize: 12,
              fontWeight: "700",
              fontVariant: ["tabular-nums"],
            }}
          >
            {count}
          </Text>
        </View>
      ) : null}
    </Animated.View>
  );
};
