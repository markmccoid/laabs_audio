import "@/widgets/LaabsAudioWidget";
import type { QueryKey } from "@tanstack/react-query";
import { PersistQueryClientProvider } from "@tanstack/react-query-persist-client";
import * as Linking from "expo-linking";
import {
  Stack,
  router,
  useGlobalSearchParams,
  useSegments,
  type NativeStackNavigationOptions,
} from "expo-router";
import { ThemeProvider } from "expo-router/react-navigation";
import * as SplashScreen from "expo-splash-screen";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, View } from "react-native";
import { runAfterInteractions, type DeferredTask } from "@/utils/run-after-interactions";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { Toaster } from "react-native-sonner";
import { Uniwind } from "uniwind";
import { AmbientCoordinator } from "../ambient/ambient-coordinator";
import { selectAccessMode, useAuthStore } from "../auth/auth-store";
import { isLocalOnlyAccessMode } from "../auth/local-only-access-mode";
import { CarPlayShelfPublisher } from "../carplay/carplay-shelf-publisher";
import { useAuthBootstrap } from "../auth/use-auth-bootstrap";
import { isImportedAudiobookId } from "../imported/imported-audiobook-identity";
import { deviceBooksStore } from "../store/device-books-store";
import { prepareImportedAudiobooks } from "../imported/imported-audiobook-library";
import { PlaybackLoadingToastCoordinator } from "../player/playback-loading-toast-coordinator";
import { DownloadQueueButton } from "../components/downloads/download-queue-button";
import { DownloadToasts } from "../components/downloads/download-toasts";
import { startBookDownloads } from "../downloads/book-downloads";
import { useSqliteActiveLibraryRefresh } from "../data/sqlite/use-sqlite-active-library-refresh";
import { LibraryActivationOverlay } from "../components/library-activation-overlay";
import { LibrarySelectionGate } from "../components/library-selection-gate";
import { OfflineConnectionBanner } from "../components/offline-connection-banner";
import { SessionSignInBanner } from "../components/session-sign-in-banner";
import "../global.css";
import { resolveAssistantOpenHoldId } from "../navigation/assistant-open-destination";
import { extractBookDetailIdFromUrl } from "../navigation/book-links";
import { goHome } from "../navigation/go-home";
import { useAssistantOpenNavigation } from "../navigation/use-assistant-open-navigation";
import { useAssistantSearchNavigation } from "../navigation/use-assistant-search-navigation";
import { handleAssistantAction } from "../assistant/assistant-action-handlers";
import { startAssistantActionRuntime } from "../assistant/assistant-bridge";
import {
  resolveAssistantUserId,
  startAssistantRuntimeContextSubscription,
} from "../assistant/assistant-runtime-context";
import {
  getAuthenticatedRouteState,
  isKnownAuthenticatedRoute,
} from "../navigation/authenticated-route-state";
import { resolveListeningOwnerKey } from "../auth/listening-owner";
import { playerService } from "../player/player-service";
import { waitUntilPlaybackNotPreparing } from "../player/playback-preparation-yield";
import { playbackStore, usePlaybackStore } from "../player/playback-store";
import { configureRevenueCat } from "../purchases/revenuecat";
import { settingsStore } from "../store/settings-store";
import { initializeTranscribeAfterDownloadWatcher } from "../transcription/book-transcription";
import { FIVE_MINUTES_MS, queryClient } from "../query/query-client";
import { queryKeys } from "../query/query-keys";
import { clearSessionQueryCache } from "../query/session-query-cache";
import { fetchReconciledUserServerState } from "../query/user-server-state-reconcile";
import { savedQueriesPersister } from "../query/saved-queries-persister";
import { getPersistedQueryCacheSizeBytes } from "../store/mmkv-query-persister";
import {
  useApplyAccentThemeOverrides,
  useNavigationTheme,
  useThemeColors,
} from "../theme/use-app-theme";
import { logStartupDuration, logStartupEvent, markStartup } from "../utils/dev-startup-tracing";
import { initializeShadowDatabaseInternal } from "../data/sqlite/shadow-db-core";
import {
  getStartupPresentationState,
  runAfterStartupPresentation,
  subscribeStartupPresentation,
} from "../utils/startup-presentation";
import { startAssistantCatalogNativeSync } from "../assistant/assistant-surface-lifecycle";
import { AssistantBridgeModule } from "../native/assistant";

const logStartupDebug = (event: string, payload?: Record<string, unknown>) => {
  void event;
  void payload;
};

