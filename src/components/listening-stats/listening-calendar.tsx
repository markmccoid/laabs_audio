import { SymbolView } from "expo-symbols";
import { useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import type { ListeningSessionRow } from "@/data/sqlite/listening-sessions-repository";
import {
  formatListeningTime,
  formatShortDate,
  speakListeningTime,
} from "@/listening-stats/format-listening";
import { dateFromDayKey, dayKey } from "@/listening-stats/listening-days";
import {
  averageSecondsByWeekday,
  booksOnDay,
  buildMonthCalendar,
  HOURS_PER_BUCKET,
  secondsByTimeOfDay,
  type CalendarDay,
} from "@/listening-stats/listening-stats";
import { COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER } from "@/theme/text-scaling";
import { useThemeColors } from "@/theme/use-app-theme";
import { ListeningBars } from "./listening-bars";
import { SectionHeading, StatsCard } from "./stat-pieces";

// January 4, 1970 was a Sunday.
const WEEKDAYS = Array.from({ length: 7 }, (_, index) => {
  const date = new Date(1970, 0, 4 + index);
  return {
    narrow: date.toLocaleDateString(undefined, { weekday: "narrow" }),
    long: date.toLocaleDateString(undefined, { weekday: "long" }),
  };
});

const formatHour = (hour: number) =>
  new Date(2000, 0, 1, hour).toLocaleTimeString(undefined, { hour: "numeric" });

const AxisLabels = ({ labels }: { labels: string[] }) => {
  const themeColors = useThemeColors();
  return (
    <View style={{ flexDirection: "row", gap: 6 }} accessibilityElementsHidden>
      {labels.map((label, index) => (
        <Text
          key={index}
          numberOfLines={1}
          maxFontSizeMultiplier={COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER}
          style={{ flex: 1, textAlign: "center", color: themeColors.textMuted, fontSize: 10 }}
        >
          {label}
        </Text>
      ))}
    </View>
  );
};

const HABIT_BAR_HEIGHT = 72;

type Props = {
  rows: readonly ListeningSessionRow[];
  days: ReadonlyMap<string, number>;
};

/** A month of listening as a heatmap, with that month's time-of-day and weekday habits. */
export const ListeningCalendar = ({ rows, days }: Props) => {
  const themeColors = useThemeColors();
  const [today] = useState(() => new Date());
  const [month, setMonth] = useState(() => new Date(today.getFullYear(), today.getMonth(), 1));
  const [selectedKey, setSelectedKey] = useState<string | null>(null);

  const calendar = useMemo(() => buildMonthCalendar(days, month, today), [days, month, today]);
  const isCurrentMonth =
    month.getFullYear() === today.getFullYear() && month.getMonth() === today.getMonth();
  const firstRow = rows[0];
  const canGoBack = firstRow !== undefined && firstRow.startedAt < month.getTime();
  const habits = useMemo(() => {
    const nextMonth = new Date(month.getFullYear(), month.getMonth() + 1, 1);
    const inMonth = rows.filter(
      (row) => row.startedAt >= month.getTime() && row.startedAt < nextMonth.getTime(),
    );
    const lastDay = new Date(month.getFullYear(), month.getMonth() + 1, 0);
    return {
      timeOfDay: secondsByTimeOfDay(inMonth),
      weekdays: averageSecondsByWeekday(days, month, lastDay < today ? lastDay : today),
    };
  }, [days, month, rows, today]);
  const selectedBooks = useMemo(
    () => (selectedKey ? booksOnDay(rows, selectedKey) : []),
    [rows, selectedKey],
  );

  const monthName = month.toLocaleDateString(undefined, { month: "long" });
  const changeMonth = (delta: number) => {
    setMonth((current) => new Date(current.getFullYear(), current.getMonth() + delta, 1));
    setSelectedKey(null);
  };

  const renderMonthButton = (direction: "left" | "right", isEnabled: boolean) => (
    <Pressable
      onPress={() => changeMonth(direction === "left" ? -1 : 1)}
      disabled={!isEnabled}
      accessibilityRole="button"
      accessibilityLabel={direction === "left" ? "Previous month" : "Next month"}
      style={{
        width: 44,
        height: 44,
        alignItems: "center",
        justifyContent: "center",
        opacity: isEnabled ? 1 : 0.3,
      }}
    >
      <SymbolView
        name={direction === "left" ? "chevron.left" : "chevron.right"}
        size={16}
        tintColor={themeColors.accent}
      />
    </Pressable>
  );

  const renderDay = (day: CalendarDay | null, index: number) => {
    if (!day) return <View key={`empty-${index}`} style={{ flex: 1, aspectRatio: 1 }} />;
    const strength = calendar.maxSeconds > 0 ? day.seconds / calendar.maxSeconds : 0;
    const level = day.seconds <= 0 ? 0 : strength <= 0.25 ? 0.25 : strength <= 0.6 ? 0.55 : 1;
    const isSelected = selectedKey === day.key;
    const isToday = day.key === dayKey(today);
    return (
      <Pressable
        key={day.key}
        disabled={day.isFuture}
        onPress={() => setSelectedKey(isSelected ? null : day.key)}
        accessibilityRole="button"
        accessibilityLabel={`${formatShortDate(day.date)}, ${
          day.seconds > 0 ? speakListeningTime(day.seconds) : "no listening"
        }`}
        accessibilityState={{ selected: isSelected, disabled: day.isFuture }}
        style={{
          flex: 1,
          aspectRatio: 1,
          borderRadius: 8,
          borderCurve: "continuous",
          overflow: "hidden",
          alignItems: "center",
          justifyContent: "center",
          borderWidth: isSelected ? 2 : 1,
          borderColor: isSelected
            ? themeColors.text
            : isToday
              ? themeColors.accent
              : themeColors.border,
          opacity: day.isFuture ? 0.35 : 1,
        }}
      >
        <View
          style={{
            position: "absolute",
            top: 0,
            right: 0,
            bottom: 0,
            left: 0,
            backgroundColor: themeColors.accent,
            opacity: level,
          }}
        />
        <Text
          maxFontSizeMultiplier={COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER}
          style={{
            fontSize: 12,
            fontWeight: isToday ? "700" : "400",
            color: level === 1 ? themeColors.accentForeground : themeColors.text,
          }}
        >
          {day.date.getDate()}
        </Text>
      </Pressable>
    );
  };

  return (
    <View style={{ gap: 10 }}>
      <SectionHeading>Calendar</SectionHeading>
      <StatsCard>
        <View style={{ flexDirection: "row", alignItems: "center", marginVertical: -6 }}>
          {renderMonthButton("left", canGoBack)}
          <View style={{ flex: 1, alignItems: "center" }}>
            <Text style={{ color: themeColors.text, fontSize: 15, fontWeight: "600" }}>
              {month.toLocaleDateString(undefined, { month: "long", year: "numeric" })}
            </Text>
            <Text style={{ color: themeColors.textMuted, fontSize: 12 }}>
              {formatListeningTime(calendar.totalSeconds)}
            </Text>
          </View>
          {renderMonthButton("right", !isCurrentMonth)}
        </View>

        <View style={{ gap: 4 }}>
          <View style={{ flexDirection: "row", gap: 4 }} accessibilityElementsHidden>
            {WEEKDAYS.map((weekday) => (
              <Text
                key={weekday.long}
                style={{ flex: 1, textAlign: "center", fontSize: 11, color: themeColors.textMuted }}
              >
                {weekday.narrow}
              </Text>
            ))}
          </View>
          {calendar.weeks.map((week, index) => (
            <View key={index} style={{ flexDirection: "row", gap: 4 }}>
              {week.map(renderDay)}
            </View>
          ))}
        </View>

        {selectedKey ? (
          <View style={{ gap: 6 }}>
            <Text style={{ color: themeColors.text, fontSize: 14, fontWeight: "600" }}>
              {formatShortDate(dateFromDayKey(selectedKey))} ·{" "}
              {formatListeningTime(days.get(selectedKey) ?? 0)}
            </Text>
            {selectedBooks.length === 0 ? (
              <Text style={{ color: themeColors.textMuted, fontSize: 13 }}>No listening</Text>
            ) : (
              selectedBooks.map((book) => (
                <View key={book.key} style={{ flexDirection: "row", gap: 12 }}>
                  <Text
                    numberOfLines={1}
                    style={{ flex: 1, color: themeColors.textMuted, fontSize: 13 }}
                  >
                    {book.title}
                  </Text>
                  <Text style={{ color: themeColors.textMuted, fontSize: 13 }}>
                    {formatListeningTime(book.seconds)}
                  </Text>
                </View>
              ))
            )}
          </View>
        ) : (
          <Text style={{ color: themeColors.textMuted, fontSize: 12 }}>
            Tap a day to see what you listened to.
          </Text>
        )}
      </StatsCard>

      {calendar.totalSeconds > 0 ? (
        <>
          <StatsCard>
            <Text style={{ color: themeColors.text, fontSize: 14, fontWeight: "600" }}>
              Time of day in {monthName}
            </Text>
            <View style={{ gap: 6 }}>
              <ListeningBars
                height={HABIT_BAR_HEIGHT}
                bars={habits.timeOfDay.map((seconds, index) => ({
                  key: String(index),
                  seconds,
                  accessibilityLabel: `${formatHour(index * HOURS_PER_BUCKET)}, ${speakListeningTime(seconds)}`,
                }))}
              />
              <AxisLabels
                labels={habits.timeOfDay.map((_, index) => formatHour(index * HOURS_PER_BUCKET))}
              />
            </View>
          </StatsCard>
          <StatsCard>
            <Text style={{ color: themeColors.text, fontSize: 14, fontWeight: "600" }}>
              Average by weekday in {monthName}
            </Text>
            <View style={{ gap: 6 }}>
              <ListeningBars
                height={HABIT_BAR_HEIGHT}
                bars={habits.weekdays.map((seconds, index) => ({
                  key: String(index),
                  seconds,
                  accessibilityLabel: `${WEEKDAYS[index].long}, ${speakListeningTime(seconds)}`,
                }))}
              />
              <AxisLabels
                labels={habits.weekdays.map((seconds) =>
                  seconds > 0 ? formatListeningTime(seconds) : "–",
                )}
              />
              <AxisLabels labels={WEEKDAYS.map((weekday) => weekday.narrow)} />
            </View>
          </StatsCard>
        </>
      ) : null}
    </View>
  );
};
