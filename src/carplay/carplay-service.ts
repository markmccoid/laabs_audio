import { NativeEventEmitter, NativeModules, Platform } from "react-native";
import type { UserBookProgress } from "../api/me-api";
import { authStore } from "../auth/auth-store";
import type { HomeShelf } from "../hooks/use-home-shelves";
import { playbackStore } from "../player/playback-store";
import { playerService } from "../player/player-service";
import {
	deviceBooksStore,
	LOCAL_HOME_SHELF_SCOPE_KEY,
	selectHasPlayableBookDownload,
	selectHomeShelfScopeKey,
} from "../store/device-books-store";
import { resolveDownloadedEpisodePlayback } from "../store/device-episode-downloads-store";
import { toDownloadedBookSummary } from "../store/downloaded-book-helpers";
import { mmkvStorage } from "../store/mmkv-storage";
import {
	clampPlaybackRateToRange,
	selectHomeShelfSettings,
	settingsStore,
} from "../store/settings-store";
import {
	getCarPlayResumeSnapshotMap,
	recordCarPlayProgressSnapshotMap,
	recordCarPlayResumeSnapshot,
	type CarPlayResumeRecord,
} from "./carplay-resume-snapshot";
import { buildCarPlayRateOptions } from "./carplay-rate-options";
import { createCarPlaySelection } from "./carplay-selection";
import {
	buildCarPlayShelves,
	formatCarPlayTimeLabel,
	normalizeCarPlayCoverUrl,
	overlayCarPlayShelfProgress,
	promoteCarPlayContinueListeningBook,
	type CarPlayShelfPayload,
} from "./carplay-shelf-labels";

/**
 * CarPlay bridge — see docs/carplay-integration-plan.md.
 *
 * Layout (decided 2026-07-02): root = shelf rows (CPListImageRowItem: shelf
 * title + up to 8 tappable covers + chevron into the full list), mirroring the
 * iPhone home shelves minus Discover with Continue Listening pinned first.
 * Tapping a book plays immediately and shows Now Playing; its Up Next button
 * ("Chapters") lists chapters.
 *
 * Data flow: CarPlayShelfPublisher (mounted in _layout) feeds useHomeShelves()
 * output here whenever the phone UI runs. Each publish is persisted as an MMKV
 * snapshot so a car-initiated cold launch (headless — React never mounts) can
 * render the last-known shelves instantly. It is only shown to the account and
 * library it was saved for. Playing state and chapters come
 * from playbackStore, which works headless.
 *
 * Talks to NativeModules.AudioPro directly (not the module's JS wrapper) so
 * the CarPlay surface stays isolated from the audio API.
 */

type CarPlayEvent = {
	type: "CONNECTED" | "DISCONNECTED" | "ITEM_SELECTED" | "CHAPTER_SELECTED" | "RATE_SELECTED";
	itemId?: string;
	chapterId?: number;
	rate?: number;
};

const CARPLAY_EVENT_NAME = "AudioProCarPlayEvent";
const SNAPSHOT_KEY = "carplay-shelves-snapshot-v2";
/** Shelves without the account they belong to, from before v2. */
const UNOWNED_SNAPSHOT_KEY = "carplay-shelves-snapshot-v1";
// Logged at init so a device capture proves WHICH build is running — a stale
// install burned a whole hardware test session on 2026-07-03. Bump on every
// CarPlay-affecting change.
const CARPLAY_SERVICE_BUILD = "attempt-ad-20261224";

let initialized = false;
let isConnected = false;
let shelves: CarPlayShelfPayload[] = [];
/** The account and library `shelves` belongs to. */
let shelvesScopeKey: string | null = null;
let lastPushedShelvesJson = "";
let lastPushedChaptersJson = "";

const log = (...args: unknown[]) => {
	console.log("[CarPlay]", ...args);
	// Mirror into the device log via native os_log: console.log never
	// reaches the phone's log in Release builds, which left hardware tests
	// blind on the JS side. Visible in Console.app / idevicesyslog as
	// "[CarPlay][JS] …".
	try {
		const message = args
			.map((value) => {
				if (typeof value === "string") return value;
				if (value instanceof Error) return value.message;
				try {
					return JSON.stringify(value);
				} catch {
					return String(value);
				}
			})
			.join(" ");
		NativeModules.AudioPro?.carPlayLog?.(message);
	} catch {
		// Logging must never break the CarPlay flow.
	}
};

