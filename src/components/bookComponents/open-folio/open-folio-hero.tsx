import type { LibraryItemSummary } from "@/api/library-items-api";
import { CoverImage } from "@/components/images/cover-image";
import type { BookDetailRouteSource } from "@/navigation/book-links";
import { useThemeColors } from "@/theme/use-app-theme";
import { Link, router } from "expo-router";
import { SymbolView } from "expo-symbols";
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { formatBookDuration, formatSeriesBadgeLabel } from "../book-detail-formatters";
import { Neighbor, type EditorialSeriesEntry } from "../folio-hero";
import { SERIF_BOLD } from "./open-folio-type";
import { formatCredits } from "./summarize-narrators";

type Props = {
  libraryItemId?: string;
  title: string;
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

/** Folio's cover and series neighbors. The title is in the header, so the credits move up. */
export const OpenFolioHero = ({
  libraryItemId,
  title,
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
}: Props) => {
  const colors = useThemeColors();
  const { width, height } = useWindowDimensions();
  const size = Math.round(Math.min(228, width * 0.49, Math.max(132, height * 0.23)));
  const side = Math.min(86, Math.floor((width - 40 - size) / 2) - 12);
  const index = seriesBooks.findIndex((book) => book.id === libraryItemId);
  const showNeighbors = !isLocalOnly && index >= 0 && side >= 46;
  const previous = showNeighbors && seriesBooks[index - 1];
  const next = showNeighbors && seriesBooks[index + 1];
  const credits = formatCredits(
    narrator,
    durationSeconds > 0 ? formatBookDuration(durationSeconds) : null,
  );

  return (
    <View style={{ alignItems: "center" }}>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 12,
          marginTop: 10,
          marginBottom: 12,
        }}
      >
        <View style={{ width: Math.max(0, side) }}>
          {previous ? (
            <Neighbor book={previous} direction="Previous" size={side} sourceTab={sourceTab} />
          ) : null}
        </View>
        <Pressable
          disabled={!libraryItemId}
          accessibilityRole="imagebutton"
          accessibilityLabel={`Cover of ${title}${isFavorite ? ", favorite" : ""}`}
          accessibilityHint="Shows the cover full screen"
          onPress={() => router.push({ pathname: "/book-cover", params: { libraryItemId } })}
          style={({ pressed }) => ({
            borderRadius: 13,
            boxShadow: "0 12px 22px rgba(0,0,0,0.28)",
            transform: [{ scale: pressed ? 0.97 : 1 }],
          })}
        >
          <Link.AppleZoomTarget>
            <CoverImage
              libraryItemId={libraryItemId}
              coverUri={coverURL}
              localCoverUri={localCoverUri}
              variant="full"
              showDownloadStatus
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
          {isFavorite ? (
            <View
              pointerEvents="none"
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
          ) : null}
        </Pressable>
        <View style={{ width: Math.max(0, side) }}>
          {next ? (
            <Neighbor book={next} direction="Next" size={side} sourceTab={sourceTab} />
          ) : null}
        </View>
      </View>

      {seriesEntries.map((entry) => (
        <Pressable
          key={entry.id}
          disabled={isLocalOnly}
          accessibilityRole="link"
          onPress={() => onSeriesPress(entry.id, entry.name)}
          hitSlop={{ top: 6, bottom: 4 }}
          style={({ pressed }) => [styles.link, { minHeight: 34, opacity: pressed ? 0.6 : 1 }]}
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
          {!isLocalOnly ? (
            <SymbolView name="chevron.right" size={11} tintColor={colors.accent} />
          ) : null}
        </Pressable>
      ))}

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
            hitSlop={{ top: 2, bottom: 4 }}
            style={({ pressed }) => [styles.link, { minHeight: 38, opacity: pressed ? 0.6 : 1 }]}
          >
            <Text
              style={{
                flexShrink: 1,
                textAlign: "center",
                fontFamily: SERIF_BOLD,
                fontSize: 20,
                letterSpacing: -0.3,
                color: colors.text,
              }}
            >
              {name}
            </Text>
            {!isLocalOnly ? (
              <SymbolView name="chevron.right" size={12} tintColor={colors.accent} />
            ) : null}
          </Pressable>
        ))}
      </View>
      {credits ? (
        <Text
          numberOfLines={3}
          style={{ color: colors.textMuted, fontSize: 14, textAlign: "center" }}
        >
          {credits}
        </Text>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  link: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
  },
});
