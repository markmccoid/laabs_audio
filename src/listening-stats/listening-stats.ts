import type { ListeningSessionRow } from "@/data/sqlite/listening-sessions-repository";
import { addDays, dateFromDayKey, dayKey, daysBetween, startOfDay } from "./listening-days";

/** Less than this in a day (an accidental tap on Play) does not make it a listening day. */
export const MIN_LISTENING_DAY_SECONDS = 60;
const MIN_PLAUSIBLE_SPEED = 0.5;
export const MAX_PLAUSIBLE_SPEED = 4;
const MIN_DAYS_FOR_PROJECTION = 3;
const MAX_PROJECTION_DAYS = 365;

/**
 * Real seconds listened in a session. Some clients once re-sent a running total, which the
 * server added up, so a session can claim more time than passed while it was open.
 */
export const sessionListeningSeconds = (session: ListeningSessionRow) => {
  const openSeconds = Math.max(0, (session.updatedAt - session.startedAt) / 1000);
  return Math.max(0, Math.min(session.timeListeningSeconds, openSeconds));
};

/** Playback speed implied by how far the book moved; null when a seek makes it meaningless. */
export const sessionSpeed = (session: ListeningSessionRow): number | null => {
  const listened = sessionListeningSeconds(session);
  if (listened < 60) return null;
  const speed = (session.currentTimeSeconds - session.startTimeSeconds) / listened;
  return speed >= MIN_PLAUSIBLE_SPEED && speed <= MAX_PLAUSIBLE_SPEED ? speed : null;
};

const averageSpeed = (sessions: readonly ListeningSessionRow[]) => {
  let listened = 0;
  let advanced = 0;
  for (const session of sessions) {
    const speed = sessionSpeed(session);
    if (speed === null) continue;
    const seconds = sessionListeningSeconds(session);
    listened += seconds;
    advanced += seconds * speed;
  }
  return listened > 0 ? advanced / listened : null;
};

/** Seconds listened per calendar day, by the day each session started. */
export const secondsByDay = (sessions: readonly ListeningSessionRow[]) => {
  const days = new Map<string, number>();
  for (const session of sessions) {
    const seconds = sessionListeningSeconds(session);
    if (seconds <= 0) continue;
    const key = dayKey(session.startedAt);
    days.set(key, (days.get(key) ?? 0) + seconds);
  }
  return days;
};

const listeningDayKeys = (days: ReadonlyMap<string, number>) =>
  [...days].filter(([, seconds]) => seconds >= MIN_LISTENING_DAY_SECONDS).map(([key]) => key);

const sumSeconds = (sessions: readonly ListeningSessionRow[]) =>
  sessions.reduce((total, session) => total + sessionListeningSeconds(session), 0);

// ---------------------------------------------------------------------------------- One book

export type ListeningBar = { key: string; start: Date; end: Date; seconds: number };

export type BookListeningStats = {
  totalSeconds: number;
  listeningDays: number;
  /** Calendar days from the first listen to the last one (or today while in progress). */
  spanDays: number;
  secondsPerListeningDay: number;
  averageSpeed: number | null;
  longestSession: ListeningSessionRow | null;
  firstListenedAt: number;
  bars: ListeningBar[];
  /** Where the book would end at the pace of the last seven days. */
  projectedFinish: Date | null;
  /** Newest first. */
  sessions: ListeningSessionRow[];
};

const MAX_BOOK_BARS = 28;

const buildBookBars = (days: ReadonlyMap<string, number>, first: Date, last: Date) => {
  const span = daysBetween(first, last) + 1;
  const daysPerBar = Math.max(1, Math.ceil(span / MAX_BOOK_BARS));
  const barCount = Math.ceil(span / daysPerBar);
  // Count back from the last day so the final bar is always a full one that ends there.
  return Array.from({ length: barCount }, (_, index): ListeningBar => {
    const end = addDays(last, -(barCount - 1 - index) * daysPerBar);
    const start = addDays(end, 1 - daysPerBar);
    let seconds = 0;
    for (let day = start; day <= end; day = addDays(day, 1)) seconds += days.get(dayKey(day)) ?? 0;
    return { key: dayKey(end), start: start < first ? first : start, end, seconds };
  });
};

