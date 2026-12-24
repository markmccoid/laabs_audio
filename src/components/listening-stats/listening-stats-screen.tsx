import { useIsFocused } from "expo-router/react-navigation";
import { router } from "expo-router";
import { useMemo, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, Text, View } from "react-native";
import type { UserBookProgress } from "@/api/me-api";
import { useGetUserServerState } from "@/hooks/abs-data-hooks";
import {
  formatDays,
  formatListeningTime,
  formatShortDate,
  speakListeningTime,
} from "@/listening-stats/format-listening";
import {
  computePeriodStats,
  computeStreak,
  countFinishedBooks,
  secondsByDay,
  type BookListeningTotal,
  type ListeningBar,
  type StatsPeriod,
} from "@/listening-stats/listening-stats";
import { useAllListeningSessions } from "@/listening-stats/use-listening-stats";
import { getBookDetailHref } from "@/navigation/book-links";
import { COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER } from "@/theme/text-scaling";
import { useThemeColors } from "@/theme/use-app-theme";
import { ListeningBars } from "./listening-bars";
import { ListeningCalendar } from "./listening-calendar";
import { SectionHeading, StatsCard, StatValue } from "./stat-pieces";

const PERIODS: { value: StatsPeriod; label: string }[] = [
  { value: "week", label: "Week" },
  { value: "month", label: "Month" },
  { value: "year", label: "Year" },
];
const PREVIOUS_PERIOD: Record<StatsPeriod, string> = {
  week: "the 7 days before",
  month: "this point last month",
  year: "this point last year",
};
const COLLAPSED_BOOK_COUNT = 5;

