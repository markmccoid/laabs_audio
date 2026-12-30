import type { ItemDetailsWithSummary } from "@/hooks/abs-data-hooks";
import { useEbookAccentColor, useThemeColors } from "@/theme/use-app-theme";
import { SymbolView } from "expo-symbols";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { formatBookDuration } from "../book-detail-formatters";
import { getFileInfo } from "../editorial-about-and-info";
import { ExpandableDescription } from "../expandable-description";
import { Eyebrow, OpenFolioSection } from "./open-folio-section";

/** Six lines, plus the space around a paragraph. */
const COLLAPSED_DESCRIPTION_HEIGHT = 134;
const COLLAPSED_TERM_COUNT = 8;

const Description = ({
  html,
  onCollapse,
}: {
  html: string;
  onCollapse: (pageY: number) => void;
}) => {
  const colors = useThemeColors();
  return (
    <ExpandableDescription
      key={html}
      html={html}
      textColor={colors.text}
      collapsedHeight={COLLAPSED_DESCRIPTION_HEIGHT}
      onCollapse={onCollapse}
      style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })}
      renderLabel={({ isExpanded, canExpand }) =>
        canExpand ? (
          <Text style={{ marginTop: 8, fontSize: 14, fontWeight: "600", color: colors.accent }}>
            {isExpanded ? "Read less" : "Read more"}
          </Text>
        ) : null
      }
    />
  );
};

/** Genres or tags as a run of links rather than a row of pills. */
const Terms = ({
  label,
  items,
  onPress,
}: {
  label: string;
  items: string[];
  onPress?: (item: string) => void;
}) => {
  const colors = useThemeColors();
  const [isExpanded, setIsExpanded] = useState(false);
  if (!items.length) return null;

  const shown = isExpanded ? items : items.slice(0, COLLAPSED_TERM_COUNT);
  const hiddenCount = items.length - shown.length;

  return (
    <View style={{ gap: 2 }}>
      <Eyebrow>{label}</Eyebrow>
      <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: 18 }}>
        {shown.map((item, index) => (
          <Pressable
            key={`${item}-${index}`}
            disabled={!onPress}
            onPress={() => onPress?.(item)}
            accessibilityRole={onPress ? "link" : undefined}
            style={({ pressed }) => ({
              minHeight: 36,
              justifyContent: "center",
              opacity: pressed ? 0.6 : 1,
            })}
          >
            <Text
              style={{
                fontSize: 15,
                fontWeight: "500",
                color: onPress ? colors.accent : colors.text,
              }}
            >
              {item}
            </Text>
          </Pressable>
        ))}
        {hiddenCount > 0 ? (
          <Pressable
            onPress={() => setIsExpanded(true)}
            accessibilityRole="button"
            accessibilityLabel={`Show ${hiddenCount} more ${label.toLowerCase()}`}
            style={({ pressed }) => ({
              minHeight: 36,
              justifyContent: "center",
              opacity: pressed ? 0.6 : 1,
            })}
          >
            <Text style={{ fontSize: 15, fontWeight: "600", color: colors.textMuted }}>
              {hiddenCount} more
            </Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
};

type FactProps = {
  label: string;
  value: string;
  valueColor?: string;
  wide?: boolean;
  onPress?: () => void;
  accessibilityHint?: string;
};

const Fact = ({ label, value, valueColor, wide, onPress, accessibilityHint }: FactProps) => {
  const colors = useThemeColors();
  const color = valueColor ?? colors.text;
  return (
    <Pressable
      accessible
      disabled={!onPress}
      onPress={onPress}
      accessibilityRole={onPress ? "button" : undefined}
      accessibilityLabel={`${label}: ${value}`}
      accessibilityHint={accessibilityHint}
      hitSlop={{ top: 6, bottom: 6 }}
      style={({ pressed }) => ({
        width: wide ? "100%" : "50%",
        paddingRight: 12,
        gap: 3,
        opacity: pressed ? 0.6 : 1,
      })}
    >
      <Eyebrow>{label}</Eyebrow>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
        <Text
          style={{
            flexShrink: 1,
            fontSize: 16,
            fontWeight: "500",
            fontVariant: ["tabular-nums"],
            color,
          }}
        >
          {value}
        </Text>
        {onPress ? (
          <SymbolView name="chevron.right" size={11} weight="semibold" tintColor={color} />
        ) : null}
      </View>
    </Pressable>
  );
};

type Props = {
  description?: string | null;
  genres: string[];
  tags: string[];
  narrator: string | null;
  publishedYear: string | null;
  durationSeconds: number;
  book?: ItemDetailsWithSummary;
  hasTranscript: boolean;
  onGenrePress?: (genre: string) => void;
  onTagPress?: (tag: string) => void;
  onNarratorPress?: (narrator: string) => void;
  onEbookPress: () => void;
  onDescriptionCollapse: (pageY: number) => void;
};

export const OpenFolioAbout = ({
  description,
  genres,
  tags,
  narrator,
  publishedYear,
  durationSeconds,
  book,
  hasTranscript,
  onGenrePress,
  onTagPress,
  onNarratorPress,
  onEbookPress,
  onDescriptionCollapse,
}: Props) => {
  const colors = useThemeColors();
  const ebookGreen = useEbookAccentColor();
  const html = description?.trim();
  const narratorName = narrator?.trim();
  const year = publishedYear?.trim();
  const { audioLabel, bitrate, size, ebookLabel } = getFileInfo(book);
  const hasEbook = Boolean(ebookLabel) && ebookLabel !== "0";

  const facts: FactProps[] = [];
  if (narratorName) {
    facts.push({
      label: "Narrator",
      value: narratorName,
      wide: true,
      ...(onNarratorPress
        ? {
            valueColor: colors.accent,
            onPress: () => onNarratorPress(narratorName),
            accessibilityHint: "Opens books by this narrator",
          }
        : {}),
    });
  }
  if (year) facts.push({ label: "Published", value: year });
  if (durationSeconds > 0) {
    facts.push({ label: "Duration", value: formatBookDuration(durationSeconds) });
  }
  if (audioLabel) facts.push({ label: "Audio files", value: audioLabel });
  if (bitrate) facts.push({ label: "Bitrate", value: bitrate });
  if (size) facts.push({ label: "Total size", value: size });
  if (ebookLabel && hasEbook) {
    facts.push({
      label: "Ebooks",
      value: ebookLabel,
      valueColor: ebookGreen,
      onPress: onEbookPress,
      accessibilityHint: "Opens downloads",
    });
  }
  if (hasTranscript) facts.push({ label: "Transcript", value: "Available" });

  return (
    <>
      <OpenFolioSection title="About">
        {html ? (
          <Description html={html} onCollapse={onDescriptionCollapse} />
        ) : (
          <Text style={{ fontSize: 14, lineHeight: 20, color: colors.textMuted }}>
            No description available yet.
          </Text>
        )}
        <Terms label="Genres" items={genres} onPress={onGenrePress} />
        <Terms label="Tags" items={tags} onPress={onTagPress} />
      </OpenFolioSection>

      {facts.length > 0 ? (
        <OpenFolioSection title="Book Info">
          <View style={{ flexDirection: "row", flexWrap: "wrap", rowGap: 18 }}>
            {facts.map((fact) => (
              <Fact key={fact.label} {...fact} />
            ))}
          </View>
        </OpenFolioSection>
      ) : null}
    </>
  );
};