const projectFinish = (
  sessions: readonly ListeningSessionRow[],
  options: { positionSeconds: number; durationSeconds: number; now: Date; first: Date },
) => {
  const remaining = options.durationSeconds - options.positionSeconds;
  if (!(options.durationSeconds > 0) || !(remaining > 0)) return null;
  const today = startOfDay(options.now);
  const windowDays = Math.min(7, daysBetween(options.first, today) + 1);
  const windowStart = addDays(today, 1 - windowDays).getTime();
  const advanced = sessions
    .filter((session) => session.startedAt >= windowStart)
    .reduce(
      (total, session) => total + sessionListeningSeconds(session) * (sessionSpeed(session) ?? 1),
      0,
    );
  if (advanced <= 0) return null;
  const daysLeft = Math.ceil(remaining / (advanced / windowDays));
  return daysLeft <= MAX_PROJECTION_DAYS ? addDays(today, daysLeft) : null;
};

/** Stats for one audiobook, or null when it has no real listening yet. */
export const computeBookListeningStats = (
  rows: readonly ListeningSessionRow[],
  options: {
    positionSeconds: number;
    durationSeconds: number;
    isFinished: boolean;
    now?: Date;
  },
): BookListeningStats | null => {
  const now = options.now ?? new Date();
  const sessions = rows
    .filter((session) => sessionListeningSeconds(session) >= 1)
    .sort((a, b) => a.startedAt - b.startedAt);
  const totalSeconds = sumSeconds(sessions);
  if (totalSeconds < MIN_LISTENING_DAY_SECONDS) return null;

  const days = secondsByDay(sessions);
  const listeningDays = Math.max(1, listeningDayKeys(days).length);
  const first = startOfDay(sessions[0].startedAt);
  const lastListened = startOfDay(sessions[sessions.length - 1].startedAt);
  const last = options.isFinished ? lastListened : startOfDay(now);
  return {
    totalSeconds,
    listeningDays,
    spanDays: daysBetween(first, last) + 1,
    secondsPerListeningDay: totalSeconds / listeningDays,
    averageSpeed: averageSpeed(sessions),
    longestSession: sessions.reduce((longest, session) =>
      sessionListeningSeconds(session) > sessionListeningSeconds(longest) ? session : longest,
    ),
    firstListenedAt: sessions[0].startedAt,
    bars: buildBookBars(days, first, last < lastListened ? lastListened : last),
    projectedFinish:
      options.isFinished || listeningDays < MIN_DAYS_FOR_PROJECTION
        ? null
        : projectFinish(sessions, { ...options, now, first }),
    sessions: [...sessions].reverse(),
  };
};

export type PositionPoint = { at: number; positionSeconds: number };

/** Book position over time: a line that rises while listening and is level between sessions. */
export const buildPositionPoints = (sessions: readonly ListeningSessionRow[]): PositionPoint[] =>
  [...sessions]
    .sort((a, b) => a.startedAt - b.startedAt)
    .flatMap((session) => [
      { at: session.startedAt, positionSeconds: session.startTimeSeconds },
      {
        at: Math.max(session.startedAt, session.updatedAt),
        positionSeconds: session.currentTimeSeconds,
      },
    ]);

// ------------------------------------------------------------------------------- All listening

export type StatsPeriod = "week" | "month" | "year";

export type PeriodRange = {
  start: Date;
  /** Exclusive; the end of the period, which can be in the future. */
  end: Date;
  previousStart: Date;
  /** Exclusive; the same point in the previous period as now is in this one. */
  previousEnd: Date;
};

const daysInMonth = (year: number, month: number) => new Date(year, month + 1, 0).getDate();

