import { useCallback, useEffect } from "react";
import NetInfo from "@react-native-community/netinfo";
import { AppState } from "react-native";
import { shouldRefreshSoon } from "../api/auth-fetch";
import { canUseAudiobookshelfServer } from "./server-connection";
import { startServerRecovery } from "./server-recovery";
import { authStore, useAuthActions, useAuthStore } from "./auth-store";
import {
  selectHasOfflineContent,
  useDeviceBooksActions,
  useDeviceBooksStore,
} from "../store/device-books-store";
import { playerService } from "../player/player-service";
import { playbackStore } from "../player/playback-store";
import { streamHlsPolicy } from "../player/stream-hls-policy";
import { waitUntilPlaybackNotPreparing } from "../player/playback-preparation-yield";
import { recordProgressSyncIntent } from "../progress/progress-sync-intent-store";
import { queueUnsyncedListening } from "../progress/queue-unsynced-listening";
import { recordEpisodeProgressSyncIntent } from "../podcast/episode-progress-intent-store";
import {
  resolveBackgroundProgressIntent,
  routeBackgroundProgressIntent,
} from "../progress/background-progress-routing";
import { uploadLocalListening } from "../listening-stats/local-listening-upload";
import { syncPendingEpisodeProgressIntents } from "../podcast/episode-progress-sync-service";
import {
  flushBookmarkSidecars,
  startBookmarkSidecarSync,
} from "../bookmark-sidecar/sidecar-sync";
import { flushJournalSidecars } from "../bookmark-sidecar/journal-sync";
import { replayPendingPodcastPlaylistOperations } from "../podcast/podcast-playlist-sync";

