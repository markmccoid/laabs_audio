import NetInfo from "@react-native-community/netinfo";
import { AppState } from "react-native";
import { shouldRefreshSoon } from "../api/auth-fetch";
import { flushJournalSidecars } from "../bookmark-sidecar/journal-sync";
import { flushBookmarkSidecars, startBookmarkSidecarSync } from "../bookmark-sidecar/sidecar-sync";
import { uploadLocalListening } from "../listening-stats/local-listening-upload";
import { waitUntilPlaybackNotPreparing } from "../player/playback-preparation-yield";
import { playbackStore } from "../player/playback-store";
import { playerService } from "../player/player-service";
import { streamHlsPolicy } from "../player/stream-hls-policy";
import { recordEpisodeProgressSyncIntent } from "../podcast/episode-progress-intent-store";
import { syncPendingEpisodeProgressIntents } from "../podcast/episode-progress-sync-service";
import { replayPendingPodcastPlaylistOperations } from "../podcast/podcast-playlist-sync";
import {
  resolveBackgroundProgressIntent,
  routeBackgroundProgressIntent,
} from "../progress/background-progress-routing";
import { recordProgressSyncIntent } from "../progress/progress-sync-intent-store";
import { queueUnsyncedListening } from "../progress/queue-unsynced-listening";
import { deviceBooksStore, selectHasOfflineContent } from "../store/device-books-store";
import { setReliableInterval } from "../utils/reliable-timer";
import { authStore } from "./auth-store";
import { canUseAudiobookshelfServer } from "./server-connection";
import { startServerRecovery } from "./server-recovery";

const TOKEN_CHECK_INTERVAL_MS = 60_000;

const readSession = () => {
  const auth = authStore.getState();
  const resolvedUserKey = auth.activeLibraryUserKey ?? auth.storedUserId;
  return {
    status: auth.status,
    isOnline: auth.isOnline,
    canUseServer: canUseAudiobookshelfServer(auth),
    refreshToken: auth.refreshToken,
    activeLibraryUserKey: auth.activeLibraryUserKey,
    activeLibraryId: auth.activeLibraryId,
    activeLibraryMediaType: auth.activeLibraryMediaType,
    resolvedUserKey,
    hasOfflineContent: selectHasOfflineContent(deviceBooksStore.getState(), resolvedUserKey),
  };
};
type Session = ReturnType<typeof readSession>;
type Effect = {
  keys: readonly (keyof Session)[];
  run: (session: Session) => void | (() => void);
};

/** `useEffect` without React: each effect runs now, and again when one of its values changes. */
const watchSession = (effects: readonly Effect[]) => {
  const cleanups = effects.map((): void | (() => void) => undefined);
  let previous: Session | null = null;
  let isScheduled = false;
  let isStopped = false;

  const check = () => {
    isScheduled = false;
    if (isStopped) return;
    const before = previous;
    const session = readSession();
    previous = session;
    effects.forEach(({ keys, run }, index) => {
      if (before && keys.every((key) => Object.is(before[key], session[key]))) return;
      cleanups[index]?.();
      cleanups[index] = run(session);
    });
  };
  // Changes made together are handled once, as React would. A promise, because timers can stall
  // in the car (see reliable-timer.ts).
  const schedule = () => {
    if (isScheduled) return;
    isScheduled = true;
    void Promise.resolve().then(check);
  };

  const unsubscribeAuth = authStore.subscribe(schedule);
  const unsubscribeBooks = deviceBooksStore.subscribe(schedule);
  check();

  return () => {
    isStopped = true;
    unsubscribeAuth();
    unsubscribeBooks();
    cleanups.forEach((cleanup) => cleanup?.());
  };
};

const refreshTokenIfExpiringSoon = () => {
  const auth = authStore.getState();
  if (
    auth.status !== "authenticated" ||
    !auth.isOnline ||
    !auth.refreshToken ||
    playbackStore.getState().isPreparingPlayback
  ) {
    return;
  }
  if (shouldRefreshSoon()) {
    void auth.actions.refreshSession({ force: true }).catch(() => undefined);
  }
};

const watchNetwork = () => {
  const serverRecovery = startServerRecovery();
  const unsubscribe = NetInfo.addEventListener((state) => {
    authStore.getState().actions.setOnlineStatus(state.isConnected ?? true);
    const details = state.details as
      | { cellularGeneration?: string | null; ssid?: string | null; bssid?: string | null }
      | null
      | undefined;
    streamHlsPolicy.notifyNetworkStateChanged({
      type: state.type,
      isConnected: state.isConnected,
      cellularGeneration: details?.cellularGeneration ?? null,
      ssid: details?.ssid ?? null,
      bssid: details?.bssid ?? null,
    });
    serverRecovery.checkNow();
  });
  return () => {
    unsubscribe();
    serverRecovery.stop();
  };
};

/** Queue the position on the way to the background, since the app may not come back. */
const queueProgressForBackground = () => {
  const playback = playbackStore.getState();
  const { resolvedUserKey, activeLibraryId } = readSession();
  const intent = resolveBackgroundProgressIntent({
    playback,
    userKey: playback.ownerId ?? resolvedUserKey,
    libraryId: activeLibraryId,
  });
  if (!intent) return;
  routeBackgroundProgressIntent(intent, {
    recordBook: recordProgressSyncIntent,
    recordEpisode: recordEpisodeProgressSyncIntent,
  });
};

