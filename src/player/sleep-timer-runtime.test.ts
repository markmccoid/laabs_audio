import { playbackStore } from "./playback-store";
import { playerService } from "./player-service";
import { startSleepTimer } from "./sleep-timer-runtime";
import { sleepTimerStore, type SleepTimerSession } from "./sleep-timer-store";

jest.mock("../store/mmkv-storage", () => ({
  mmkvStorage: { getItem: () => null, setItem: jest.fn(), removeItem: jest.fn() },
}));
jest.mock("./player-service", () => ({ playerService: { pause: jest.fn(async () => undefined) } }));

const chapterTimer: SleepTimerSession = {
  mode: "end_of_chapter",
  libraryItemId: "book",
  startedAtMs: 0,
  endsAtMs: null,
  chapterTarget: {
    chapterId: 1,
    chapterTitle: "One",
    chapterIndex: 0,
    chapterStartMs: 0,
    chapterEndMs: 60_000,
  },
};
const activeTimer = () => sleepTimerStore.getState().activeTimer;
const { startMinutesTimer } = sleepTimerStore.getState().actions;

describe("sleep timer", () => {
  let stop: () => void;

  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    sleepTimerStore.setState({ activeTimer: null });
    playbackStore.setState({
      libraryItemId: "book",
      playbackState: "playing",
      isPreparingPlayback: false,
      positionMs: 10_000,
    });
    stop = startSleepTimer();
  });
  afterEach(() => {
    stop();
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it("pauses when the time is up", () => {
    startMinutesTimer(1);
    jest.advanceTimersByTime(59_999);
    expect(playerService.pause).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    expect(playerService.pause).toHaveBeenCalledTimes(1);
    expect(activeTimer()).toBeNull();
  });

  it("pauses from a position update when JS timers are frozen", () => {
    jest.spyOn(global, "setTimeout").mockImplementation((() => 0) as unknown as typeof setTimeout);
    startMinutesTimer(1);
    jest.setSystemTime(Date.now() + 61_000);
    expect(playerService.pause).not.toHaveBeenCalled();
    playbackStore.setState({ positionMs: 71_000 });
    expect(playerService.pause).toHaveBeenCalledTimes(1);
  });

  it("uses the new end time when the timer is changed", () => {
    startMinutesTimer(1);
    startMinutesTimer(5);
    jest.advanceTimersByTime(4 * 60_000);
    expect(playerService.pause).not.toHaveBeenCalled();
    jest.advanceTimersByTime(60_000);
    expect(playerService.pause).toHaveBeenCalledTimes(1);
  });

  it("clears an ended timer without touching a paused book", () => {
    playbackStore.setState({ playbackState: "paused" });
    startMinutesTimer(1);
    jest.advanceTimersByTime(60_000);
    expect(activeTimer()).toBeNull();
    expect(playerService.pause).not.toHaveBeenCalled();
  });

  it("pauses at the end of the chapter", () => {
    sleepTimerStore.setState({ activeTimer: chapterTimer });
    playbackStore.setState({ positionMs: 59_999 });
    expect(playerService.pause).not.toHaveBeenCalled();
    playbackStore.setState({ positionMs: 60_000 });
    expect(playerService.pause).toHaveBeenCalledTimes(1);
    expect(activeTimer()).toBeNull();
  });

  it("keeps a chapter timer while its book reloads, and drops it for another book", () => {
    sleepTimerStore.setState({ activeTimer: chapterTimer });
    playbackStore.setState({ libraryItemId: null, isPreparingPlayback: true });
    playbackStore.setState({ libraryItemId: "book" });
    expect(activeTimer()).toBe(chapterTimer);
    playbackStore.setState({ libraryItemId: "other", positionMs: 90_000 });
    expect(activeTimer()).toBeNull();
    expect(playerService.pause).not.toHaveBeenCalled();
  });
});
