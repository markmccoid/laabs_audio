import { useThemeColors } from "@/theme/use-app-theme";
import React from "react";
import { SymbolView } from "expo-symbols";
import { Pressable, Text, View } from "react-native";
import HtmlToMarkdown from "./HtmlToMarkdown";

type Props = {
  title?: string | null;
  description?: string | null;
  genres?: string[];
  tags?: string[];
  maxLines?: number;
  onGenrePress?: (genre: string) => void;
  onTagPress?: (tag: string) => void;
};

const BookDetails = ({
  title,
  description,
  genres,
  tags,
  maxLines = 4,
  onGenrePress,
  onTagPress,
}: Props) => {
  const themeColors = useThemeColors();
  const [isExpanded, setIsExpanded] = React.useState(false);
  const headingTitle = title?.trim() || "Description";
  const trimmedDescription = description?.trim() ?? "";
  const hasDescription = trimmedDescription.length > 0;
  const resolvedGenres = genres ?? [];
  const resolvedTags = tags ?? [];

  const renderChip = (
    value: string,
    key: string,
    onPress?: (value: string) => void,
  ) => {
    const chipContent = (
      <Text selectable style={{ fontSize: 12, color: themeColors.accent }}>
        {value}
      </Text>
    );

    if (!onPress) {
      return (
        <View
          key={key}
          style={{
            paddingHorizontal: 12,
            paddingVertical: 6,
            borderRadius: 999,
            backgroundColor: themeColors.surface,
            borderWidth: 1,
            borderColor: themeColors.accent,
          }}
        >
          {chipContent}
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
          paddingHorizontal: 12,
          paddingVertical: 6,
          borderRadius: 999,
          borderCurve: "continuous",
          backgroundColor: themeColors.surface,
          borderWidth: 1,
          borderColor: themeColors.accent,
          opacity: pressed ? 0.82 : 1,
        })}
      >
        {chipContent}
      </Pressable>
    );
  };

  const handleToggle = () => {
    if (!hasDescription) return;
    setIsExpanded((prev) => !prev);
  };

  return (
    <View style={{ gap: 16 }}>
      <View style={{ gap: 10 }}>
        <Text selectable style={{ fontSize: 16, fontWeight: "600", color: themeColors.text }}>
          {headingTitle}
        </Text>
        <Pressable
          onPress={handleToggle}
          disabled={!hasDescription}
          style={({ pressed }) => ({
            borderRadius: 18,
            borderCurve: "continuous",
            backgroundColor: themeColors.surface,
            padding: 14,
            borderWidth: 1,
            borderColor: themeColors.border,
            boxShadow: "0 10px 22px rgba(15, 23, 42, 0.08)",
            opacity: pressed ? 0.9 : 1,
          })}
        >
          {hasDescription ? (
            <View
              style={{
                maxHeight: isExpanded ? undefined : maxLines * 20 + 4,
                overflow: "hidden",
              }}
            >
              <HtmlToMarkdown html={trimmedDescription} textColor={themeColors.textMuted} />
            </View>
          ) : (
            <Text selectable style={{ fontSize: 14, lineHeight: 20, color: themeColors.textMuted }}>
              No description available yet.
            </Text>
          )}
          {hasDescription ? (
            <Text selectable style={{ marginTop: 8, fontSize: 12, color: themeColors.textMuted }}>
              {isExpanded ? "Tap to collapse" : "Tap to expand"}
            </Text>
          ) : (
            <Text selectable style={{ marginTop: 8, fontSize: 12, color: themeColors.textMuted }}>
              Description will appear here when available.
            </Text>
          )}
        </Pressable>
      </View>

      <CollapsibleChipRow
        label="Genres"
        items={resolvedGenres}
        keyPrefix="genre"
        emptyText="No genres listed."
        renderChip={(value, key) => renderChip(value, key, onGenrePress)}
      />

      <CollapsibleChipRow
        label="Tags"
        items={resolvedTags}
        keyPrefix="tag"
        emptyText="No tags listed."
        renderChip={(value, key) => renderChip(value, key, onTagPress)}
      />
    </View>
  );
};

export default BookDetails;

const CHIP_GAP = 8;
const CHIP_PADDING_H = 12;
const CHIP_FONT_SIZE = 12;

type ChipRowProps = {
  label: string;
  items: string[];
  keyPrefix: string;
  emptyText: string;
  renderChip: (value: string, key: string) => React.ReactNode;
};

/**
 * Label on the left, chips filling the rest of the line. Collapsed (default) it shows
 * only the chips that fit on one line plus a "+n" chip for the rest; pressing the
 * label or the "+n" chip expands it to wrap all chips.
 */
const CollapsibleChipRow = ({ label, items, keyPrefix, emptyText, renderChip }: ChipRowProps) => {
  const themeColors = useThemeColors();
  const [isExpanded, setIsExpanded] = React.useState(false);
  const [availableWidth, setAvailableWidth] = React.useState(0);
  // Keyed by `${index}:${value}` so a changed item list never reuses stale widths.
  const [chipWidths, setChipWidths] = React.useState<Record<string, number>>({});
  const [plusWidth, setPlusWidth] = React.useState(0);
  const widthKey = (index: number, value: string) => `${index}:${value}`;

  const hasItems = items.length > 0;
  const allMeasured =
    availableWidth > 0 &&
    plusWidth > 0 &&
    items.every((value, i) => chipWidths[widthKey(i, value)] != null);

  const visibleCount = React.useMemo(() => {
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
          opacity: pressed ? 0.7 : 1,
        })}
      >
        <Text style={{ fontSize: 16, fontWeight: "600", color: themeColors.text }}>{label}</Text>
        {canExpand ? (
          <SymbolView
            name={isExpanded ? "chevron.up" : "chevron.down"}
            size={12}
            weight="semibold"
            tintColor={themeColors.textMuted}
          />
        ) : null}
      </Pressable>

      <View
        style={{ flex: 1, minHeight: 28, justifyContent: "center" }}
        onLayout={(e) => setAvailableWidth(e.nativeEvent.layout.width)}
      >
        {hasItems ? (
          <View
            style={{
              flexDirection: "row",
              flexWrap: showAll ? "wrap" : "nowrap",
              gap: CHIP_GAP,
              overflow: "hidden",
              // Hide the unmeasured first pass to avoid a flash of overflowing chips.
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
                  style={{
                    fontSize: CHIP_FONT_SIZE,
                    color: themeColors.textMuted,
                  }}
                >
                  +{hiddenCount}
                </Text>
              </Pressable>
            ) : null}
          </View>
        ) : (
          <Text selectable style={{ fontSize: 13, color: themeColors.textMuted }}>
            {emptyText}
          </Text>
        )}

        {/* Off-screen measurement pass: natural width of each chip and the "+n" chip. */}
        {hasItems ? (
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
              <Text style={{ fontSize: CHIP_FONT_SIZE }}>+{Math.max(99, items.length)}</Text>
            </View>
          </View>
        ) : null}
      </View>
    </View>
  );
};
