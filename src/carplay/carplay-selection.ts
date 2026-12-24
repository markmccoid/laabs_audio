import type { AuthState } from "../auth/auth-store";
import type { PlaybackControlResult } from "../player/player-service";

type SelectionAuthState = Pick<
	AuthState,
	"status" | "loginRequired" | "isOnline" | "serverConnectionStatus"
>;

export type CarPlaySelectionOptions = {
	requestStart: (itemId: string) => Promise<PlaybackControlResult>;
	isDownloadedBook: (itemId: string) => boolean;
	auth: {
		getState: () => SelectionAuthState;
		subscribe: (listener: (state: SelectionAuthState) => void) => () => void;
	};
	showAlert: (message: string) => void;
	log: (...args: unknown[]) => void;
};

/** What the driver can do about a book that did not start, without naming a phone fix that won't help. */
export const resolveStartFailureMessage = (
	isDownloaded: boolean,
	auth: SelectionAuthState,
): string => {
	if (isDownloaded) return "Couldn't start this book";
	if (auth.status !== "authenticated" || auth.loginRequired) {
		return "Open LAABS on your phone to sign in";
	}
	if (auth.isOnline === false) return "No connection. Try a downloaded book";
	if (auth.serverConnectionStatus === "unreachable") {
		return "Can't reach your server. Try a downloaded book";
	}
	return "Couldn't start this book. Try again";
};

/**
 * Starts the book tapped in the car. Every tap goes straight to the player, which cancels the
 * start it replaces (ADR 0042); only the latest book may report a failure.
 */
export const createCarPlaySelection = ({
	requestStart,
	isDownloadedBook,
	auth,
	showAlert,
	log,
}: CarPlaySelectionOptions) => {
	let latestItemId: string | null = null;
	let selection = 0;

	// Driven by the store, not a timer: JS timers can stall while CarPlay is in front.
	const waitForSignInRestore = () =>
		new Promise<void>((resolve) => {
			if (auth.getState().status !== "hydrating") {
				resolve();
				return;
			}
			const unsubscribe = auth.subscribe((state) => {
				if (state.status === "hydrating") return;
				unsubscribe();
				resolve();
			});
		});

	return async (itemId: string) => {
		// A repeat tap joins the start in progress, so that start must still report its failure.
		if (itemId !== latestItemId) {
			latestItemId = itemId;
			selection += 1;
		}
		const current = selection;
		const isLatest = () => current === selection;

		// A car cold launch shows shelves before the stored sign-in is restored.
		if (!isDownloadedBook(itemId) && auth.getState().status === "hydrating") {
			log("start waiting for sign-in restore", itemId);
			await waitForSignInRestore();
			if (!isLatest()) return;
		}

		try {
			const result = await requestStart(itemId);
			log("requestStart result", result.status, isLatest() ? "latest" : "replaced", itemId);
			if (result.status !== "ignored" || !isLatest()) return;
		} catch (error) {
			log("requestStart failed", isLatest() ? "latest" : "replaced", error);
			if (!isLatest()) return;
			if (error instanceof Error && error.name === "PlaybackCancelledError") return;
		}
		showAlert(resolveStartFailureMessage(isDownloadedBook(itemId), auth.getState()));
	};
};