export const resolvePeriodRange = (period: StatsPeriod, now: Date): PeriodRange => {
  const today = startOfDay(now);
  const tomorrow = addDays(today, 1);
  if (period === "week") {
    const start = addDays(today, -6);
    return {
      start,
      end: tomorrow,
      previousStart: addDays(start, -7),
      // The rest of that earlier day has not happened yet today.
      previousEnd: new Date(
        today.getFullYear(), today.getMonth(), today.getDate() - 7, now.getHours(), now.getMinutes(),
      ),
    };
  }
  const year = now.getFullYear();
  const month = period === "month" ? now.getMonth() : 0;
  const start = new Date(year, month, 1);
  const end = period === "month" ? new Date(year, month + 1, 1) : new Date(year + 1, 0, 1);
  const previousStart = period === "month" ? new Date(year, month - 1, 1) : new Date(year - 1, 0, 1);
  const sameMonth = period === "month" ? previousStart.getMonth() : now.getMonth();
  const previousEnd = new Date(
    previousStart.getFullYear(),
    sameMonth,
    // March 31 compares with the last day of February, February 29 with February 28.
    Math.min(now.getDate(), daysInMonth(previousStart.getFullYear(), sameMonth)),
    now.getHours(),
    now.getMinutes(),
  );
  return { start, end, previousStart, previousEnd };
};

export type BookListeningTotal = {
  key: string;
  libraryItemId: string | null;
  title: string;
  author: string;
  seconds: number;
};

export type PeriodListeningStats = {
  range: PeriodRange;
  totalSeconds: number;
  previousSeconds: number;
  listeningDays: number;
  /** Days in the period so far, today included. */
  elapsedDays: number;
  secondsPerListeningDay: number;
  bars: ListeningBar[];
  /** Most listened first. */
  books: BookListeningTotal[];
};

const sessionsBetween = (rows: readonly ListeningSessionRow[], start: Date, end: Date) =>
  rows.filter((row) => row.startedAt >= start.getTime() && row.startedAt < end.getTime());

const totalsByBook = (sessions: readonly ListeningSessionRow[]): BookListeningTotal[] => {
  const books = new Map<string, BookListeningTotal>();
  // Oldest first, so the latest title and author win.
  for (const session of sessions) {
    const seconds = sessionListeningSeconds(session);
    if (seconds <= 0) continue;
    const key = session.libraryItemId ?? `title:${session.title}`;
    books.set(key, {
      key,
      libraryItemId: session.libraryItemId,
      title: session.title,
      author: session.author,
      seconds: (books.get(key)?.seconds ?? 0) + seconds,
    });
  }
  return [...books.values()].sort((a, b) => b.seconds - a.seconds);
};

export const computePeriodStats = (
  rows: readonly ListeningSessionRow[],
  period: StatsPeriod,
  now: Date = new Date(),
): PeriodListeningStats => {
  const range = resolvePeriodRange(period, now);
  const sessions = sessionsBetween(rows, range.start, range.end);
  const days = secondsByDay(sessions);
  const listeningDays = listeningDayKeys(days).length;
  const totalSeconds = sumSeconds(sessions);

  const bars: ListeningBar[] = [];
  let start = range.start;
  while (start < range.end) {
    const next =
      period === "year"
        ? new Date(start.getFullYear(), start.getMonth() + 1, 1)
        : addDays(start, 1);
    let seconds = 0;
    for (let day = start; day < next; day = addDays(day, 1)) seconds += days.get(dayKey(day)) ?? 0;
    bars.push({ key: dayKey(start), start, end: addDays(next, -1), seconds });
    start = next;
  }

  return {
    range,
    totalSeconds,
    previousSeconds: sumSeconds(sessionsBetween(rows, range.previousStart, range.previousEnd)),
    listeningDays,
    elapsedDays: daysBetween(range.start, now) + 1,
    secondsPerListeningDay: listeningDays > 0 ? totalSeconds / listeningDays : 0,
    bars,
    books: totalsByBook(sessions),
  };
};

export type ListeningStreak = { current: number; longest: number };

/** Runs of consecutive listening days. Today does not break the streak until it is over. */
export const computeStreak = (
  days: ReadonlyMap<string, number>,
  now: Date = new Date(),
): ListeningStreak => {
  const keys = listeningDayKeys(days).sort();
  let longest = 0;
  let run = 0;
  let previous: Date | null = null;
  for (const key of keys) {
    const day = dateFromDayKey(key);
    run = previous && daysBetween(previous, day) === 1 ? run + 1 : 1;
    longest = Math.max(longest, run);
    previous = day;
  }
  const isAlive = previous !== null && daysBetween(previous, now) <= 1;
  return { current: isAlive ? run : 0, longest };
};

