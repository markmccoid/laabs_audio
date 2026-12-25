import type { LibrariesResponse } from "../api/libraries-api";
import { clearReliableTimer, setReliableTimeout } from "../utils/reliable-timer";
import { AuthError, authService } from "./auth-service";
import type { RememberedSessionRecord } from "./auth-storage";
import { getInactiveSessionTokens } from "./restore-session-tokens";

const REQUEST_TIMEOUT_MS = 10_000;

/** The sign-in has no working password or token, so its Libraries can't be read. */
export class SessionSignInNeededError extends Error {
  constructor() {
    super("Sign in needed");
    this.name = "SessionSignInNeededError";
  }
}

const requestLibraries = async (session: RememberedSessionRecord, accessToken: string) => {
  const controller = new AbortController();
  const timeoutId = setReliableTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(`${authService.normalizeServerUrl(session.serverUrl)}/api/libraries`, {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: controller.signal,
    });
  } catch {
    throw new AuthError("Network error", "NETWORK_ERROR");
  } finally {
    clearReliableTimer(timeoutId);
  }
};

/**
 * Reads the Libraries of a sign-in that is not active. It runs outside abs-client on purpose:
 * that client always speaks for the active User Session, and a failure there would mark the
 * active server unreachable or ask the active user to sign in.
 */
export const fetchInactiveSessionLibraries = async (
  session: RememberedSessionRecord,
): Promise<LibrariesResponse> => {
  let tokens = await getInactiveSessionTokens(session);
  if (!tokens) throw new SessionSignInNeededError();

  let response = await requestLibraries(session, tokens.accessToken);
  if (response.status === 401) {
    tokens = await getInactiveSessionTokens(session, { ignoreStoredAccessToken: true });
    if (!tokens) throw new SessionSignInNeededError();
    response = await requestLibraries(session, tokens.accessToken);
  }
  if (response.status === 401) throw new SessionSignInNeededError();
  if (!response.ok) {
    throw new AuthError(`Request failed (${response.status})`, "NETWORK_ERROR", response.status);
  }

  const body = (await response.json()) as Partial<LibrariesResponse> | null;
  return { libraries: Array.isArray(body?.libraries) ? body.libraries : [] };
};
