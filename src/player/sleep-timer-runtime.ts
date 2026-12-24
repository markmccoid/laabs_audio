import { clearReliableTimer, setReliableTimeout, type ReliableTimer } from "../utils/reliable-timer";
import { playbackStore } from "./playback-store";
import { playerService } from "./player-service";
import { sleepTimerStore } from "./sleep-timer-store";

type Verdict = "keep" | "cancel" | "sleep";

const judgeTimer = (): Verdict => {
  const { activeTimer } = sleepTimerStore.getState();
  if (!activeTimer) return "keep";
  if (activeTimer.mode === "minutes") {
    return activeTimer.endsAtMs && Date.now() >= activeTimer.endsAtMs ? "sleep" : "keep";
  }

  const { libraryItemId, isPreparingPlayback, positionMs } = playbackStore.getState();
  if (activeTimer.libraryItemId && libraryItemId !== activeTimer.libraryItemId) {
    // Reloading a book clears it for a moment. What loads next decides.
    return !libraryItemId && isPreparingPlayback ? "keep" : "cancel";
  }
  const targetEndMs = activeTimer.chapterTarget?.chapterEndMs;
  return typeof targetEndMs === "number" && positionMs >= targetEndMs ? "sleep" : "keep";
};

let stopRuntime: (() => void) | null = null;

/**
 * Pauses playback when the sleep timer ends. Not a component, because a launch from the car never
 * mounts the phone UI. While a book plays, its position updates drive the check; they come from
 * native code, so they keep arriving when JS timers stall. The timeout covers a paused book.
 */
export const startSleepTimer = () => {
  if (stopRuntime) return stopRuntime;
  let timeout: ReliableTimer | null = null;

  const check = () => {
    const verdict = judgeTimer();
    if (verdict === "keep") return;
    sleepTimerStore.getState().actions.stopTimer();
    if (verdict === "sleep" && playbackStore.getState().playbackState === "playing") {
      void playerService.pause();
    }
  };
  const scheduleTimeout = () => {
    clearReliableTimer(timeout);
    timeout = null;
    const endsAtMs = sleepTimerStore.getState().activeTimer?.endsAtMs;
    if (!endsAtMs) return;
    timeout = setReliableTimeout(() => {
      check();
      // The clock can lag the timeout by a moment.
      scheduleTimeout();
    }, Math.max(1, endsAtMs - Date.now()));
  };
  const onTimerChange = () => {
    check();
    scheduleTimeout();
  };

  const unsubscribeTimer = sleepTimerStore.subscribe((state, previous) => {
    if (state.activeTimer !== previous.activeTimer) onTimerChange();
  });
  const unsubscribePlayback = playbackStore.subscribe(check);
  onTimerChange();

  stopRuntime = () => {
    stopRuntime = null;
    unsubscribeTimer();
    unsubscribePlayback();
    clearReliableTimer(timeout);
  };
  return stopRuntime;
};
