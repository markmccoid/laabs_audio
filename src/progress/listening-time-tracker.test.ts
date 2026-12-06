import {
  ListeningTimeTracker,
  MAX_LISTEN_POSITION_DELTA_MS,
} from "./listening-time-tracker";

const advance = (tracker: ListeningTimeTracker, totalMs: number, rate: number, tickMs = 500) => {
  for (let done = 0; done < totalMs; done += tickMs) tracker.recordPositionAdvance(tickMs, rate);
};

it("counts real time, not book time, at faster playback rates", () => {
  const tracker = new ListeningTimeTracker();
  advance(tracker, 600_000, 2); // 10 minutes of book at 2x
  expect(tracker.snapshot().seconds).toBe(300);
});

it("ignores seeks and backwards moves", () => {
  const tracker = new ListeningTimeTracker();
  tracker.recordPositionAdvance(MAX_LISTEN_POSITION_DELTA_MS + 1, 1);
  tracker.recordPositionAdvance(-2000, 1);
  tracker.recordPositionAdvance(Number.NaN, 1);
  expect(tracker.snapshot().seconds).toBe(0);
});

it("treats an invalid rate as 1x", () => {
  const tracker = new ListeningTimeTracker();
  tracker.recordPositionAdvance(4000, 0);
  tracker.recordPositionAdvance(4000, Number.NaN);
  tracker.recordPositionAdvance(2000, undefined);
  expect(tracker.snapshot().seconds).toBe(10);
});

it("sends each second once across repeated syncs", () => {
  const tracker = new ListeningTimeTracker();
  const sent: number[] = [];
  for (let sync = 0; sync < 12; sync += 1) {
    advance(tracker, 600_000, 2); // 5 real minutes between syncs
    const snapshot = tracker.snapshot();
    sent.push(snapshot.seconds);
    tracker.markDelivered(snapshot);
  }
  expect(sent.every((seconds) => seconds === 300)).toBe(true);
  expect(sent.reduce((a, b) => a + b, 0)).toBe(3600);
});

it("carries unsent time forward when a sync fails", () => {
  const tracker = new ListeningTimeTracker();
  advance(tracker, 30_000, 1);
  tracker.snapshot(); // sync attempted, not delivered
  advance(tracker, 30_000, 1);
  expect(tracker.snapshot().seconds).toBe(60);
});

it("keeps time recorded while a sync was in flight and the sub-second remainder", () => {
  const tracker = new ListeningTimeTracker();
  tracker.recordPositionAdvance(4500, 1);
  const snapshot = tracker.snapshot();
  expect(snapshot.seconds).toBe(4);
  tracker.recordPositionAdvance(3000, 1);
  tracker.markDelivered(snapshot);
  expect(tracker.unsentSeconds).toBe(3);
  tracker.recordPositionAdvance(500, 1);
  expect(tracker.unsentSeconds).toBe(4);
});

it("ignores a delivery from before a reset", () => {
  const tracker = new ListeningTimeTracker();
  tracker.recordPositionAdvance(5000, 1);
  const stale = tracker.snapshot();
  tracker.reset();
  tracker.recordPositionAdvance(3000, 1);
  tracker.markDelivered(stale);
  expect(tracker.unsentSeconds).toBe(3);
});
