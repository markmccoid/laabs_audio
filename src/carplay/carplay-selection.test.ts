import { createCarPlaySelection, resolveStartFailureMessage } from "./carplay-selection";

type Auth = Parameters<typeof resolveStartFailureMessage>[1];

const signedIn: Auth = {
	status: "authenticated",
	loginRequired: false,
	isOnline: true,
	serverConnectionStatus: "reachable",
};

const flush = () => new Promise((resolve) => setImmediate(resolve));

const setup = (initialAuth: Auth = signedIn, downloaded: string[] = []) => {
	let auth = initialAuth;
	const listeners = new Set<(state: Auth) => void>();
	const starts: Record<
		string,
		{ resolve: () => void; reject: (error: Error) => void }
	> = {};
	const requestStart = jest.fn(
		(itemId: string) =>
			new Promise<{ status: "accepted"; intentId: string }>((resolve, reject) => {
				starts[itemId] = {
					resolve: () => resolve({ status: "accepted", intentId: itemId }),
					reject,
				};
			}),
	);
	const showAlert = jest.fn();
	const release = jest.fn();
	const { select, follow } = createCarPlaySelection({
		requestStart,
		isDownloadedBook: (itemId) => downloaded.includes(itemId),
		auth: {
			getState: () => auth,
			subscribe: (listener) => {
				listeners.add(listener);
				return () => listeners.delete(listener);
			},
		},
		showAlert,
		holdAwake: () => release,
		log: () => {},
	});
	const setAuth = (next: Auth) => {
		auth = next;
		[...listeners].forEach((listener) => listener(next));
	};
	return { select, follow, requestStart, showAlert, release, starts, setAuth, listeners };
};

describe("CarPlay book selection", () => {
	it("starts a second book while the first is still loading", () => {
		const { select, requestStart } = setup();
		void select("a");
		void select("b");
		expect(requestStart.mock.calls).toEqual([["a"], ["b"]]);
	});

	it("reports only the latest book's failure", async () => {
		const { select, starts, showAlert } = setup();
		void select("a");
		void select("b");
		starts.a.reject(new Error("a failed"));
		await flush();
		expect(showAlert).not.toHaveBeenCalled();
		starts.b.reject(new Error("b failed"));
		await flush();
		expect(showAlert).toHaveBeenCalledTimes(1);
	});

	it("still reports the first start's failure after a repeat tap on the same book", async () => {
		const { select, requestStart, showAlert } = setup();
		let rejectFirst: (error: Error) => void = () => {};
		requestStart
			.mockImplementationOnce(() => new Promise((_, reject) => { rejectFirst = reject; }))
			.mockResolvedValueOnce({ status: "accepted", intentId: "a" });
		void select("a");
		void select("a");
		rejectFirst(new Error("failed"));
		await flush();
		expect(showAlert).toHaveBeenCalledTimes(1);
	});

	it("does not alert when a start was cancelled", async () => {
		const { select, starts, showAlert } = setup();
		void select("a");
		const cancelled = new Error("superseded");
		cancelled.name = "PlaybackCancelledError";
		starts.a.reject(cancelled);
		await flush();
		expect(showAlert).not.toHaveBeenCalled();
	});

	it("waits for sign-in restore before starting a streamed book", async () => {
		const { select, requestStart, setAuth, listeners } = setup({
			...signedIn,
			status: "hydrating",
		});
		void select("a");
		await flush();
		expect(requestStart).not.toHaveBeenCalled();
		setAuth(signedIn);
		await flush();
		expect(requestStart).toHaveBeenCalledWith("a");
		expect(listeners.size).toBe(0);
	});

	it("starts only the latest book tapped during sign-in restore", async () => {
		const { select, requestStart, setAuth } = setup({ ...signedIn, status: "hydrating" });
		void select("a");
		void select("b");
		setAuth(signedIn);
		await flush();
		expect(requestStart.mock.calls).toEqual([["b"]]);
	});

	it("starts a downloaded book without waiting for sign-in restore", () => {
		const { select, requestStart } = setup({ ...signedIn, status: "hydrating" }, ["a"]);
		void select("a");
		expect(requestStart).toHaveBeenCalledWith("a");
	});
});

describe("Play pressed in the car", () => {
	const offline: Auth = { ...signedIn, isOnline: false };

	it("says why the book did not start", async () => {
		const { select, follow, starts, showAlert } = setup(offline);
		void select("a");
		starts.a.reject(new Error("offline"));
		await flush();
		void follow("a", () => false, Promise.reject(new Error("still offline")));
		await flush();
		expect(showAlert.mock.calls).toEqual([
			["No connection. Try a downloaded book"],
			["No connection. Try a downloaded book"],
		]);
	});

	it("says nothing when the book starts, or another was tapped meanwhile", async () => {
		const { select, follow, showAlert } = setup(offline);
		void follow("a", () => false, Promise.resolve());
		let fail: (error: Error) => void = () => {};
		void follow("a", () => false, new Promise((_, reject) => { fail = reject; }));
		void select("b");
		fail(new Error("replaced"));
		await flush();
		expect(showAlert).not.toHaveBeenCalled();
	});
});

describe("keeping the app awake during a start", () => {
	it("lasts until the start ends, however it ends", async () => {
		const { select, starts, release } = setup();
		void select("a");
		await flush();
		expect(release).not.toHaveBeenCalled();
		starts.a.resolve();
		await flush();
		expect(release).toHaveBeenCalledTimes(1);
		void select("b");
		starts.b.reject(new Error("failed"));
		await flush();
		expect(release).toHaveBeenCalledTimes(2);
	});
});

describe("CarPlay start failure message", () => {
	it.each([
		["downloaded", true, { ...signedIn, isOnline: false }, "Couldn't start this book"],
		["signed out", false, { ...signedIn, status: "offlineOnly" }, "Open LAABS on your phone to sign in"],
		["session rejected", false, { ...signedIn, loginRequired: true }, "Open LAABS on your phone to sign in"],
		["offline", false, { ...signedIn, isOnline: false }, "No connection. Try a downloaded book"],
		["server down", false, { ...signedIn, serverConnectionStatus: "unreachable" }, "Can't reach your server. Try a downloaded book"],
		["other", false, signedIn, "Couldn't start this book. Try again"],
	] as [string, boolean, Auth, string][])("%s", (_, isDownloaded, auth, message) => {
		expect(resolveStartFailureMessage(isDownloaded, auth)).toBe(message);
	});
});
