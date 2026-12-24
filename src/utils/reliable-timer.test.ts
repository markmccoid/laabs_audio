import { NativeModules } from "react-native";
import { clearReliableTimer, setReliableInterval, setReliableTimeout } from "./reliable-timer";

const realAudioPro = NativeModules.AudioPro;
let fakeSetTimeout: typeof setTimeout;

const useNativeWake = () => {
	NativeModules.AudioPro = {
		wakeAfter: jest.fn(
			(delayMs: number) => new Promise<void>((resolve) => fakeSetTimeout(() => resolve(), delayMs)),
		),
	};
};
/** What the car does: timers are accepted and never fire. */
const freezeJsTimers = () =>
	jest.spyOn(global, "setTimeout").mockImplementation((() => 0) as unknown as typeof setTimeout);

beforeEach(() => {
	jest.useFakeTimers();
	fakeSetTimeout = global.setTimeout;
	NativeModules.AudioPro = undefined;
});
afterEach(() => {
	NativeModules.AudioPro = realAudioPro;
	jest.restoreAllMocks();
	jest.useRealTimers();
});

describe("setReliableTimeout", () => {
	it("fires from the native wake-up when JS timers are frozen", async () => {
		useNativeWake();
		freezeJsTimers();
		const callback = jest.fn();
		setReliableTimeout(callback, 1_000);
		await jest.advanceTimersByTimeAsync(999);
		expect(callback).not.toHaveBeenCalled();
		await jest.advanceTimersByTimeAsync(1);
		expect(callback).toHaveBeenCalledTimes(1);
	});

	it("fires once when both timers finish", async () => {
		useNativeWake();
		const callback = jest.fn();
		setReliableTimeout(callback, 1_000);
		await jest.advanceTimersByTimeAsync(5_000);
		expect(callback).toHaveBeenCalledTimes(1);
	});

	it("never fires after it is cleared, even when native wakes later", async () => {
		useNativeWake();
		const callback = jest.fn();
		clearReliableTimer(setReliableTimeout(callback, 1_000));
		await jest.advanceTimersByTimeAsync(5_000);
		expect(callback).not.toHaveBeenCalled();
	});

	it("works as a plain timer without the native method or when it fails", async () => {
		const callback = jest.fn();
		setReliableTimeout(callback, 1_000);
		NativeModules.AudioPro = { wakeAfter: jest.fn(async () => { throw new Error("unavailable"); }) };
		setReliableTimeout(callback, 1_000);
		await jest.advanceTimersByTimeAsync(1_000);
		expect(callback).toHaveBeenCalledTimes(2);
	});

	it("does not ask native for a zero delay", async () => {
		useNativeWake();
		const callback = jest.fn();
		setReliableTimeout(callback, 0);
		await jest.advanceTimersByTimeAsync(0);
		expect(callback).toHaveBeenCalledTimes(1);
		expect(NativeModules.AudioPro.wakeAfter).not.toHaveBeenCalled();
	});
});

describe("setReliableInterval", () => {
	it("repeats with frozen JS timers until cleared from its own callback", async () => {
		useNativeWake();
		freezeJsTimers();
		let ticks = 0;
		const interval = setReliableInterval(() => {
			ticks += 1;
			if (ticks === 3) clearReliableTimer(interval);
		}, 250);
		await jest.advanceTimersByTimeAsync(5_000);
		expect(ticks).toBe(3);
	});
});
