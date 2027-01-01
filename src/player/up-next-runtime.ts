import { authStore } from "../auth/auth-store";
import { selectHomeShelfScopeKey } from "../store/device-books-store";
import { playbackStore } from "./playback-store";
import { upNextStore } from "./up-next-store";

/** For a book that was finished. */
export const removeFromUpNext = (libraryItemId: string) => {
  const scopeKey = selectHomeShelfScopeKey(authStore.getState());
  if (scopeKey) upNextStore.getState().actions.remove(scopeKey, libraryItemId);
};

let stopRuntime: (() => void) | null = null;

/**
 * Takes a book out of Up Next once it ends. Starting it is not enough: a listener can move between
 * books, or tap one by mistake, without losing its place. Not a component, because a launch from the
 * car never mounts the phone UI.
 */
export const startUpNext = () => {
  if (stopRuntime) return stopRuntime;
  const unsubscribe = playbackStore.subscribe((state, previous) => {
    if (state.playbackState !== "ended" || previous.playbackState === "ended") return;
    if (state.libraryItemId && !state.episodeId) removeFromUpNext(state.libraryItemId);
  });
  stopRuntime = () => {
    stopRuntime = null;
    unsubscribe();
  };
  return stopRuntime;
};
