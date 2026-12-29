import type { DownloadLifecycleEvent } from "./download-queue-runner";

/** Kept apart from the queue so listeners do not have to import the download code. */
type Listener = (event: DownloadLifecycleEvent) => void;

const listeners = new Set<Listener>();

export const subscribeToDownloadEvents = (listener: Listener) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const publishDownloadEvent = (event: DownloadLifecycleEvent) =>
  listeners.forEach((listener) => listener(event));
