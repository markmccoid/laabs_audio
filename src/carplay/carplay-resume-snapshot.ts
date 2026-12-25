import type { UserBookProgress } from "../api/me-api";
import { authStorage } from "../auth/auth-storage";
import { resolveListeningOwnerKey } from "../auth/listening-owner";
import { mmkvStorage } from "../store/mmkv-storage";
import {
	mergeResumeRecord,
	parseResumeStorage,
	readResumeSnapshots,
	writeResumeSnapshots,
	type CarPlayResumeRecord,
	type CarPlayResumeSnapshot,
	type CarPlayResumeSnapshotsByOwner,
} from "./carplay-resume-snapshot-store";

export type { CarPlayResumeRecord } from "./carplay-resume-snapshot-store";

/** One list for every account. Resuming takes the furthest position, so accounts got each other's place. */
const UNOWNED_RESUME_SNAPSHOT_KEY = "carplay-resume-snapshot-v1";

const mergeRecord = (snapshots: CarPlayResumeSnapshotsByOwner, record: CarPlayResumeRecord) =>
	mergeResumeRecord(snapshots, record, resolveListeningOwnerKey(record.libraryItemId));

const readSnapshots = (): CarPlayResumeSnapshotsByOwner => {
	const snapshots = readResumeSnapshots();
	const unowned = parseResumeStorage<CarPlayResumeSnapshot>(UNOWNED_RESUME_SNAPSHOT_KEY);
	if (!unowned) return snapshots;
	// Positions saved before they had an owner are only safe to keep when there is a single account.
	if (authStorage.getSessionsSnapshot().sessions.length <= 1) {
		Object.values(unowned).forEach((record) => {
			const ownerId = resolveListeningOwnerKey(record.libraryItemId);
			// One already saved for its owner is newer.
			if (ownerId && !snapshots[ownerId]?.[record.libraryItemId]) mergeRecord(snapshots, record);
		});
	}
	writeResumeSnapshots(snapshots);
	mmkvStorage.removeItem(UNOWNED_RESUME_SNAPSHOT_KEY);
	return snapshots;
};

/** The records that belong to whoever is listening now. */
const readOwnSnapshot = (): CarPlayResumeSnapshot => {
	const own: CarPlayResumeSnapshot = {};
	Object.entries(readSnapshots()).forEach(([ownerId, snapshot]) => {
		Object.values(snapshot).forEach((record) => {
			if (resolveListeningOwnerKey(record.libraryItemId) === ownerId) {
				own[record.libraryItemId] = record;
			}
		});
	});
	return own;
};

/** Saves the position for whoever is listening now. */
export const recordCarPlayResumeSnapshot = (record: CarPlayResumeRecord) => {
	if (!record.libraryItemId) return;
	const snapshots = readSnapshots();
	mergeRecord(snapshots, record);
	writeResumeSnapshots(snapshots);
};

export const recordCarPlayProgressSnapshot = (progress: UserBookProgress) => {
	if (!progress.libraryItemId || typeof progress.currentTime !== "number") return;
	recordCarPlayResumeSnapshot({
		libraryItemId: progress.libraryItemId,
		mediaItemId: progress.mediaItemId ?? null,
		currentTimeSeconds: progress.currentTime,
		durationSeconds: progress.duration ?? 0,
		isFinished: Boolean(progress.isFinished),
		updatedAt: Math.max(0, Math.floor(progress.lastUpdate ?? Date.now())),
	});
};

export const recordCarPlayProgressSnapshotMap = (
	progressByBookId: Record<string, UserBookProgress>,
) => {
	const snapshots = readSnapshots();
	Object.values(progressByBookId).forEach((progress) => {
		if (!progress.libraryItemId || typeof progress.currentTime !== "number") return;
		mergeRecord(snapshots, {
			libraryItemId: progress.libraryItemId,
			mediaItemId: progress.mediaItemId ?? null,
			currentTimeSeconds: progress.currentTime,
			durationSeconds: progress.duration ?? 0,
			isFinished: Boolean(progress.isFinished),
			updatedAt: Math.max(0, Math.floor(progress.lastUpdate ?? Date.now())),
		});
	});
	writeResumeSnapshots(snapshots);
};

/** Full per-book snapshot map — used to label headless fallback shelves. */
export const getCarPlayResumeSnapshotMap = (): Record<string, CarPlayResumeRecord> =>
	readOwnSnapshot();

export const getCarPlayResumeSnapshotForCandidateIds = (candidateIds: string[]) => {
	if (!candidateIds.length) return null;
	const snapshot = readOwnSnapshot();
	const direct = candidateIds
		.map((candidateId) => snapshot[candidateId])
		.find((record): record is CarPlayResumeRecord => Boolean(record));
	if (direct) return direct;

	return (
		Object.values(snapshot).reduce<CarPlayResumeRecord | null>((best, record) => {
			const matches =
				candidateIds.includes(record.libraryItemId) ||
				(typeof record.mediaItemId === "string" && candidateIds.includes(record.mediaItemId));
			if (!matches) return best;
			if (!best) return record;
			return record.updatedAt >= best.updatedAt ? record : best;
		}, null) ?? null
	);
};
