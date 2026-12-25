import { AuthError, authService } from "./auth-service";
import { authStorage, type RememberedSessionRecord, type SessionSecrets } from "./auth-storage";
import { getJwtExpiry, isTokenExpired } from "./auth-token";

export type SessionTokens = { accessToken: string; refreshToken: string };

const isNetworkError = (error: unknown) =>
  error instanceof AuthError && error.code === "NETWORK_ERROR";

// A stored access token with at least this much life left is reused instead of refreshed.
const RESTORE_MIN_TOKEN_LIFETIME_MS = 5 * 60 * 1000;

/**
 * Obtain valid tokens via remembered refresh token, then remembered password as a fallback.
 * A NETWORK_ERROR propagates so the caller reports offline; any other failure resolves to
 * null so the entry surfaces as "needs attention".
 */
export const authenticateRestore = async (
  session: RememberedSessionRecord,
  secrets: SessionSecrets,
): Promise<SessionTokens | null> => {
  // Skip the network round trip when the remembered access token is still comfortably valid
  // (it cost 0.8–1.8 s per session switch). If the server has revoked it anyway, authFetch
  // answers the first 401 with a forced refresh and a retry.
  const storedExpiresAt = getJwtExpiry(secrets.accessToken);
  if (
    secrets.accessToken &&
    secrets.refreshToken &&
    storedExpiresAt &&
    !isTokenExpired(storedExpiresAt, RESTORE_MIN_TOKEN_LIFETIME_MS)
  ) {
    return { accessToken: secrets.accessToken, refreshToken: secrets.refreshToken };
  }

  let tokens: SessionTokens | null = null;

  if (secrets.refreshToken) {
    try {
      tokens = await authService.refresh(session.serverUrl, secrets.refreshToken);
    } catch (error) {
      if (isNetworkError(error)) throw error;
      tokens = null;
    }
  }

  if (!tokens && secrets.password) {
    try {
      const loginResult = await authService.login({
        username: session.username,
        password: secrets.password,
        serverUrl: session.serverUrl,
      });
      if (loginResult.userId !== session.userId) {
        throw new AuthError(
          "Sign-in returned a different Audiobookshelf user",
          "INVALID_RESPONSE",
        );
      }
      tokens = {
        accessToken: loginResult.accessToken,
        refreshToken: loginResult.refreshToken,
      };
    } catch (error) {
      if (isNetworkError(error)) throw error;
      tokens = null;
    }
  }

  return tokens;
};

const inFlight = new Map<string, Promise<SessionTokens | null>>();

/**
 * Tokens for a sign-in that is not active, without making it active. Audiobookshelf rotates
 * refresh tokens, so new ones are stored before anyone uses them, and only one request per
 * sign-in runs at a time.
 */
export const getInactiveSessionTokens = (
  session: RememberedSessionRecord,
  options: { ignoreStoredAccessToken?: boolean } = {},
): Promise<SessionTokens | null> => {
  const existing = inFlight.get(session.key);
  if (existing) return existing;

  const request = (async () => {
    const secrets = await authStorage.getSessionSecrets(session.key);
    const tokens = await authenticateRestore(
      session,
      options.ignoreStoredAccessToken ? { ...secrets, accessToken: null } : secrets,
    );
    if (tokens && tokens.accessToken !== secrets.accessToken) {
      await authStorage.setSessionSecrets(session.key, tokens);
    }
    return tokens;
  })().finally(() => {
    inFlight.delete(session.key);
  });
  inFlight.set(session.key, request);
  return request;
};

/** Lets User Session Entry read the tokens a running request is about to store. */
export const waitForInactiveSessionTokens = async (sessionKey: string) => {
  await inFlight.get(sessionKey)?.catch(() => undefined);
};