void SplashScreen.preventAutoHideAsync().catch(() => undefined);
// Dissolve the splash into the already-drawn app instead of cutting away. This does not move
// when the splash hides; hideNativeSplash still decides that.
SplashScreen.setOptions({ fade: true, duration: 300 });

const resolveParam = (value?: string | string[]) => {
  if (Array.isArray(value)) {
    return value[0];
  }
  return typeof value === "string" ? value : undefined;
};

const getWarmQueryState = (queryKey: QueryKey) => {
  const state = queryClient.getQueryState(queryKey);

  if (!state) {
    return {
      cacheState: "missing",
      isStale: true,
      dataUpdatedAt: null,
    } as const;
  }

  const hasData = state.data !== undefined;
  const isStale =
    !hasData ||
    state.isInvalidated ||
    state.dataUpdatedAt <= 0 ||
    Date.now() - state.dataUpdatedAt > FIVE_MINUTES_MS;

  return {
    cacheState: hasData ? "present" : "empty",
    isStale,
    dataUpdatedAt: state.dataUpdatedAt || null,
  } as const;
};

// Recover the viewed book id when the router is already sitting on the Home detail route.
const getReturnToLibraryItemId = (
  segments: string[],
  globalParams: { libraryItemId?: string | string[] },
) =>
  segments[0] === "(tabs)" && segments[1] === "(home)" && segments[2] === "[libraryItemId]"
    ? resolveParam(globalParams.libraryItemId)
    : undefined;


const isActivePlaybackState = (playbackState: string) =>
  playbackState === "loading" ||
  playbackState === "ready" ||
  playbackState === "playing" ||
  playbackState === "paused";

// A cold launch hydrates the playback store to a non-active state; only then is it
// safe to restore the last book without clobbering live playback.
const isRestorableIdlePlaybackState = (playbackState: string) =>
  playbackState === "idle" || playbackState === "ended";

// Shared presentation for the utility bottom sheets pushed over the root stack.
// Pass overrides for per-sheet detents, headers, or content styling.
const sheetScreenOptions = (
  backgroundColor: string,
  overrides: NativeStackNavigationOptions = {},
): NativeStackNavigationOptions => ({
  presentation: "formSheet",
  animation: "slide_from_bottom",
  sheetAllowedDetents: [0.45, 0.9],
  sheetGrabberVisible: true,
  sheetCornerRadius: 20,
  contentStyle: { backgroundColor },
  ...overrides,
});

const BOOKMARK_SHEET_DETENTS = [0.62, 0.95];

const hasClipSeedParams = (params: unknown) =>
  Boolean(params && typeof params === "object" && "clipStartSeconds" in params);

// Cheap synchronous check (no queue building): does this book have audio on the device?
const hasLocalAudioForStartupRestore = (libraryItemId: string) => {
  if (isImportedAudiobookId(libraryItemId)) return true;
  const { downloadedDetailsById, downloadedBookData } = deviceBooksStore.getState();
  return Boolean(
    downloadedDetailsById[libraryItemId] &&
      downloadedBookData[libraryItemId]?.audioTracks?.length,
  );
};

// Cold start: open the shadow SQLite database and check its schema while auth and the query
// cache hydrate, instead of when Home's first readiness query runs after mount. The init promise
// is cached and resets itself on failure, so Home's own call joins this one or retries it.
const shadowDbWarmStartedAtMs = markStartup("shadow db warm start");
void initializeShadowDatabaseInternal()
  .then(() => logStartupDuration("shadow db open + schema check", shadowDbWarmStartedAtMs))
  .catch(() => undefined);

