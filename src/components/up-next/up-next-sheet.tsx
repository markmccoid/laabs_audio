import { CoverImage } from "@/components/images/cover-image";
import { useCachedBookSummary } from "@/hooks/abs-data-hooks";
import { useHomeShelfScopeKey } from "@/hooks/use-home-shelf-scope-key";
import { resolveImportedCoverUri, useImportedBookRecord } from "@/imported/use-imported-books";
import { getBookDetailHref } from "@/navigation/book-links";
import { usePlaybackStore, usePlayerDisplayMedia } from "@/player";
import { selectUpNextNowPlayingId } from "@/player/up-next-now-playing";
import { upNextStore, type UpNextItem } from "@/player/up-next-store";
import { useUpNextItems } from "@/player/use-up-next";
import { useThemeColors } from "@/theme/use-app-theme";
import { router } from "expo-router";
import { useState } from "react";
import { Alert, Pressable, Text, View } from "react-native";
import Animated, { useAnimatedRef } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Sortable from "react-native-sortables";
import { UpNextRow } from "./up-next-row";

const SectionTitle = ({ children }: { children: string }) => (
  <Text
    accessibilityRole="header"
    style={{
      color: useThemeColors().textMuted,
      fontSize: 13,
      fontWeight: "600",
      paddingHorizontal: 16,
      marginTop: 10,
    }}
  >
    {children}
  </Text>
);

/** Opens inside the sheet, so Back returns to the list. */
const openBook = (libraryItemId: string) =>
  router.push(getBookDetailHref(libraryItemId, { routeSource: "up-next" }));

const NowPlaying = ({ libraryItemId }: { libraryItemId: string }) => {
  const themeColors = useThemeColors();
  const { displayTitle, displaySecondaryTitle, isEpisodePlayback } =
    usePlayerDisplayMedia();
  const summary = useCachedBookSummary(libraryItemId);
  const importedRecord = useImportedBookRecord(libraryItemId);

  const book = isEpisodePlayback ? null : (importedRecord ?? summary);
  const title = book?.title ?? displayTitle ?? "Audiobook";
  const detail = isEpisodePlayback ? displaySecondaryTitle : book?.author;
  return (
    <>
      <SectionTitle>Now playing</SectionTitle>
      <Pressable
        accessibilityRole={isEpisodePlayback ? undefined : "button"}
        accessibilityLabel={[title, detail].filter(Boolean).join(", ")}
        accessibilityHint={isEpisodePlayback ? undefined : "Opens the book"}
        disabled={isEpisodePlayback}
        onPress={() => openBook(libraryItemId)}
        style={({ pressed }) => ({
          flexDirection: "row",
          alignItems: "center",
          gap: 12,
          paddingVertical: 10,
          paddingHorizontal: 16,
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
    </>
  );
};

export const UpNextSheet = () => {
  const themeColors = useThemeColors();
  const insets = useSafeAreaInsets();
  const scrollRef = useAnimatedRef<Animated.ScrollView>();
  const scopeKey = useHomeShelfScopeKey();
  const items = useUpNextItems();
  const nowPlayingId = usePlaybackStore(selectUpNextNowPlayingId);
  const [listWidth, setListWidth] = useState(0);
  const { actions } = upNextStore.getState();
  const ids = items.map((item) => item.libraryItemId);

  const move = (index: number, offset: -1 | 1) => {
    const target = index + offset;
    if (!scopeKey || target < 0 || target >= ids.length) return;
    const next = [...ids];
    [next[index], next[target]] = [next[target], next[index]];
    actions.reorder(scopeKey, next);
  };

  const confirmClear = () =>
    Alert.alert("Clear Up Next?", "The books stay in your library.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Clear",
        style: "destructive",
        onPress: () => {
          if (scopeKey) actions.clear(scopeKey);
        },
      },
    ]);

  const renderRow = (item: UpNextItem, index: number) => (
    <UpNextRow
      key={item.libraryItemId}
      item={item}
      width={listWidth}
      isLast={index === items.length - 1}
      onOpen={() => openBook(item.libraryItemId)}
      onRemove={() => {
        if (scopeKey) actions.remove(scopeKey, item.libraryItemId);
      }}
      onMoveUp={index > 0 ? () => move(index, -1) : undefined}
      onMoveDown={index < items.length - 1 ? () => move(index, 1) : undefined}
    />
  );

  return (
    <Animated.ScrollView
      ref={scrollRef}
      // Rows slide over their Remove button, so they and the sheet share one opaque color.
      style={{ flex: 1, backgroundColor: themeColors.surface }}
      contentContainerStyle={{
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
          paddingHorizontal: 16,
        }}
      >
        <Text
          accessibilityRole="header"
          style={{ color: themeColors.text, fontSize: 20, fontWeight: "700" }}
        >
          Up Next
        </Text>
        {items.length > 0 ? (
          <Pressable accessibilityRole="button" hitSlop={10} onPress={confirmClear}>
            <Text style={{ color: themeColors.accent, fontSize: 15, fontWeight: "600" }}>
              Clear
            </Text>
          </Pressable>
        ) : null}
      </View>

      {nowPlayingId ? <NowPlaying libraryItemId={nowPlayingId} /> : null}

      {items.length === 0 ? (
        <Text
          style={{
            color: themeColors.textMuted,
            fontSize: 15,
            lineHeight: 21,
            padding: 16,
            paddingVertical: 24,
          }}
        >
          Nothing is up next. To add a book, touch and hold it and choose Add to Up Next.
        </Text>
      ) : (
        <>
          {nowPlayingId ? <SectionTitle>Then</SectionTitle> : null}
          <View onLayout={({ nativeEvent }) => setListWidth(Math.round(nativeEvent.layout.width))}>
            {listWidth > 0 ? (
              <Sortable.Flex
                customHandle
                width="fill"
                flexDirection="column"
                flexWrap="nowrap"
                scrollableRef={scrollRef}
                rowGap={0}
                activeItemScale={1}
                inactiveItemOpacity={1}
                activeItemShadowOpacity={0}
                onDragEnd={({ order }) => {
                  if (scopeKey) actions.reorder(scopeKey, order(ids));
                }}
              >
                {items.map(renderRow)}
              </Sortable.Flex>
            ) : null}
          </View>
        </>
      )}
    </Animated.ScrollView>
  );
};
