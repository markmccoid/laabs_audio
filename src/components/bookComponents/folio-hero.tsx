import type { LibraryItemSummary } from "@/api/library-items-api";
import { CoverImage } from "@/components/images/cover-image";
import { getBookDetailHref, type BookDetailRouteSource } from "@/navigation/book-links";
import { resolveStoredDownloadCoverUri, useDeviceBooksStore } from "@/store/device-books-store";
import { useThemeColors } from "@/theme/use-app-theme";
import { Link } from "expo-router";
import { SymbolView } from "expo-symbols";
import { Platform, Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { formatBookDuration, formatSeriesBadgeLabel } from "./book-detail-formatters";

export type EditorialSeriesEntry = {
  id: string;
  name: string;
  sequence: string | null;
};

type Props = {
  libraryItemId?: string;
  title: string;
  progress: number;
  authors: string[];
  narrator: string | null;
  durationSeconds: number;
  coverURL?: string;
  localCoverUri: string | null;
  seriesEntries: EditorialSeriesEntry[];
  seriesBooks: LibraryItemSummary[];
  sourceTab: BookDetailRouteSource;
  isLocalOnly: boolean;
  isFavorite: boolean;
  onSeriesPress: (seriesId: string, seriesName: string) => void;
  onAuthorPress: (name: string) => void;
};

function Neighbor({
  book,
  direction,
  size,
  sourceTab,
}: {
  book: LibraryItemSummary;
  direction: "Previous" | "Next";
  size: number;
  sourceTab: BookDetailRouteSource;
}) {
  const colors = useThemeColors();
  const previous = direction === "Previous";
  const localCoverUri = useDeviceBooksStore((state) =>
    resolveStoredDownloadCoverUri(state.downloadedBookData[book.id]),
  );
  return (
    <Link href={getBookDetailHref(book.id, { routeSource: sourceTab })} asChild>
      <Pressable
        accessibilityRole="link"
        accessibilityLabel={direction + " in series, " + book.title}
        style={{ alignItems: "center", width: size }}
      >
        <View
          style={{
            transform: [{ rotate: previous ? "-7deg" : "7deg" }],
            boxShadow: "0 6px 12px #0003",
          }}
        >
          <Link.AppleZoom>
            <CoverImage
              libraryItemId={book.id}
              coverUri={book.cover}
              localCoverUri={localCoverUri}
              variant="thumb"
              showDownloadedIndicator={false}
              style={{ width: size, height: size, borderRadius: 7 }}
            />
          </Link.AppleZoom>
        </View>
        <Text
          maxFontSizeMultiplier={1.2}
          style={{
            marginTop: 10,
            textAlign: "center",
            fontWeight: "600",
            fontSize: 12,
            color: colors.text,
          }}
        >
          {previous ? "‹ Prev" : "Next ›"}
        </Text>
      </Pressable>
    </Link>
  );
}

export function FolioHero({
  libraryItemId,
  title,
  progress,
  authors,
  narrator,
  durationSeconds,
  coverURL,
  localCoverUri,
  seriesEntries,
  seriesBooks,
  sourceTab,
  isLocalOnly,
  isFavorite,
  onSeriesPress,
  onAuthorPress,
}: Props) {
  const colors = useThemeColors();
  const { width, height } = useWindowDimensions();
  const size = Math.round(Math.min(228, width * 0.49, Math.max(132, height * 0.23)));
  const side = Math.min(86, Math.floor((width - 40 - size) / 2) - 12);
  const index = seriesBooks.findIndex((book) => book.id === libraryItemId);
  const showNeighbors = !isLocalOnly && index >= 0 && side >= 46;
  const previous = showNeighbors && seriesBooks[index - 1];
  const next = showNeighbors && seriesBooks[index + 1];
  const credits = [
    narrator?.trim() && "Read by " + narrator.trim(),
    durationSeconds > 0 && formatBookDuration(durationSeconds),
  ]
    .filter(Boolean)
    .join("  ·  ");
  return (
    <View style={{ alignItems: "center" }}>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 12,
          marginTop: 6,
          marginBottom: 14,
        }}
      >
        <View style={{ width: Math.max(0, side) }}>
          {previous && (
            <Neighbor book={previous} direction="Previous" size={side} sourceTab={sourceTab} />
          )}
        </View>
        <View
          style={{
            borderRadius: 13,
            boxShadow: "0 12px 22px rgba(0,0,0,0.28)",
          }}
        >
          <Link.AppleZoomTarget>
            <CoverImage
              libraryItemId={libraryItemId}
              coverUri={coverURL}
              localCoverUri={localCoverUri}
              variant="full"
              showDownloadedIndicator={false}
              style={{
                width: size,
                height: size,
                borderRadius: 13,
                backgroundColor: colors.surface,
                borderWidth: StyleSheet.hairlineWidth,
                borderColor: colors.border,
              }}
            />
          </Link.AppleZoomTarget>
          {progress > 0 && (
            <View
              pointerEvents="none"
              style={{
                position: "absolute",
                bottom: -7,
                left: 4,
                right: 4,
                height: 4,
                borderRadius: 2,
                overflow: "hidden",
                backgroundColor: colors.surface,
              }}
            >
              <View
                style={{
                  height: "100%",
                  width: `${progress * 100}%`,
                  minWidth: 2,
                  backgroundColor: colors.accent,
                }}
              />
            </View>
          )}
          {isFavorite && (
            <View
              accessible
              accessibilityLabel="Favorite"
              style={{
                position: "absolute",
                right: 7,
                top: 7,
                borderRadius: 16,
                padding: 6,
                backgroundColor: colors.surface,
              }}
            >
              <SymbolView name="heart.fill" size={15} tintColor="#d24d57" />
            </View>
          )}
        </View>
        <View style={{ width: Math.max(0, side) }}>
          {next && <Neighbor book={next} direction="Next" size={side} sourceTab={sourceTab} />}
        </View>
      </View>
      {seriesEntries.map((entry) => (
        <Pressable
          key={entry.id}
          disabled={isLocalOnly}
          accessibilityRole="link"
          onPress={() => onSeriesPress(entry.id, entry.name)}
          style={({ pressed }) => [styles.link, { opacity: pressed ? 0.6 : 1 }]}
        >
          <Text
            style={{
              flexShrink: 1,
              textAlign: "center",
              fontWeight: "700",
              fontSize: 13,
              letterSpacing: 0.5,
              color: isLocalOnly ? colors.textMuted : colors.accent,
            }}
          >
            {formatSeriesBadgeLabel(entry.name, entry.sequence)}
          </Text>
          {!isLocalOnly && <SymbolView name="chevron.right" size={11} tintColor={colors.accent} />}
        </Pressable>
      ))}
      <Text
        accessibilityRole="header"
        selectable
        style={{
          fontFamily: Platform.select({
            ios: "Georgia-Bold",
            android: "serif",
          }),
          fontSize: 28,
          letterSpacing: -0.65,
          textAlign: "center",
          color: colors.text,
        }}
      >
        {title}
      </Text>
      <View
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          justifyContent: "center",
          columnGap: 14,
        }}
      >
        {authors.map((name) => (
          <Pressable
            key={name}
            disabled={isLocalOnly}
            accessibilityRole="link"
            accessibilityLabel={"More books by " + name}
            onPress={() => onAuthorPress(name)}
            style={({ pressed }) => [styles.link, { opacity: pressed ? 0.6 : 1 }]}
          >
            <Text
              style={{
                flexShrink: 1,
                textAlign: "center",
                fontWeight: "600",
                fontSize: 17,
                color: isLocalOnly ? colors.text : colors.accent,
              }}
            >
              {name}
            </Text>
            {!isLocalOnly && (
              <SymbolView name="chevron.right" size={12} tintColor={colors.accent} />
            )}
          </Pressable>
        ))}
      </View>
      {credits && (
        <Text style={{ color: colors.textMuted, fontSize: 14, textAlign: "center" }}>
          {credits}
        </Text>
      )}
    </View>
  );
}
const styles = StyleSheet.create({
  link: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
  },
});
