import type { ListeningSessionRow } from "@/data/sqlite/listening-sessions-repository";
import { speakPosition } from "./format-listening";
import { describeSession } from "./session-details";

const startedAt = new Date(2026, 11, 23, 14, 15).getTime();
const session = (overrides: Partial<ListeningSessionRow> = {}): ListeningSessionRow => ({
  id: "s1",
  libraryItemId: "book-1",
  title: "Book",
  author: "Author",
  durationSeconds: 10_000,
  startTimeSeconds: 500,
  currentTimeSeconds: 1500,
  timeListeningSeconds: 800,
  startedAt,
  updatedAt: startedAt + 900_000,
  playMethod: 0,
  deviceName: "iPhone",
  ...overrides,
});

const chapters = [
  { start: 0, end: 100, title: "Opening Credits" },
  { start: 100, end: 1000, title: "Chapter 1" },
  { start: 1000, end: 2000, title: "02" },
  { start: 2000, end: 3000, title: "The Storm" },
  { start: 3000, end: 10_000, title: "" },
];
const chaptersFor = (start: number, end: number, list = chapters) =>
  describeSession(session({ startTimeSeconds: start, currentTimeSeconds: end }), list).chapters;

describe("describeSession", () => {
  it("reports positions, end time, distance and speed", () => {
    expect(describeSession(session(), chapters)).toEqual({
      startSeconds: 500,
      endSeconds: 1500,
      chapters: "Ch. 1 to Ch. 2",
      endedAt: startedAt + 900_000,
      coveredSeconds: 1000,
      coveredFraction: 0.1,
      speed: 1.25,
      playedFrom: "Streamed",
    });
  });

  it("names chapters by their title's number, their title, or their place", () => {
    expect(chaptersFor(200, 300)).toBe("Ch. 1");
    expect(chaptersFor(50, 2500)).toBe("Opening Credits to The Storm");
    expect(chaptersFor(3500, 4000)).toBe("Ch. 5");
    expect(chaptersFor(200, 300, [])).toBeNull();
  });

  it("does not depend on the order chapters arrive in", () => {
    expect(chaptersFor(500, 1500, [...chapters].reverse())).toBe("Ch. 1 to Ch. 2");
  });

  it("stays in a chapter that ended exactly where listening stopped", () => {
    expect(chaptersFor(500, 1000)).toBe("Ch. 1");
    expect(chaptersFor(1000, 1000)).toBe("Ch. 2");
  });

  it("leaves out distance and speed after skipping backward", () => {
    const details = describeSession(
      session({ startTimeSeconds: 1500, currentTimeSeconds: 500 }),
      chapters,
    );
    expect(details).toMatchObject({
      startSeconds: 1500,
      endSeconds: 500,
      chapters: "Ch. 2 to Ch. 1",
      coveredSeconds: null,
      coveredFraction: null,
      speed: null,
    });
  });

  it("leaves out distance and speed after a forward skip too large to have been heard", () => {
    expect(describeSession(session({ currentTimeSeconds: 10_000 }), chapters)).toMatchObject({
      coveredSeconds: null,
      speed: null,
    });
  });

  it("omits what is not known", () => {
    expect(
      describeSession(session({ durationSeconds: 0, playMethod: null }), []),
    ).toMatchObject({ coveredSeconds: 1000, coveredFraction: null, playedFrom: null });
    expect(describeSession(session({ playMethod: 3 }), []).playedFrom).toBe("Downloaded");
    expect(describeSession(session({ playMethod: 9 }), []).playedFrom).toBeNull();
  });
});

describe("speakPosition", () => {
  it("speaks a place in the book to the second", () => {
    expect(speakPosition(0)).toBe("the start");
    expect(speakPosition(100)).toBe("1 minute 40 seconds");
    expect(speakPosition(3725.9)).toBe("1 hour 2 minutes 5 seconds");
    expect(speakPosition(7200)).toBe("2 hours");
  });
});
