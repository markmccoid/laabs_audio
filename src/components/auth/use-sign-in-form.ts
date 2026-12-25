import { authService } from "@/auth/auth-service";
import { authStorage, getSessionKey, type RememberedSessionRecord } from "@/auth/auth-storage";
import { authStore, useAuthActions, useAuthStore } from "@/auth/auth-store";
import { enterUserSession } from "@/auth/enter-user-session";
import { isConnectionFailureKind } from "@/auth/server-connection";
import { restorePreviousSession } from "@/auth/restore-previous-session";
import { getDefaultSessionColor, getUnusedSessionColor } from "@/auth/session-color";
import { signInSwitchStore } from "@/auth/sign-in-switch-store";
import { useApplySessionEntryResolution } from "@/auth/use-apply-session-entry-resolution";
import { normalizeAccentHex } from "@/theme/accent-color";
import { useLocalSearchParams } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { Keyboard } from "react-native";
import { buildServerUrl, getServerHost, splitServerUrl, type ServerProtocol } from "./sign-in-display";

/** What a sign-in attempt led to. "entered" has already gone Home. */
export type SignInResult = "entered" | "needsLibrary" | "failed";

/** Fields and actions of the Add and Edit Sign-In forms, without any layout. */
export const useSignInForm = (session?: RememberedSessionRecord) => {
  const storedServerUrl = useAuthStore((state) => state.serverUrl);
  const { logout, removeRememberedSession, updateRememberedSession } = useAuthActions();
  const applyResolution = useApplySessionEntryResolution();
  const params = useLocalSearchParams<{ returnToLibraryItemId?: string | string[] }>();
  const returnToLibraryItemId = Array.isArray(params.returnToLibraryItemId)
    ? params.returnToLibraryItemId[0]
    : params.returnToLibraryItemId;

  const [initialServer] = useState(() => splitServerUrl(session?.serverUrl ?? storedServerUrl ?? ""));
  const [protocol, setProtocol] = useState<ServerProtocol>(initialServer.protocol);
  const [host, setHostText] = useState(initialServer.host);
  const [username, setUsername] = useState(session?.username ?? "");
  const [label, setLabel] = useState(session?.label ?? "");
  const [password, setPassword] = useState("");
  const [color, setColorValue] = useState<string | null>(session?.color ?? null);
  // A new sign-in starts with a color of its own, so two are not hard to tell apart.
  const [newColor] = useState(() =>
    session ? null : getUnusedSessionColor(authStore.getState().rememberedSessions),
  );
  // The saved password, once read. Signing out clears it, so it can be missing.
  const [savedPassword, setSavedPassword] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  const sessionKey = session?.key;
  useEffect(() => {
    if (!sessionKey) return;
    let cancelled = false;
    void authStorage.getSessionSecrets(sessionKey).then((secrets) => {
      if (cancelled || !secrets.password) return;
      setSavedPassword(secrets.password);
      setPassword(secrets.password);
    });
    return () => {
      cancelled = true;
    };
  }, [sessionKey]);

  const serverUrl = session?.serverUrl ?? buildServerUrl(protocol, host);
  const trimmedUsername = session?.username ?? username.trim();
  // No session exists yet while adding, so derive the key it will get. It drives the automatic
  // color and updates as the user types.
  const colorKey = useMemo(
    () => sessionKey ?? getSessionKey(trimmedUsername, authService.normalizeServerUrl(serverUrl)),
    [sessionKey, trimmedUsername, serverUrl],
  );

  const passwordChanged = password !== (savedPassword ?? "");
  const detailsChanged = Boolean(
    session && (label.trim() !== session.label || color !== session.color),
  );

  /** A pasted full URL sets the protocol. Returns the host to show in the field. */
  const setHost = (text: string) => {
    const next = splitServerUrl(text);
    if (next.host !== text.trim()) setProtocol(next.protocol);
    setHostText(next.host);
    return next.host;
  };

  const run = async <T>(task: () => Promise<T>, fallback: T): Promise<T> => {
    if (isBusy) return fallback;
    Keyboard.dismiss();
    setError(null);
    setIsBusy(true);
    try {
      return await task();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Something went wrong. Try again.");
      return fallback;
    } finally {
      setIsBusy(false);
    }
  };

  /** Check the credentials with the server and make this the active sign-in. */
  const signIn = () =>
    run<SignInResult>(async () => {
      if (!serverUrl || !trimmedUsername || !password) {
        setError("Enter a server, username, and password.");
        return "failed";
      }

      const previous = authStore.getState();
      const key = getSessionKey(trimmedUsername, authService.normalizeServerUrl(serverUrl));
      const existing = previous.rememberedSessions.find((item) => item.key === key);
      signInSwitchStore.getState().actions.start(key, null);
      try {
        const resolution = await enterUserSession({
          via: "credentials",
          username: trimmedUsername,
          password,
          serverUrl,
          label: label.trim() || trimmedUsername,
          // Adding a sign-in that is already here keeps its color.
          color: color ?? (existing ? existing.color : newColor),
          libraryId: session?.activeLibraryId,
        });
        if (resolution.outcome === "failed" || resolution.outcome === "noLibraries") {
          await restorePreviousSession(previous, key);
        }
        // Without a Library it can't be used, so an add that ends here leaves nothing behind.
        if (resolution.outcome === "noLibraries" && !existing) {
          if (authStore.getState().activeSessionKey === key) await logout();
          await removeRememberedSession(key);
        }

        let result: SignInResult = "entered";
        await applyResolution(resolution, {
          returnToLibraryItemId,
          onNeedsLibrarySelection: () => {
            result = "needsLibrary";
          },
          onError: (message) => {
            result = "failed";
            setError(message);
          },
          onFailed: (failure) => {
            if (failure.kind !== "offline" && isConnectionFailureKind(failure.kind)) {
              setError(`Can't reach ${getServerHost(serverUrl)}. Check the address and try again.`);
            }
          },
        });
        return result;
      } finally {
        signInSwitchStore.getState().actions.clear();
      }
    }, "failed");

  /** Save name, color and password without switching sign-ins or leaving the screen. */
  const save = () =>
    run<boolean>(async () => {
      if (!session) return false;
      // The saved password is pre-filled, so an emptied field is a mistake, not "keep it".
      if (savedPassword && !password) {
        setError("Enter a password.");
        return false;
      }

      if (passwordChanged) {
        const result = await authService
          .login({ username: session.username, password, serverUrl: session.serverUrl })
          .catch((cause: unknown) => {
            throw new Error(
              cause instanceof Error && "code" in cause && cause.code === "UNAUTHORIZED"
                ? "That password was not accepted."
                : `Can't reach ${getServerHost(session.serverUrl)} to check the new password.`,
            );
          });
        if (result.userId !== session.userId) {
          throw new Error("That password belongs to a different Audiobookshelf user.");
        }
        if (authStore.getState().activeSessionKey === session.key) {
          // The active session keeps its own tokens; this login was only a check.
          void authService.logout(session.serverUrl, result.refreshToken);
        } else {
          await authStorage.setSessionSecrets(session.key, {
            accessToken: result.accessToken,
            refreshToken: result.refreshToken,
          });
        }
      }

      await updateRememberedSession(session.key, {
        label: label.trim() || session.username,
        color,
        // Not trimmed: a password may really start or end with a space.
        ...(passwordChanged ? { password } : {}),
      });
      if (passwordChanged) setSavedPassword(password);
      return true;
    }, false);

  return {
    protocol,
    toggleProtocol: () =>
      setProtocol((current) => (current === "https://" ? "http://" : "https://")),
    host,
    setHost,
    username,
    setUsername,
    label,
    setLabel,
    password,
    // An error is about the password that was tried, not the one being typed now.
    setPassword: (value: string) => {
      setPassword(value);
      setError(null);
    },
    savedPassword,
    color,
    setColor: (value: string | null) =>
      setColorValue(value === null ? null : (normalizeAccentHex(value) ?? value)),
    displayColor: color ?? newColor ?? getDefaultSessionColor(colorKey),
    // A sign-in left unnamed is named after its username.
    displayName: label.trim() || trimmedUsername,
    serverUrl,
    trimmedUsername,
    colorKey,
    error,
    isBusy,
    canSignIn: Boolean(serverUrl && trimmedUsername && password),
    hasChanges: detailsChanged || (Boolean(session) && passwordChanged),
    signIn,
    save,
  };
};

export type SignInForm = ReturnType<typeof useSignInForm>;
