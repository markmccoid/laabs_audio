import type { ListeningSessionRow } from "@/data/sqlite/listening-sessions-repository";
import { dayKey } from "./listening-days";
import {
  averageSecondsByWeekday,
  buildMonthCalendar,
  buildPositionPoints,
  computeBookListeningStats,
  computePeriodStats,
  computeStreak,
  countFinishedBooks,
  resolvePeriodRange,
  secondsByDay,
  secondsByTimeOfDay,
  sessionListeningSeconds,
  sessionSpeed,
} from "./listening-stats";

let nextId = 0;
const session = (
  startedAt: Date,
  minutes: number,
  overrides: Partial<ListeningSessionRow> = {},
): ListeningSessionRow => ({
  id: `s${(nextId += 1)}`,
  libraryItemId: "book-1",
  title: "Book",
  author: "Author",
  durationSeconds: 36_000,
  startTimeSeconds: 0,
  currentTimeSeconds: minutes * 60,
  timeListeningSeconds: minutes * 60,
  startedAt: startedAt.getTime(),
  updatedAt: startedAt.getTime() + minutes * 60_000,
  playMethod: 0,
  deviceName: null,
  ...overrides,
});
const at = (month: number, day: number, hour = 9, minute = 0) =>
  new Date(2026, month - 1, day, hour, minute);

describe("session measures", () => {
  it("caps listening at the time the session was open", () => {
    expect(sessionListeningSeconds(session(at(12, 1), 10, { timeListeningSeconds: 9000 }))).toBe(600);
  });

  it("ignores speeds that only a seek can explain", () => {
    expect(sessionSpeed(session(at(12, 1), 10, { currentTimeSeconds: 900 }))).toBe(1.5);
    expect(sessionSpeed(session(at(12, 1), 10, { currentTimeSeconds: 30_000 }))).toBeNull();
    expect(sessionSpeed(session(at(12, 1), 10, { startTimeSeconds: 900 }))).toBeNull();
  });
});

describe("computeBookListeningStats", () => {
  const options = { positionSeconds: 7200, durationSeconds: 14_400, isFinished: false };

  it("returns null without real listening", () => {
    expect(computeBookListeningStats([], options)).toBeNull();
    expect(computeBookListeningStats([session(at(12, 1), 0.5)], options)).toBeNull();
  });

  it("projects a finish from the last seven days' pace", () => {
    const rows = [session(at(12, 18), 40), session(at(12, 20), 40), session(at(12, 22), 40)];
    const stats = computeBookListeningStats(rows, { ...options, now: at(12, 22, 20) });
    expect(stats).toMatchObject({ totalSeconds: 7200, listeningDays: 3, spanDays: 5 });
    // 7200 s over 5 days is 1440 s a day; 7200 s remain.
    expect(dayKey(stats!.projectedFinish!)).toBe("2026-12-27");
    expect(stats!.bars.map((bar) => bar.seconds)).toEqual([2400, 0, 2400, 0, 2400]);
    expect(stats!.sessions[0].startedAt).toBe(at(12, 22).getTime());
  });

  it("does not project with too little, stale, or finished listening", () => {
    const now = at(12, 22, 20);
    const two = [session(at(12, 21), 40), session(at(12, 22), 40)];
    expect(computeBookListeningStats(two, { ...options, now })!.projectedFinish).toBeNull();
    const old = [session(at(11, 1), 40), session(at(11, 2), 40), session(at(11, 3), 40)];
    expect(computeBookListeningStats(old, { ...options, now })!.projectedFinish).toBeNull();
    const recent = [session(at(12, 20), 40), ...two];
    expect(
      computeBookListeningStats(recent, { ...options, isFinished: true, now })!.projectedFinish,
    ).toBeNull();
  });

  it("groups a long book into at most 28 bars without losing time", () => {
    const rows = [session(at(3, 1), 30), session(at(7, 4), 45), session(at(12, 22), 60)];
    const stats = computeBookListeningStats(rows, { ...options, now: at(12, 22, 20) })!;
    expect(stats.bars.length).toBeLessThanOrEqual(28);
    expect(stats.bars.reduce((total, bar) => total + bar.seconds, 0)).toBe(stats.totalSeconds);
    expect(dayKey(stats.bars[0].start)).toBe("2026-03-01");
    expect(dayKey(stats.bars[stats.bars.length - 1].end)).toBe("2026-12-22");
  });

  it("draws the position in time order", () => {
    const rows = [
      session(at(12, 2), 10, { startTimeSeconds: 600, currentTimeSeconds: 1200 }),
      session(at(12, 1), 10),
    ];
    expect(buildPositionPoints(rows).map((point) => point.positionSeconds)).toEqual([0, 600, 600, 1200]);
  });
});

