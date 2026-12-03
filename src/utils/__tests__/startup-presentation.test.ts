type StartupPresentationModule = typeof import("../startup-presentation");

// eslint-disable-next-line @typescript-eslint/no-require-imports -- fresh module per test after resetModules
const loadModule = () => require("../startup-presentation") as StartupPresentationModule;

describe("runAfterStartupPresentation", () => {
  let idleCallbacks: (() => void)[];

  beforeEach(() => {
    jest.resetModules();
    jest.useFakeTimers();
    idleCallbacks = [];
    (globalThis as Record<string, unknown>).requestIdleCallback = (callback: () => void) => {
      idleCallbacks.push(callback);
      return idleCallbacks.length;
    };
    (globalThis as Record<string, unknown>).cancelIdleCallback = (handle: number) => {
      idleCallbacks[handle - 1] = () => undefined;
    };
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  const flushIdle = () => {
    const pending = idleCallbacks;
    idleCallbacks = [];
    pending.forEach((callback) => callback());
  };

  it("waits for startup presentation, then for idle", () => {
    const presentation = loadModule();
    const task = jest.fn();
    presentation.runAfterStartupPresentation(task);

    flushIdle();
    expect(task).not.toHaveBeenCalled();

    presentation.markStartupPresentation("home-layout");
    expect(task).not.toHaveBeenCalled();
    flushIdle();
    expect(task).toHaveBeenCalledTimes(1);
  });

  it("still runs after the fallback when no surface ever presents", () => {
    const presentation = loadModule();
    const task = jest.fn();
    presentation.runAfterStartupPresentation(task, { fallbackMs: 1000 });

    jest.advanceTimersByTime(999);
    flushIdle();
    expect(task).not.toHaveBeenCalled();

    jest.advanceTimersByTime(1);
    flushIdle();
    expect(task).toHaveBeenCalledTimes(1);

    // A later presentation does not run it a second time.
    presentation.markStartupPresentation("home-layout");
    flushIdle();
    expect(task).toHaveBeenCalledTimes(1);
  });

  it("only waits for idle once startup has presented", () => {
    const presentation = loadModule();
    presentation.markStartupPresentation("podcast-home-layout");
    const task = jest.fn();
    presentation.runAfterStartupPresentation(task);
    flushIdle();
    expect(task).toHaveBeenCalledTimes(1);
  });

  it("never runs a cancelled task", () => {
    const presentation = loadModule();
    const task = jest.fn();
    const handle = presentation.runAfterStartupPresentation(task, { fallbackMs: 1000 });
    handle.cancel();

    presentation.markStartupPresentation("home-layout");
    jest.advanceTimersByTime(1000);
    flushIdle();
    expect(task).not.toHaveBeenCalled();
  });
});
