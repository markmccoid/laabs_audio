import { authStore } from "@/auth/auth-store";
import { isImportedAudiobookId } from "@/imported/imported-audiobook-identity";
import { companionClient, companionErrorCode } from "./companion-client";
import type { JournalRating, RatingScale } from "./journal-format";
import { mergeJournalRating } from "./journal-merge";
import { journalSidecarStore, journalStateActions } from "./journal-sidecar-store";
import type { SidecarItemInfo } from "./sidecar-format";
import { resolveCompanion } from "./sidecar-sync";

/**
 * Journal Sidecar sync (laabs-companion `GET`/`PUT /v1/items/:id/journal`).
 * The device keeps each rating and is the source of what the user last chose;
 * the Companion merges last-write-wins on `rating.updatedAt` with the same
 * `mergeJournalRating` this file runs on what comes back.
 */

/** LAABS Audio rates books 1–10. */
export const BOOK_RATING_SCALE: RatingScale = "10-star";
export const BOOK_RATING_MAX = 10;

export type JournalSyncResult = "synced" | "unavailable" | "unsupported" | "error";

const getActiveContext = () => {
  const auth = authStore.getState();
  const userKey = auth.storedUserId?.trim();
  if (auth.status !== "authenticated" || auth.isOnline === false) return null;
  if (!userKey || !auth.activeSessionKey) return null;
  return { userKey, sessionKey: auth.activeSessionKey };
};

const readEntry = (userKey: string, libraryItemId: string) =>
  journalSidecarStore.getState().entriesByUser[userKey]?.[libraryItemId] ?? null;

const sameRating = (left: JournalRating | null | undefined, right: JournalRating | null | undefined) =>
  (left ?? null) === (right ?? null) ||
  (!!left && !!right && left.updatedAt === right.updatedAt && left.value === right.value);

const syncOnce = async (
  libraryItemId: string,
  item: SidecarItemInfo | undefined,
): Promise<JournalSyncResult> => {
  const context = getActiveContext();
  if (!context) return "unavailable";
  const baseUrl = await resolveCompanion();
  if (!baseUrl) return "unavailable";

  const local = readEntry(context.userKey, libraryItemId);
  const sent = local?.dirty ? local.rating : undefined;
  try {
    // A dirty rating is pushed; the PUT returns the merged document, so it doubles as the pull.
    const document = sent
      ? await companionClient.putJournal(baseUrl, libraryItemId, { item, rating: sent })
      : await companionClient.getJournal(baseUrl, libraryItemId);
    journalStateActions.setSupport(context.sessionKey, "supported");

    // The user may have rated again while this request was out.
    const current = readEntry(context.userKey, libraryItemId);
    const merged = mergeJournalRating(current?.rating, document?.rating);
    const stillDirty = Boolean(current?.dirty) && !sameRating(current?.rating, sent);
    journalStateActions.setEntry(context.userKey, libraryItemId, {
      rating: merged,
      dirty: stillDirty,
    });
    return "synced";
  } catch (error) {
    if (companionErrorCode(error) === "not_found") {
      // An older Companion: it has no /journal route.
      journalStateActions.setSupport(context.sessionKey, "unsupported");
      return "unsupported";
    }
    if (__DEV__) console.warn("[journal-sidecar] sync failed", libraryItemId, error);
    return "error";
  }
};

type InFlight = { promise: Promise<JournalSyncResult>; again: boolean; item?: SidecarItemInfo };
const inFlight = new Map<string, InFlight>();

/**
 * Pushes this device's rating if it changed, otherwise pulls the stored one.
 * Calls for an item already syncing run once more after it finishes, so the
 * latest tap always reaches the Companion.
 */
export const syncBookJournal = (
  libraryItemId: string,
  item?: SidecarItemInfo,
): Promise<JournalSyncResult> => {
  if (isImportedAudiobookId(libraryItemId)) return Promise.resolve("unavailable");
  const running = inFlight.get(libraryItemId);
  if (running) {
    running.again = true;
    running.item = item ?? running.item;
    return running.promise;
  }

  const state: InFlight = { promise: Promise.resolve("synced"), again: false, item };
  state.promise = (async () => {
    let result: JournalSyncResult;
    do {
      state.again = false;
      result = await syncOnce(libraryItemId, state.item);
    } while (state.again && result === "synced");
    return result;
  })().finally(() => inFlight.delete(libraryItemId));
  inFlight.set(libraryItemId, state);
  return state.promise;
};

/** Rates a book 1–10, or clears its rating with `null`, then uploads it. */
export const setBookRating = (
  libraryItemId: string,
  value: number | null,
  item?: SidecarItemInfo,
) => {
  const userKey = authStore.getState().storedUserId?.trim();
  if (!userKey) return;
  const rating: JournalRating = {
    value: value === null ? null : Math.min(BOOK_RATING_MAX, Math.max(1, Math.round(value))),
    scale: BOOK_RATING_SCALE,
    updatedAt: Date.now(),
  };
  journalStateActions.setEntry(userKey, libraryItemId, { rating, dirty: true });
  void syncBookJournal(libraryItemId, item);
};

/** Uploads every rating made while the Companion couldn't be reached. */
export const flushJournalSidecars = async () => {
  const userKey = getActiveContext()?.userKey;
  if (!userKey) return;
  const entries = journalSidecarStore.getState().entriesByUser[userKey] ?? {};
  for (const [libraryItemId, entry] of Object.entries(entries)) {
    if (!entry.dirty) continue;
    const result = await syncBookJournal(libraryItemId);
    if (result === "unavailable" || result === "unsupported") return;
  }
};
