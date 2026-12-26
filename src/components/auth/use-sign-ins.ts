import { authStorage, type RememberedSessionRecord } from "@/auth/auth-storage";
import { authStore, selectAccessMode, useAuthStore } from "@/auth/auth-store";
import { enterUserSession } from "@/auth/enter-user-session";
import { libraryActivationStore } from "@/auth/library-activation-store";
import { isConnectionFailureKind } from "@/auth/server-connection";
import { restorePreviousSession } from "@/auth/restore-previous-session";
import { resolveSessionColor } from "@/auth/session-color";
import { signInSwitchStore, useSignInSwitchStore } from "@/auth/sign-in-switch-store";
import { useApplySessionEntryResolution } from "@/auth/use-apply-session-entry-resolution";
import { useConfirmRemoveSignIn } from "@/auth/use-confirm-remove-sign-in";
import { useConfirmSignOut } from "@/auth/use-confirm-sign-out";
import { runLibraryActivationSelection } from "@/hooks/use-activate-library-selection";
import { useIsDarkTheme, useThemeColors } from "@/theme/use-app-theme";
import type { Library } from "@/types/absTypes";
import * as Haptics from "expo-haptics";
import { router, useCanGoBack, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Alert } from "react-native";
import { getServerHost } from "./sign-in-display";

export type SignInStatus = "active" | "ready" | "signInNeeded";

const resolveParam = (value?: string | string[]) => (Array.isArray(value) ? value[0] : value);

/** Leaving a sign-in lands on the Sign-Ins list so another one can be picked. */
export const returnToSignIns = () => {
  if (router.canGoBack()) {
    router.back();
  } else {
    router.replace("/login" as never);
  }
};

/**
 * State and actions behind every Sign-Ins screen: which sign-ins exist, which is active, and
 * switching, opening a Library, signing out and removing. Screens only decide how it looks.
 */