////////////////////////////////////////////////////////////
// Payload building
////////////////////////////////////////////////////////////

const getProgressTimeDisplay = () => settingsStore.getState().defaultBookProgressTimeDisplay;

////////////////////////////////////////////////////////////
// Native pushes
////////////////////////////////////////////////////////////

const stampPlayingFlags = (payload: CarPlayShelfPayload[]): CarPlayShelfPayload[] => {
	const playingId = playbackStore.getState().libraryItemId;
	if (!playingId) return payload;
	return payload.map((shelf) => ({
		...shelf,
		books: shelf.books.map((book) =>
			book.id === playingId ? { ...book, isPlaying: true } : book,
		),
	}));
};

const pushShelvesToNative = () => {
	const stamped = stampPlayingFlags(shelves);
	const json = JSON.stringify(stamped);
	if (json === lastPushedShelvesJson) return;
	lastPushedShelvesJson = json;
	log("pushing", stamped.length, "shelves to CarPlay");
	NativeModules.AudioPro?.carPlaySetShelves?.(stamped);
};

let lastPushedRatesJson = "";

const pushRatesToNative = () => {
	const { playbackRateRangeMin, playbackRateRangeMax } = settingsStore.getState();
	const currentRate = clampPlaybackRateToRange(playbackStore.getState().rate, {
		min: playbackRateRangeMin,
		max: playbackRateRangeMax,
	});
	const rates = buildCarPlayRateOptions({
		currentRate,
		minimumRate: playbackRateRangeMin,
		maximumRate: playbackRateRangeMax,
	});
	const json = JSON.stringify(rates);
	if (json === lastPushedRatesJson) return;
	lastPushedRatesJson = json;
	NativeModules.AudioPro?.carPlaySetRates?.(rates);
};

const pushChaptersToNative = () => {
	const { chapterIndex, currentChapterId, episodeId } = playbackStore.getState();
	// Episodes do not offer CarPlay Up Next / Chapters (ADR 0028).
	const chapters = episodeId
		? []
		: chapterIndex.map((chapter) => ({
				id: chapter.id,
				title: chapter.title ?? `Chapter ${chapter.id}`,
				isCurrent: chapter.id === currentChapterId,
			}));
	const json = JSON.stringify(chapters);
	if (json === lastPushedChaptersJson) return;
	lastPushedChaptersJson = json;
	NativeModules.AudioPro?.carPlaySetChapters?.(chapters);
};

////////////////////////////////////////////////////////////
// Publishing (from the React-side CarPlayShelfPublisher)
////////////////////////////////////////////////////////////

// Kept so a progress-time-display setting change can rebuild the shelf labels
// without waiting for the next publish from the phone UI.
type PublishInputs = {
	visibleShelves: HomeShelf[];
	progressByBookId: Record<string, UserBookProgress>;
	/** The account and library the shelves belong to. */
	scopeKey: string | null;
	/** True while the phone UI is still reading the library, so its shelves are missing or partial. */
	isLoading: boolean;
};
let lastPublishInputs: PublishInputs | null = null;

const currentScopeKey = () => selectHomeShelfScopeKey(authStore.getState());

type ShelvesSnapshot = { scopeKey: string | null; shelves: CarPlayShelfPayload[] };

const persistShelvesSnapshot = () => {
	const snapshot: ShelvesSnapshot = { scopeKey: shelvesScopeKey, shelves };
	void Promise.resolve(mmkvStorage.setItem(SNAPSHOT_KEY, JSON.stringify(snapshot)))
		.then(() => mmkvStorage.removeItem(UNOWNED_SNAPSHOT_KEY))
		.catch(() => {});
};

const getContinueListeningShelfSettings = () => {
	return selectHomeShelfSettings(settingsStore.getState(), currentScopeKey(), "continueListening");
};

