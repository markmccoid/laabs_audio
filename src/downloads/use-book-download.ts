import { useMemo } from "react";
import { useDownloadUserId } from "./download-conditions";
import { useDownloadProgressStore, type DownloadProgress } from "./download-progress-store";
import {
  selectQueueItemForBook,
  useDownloadQueueStore,
  type DownloadQueueItem,
} from "./download-queue-store";

/** This book's place in the current user's queue, if it has one. */
export const useBookDownloadItem = (libraryItemId?: string | null) => {
  const userId = useDownloadUserId();
  return useDownloadQueueStore((state) => selectQueueItemForBook(state, libraryItemId, userId));
};

/** Live progress; undefined unless this item is the one transferring. */
export const useDownloadProgress = (id?: string | null): DownloadProgress | undefined =>
  useDownloadProgressStore((state) => (id ? state.progressById[id] : undefined));

/** Whole-number percentage, so a cover only redraws when the number changes. */
export const useDownloadPercent = (id?: string | null) =>
  useDownloadProgressStore((state) => (id ? (state.progressById[id]?.percent ?? 0) : 0));

export const useDownloadQueueItems = (): DownloadQueueItem[] => {
  const userId = useDownloadUserId();
  const items = useDownloadQueueStore((state) => state.items);
  return useMemo(() => items.filter((item) => item.ownerUserId === userId), [items, userId]);
};
