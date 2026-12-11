const mockGetRequestIdentityKey = jest.fn<string | null, []>();

jest.mock("../auth-fetch", () => ({
  getRequestIdentityKey: () => mockGetRequestIdentityKey(),
}));

import { coalesceInFlight } from "../coalesce-in-flight";

const deferred = <T>() => {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

describe("coalesceInFlight", () => {
  beforeEach(() => {
    mockGetRequestIdentityKey.mockReset();
    mockGetRequestIdentityKey.mockReturnValue("https://abs.test\ntoken-a");
  });

  it("shares one pending request between concurrent callers", async () => {
    const pending = deferred<string>();
    const run = jest.fn(() => pending.promise);

    const first = coalesceInFlight("me", run);
    const second = coalesceInFlight("me", run);
    pending.resolve("user");

    await expect(first).resolves.toBe("user");
    await expect(second).resolves.toBe("user");
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("runs again once the shared request has settled", async () => {
    const run = jest.fn(async () => "user");

    await coalesceInFlight("me", run);
    await coalesceInFlight("me", run);

    expect(run).toHaveBeenCalledTimes(2);
  });

  it("clears a failed request so the next call retries", async () => {
    const run = jest
      .fn<Promise<string>, []>()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce("user");

    await expect(coalesceInFlight("me", run)).rejects.toThrow("offline");
    await expect(coalesceInFlight("me", run)).resolves.toBe("user");
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("keeps different names and identities apart", async () => {
    const pending = deferred<string>();
    const run = jest.fn(() => pending.promise);

    const me = coalesceInFlight("me", run);
    const libraries = coalesceInFlight("libraries", run);
    mockGetRequestIdentityKey.mockReturnValue("https://abs.test\ntoken-b");
    const otherToken = coalesceInFlight("me", run);
    pending.resolve("ok");
    await Promise.all([me, libraries, otherToken]);

    expect(run).toHaveBeenCalledTimes(3);
  });

  it("does not coalesce without an identity", async () => {
    mockGetRequestIdentityKey.mockReturnValue(null);
    const pending = deferred<string>();
    const run = jest.fn(() => pending.promise);

    const first = coalesceInFlight("me", run);
    const second = coalesceInFlight("me", run);
    pending.resolve("ok");
    await Promise.all([first, second]);

    expect(run).toHaveBeenCalledTimes(2);
  });
});