const promoteActivePlaybackInContinueListening = (
	state: ReturnType<typeof playbackStore.getState>,
	resumeRecord: CarPlayResumeRecord,
) => {
	if (!state.libraryItemId) return false;
	const currentTrack = state.queue[state.currentTrackIndex] ?? state.queue[0];
	const shelfSettings = getContinueListeningShelfSettings();
	const nextShelves = promoteCarPlayContinueListeningBook(
		shelves,
		{
			id: state.libraryItemId,
			title: state.bookTitle ?? currentTrack?.title ?? "Untitled",
			author: currentTrack?.author,
			coverUrl: currentTrack?.artworkUri,
			currentTimeSeconds: resumeRecord.currentTimeSeconds,
			durationSeconds: resumeRecord.durationSeconds,
			isFinished: resumeRecord.isFinished,
		},
		getProgressTimeDisplay(),
		{
			isVisible: shelfSettings.isVisible,
			maxBooks: shelfSettings.homeItemCount,
		},
	);
	if (nextShelves === shelves) return false;
	shelves = nextShelves;
	persistShelvesSnapshot();
	return true;
};

const refreshShelfProgressLabels = (
	resumeRecords: ReturnType<typeof getCarPlayResumeSnapshotMap>,
) => {
	if (shelves.length === 0) return false;
	const nextShelves = overlayCarPlayShelfProgress(
		shelves,
		resumeRecords,
		getProgressTimeDisplay(),
	);
	if (nextShelves === shelves) return false;
	shelves = nextShelves;
	persistShelvesSnapshot();
	return true;
};

export const publishCarPlayShelves = (inputs: PublishInputs) => {
	if (Platform.OS !== "ios") return;
	const { visibleShelves, progressByBookId, scopeKey, isLoading } = inputs;
	// Rendered before an account switch that has since happened; the next render publishes again.
	if (scopeKey !== currentScopeKey()) return;
	// Opening the phone app mid-drive must not blank the car. Another account's shelves must go, though.
	if (isLoading && scopeKey === shelvesScopeKey) return;
	lastPublishInputs = inputs;
	shelvesScopeKey = scopeKey;
	recordCarPlayProgressSnapshotMap(progressByBookId);
	shelves = buildCarPlayShelves(
		visibleShelves,
		progressByBookId,
		getProgressTimeDisplay(),
	);
	refreshShelfProgressLabels(getCarPlayResumeSnapshotMap());
	persistShelvesSnapshot();
	pushShelvesToNative();
};

/**
 * First-ever cold boot (no snapshot yet): build a minimal Downloaded shelf
 * straight from the device store — it hydrates synchronously from MMKV, so
 * this works headless and offline.
 */
const buildDownloadedFallbackShelf = (): CarPlayShelfPayload[] => {
	const { downloadedDetailsById } = deviceBooksStore.getState();
	const resumeRecords = getCarPlayResumeSnapshotMap();
	const books = Object.values(downloadedDetailsById)
		.map((details) => {
			const summary = toDownloadedBookSummary(details);
			const record = resumeRecords[summary.id];
			const timeLabel = record
				? formatCarPlayTimeLabel(
						record.currentTimeSeconds,
						record.durationSeconds,
						record.isFinished,
						getProgressTimeDisplay(),
					)
				: null;
			return {
				id: summary.id,
				title: summary.title ?? "Untitled",
				author: summary.author,
				detail: [summary.author, timeLabel].filter(Boolean).join(" · ") || undefined,
				subtitle: timeLabel ?? undefined,
				coverUrl: normalizeCarPlayCoverUrl(summary.cover),
			};
		})
		.sort((a, b) => a.title.localeCompare(b.title));
	if (books.length === 0) return [];
	return [{ id: "downloaded", title: "Downloaded", books }];
};

const readShelvesSnapshot = async (): Promise<CarPlayShelfPayload[]> => {
	const raw = await Promise.resolve(mmkvStorage.getItem(SNAPSHOT_KEY));
	if (raw) {
		const saved = JSON.parse(raw) as ShelvesSnapshot;
		if (saved.scopeKey === shelvesScopeKey) return saved.shelves;
		log("saved shelves belong to another account or library");
		return [];
	}
	// The last account to use the phone app saved these, so they are the current one's.
	const unowned = await Promise.resolve(mmkvStorage.getItem(UNOWNED_SNAPSHOT_KEY));
	const parsed: unknown = unowned ? JSON.parse(unowned) : null;
	return Array.isArray(parsed) ? parsed : [];
};

