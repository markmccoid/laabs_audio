import { NativeModules } from "react-native";
import { playbackStore } from "../player/playback-store";
import { mmkvStorage } from "../store/mmkv-storage";
import { initCarPlayService } from "./carplay-service";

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
jest.mock("../player/player-service", () => ({ playerService: {} }));
jest.mock("../utils/reliable-timer", () => ({ setReliableTimeout: jest.fn() }));

const SAVED_BOOK = {
	id: "book",
	title: "Saved title",
	author: "Author",
	coverUrl: "https://example.com/cover.jpg",
};
const setShelves = jest.fn();
const shownBook = () => setShelves.mock.lastCall?.[0][0].books[0];

describe("CarPlay shelves", () => {
	it("keep a book's title and cover when it fails to start", async () => {
		jest.useFakeTimers();
		jest.spyOn(console, "log").mockImplementation(() => undefined);
		mmkvStorage.setItem(
			"carplay-shelves-snapshot-v1",
			JSON.stringify([
				{ id: "continueListening", title: "Continue Listening", books: [SAVED_BOOK] },
			]),
		);
		NativeModules.AudioPro = {
			addListener: jest.fn(),
			removeListeners: jest.fn(),
			carPlayGetStatus: async () => ({ connected: true }),
			carPlaySetShelves: setShelves,
		};
		initCarPlayService({ onConnected: jest.fn() });
		await jest.advanceTimersByTimeAsync(0);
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
		jest.useRealTimers();
	});
});
