import { NativeModules } from "react-native";

/**
 * `setTimeout` for waits that must end even while LAABS is open in the car and the phone's screen
 * is off.
 *
 * React Native drives JS timers from the phone's display while the app is active. CarPlay keeps the
 * app active with that display off, so timers never fire; with it on they do (both measured on
 * hardware 2026-12-23). Each timer therefore also runs natively, and the first to finish wins.
 *
 * Use it for playback starts, recovery, and the requests they wait on. UI timers don't need it.
 */
export type ReliableTimer = { cancel: () => void };

export const setReliableTimeout = (callback: () => void, delayMs: number): ReliableTimer => {
	let isPending = true;
	const cancel = () => {
		isPending = false;
		clearTimeout(jsTimer);
	};
	const fire = () => {
		if (!isPending) return;
		cancel();
		callback();
	};
	const jsTimer = setTimeout(fire, delayMs);
	// React Native runs zero-delay timers at once, without the display.
	if (delayMs > 0) {
		const wake: Promise<void> | undefined = NativeModules.AudioPro?.wakeAfter?.(delayMs);
		wake?.then(fire, () => {});
	}
	return { cancel };
};

export const setReliableInterval = (callback: () => void, intervalMs: number): ReliableTimer => {
	let timer: ReliableTimer;
	const tick = () => {
		// Scheduled first, so the callback can cancel the interval.
		timer = setReliableTimeout(tick, intervalMs);
		callback();
	};
	timer = setReliableTimeout(tick, intervalMs);
	return { cancel: () => timer.cancel() };
};

export const clearReliableTimer = (timer: ReliableTimer | null | undefined) => timer?.cancel();
