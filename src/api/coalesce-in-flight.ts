import { getRequestIdentityKey } from "./auth-fetch";

const inFlight = new Map<string, Promise<unknown>>();

const resolveIdentity = (): string | null => {
  try {
    return getRequestIdentityKey();
  } catch {
    return null;
  }
};

/**
 * Share one pending request between concurrent callers. Independent loaders
 * (TanStack queries, the SQLite overlay refresh, activation warmups) often ask
 * for the same read-only resource in the same tick; they get the same promise
 * instead of separate round trips. Nothing is cached: once the request settles
 * the next call goes to the server again.
 *
 * Keyed by server URL and access token, so a request started for one account
 * or token is never handed to a caller that runs under another. Without an
 * identity (signed out, no auth provider) every call runs on its own.
 *
 * Only for GETs whose results callers treat as read-only.
 */
export const coalesceInFlight = <T>(name: string, run: () => Promise<T>): Promise<T> => {
  const identity = resolveIdentity();
  if (!identity) return run();

  const key = `${name}\n${identity}`;
  const existing = inFlight.get(key);
  if (existing) return existing as Promise<T>;

  const request = run().finally(() => {
    if (inFlight.get(key) === request) inFlight.delete(key);
  });
  inFlight.set(key, request);
  return request;
};
