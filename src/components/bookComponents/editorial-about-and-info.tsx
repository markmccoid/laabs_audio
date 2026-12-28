import type { ItemDetailsWithSummary } from "@/hooks/abs-data-hooks";
import { formatBytes } from "@/utils/formatUtils";
import { collectEbookFiles } from "./ebook-files";
import { COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER } from "@/theme/text-scaling";
import { useEbookAccentColor, useIsDarkTheme, useThemeColors } from "@/theme/use-app-theme";
import { SymbolView, type SFSymbol } from "expo-symbols";
import React, { useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { formatBookDuration, resolveAudioFilesTotalBytes } from "./book-detail-formatters";
import HtmlToMarkdown from "./HtmlToMarkdown";

type Props = {
  libraryItemId: string | undefined;
  description?: string | null;
  genres: string[];
  tags: string[];
  narrator: string | null;
  publishedYear: string | null;
  durationSeconds: number;
  book?: ItemDetailsWithSummary;
  hasTranscript: boolean;
  isLocalOnly: boolean;
  onGenrePress?: (genre: string) => void;
  onTagPress?: (tag: string) => void;
  onNarratorPress?: (narrator: string) => void;
  onEbookPress: () => void;
};

type InfoRow = {
  key: string;
  icon: SFSymbol;
  iconColor: string;
  label: string;
  value: string;
  valueColor: string;
  onPress?: () => void;
  accessibilityLabel?: string;
};

function summarizeFormats(formats: string[]) {
  const counts = new Map<string, number>();
  for (const format of formats) {
    const name = format.trim().replace(/^\./, "").toUpperCase();
    if (name) counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  const labels = Array.from(counts, ([name, count]) =>
    counts.size > 1 ? count + " × " + name : name,
  );
  return [formats.length, labels.join(", ")].filter(Boolean).join(" · ");
}

function getFileInfo(book?: ItemDetailsWithSummary) {
  const audio = book?.audioFiles ?? book?.media?.audioFiles ?? [];
  const audioCount = book?.numAudioFiles ?? book?.media?.numAudioFiles;
  const audioLabel = audio.length
    ? summarizeFormats(
        audio.map(
          (file) =>
            file.metadata?.ext ||
            file.metadata?.filename?.match(/\.([^.]+)$/)?.[1] ||
            file.format ||
            file.codec ||
            "",
        ),
      )
    : audioCount != null
      ? String(audioCount)
      : null;
  const rates = audio
    .filter((file) => file.bitRate > 0)
    .map((file) => Math.round(file.bitRate / 1000));
  const low = Math.min(...rates);
  const high = Math.max(...rates);
  const bitrate = rates.length ? (low === high ? String(low) : low + "–" + high) + " kbps" : null;
  const files = book?.libraryFiles;
  const total =
    files?.length && files.every((file) => file.metadata?.size >= 0)
      ? files.reduce((sum, file) => sum + file.metadata.size, 0)
      : book?.media?.size || resolveAudioFilesTotalBytes(audio);
  const ebooks = collectEbookFiles(book);
  const fallback = (book?.ebookFormat || book?.media?.ebookFormat || "")
    .replace(/^\./, "")
    .toUpperCase();
  const ebookLabel = ebooks.length
    ? summarizeFormats(
        ebooks.map((file) => file.filenameWithExt.match(/\.([^.]+)$/)?.[1] || fallback),
      )
    : fallback || (files ? "0" : null);
  return { audioLabel, bitrate, size: total ? formatBytes(total) : null, ebookLabel };
}

const COLLAPSED_DESCRIPTION_HEIGHT = 104;

export const EditorialAboutAndInfo = ({
  libraryItemId,
  description,
  genres,
  tags,
  narrator,
  publishedYear,
  durationSeconds,
  book,
  hasTranscript,
  isLocalOnly,
  onGenrePress,
  onTagPress,
  onNarratorPress,
  onEbookPress,
}: Props) => {
  const themeColors = useThemeColors();
  const isDarkTheme = useIsDarkTheme();
  const ebookGreen = useEbookAccentColor();
  const [expandedState, setExpandedState] = useState<{
    libraryItemId: string | undefined;
    expanded: boolean;
  }>({ libraryItemId, expanded: false });
  const isDescriptionExpanded =
    expandedState.libraryItemId === libraryItemId ? expandedState.expanded : false;

  const trimmedDescription = description?.trim() ?? "";
  const hasDescription = trimmedDescription.length > 0;
  const trimmedNarrator = narrator?.trim() || null;
  const trimmedYear = publishedYear?.trim() || null;
  const durationLabel = durationSeconds > 0 ? formatBookDuration(durationSeconds) : null;

  const infoRows = useMemo<InfoRow[]>(() => {
    const rows: InfoRow[] = [];

    if (trimmedNarrator) {
      const canOpenNarrator = !isLocalOnly && Boolean(onNarratorPress);
      rows.push({
        key: "narrator",
        icon: "person.wave.2.fill",
        iconColor: canOpenNarrator ? themeColors.accent : themeColors.textMuted,
        label: "Narrator",
        value: trimmedNarrator,
        valueColor: canOpenNarrator ? themeColors.accent : themeColors.text,
        onPress: canOpenNarrator ? () => onNarratorPress?.(trimmedNarrator) : undefined,
        accessibilityLabel: `Narrator ${trimmedNarrator}. Open books by this narrator`,
      });
    }

    if (trimmedYear) {
      rows.push({
        key: "published",
        icon: "calendar",
        iconColor: themeColors.textMuted,
        label: "Published",
        value: trimmedYear,
        valueColor: themeColors.text,
      });
    }

    if (durationLabel) {
      rows.push({
        key: "duration",
        icon: "clock",
        iconColor: themeColors.textMuted,
        label: "Duration",
        value: durationLabel,
        valueColor: themeColors.text,
      });
    }

    const { audioLabel, bitrate, size, ebookLabel } = getFileInfo(book);
    const details: [string, SFSymbol, string | null][] = [
      ["Audio files", "waveform", audioLabel],
      ["Bitrate", "speedometer", bitrate],
      ["Total size", "internaldrive", size],
    ];
    for (const [label, icon, value] of details) {
      if (value)
        rows.push({
          key: label,
          icon,
          iconColor: themeColors.textMuted,
          label,
          value,
          valueColor: themeColors.text,
        });
    }
    if (ebookLabel) {
      const available = ebookLabel !== "0";
      rows.push({
        key: "ebook",
        icon: "book",
        iconColor: available ? ebookGreen : themeColors.textMuted,
        label: "Ebooks",
        value: ebookLabel,
        valueColor: available ? ebookGreen : themeColors.text,
        onPress: available ? onEbookPress : undefined,
        accessibilityLabel: "Ebooks, " + ebookLabel + ". Open downloads",
      });
    }

    if (hasTranscript) {
      rows.push({
        key: "transcript",
        icon: "pencil.and.scribble",
        iconColor: themeColors.accent,
        label: "Transcript",
        value: "Available",
        valueColor: themeColors.accent,
      });
    }

    return rows;
  }, [
    durationLabel,
    ebookGreen,
    book,
    hasTranscript,
    isLocalOnly,
    onEbookPress,
    onNarratorPress,
    themeColors.accent,
    themeColors.text,
    themeColors.textMuted,
    trimmedNarrator,
    trimmedYear,
  ]);

  const renderChip = (value: string, key: string, onPress?: (item: string) => void) => {
    const content = (
      <>
        <View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFill,
            { backgroundColor: themeColors.accent, opacity: isDarkTheme ? 0.14 : 0.08 },
          ]}
        />
        <Text
          maxFontSizeMultiplier={COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER}
          numberOfLines={1}
          style={{ fontSize: 12, fontWeight: "500", color: themeColors.accent }}
        >
          {value}
        </Text>
      </>
    );

    const baseStyle = {
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: 999,
      borderCurve: "continuous" as const,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: themeColors.accent,
      overflow: "hidden" as const,
    };

    if (!onPress) {
      return (
        <View key={key} style={baseStyle}>
          {content}
        </View>
      );
    }

    return (
      <Pressable
        key={key}
        onPress={() => onPress(value)}
        accessibilityRole="button"
        accessibilityLabel={`Open ${value}`}
        style={({ pressed }) => ({
          ...baseStyle,
          opacity: pressed ? 0.78 : 1,
        })}
      >
        {content}
      </Pressable>
    );
  };

  return (
    <View style={{ marginTop: 24, gap: 20 }}>
      {/* About Section */}
      <View style={{ gap: 10 }}>
        <Text
          accessibilityRole="header"
          style={{ fontSize: 17, fontWeight: "700", color: themeColors.text }}
        >
          About
        </Text>
        <Pressable
          onPress={() => {
            if (!hasDescription) return;
            setExpandedState((prev) => ({
              libraryItemId,
              expanded: prev.libraryItemId === libraryItemId ? !prev.expanded : true,
            }));
          }}
          disabled={!hasDescription}
          accessibilityRole={hasDescription ? "button" : undefined}
          accessibilityState={hasDescription ? { expanded: isDescriptionExpanded } : undefined}
          style={({ pressed }) => ({
            borderRadius: 18,
            borderCurve: "continuous",
            backgroundColor: themeColors.surface,
            paddingHorizontal: 16,
            paddingVertical: 14,
            borderWidth: 1,
            borderColor: themeColors.border,
            opacity: hasDescription && pressed ? 0.92 : 1,
          })}
        >
          {hasDescription ? (
            <>
              <View
                style={{
                  maxHeight: isDescriptionExpanded ? undefined : COLLAPSED_DESCRIPTION_HEIGHT,
                  overflow: "hidden",
                }}
              >
                <HtmlToMarkdown html={trimmedDescription} textColor={themeColors.textMuted} />
              </View>
              <Text
                style={{
                  marginTop: 10,
                  fontSize: 13,
                  fontWeight: "600",
                  color: themeColors.accent,
                }}
              >
                {isDescriptionExpanded ? "Show less" : "Show more"}
              </Text>
            </>
          ) : (
            <Text style={{ fontSize: 14, lineHeight: 20, color: themeColors.textMuted }}>
              No description available yet.
            </Text>
          )}
        </Pressable>
      </View>

      {/* Genres & Tags */}
      {genres.length > 0 || tags.length > 0 ? (
        <View style={{ gap: 14 }}>
          {genres.length > 0 ? (
            <EditorialCollapsibleChipRow
              label="Genres"
              items={genres}
              keyPrefix="genre"
              renderChip={(value, key) => renderChip(value, key, onGenrePress)}
            />
          ) : null}

          {tags.length > 0 ? (
            <EditorialCollapsibleChipRow
              label="Tags"
              items={tags}
              keyPrefix="tag"
              renderChip={(value, key) => renderChip(value, key, onTagPress)}
            />
          ) : null}
        </View>
      ) : null}

      {/* Compact Book Info Card */}
      {infoRows.length > 0 ? (
        <View style={{ gap: 6 }}>
          <Text
            accessibilityRole="header"
            style={{ fontSize: 17, fontWeight: "700", color: themeColors.text }}
          >
            Book Info
          </Text>
          <View
            style={{
              borderRadius: 18,
              borderCurve: "continuous",
              backgroundColor: themeColors.surface,
              borderWidth: 1,
              borderColor: themeColors.border,
              overflow: "hidden",
            }}
          >
            {infoRows.map((row, index) => {
              const showDivider = index < infoRows.length - 1;
              const inner = (
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 6,
                    paddingHorizontal: 12,
                    paddingVertical: 5,
                    minHeight: row.onPress ? 40 : 30,
                  }}
                >
                  <View style={{ width: 20, alignItems: "center" }}>
                    <SymbolView name={row.icon} size={14} tintColor={row.iconColor} />
                  </View>
                  <Text
                    style={{
                      fontSize: 13,
                      fontWeight: "500",
                      color: themeColors.textMuted,
                      minWidth: 74,
                    }}
                  >
                    {row.label}
                  </Text>
                  <Text
                    selectable={!row.onPress}
                    style={{
                      flex: 1,
                      fontSize: 13,
                      fontWeight: row.onPress ? "600" : "500",
                      color: row.valueColor,
                      textAlign: "right",
                      fontVariant: ["tabular-nums"],
                    }}
                  >
                    {row.value}
                  </Text>
                  {row.onPress ? (
                    <SymbolView
                      name="chevron.right"
                      size={11}
                      weight="semibold"
                      tintColor={themeColors.textMuted}
                    />
                  ) : null}
                </View>
              );

              return (
                <View key={row.key}>
                  {row.onPress ? (
                    <Pressable
                      onPress={row.onPress}
                      accessibilityRole="button"
                      accessibilityLabel={row.accessibilityLabel ?? `${row.label}: ${row.value}`}
                      style={({ pressed }) => ({ opacity: pressed ? 0.72 : 1 })}
                    >
                      {inner}
                    </Pressable>
                  ) : (
                    inner
                  )}
                  {showDivider ? (
                    <View
                      style={{
                        height: StyleSheet.hairlineWidth,
                        backgroundColor: themeColors.border,
                        marginLeft: 38,
                      }}
                    />
                  ) : null}
                </View>
              );
            })}
          </View>
        </View>
      ) : null}
    </View>
  );
};

