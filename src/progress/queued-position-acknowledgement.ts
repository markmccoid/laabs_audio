import { authStore } from "../auth/auth-store";
import {
  nativeListeningPosition,
  type ListeningPositionRecord,
  type ListeningPositionScope,
} from "./native-listening-position";
import { updateServerProgressCache } from "./server-progress-cache";

/** The same-place rule `syncListeningPosition` uses. Queued book times are whole seconds. */
const SAME_POSITION_SECONDS = 1;

/**
 * Call before sending a queued position, and call the result once the server accepted it.
 * Without this the device still looks ahead of the server, and would later override newer
 * progress from another device.
 *
 * The saved record is read before and after the request. If either is at another position, or a
 * seek happened between them, nothing is marked: the server did not receive that position.
 * Never throws: the queued position must be sent, and not resent, whatever the ledger does.
 */
export const prepareQueuedPositionAcknowledgement = async (
  scope: ListeningPositionScope,
  queued: { currentTimeSeconds: number; isFinished: boolean },
): Promise<() => Promise<void>> => {
  const skip = async () => undefined;
  const route = () => {
    const { activeLibraryUserKey, storedUserId, serverUrl } = authStore.getState();
    return JSON.stringify([activeLibraryUserKey ?? storedUserId, serverUrl]);
  };
  const wasSent = (record: ListeningPositionRecord | null): record is ListeningPositionRecord =>
    Boolean(record) &&
    record!.isFinished === queued.isFinished &&
    Math.abs(record!.positionMs / 1000 - queued.currentTimeSeconds) < SAME_POSITION_SECONDS;
  const sentRoute = route();
  try {
    if (nativeListeningPosition.capability() !== "native") return skip;
    const sent = await nativeListeningPosition.get(scope);
    if (!wasSent(sent)) return skip;
    return async () => {
      try {
        const current = await nativeListeningPosition.get(scope);
        if (!wasSent(current) || current.positionRevision !== sent.positionRevision) return;
        // After an account or server switch, the reply no longer proves this listener's server has it.
        if (route() !== sentRoute) return;
        // Cache first. Once the record is synced, a load trusts the cached server progress, and
        // the furthest copy wins: a stale one would undo a seek back. Episodes have no such cache.
        if (!scope.episodeId) {
          updateServerProgressCache(scope.ownerId, {
            libraryItemId: scope.libraryItemId,
            currentTimeSeconds: queued.currentTimeSeconds,
            durationSeconds: sent.durationMs / 1000,
            isFinished: queued.isFinished,
          });
        }
        await nativeListeningPosition.acknowledge(scope, sent.sequence, "synced");
      } catch (error) {
        warn(error);
      }
    };
  } catch (error) {
    warn(error);
    return skip;
  }
};

const warn = (error: unknown) => {
  if (__DEV__) console.warn("[queued-position-acknowledgement] failed", error);
};