/** Books finished inside the range. `finishedAt` is null for unfinished books. */
export const countFinishedBooks = (
  progress: readonly { libraryItemId: string; isFinished: boolean; finishedAt?: number | null }[],
  range: Pick<PeriodRange, "start" | "end">,
) =>
  new Set(
    progress
      .filter(
        (entry) =>
          entry.isFinished &&
          typeof entry.finishedAt === "number" &&
          entry.finishedAt >= range.start.getTime() &&
          entry.finishedAt < range.end.getTime(),
      )
      .map((entry) => entry.libraryItemId),
  ).size;

export type CalendarDay = {
  key: string;
  date: Date;
  seconds: number;
  isFuture: boolean;
};

export type MonthCalendar = {
  /** Weeks of seven, Sunday first; null pads days outside the month. */
  weeks: (CalendarDay | null)[][];
  totalSeconds: number;
  maxSeconds: number;
};

export const buildMonthCalendar = (
  days: ReadonlyMap<string, number>,
  month: Date,
  now: Date = new Date(),
): MonthCalendar => {
  const year = month.getFullYear();
  const monthIndex = month.getMonth();
  const today = startOfDay(now);
  const cells: (CalendarDay | null)[] = Array.from(
    { length: new Date(year, monthIndex, 1).getDay() },
    () => null,
  );
  for (let day = 1; day <= daysInMonth(year, monthIndex); day += 1) {
    const date = new Date(year, monthIndex, day);
    const key = dayKey(date);
    cells.push({ key, date, seconds: days.get(key) ?? 0, isFuture: date > today });
  }
  while (cells.length % 7 !== 0) cells.push(null);
  const seconds = cells.map((cell) => cell?.seconds ?? 0);
  return {
    weeks: Array.from({ length: cells.length / 7 }, (_, index) =>
      cells.slice(index * 7, index * 7 + 7),
    ),
    totalSeconds: seconds.reduce((total, value) => total + value, 0),
    maxSeconds: Math.max(0, ...seconds),
  };
};

/** Books listened to on one day, most listened first. */
export const booksOnDay = (rows: readonly ListeningSessionRow[], key: string) => {
  const start = dateFromDayKey(key);
  return totalsByBook(sessionsBetween(rows, start, addDays(start, 1)));
};

export const HOURS_PER_BUCKET = 3;

/** Seconds listened in each 3-hour part of the day, split where a session crosses parts. */
export const secondsByTimeOfDay = (rows: readonly ListeningSessionRow[]) => {
  const buckets = Array.from({ length: 24 / HOURS_PER_BUCKET }, () => 0);
  for (const row of rows) {
    let remaining = sessionListeningSeconds(row);
    let at = row.startedAt;
    while (remaining > 0) {
      const date = new Date(at);
      const bucket = Math.floor(date.getHours() / HOURS_PER_BUCKET);
      const bucketEnd = new Date(
        date.getFullYear(), date.getMonth(), date.getDate(), (bucket + 1) * HOURS_PER_BUCKET,
      ).getTime();
      const seconds = Math.min(remaining, Math.max(1, (bucketEnd - at) / 1000));
      buckets[bucket] += seconds;
      remaining -= seconds;
      at += seconds * 1000;
    }
  }
  return buckets;
};

/** Average seconds for each weekday (Sunday first) over every such day in the range. */
export const averageSecondsByWeekday = (
  days: ReadonlyMap<string, number>,
  start: Date,
  end: Date,
) => {
  const totals = Array.from({ length: 7 }, () => 0);
  const counts = Array.from({ length: 7 }, () => 0);
  for (let day = startOfDay(start); day <= end; day = addDays(day, 1)) {
    totals[day.getDay()] += days.get(dayKey(day)) ?? 0;
    counts[day.getDay()] += 1;
  }
  return totals.map((total, index) => (counts[index] > 0 ? total / counts[index] : 0));
};
