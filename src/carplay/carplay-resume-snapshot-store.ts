import { mmkvStorage } from "../store/mmkv-storage";

/**
 * Storage for the positions CarPlay resumes from, by listener. Kept apart from
 * `carplay-resume-snapshot.ts`, which works out the listener from the book stores: code those
 * stores import (`server-progress-cache.ts`) must not import them back.
 */
const CARPLAY_RESUME_SNAPSHOT_KEY = "carplay-resume-snapshot-v2";

export type CarPlayResumeRecord = {
	libraryItemId: string;
	mediaItemId?: string | null;
	currentTimeSeconds: number;
	durationSeconds: number;
	isFinished: boolean;
	updatedAt: number;
};

export type CarPlayResumeSnapshot = Record<string, CarPlayResumeRecord>;
export type CarPlayResumeSnapshotsByOwner = Record<string, CarPlayResumeSnapshot>;

const normalizeSeconds = (value: number | null | undefined) =>
	Number.isFinite(value) ? Math.max(0, Math.floor(value ?? 0)) : 0;

export const mergeResumeRecord = (
	snapshots: CarPlayResumeSnapshotsByOwner,
	record: CarPlayResumeRecord,
	ownerId: string | null,
) => {
	if (!record.libraryItemId || !ownerId) return;
	const snapshot = (snapshots[ownerId] ??= {});
	const previous = snapshot[record.libraryItemId];
	const currentTimeSeconds = normalizeSeconds(record.currentTimeSeconds);
	const durationSeconds = Math.max(
		normalizeSeconds(record.durationSeconds),
		normalizeSeconds(previous?.durationSeconds),
	);

	snapshot[record.libraryItemId] = {
		libraryItemId: record.libraryItemId,
		mediaItemId: record.mediaItemId ?? previous?.mediaItemId ?? null,
		currentTimeSeconds,
		durationSeconds,
		isFinished: record.isFinished,
		updatedAt: record.updatedAt,
	};
};

export const parseResumeStorage = <T extends object>(key: string): T | null => {
	try {
		const raw = mmkvStorage.getItem(key);
		if (typeof raw !== "string" || raw.length === 0) return null;
		const parsed = JSON.parse(raw);
		return parsed && typeof parsed === "object" ? (parsed as T) : null;
	} catch {
		return null;
	}
};

export const readResumeSnapshots = () =>
	parseResumeStorage<CarPlayResumeSnapshotsByOwner>(CARPLAY_RESUME_SNAPSHOT_KEY) ?? {};

export const writeResumeSnapshots = (snapshots: CarPlayResumeSnapshotsByOwner) => {
	try {
		mmkvStorage.setItem(CARPLAY_RESUME_SNAPSHOT_KEY, JSON.stringify(snapshots));
	} catch {
		// Best effort: CarPlay resume should never block playback.
	}
};

export const recordResumeSnapshotForOwner = (
	record: CarPlayResumeRecord,
	ownerId: string | null,
) => {
	const snapshots = readResumeSnapshots();
	mergeResumeRecord(snapshots, record, ownerId);
	writeResumeSnapshots(snapshots);
};
