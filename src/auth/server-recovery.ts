import { AppState } from "react-native";
import { clearReliableTimer, setReliableTimeout, type ReliableTimer } from "../utils/reliable-timer";
import { authService } from "./auth-service";
import { authStore } from "./auth-store";
import { canUseAudiobookshelfServer, isAudiobookshelfGatewayUnavailable } from "./server-connection";

const PROBE_TIMEOUT_MS = 8_000;
const RETRY_DELAYS_MS = [1_000, 2_000, 4_000, 8_000, 15_000, 30_000];
/** A server lost again this soon keeps its longer delay, so a flaky one is not hammered. */
const STABLE_AFTER_MS = 60_000;

/** True when Audiobookshelf answers. `/ping` needs no sign-in, so no token is sent. */
const pingServer = async (serverUrl: string, signal: AbortSignal) => {
  const response = await fetch(`${authService.normalizeServerUrl(serverUrl)}/ping`, {
    cache: "no-store",
    signal,
  });
  return !isAudiobookshelfGatewayUnavailable(response.status);
};

/**
 * One failed request marks the server unreachable, and only another request can clear that. Right
 * after a reconnect or a return to the app, the first requests often fail before the network is
 * usable, and nothing else is sent until the listener acts. So while the app is open and the
 * server is marked unreachable, keep checking it.
 */
export const startServerRecovery = (ping: typeof pingServer = pingServer) => {
  let timer: ReliableTimer | null = null;
  let probe: AbortController | null = null;
  let failures = 0;
  let recoveredAt = 0;
  let stopped = false;

  const shouldCheck = () => {
    const state = authStore.getState();
    return (
      !stopped &&
      AppState.currentState === "active" &&
      state.isOnline !== false &&
      !canUseAudiobookshelfServer(state) &&
      Boolean(state.serverUrl)
    );
  };
  const cancel = () => {
    clearReliableTimer(timer);
    timer = null;
    probe?.abort();
    probe = null;
  };
  const schedule = () => {
    timer = setReliableTimeout(check, RETRY_DELAYS_MS[Math.min(failures, RETRY_DELAYS_MS.length - 1)]);
  };
  const check = async () => {
    cancel();
    if (!shouldCheck()) return;
    const controller = new AbortController();
    probe = controller;
    const timeout = setReliableTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
    const serverUrl = authStore.getState().serverUrl as string;
    const answered = await ping(serverUrl, controller.signal).catch(() => false);
    clearReliableTimer(timeout);
    // Replaced by a newer check, or no longer needed.
    if (probe !== controller) return;
    probe = null;
    if (!shouldCheck()) return;
    if (answered && authStore.getState().serverUrl === serverUrl) {
      recoveredAt = Date.now();
      authStore.getState().actions.setServerConnectionStatus("reachable");
      return;
    }
    failures += 1;
    schedule();
  };

  const onAuthChange = () => {
    if (!shouldCheck()) return cancel();
    if (timer || probe) return;
    if (Date.now() - recoveredAt > STABLE_AFTER_MS) failures = 0;
    schedule();
  };
  /** Check at once: the network changed or the listener came back to the app. */
  const checkNow = () => {
    failures = 0;
    void check();
  };

  const unsubscribe = authStore.subscribe(onAuthChange);
  const appState = AppState.addEventListener("change", (next) => {
    if (next === "active") checkNow();
    else cancel();
  });
  onAuthChange();

  return {
    checkNow,
    stop: () => {
      stopped = true;
      unsubscribe();
      appState.remove();
      cancel();
    },
  };
};
