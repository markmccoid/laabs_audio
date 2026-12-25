/** Listing an inactive sign-in's Libraries must never touch the active User Session. */
import { AuthError, authService } from "../auth-service";
import { authStorage, type RememberedSessionRecord } from "../auth-storage";
import { waitForInactiveSessionTokens } from "../restore-session-tokens";
import { fetchInactiveSessionLibraries, SessionSignInNeededError } from "../session-libraries";

jest.mock("../auth-service", () => {
  const actual = jest.requireActual("../auth-service");
  return {
    ...actual,
    authService: { ...actual.authService, login: jest.fn(), refresh: jest.fn() },
  };
});
jest.mock("../auth-storage", () => ({
  authStorage: { getSessionSecrets: jest.fn(), setSessionSecrets: jest.fn() },
}));

const mockRefresh = authService.refresh as jest.Mock;
const mockGetSecrets = authStorage.getSessionSecrets as jest.Mock;
const mockSetSecrets = authStorage.setSessionSecrets as jest.Mock;
const mockFetch = jest.fn();

const SESSION = {
  key: "jane-key",
  userId: "user-jane",
  username: "jane",
  serverUrl: "https://abs.example.com",
} as RememberedSessionRecord;

const jwt = (id: string) =>
  `h.${Buffer.from(JSON.stringify({ id, exp: Math.floor(Date.now() / 1000) + 3600 }))
    .toString("base64")
    .replace(/=+$/, "")}.sig`;

const reply = (status: number, body: unknown = {}) => ({
  status,
  ok: status >= 200 && status < 300,
  json: async () => body,
});

const bearerOf = (call: number) => mockFetch.mock.calls[call][1].headers.Authorization;

beforeEach(() => {
  jest.clearAllMocks();
  global.fetch = mockFetch as unknown as typeof fetch;
  mockSetSecrets.mockResolvedValue(undefined);
});

it("reuses a valid stored token without refreshing or storing anything", async () => {
  const accessToken = jwt("stored");
  mockGetSecrets.mockResolvedValue({ password: null, accessToken, refreshToken: "r1" });
  mockFetch.mockResolvedValue(reply(200, { libraries: [{ id: "a" }] }));

  await expect(fetchInactiveSessionLibraries(SESSION)).resolves.toEqual({
    libraries: [{ id: "a" }],
  });
  expect(mockFetch.mock.calls[0][0]).toBe("https://abs.example.com/api/libraries");
  expect(bearerOf(0)).toBe(`Bearer ${accessToken}`);
  expect(mockRefresh).not.toHaveBeenCalled();
  expect(mockSetSecrets).not.toHaveBeenCalled();
});

it("refreshes once and stores the rotated tokens when the server rejects a stored token", async () => {
  mockGetSecrets.mockResolvedValue({
    password: null,
    accessToken: jwt("revoked"),
    refreshToken: "r1",
  });
  mockRefresh.mockResolvedValue({ accessToken: "a2", refreshToken: "r2" });
  mockFetch.mockResolvedValueOnce(reply(401)).mockResolvedValueOnce(reply(200, { libraries: [] }));

  await fetchInactiveSessionLibraries(SESSION);

  expect(mockSetSecrets).toHaveBeenCalledWith("jane-key", {
    accessToken: "a2",
    refreshToken: "r2",
  });
  expect(bearerOf(1)).toBe("Bearer a2");
});

it("asks for a sign-in when nothing stored works", async () => {
  mockGetSecrets.mockResolvedValue({ password: null, accessToken: null, refreshToken: null });
  await expect(fetchInactiveSessionLibraries(SESSION)).rejects.toBeInstanceOf(
    SessionSignInNeededError,
  );
  expect(mockFetch).not.toHaveBeenCalled();
});

it("reports an unreachable server as a network error, not as a sign-in problem", async () => {
  mockGetSecrets.mockResolvedValue({ password: null, accessToken: jwt("s"), refreshToken: "r1" });
  mockFetch.mockRejectedValue(new TypeError("Network request failed"));
  await expect(fetchInactiveSessionLibraries(SESSION)).rejects.toMatchObject({
    code: "NETWORK_ERROR",
  } satisfies Partial<AuthError>);
});

it("shares one refresh between callers, and entry can wait for it to be stored", async () => {
  mockGetSecrets.mockResolvedValue({ password: null, accessToken: null, refreshToken: "r1" });
  let finishRefresh!: (value: unknown) => void;
  mockRefresh.mockReturnValue(new Promise((resolve) => (finishRefresh = resolve)));
  mockFetch.mockResolvedValue(reply(200, { libraries: [] }));

  const both = Promise.all([
    fetchInactiveSessionLibraries(SESSION),
    fetchInactiveSessionLibraries(SESSION),
  ]);
  let entryMayRead = false;
  const waiting = waitForInactiveSessionTokens("jane-key").then(() => {
    entryMayRead = true;
    expect(mockSetSecrets).toHaveBeenCalledTimes(1);
  });
  await Promise.resolve();
  expect(entryMayRead).toBe(false);

  finishRefresh({ accessToken: "a2", refreshToken: "r2" });
  await both;
  await waiting;
  expect(mockRefresh).toHaveBeenCalledTimes(1);
});
