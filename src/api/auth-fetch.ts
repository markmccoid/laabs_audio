import { AuthError, authService } from "../auth/auth-service";
import { getJwtExpiry, isTokenExpired } from "../auth/auth-token";
import {
  isAudiobookshelfGatewayUnavailable,
  type ServerConnectionStatus,
} from "../auth/server-connection";
import { clearReliableTimer, setReliableTimeout } from "../utils/reliable-timer";

export type AuthProvider = {
  getAccessToken: () => string | null;
  getAccessTokenExpiresAt: () => number | null;
  getServerUrl: () => string | null;
  getIsOnline: () => boolean | null;
  getIsAnonymous: () => boolean;
  refreshSession: (forceRefresh: boolean) => Promise<string | null>;
  setLoginRequired: (required: boolean, message: string) => void;
  setServerConnectionStatus: (status: ServerConnectionStatus) => void;
};

let authProvider: AuthProvider | null = null;
export const setAuthProvider = (provider: AuthProvider) => {
  authProvider = provider;
};

/** Identifies who a request runs as (server + token); null when signed out or unconfigured. */
export const getRequestIdentityKey = (): string | null => {
  if (!authProvider || authProvider.getIsAnonymous()) return null;
  const serverUrl = authProvider.getServerUrl();
  const accessToken = authProvider.getAccessToken();
  return serverUrl && accessToken ? `${serverUrl}\n${accessToken}` : null;
};

const getProvider = (): AuthProvider => {
  if (!authProvider) {
    throw new Error("AuthProvider not configured");
  }
  return authProvider;
};

export class AuthUnavailableError extends Error {
  constructor(
    message: string,
    public code:
      | "OFFLINE"
      | "SERVER_UNREACHABLE"
      | "UNAUTHENTICATED"
      | "MISSING_SERVER_URL"
      | "TOKEN_REFRESH_FAILED",
  ) {
    super(message);
    this.name = "AuthUnavailableError";
  }
}

const buildUrl = (serverUrl: string, path: string) => {
  const base = authService.normalizeServerUrl(serverUrl);
  if (path.startsWith("/")) return `${base}${path}`;
  return `${base}/${path}`;
};

export type AuthFetchOptions = RequestInit & {
  timeoutMs?: number;
};

const SERVER_REQUEST_TIMEOUT_MS = 15_000;

const fetchFromAudiobookshelf = async (
  url: string,
  options: AuthFetchOptions,
  provider: AuthProvider,
) => {
  const { timeoutMs = SERVER_REQUEST_TIMEOUT_MS, ...fetchOptions } = options;
  const controller = new AbortController();
  const timeoutId = setReliableTimeout(() => {
    controller.abort(new Error("Audiobookshelf request timed out"));
  }, timeoutMs);
  const abortFromParent = () => controller.abort(fetchOptions.signal?.reason);

  if (fetchOptions.signal) {
    if (fetchOptions.signal.aborted) abortFromParent();
    else
      fetchOptions.signal.addEventListener("abort", abortFromParent, { once: true });
  }

  try {
    const response = await fetch(url, {
      ...fetchOptions,
      signal: controller.signal,
    });
    if (isAudiobookshelfGatewayUnavailable(response.status)) {
      provider.setServerConnectionStatus("unreachable");
      throw new AuthUnavailableError(
        "Audiobookshelf server is unreachable",
        "SERVER_UNREACHABLE",
      );
    }
    provider.setServerConnectionStatus("reachable");
    return response;
  } catch (error) {
    if (error instanceof AuthUnavailableError) throw error;
    if (fetchOptions.signal?.aborted) throw error;
    provider.setServerConnectionStatus("unreachable");
    throw new AuthUnavailableError(
      "Audiobookshelf server is unreachable",
      "SERVER_UNREACHABLE",
    );
  } finally {
    clearReliableTimer(timeoutId);
    fetchOptions.signal?.removeEventListener("abort", abortFromParent);
  }
};

const throwIfRequestAborted = (signal?: AbortSignal | null) => {
  if (signal?.aborted)
    throw signal.reason ?? new Error("Audiobookshelf request was cancelled");
};

const withAuthHeader = (headers: HeadersInit | undefined, token: string) => {
  if (headers instanceof Headers) {
    headers.set("Authorization", `Bearer ${token}`);
    return headers;
  }

  return {
    ...(headers ?? {}),
    Authorization: `Bearer ${token}`,
  } as HeadersInit;
};

