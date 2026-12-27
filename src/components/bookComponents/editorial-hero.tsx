import type { SidecarItemInfo } from "@/bookmark-sidecar/sidecar-format";
import { CoverImage } from "@/components/images/cover-image";
import { useCoverPalette } from "@/cover-palette/use-cover-palette";
import { COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER } from "@/theme/text-scaling";
import { useEbookAccentColor, useIsDarkTheme, useThemeColors } from "@/theme/use-app-theme";
import { Link } from "expo-router";
import { SymbolView } from "expo-symbols";
import { useMemo } from "react";
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { formatBookDuration, formatSeriesBadgeLabel } from "./book-detail-formatters";
import BookRating from "./book-rating";

export type EditorialSeriesEntry = {
  id: string;
  name: string;
  sequence: string | null;
};

type Props = {
  libraryItemId: string | undefined;
  title: string;
  author: string | null;
  narrator: string | null;
  publishedYear: string | null;
  durationSeconds: number;
  coverURL: string | undefined;
  localCoverUri: string | null;
  seriesEntries: EditorialSeriesEntry[];
  isLocalOnly: boolean;
  isFinished: boolean;
  isFavorite: boolean;
  hasEbook: boolean;
  hasTranscript: boolean;
  journalItemInfo: SidecarItemInfo;
  onSeriesPress: (seriesId: string, seriesName: string) => void;
  onAuthorPress: (authorName: string) => void;
  onNarratorPress: (narratorName: string) => void;
  onEbookPress: () => void;
};

const FAVORITE_HEART_COLOR = "#d24d57";

