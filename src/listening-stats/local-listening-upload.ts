import { Platform } from "react-native";
import { AbsApiError } from "@/api/abs-client";
import { listeningSessionsApi, type LocalSessionUpload } from "@/api/listening-sessions-api";
import { buildPlaybackDeviceInfo } from "@/api/playback-api";
import { authStore } from "@/auth/auth-store";
import {
  listeningSessionsRepository,
  type ListeningSessionWrite,
} from "@/data/sqlite/listening-sessions-repository";
import { waitUntilPlaybackNotPreparing } from "@/player/playback-preparation-yield";
import { getEpisodeProgressSyncIntent } from "@/podcast/episode-progress-intent-store";
import { getPendingProgressSyncIntent } from "@/progress/progress-sync-intent-store";
import { dayKey } from "./listening-days";
import { localListeningRecorder } from "./local-listening-recorder";
import { listenedSeconds, type LocalListeningSession } from "./local-listening-sessions";

const UPLOAD_BATCH_SIZE = 50;
/** Audiobookshelf's PlayMethod.LOCAL. */
export const PLAY_METHOD_LOCAL = 3;
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** Errors that will never succeed for this session: its item or library is gone or off limits. */
const isPermanentFailure = (result: { statusCode?: number; error?: string }) =>
  result.statusCode === 403 ||
  result.error === "Media item not found" ||
  result.error === "Library not found";

const toUpload = (session: LocalListeningSession): LocalSessionUpload => ({
  id: session.id,
  libraryItemId: session.libraryItemId,
  episodeId: session.episodeId,
  mediaType: session.episodeId ? "podcast" : "book",
  displayTitle: session.title,
  displayAuthor: session.author,
  duration: session.durationSeconds,
  playMethod: PLAY_METHOD_LOCAL,
  mediaPlayer: Platform.OS,
  date: dayKey(session.updatedAt),
  dayOfWeek: WEEKDAYS[new Date(session.updatedAt).getDay()],
  timeListening: listenedSeconds(session),
  startTime: session.startTimeSeconds,
  currentTime: session.currentTimeSeconds,
  startedAt: session.startedAt,
  updatedAt: session.updatedAt,
});

const toRow = (session: LocalListeningSession, deviceName: string): ListeningSessionWrite => ({
  id: session.id,
  origin: "local",
  libraryId: null,
  libraryItemId: session.libraryItemId,
  episodeId: session.episodeId,
  mediaType: session.episodeId ? "podcast" : "book",
  title: session.title,
  author: session.author,
  authors: session.author ? [session.author] : [],
  narrators: [],
  genres: [],
  durationSeconds: session.durationSeconds,
  startTimeSeconds: session.startTimeSeconds,
  currentTimeSeconds: session.currentTimeSeconds,
  timeListeningSeconds: listenedSeconds(session),
  startedAt: session.startedAt,
  updatedAt: session.updatedAt,
  playMethod: PLAY_METHOD_LOCAL,
  deviceName,
});

/** Copy sessions held on the device into SQLite, so stats include them before any upload. */
export const projectLocalListening = (userKey: string) =>
  listeningSessionsRepository.upsert(
    userKey,
    localListeningRecorder
      .list(userKey)
      .map((session) => toRow(session, buildPlaybackDeviceInfo().model)),
  );

/**
 * The upload also moves the server's position to the session's, unless the server's own is
 * newer. While a position change is still waiting to be sent, the server's is out of date, so
 * the session waits for it.
 */
const isPositionSettled = (session: LocalListeningSession) =>
  session.episodeId
    ? !getEpisodeProgressSyncIntent(session.libraryItemId, session.episodeId, session.ownerId)
    : !getPendingProgressSyncIntent(session.libraryItemId, session.ownerId);

const canUploadFor = (userKey: string) => {
  const auth = authStore.getState();
  return (
    auth.status === "authenticated" &&
    auth.isOnline !== false &&
    auth.activeLibraryUserKey === userKey
  );
};

const runUpload = async (userKey: string) => {
  if (localListeningRecorder.listPending(userKey).length === 0) return;
  await waitUntilPlaybackNotPreparing();
  // A session the server refuses for good is dropped from the queue, but only once stats have it.
  const projected = await projectLocalListening(userKey).then(
    () => true,
    () => false,
  );

  const pending = localListeningRecorder.listPending(userKey).filter(isPositionSettled);
  for (let index = 0; index < pending.length; index += UPLOAD_BATCH_SIZE) {
    if (!canUploadFor(userKey)) return;
    const batch = pending.slice(index, index + UPLOAD_BATCH_SIZE);
    const response = await listeningSessionsApi.uploadLocal(
      batch.map(toUpload),
      buildPlaybackDeviceInfo(),
    );
    const updatedAtById = new Map(batch.map((session) => [session.id, session.updatedAt]));
    for (const result of response?.results ?? []) {
      const updatedAt = updatedAtById.get(result.id);
      if (updatedAt === undefined) continue;
      if (result.success || (projected && isPermanentFailure(result))) {
        localListeningRecorder.settle(result.id, updatedAt);
      }
    }
  }
};

let inFlight: Promise<void> | null = null;

/**
 * Send downloaded listening to the server. Safe to call often: calls join one run, and
 * anything that fails stays queued for the next call. Never throws.
 */
export const uploadLocalListening = (): Promise<void> => {
  if (inFlight) return inFlight;
  const userKey = authStore.getState().activeLibraryUserKey;
  if (!userKey || !canUploadFor(userKey)) return Promise.resolve();
  inFlight = runUpload(userKey)
    .catch((error) => {
      if (__DEV__) {
        console.warn("[listening-stats] local session upload failed", {
          status: error instanceof AbsApiError ? error.status : null,
          message: error instanceof Error ? error.message : String(error),
        });
      }
    })
    .finally(() => {
      inFlight = null;
    });
  return inFlight;
};
