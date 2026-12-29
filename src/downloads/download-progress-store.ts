import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";

/**
 * Live progress for the book being downloaded. Never saved: it changes several
 * times a second.
 */

export type DownloadPhase = "preparing" | "downloading" | "finalizing" | "cancelling";

export type DownloadProgress = {
  phase: DownloadPhase;
  /** 0..100 for the whole book. */
  percent: number;
  receivedBytes: number;
  /** Null until known, or when the server does not report sizes. */
  totalBytes: number | null;
  completedFiles: number;
  totalFiles: number;
};

type DownloadProgressState = {
  progressById: Record<string, DownloadProgress>;
};

export const EMPTY_DOWNLOAD_PROGRESS: DownloadProgress = {
  phase: "preparing",
  percent: 0,
  receivedBytes: 0,
  totalBytes: null,
  completedFiles: 0,
  totalFiles: 0,
};

export const downloadProgressStore = createStore<DownloadProgressState>()(() => ({
  progressById: {},
}));

export const setDownloadProgress = (id: string, progress: DownloadProgress) =>
  downloadProgressStore.setState((state) => ({
    progressById: { ...state.progressById, [id]: progress },
  }));

export const clearDownloadProgress = (id: string) =>
  downloadProgressStore.setState((state) => {
    if (!(id in state.progressById)) return state;
    const { [id]: _removed, ...progressById } = state.progressById;
    return { progressById };
  });

export const useDownloadProgressStore = <T,>(selector: (state: DownloadProgressState) => T) =>
  useStore(downloadProgressStore, selector);