export default function RootLayout() {
  useApplyAccentThemeOverrides();
  useSqliteActiveLibraryRefresh();
  const { status } = useAuthBootstrap();
  const navigationTheme = useNavigationTheme();
  const themeColors = useThemeColors();
  const loginRequired = useAuthStore((state) => state.loginRequired);
  const accessMode = useAuthStore(selectAccessMode);
  const activeLibraryId = useAuthStore((state) => state.activeLibraryId);
  const activeLibraryUserKey = useAuthStore((state) => state.activeLibraryUserKey);
  const playbackState = usePlaybackStore((state) => state.playbackState);
  const playbackLibraryItemId = usePlaybackStore((state) => state.libraryItemId);
  const playbackQueueLength = usePlaybackStore((state) => state.queue.length);
  const playbackControlIntent = usePlaybackStore((state) => state.playbackControlIntent);
  const segments = useSegments();
  const globalParams = useGlobalSearchParams<{ libraryItemId?: string | string[] }>();
  const previousStatus = useRef<typeof status | null>(null);
  const didDecideStartupRestoreRef = useRef(false);
  const startupAssistantOwnsPlaybackRef = useRef(false);
  const [assistantRuntimeSettled, setAssistantRuntimeSettled] = useState(false);
  const [queryRestoreStartedAtMs] = useState(() => markStartup("query-restore-start"));
  const initialUrlStartedAtMsRef = useRef<number | null>(null);
  const splashHiddenRef = useRef(false);
  const [initialDeepLinkBookId, setInitialDeepLinkBookId] = useState<string | null | undefined>(
    undefined,
  );
  const [hasPresentedInitialContent, setHasPresentedInitialContent] = useState(
    () => getStartupPresentationState().hasPresentedInitialContent,
  );
  const [queryRestoreReady, setQueryRestoreReady] = useState(false);
  const routeState = useMemo(() => getAuthenticatedRouteState(segments), [segments]);
  const assistantUserId = useAuthStore((state) => resolveAssistantUserId(state));
  const returnToLibraryItemId = useMemo(
    () => getReturnToLibraryItemId(segments, globalParams),
    [globalParams, segments],
  );
  const canLeaveLogin =
    status !== "hydrating" &&
    accessMode !== "firstRunSignInRequired" &&
    !routeState.inLogin;
  useAssistantOpenNavigation({
    canNavigate: canLeaveLogin,
  });
  useAssistantSearchNavigation({
    canNavigate: canLeaveLogin,
    currentUserId: assistantUserId,
    activeLibraryId,
    isAuthenticated: status === "authenticated",
  });
  const pendingAssistantOpenId = resolveAssistantOpenHoldId({
    pending: AssistantBridgeModule.peekPendingOpen(),
  });
  const startupBookLinkId =
    returnToLibraryItemId ?? initialDeepLinkBookId ?? pendingAssistantOpenId ?? undefined;
  const hasActivePlayback = Boolean(
    playbackLibraryItemId &&
      isActivePlaybackState(playbackState) &&
      (playbackQueueLength > 0 || playbackState === "loading" || playbackControlIntent),
  );
  const renderReady = status !== "hydrating";
  const warmupEligible =
    renderReady &&
    initialDeepLinkBookId !== undefined &&
    queryRestoreReady &&
    hasPresentedInitialContent;

  const hideNativeSplash = useCallback(() => {
    if (splashHiddenRef.current) {
      logStartupDebug("hideNativeSplash:skipped-already-hidden");
      return;
    }

    logStartupDebug("hideNativeSplash:attempt", {
      status,
      initialDeepLinkBookId,
      queryRestoreReady,
      hasPresentedInitialContent,
      renderReady,
    });
    splashHiddenRef.current = true;
    SplashScreen.hideAsync()
      .then(() => {
        logStartupDebug("hideNativeSplash:success");
        logStartupEvent("native splash hidden");
      })
      .catch(() => {
        logStartupDebug("hideNativeSplash:error");
        splashHiddenRef.current = false;
      });
  }, [hasPresentedInitialContent, initialDeepLinkBookId, queryRestoreReady, renderReady, status]);

  const handleQueryRestoreSuccess = useCallback(() => {
    logStartupDebug("queryRestore:success", {
      queryCount: queryClient.getQueryCache().getAll().length,
    });
    setQueryRestoreReady(true);
    logStartupDuration("query restore complete", queryRestoreStartedAtMs, {
      restoredQueryCount: queryClient.getQueryCache().getAll().length,
      persistedCacheBytes: getPersistedQueryCacheSizeBytes(),
    });
  }, [queryRestoreStartedAtMs]);

  const handleQueryRestoreError = useCallback(() => {
    logStartupDebug("queryRestore:error", {
      queryCount: queryClient.getQueryCache().getAll().length,
    });
    setQueryRestoreReady(true);
    logStartupDuration("query restore failed", queryRestoreStartedAtMs, {
      restoredQueryCount: queryClient.getQueryCache().getAll().length,
      persistedCacheBytes: getPersistedQueryCacheSizeBytes(),
    });
  }, [queryRestoreStartedAtMs]);

  // Persist only queries that opt-in via `meta.persist`
  const persistOptions = useMemo(
    () => ({
      persister: savedQueriesPersister,
      maxAge: Infinity,
      dehydrateOptions: {
        shouldDehydrateQuery: (query: {
          meta?: Record<string, unknown>;
          state?: { status?: string };
        }) => query.meta?.persist === true && query.state?.status === "success",
      },
    }),
    [],
  );

  useEffect(() => {
    Uniwind.setTheme("system");
  }, []);

  useEffect(() => {
    // Purchases are configured lazily on first use too, so this only warms the SDK; keep it
    // off the pre-paint path.
    const task = runAfterStartupPresentation(() => configureRevenueCat());
    return () => task.cancel();
  }, []);

  useEffect(() => {
    // Pick up any downloads left in the queue, once the first screen is showing.
    let stopDownloads: (() => void) | undefined;
    const task = runAfterStartupPresentation(() => {
      stopDownloads = startBookDownloads();
    });
    return () => {
      task.cancel();
      stopDownloads?.();
    };
  }, []);

  useEffect(() => {
    logStartupEvent("query restore start");
    logStartupDebug("queryRestore:start");
  }, []);

  useEffect(
    () =>
      subscribeStartupPresentation(() => {
        logStartupDebug("startupPresentation:update", getStartupPresentationState());
        setHasPresentedInitialContent(getStartupPresentationState().hasPresentedInitialContent);
      }),
    [],
  );

  useEffect(() => {
    // Read the cold-start URL once so startup navigation can avoid clobbering a deep link.
    let isMounted = true;
    let didResolveInitialUrl = false;
    const unresolvedUrlTimer = setTimeout(() => {
      if (!didResolveInitialUrl) {
        logStartupDebug("initialUrl:still-pending", {
          status,
          renderReady,
        });
      }
    }, 3000);

    logStartupDebug("initialUrl:request");
    initialUrlStartedAtMsRef.current = markStartup("initial-url-start");

    Linking.getInitialURL()
      // After a launch from the car, a link that opens the phone app is not a launch URL.
      .then((launchUrl) => launchUrl ?? Linking.getLinkingURL())
      .then((initialUrl) => {
        didResolveInitialUrl = true;
        clearTimeout(unresolvedUrlTimer);
        if (!isMounted) return;
        logStartupDebug("initialUrl:resolved", {
          initialUrl,
          extractedLibraryItemId: extractBookDetailIdFromUrl(initialUrl) ?? null,
        });
        logStartupDuration("initial URL resolved", initialUrlStartedAtMsRef.current, {
          hasInitialUrl: Boolean(initialUrl),
          extractedLibraryItemId: extractBookDetailIdFromUrl(initialUrl) ?? null,
        });
        setInitialDeepLinkBookId(extractBookDetailIdFromUrl(initialUrl) ?? null);
      })
      .catch((error) => {
        didResolveInitialUrl = true;
        clearTimeout(unresolvedUrlTimer);
        if (!isMounted) return;
        logStartupDebug("initialUrl:error", {
          error: error instanceof Error ? error.message : String(error),
        });
        logStartupDuration("initial URL failed", initialUrlStartedAtMsRef.current, {
          error: error instanceof Error ? error.message : String(error),
        });
        setInitialDeepLinkBookId(null);
      });

    return () => {
      isMounted = false;
      clearTimeout(unresolvedUrlTimer);
    };
    // Run once per launch. Re-reading the cold-start URL on auth transitions would resurrect a
    // deep link that was already handed off (and cleared) to the router.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    // Once the router has entered tabs, the startup deep link has been handed off.
    if (initialDeepLinkBookId == null) return;
    if (!routeState.inTabs) return;

    logStartupDebug("initialUrl:handoff-complete", {
      initialDeepLinkBookId,
      routeState,
    });
    const task = runAfterInteractions(() => {
      setInitialDeepLinkBookId(null);
    });
    return () => task.cancel();
  }, [initialDeepLinkBookId, routeState]);

  const handleAppTreeLayout = useCallback(() => {
    logStartupDebug("appTree:onLayout", {
      renderReady,
      status,
      initialDeepLinkBookId,
      queryRestoreReady,
      hasPresentedInitialContent,
    });
    if (!renderReady) return;
    hideNativeSplash();
  }, [
    hasPresentedInitialContent,
    hideNativeSplash,
    initialDeepLinkBookId,
    queryRestoreReady,
    renderReady,
    status,
  ]);

  useEffect(() => {
    logStartupDebug("renderGate:update", {
      status,
      initialDeepLinkBookId,
      queryRestoreReady,
      hasPresentedInitialContent,
      renderReady,
      warmupEligible,
      routeState,
    });
    if (!renderReady) return;

    const frameId = requestAnimationFrame(() => {
      logStartupDebug("renderGate:animation-frame");
      hideNativeSplash();
    });

    return () => {
      cancelAnimationFrame(frameId);
    };
  }, [
    hasPresentedInitialContent,
    hideNativeSplash,
    initialDeepLinkBookId,
    queryRestoreReady,
    renderReady,
    routeState,
    status,
    warmupEligible,
  ]);

  useEffect(() => {
    if (status === "hydrating") return;
    if (initialDeepLinkBookId === undefined) return;

    logStartupDebug("routeGate:evaluate", {
      status,
      accessMode,
      loginRequired,
      routeState,
      startupBookLinkId,
      initialDeepLinkBookId,
    });

    // Keep all auth and startup routing decisions in one place to avoid competing redirects.
    if (
      accessMode === "firstRunSignInRequired" &&
      !hasActivePlayback &&
      !routeState.inLogin
    ) {
      logStartupDebug("routeGate:redirect-welcome-choice", {
        startupBookLinkId,
      });
      router.replace({
        pathname: "/login/welcome",
        params: startupBookLinkId ? { returnToLibraryItemId: startupBookLinkId } : {},
      } as never);
      return;
    }

    if (
      loginRequired &&
      !hasActivePlayback &&
      accessMode !== "firstRunSignInRequired" &&
      accessMode !== "downloadedSessionOnly" &&
      accessMode !== "importedOnly" &&
      !routeState.inLogin
    ) {
      logStartupDebug("routeGate:push-login-sheet");
      router.push({ pathname: "/login", params: { mode: "sheet" } });
      return;
    }

    if (isLocalOnlyAccessMode(accessMode) && routeState.inLibraryPicker) {
      logStartupDebug("routeGate:redirect-local-access-home");
      goHome();
      return;
    }

    const isKnownRoute = isKnownAuthenticatedRoute(routeState);

    if (accessMode !== "firstRunSignInRequired" && !isKnownRoute) {
      if (startupBookLinkId) {
        logStartupDebug("routeGate:holding-for-deeplink", {
          startupBookLinkId,
        });
        return;
      }
      logStartupDebug("routeGate:redirect-home");
      goHome();
    }
  }, [
    accessMode,
    hasActivePlayback,
    initialDeepLinkBookId,
    loginRequired,
    routeState,
    startupBookLinkId,
    status,
  ]);

  useEffect(() => {
    if (status === "hydrating") return;

    const prevStatus = previousStatus.current;

    // Clear persisted query data on logout transitions.
    const didLogout = prevStatus !== null && prevStatus !== "anonymous" && status === "anonymous";
    if (didLogout) {
      void clearSessionQueryCache(queryClient);
    }

    // Track current values for the next transition check.
    previousStatus.current = status;
  }, [status]);

  useEffect(() => {
    playerService.init();
    const stopAssistantRuntimeContext = startAssistantRuntimeContextSubscription();
    const stopAssistantCatalogSync = startAssistantCatalogNativeSync();
    // The "also transcribe after download" watcher installs itself on import;
    // calling it here is the explicit, idempotent wiring so the subscription
    // exists even before any transcription UI mounts.
    initializeTranscribeAfterDownloadWatcher();
    // Imported-library housekeeping (backup exclusion, abandoned-folder cleanup, audio presence
    // checks) touches the filesystem per track, so it runs after first paint.
    const prepareImportedTask = runAfterStartupPresentation(() => {
      void prepareImportedAudiobooks().catch((error) => {
        if (__DEV__) console.warn("[imported-audiobooks] prepare-failed", error);
      });
    });
    // The widget coordinator starts at bundle load (src/widgets/widget-runtime-init.ts)
    // so it also runs when a widget tap launches the app without a window.
    return () => {
      prepareImportedTask.cancel();
      stopAssistantRuntimeContext();
      stopAssistantCatalogSync();
    };
  }, []);

  useEffect(() => {
    if (!warmupEligible) return;

    let disposed = false;
    let stopRuntime: (() => void) | undefined;

    void startAssistantActionRuntime({
      handler: handleAssistantAction,
      onPendingAction: (pendingAction) => {
        startupAssistantOwnsPlaybackRef.current =
          pendingAction?.kind === "play" || pendingAction?.kind === "resume";
      },
    })
      .then((stop) => {
        if (disposed) {
          stop();
          return;
        }
        stopRuntime = stop;
        setAssistantRuntimeSettled(true);
      })
      .catch(() => {
        if (!disposed) {
          setAssistantRuntimeSettled(true);
        }
      });

    return () => {
      disposed = true;
      stopRuntime?.();
    };
  }, [warmupEligible]);

  // Startup Active Playback Restore: once startup has settled (auth resolved, query cache
  // restored, first content presented), bring the most recent book back as a loaded, paused
  // Active Playback. Decide exactly once per launch and never auto-play. Best-effort: a
  // failed load (offline / Session Needs Sign-In / streamed session failure) leaves the
  // player idle and preserves the saved book for a later launch.
  useEffect(() => {
    if (didDecideStartupRestoreRef.current) return;
    if (!warmupEligible) return;
    if (!assistantRuntimeSettled) return;
    didDecideStartupRestoreRef.current = true;

    // No usable session to load a book into yet.
    if (accessMode === "firstRunSignInRequired") return;
    // A deep link / return-to-book flow owns startup playback; don't compete with it.
    if (startupBookLinkId) return;
    // A cold Assistant Action is an explicit user playback request and owns startup.
    if (startupAssistantOwnsPlaybackRef.current) return;
    if (!settingsStore.getState().restoreLastBookOnStartup) return;

    const state = playbackStore.getState();
    if (!state.libraryItemId) return;
    // Imported-Only Mode has no User Session, so only an Imported Audiobook can be restored.
    if (accessMode === "importedOnly" && !isImportedAudiobookId(state.libraryItemId)) return;
    if (state.ownerId && state.ownerId !== resolveListeningOwnerKey(state.libraryItemId)) return;
    if (state.queue.length > 0 || state.playbackControlIntent) return;
    if (!isRestorableIdlePlaybackState(state.playbackState)) return;

    const restoreLibraryItemId = state.libraryItemId;
    const restoreEpisodeId = state.episodeId;
    logStartupEvent("startup restore begin", {
      libraryItemId: restoreLibraryItemId,
      episodeId: restoreEpisodeId,
    });
    const runRestore = () => {
      const restorePromise = restoreEpisodeId
        ? playerService.loadEpisode(restoreLibraryItemId, restoreEpisodeId, {
            autoPlay: false,
            suppressErrorState: true,
            episodeTitle: state.bookTitle,
            podcastTitle: state.secondaryTitle,
          })
        : playerService.loadBook(restoreLibraryItemId, {
            autoPlay: false,
            suppressErrorState: true,
          });
      void restorePromise
        .then(() => logStartupEvent("startup restore complete"))
        .catch(() => logStartupEvent("startup restore failed"));
    };

    // A book with local audio (downloaded or imported) loads without network, so restore it as
    // soon as every ownership gate above has passed instead of waiting for the JS thread to idle.
    // Streamed books and podcast episodes keep the idle deferral.
    if (!restoreEpisodeId && hasLocalAudioForStartupRestore(restoreLibraryItemId)) {
      logStartupEvent("startup restore immediate", { libraryItemId: restoreLibraryItemId });
      runRestore();
      return;
    }

    const interactionTask = runAfterInteractions(runRestore);
    return () => interactionTask.cancel();
  }, [accessMode, assistantRuntimeSettled, startupBookLinkId, warmupEligible]);

  useEffect(() => {
    if (status !== "authenticated") return;
    if (!warmupEligible) return;

    let isCancelled = false;
    let interactionTask: DeferredTask | null = null;

    const frameId = requestAnimationFrame(() => {
      interactionTask = runAfterInteractions(() => {
        if (isCancelled) return;

        const warmupStartedAtMs = markStartup("startup-warmup-start");
        const prefetches: Promise<unknown>[] = [];

        const tracePrefetch = <T,>(
          label: string,
          queryKey: QueryKey,
          queryFn: () => Promise<T>,
        ) => {
          const before = getWarmQueryState(queryKey);
          logStartupEvent(`warmup ${label} begin`, before);

          return queryClient
            .prefetchQuery({
              queryKey,
              queryFn,
              meta: { persist: true },
            })
            .then(() => {
              const after = getWarmQueryState(queryKey);
              logStartupEvent(`warmup ${label} complete`, {
                beforeCacheState: before.cacheState,
                beforeIsStale: before.isStale,
                afterCacheState: after.cacheState,
                afterIsStale: after.isStale,
                fetched: before.dataUpdatedAt !== after.dataUpdatedAt,
              });
            });
        };

        if (activeLibraryUserKey) {
          prefetches.push(
            tracePrefetch(
              "user server state",
              queryKeys.userServerState(activeLibraryUserKey),
              async () => {
                await waitUntilPlaybackNotPreparing();
                return fetchReconciledUserServerState(queryClient, activeLibraryUserKey);
              },
            ),
          );
        }

        if (!prefetches.length) {
          logStartupEvent("warmup skipped", {
            reason: "missing-library-context",
            hasActiveLibraryId: Boolean(activeLibraryId),
            hasActiveLibraryUserKey: Boolean(activeLibraryUserKey),
          });
          return;
        }

        logStartupEvent("warmup start", {
          activeLibraryId,
          hasActiveLibraryUserKey: Boolean(activeLibraryUserKey),
        });

        Promise.all(prefetches)
          .then(() => {
            logStartupDuration("warmup complete", warmupStartedAtMs, {
              queryCount: prefetches.length,
            });
          })
          .catch((error) => {
            logStartupDuration("warmup failed", warmupStartedAtMs, {
              queryCount: prefetches.length,
              error: error instanceof Error ? error.message : String(error),
            });
          });
      });
    });

    return () => {
      isCancelled = true;
      cancelAnimationFrame(frameId);
      interactionTask?.cancel();
    };
  }, [activeLibraryId, activeLibraryUserKey, status, warmupEligible]);

  const content = !renderReady ? (
    <View className="flex-1 items-center justify-center bg-bg">
      <ActivityIndicator size="large" color={themeColors.accent} />
    </View>
  ) : (
    <View style={{ flex: 1 }} onLayout={handleAppTreeLayout}>
      <ThemeProvider value={navigationTheme}>
        <GestureHandlerRootView style={{ flex: 1, backgroundColor: themeColors.bg }}>
          <LibrarySelectionGate />
          <DownloadToasts />
          <PlaybackLoadingToastCoordinator />
          <OfflineConnectionBanner />
          <SessionSignInBanner />
          <AmbientCoordinator />
          <CarPlayShelfPublisher />
          <LibraryActivationOverlay />
          <View style={{ flex: 1 }}>
            <Stack
              screenOptions={{
                headerShown: false,
                contentStyle: { backgroundColor: themeColors.bg },
              }}
            >
              <Stack.Screen name="(tabs)" />
              <Stack.Screen
                name="login"
                options={{
                  presentation: "card",
                  animation: "slide_from_right",
                  contentStyle: {
                    backgroundColor: themeColors.bg,
                  },
                }}
              />
              <Stack.Screen
                name="library-picker"
                options={sheetScreenOptions(themeColors.surface, {
                  sheetAllowedDetents: [0.5, 0.9],
                })}
              />
              <Stack.Screen
                name="chapter-viewer"
                options={sheetScreenOptions(themeColors.surface, {
                  sheetAllowedDetents: [0.5, 0.9],
                })}
              />
              <Stack.Screen
                name="main-player"
                dangerouslySingular
                options={{
                  presentation: "card",
                  headerShown: false,
                  gestureDirection: "vertical",
                  gestureEnabled: true,
                  contentStyle: {
                    borderTopLeftRadius: 25,
                    borderTopRightRadius: 25,
                    overflow: "hidden",
                  },
                }}
              />
              <Stack.Screen
                name="read-along"
                options={{
                  presentation: "card",
                  headerShown: false,
                  gestureDirection: "vertical",
                  gestureEnabled: true,
                  contentStyle: {
                    borderTopLeftRadius: 25,
                    borderTopRightRadius: 25,
                    overflow: "hidden",
                  },
                }}
              />
              <Stack.Screen
                name="player-rate"
                options={sheetScreenOptions(themeColors.surface, {
                  sheetAllowedDetents: [0.5, 0.9],
                })}
              />
              <Stack.Screen
                name="player-bookmarks"
                options={sheetScreenOptions(themeColors.surface, {
                  contentStyle: {
                    backgroundColor: themeColors.surface,
                    height: "100%",
                  },
                })}
              />
              <Stack.Screen
                name="player-sleep-timer"
                options={sheetScreenOptions(themeColors.surface)}
              />
              <Stack.Screen
                name="up-next"
                options={sheetScreenOptions(themeColors.surface, {
                  sheetAllowedDetents: [0.6, 0.95],
                })}
              />
              <Stack.Screen
                name="player-ambient"
                options={sheetScreenOptions(themeColors.surface, {
                  // Opens expanded: the sheet carries the ambient track info,
                  // volume, position scrubber and the track list.
                  sheetInitialDetentIndex: 1,
                })}
              />
              <Stack.Screen
                name="book-bookshelves"
                options={sheetScreenOptions(themeColors.surface, {
                  headerTitle: "Add To Bookshelf",
                  headerShown: true,
                })}
              />
              <Stack.Screen
                name="book-downloads"
                options={sheetScreenOptions(themeColors.surface)}
              />
              <Stack.Screen
                name="download-queue"
                options={sheetScreenOptions(themeColors.surface)}
              />
              <Stack.Screen
                name="book-transcribe"
                options={sheetScreenOptions(themeColors.surface)}
              />
              <Stack.Screen
                name="episode-bookshelves"
                options={sheetScreenOptions(themeColors.surface, {
                  headerTitle: "Add To Bookshelves",
                  headerShown: true,
                })}
              />
              <Stack.Screen
                name="episode-downloads"
                options={sheetScreenOptions(themeColors.surface)}
              />
              <Stack.Screen
                name="episode-bookmarks"
                options={sheetScreenOptions(themeColors.surface, {
                  headerShown: false,
                  gestureEnabled: true,
                })}
              />
              <Stack.Screen
                name="episode-bookmark-detail"
                options={{
                  headerShown: false,
                  presentation: "fullScreenModal",
                  animation: "slide_from_bottom",
                  gestureEnabled: false,
                  sheetGrabberVisible: false,
                  contentStyle: { backgroundColor: themeColors.surface },
                }}
              />
              <Stack.Screen
                name="episode-addbookmark"
                options={{
                  headerShown: false,
                  presentation: "fullScreenModal",
                  animation: "slide_from_bottom",
                  gestureEnabled: false,
                  sheetGrabberVisible: false,
                  contentStyle: { backgroundColor: themeColors.surface },
                }}
              />
              <Stack.Screen
                name="imported-book-edit"
                options={sheetScreenOptions(themeColors.surface, {
                  sheetAllowedDetents: [0.9],
                  headerShown: false,
                })}
              />
              <Stack.Screen
                name="book-bookmarks"
                options={sheetScreenOptions(themeColors.surface, {
                  headerShown: false,
                  gestureEnabled: true,
                })}
              />
              {/* Two-detent Bookmark Sheet (ADR 0047): medium for a quick bookmark,
                  drag up for the full editor. A Read-Along clip opens large. */}
              <Stack.Screen
                name="book-bookmark-detail"
                options={sheetScreenOptions(themeColors.bg, {
                  headerShown: false,
                  gestureEnabled: true,
                  sheetAllowedDetents: BOOKMARK_SHEET_DETENTS,
                  sheetInitialDetentIndex: 0,
                })}
              />
              <Stack.Screen
                name="book-addbookmark"
                options={({ route }) =>
                  sheetScreenOptions(themeColors.bg, {
                    headerShown: false,
                    gestureEnabled: true,
                    sheetAllowedDetents: BOOKMARK_SHEET_DETENTS,
                    sheetInitialDetentIndex: hasClipSeedParams(route.params) ? 1 : 0,
                  })
                }
              />
              <Stack.Screen
                name="book-series"
                options={sheetScreenOptions(themeColors.surface, {
                  headerShown: true,
                  sheetAllowedDetents: [0.45, 0.95],
                })}
              />
              <Stack.Screen
                name="book-listening"
                options={sheetScreenOptions(themeColors.bg, {
                  headerShown: true,
                  headerTitle: "Your Listening",
                  sheetAllowedDetents: [0.6, 0.95],
                })}
              />
              <Stack.Screen
                name="book-cover"
                options={{
                  headerShown: false,
                  presentation: "fullScreenModal",
                  animation: "fade",
                  contentStyle: { backgroundColor: "#000000" },
                }}
              />
              <Stack.Screen
                name="book-filter-results"
                options={sheetScreenOptions(themeColors.surface, {
                  headerShown: true,
                  sheetAllowedDetents: [0.95],
                })}
              />
            </Stack>
          </View>
          <DownloadQueueButton />
          <Toaster />
        </GestureHandlerRootView>
      </ThemeProvider>
    </View>
  );

  return (
    <PersistQueryClientProvider
      client={queryClient}
      persistOptions={persistOptions}
      onSuccess={handleQueryRestoreSuccess}
      onError={handleQueryRestoreError}
    >
      {content}
    </PersistQueryClientProvider>
  );
}
