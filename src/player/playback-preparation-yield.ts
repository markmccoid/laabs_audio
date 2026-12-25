import { clearReliableTimer, setReliableTimeout, type ReliableTimer } from "../utils/reliable-timer";
import { playbackStore } from "./playback-store";

const DEFAULT_MAX_WAIT_MS = 30_000;

/**
 * Pause non-urgent background network work while playback is preparing so
 * stream startup gets full access to a slow link's sockets and bandwidth.
 */
export const waitUntilPlaybackNotPreparing = (options?: {
  signal?: AbortSignal;
  maxWaitMs?: number;
}): Promise<void> => {
  if (!playbackStore.getState().isPreparingPlayback) {
    return Promise.resolve();
  }
  if (options?.signal?.aborted) {
    return Promise.resolve();
  }
  if (typeof playbackStore.subscribe !== "function") {
    return Promise.resolve();
  }

  const maxWaitMs = Math.max(0, options?.maxWaitMs ?? DEFAULT_MAX_WAIT_MS);
  return new Promise<void>((resolve) => {
    let settled = false;
    let timer: ReliableTimer | undefined;
    let unsubscribe: (() => void) | undefined;

    const cleanup = () => {
      if (settled) return;
      settled = true;
      clearReliableTimer(timer);
      unsubscribe?.();
      options?.signal?.removeEventListener("abort", onAbort);
      resolve();
    };

    const onAbort = () => cleanup();

    unsubscribe = playbackStore.subscribe((state) => {
      if (!state.isPreparingPlayback) {
        cleanup();
      }
    });
    options?.signal?.addEventListener("abort", onAbort, { once: true });
    timer = setReliableTimeout(cleanup, maxWaitMs);

    if (!playbackStore.getState().isPreparingPlayback) {
      cleanup();
    }
  });
};
