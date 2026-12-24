import { SymbolView } from "expo-symbols";
import { useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import type { ListeningSessionRow } from "@/data/sqlite/listening-sessions-repository";
import {
  formatListeningTime,
  formatShortDate,
  speakListeningTime,
  speakPosition,
} from "@/listening-stats/format-listening";
import { dayKey } from "@/listening-stats/listening-days";
import { sessionListeningSeconds } from "@/listening-stats/listening-stats";
import { describeSession, type SessionChapter } from "@/listening-stats/session-details";
import { useIsDarkTheme, useThemeColors } from "@/theme/use-app-theme";
import { formatSeconds } from "@/utils/formatUtils";

const formatPosition = (seconds: number) => formatSeconds(seconds, "compact") ?? "00:00";

const formatTime = (date: Date) =>
  date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

const formatPercent = (fraction: number) =>
  fraction < 0.01 ? "under 1%" : `${Math.round(fraction * 100)}%`;

/** Gray over the card color, so rows alternate in either theme. */
const SHADE_LIGHT = "rgba(0, 0, 0, 0.045)";
const SHADE_DARK = "rgba(255, 255, 255, 0.07)";

/** Longer chapter names may be cut short in the row, so the details repeat them in full. */
const MAX_ROW_CHAPTERS_LENGTH = 24;

const DetailLine = ({
  label,
  value,
  spokenValue = value,
}: {
  label: string;
  value: string;
  spokenValue?: string;
}) => {
  const themeColors = useThemeColors();
  return (
    <View
      accessible
      accessibilityLabel={`${label}: ${spokenValue}`}
      style={{ flexDirection: "row", justifyContent: "space-between", gap: 12 }}
    >
      <Text style={{ color: themeColors.textMuted, fontSize: 13 }}>{label}</Text>
      <Text
        style={{
          flexShrink: 1,
          textAlign: "right",
          color: themeColors.text,
          fontSize: 13,
          fontVariant: ["tabular-nums"],
        }}
      >
        {value}
      </Text>
    </View>
  );
};

/** One session: when, how long and which part of the book. Tapping shows the rest. */
export const SessionRow = ({
  session,
  chapters,
  isShaded,
}: {
  session: ListeningSessionRow;
  chapters: readonly SessionChapter[];
  isShaded: boolean;
}) => {
  const themeColors = useThemeColors();
  const isDark = useIsDarkTheme();
  const [isExpanded, setIsExpanded] = useState(false);
  const details = useMemo(() => describeSession(session, chapters), [chapters, session]);
  const seconds = sessionListeningSeconds(session);
  const started = new Date(session.startedAt);
  const ended = new Date(details.endedAt);
  const when = `${formatShortDate(started)}, ${formatTime(started)}`;
  const coveredPercent =
    details.coveredFraction !== null ? `${formatPercent(details.coveredFraction)} of book` : null;
  const endedLabel =
    dayKey(started) === dayKey(ended)
      ? formatTime(ended)
      : `${formatShortDate(ended)}, ${formatTime(ended)}`;

  return (
    <View
      style={{
        paddingHorizontal: 14,
        backgroundColor: isShaded ? (isDark ? SHADE_DARK : SHADE_LIGHT) : undefined,
      }}
    >
      <Pressable
        onPress={() => setIsExpanded((value) => !value)}
        accessibilityRole="button"
        accessibilityState={{ expanded: isExpanded }}
        accessibilityLabel={[
          when,
          `listened ${speakListeningTime(seconds)}`,
          `from ${speakPosition(details.startSeconds)} to ${speakPosition(details.endSeconds)}`,
          details.chapters,
          session.deviceName,
        ]
          .filter(Boolean)
          .join(", ")}
        style={({ pressed }) => ({
          flexDirection: "row",
          alignItems: "center",
          gap: 10,
          paddingVertical: 10,
          opacity: pressed ? 0.6 : 1,
        })}
      >
        <View style={{ flex: 1, gap: 3 }}>
          <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 12 }}>
            <Text style={{ flexShrink: 1, color: themeColors.text, fontSize: 15 }}>{when}</Text>
            <Text
              style={{ color: themeColors.text, fontSize: 15, fontVariant: ["tabular-nums"] }}
            >
              {formatListeningTime(seconds)}
            </Text>
          </View>
          <Text
            numberOfLines={2}
            style={{ color: themeColors.text, fontSize: 13, fontVariant: ["tabular-nums"] }}
          >
            {`${formatPosition(details.startSeconds)} → ${formatPosition(details.endSeconds)}`}
            {details.chapters ? (
              <Text style={{ color: themeColors.textMuted }}>{` · ${details.chapters}`}</Text>
            ) : null}
          </Text>
          {session.deviceName ? (
            <Text numberOfLines={1} style={{ color: themeColors.textMuted, fontSize: 12 }}>
              {session.deviceName}
            </Text>
          ) : null}
        </View>
        <SymbolView
          name={isExpanded ? "chevron.up" : "chevron.down"}
          size={12}
          tintColor={themeColors.textMuted}
        />
      </Pressable>
      {isExpanded ? (
        <View style={{ gap: 6, paddingBottom: 12, paddingRight: 22 }}>
          {details.chapters && details.chapters.length > MAX_ROW_CHAPTERS_LENGTH ? (
            <DetailLine label="Chapters" value={details.chapters} />
          ) : null}
          <DetailLine label="Ended" value={endedLabel} />
          {details.coveredSeconds !== null ? (
            <DetailLine
              label="Covered"
              value={[formatListeningTime(details.coveredSeconds), coveredPercent]
                .filter(Boolean)
                .join(" · ")}
              spokenValue={[speakListeningTime(details.coveredSeconds), coveredPercent]
                .filter(Boolean)
                .join(", ")}
            />
          ) : null}
          {details.speed !== null ? (
            <DetailLine
              label="Approximate speed"
              value={`${details.speed.toFixed(1)}x`}
              spokenValue={`${details.speed.toFixed(1)} times`}
            />
          ) : null}
          {details.playedFrom ? <DetailLine label="Played" value={details.playedFrom} /> : null}
        </View>
      ) : null}
    </View>
  );
};
