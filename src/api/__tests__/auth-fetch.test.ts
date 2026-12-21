import {
  AuthUnavailableError,
  authFetch,
  setAuthProvider,
  type AuthProvider,
} from "../auth-fetch";

const mockSetServerConnectionStatus = jest.fn();
const mockRefreshSession = jest.fn();

const makeProvider = (): AuthProvider => ({
  getAccessToken: () => "valid-token",
  getAccessTokenExpiresAt: () => Date.now() + 10 * 60_000,
  getServerUrl: () => "https://abs.example.test",
  getIsOnline: () => true,
  getIsAnonymous: () => false,
  refreshSession: mockRefreshSession,
  setLoginRequired: jest.fn(),
  setServerConnectionStatus: mockSetServerConnectionStatus,
});

describe("authFetch ABS reachability", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    setAuthProvider(makeProvider());
  });

  it("marks the ABS server unreachable when its gateway returns 502", async () => {
    jest.spyOn(global, "fetch").mockResolvedValue(new Response(null, { status: 502 }));

    await expect(authFetch("/api/libraries")).rejects.toMatchObject<
      Partial<AuthUnavailableError>
    >({ code: "SERVER_UNREACHABLE" });
    expect(mockSetServerConnectionStatus).toHaveBeenCalledWith("unreachable");
  });

  it("marks the ABS server reachable after an HTTP response", async () => {
    jest.spyOn(global, "fetch").mockResolvedValue(new Response("{}", { status: 200 }));

    await expect(authFetch("/api/libraries")).resolves.toHaveProperty("status", 200);
    expect(mockSetServerConnectionStatus).toHaveBeenCalledWith("reachable");
  });

  it("honors a custom per-request timeoutMs beyond the 15s default", async () => {
    jest.useFakeTimers();
    try {
      let capturedSignal: AbortSignal | undefined;
      let resolveFetch!: (response: Response) => void;
      jest.spyOn(global, "fetch").mockImplementation((_url, init) => {
        capturedSignal = init?.signal ?? undefined;
        return new Promise<Response>((resolve, reject) => {
          resolveFetch = resolve;
          capturedSignal?.addEventListener("abort", () => reject(new Error("aborted")), {
            once: true,
          });
        });
      });

      const pending = authFetch("/api/items/book-1/play", {
        method: "POST",
        timeoutMs: 25_000,
      });
      await Promise.resolve();
      await jest.advanceTimersByTimeAsync(20_000);
      expect(capturedSignal?.aborted).toBe(false);

      resolveFetch(new Response("{}", { status: 200 }));
      await expect(pending).resolves.toHaveProperty("status", 200);
    } finally {
      jest.useRealTimers();
    }
  });
});
