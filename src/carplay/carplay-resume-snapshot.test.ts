const mockValues = new Map<string, string>();
let mockUser: string | null = "user-a";
let mockSessions: unknown[] = [{}];

jest.mock("../store/mmkv-storage", () => ({
	mmkvStorage: {
		getItem: (key: string) => mockValues.get(key) ?? null,
		setItem: (key: string, value: string) => void mockValues.set(key, value),
		removeItem: (key: string) => void mockValues.delete(key),
	},
}));
jest.mock("../auth/listening-owner", () => ({
	resolveListeningOwnerKey: (id: string) => (id.startsWith("imported") ? "device" : mockUser),
}));
jest.mock("../auth/auth-storage", () => ({
	authStorage: { getSessionsSnapshot: () => ({ sessions: mockSessions }) },
}));

import {
	getCarPlayResumeSnapshotForCandidateIds,
	getCarPlayResumeSnapshotMap,
	recordCarPlayResumeSnapshot,
} from "./carplay-resume-snapshot";
import { recordResumeSnapshotForOwner } from "./carplay-resume-snapshot-store";

const record = (libraryItemId: string, currentTimeSeconds: number) => ({
	libraryItemId,
	currentTimeSeconds,
	durationSeconds: 1000,
	isFinished: false,
	updatedAt: 1,
});
const placeIn = (id: string) => getCarPlayResumeSnapshotForCandidateIds([id])?.currentTimeSeconds;

describe("saved CarPlay positions", () => {
	beforeEach(() => {
		mockValues.clear();
		mockUser = "user-a";
		mockSessions = [{}];
	});

	it("stay with the account that listened", () => {
		recordCarPlayResumeSnapshot(record("book", 900));
		mockUser = "user-b";
		expect(placeIn("book")).toBeUndefined();
		recordCarPlayResumeSnapshot(record("book", 10));
		expect(placeIn("book")).toBe(10);
		mockUser = "user-a";
		expect(placeIn("book")).toBe(900);
	});

	it("can be saved for an account that is not signed in", () => {
		recordResumeSnapshotForOwner(record("book", 900), "user-b");
		expect(placeIn("book")).toBeUndefined();
		mockUser = "user-b";
		expect(placeIn("book")).toBe(900);
	});

	it("of imported audiobooks are shared by every account", () => {
		recordCarPlayResumeSnapshot(record("imported-1", 50));
		mockUser = "user-b";
		expect(Object.keys(getCarPlayResumeSnapshotMap())).toEqual(["imported-1"]);
	});

	it("from before the update do not replace a newer one", () => {
		mockValues.set("carplay-resume-snapshot-v1", JSON.stringify({ book: record("book", 900) }));
		recordResumeSnapshotForOwner(record("book", 100), "user-a");
		expect(placeIn("book")).toBe(100);
	});

	it.each([
		{ accounts: 1, kept: 900 },
		{ accounts: 2, kept: undefined },
	])("from before the update, with $accounts account(s) remembered", ({ accounts, kept }) => {
		mockSessions = Array.from({ length: accounts }, () => ({}));
		mockValues.set("carplay-resume-snapshot-v1", JSON.stringify({ book: record("book", 900) }));
		expect(placeIn("book")).toBe(kept);
		recordCarPlayResumeSnapshot(record("other", 5));
		expect(placeIn("book")).toBe(kept);
		expect(mockValues.has("carplay-resume-snapshot-v1")).toBe(false);
	});
});