const loadSnapshot = async () => {
	// The account and library are saved, so they are known before the sign-in is restored. With
	// neither saved, nobody is signed in.
	shelvesScopeKey = currentScopeKey() ?? LOCAL_HOME_SHELF_SCOPE_KEY;
	try {
		const parsed = await readShelvesSnapshot();
		// A live publish may have happened while the snapshot read was pending.
		if (shelves.length === 0 && parsed.length > 0) {
			shelves = parsed;
			log("restored", parsed.length, "shelves from snapshot");
		}
	} catch (error) {
		log("snapshot restore failed", error);
	}
	if (shelves.length === 0) {
		shelves = buildDownloadedFallbackShelf();
		if (shelves.length > 0) log("using downloaded-books fallback shelf");
	}
	refreshShelfProgressLabels(getCarPlayResumeSnapshotMap());
};

// Pushes triggered by connect events await this so an early, still-empty
// state never reaches the car as a wrong "No books yet".
let snapshotReady: Promise<void> | null = null;

const pushAfterSnapshot = () => {
	void (snapshotReady ?? Promise.resolve()).then(() => {
		lastPushedShelvesJson = "";
		lastPushedChaptersJson = "";
		lastPushedRatesJson = "";
		pushShelvesToNative();
		pushChaptersToNative();
		pushRatesToNative();
	});
};

////////////////////////////////////////////////////////////
// Event handling
////////////////////////////////////////////////////////////

const RESUME_SNAPSHOT_WRITE_INTERVAL_MS = 10_000;
let lastResumeSnapshotWriteAt = 0;

const isDownloadedBook = (itemId: string) =>
	selectHasPlayableBookDownload(deviceBooksStore.getState(), itemId);

const selection = createCarPlaySelection({
	requestStart: (itemId) => playerService.requestStart(itemId, { keepLoadedOnFailure: true }),
	isDownloadedBook,
	auth: authStore,
	showAlert: (message) => NativeModules.AudioPro?.carPlayShowAlert?.(message),
	holdAwake: () => {
		NativeModules.AudioPro?.carPlayBeginStart?.();
		return () => NativeModules.AudioPro?.carPlayEndStart?.();
	},
	log,
});

const handleItemSelected = (itemId: string) => {
	log("book selected", CARPLAY_SERVICE_BUILD, itemId);
	void selection.select(itemId);
};

/** Play pressed in the car, on a book with nothing loaded. Without this a failure says nothing. */
const handleNativeStart: Parameters<typeof playerService.observeNativeStarts>[0] = (
	{ libraryItemId, episodeId },
	start,
) => {
	if (!isConnected) return;
	log("start from the Play button", libraryItemId);
	void selection.follow(
		libraryItemId,
		() =>
			episodeId
				? Boolean(resolveDownloadedEpisodePlayback({ libraryItemId, episodeId }))
				: isDownloadedBook(libraryItemId),
		start,
	);
};

const handleChapterSelected = (chapterId: number) => {
	log("chapter selected", chapterId);
	void playerService.jumpToChapter(chapterId).catch((error) => {
		log("jumpToChapter failed", error);
	});
};

const handleRateSelected = (rate: number) => {
	log("rate selected", rate);
	void playerService.setRate(rate).catch((error) => {
		log("setRate failed", error);
	});
};