describe("computePeriodStats", () => {
  const now = at(12, 22, 12);

  it("compares the last 7 days with the same point in the 7 before", () => {
    const rows = [
      session(at(12, 9), 30),
      session(at(12, 15, 9), 20),
      session(at(12, 15, 18), 50), // later in the day than now
      session(at(12, 16), 30, { libraryItemId: "book-2", title: "Other" }),
      session(at(12, 22), 60),
    ];
    const stats = computePeriodStats(rows, "week", now);
    expect(stats.bars).toHaveLength(7);
    expect(stats.totalSeconds).toBe(90 * 60);
    expect(stats.previousSeconds).toBe(50 * 60);
    expect(stats).toMatchObject({ listeningDays: 2, elapsedDays: 7 });
    expect(stats.books.map((book) => book.key)).toEqual(["book-1", "book-2"]);
  });

  it("uses calendar months and years", () => {
    const rows = [session(at(1, 5), 30), session(at(12, 1), 60)];
    expect(computePeriodStats(rows, "month", now).bars).toHaveLength(31);
    const year = computePeriodStats(rows, "year", now);
    expect(year.bars.map((bar) => bar.seconds / 60)).toEqual([30, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 60]);
    expect(year.elapsedDays).toBe(356);
  });

  it("compares the end of a long month with the end of a short one", () => {
    const range = resolvePeriodRange("month", new Date(2026, 2, 31, 10));
    expect(dayKey(range.previousStart)).toBe("2026-02-01");
    expect(dayKey(range.previousEnd)).toBe("2026-02-28");
  });
});

describe("habits", () => {
  it("keeps a streak alive until the day is over", () => {
    const days = secondsByDay([
      session(at(12, 1), 10), session(at(12, 2), 10), session(at(12, 3), 10),
      session(at(12, 20), 10), session(at(12, 21), 10),
    ]);
    expect(computeStreak(days, at(12, 22))).toEqual({ current: 2, longest: 3 });
    expect(computeStreak(days, at(12, 23))).toEqual({ current: 0, longest: 3 });
    expect(computeStreak(new Map(), at(12, 23))).toEqual({ current: 0, longest: 0 });
  });

  it("counts each finished book once, inside the range", () => {
    const range = resolvePeriodRange("year", at(12, 22));
    const entry = { libraryItemId: "book-1", isFinished: true, finishedAt: at(5, 1).getTime() };
    expect(
      countFinishedBooks(
        [
          entry,
          { ...entry },
          { libraryItemId: "book-2", isFinished: true, finishedAt: new Date(2025, 5, 1).getTime() },
          { libraryItemId: "book-3", isFinished: false, finishedAt: null },
        ],
        range,
      ),
    ).toBe(1);
  });

  it("lays out a month in weeks", () => {
    const calendar = buildMonthCalendar(secondsByDay([session(at(12, 5), 10)]), at(12, 1), at(12, 22));
    // December 1, 2026 is a Tuesday.
    expect(calendar.weeks[0].slice(0, 3).map((day) => day?.date.getDate() ?? null)).toEqual([null, null, 1]);
    expect(calendar.weeks.every((week) => week.length === 7)).toBe(true);
    expect(calendar.maxSeconds).toBe(600);
    expect(calendar.weeks.flat().filter((day) => day?.isFuture)).toHaveLength(9);
  });

  it("splits a session across parts of the day", () => {
    const buckets = secondsByTimeOfDay([session(at(12, 5, 11, 30), 60)]);
    expect(buckets[3]).toBe(1800);
    expect(buckets[4]).toBe(1800);
  });

  it("averages weekdays over days without listening too", () => {
    const days = secondsByDay([session(at(12, 1), 60)]);
    expect(averageSecondsByWeekday(days, at(12, 1), at(12, 14))[2]).toBe(1800);
  });
});
