import type { UserBookProgress } from "@/api/me-api";
import { patchAssistantCatalogProgress } from "./assistant-catalog-writes";
import { getDb, initializeShadowDatabaseInternal } from "./shadow-db-core";
import { boolToInt, now } from "./shadow-shared";

// Separate from overlay-writes, which imports the device books store: that store's reconnect
// sync reaches this write, and must not import itself through it.
export const upsertShadowServerProgressProjection = async (
  userId: string,
  progress: UserBookProgress,
  options?: { markPlayed?: boolean },
) => {
  if (!userId || !progress.libraryItemId) return;
  const db = await getDb();
  await initializeShadowDatabaseInternal();
  const observedAt = now();

  await db.runAsync(
    `INSERT OR REPLACE INTO user_server_progress (
      user_id, library_item_id, progress_id, media_item_id, duration, progress_percent,
      current_time, is_finished, hide_from_continue_listening, started_at, finished_at,
      server_last_update, last_server_observed_at, not_observed_since, payload_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      userId,
      progress.libraryItemId,
      progress.progressId ?? null,
      progress.mediaItemId ?? null,
      progress.duration,
      progress.progressPercent,
      progress.currentTime,
      boolToInt(progress.isFinished),
      boolToInt(progress.hideFromContinueListening),
      progress.startedAt,
      progress.finishedAt ?? null,
      progress.lastUpdate,
      observedAt,
      null,
      JSON.stringify(progress),
    ],
  );
  await patchAssistantCatalogProgress(userId, progress.libraryItemId, {
    progressPercent: progress.progressPercent,
    currentTimeSeconds: progress.currentTime,
    isFinished: progress.isFinished,
    lastPlayedAt: options?.markPlayed ? progress.lastUpdate : undefined,
  });
};