export const initCarPlayService = ({ onConnected }: { onConnected: () => void }) => {
	if (initialized || Platform.OS !== "ios") return;
	const native = NativeModules.AudioPro;
	if (!native) {
		log("AudioPro native module unavailable; CarPlay service not started");
		return;
	}
	initialized = true;

	const handleConnected = () => {
		isConnected = true;
		// Force a fresh push — the native side starts empty on connect.
		pushAfterSnapshot();
		onConnected();
	};

	playerService.observeNativeStarts(handleNativeStart);

	const emitter = new NativeEventEmitter(native);
	emitter.addListener(CARPLAY_EVENT_NAME, (event: CarPlayEvent) => {
		log("event", event.type);
		switch (event.type) {
			case "CONNECTED":
				handleConnected();
				break;
			case "DISCONNECTED":
				isConnected = false;
				break;
			case "ITEM_SELECTED":
				if (event.itemId) handleItemSelected(event.itemId);
				break;
			case "CHAPTER_SELECTED":
				if (typeof event.chapterId === "number") handleChapterSelected(event.chapterId);
				break;
			case "RATE_SELECTED":
				if (typeof event.rate === "number") handleRateSelected(event.rate);
				break;
		}
	});

	// Cold launch from the car: the scene connected before any JS listener
	// existed, so the CONNECTED event was never delivered — catch up here.
	native
		.carPlayGetStatus?.()
		.then((status: { connected?: boolean } | undefined) => {
			if (status?.connected) {
				log("CarPlay already connected at JS startup");
				handleConnected();
			}
		})
		.catch(() => {});

	// Shows in a device log that the car notices the network and the server coming and going.
	authStore.subscribe((state, prevState) => {
		if (
			state.isOnline === prevState.isOnline &&
			state.serverConnectionStatus === prevState.serverConnectionStatus
		) {
			return;
		}
		log("connection", `online=${state.isOnline}`, `server=${state.serverConnectionStatus}`);
	});

	// Keep playing indicators + chapters in sync with the player, headless or not.
	playbackStore.subscribe((state, prevState) => {
		const now = Date.now();
		if (
			state.libraryItemId &&
			// A zero position carries no resume information and would clobber a
			// good snapshot: setSession zeroes positionMs before the resume seek.
			state.positionMs > 0 &&
			// Nor does a start that failed: nothing is loaded, so its title and cover are missing.
			state.durationMs > 0 &&
			(state.positionMs !== prevState.positionMs ||
				state.durationMs !== prevState.durationMs ||
				state.libraryItemId !== prevState.libraryItemId) &&
			(state.libraryItemId !== prevState.libraryItemId ||
				now - lastResumeSnapshotWriteAt >= RESUME_SNAPSHOT_WRITE_INTERVAL_MS)
		) {
			lastResumeSnapshotWriteAt = now;
			const resumeRecord = {
				libraryItemId: state.libraryItemId,
				currentTimeSeconds: Math.floor(state.positionMs / 1000),
				durationSeconds: Math.floor(state.durationMs / 1000),
				isFinished:
					state.durationMs > 0 && state.positionMs >= state.durationMs - 3000,
				updatedAt: Date.now(),
			};
			recordCarPlayResumeSnapshot(resumeRecord);
			const didPromote = promoteActivePlaybackInContinueListening(state, resumeRecord);
			const didRefresh = refreshShelfProgressLabels({ [state.libraryItemId]: resumeRecord });
			if ((didPromote || didRefresh) && isConnected) {
				pushShelvesToNative();
			}
		}
		if (
			state.libraryItemId !== prevState.libraryItemId ||
			state.chapterIndex !== prevState.chapterIndex ||
			state.currentChapterId !== prevState.currentChapterId ||
			state.rate !== prevState.rate
		) {
			if (!isConnected) return;
			pushShelvesToNative();
			pushChaptersToNative();
			pushRatesToNative();
		}
	});

	// Rebuild shelf time labels when the user flips the progress-time-display
	// setting (elapsed vs remaining) so the CarPlay covers match the phone.
	settingsStore.subscribe((state, prevState) => {
		if (state.defaultBookProgressTimeDisplay !== prevState.defaultBookProgressTimeDisplay) {
			if (lastPublishInputs) {
				publishCarPlayShelves(lastPublishInputs);
			} else if (refreshShelfProgressLabels(getCarPlayResumeSnapshotMap())) {
				pushShelvesToNative();
			}
		}
		if (
			state.playbackRateRangeMin !== prevState.playbackRateRangeMin ||
			state.playbackRateRangeMax !== prevState.playbackRateRangeMax
		) {
			pushRatesToNative();
		}
	});

	snapshotReady = loadSnapshot().then(() => {
		// Cover the not-yet-connected boot too: hand native the restored
		// shelves so the template is ready the instant the scene connects.
		pushShelvesToNative();
	});
	log("service initialized", CARPLAY_SERVICE_BUILD);
};
