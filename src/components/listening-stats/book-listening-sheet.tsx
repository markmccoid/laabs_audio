import { useLocalSearchParams } from "expo-router";
import { useMemo, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { ListeningSessionRow } from "@/data/sqlite/listening-sessions-repository";
import {
  formatDays,
  formatListeningTime,
  formatShortDate,
  speakListeningTime,
} from "@/listening-stats/format-listening";
import {
  buildPositionPoints,
  computeBookListeningStats,
  sessionListeningSeconds,
} from "@/listening-stats/listening-stats";
import { useBookListeningSessions } from "@/listening-stats/use-listening-stats";
import { useThemeColors } from "@/theme/use-app-theme";
import { describeBookOutcome } from "./book-listening-card";
import { PositionChart } from "./position-chart";
import { SectionHeading, StatsCard, StatValue } from "./stat-pieces";

const COLLAPSED_SESSION_COUNT = 5;

const SessionRow = ({ session, isLast }: { session: ListeningSessionRow; isLast: boolean }) => {
  const themeColors = useThemeColors();
  const started = new Date(session.startedAt);
  const seconds = sessionListeningSeconds(session);
  const when = `${formatShortDate(started)}, ${started.toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
  })}`;
  return (
    <View
      accessible
      accessibilityLabel={[when, speakListeningTime(seconds), session.deviceName]
        .filter(Boolean)
        .join(", ")}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        paddingVertical: 10,
        borderBottomWidth: isLast ? 0 : 1,
        borderBottomColor: themeColors.border,
      }}
    >
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ color: themeColors.text, fontSize: 15 }}>{when}</Text>
        {session.deviceName ? (
          <Text numberOfLines={1} style={{ color: themeColors.textMuted, fontSize: 12 }}>
            {session.deviceName}
          </Text>
        ) : null}
      </View>
      <Text style={{ color: themeColors.text, fontSize: 15, fontVariant: ["tabular-nums"] }}>
        {formatListeningTime(seconds)}
      </Text>
    </View>
  );
};

export const BookListeningSheet = () => {
  const themeColors = useThemeColors();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{
    libraryItemId?: string;
    positionSeconds?: string;
    durationSeconds?: string;
    isFinished?: string;
    finishedAt?: string;
  }>();
  const durationSeconds = Number(params.durationSeconds) || 0;
  const positionSeconds = Number(params.positionSeconds) || 0;
  const isFinished = params.isFinished === "1";
  const { sessions, readError } = useBookListeningSessions(params.libraryItemId);
  const [showsAll, setShowsAll] = useState(false);

  const stats = useMemo(
    () =>
      sessions
        ? computeBookListeningStats(sessions, { positionSeconds, durationSeconds, isFinished })
        : null,
    [durationSeconds, isFinished, positionSeconds, sessions],
  );
  const points = useMemo(() => (stats ? buildPositionPoints(stats.sessions) : []), [stats]);
  const outcome = stats
    ? describeBookOutcome(stats, { isFinished, finishedAt: Number(params.finishedAt) || null })
    : null;
  const visibleSessions = stats
    ? showsAll
      ? stats.sessions
      : stats.sessions.slice(0, COLLAPSED_SESSION_COUNT)
    : [];

  return (
    <View collapsable={false} style={{ flex: 1, backgroundColor: themeColors.bg }}>
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 24, gap: 20 }}
      >
        {!stats ? (
          sessions || readError ? (
            <Text style={{ color: themeColors.textMuted, fontSize: 15, textAlign: "center" }}>
              {readError ? "Couldn't load your listening." : "No listening yet."}
            </Text>
          ) : (
            <ActivityIndicator color={themeColors.accent} />
          )
        ) : (
          <>
            <StatsCard>
              <PositionChart
                points={points}
                durationSeconds={durationSeconds}
                projectedFinish={stats.projectedFinish}
              />
              {outcome ? (
                <Text style={{ color: themeColors.textMuted, fontSize: 13, lineHeight: 18 }}>
                  {outcome}
                </Text>
              ) : null}
            </StatsCard>

            <StatsCard>
              <View style={{ flexDirection: "row", gap: 12 }}>
                <StatValue
                  value={formatListeningTime(stats.totalSeconds)}
                  label="Time listened"
                  accessibilityLabel={`Time listened: ${speakListeningTime(stats.totalSeconds)}`}
                />
                <StatValue
                  value={stats.averageSpeed ? `${stats.averageSpeed.toFixed(1)}x` : "—"}
                  label="Average speed"
                  accessibilityLabel={
                    stats.averageSpeed
                      ? `Average speed: ${stats.averageSpeed.toFixed(1)} times`
                      : "Average speed: not known"
                  }
                />
              </View>
              <View style={{ flexDirection: "row", gap: 12 }}>
                <StatValue
                  value={`${stats.listeningDays} of ${formatDays(stats.spanDays)}`}
                  label="Days with listening"
                />
                <StatValue
                  value={
                    stats.longestSession
                      ? formatListeningTime(sessionListeningSeconds(stats.longestSession))
                      : "—"
                  }
                  label="Longest session"
                />
              </View>
            </StatsCard>

            <View style={{ gap: 10 }}>
              <SectionHeading>Sessions</SectionHeading>
              <StatsCard>
                <View style={{ marginVertical: -10 }}>
                  {visibleSessions.map((session, index) => (
                    <SessionRow
                      key={session.id}
                      session={session}
                      isLast={index === visibleSessions.length - 1}
                    />
                  ))}
                </View>
              </StatsCard>
              {!showsAll && stats.sessions.length > COLLAPSED_SESSION_COUNT ? (
                <Pressable
                  onPress={() => setShowsAll(true)}
                  accessibilityRole="button"
                  style={({ pressed }) => ({
                    minHeight: 44,
                    alignItems: "center",
                    justifyContent: "center",
                    opacity: pressed ? 0.6 : 1,
                  })}
                >
                  <Text style={{ color: themeColors.accent, fontSize: 15, fontWeight: "600" }}>
                    Show all {stats.sessions.length}
                  </Text>
                </Pressable>
              ) : null}
            </View>
          </>
        )}
      </ScrollView>
    </View>
  );
};
