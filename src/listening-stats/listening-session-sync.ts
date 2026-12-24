import {
  listeningSessionsApi,
  type ServerListeningSession,
  type ServerListeningSessionsPage,
} from "@/api/listening-sessions-api";
import { authStore } from "@/auth/auth-store";
import {
  listeningSessionsRepository,
  type ListeningSessionWrite,
} from "@/data/sqlite/listening-sessions-repository";
import { waitUntilPlaybackNotPreparing } from "@/player/playback-preparation-yield";

/** The server reads every session on each request, so few large pages beat many small ones. */
export const SESSIONS_PAGE_SIZE = 100;
/** Another device can upload offline listening late, with an old `updatedAt`. */
const OVERLAP_MS = 7 * 24 * 60 * 60 * 1000;

export type ListeningSyncProgress = { imported: number; total: number };

const names = (values: (string | null | undefined)[] | null | undefined) =>
  (values ?? []).filter((value): value is string => Boolean(value?.trim()));

const finite = (value: number | null | undefined) =>
  typeof value === "number" && Number.isFinite(value) ? value : 0;

const describeDevice = (device: ServerListeningSession["deviceInfo"]) =>
  device?.model?.trim() ||
  device?.deviceName?.trim() ||
  [device?.browserName, device?.osName].filter(Boolean).join(" on ") ||
  device?.clientName?.trim() ||
  null;

/** Keep only what stats need: descriptions and chapters make server sessions very large. */
export const toListeningSessionWrite = (
  session: ServerListeningSession,
): ListeningSessionWrite | null => {
  if (!session.id || !(finite(session.startedAt) > 0)) return null;
  const metadata = session.mediaMetadata;
  return {
    id: session.id,
    origin: "server",
    libraryId: session.libraryId ?? null,
    libraryItemId: session.libraryItemId ?? null,
    episodeId: session.episodeId ?? null,
    mediaType: session.episodeId || session.mediaType === "podcast" ? "podcast" : "book",
    title: session.displayTitle ?? "",
    author: session.displayAuthor ?? "",
    authors: names(metadata?.authors?.map((author) => author?.name)),
    narrators: names(metadata?.narrators),
    genres: names(metadata?.genres),
    durationSeconds: finite(session.duration),
    startTimeSeconds: finite(session.startTime),
    currentTimeSeconds: finite(session.currentTime),
    timeListeningSeconds: finite(session.timeListening),
    startedAt: session.startedAt,
    updatedAt: finite(session.updatedAt) || session.startedAt,
    playMethod: session.playMethod ?? null,
    deviceName: describeDevice(session.deviceInfo),
  };
};

class ListeningSyncCancelledError extends Error {}

const loadPage = async (
  userKey: string,
  load: () => Promise<ServerListeningSessionsPage>,
): Promise<ServerListeningSessionsPage> => {
  const assertSameUser = () => {
    if (authStore.getState().activeLibraryUserKey !== userKey) {
      throw new ListeningSyncCancelledError("The signed-in listener changed");
    }
  };
  await waitUntilPlaybackNotPreparing();
  assertSameUser();
  const page = await load();
  // The response belongs to the account that asked for it; never file it under another.
  assertSameUser();
  return page;
};

const storePage = async (
  userKey: string,
  page: ServerListeningSessionsPage,
  libraryItemId?: string,
) => {
  await listeningSessionsRepository.upsert(
    userKey,
    page.sessions
      // Old sessions lost their item id, but the item's own list still includes them.
      .map((session) => ({ ...session, libraryItemId: session.libraryItemId ?? libraryItemId }))
      .map(toListeningSessionWrite)
      .filter((session): session is ListeningSessionWrite => session !== null),
  );
};

const importAll = async (
  userKey: string,
  onProgress?: (progress: ListeningSyncProgress) => void,
) => {
  const seen = new Set<string>();
  let watermark = 0;
  let total = 0;
  for (let pageIndex = 0; ; pageIndex += 1) {
    const page = await loadPage(userKey, () =>
      listeningSessionsApi.getAll(pageIndex, SESSIONS_PAGE_SIZE),
    );
    await storePage(userKey, page);
    total = page.total;
    for (const session of page.sessions) {
      seen.add(session.id);
      watermark = Math.max(watermark, finite(session.updatedAt));
    }
    onProgress?.({ imported: Math.min(seen.size, total), total });
    if (page.sessions.length === 0 || pageIndex + 1 >= page.numPages) break;
  }
  // Sessions deleted while paging can shift one past us, so only prune after a complete list.
  if (seen.size >= total) {
    await listeningSessionsRepository.deleteServerRowsExcept(userKey, seen);
  }
  const stored = await listeningSessionsRepository.countServerRows(userKey);
  await listeningSessionsRepository.setSyncState(userKey, {
    watermark,
    countDrift: total - stored,
  });
};

/**
 * Bring every stored session up to date. The first run imports the full history; later runs
 * read back to the last sync plus an overlap. If the totals then disagree (a session was
 * deleted, or uploaded very late) the history is imported again.
 */
export const syncAllListeningSessions = async (
  userKey: string,
  onProgress?: (progress: ListeningSyncProgress) => void,
) => {
  const state = await listeningSessionsRepository.getSyncState(userKey);
  if (!state) return importAll(userKey, onProgress);

  const readBackTo = state.watermark - OVERLAP_MS;
  let watermark = state.watermark;
  let total = 0;
  for (let pageIndex = 0; ; pageIndex += 1) {
    const page = await loadPage(userKey, () =>
      listeningSessionsApi.getAll(pageIndex, SESSIONS_PAGE_SIZE),
    );
    await storePage(userKey, page);
    total = page.total;
    let oldest = Infinity;
    for (const session of page.sessions) {
      watermark = Math.max(watermark, finite(session.updatedAt));
      oldest = Math.min(oldest, finite(session.updatedAt));
    }
    if (page.sessions.length === 0 || pageIndex + 1 >= page.numPages || oldest < readBackTo) break;
  }
  const stored = await listeningSessionsRepository.countServerRows(userKey);
  if (total - stored !== state.countDrift) return importAll(userKey, onProgress);
  await listeningSessionsRepository.setSyncState(userKey, { ...state, watermark });
};

/** Bring one audiobook's sessions up to date without importing the whole history. */
export const syncItemListeningSessions = async (userKey: string, libraryItemId: string) => {
  for (let pageIndex = 0; ; pageIndex += 1) {
    const page = await loadPage(userKey, () =>
      listeningSessionsApi.getForItem(libraryItemId, pageIndex, SESSIONS_PAGE_SIZE),
    );
    await storePage(userKey, page, libraryItemId);
    if (page.sessions.length === 0 || pageIndex + 1 >= page.numPages) return;
    // Later pages are older; once every session is stored there is nothing new in them.
    const stored = await listeningSessionsRepository.countServerRows(userKey, libraryItemId);
    if (stored >= page.total) return;
  }
};