export const EditorialHero = ({
  libraryItemId,
  title,
  author,
  narrator,
  publishedYear,
  durationSeconds,
  coverURL,
  localCoverUri,
  seriesEntries,
  isLocalOnly,
  isFinished,
  isFavorite,
  hasEbook,
  hasTranscript,
  journalItemInfo,
  onSeriesPress,
  onAuthorPress,
  onNarratorPress,
  onEbookPress,
}: Props) => {
  const themeColors = useThemeColors();
  const isDarkTheme = useIsDarkTheme();
  const ebookGreen = useEbookAccentColor();
  const { width: viewportWidth } = useWindowDimensions();
  const palette = useCoverPalette({ libraryItemId, coverUri: coverURL, localCoverUri });

  const coverSize = useMemo(
    () => Math.min(252, Math.max(200, Math.round(viewportWidth - 138))),
    [viewportWidth],
  );

  const trimmedAuthor = author?.trim() || null;
  const trimmedNarrator = narrator?.trim() || null;
  const trimmedYear = publishedYear?.trim() || null;
  const durationLabel = durationSeconds > 0 ? formatBookDuration(durationSeconds) : null;

  const hasMetadataLine = Boolean(durationLabel || trimmedYear || trimmedNarrator);
  const hasStatusPills = isFinished || isFavorite || hasEbook || hasTranscript;

  const coverFrameShadow = isDarkTheme
    ? "0 20px 44px rgba(0, 0, 0, 0.55)"
    : "0 18px 36px rgba(15, 23, 42, 0.2)";
  const coverBorderColor = isDarkTheme
    ? "rgba(255, 255, 255, 0.14)"
    : "rgba(15, 23, 42, 0.08)";

  return (
    <View style={{ alignItems: "center", paddingTop: 6 }}>
      {/* Centered Gallery Artwork */}
      <View
        style={{
          width: coverSize,
          height: coverSize,
          borderRadius: 16,
          borderCurve: "continuous",
          boxShadow: coverFrameShadow,
          backgroundColor: palette?.dominant ?? themeColors.surface,
        }}
      >
        <Link.AppleZoomTarget>
          <CoverImage
            libraryItemId={libraryItemId}
            coverUri={coverURL}
            localCoverUri={localCoverUri}
            variant="full"
            showFavoriteIndicator={false}
            showFinishedIndicator={false}
            showDownloadedIndicator={false}
            style={{
              width: coverSize,
              height: coverSize,
              borderRadius: 16,
              borderCurve: "continuous",
              borderWidth: StyleSheet.hairlineWidth,
              borderColor: coverBorderColor,
              backgroundColor: palette?.dominant ?? themeColors.surface,
            }}
            contentFit="cover"
            transition={250}
          />
        </Link.AppleZoomTarget>
      </View>

      {/* Series Kicker Pills */}
      {seriesEntries.length > 0 ? (
        <View
          style={{
            flexDirection: "row",
            flexWrap: "wrap",
            justifyContent: "center",
            gap: 6,
            marginTop: 16,
            paddingHorizontal: 8,
          }}
        >
          {seriesEntries.map((entry) => {
            const label = formatSeriesBadgeLabel(entry.name, entry.sequence);
            return (
              <Pressable
                key={`${entry.id}:${entry.sequence ?? "none"}`}
                onPress={() => onSeriesPress(entry.id, entry.name)}
                disabled={isLocalOnly}
                accessibilityRole="button"
                accessibilityLabel={`Open ${entry.name} series`}
                style={({ pressed }) => ({
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 4,
                  borderRadius: 999,
                  borderCurve: "continuous",
                  paddingHorizontal: 11,
                  paddingVertical: 5,
                  overflow: "hidden",
                  borderWidth: StyleSheet.hairlineWidth,
                  borderColor: themeColors.accent,
                  opacity: isLocalOnly ? 0.5 : pressed ? 0.78 : 1,
                })}
              >
                <View
                  pointerEvents="none"
                  style={[
                    StyleSheet.absoluteFill,
                    { backgroundColor: themeColors.accent, opacity: isDarkTheme ? 0.16 : 0.1 },
                  ]}
                />
                <Text
                  maxFontSizeMultiplier={COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER}
                  numberOfLines={1}
                  style={{
                    fontSize: 12,
                    fontWeight: "600",
                    color: themeColors.accent,
                    flexShrink: 1,
                  }}
                >
                  {label}
                </Text>
                {!isLocalOnly ? (
                  <SymbolView
                    name="chevron.right"
                    size={10}
                    weight="semibold"
                    tintColor={themeColors.accent}
                  />
                ) : null}
              </Pressable>
            );
          })}
        </View>
      ) : null}

      {/* Book Display Title */}
      <Text
        selectable
        numberOfLines={3}
        accessibilityRole="header"
        style={{
          marginTop: seriesEntries.length > 0 ? 10 : 18,
          fontSize: 24,
          lineHeight: 30,
          fontWeight: "700",
          letterSpacing: -0.3,
          color: themeColors.text,
          textAlign: "center",
          paddingHorizontal: 4,
        }}
      >
        {title}
      </Text>

      {/* Tappable Author Byline */}
      {trimmedAuthor ? (
        <Pressable
          onPress={() => onAuthorPress(trimmedAuthor)}
          disabled={isLocalOnly}
          accessibilityRole="button"
          accessibilityLabel={`More books by ${trimmedAuthor}`}
          hitSlop={6}
          style={({ pressed }) => ({
            marginTop: 6,
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "center",
            gap: 4,
            paddingHorizontal: 8,
            paddingVertical: 2,
            opacity: isLocalOnly ? 0.7 : pressed ? 0.7 : 1,
          })}
        >
          <Text
            numberOfLines={2}
            style={{
              fontSize: 16,
              lineHeight: 21,
              fontWeight: "600",
              color: isLocalOnly ? themeColors.textMuted : themeColors.accent,
              textAlign: "center",
              flexShrink: 1,
            }}
          >
            {trimmedAuthor}
          </Text>
          {!isLocalOnly ? (
            <SymbolView
              name="chevron.right"
              size={12}
              weight="semibold"
              tintColor={themeColors.accent}
            />
          ) : null}
        </Pressable>
      ) : null}

      {/* Subtle Metadata Line */}
      {hasMetadataLine ? (
        <View
          style={{
            marginTop: 8,
            flexDirection: "row",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "center",
            rowGap: 4,
            columnGap: 6,
            paddingHorizontal: 8,
          }}
        >
          {durationLabel ? (
            <Text
              style={{
                fontSize: 13,
                color: themeColors.textMuted,
                fontVariant: ["tabular-nums"],
              }}
            >
              {durationLabel}
            </Text>
          ) : null}

          {durationLabel && trimmedYear ? (
            <Text style={{ fontSize: 13, color: themeColors.textMuted }}>·</Text>
          ) : null}

          {trimmedYear ? (
            <Text
              style={{
                fontSize: 13,
                color: themeColors.textMuted,
                fontVariant: ["tabular-nums"],
              }}
            >
              {trimmedYear}
            </Text>
          ) : null}

          {(durationLabel || trimmedYear) && trimmedNarrator ? (
            <Text style={{ fontSize: 13, color: themeColors.textMuted }}>·</Text>
          ) : null}

          {trimmedNarrator ? (
            <Pressable
              onPress={() => onNarratorPress(trimmedNarrator)}
              disabled={isLocalOnly}
              accessibilityRole="button"
              accessibilityLabel={`Books narrated by ${trimmedNarrator}`}
              hitSlop={6}
              style={({ pressed }) => ({
                flexDirection: "row",
                alignItems: "center",
                gap: 3,
                opacity: isLocalOnly ? 0.75 : pressed ? 0.7 : 1,
                maxWidth: "100%",
              })}
            >
              <Text
                numberOfLines={1}
                style={{
                  fontSize: 13,
                  color: themeColors.textMuted,
                  flexShrink: 1,
                }}
              >
                Narrated by{" "}
                <Text
                  style={{
                    color: isLocalOnly ? themeColors.textMuted : themeColors.text,
                    fontWeight: "500",
                  }}
                >
                  {trimmedNarrator}
                </Text>
              </Text>
              {!isLocalOnly ? (
                <SymbolView
                  name="chevron.right"
                  size={10}
                  weight="semibold"
                  tintColor={themeColors.textMuted}
                />
              ) : null}
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {/* Clean Inline Format / Status Pills */}
      {hasStatusPills ? (
        <View
          style={{
            marginTop: 10,
            flexDirection: "row",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "center",
            gap: 7,
          }}
        >
          {isFinished ? (
            <View
              accessible
              accessibilityLabel="Finished"
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 4,
                borderRadius: 999,
                borderCurve: "continuous",
                paddingHorizontal: 9,
                paddingVertical: 4,
                overflow: "hidden",
                borderWidth: StyleSheet.hairlineWidth,
                borderColor: ebookGreen,
              }}
            >
              <View
                pointerEvents="none"
                style={[
                  StyleSheet.absoluteFill,
                  { backgroundColor: ebookGreen, opacity: isDarkTheme ? 0.16 : 0.1 },
                ]}
              />
              <SymbolView name="checkmark.circle.fill" size={12} tintColor={ebookGreen} />
              <Text
                maxFontSizeMultiplier={COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER}
                style={{ fontSize: 11, fontWeight: "600", color: ebookGreen }}
              >
                Finished
              </Text>
            </View>
          ) : null}

          {isFavorite ? (
            <View
              accessible
              accessibilityLabel="Favorite"
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 4,
                borderRadius: 999,
                borderCurve: "continuous",
                paddingHorizontal: 9,
                paddingVertical: 4,
                overflow: "hidden",
                borderWidth: StyleSheet.hairlineWidth,
                borderColor: FAVORITE_HEART_COLOR,
              }}
            >
              <View
                pointerEvents="none"
                style={[
                  StyleSheet.absoluteFill,
                  { backgroundColor: FAVORITE_HEART_COLOR, opacity: isDarkTheme ? 0.16 : 0.1 },
                ]}
              />
              <SymbolView name="heart.fill" size={11} tintColor={FAVORITE_HEART_COLOR} />
              <Text
                maxFontSizeMultiplier={COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER}
                style={{ fontSize: 11, fontWeight: "600", color: FAVORITE_HEART_COLOR }}
              >
                Favorite
              </Text>
            </View>
          ) : null}

          {hasEbook ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Ebook available. Open downloads"
              onPress={onEbookPress}
              style={({ pressed }) => ({
                flexDirection: "row",
                alignItems: "center",
                gap: 4,
                borderRadius: 999,
                borderCurve: "continuous",
                paddingHorizontal: 9,
                paddingVertical: 4,
                overflow: "hidden",
                borderWidth: StyleSheet.hairlineWidth,
                borderColor: ebookGreen,
                opacity: pressed ? 0.72 : 1,
              })}
            >
              <View
                pointerEvents="none"
                style={[
                  StyleSheet.absoluteFill,
                  { backgroundColor: ebookGreen, opacity: isDarkTheme ? 0.16 : 0.1 },
                ]}
              />
              <SymbolView name="book.badge.plus.fill" size={12} tintColor={ebookGreen} />
              <Text
                maxFontSizeMultiplier={COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER}
                style={{ fontSize: 11, fontWeight: "600", color: ebookGreen }}
              >
                EBook
              </Text>
            </Pressable>
          ) : null}

          {hasTranscript ? (
            <View
              accessible
              accessibilityLabel="Transcribed"
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 4,
                borderRadius: 999,
                borderCurve: "continuous",
                paddingHorizontal: 9,
                paddingVertical: 4,
                overflow: "hidden",
                borderWidth: StyleSheet.hairlineWidth,
                borderColor: themeColors.accent,
              }}
            >
              <View
                pointerEvents="none"
                style={[
                  StyleSheet.absoluteFill,
                  { backgroundColor: themeColors.accent, opacity: isDarkTheme ? 0.16 : 0.1 },
                ]}
              />
              <SymbolView name="pencil.and.scribble" size={11} tintColor={themeColors.accent} />
              <Text
                maxFontSizeMultiplier={COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER}
                style={{ fontSize: 11, fontWeight: "600", color: themeColors.accent }}
              >
                Transcribed
              </Text>
            </View>
          ) : null}
        </View>
      ) : null}

      {/* Centered Book Rating (auto-hides when LAABS Companion is unavailable) */}
      {!isLocalOnly ? (
        <View style={{ marginTop: 10, alignItems: "center" }}>
          <BookRating libraryItemId={libraryItemId} item={journalItemInfo} />
        </View>
      ) : null}
    </View>
  );
};