const ensureAccessToken = async (forceRefresh = false) => {
  const provider = getProvider();
  const accessToken = provider.getAccessToken();
  const accessTokenExpiresAt = provider.getAccessTokenExpiresAt();

  if (!forceRefresh && accessToken && !isTokenExpired(accessTokenExpiresAt)) {
    return accessToken;
  }

  const refreshed = await provider.refreshSession(forceRefresh);

  return refreshed;
};

export const authFetch = async (
  path: string,
  options: AuthFetchOptions = {},
): Promise<Response> => {
  const provider = getProvider();
  throwIfRequestAborted(options.signal);
  const method = (options.method ?? "GET").toUpperCase();

  if (provider.getIsAnonymous()) {
    throw new AuthUnavailableError(
      "User is not authenticated",
      "UNAUTHENTICATED",
    );
  }

  if (provider.getIsOnline() === false) {
    throw new AuthUnavailableError("Offline", "OFFLINE");
  }

  const serverUrl = provider.getServerUrl();
  if (!serverUrl) {
    throw new AuthUnavailableError("Missing server URL", "MISSING_SERVER_URL");
  }

  const url = buildUrl(serverUrl, path);

  let token: string | null = null;
  try {
    token = await ensureAccessToken(false);
  } catch (error) {
    throwIfRequestAborted(options.signal);
    if (__DEV__) {
      console.warn("[auth-fetch] token:error", { method, path, error });
    }
    if (error instanceof AuthError && error.code === "NETWORK_ERROR") {
      provider.setServerConnectionStatus("unreachable");
      throw new AuthUnavailableError(
        "Audiobookshelf server is unreachable",
        "SERVER_UNREACHABLE",
      );
    }
    provider.setLoginRequired(true, "Login required to stream");
    throw new AuthUnavailableError(
      "Unable to refresh session",
      "TOKEN_REFRESH_FAILED",
    );
  }

  throwIfRequestAborted(options.signal);
  if (!token) {
    if (__DEV__) {
      console.warn("[auth-fetch] token:missing", { method, path });
    }
    provider.setLoginRequired(true, "Login required to stream");
    throw new AuthUnavailableError(
      "Unable to refresh session",
      "TOKEN_REFRESH_FAILED",
    );
  }

  const response = await fetchFromAudiobookshelf(
    url,
    {
      ...options,
      headers: withAuthHeader(options.headers, token),
    },
    provider,
  );

  if (response.status !== 401) {
    return response;
  }

  if (__DEV__) {
    console.warn("[auth-fetch] response:401", { method, path });
  }
  let refreshed: string | null = null;
  try {
    refreshed = await ensureAccessToken(true);
  } catch (error) {
    throwIfRequestAborted(options.signal);
    if (error instanceof AuthError && error.code === "NETWORK_ERROR") {
      provider.setServerConnectionStatus("unreachable");
      throw new AuthUnavailableError(
        "Audiobookshelf server is unreachable",
        "SERVER_UNREACHABLE",
      );
    }
    throw new AuthUnavailableError(
      "Unable to refresh session",
      "TOKEN_REFRESH_FAILED",
    );
  }
  throwIfRequestAborted(options.signal);
  if (!refreshed) {
    provider.setLoginRequired(true, "Login required to stream");
    throw new AuthUnavailableError(
      "Unable to refresh session",
      "TOKEN_REFRESH_FAILED",
    );
  }

  return fetchFromAudiobookshelf(
    buildUrl(serverUrl, path),
    {
      ...options,
      headers: withAuthHeader(options.headers, refreshed),
    },
    provider,
  );
};

export const shouldRefreshSoon = () => {
  const provider = getProvider();
  const accessToken = provider.getAccessToken();
  const accessTokenExpiresAt = provider.getAccessTokenExpiresAt();
  if (!accessToken) return true;
  return isTokenExpired(accessTokenExpiresAt, 2 * 60 * 1000);
};

export const getAccessTokenExpiry = () => {
  const accessToken = getProvider().getAccessToken();
  return getJwtExpiry(accessToken);
};

/**
 * A valid Audiobookshelf access token for services that authenticate through
 * Audiobookshelf, such as a LAABS Companion (ADR 0046). Refreshes when expired.
 */
export const getAuthorizedAccessToken = (forceRefresh = false) =>
  ensureAccessToken(forceRefresh);
