import { playbackStore } from "./playback-store";

/** Watchers still waiting. One start can have several, from repeated taps on Play. */
const waiting = new Set<() => void>();

/**
 * Calls `onPlaying` once, as soon as this audiobook is requested and the player reports it
 * playing, without waiting for the start to be confirmed. Returns a function that stops waiting.
 */
export const watchBookPlaybackStart = (libraryItemId: string, onPlaying: () => void) => {
  const stop = () => {
    waiting.delete(stop);
    unsubscribe();
  };
  const unsubscribe = playbackStore.subscribe((state) => {
    if (!waiting.has(stop)) return;
    if (state.requestedPlaybackState !== "playing" || state.playbackState !== "playing" ||
        state.libraryItemId !== libraryItemId || state.episodeId) return;
    // The start is answered: no other tap that was waiting on it may act again.
    for (const stopWaiting of [...waiting]) stopWaiting();
    // Leave the store update first, so the callback cannot interrupt the start that made it.
    void Promise.resolve().then(onPlaying);
  });
  waiting.add(stop);
  return stop;
};