export const useAuthBootstrap = () => {
  const status = useAuthStore((state) => state.status);
  const isOnline = useAuthStore((state) => state.isOnline);
  const canUseServer = useAuthStore(canUseAudiobookshelfServer);
  const refreshToken = useAuthStore((state) => state.refreshToken);
  const activeLibraryUserKey = useAuthStore((state) => state.activeLibraryUserKey);
  const activeLibraryId = useAuthStore((state) => state.activeLibraryId);
  const activeLibraryMediaType = useAuthStore(
    (state) => state.activeLibraryMediaType,
  );
  const storedUserId = useAuthStore((state) => state.storedUserId);
  const resolvedUserKey = activeLibraryUserKey ?? storedUserId;
  const hasOfflineContent = useDeviceBooksStore((state) =>
    selectHasOfflineContent(state, resolvedUserKey),
  );
  const {
    syncPendingProgress,
    syncPendingBookmarks,
    syncPendingBookmarkDeletes,
    syncPendingPlaylistOps,
  } = useDeviceBooksActions();
  const {
    hydrateFromStorage,
    setOnlineStatus,
    setHasOfflineContent,
    refreshSession,
  } = useAuthActions();

  useEffect(() => {
    if (!__DEV__) return;
    console.log("[auth-bootstrap]", {
      status,
      isOnline,
      hasOfflineContent,
      hasRefreshToken: Boolean(refreshToken),
      resolvedUserKey,
    });
  }, [hasOfflineContent, isOnline, refreshToken, resolvedUserKey, status]);

  useEffect(() => {
    hydrateFromStorage(hasOfflineContent).catch(() => undefined);
  }, [hasOfflineContent, hydrateFromStorage]);

  useEffect(() => {
    setHasOfflineContent(hasOfflineContent);
  }, [hasOfflineContent, setHasOfflineContent]);

  useEffect(() => {
    const serverRecovery = startServerRecovery();
    const unsubscribe = NetInfo.addEventListener((state) => {
      const online = state.isConnected ?? true;
      setOnlineStatus(online);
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
  }, [setOnlineStatus]);

  useEffect(() => {
    if (status === "hydrating") return;
    if (!refreshToken) return;
    if (isOnline) {
      refreshSession().catch(() => undefined);
    }
  }, [isOnline, refreshSession, refreshToken, status]);

  useEffect(() => startBookmarkSidecarSync(), []);

  const proactivelyRefreshIfExpiringSoon = useCallback(() => {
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
      void refreshSession({ force: true }).catch(() => undefined);
    }
  }, [refreshSession]);

  useEffect(() => {
    if (status !== "authenticated" || !isOnline || !refreshToken) return;
    proactivelyRefreshIfExpiringSoon();
    const interval = setInterval(() => {
      if (AppState.currentState === "active") {
        proactivelyRefreshIfExpiringSoon();
      }
    }, 60_000);
    return () => clearInterval(interval);
  }, [isOnline, proactivelyRefreshIfExpiringSoon, refreshToken, status]);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (nextState) => {
      if (nextState === "active") {
        proactivelyRefreshIfExpiringSoon();
        void playerService.reconcileNativePlayback().catch((error) => {
          if (__DEV__) console.warn("[progress] native foreground reconciliation failed", error);
        });
        return;
      }

      const playbackState = playbackStore.getState();
      const intent = resolveBackgroundProgressIntent({
        playback: playbackState,
        userKey: playbackState.ownerId ?? resolvedUserKey,
        libraryId: activeLibraryId,
      });
      if (!intent) return;
      routeBackgroundProgressIntent(intent, {
        recordBook: recordProgressSyncIntent,
        recordEpisode: recordEpisodeProgressSyncIntent,
      });
    });

    return () => subscription.remove();
  }, [activeLibraryId, proactivelyRefreshIfExpiringSoon, resolvedUserKey]);

  useEffect(() => {
    // Runs again once the server answers after a failed reconnect; the first run sent nothing.
    if (!isOnline || !canUseServer) return;
    if (status !== "authenticated") return;
    const abortController = new AbortController();
    const syncPending = async () => {
      const yieldIfPreparing = () =>
        waitUntilPlaybackNotPreparing({ signal: abortController.signal });
      await yieldIfPreparing();
      if (abortController.signal.aborted) return;
      if (resolvedUserKey) await queueUnsyncedListening(resolvedUserKey);
      if (abortController.signal.aborted) return;
      await syncPendingProgress().catch(() => undefined);
      await yieldIfPreparing();
      if (abortController.signal.aborted) return;
      if (resolvedUserKey) {
        await syncPendingEpisodeProgressIntents({ userKey: resolvedUserKey }).catch(
          () => undefined,
        );
      }
      // After progress: a downloaded session waits until its book's position has been sent.
      await uploadLocalListening();
      await yieldIfPreparing();
      if (abortController.signal.aborted) return;
      await syncPendingBookmarkDeletes().catch(() => undefined);
      await syncPendingBookmarks().catch(() => undefined);
      await syncPendingPlaylistOps().catch(() => undefined);
      await yieldIfPreparing();
      if (abortController.signal.aborted) return;
      await flushBookmarkSidecars().catch(() => undefined);
      await flushJournalSidecars().catch(() => undefined);
      if (
        activeLibraryMediaType?.trim().toLowerCase() === "podcast" &&
        activeLibraryUserKey &&
        activeLibraryId
      ) {
        await yieldIfPreparing();
        if (abortController.signal.aborted) return;
        await replayPendingPodcastPlaylistOperations({
          userKey: activeLibraryUserKey,
          libraryId: activeLibraryId,
        }).catch(() => undefined);
      }
    };
    syncPending().catch(() => undefined);
    return () => abortController.abort();
  }, [
    isOnline,
    canUseServer,
    status,
    syncPendingBookmarkDeletes,
    syncPendingBookmarks,
    syncPendingPlaylistOps,
    syncPendingProgress,
    resolvedUserKey,
    activeLibraryId,
    activeLibraryMediaType,
    activeLibraryUserKey,
  ]);

  return { status };
};
