import { AppState } from "react-native";
import { authStore } from "../auth-store";
import { startServerRecovery } from "../server-recovery";

jest.mock("@/store/mmkv-storage", () => ({
  mmkvStorage: { getItem: jest.fn(() => null), setItem: jest.fn(), removeItem: jest.fn() },
}));

const connection = () => authStore.getState().serverConnectionStatus;
const markUnreachable = () => authStore.getState().actions.setServerConnectionStatus("unreachable");
const setAppState = (value: string) => Object.defineProperty(AppState, "currentState", { value, configurable: true });

describe("server recovery", () => {
  let ping: jest.Mock;
  let recovery: ReturnType<typeof startServerRecovery>;
  let changeAppState: (next: string) => void;

  beforeEach(() => {
    jest.useFakeTimers();
    jest.spyOn(AppState, "addEventListener").mockImplementation(((_event: string, listener: any) => {
      changeAppState = (next) => { setAppState(next); listener(next); };
      return { remove: jest.fn() };
    }) as any);
    setAppState("active");
    authStore.setState({ isOnline: true, serverUrl: "https://abs.test", serverConnectionStatus: "reachable" });
    ping = jest.fn(async () => true);
    recovery = startServerRecovery(ping);
  });
  afterEach(() => {
    recovery.stop();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it("clears a failure from the first request after airplane mode, without any user action", async () => {
    authStore.getState().actions.setOnlineStatus(false);
    authStore.getState().actions.setOnlineStatus(true);
    markUnreachable();
    await jest.advanceTimersByTimeAsync(1_000);
    expect(ping).toHaveBeenCalledTimes(1);
    expect(connection()).toBe("reachable");
  });

  it("keeps checking with longer gaps while the server stays down", async () => {
    ping.mockRejectedValue(new Error("Network request failed"));
    markUnreachable();
    await jest.advanceTimersByTimeAsync(1_000 + 2_000 + 4_000);
    expect(ping).toHaveBeenCalledTimes(3);
    await jest.advanceTimersByTimeAsync(7_999);
    expect(ping).toHaveBeenCalledTimes(3);
    expect(connection()).toBe("unreachable");
    ping.mockResolvedValue(true);
    await jest.advanceTimersByTimeAsync(1);
    expect(connection()).toBe("reachable");
  });

  it("does not check in the background, and checks at once on return", async () => {
    changeAppState("background");
    markUnreachable();
    await jest.advanceTimersByTimeAsync(60_000);
    expect(ping).not.toHaveBeenCalled();
    changeAppState("active");
    await jest.advanceTimersByTimeAsync(0);
    expect(connection()).toBe("reachable");
  });

  it("checks at once when the network changes, replacing a check that hangs", async () => {
    ping.mockImplementationOnce(() => new Promise(() => undefined));
    markUnreachable();
    await jest.advanceTimersByTimeAsync(1_000);
    recovery.checkNow();
    await jest.advanceTimersByTimeAsync(0);
    expect(ping.mock.calls[0][1].aborted).toBe(true);
    expect(connection()).toBe("reachable");
  });

  it("does not check while the device is offline, or when nothing is wrong", async () => {
    recovery.checkNow();
    markUnreachable();
    authStore.getState().actions.setOnlineStatus(false);
    await jest.advanceTimersByTimeAsync(60_000);
    expect(ping).not.toHaveBeenCalled();
  });

  it("ignores an answer from a server the listener has left", async () => {
    let answer!: (value: boolean) => void;
    ping.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; }));
    ping.mockResolvedValue(false);
    markUnreachable();
    await jest.advanceTimersByTimeAsync(1_000);
    authStore.setState({ serverUrl: "https://other.test" });
    answer(true);
    await jest.advanceTimersByTimeAsync(0);
    expect(connection()).toBe("unreachable");
  });

  it("keeps the longer gap for a server that answers but fails again right away", async () => {
    ping.mockResolvedValueOnce(false).mockResolvedValue(true);
    markUnreachable();
    await jest.advanceTimersByTimeAsync(3_000);
    expect(connection()).toBe("reachable");
    markUnreachable();
    await jest.advanceTimersByTimeAsync(1_999);
    expect(ping).toHaveBeenCalledTimes(2);
    await jest.advanceTimersByTimeAsync(1);
    expect(ping).toHaveBeenCalledTimes(3);
  });

  it("stops when unmounted", async () => {
    markUnreachable();
    recovery.stop();
    await jest.advanceTimersByTimeAsync(60_000);
    expect(ping).not.toHaveBeenCalled();
  });
});
