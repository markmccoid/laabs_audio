import { yieldToNextFrame } from "../shadow-shared";

describe("yieldToNextFrame", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it("continues on the next frame", async () => {
    let drawFrame!: () => void;
    jest.spyOn(global, "requestAnimationFrame").mockImplementation((callback) => {
      drawFrame = () => callback(0);
      return 1;
    });
    const done = jest.fn();
    void yieldToNextFrame().then(done);
    await jest.advanceTimersByTimeAsync(0);
    expect(done).not.toHaveBeenCalled();
    drawFrame();
    await jest.advanceTimersByTimeAsync(0);
    expect(done).toHaveBeenCalledTimes(1);
  });

  it("continues without a frame while the phone's screen is off", async () => {
    jest.spyOn(global, "requestAnimationFrame").mockImplementation(() => 1);
    const done = jest.fn();
    void yieldToNextFrame().then(done);
    await jest.advanceTimersByTimeAsync(100);
    expect(done).toHaveBeenCalledTimes(1);
  });
});