const watchAppState = () => {
  const subscription = AppState.addEventListener("change", (nextState) => {
    if (nextState !== "active") {
      queueProgressForBackground();
      return;
    }
    refreshTokenIfExpiringSoon();
    void playerService.reconcileNativePlayback().catch((error) => {
      if (__DEV__) console.warn("[progress] native foreground reconciliation failed", error);
    });
  });
  return () => subscription.remove();
};

const sendPending = async (session: Session, signal: AbortSignal) => {
  const { resolvedUserKey, activeLibraryUserKey, activeLibraryId, activeLibraryMediaType } =
    session;
  const books = deviceBooksStore.getState().actions;
  const yieldIfPreparing = () => waitUntilPlaybackNotPreparing({ signal });

  await yieldIfPreparing();
  if (signal.aborted) return;
  if (resolvedUserKey) await queueUnsyncedListening(resolvedUserKey);
  if (signal.aborted) return;
  await books.syncPendingProgress().catch(() => undefined);
  await yieldIfPreparing();
  if (signal.aborted) return;
  if (resolvedUserKey) {
    await syncPendingEpisodeProgressIntents({ userKey: resolvedUserKey }).catch(() => undefined);
  }
  // After progress: a downloaded session waits until its book's position has been sent.
  await uploadLocalListening();
  await yieldIfPreparing();
  if (signal.aborted) return;
  await books.syncPendingBookmarkDeletes().catch(() => undefined);
  await books.syncPendingBookmarks().catch(() => undefined);
  await books.syncPendingPlaylistOps().catch(() => undefined);
  await yieldIfPreparing();
  if (signal.aborted) return;
  await flushBookmarkSidecars().catch(() => undefined);
  await flushJournalSidecars().catch(() => undefined);
  if (
    activeLibraryMediaType?.trim().toLowerCase() === "podcast" &&
    activeLibraryUserKey &&
    activeLibraryId
  ) {
    await yieldIfPreparing();
    if (signal.aborted) return;
    await replayPendingPodcastPlaylistOperations({
      userKey: activeLibraryUserKey,
      libraryId: activeLibraryId,
    }).catch(() => undefined);
  }
};

const sessionEffects: readonly Effect[] = [
  {
    keys: ["status", "isOnline", "hasOfflineContent", "refreshToken", "resolvedUserKey"],
    run: ({ status, isOnline, hasOfflineContent, refreshToken, resolvedUserKey }) => {
      if (!__DEV__) return;
      console.log("[session-runtime]", {
        status,
        isOnline,
        hasOfflineContent,
        hasRefreshToken: Boolean(refreshToken),
        resolvedUserKey,
      });
    },
  },
  {
    keys: ["hasOfflineContent"],
    run: ({ hasOfflineContent }) => {
      const { actions } = authStore.getState();
      actions.hydrateFromStorage(hasOfflineContent).catch(() => undefined);
      actions.setHasOfflineContent(hasOfflineContent);
    },
  },
  {
    keys: ["status", "isOnline", "refreshToken"],
    run: ({ status, isOnline, refreshToken }) => {
      if (status === "hydrating" || !refreshToken || !isOnline) return;
      authStore.getState().actions.refreshSession().catch(() => undefined);
    },
  },
  {
    keys: ["status", "isOnline", "refreshToken"],
    run: ({ status, isOnline, refreshToken }) => {
      if (status !== "authenticated" || !isOnline || !refreshToken) return;
      refreshTokenIfExpiringSoon();
      const interval = setReliableInterval(() => {
        if (AppState.currentState === "active") refreshTokenIfExpiringSoon();
      }, TOKEN_CHECK_INTERVAL_MS);
      return () => interval.cancel();
    },
  },
  {
    keys: [
      "status",
      "isOnline",
      // Runs again once the server answers after a failed reconnect; the first run sent nothing.
      "canUseServer",
      "resolvedUserKey",
      "activeLibraryId",
      "activeLibraryMediaType",
      "activeLibraryUserKey",
    ],
    run: (session) => {
      if (session.status !== "authenticated" || !session.isOnline || !session.canUseServer) return;
      const abortController = new AbortController();
      sendPending(session, abortController.signal).catch(() => undefined);
      return () => abortController.abort();
    },
  },
];

let stopRuntime: (() => void) | null = null;

/**
 * Watches the network, keeps the session signed in, recovers the server connection and sends
 * whatever was saved offline. It has no React in it, because a launch from the car never mounts
 * the phone UI. The phone UI and a CarPlay connection both start it; only the first call does
 * anything. Returns a stop function for tests.
 */
export const startSessionRuntime = () => {
  if (stopRuntime) return stopRuntime;
  const stops = [
    watchNetwork(),
    startBookmarkSidecarSync(),
    watchAppState(),
    watchSession(sessionEffects),
  ];
  stopRuntime = () => {
    stopRuntime = null;
    stops.forEach((stop) => stop());
  };
  return stopRuntime;
};
