import { router } from "expo-router";
import { SymbolView } from "expo-symbols";
import { useMemo, type ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import {
  formatDays,
  formatListeningTime,
  formatShortDate,
  speakListeningTime,
} from "@/listening-stats/format-listening";
import { daysBetween } from "@/listening-stats/listening-days";
import {
  computeBookListeningStats,
  type BookListeningStats,
} from "@/listening-stats/listening-stats";
import { useBookListeningSessions } from "@/listening-stats/use-listening-stats";
import { useThemeColors } from "@/theme/use-app-theme";
import { ListeningBars } from "./listening-bars";
import { StatValue } from "./stat-pieces";

export const describeBookOutcome = (
  stats: BookListeningStats,
  options: { isFinished: boolean; finishedAt: number | null },
) => {
  if (options.isFinished) {
    if (!options.finishedAt) return null;
    const finished = new Date(options.finishedAt);
    const days = daysBetween(new Date(stats.firstListenedAt), finished) + 1;
    // Marked finished before this listen (a re-read): there is no span to report.
    return days >= 1
      ? `Finished ${formatShortDate(finished)}, in ${formatDays(days)}`
      : `Finished ${formatShortDate(finished)}`;
  }
  return stats.projectedFinish
    ? `At this week's pace you'll finish around ${formatShortDate(stats.projectedFinish)}`
    : null;
};

type Props = {
  libraryItemId: string | undefined;
  bookPaletteKey?: string;
  positionSeconds: number;
  durationSeconds: number;
  isFinished: boolean;
  finishedAt: number | null;
  /** Replaces the heading and box, for a page that frames its own sections. */
  renderSection?: (content: ReactNode) => ReactNode;
};

/** The book page's listening summary. Shows nothing until the book has been listened to. */
export const BookListeningCard = ({
  libraryItemId,
  bookPaletteKey,
  positionSeconds,
  durationSeconds,
  isFinished,
  finishedAt,
  renderSection,
}: Props) => {
  const themeColors = useThemeColors();
  const { sessions } = useBookListeningSessions(libraryItemId);
  // The position moves every second during playback; the projection only needs minutes.
  const positionMinute = Math.floor(positionSeconds / 60) * 60;
  const stats = useMemo(
    () =>
      sessions
        ? computeBookListeningStats(sessions, {
            positionSeconds: positionMinute,
            durationSeconds,
            isFinished,
          })
        : null,
    [durationSeconds, isFinished, positionMinute, sessions],
  );
  if (!stats || !libraryItemId) return null;

  const outcome = describeBookOutcome(stats, { isFinished, finishedAt });
  const lastBar = stats.bars[stats.bars.length - 1];
  const lastLabel =
    daysBetween(lastBar.end, new Date()) === 0 ? "Today" : formatShortDate(lastBar.end);

  const content = (
    <Pressable
      onPress={() =>
        router.push({
          pathname: "/book-listening",
          params: {
            libraryItemId,
            bookPaletteKey,
            positionSeconds: String(Math.floor(positionSeconds)),
            durationSeconds: String(Math.floor(durationSeconds)),
            isFinished: isFinished ? "1" : "0",
            ...(finishedAt ? { finishedAt: String(finishedAt) } : {}),
          },
        })
      }
      accessibilityRole="button"
      accessibilityLabel={[
        `Your listening: ${speakListeningTime(stats.totalSeconds)} over ${formatDays(stats.listeningDays)}`,
        outcome,
      ]
        .filter(Boolean)
        .join(". ")}
      accessibilityHint="Opens listening details for this book"
      style={({ pressed }) => [
        { gap: 14, opacity: pressed ? 0.9 : 1 },
        !renderSection && {
          borderRadius: 18,
          borderCurve: "continuous",
          backgroundColor: themeColors.surface,
          padding: 14,
          borderWidth: 1,
          borderColor: themeColors.border,
          boxShadow: "0 10px 22px rgba(15, 23, 42, 0.08)",
        },
      ]}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <StatValue value={formatListeningTime(stats.totalSeconds)} label="Listened" />
        <StatValue
          value={String(stats.listeningDays)}
          label={stats.listeningDays === 1 ? "Day" : "Days"}
        />
        <StatValue
          value={formatListeningTime(stats.secondsPerListeningDay)}
          label="Per listening day"
        />
        <SymbolView name="chevron.right" size={14} tintColor={themeColors.textMuted} />
      </View>
      {stats.bars.length > 1 ? (
        <View style={{ gap: 6 }}>
          <ListeningBars
            height={44}
            bars={stats.bars.map((bar) => ({
              key: bar.key,
              seconds: bar.seconds,
              accessibilityLabel: formatShortDate(bar.start),
            }))}
          />
          <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
            <Text style={{ color: themeColors.textMuted, fontSize: 11 }}>
              {formatShortDate(stats.bars[0].start)}
            </Text>
            <Text style={{ color: themeColors.textMuted, fontSize: 11 }}>{lastLabel}</Text>
          </View>
        </View>
      ) : null}
      {outcome ? (
        <Text style={{ color: themeColors.textMuted, fontSize: 13, lineHeight: 18 }}>
          {outcome}
        </Text>
      ) : null}
    </Pressable>
  );
  if (renderSection) return renderSection(content);

  return (
    <View style={{ gap: 10, marginTop: 16 }}>
      <Text
        accessibilityRole="header"
        style={{ fontSize: 16, fontWeight: "600", color: themeColors.text }}
      >
        Your listening
      </Text>
      {content}
    </View>
  );
};
