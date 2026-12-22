import { resolveSleepTimerStatus, type SleepTimerSession } from "./sleep-timer-store";

jest.mock("../store/mmkv-storage", () => ({
  mmkvStorage: { getItem: () => null, setItem: jest.fn(), removeItem: jest.fn() },
}));

const STARTED_AT = 1_000_000;
const tenMinutes: SleepTimerSession = {
  mode: "minutes",
  libraryItemId: "book",
  startedAtMs: STARTED_AT,
  endsAtMs: STARTED_AT + 10 * 60_000,
  chapterTarget: null,
};

describe("resolveSleepTimerStatus", () => {
  it("never shows more than the timer's length when the clock is older than the timer", () => {
    const status = resolveSleepTimerStatus(tenMinutes, STARTED_AT - 25_000);
    expect(status.title).toBe("Sleep in 10:00");
    expect(status.remainingMinutes).toBe(10);
  });

  it("counts down from the current time and stops at zero", () => {
    expect(resolveSleepTimerStatus(tenMinutes, STARTED_AT + 3_000).title).toBe("Sleep in 09:57");
    expect(resolveSleepTimerStatus(tenMinutes, STARTED_AT + 700_000).title).toBe("Sleep in 00:00");
  });
});