const CHIP_GAP = 8;
const CHIP_PADDING_H = 12;
const CHIP_FONT_SIZE = 12;

type ChipRowProps = {
  label: string;
  items: string[];
  keyPrefix: string;
  renderChip: (value: string, key: string) => React.ReactNode;
};

/**
 * Label on the left, chips filling the rest of the line. Collapsed by default
 * with a "+n" chip when chips overflow one line; pressing the label or "+n" expands.
 */
const EditorialCollapsibleChipRow = ({ label, items, keyPrefix, renderChip }: ChipRowProps) => {
  const themeColors = useThemeColors();
  const [isExpanded, setIsExpanded] = useState(false);
  const [availableWidth, setAvailableWidth] = useState(0);
  const [chipWidths, setChipWidths] = useState<Record<string, number>>({});
  const [plusWidth, setPlusWidth] = useState(0);
  const widthKey = (index: number, value: string) => `${index}:${value}`;

  const allMeasured =
    availableWidth > 0 &&
    plusWidth > 0 &&
    items.every((value, index) => chipWidths[widthKey(index, value)] != null);

  const visibleCount = useMemo(() => {
    if (!allMeasured) return items.length;
    let used = 0;
    for (let i = 0; i < items.length; i++) {
      const width = chipWidths[widthKey(i, items[i])] + (i > 0 ? CHIP_GAP : 0);
      const isLast = i === items.length - 1;
      const needed = used + width + (isLast ? 0 : CHIP_GAP + plusWidth);
      if (needed > availableWidth) return i;
      used += width;
    }
    return items.length;
  }, [allMeasured, availableWidth, chipWidths, items, plusWidth]);

  const hiddenCount = items.length - visibleCount;
  const canExpand = hiddenCount > 0 || isExpanded;
  const showAll = isExpanded || !allMeasured;
  const shownItems = showAll ? items : items.slice(0, visibleCount);

  const toggle = () => {
    if (!canExpand) return;
    setIsExpanded((prev) => !prev);
  };

  const plusChipStyle = {
    paddingHorizontal: CHIP_PADDING_H,
    paddingVertical: 6,
    borderRadius: 999,
    borderCurve: "continuous" as const,
    backgroundColor: themeColors.surface,
    borderWidth: 1,
    borderColor: themeColors.border,
  };

  return (
    <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 12 }}>
      <Pressable
        onPress={toggle}
        disabled={!canExpand}
        accessibilityRole="button"
        accessibilityState={{ expanded: isExpanded }}
        accessibilityLabel={`${label}${canExpand ? (isExpanded ? ", collapse" : ", expand") : ""}`}
        hitSlop={8}
        style={({ pressed }) => ({
          flexDirection: "row",
          alignItems: "center",
          gap: 4,
          minHeight: 28,
          minWidth: 62,
          opacity: pressed ? 0.7 : 1,
        })}
      >
        <Text style={{ fontSize: 15, fontWeight: "600", color: themeColors.text }}>{label}</Text>
        {canExpand ? (
          <SymbolView
            name={isExpanded ? "chevron.up" : "chevron.down"}
            size={11}
            weight="semibold"
            tintColor={themeColors.textMuted}
          />
        ) : null}
      </Pressable>

      <View
        style={{ flex: 1, minHeight: 28, justifyContent: "center" }}
        onLayout={(e) => setAvailableWidth(e.nativeEvent.layout.width)}
      >
        <View
          style={{
            flexDirection: "row",
            flexWrap: showAll ? "wrap" : "nowrap",
            gap: CHIP_GAP,
            overflow: "hidden",
            opacity: allMeasured || isExpanded ? 1 : 0,
          }}
        >
          {shownItems.map((value, index) => renderChip(value, `${keyPrefix}-${value}-${index}`))}
          {!isExpanded && allMeasured && hiddenCount > 0 ? (
            <Pressable
              onPress={toggle}
              accessibilityRole="button"
              accessibilityLabel={`Show ${hiddenCount} more ${label.toLowerCase()}`}
              style={({ pressed }) => ({
                ...plusChipStyle,
                opacity: pressed ? 0.82 : 1,
              })}
            >
              <Text
                maxFontSizeMultiplier={COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER}
                style={{
                  fontSize: CHIP_FONT_SIZE,
                  fontWeight: "600",
                  color: themeColors.textMuted,
                }}
              >
                +{hiddenCount}
              </Text>
            </Pressable>
          ) : null}
        </View>

        <View
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            opacity: 0,
            flexDirection: "row",
          }}
        >
          {items.map((value, index) => (
            <View
              key={`${keyPrefix}-measure-${value}-${index}`}
              onLayout={(e) => {
                const width = e.nativeEvent.layout.width;
                const k = widthKey(index, value);
                setChipWidths((prev) => (prev[k] === width ? prev : { ...prev, [k]: width }));
              }}
              style={{ alignSelf: "flex-start" }}
            >
              {renderChip(value, `${keyPrefix}-measure-chip-${index}`)}
            </View>
          ))}
          <View
            onLayout={(e) => setPlusWidth(e.nativeEvent.layout.width)}
            style={[plusChipStyle, { alignSelf: "flex-start" }]}
          >
            <Text
              maxFontSizeMultiplier={COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER}
              style={{ fontSize: CHIP_FONT_SIZE, fontWeight: "600" }}
            >
              +{Math.max(99, items.length)}
            </Text>
          </View>
        </View>
      </View>
    </View>
  );
};
