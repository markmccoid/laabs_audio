import { useSyncExternalStore } from "react";
import { runAfterInteractions, type DeferredTask } from "../utils/run-after-interactions";
import {
  getStartupPresentationState,
  subscribeStartupPresentation,
} from "../utils/startup-presentation";

/**
 * Home Shelf fetch window.
 *
 * On cold start the Home projection only needs enough Continue Listening / Recently Added rows
 * to paint the visible shelves, so it first reads a small window. Once the first startup surface
 * has presented and the JS thread goes idle, the window expands (once, for the rest of the
 * process) to the full limit that "See All" bookshelf pages rely on. Every useHomeShelves
 * instance shares this flag, so later mounts read the full window immediately.
 */
let isExpanded = false;
let expandTask: DeferredTask | null = null;
const listeners = new Set<() => void>();

const expand = () => {
  if (isExpanded) return;
  isExpanded = true;
  listeners.forEach((listener) => listener());
};

const scheduleExpansion = () => {
  if (isExpanded || expandTask) return;
  if (!getStartupPresentationState().hasPresentedInitialContent) return;
  expandTask = runAfterInteractions(() => {
    expandTask = null;
    expand();
  });
};

subscribeStartupPresentation(scheduleExpansion);

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  scheduleExpansion();
  return () => {
    listeners.delete(listener);
  };
};

const getSnapshot = () => isExpanded;

export const useIsHomeShelfFetchWindowExpanded = () =>
  useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

/** Test-only: restore the cold-start state. */
export const resetHomeShelfFetchWindowForTests = () => {
  expandTask?.cancel();
  expandTask = null;
  isExpanded = false;
};
