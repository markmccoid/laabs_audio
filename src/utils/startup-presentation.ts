import { logStartupEvent, markStartup } from "./dev-startup-tracing";
import { runAfterInteractions } from "./run-after-interactions";

type StartupPresentationListener = () => void;

export type StartupPresentationReason = "home-content" | "home-layout" | "podcast-home-layout";

type StartupPresentationState = {
  hasPresentedInitialContent: boolean;
  reason: StartupPresentationReason | null;
};

const listeners = new Set<StartupPresentationListener>();

let state: StartupPresentationState = {
  hasPresentedInitialContent: false,
  reason: null,
};

export const getStartupPresentationState = () => state;

export const subscribeStartupPresentation = (listener: StartupPresentationListener) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const markStartupPresentation = (
  reason: StartupPresentationReason,
  payload?: Record<string, unknown>,
) => {
  if (state.hasPresentedInitialContent) {
    return false;
  }

  markStartup("first-content-painted");
  state = {
    hasPresentedInitialContent: true,
    reason,
  };

  logStartupEvent("first content painted", {
    reason,
    ...(payload ?? {}),
  });

  listeners.forEach((listener) => listener());
  return true;
};

const STARTUP_DEFERRAL_FALLBACK_MS = 3000;

/**
 * Runs non-critical startup work after the first startup surface has presented and the JS thread
 * is idle. A fallback timer guarantees the task still runs on launches that never present a Home
 * surface (first-run sign-in, an error screen), so deferred work is delayed, never skipped.
 * Once startup has presented, later calls only wait for idle.
 */
export const runAfterStartupPresentation = (
  task: () => void,
  options: { fallbackMs?: number } = {},
): { cancel: () => void } => {
  let cancelled = false;
  let started = false;
  let idleTask: { cancel: () => void } | null = null;
  let fallbackTimer: ReturnType<typeof setTimeout> | null = null;
  let unsubscribe: (() => void) | null = null;

  const start = () => {
    if (cancelled || started) return;
    started = true;
    unsubscribe?.();
    unsubscribe = null;
    if (fallbackTimer) clearTimeout(fallbackTimer);
    fallbackTimer = null;
    idleTask = runAfterInteractions(() => {
      if (!cancelled) task();
    });
  };

  if (state.hasPresentedInitialContent) {
    start();
  } else {
    unsubscribe = subscribeStartupPresentation(() => {
      if (state.hasPresentedInitialContent) start();
    });
    fallbackTimer = setTimeout(start, options.fallbackMs ?? STARTUP_DEFERRAL_FALLBACK_MS);
  }

  return {
    cancel: () => {
      cancelled = true;
      unsubscribe?.();
      if (fallbackTimer) clearTimeout(fallbackTimer);
      idleTask?.cancel();
    },
  };
};