const PeriodPicker = ({
  value,
  onChange,
}: {
  value: StatsPeriod;
  onChange: (period: StatsPeriod) => void;
}) => {
  const themeColors = useThemeColors();
  return (
    <View
      accessibilityRole="tablist"
      style={{
        flexDirection: "row",
        padding: 3,
        borderRadius: 12,
        borderCurve: "continuous",
        borderWidth: 1,
        borderColor: themeColors.border,
        backgroundColor: themeColors.surface,
      }}
    >
      {PERIODS.map((period) => {
        const isSelected = period.value === value;
        return (
          <Pressable
            key={period.value}
            onPress={() => onChange(period.value)}
            accessibilityRole="tab"
            accessibilityLabel={period.label}
            accessibilityState={{ selected: isSelected }}
            hitSlop={{ top: 6, bottom: 6 }}
            style={{
              flex: 1,
              minHeight: 36,
              alignItems: "center",
              justifyContent: "center",
              borderRadius: 9,
              borderCurve: "continuous",
              backgroundColor: isSelected ? themeColors.accent : "transparent",
            }}
          >
            <Text
              maxFontSizeMultiplier={COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER}
              style={{
                fontSize: 14,
                fontWeight: "600",
                color: isSelected ? themeColors.accentForeground : themeColors.text,
              }}
            >
              {period.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
};

const describeBar = (bar: ListeningBar, period: StatsPeriod) =>
  period === "year"
    ? bar.start.toLocaleDateString(undefined, { month: "long" })
    : bar.start.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });

const barLabel = (bar: ListeningBar, index: number, period: StatsPeriod) => {
  if (period === "week") return bar.start.toLocaleDateString(undefined, { weekday: "short" });
  if (period === "year") return bar.start.toLocaleDateString(undefined, { month: "narrow" });
  return index % 7 === 0 ? String(bar.start.getDate()) : "";
};

const describeComparison = (total: number, previous: number, period: StatsPeriod) => {
  if (previous < 60) return null;
  const difference = total - previous;
  if (Math.abs(difference) < 60) return `Same as ${PREVIOUS_PERIOD[period]}`;
  return `${formatListeningTime(Math.abs(difference))} ${difference > 0 ? "more" : "less"} than ${PREVIOUS_PERIOD[period]}`;
};

const BookRow = ({ book, maxSeconds }: { book: BookListeningTotal; maxSeconds: number }) => {
  const themeColors = useThemeColors();
  const { libraryItemId } = book;
  return (
    <Pressable
      disabled={!libraryItemId}
      onPress={() => libraryItemId && router.push(getBookDetailHref(libraryItemId))}
      accessibilityRole={libraryItemId ? "button" : undefined}
      accessibilityLabel={`${book.title}, ${speakListeningTime(book.seconds)}`}
      accessibilityHint={libraryItemId ? "Opens the book" : undefined}
      style={({ pressed }) => ({ gap: 6, minHeight: 44, opacity: pressed ? 0.7 : 1 })}
    >
      <View style={{ flexDirection: "row", gap: 12 }}>
        <View style={{ flex: 1 }}>
          <Text numberOfLines={1} style={{ color: themeColors.text, fontSize: 15 }}>
            {book.title || "Untitled"}
          </Text>
          {book.author ? (
            <Text numberOfLines={1} style={{ color: themeColors.textMuted, fontSize: 12 }}>
              {book.author}
            </Text>
          ) : null}
        </View>
        <Text style={{ color: themeColors.text, fontSize: 15, fontVariant: ["tabular-nums"] }}>
          {formatListeningTime(book.seconds)}
        </Text>
      </View>
      <View style={{ height: 4, borderRadius: 2, backgroundColor: themeColors.border }}>
        <View
          style={{
            height: 4,
            borderRadius: 2,
            width: `${Math.max(1, (book.seconds / maxSeconds) * 100)}%`,
            backgroundColor: themeColors.accent,
          }}
        />
      </View>
    </Pressable>
  );
};

const StatusLine = ({ text, isBusy }: { text: string; isBusy?: boolean }) => {
  const themeColors = useThemeColors();
  return (
    <View
      style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 }}
      accessibilityLiveRegion="polite"
    >
      {isBusy ? <ActivityIndicator size="small" color={themeColors.accent} /> : null}
      <Text style={{ color: themeColors.textMuted, fontSize: 13, textAlign: "center" }}>
        {text}
      </Text>
    </View>
  );
};

export const ListeningStatsScreen = () => {
  const themeColors = useThemeColors();
  const isFocused = useIsFocused();
  const {
    sessions,
    readError,
    syncError,
    isSyncing,
    isOffline,
    isSignedOut,
    importProgress,
    refresh,
  } = useAllListeningSessions();
  const { data: userServerState } = useGetUserServerState();
  const [period, setPeriod] = useState<StatsPeriod>("week");
  const [selectedBarKey, setSelectedBarKey] = useState<string | null>(null);
  const [showsAllBooks, setShowsAllBooks] = useState(false);
  const rows = useMemo(() => sessions ?? [], [sessions]);

  const days = useMemo(() => secondsByDay(rows), [rows]);
  // `isFocused` is a dependency so "today" is current again when the page is reopened.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const stats = useMemo(() => computePeriodStats(rows, period), [isFocused, period, rows]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const streak = useMemo(() => computeStreak(days), [days, isFocused]);
  const finishedBooks = useMemo(
    () =>
      countFinishedBooks(
        Object.values<UserBookProgress>(userServerState?.progressByLibraryItemId ?? {}),
        stats.range,
      ),
    [stats.range, userServerState],
  );

  const selectedBar = stats.bars.find((bar) => bar.key === selectedBarKey) ?? null;
  const comparison = describeComparison(stats.totalSeconds, stats.previousSeconds, period);
  const visibleBooks = showsAllBooks ? stats.books : stats.books.slice(0, COLLAPSED_BOOK_COUNT);

  const changePeriod = (next: StatsPeriod) => {
    setPeriod(next);
    setSelectedBarKey(null);
    setShowsAllBooks(false);
  };

  const status = importProgress && importProgress.total > 0
    ? {
        text: `Loading your listening history: ${importProgress.imported} of ${importProgress.total} sessions`,
        isBusy: true,
      }
    : isSyncing
      ? { text: "Updating…", isBusy: true }
      : isSignedOut
        ? { text: "Signed out. Showing listening saved on this device." }
        : isOffline
          ? { text: "Offline. Showing listening saved on this device." }
          : null;

  const renderBody = () => {
    if (rows.length === 0) {
      if (!sessions && !readError) return <ActivityIndicator color={themeColors.accent} />;
      if (isSyncing || syncError || readError) return null;
      return (
        <View style={{ alignItems: "center", gap: 6, paddingVertical: 40 }}>
          <Text style={{ color: themeColors.text, fontSize: 17, fontWeight: "600" }}>
            No listening yet
          </Text>
          <Text style={{ color: themeColors.textMuted, fontSize: 14, textAlign: "center" }}>
            Play an audiobook and your stats will appear here.
          </Text>
        </View>
      );
    }

    return (
      <>
        <PeriodPicker value={period} onChange={changePeriod} />

        <StatsCard>
          <View style={{ gap: 2 }}>
            <Text style={{ color: themeColors.textMuted, fontSize: 13 }}>
              {selectedBar
                ? describeBar(selectedBar, period)
                : period === "week"
                  ? "Last 7 days"
                  : period === "month"
                    ? stats.range.start.toLocaleDateString(undefined, { month: "long" })
                    : String(stats.range.start.getFullYear())}
            </Text>
            <Text
              accessibilityLabel={speakListeningTime(
                selectedBar ? selectedBar.seconds : stats.totalSeconds,
              )}
              style={{ color: themeColors.text, fontSize: 34, fontWeight: "700" }}
            >
              {formatListeningTime(selectedBar ? selectedBar.seconds : stats.totalSeconds)}
            </Text>
            <Text style={{ color: themeColors.textMuted, fontSize: 13 }}>
              {selectedBar ? "Tap the bar again to go back" : (comparison ?? " ")}
            </Text>
          </View>
          <View style={{ gap: 6 }}>
            <ListeningBars
              height={120}
              selectedKey={selectedBarKey}
              onSelect={(key) => setSelectedBarKey((current) => (current === key ? null : key))}
              bars={stats.bars.map((bar) => ({
                key: bar.key,
                seconds: bar.seconds,
                accessibilityLabel: `${describeBar(bar, period)}, ${speakListeningTime(bar.seconds)}`,
              }))}
            />
            <View
              accessibilityElementsHidden
              style={{ flexDirection: "row", gap: stats.bars.length > 14 ? 2 : 6 }}
            >
              {stats.bars.map((bar, index) => (
                <View key={bar.key} style={{ flex: 1, alignItems: "center" }}>
                  <Text
                    numberOfLines={1}
                    maxFontSizeMultiplier={COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER}
                    style={{
                      color: themeColors.textMuted,
                      fontSize: 11,
                      // A month's columns are narrower than two digits.
                      ...(period === "month" ? { width: 24, textAlign: "center" as const } : null),
                    }}
                  >
                    {barLabel(bar, index, period)}
                  </Text>
                </View>
              ))}
            </View>
          </View>
        </StatsCard>

        <StatsCard>
          <View style={{ flexDirection: "row", gap: 12 }}>
            <StatValue
              value={`${stats.listeningDays} of ${stats.elapsedDays}`}
              label="Days listened"
            />
            <StatValue
              value={formatListeningTime(stats.secondsPerListeningDay)}
              label="Per listening day"
            />
          </View>
          <View style={{ flexDirection: "row", gap: 12 }}>
            <StatValue
              value={formatDays(streak.current)}
              label={`Streak (best ${streak.longest})`}
              accessibilityLabel={`Streak: ${formatDays(streak.current)}, best ${formatDays(streak.longest)}`}
            />
            <StatValue
              value={userServerState ? String(finishedBooks) : "—"}
              label={finishedBooks === 1 ? "Book finished" : "Books finished"}
            />
          </View>
        </StatsCard>

        {stats.books.length > 0 ? (
          <View style={{ gap: 10 }}>
            <SectionHeading>Books</SectionHeading>
            <StatsCard>
              {visibleBooks.map((book) => (
                <BookRow key={book.key} book={book} maxSeconds={stats.books[0].seconds} />
              ))}
              {visibleBooks.length < stats.books.length ? (
                <Pressable
                  onPress={() => setShowsAllBooks(true)}
                  accessibilityRole="button"
                  style={{ minHeight: 44, alignItems: "center", justifyContent: "center" }}
                >
                  <Text style={{ color: themeColors.accent, fontSize: 15, fontWeight: "600" }}>
                    Show all {stats.books.length}
                  </Text>
                </Pressable>
              ) : null}
            </StatsCard>
          </View>
        ) : null}

        <ListeningCalendar rows={rows} days={days} />

        <Text style={{ color: themeColors.textMuted, fontSize: 12, lineHeight: 17 }}>
          Audiobook listening from every app that uses your Audiobookshelf account, since{" "}
          {formatShortDate(new Date(rows[0].startedAt))}. Podcasts and books imported on this
          device are not included.
        </Text>
      </>
    );
  };

  return (
    // collapsable={false} keeps the list in UIKit's first-subview chain so the tab bar
    // minimizes on scroll (see src/app/(tabs)/(home)/index.tsx).
    <View collapsable={false} style={{ flex: 1, backgroundColor: themeColors.bg }}>
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 18, paddingBottom: 32, gap: 20 }}
      >
        {status ? <StatusLine text={status.text} isBusy={status.isBusy} /> : null}
        {(syncError || readError) && !isSyncing ? (
          <View style={{ alignItems: "center", gap: 4 }}>
            <StatusLine
              text={
                rows.length > 0
                  ? "Couldn't update from the server. Showing saved listening."
                  : "Couldn't load your listening history."
              }
            />
            <Pressable
              onPress={() => void refresh()}
              accessibilityRole="button"
              style={{ minHeight: 44, justifyContent: "center", paddingHorizontal: 16 }}
            >
              <Text style={{ color: themeColors.accent, fontSize: 15, fontWeight: "600" }}>
                Try Again
              </Text>
            </Pressable>
          </View>
        ) : null}
        {renderBody()}
      </ScrollView>
    </View>
  );
};