export const useSignIns = () => {
  const themeColors = useThemeColors();
  const scheme = useIsDarkTheme() ? "dark" : "light";
  const sessions = useAuthStore((state) => state.rememberedSessions);
  const activeSessionKey = useAuthStore((state) => state.activeSessionKey);
  const isAuthenticated = useAuthStore((state) => state.status === "authenticated");
  const accessMode = useAuthStore(selectAccessMode);
  const pending = useSignInSwitchStore((state) => state.pending);
  const canGoBack = useCanGoBack();
  const applyResolution = useApplySessionEntryResolution();
  const confirmSignOut = useConfirmSignOut();
  const confirmRemoveSignIn = useConfirmRemoveSignIn();
  const params = useLocalSearchParams<{
    mode?: string;
    returnToLibraryItemId?: string | string[];
    sessionKey?: string | string[];
  }>();
  // Set on the Edit screen, which asks for a password itself when its sign-in needs one.
  const editedSessionKey = resolveParam(params.sessionKey);
  const mode = typeof params.mode === "string" ? params.mode : "required";
  const returnToLibraryItemId = resolveParam(params.returnToLibraryItemId);
  const [error, setError] = useState<{ sessionKey: string; message: string } | null>(null);
  // Keyed by session; true when a stored password or token lets it be used without re-entry.
  const [canRestoreBySession, setCanRestoreBySession] = useState<Record<string, boolean>>({});

  // Re-read on focus too, since the edit screen can store a new password and pop back here.
  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      void Promise.all(
        sessions.map(async (session) => {
          const secrets = await authStorage.getSessionSecrets(session.key);
          return [session.key, Boolean(secrets.password || secrets.refreshToken)] as const;
        }),
      ).then((entries) => {
        if (!cancelled) setCanRestoreBySession(Object.fromEntries(entries));
      });
      return () => {
        cancelled = true;
      };
    }, [sessions]),
  );

  // Once the server answers again, an earlier "can't reach" message is out of date.
  useEffect(
    () =>
      authStore.subscribe((state, previous) => {
        if (
          state.serverConnectionStatus === "reachable" &&
          previous.serverConnectionStatus !== "reachable"
        ) {
          setError(null);
        }
      }),
    [],
  );

  const activeSession = sessions.find((session) => session.key === activeSessionKey) ?? null;
  const otherSessions = useMemo(
    () =>
      sessions
        .filter((session) => session.key !== activeSessionKey)
        .sort((a, b) => a.label.localeCompare(b.label)),
    [activeSessionKey, sessions],
  );

  const getStatus = (session: RememberedSessionRecord): SignInStatus => {
    const isActive = session.key === activeSessionKey;
    if (session.needsAttention || (isActive && !isAuthenticated)) return "signInNeeded";
    if (isActive) return "active";
    return canRestoreBySession[session.key] === false ? "signInNeeded" : "ready";
  };

  const routeParams = {
    mode,
    ...(returnToLibraryItemId ? { returnToLibraryItemId } : {}),
  };
  const openAdd = () => router.push({ pathname: "/login/add", params: routeParams } as never);
  const openEdit = (session: RememberedSessionRecord) =>
    router.push({
      pathname: "/login/edit",
      params: { sessionKey: session.key, ...routeParams },
    } as never);
  const askForPassword = (session: RememberedSessionRecord) => {
    if (session.key !== editedSessionKey) openEdit(session);
  };

  /**
   * Make a sign-in active and go Home, on `library` or else the Library it was last on. When
   * neither settles it, `onNeedsLibrary` runs with the sign-in active and its Libraries to pick.
   * `leaveAfter` holds back going Home, so an animation on the screen can finish first.
   */
  const switchTo = async (
    session: RememberedSessionRecord,
    options: {
      library?: Library;
      onNeedsLibrary?: () => void;
      leaveAfter?: Promise<void>;
    } = {},
  ) => {
    if (signInSwitchStore.getState().pending) return;
    if (getStatus(session) === "signInNeeded") {
      askForPassword(session);
      return;
    }

    setError(null);
    signInSwitchStore.getState().actions.start(session.key, options.library?.id ?? null);
    void Haptics.selectionAsync();
    const previous = authStore.getState();
    const switchesSession = previous.activeSessionKey !== session.key;
    try {
      if (!switchesSession && options.library) {
        await options.leaveAfter;
        await runLibraryActivationSelection(options.library, { returnToLibraryItemId });
        return;
      }

      const resolution = await enterUserSession({
        via: "restore",
        sessionKey: session.key,
        libraryId: options.library?.id,
      });
      // Signing in can work while loading Libraries fails. Go back to the sign-in in use.
      if (resolution.outcome === "failed" || resolution.outcome === "noLibraries") {
        await restorePreviousSession(previous, session.key);
      }
      await options.leaveAfter;
      await applyResolution(resolution, {
        returnToLibraryItemId,
        onError: (message) => setError({ sessionKey: session.key, message }),
        onNeedsLibrarySelection: () => options.onNeedsLibrary?.(),
        onFailed: (failure) => {
          if (failure.kind === "needsAttention") {
            askForPassword(session);
            return;
          }
          if (!isConnectionFailureKind(failure.kind)) return;
          const reason =
            failure.kind === "offline"
              ? "You're offline."
              : `Can't reach ${getServerHost(session.serverUrl)}.`;
          setError({ sessionKey: session.key, message: `${reason} The sign-in was not switched.` });
        },
      });

      const activation = libraryActivationStore.getState();
      if (switchesSession && previous.activeSessionKey && activation.status === "failed") {
        await restorePreviousSession(previous, session.key);
        activation.actions.clear();
        Alert.alert("Could not switch sign-in", activation.errorMessage ?? "Try again.");
      }
    } catch (cause) {
      setError({
        sessionKey: session.key,
        message: cause instanceof Error ? cause.message : "Could not switch sign-in.",
      });
    } finally {
      signInSwitchStore.getState().actions.clear();
    }
  };

  return {
    sessions,
    activeSession,
    otherSessions,
    pending,
    // Not one about a sign-in that has since been deleted.
    error: error && sessions.some((session) => session.key === error.sessionKey) ? error : null,
    getStatus,
    /** The same per-sign-in tint the Home screen uses. */
    getColor: (session: RememberedSessionRecord) =>
      resolveSessionColor(session, scheme, themeColors.bg),
    openAdd,
    openEdit,
    switchTo,
    openLibrary: (
      session: RememberedSessionRecord,
      library: Library,
      options: { leaveAfter?: Promise<void> } = {},
    ) => switchTo(session, { library, ...options }),
    signOut: confirmSignOut,
    remove: confirmRemoveSignIn,
    // First-run sign-in is reached from the Welcome Choice, so it can go back there.
    canLeave: accessMode !== "firstRunSignInRequired" || canGoBack,
  };
};

export type SignIns = ReturnType<typeof useSignIns>;
