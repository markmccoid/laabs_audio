import { Platform } from "react-native";
import { authStore } from "../auth/auth-store";
import { startSessionRuntime } from "../auth/session-runtime";
import { playerService } from "../player/player-service";
import { startSleepTimer } from "../player/sleep-timer-runtime";
import { startUpNext } from "../player/up-next-runtime";
import { deviceBooksStore, selectHasOfflineContent } from "../store/device-books-store";
import { initHeadlessCarPlayRuntime } from "./headless-runtime";
import { initCarPlayService } from "./carplay-service";

// Imported for side effect from the app entry (index.js), NOT from the React
// tree: when the car cold-launches the app, iOS starts it in the background
// with only the CarPlay scene — no window scene, no layout pass, and the React
// tree never mounts. Module scope executes as soon as the JS bundle loads,
// headless or not. Initialize the player runtime here too so AudioPro progress
// events keep playbackStore.positionMs current before any book switch.
if (Platform.OS === "ios") {
	initHeadlessCarPlayRuntime({
		initPlayerRuntime: () => {
			playerService.init();
			startSleepTimer();
			startUpNext();
		},
		// The phone UI starts the session runtime once it has drawn. In a car-only launch it never
		// draws, so the car connecting starts it.
		initCarPlayRuntime: () => initCarPlayService({ onConnected: startSessionRuntime }),
	});
}

// Headless auth hydration — without it the auth store stayed
// { status: "hydrating", serverUrl: null } on a car-initiated cold launch and
// any streamed selection died with MISSING_SERVER_URL. It runs at once rather
// than waiting for the session runtime. hydrateFromStorage is single-flighted
// in the store, so the runtime's own call joins or follows this one.
// See docs/carplay-cold-start-streaming.md.
const offlineHint = selectHasOfflineContent(deviceBooksStore.getState());
void authStore
	.getState()
	.actions.hydrateFromStorage(offlineHint)
	.catch(() => {
		// Hydration failures already reset the store to a safe state; CarPlay
		// then behaves as before this bootstrap existed (downloaded-only).
	});
