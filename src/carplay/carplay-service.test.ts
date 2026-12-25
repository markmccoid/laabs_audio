import { NativeModules } from "react-native";
import type { HomeShelf } from "../hooks/use-home-shelves";

jest.mock("react-native-mmkv", () => ({
	createMMKV: () => {
		const values = new Map<string, string>();
		return {
			getString: (key: string) => values.get(key),
			set: (key: string, value: string) => values.set(key, value),
			remove: (key: string) => values.delete(key),
		};
	},
}));
jest.mock("../player/player-service", () => ({
	playerService: { observeNativeStarts: jest.fn() },
}));

const SAVED_BOOK = {
	id: "book",
	title: "Saved title",
	author: "Author",
	coverUrl: "https://example.com/cover.jpg",
};
const SAVED_SHELVES = [
	{ id: "continueListening", title: "Continue Listening", books: [SAVED_BOOK] },
];
const SIGNED_IN = {
	status: "authenticated" as const,
	storedUserId: "user-a",
	activeLibraryUserKey: "user-a",
	activeLibraryId: "library",
};
const SCOPE = "user-a::library";

/** A fresh app start, with the car connected and `saved` on the device. */
const startApp = async (saved: Record<string, unknown>) => {
	jest.resetModules();
	const setShelves = jest.fn();
	const native = {
		addListener: jest.fn(),
		removeListeners: jest.fn(),
		carPlayGetStatus: async () => ({ connected: true }),
		carPlaySetShelves: setShelves,
	};
	NativeModules.AudioPro = native;
	require("react-native").NativeModules.AudioPro = native;
	const { mmkvStorage } = require("../store/mmkv-storage") as typeof import("../store/mmkv-storage");
	Object.entries(saved).forEach(([key, value]) => mmkvStorage.setItem(key, JSON.stringify(value)));
	const { authStore } = require("../auth/auth-store") as typeof import("../auth/auth-store");
	authStore.setState(SIGNED_IN);
	const service = require("./carplay-service") as typeof import("./carplay-service");
	service.initCarPlayService({ onConnected: jest.fn() });
	await jest.advanceTimersByTimeAsync(0);
	return {
		...service,
		playbackStore: (require("../player/playback-store") as typeof import("../player/playback-store"))
			.playbackStore,
		setShelves,
		shownIds: () =>
			(setShelves.mock.lastCall?.[0] ?? []).flatMap((shelf: { books: { id: string }[] }) =>
				shelf.books.map((book) => book.id),
			),
		shownBook: () => setShelves.mock.lastCall?.[0][0].books[0],
	};
};

const phoneShelf = (bookId: string) =>
	({ id: "recentlyAdded", title: "Recently Added", books: [{ id: bookId, title: bookId }] }) as unknown as HomeShelf;

describe("CarPlay shelves", () => {
	beforeEach(() => {
		jest.useFakeTimers();
		jest.spyOn(console, "log").mockImplementation(() => undefined);
	});
	afterEach(() => {
		jest.useRealTimers();
	});

	it("keep a book's title and cover when it fails to start", async () => {
		const { playbackStore, shownBook } = await startApp({
			"carplay-shelves-snapshot-v2": { scopeKey: SCOPE, shelves: SAVED_SHELVES },
		});
		expect(shownBook()).toMatchObject(SAVED_BOOK);

		playbackStore.getState().actions.resetAfterFailedStart({
			libraryItemId: "book",
			bookTitle: null,
			positionMs: 6_120_000,
			rate: 1,
			error: "Audiobookshelf server is unreachable",
		});
		await jest.advanceTimersByTimeAsync(0);

		expect(shownBook()).toMatchObject(SAVED_BOOK);
	});

	it("saved for another account or library are not shown", async () => {
		const { shownIds } = await startApp({
			"carplay-shelves-snapshot-v2": { scopeKey: "user-b::library", shelves: SAVED_SHELVES },
		});
		expect(shownIds()).toEqual([]);
	});

	it("saved before they had an account are still shown", async () => {
		const { shownIds } = await startApp({ "carplay-shelves-snapshot-v1": SAVED_SHELVES });
		expect(shownIds()).toEqual(["book"]);
	});

	it("stay up while the phone app is still loading its own", async () => {
		const { publishCarPlayShelves, shownIds } = await startApp({
			"carplay-shelves-snapshot-v2": { scopeKey: SCOPE, shelves: SAVED_SHELVES },
		});
		const publish = (visibleShelves: HomeShelf[], isLoading: boolean) =>
			publishCarPlayShelves({ visibleShelves, progressByBookId: {}, scopeKey: SCOPE, isLoading });

		publish([], true);
		expect(shownIds()).toEqual(["book"]);
		publish([phoneShelf("new")], false);
		expect(shownIds()).toEqual(["new"]);
		publish([], false);
		expect(shownIds()).toEqual([]);
	});

	it("of the previous account go away at once after a switch", async () => {
		const { publishCarPlayShelves, shownIds } = await startApp({
			"carplay-shelves-snapshot-v2": { scopeKey: SCOPE, shelves: SAVED_SHELVES },
		});
		const { authStore } = require("../auth/auth-store") as typeof import("../auth/auth-store");
		authStore.setState({ storedUserId: "user-b", activeLibraryUserKey: "user-b" });
		publishCarPlayShelves({
			visibleShelves: [],
			progressByBookId: {},
			scopeKey: "user-b::library",
			isLoading: true,
		});
		expect(shownIds()).toEqual([]);
	});
});
