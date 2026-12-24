import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { useAuthStore } from "@/auth/auth-store";
import { listeningSessionsRepository } from "@/data/sqlite/listening-sessions-repository";
import { isImportedAudiobookId } from "@/imported/imported-audiobook-identity";
import { usePlaybackStore } from "@/player/playback-store";
import { queryKeys } from "@/query/query-keys";
import {
  syncAllListeningSessions,
  syncItemListeningSessions,
  type ListeningSyncProgress,
} from "./listening-session-sync";
import { projectLocalListening, uploadLocalListening } from "./local-listening-upload";

const readSessions = async (userKey: string, libraryItemId?: string) => {
  // Listening still on the device counts too; stats must not fail because it could not be copied.
  await projectLocalListening(userKey).catch(() => undefined);
  return listeningSessionsRepository.listBookSessions(userKey, libraryItemId);
};

const useListeningSessions = (options: {
  libraryItemId?: string;
  enabled: boolean;
  sync: (userKey: string) => Promise<void>;
}) => {
  const queryClient = useQueryClient();
  // Signed out, the remembered listener's saved sessions still show; only the sync needs a session.
  const userKey = useAuthStore((state) => state.activeLibraryUserKey ?? state.storedUserId);
  const isAuthenticated = useAuthStore((state) => state.status === "authenticated");
  const isOffline = useAuthStore((state) => state.isOnline === false);
  const enabled = options.enabled && Boolean(userKey);
  const canSync = enabled && isAuthenticated && !isOffline;
  const itemKey = options.libraryItemId ?? null;

  const rows = useQuery({
    queryKey: queryKeys.listeningSessions(userKey, itemKey),
    queryFn: () => readSessions(userKey as string, options.libraryItemId),
    enabled,
    // A local read: always re-read on open so listening since the last visit shows.
    staleTime: 0,
  });
  const sync = useQuery({
    queryKey: queryKeys.listeningSessionsSync(userKey, itemKey),
    queryFn: async () => {
      await uploadLocalListening();
      await options.sync(userKey as string);
      await queryClient.invalidateQueries({
        queryKey: queryKeys.listeningSessions(userKey, itemKey),
      });
      return Date.now();
    },
    enabled: canSync,
  });

  // These screens stay mounted while the listener plays, pauses and changes tabs.
  const refreshRows = useCallback(() => {
    void queryClient.invalidateQueries({
      queryKey: queryKeys.listeningSessions(userKey, itemKey),
    });
  }, [itemKey, queryClient, userKey]);
  const isPlaying = usePlaybackStore((state) => state.playbackState === "playing");
  useEffect(() => {
    if (!isPlaying) refreshRows();
  }, [isPlaying, refreshRows]);
  useFocusEffect(
    useCallback(() => {
      refreshRows();
      if (!canSync) return;
      void queryClient.refetchQueries({
        queryKey: queryKeys.listeningSessionsSync(userKey, itemKey),
        type: "active",
        stale: true,
      });
    }, [canSync, itemKey, queryClient, refreshRows, userKey]),
  );

  return {
    sessions: rows.data,
    readError: rows.error,
    syncError: sync.error,
    isSyncing: sync.isFetching,
    hasSynced: sync.isSuccess,
    isOffline,
    isSignedOut: !isAuthenticated,
    refresh: sync.refetch,
  };
};

/** One audiobook's sessions. Imported Audiobooks never reach the server and have none. */
export const useBookListeningSessions = (libraryItemId: string | undefined, enabled = true) => {
  const sync = useCallback(
    (userKey: string) => syncItemListeningSessions(userKey, libraryItemId as string),
    [libraryItemId],
  );
  return useListeningSessions({
    libraryItemId,
    enabled: enabled && Boolean(libraryItemId) && !isImportedAudiobookId(libraryItemId),
    sync,
  });
};

/** Every audiobook session, importing the full history the first time. */
export const useAllListeningSessions = () => {
  const [importProgress, setImportProgress] = useState<ListeningSyncProgress | null>(null);
  const sync = useCallback(
    (userKey: string) =>
      syncAllListeningSessions(userKey, setImportProgress).finally(() => setImportProgress(null)),
    [],
  );
  return { ...useListeningSessions({ enabled: true, sync }), importProgress };
};
