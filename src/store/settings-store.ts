import { createStore } from "zustand/vanilla";
import { useStore } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { mmkvStorage } from "./mmkv-storage";
import {
  DEFAULT_AUTO_REWIND_RULES,
  MAX_AUTO_REWIND_RULES,
  normalizeAutoRewindRule,
  normalizeAutoRewindRules,
  type AutoRewindRule,
} from "../player/auto-rewind";
import type { PitchCorrectionQuality } from "../player/types";
import { DEFAULT_DARK_ACCENT_COLOR, DEFAULT_LIGHT_ACCENT_COLOR, normalizeAccentHex } from "../theme/accent-color";
import {
  DEFAULT_READ_ALONG_WORD_HIGHLIGHT_COUNT,
  DEFAULT_READ_ALONG_WORD_HIGHLIGHT_STYLE,
  normalizeReadAlongWordHighlightCount,
  normalizeReadAlongWordHighlightStyle,
  type ReadAlongWordHighlightCount,
  type ReadAlongWordHighlightStyle,
} from "../read-along/read-along-rendering";
import {
  DEFAULT_READ_ALONG_FOLLOW_ALIGNMENT,
  normalizeReadAlongFollowAlignment,
  type ReadAlongFollowAlignment,
} from "../read-along/read-along-follow-alignment";
import {
  clampEpubFontScale,
  clampEpubLineHeight,
  clampEpubPageMargins,
  DEFAULT_EPUB_READING_PREFERENCES,
  normalizeEpubReaderFont,
  normalizeEpubReaderTheme,
  normalizeEpubSentenceHighlightStyle,
  type EpubReaderFont,
  type EpubReaderTheme,
  type EpubSentenceHighlightStyle,
} from "../read-along/epub-reading-preferences";

export const DEFAULT_HOME_SHELF_ITEM_COUNT = 15;
export const MIN_HOME_SHELF_ITEM_COUNT = 5;
export const MAX_HOME_SHELF_ITEM_COUNT = 25;
export const DEFAULT_SEEK_BACKWARD_SECONDS = 15;
export const DEFAULT_SEEK_FORWARD_SECONDS = 30;
export const MIN_SKIP_SECONDS = 5;
export const MAX_SKIP_SECONDS = 120;
export const MIN_PLAYBACK_RATE_RANGE = 0.5;
export const MAX_PLAYBACK_RATE_RANGE = 4.0;
export const PLAYBACK_RATE_RANGE_STEP = 0.5;
export const DEFAULT_PLAYBACK_RATE_RANGE_MIN = MIN_PLAYBACK_RATE_RANGE;
export const DEFAULT_PLAYBACK_RATE_RANGE_MAX = MAX_PLAYBACK_RATE_RANGE;
export type RemoteCommandMode = "next-prev" | "skip-intervals" | "none";
export const DEFAULT_REMOTE_COMMAND_MODE: RemoteCommandMode = "skip-intervals";
export const HOME_PREVIEW_SIZE_SMALL = "small";
export const HOME_PREVIEW_SIZE_MEDIUM = "medium";
export const HOME_PREVIEW_SIZE_LARGE = "large";
export const DEFAULT_HOME_PREVIEW_SIZE = HOME_PREVIEW_SIZE_MEDIUM;
export const MIN_READ_ALONG_FONT_SIZE = 14;
export const MAX_READ_ALONG_FONT_SIZE = 24;
export const DEFAULT_READ_ALONG_FONT_SIZE = 17;

export type HomeShelfSettings = {
  isVisible: boolean;
  homeItemCount: number;
};

export type HomeShelvesScopeSettings = {
  shelfOrder: string[];
  shelfSettingsById: Record<string, HomeShelfSettings>;
};

export type DailyDiscoverShelf = {
  dateKey: string;
  seed: number;
  bookIds: string[];
  updatedAt: number;
};

export type BookProgressTimeDisplay = "elapsed" | "remaining";
export type HomePreviewSize =
  | typeof HOME_PREVIEW_SIZE_SMALL
  | typeof HOME_PREVIEW_SIZE_MEDIUM
  | typeof HOME_PREVIEW_SIZE_LARGE;

const DEFAULT_HOME_SHELF_SETTINGS: HomeShelfSettings = {
  isVisible: true,
  homeItemCount: DEFAULT_HOME_SHELF_ITEM_COUNT,
};

const DEFAULT_PLAYLIST_HOME_SHELF_SETTINGS: HomeShelfSettings = {
  isVisible: false,
  homeItemCount: DEFAULT_HOME_SHELF_ITEM_COUNT,
};

const EMPTY_SCOPE_SETTINGS: HomeShelvesScopeSettings = {
  shelfOrder: [],
  shelfSettingsById: {},
};

const EMPTY_HOME_SHELVES_BY_SCOPE: Record<string, HomeShelvesScopeSettings> = {};

const normalizeScopeKey = (scopeKey: string | null) => {
  if (!scopeKey) return null;
  const normalized = scopeKey.trim();
  return normalized.length > 0 ? normalized : null;
};

const normalizeShelfId = (shelfId: string) => shelfId.trim();

const defaultShelfSettingsForId = (shelfId: string): HomeShelfSettings =>
  shelfId.startsWith("playlist:")
    ? DEFAULT_PLAYLIST_HOME_SHELF_SETTINGS
    : DEFAULT_HOME_SHELF_SETTINGS;

const dedupeShelfOrder = (ids: string[]) => {
  const unique = new Set<string>();
  const ordered: string[] = [];
  ids.forEach((id) => {
    const normalizedId = normalizeShelfId(id);
    if (!normalizedId || unique.has(normalizedId)) return;
    unique.add(normalizedId);
    ordered.push(normalizedId);
  });
  return ordered;
};

export const clampHomeShelfItemCount = (value: number) =>
  Math.max(MIN_HOME_SHELF_ITEM_COUNT, Math.min(MAX_HOME_SHELF_ITEM_COUNT, Math.round(value)));

export const clampSkipSeconds = (value: number) =>
  Math.max(MIN_SKIP_SECONDS, Math.min(MAX_SKIP_SECONDS, Math.round(value)));

export const clampReadAlongFontSize = (value: number) =>
  Math.max(MIN_READ_ALONG_FONT_SIZE, Math.min(MAX_READ_ALONG_FONT_SIZE, Math.round(value)));

export const PLAYBACK_RATE_RANGE_OPTIONS = Array.from(
  {
    length:
      Math.floor((MAX_PLAYBACK_RATE_RANGE - MIN_PLAYBACK_RATE_RANGE) / PLAYBACK_RATE_RANGE_STEP) +
      1,
  },
  (_, index) =>
    Number((MIN_PLAYBACK_RATE_RANGE + index * PLAYBACK_RATE_RANGE_STEP).toFixed(2)),
);

const roundPlaybackRateRangeBoundary = (value: number) =>
  Number((Math.round(value / PLAYBACK_RATE_RANGE_STEP) * PLAYBACK_RATE_RANGE_STEP).toFixed(2));

export const normalizePlaybackRateRangeBoundary = (value: number) =>
  Math.max(
    MIN_PLAYBACK_RATE_RANGE,
    Math.min(MAX_PLAYBACK_RATE_RANGE, roundPlaybackRateRangeBoundary(value)),
  );

export const normalizePlaybackRateRange = (minRate: number, maxRate: number) => {
  const min = normalizePlaybackRateRangeBoundary(minRate);
  const max = normalizePlaybackRateRangeBoundary(maxRate);
  if (min <= max) return { min, max };
  return { min: max, max: min };
};

export const clampPlaybackRateToRange = (
  rate: number,
  range: { min: number; max: number },
) => {
  const normalizedRange = normalizePlaybackRateRange(range.min, range.max);
  return Number(
    Math.max(normalizedRange.min, Math.min(normalizedRange.max, rate)).toFixed(2),
  );
};

export const getHomePreviewCoverSize = (size: HomePreviewSize) => {
  switch (size) {
    case HOME_PREVIEW_SIZE_SMALL:
      return 128;
    case HOME_PREVIEW_SIZE_LARGE:
      return 192;
    case HOME_PREVIEW_SIZE_MEDIUM:
    default:
      return 160;
  }
};

const resolveScopeSettings = (
  homeShelvesByScope: Record<string, HomeShelvesScopeSettings>,
  scopeKey: string,
) => homeShelvesByScope[scopeKey] ?? EMPTY_SCOPE_SETTINGS;

export type BookDetailsLayout = "original" | "folio" | "open-folio";

export const selectBookDetailsLayout = (
  state: Pick<SettingsState, "useFolioBookDetails" | "useOpenFolioBookDetails">,
): BookDetailsLayout =>
  !state.useFolioBookDetails ? "original" : state.useOpenFolioBookDetails ? "open-folio" : "folio";

export type SettingsState = {
  playbackRate: number;
  playbackRateRangeMin: number;
  playbackRateRangeMax: number;
  pitchCorrectionQuality: PitchCorrectionQuality;
  seekBackwardSeconds: number;
  seekForwardSeconds: number;
  defaultBookProgressTimeDisplay: BookProgressTimeDisplay;
  useFolioBookDetails: boolean;
  /** With Folio on, use its unboxed layout. */
  useOpenFolioBookDetails: boolean;
  homePreviewSize: HomePreviewSize;
  homeShowTitles: boolean;
  /** Hold book downloads while the device is on mobile data. */
  downloadOnWifiOnly: boolean;
  autoCreateDarkAccent: boolean;
  lightAccentColorOverride: string | null;
  darkAccentColorOverride: string | null;
  progressLoggingEnabled: boolean;
  useTokenWithCoverImages: boolean;
  disableLockScreenSeek: boolean;
  remoteCommandMode: RemoteCommandMode;
  showFavoriteBadgeOnCovers: boolean;
  showFinishedBadgeOnCovers: boolean;
  restoreLastBookOnStartup: boolean;
  openPlayerOnPlaybackStart: boolean;
  autoRewindEnabled: boolean;
  autoRewindRules: AutoRewindRule[];
  autoRewindLimitToChapter: boolean;
  homeShelvesByScope: Record<string, HomeShelvesScopeSettings>;
  discoverShelfByScope: Record<string, DailyDiscoverShelf>;
  readAlongFontSize: number;
  readAlongFollowAlignment: ReadAlongFollowAlignment;
  readAlongWordHighlightCount: ReadAlongWordHighlightCount;
  readAlongWordHighlightStyle: ReadAlongWordHighlightStyle;
  /**
   * EPUB Read-Along's appearance, kept apart from the transcript's above.
   *
   * Deliberately not shared. The transcript's size is a point value the app
   * draws with; the EPUB's is a ratio applied to the publisher's own CSS, so one
   * slider driving both would leave whichever surface the reader was not looking
   * at set to a size they never chose.
   */
  readAlongEpubFontScale: number;
  readAlongEpubTheme: EpubReaderTheme;
  readAlongEpubFont: EpubReaderFont;
  readAlongEpubPageMargins: number;
  readAlongEpubLineHeight: number;
  readAlongEpubPublisherStyles: boolean;
  readAlongEpubSentenceHighlightStyle: EpubSentenceHighlightStyle;
  actions: {
    setPlaybackRate: (rate: number) => void;
    setPlaybackRateRangeMin: (rate: number) => void;
    setPlaybackRateRangeMax: (rate: number) => void;
    setPitchCorrectionQuality: (quality: PitchCorrectionQuality) => void;
    setSeekBackwardSeconds: (seconds: number) => void;
    setSeekForwardSeconds: (seconds: number) => void;
    setSkipSeconds: (seconds: number) => void;
    setUseFolioBookDetails: (enabled: boolean) => void;
    setBookDetailsLayout: (layout: BookDetailsLayout) => void;
    setDefaultBookProgressTimeDisplay: (display: BookProgressTimeDisplay) => void;
    setHomePreviewSize: (size: HomePreviewSize) => void;
    setHomeShowTitles: (enabled: boolean) => void;
    setDownloadOnWifiOnly: (enabled: boolean) => void;
    setAutoCreateDarkAccent: (enabled: boolean) => void;
    setLightAccentColorOverride: (color: string | null) => void;
    resetLightAccentColorOverride: () => void;
    setDarkAccentColorOverride: (color: string | null) => void;
    resetDarkAccentColorOverride: () => void;
    setProgressLoggingEnabled: (enabled: boolean) => void;
    setUseTokenWithCoverImages: (enabled: boolean) => void;
    setDisableLockScreenSeek: (enabled: boolean) => void;
    setRemoteCommandMode: (mode: RemoteCommandMode) => void;
    setShowFavoriteBadgeOnCovers: (enabled: boolean) => void;
    setShowFinishedBadgeOnCovers: (enabled: boolean) => void;
    setRestoreLastBookOnStartup: (enabled: boolean) => void;
    setOpenPlayerOnPlaybackStart: (enabled: boolean) => void;
    setAutoRewindEnabled: (enabled: boolean) => void;
    setAutoRewindRules: (rules: AutoRewindRule[]) => void;
    sortAutoRewindRules: () => void;
    addAutoRewindRule: (rule?: AutoRewindRule) => void;
    updateAutoRewindRule: (index: number, rule: AutoRewindRule) => void;
    removeAutoRewindRule: (index: number) => void;
    setAutoRewindLimitToChapter: (enabled: boolean) => void;
    setHomeShelfVisibility: (scopeKey: string | null, shelfId: string, isVisible: boolean) => void;
    setHomeShelfItemCount: (scopeKey: string | null, shelfId: string, homeItemCount: number) => void;
    setHomeShelfOrder: (scopeKey: string | null, orderedShelfIds: string[]) => void;
    clearHomeShelf: (scopeKey: string | null, shelfId: string) => void;
    setDailyDiscoverShelf: (
      scopeKey: string | null,
      payload: { dateKey: string; seed: number; bookIds: string[]; updatedAt?: number },
    ) => void;
    setReadAlongFontSize: (fontSize: number) => void;
    setReadAlongFollowAlignment: (alignment: ReadAlongFollowAlignment) => void;
    setReadAlongWordHighlightCount: (count: ReadAlongWordHighlightCount) => void;
    setReadAlongWordHighlightStyle: (style: ReadAlongWordHighlightStyle) => void;
    setReadAlongEpubFontScale: (scale: number) => void;
    setReadAlongEpubTheme: (theme: EpubReaderTheme) => void;
    setReadAlongEpubFont: (font: EpubReaderFont) => void;
    setReadAlongEpubPageMargins: (margins: number) => void;
    setReadAlongEpubLineHeight: (lineHeight: number) => void;
    setReadAlongEpubPublisherStyles: (enabled: boolean) => void;
    setReadAlongEpubSentenceHighlightStyle: (style: EpubSentenceHighlightStyle) => void;
  };
};

const normalizeAccentOverride = (color: string | null | undefined, defaultColor: string) => {
  const normalizedColor = normalizeAccentHex(color);
  if (!normalizedColor || normalizedColor === defaultColor) return null;
  return normalizedColor;
};

export const settingsStore = createStore<SettingsState>()(
  persist(
    (set) => ({
      playbackRate: 1,
      playbackRateRangeMin: DEFAULT_PLAYBACK_RATE_RANGE_MIN,
      playbackRateRangeMax: DEFAULT_PLAYBACK_RATE_RANGE_MAX,
      pitchCorrectionQuality: "medium",
      seekBackwardSeconds: DEFAULT_SEEK_BACKWARD_SECONDS,
      seekForwardSeconds: DEFAULT_SEEK_FORWARD_SECONDS,
      defaultBookProgressTimeDisplay: "elapsed",
      useFolioBookDetails: false,
      useOpenFolioBookDetails: false,
      homePreviewSize: DEFAULT_HOME_PREVIEW_SIZE,
      homeShowTitles: true,
      downloadOnWifiOnly: false,
      autoCreateDarkAccent: false,
      lightAccentColorOverride: null,
      darkAccentColorOverride: null,
      progressLoggingEnabled: true,
      useTokenWithCoverImages: false,
      disableLockScreenSeek: true,
      remoteCommandMode: DEFAULT_REMOTE_COMMAND_MODE,
      showFavoriteBadgeOnCovers: true,
      showFinishedBadgeOnCovers: true,
      restoreLastBookOnStartup: true,
      openPlayerOnPlaybackStart: true,
      autoRewindEnabled: false,
      autoRewindRules: [],
      autoRewindLimitToChapter: true,
      homeShelvesByScope: {},
      discoverShelfByScope: {},
      readAlongFontSize: DEFAULT_READ_ALONG_FONT_SIZE,
      readAlongFollowAlignment: DEFAULT_READ_ALONG_FOLLOW_ALIGNMENT,
      readAlongWordHighlightCount: DEFAULT_READ_ALONG_WORD_HIGHLIGHT_COUNT,
      readAlongWordHighlightStyle: DEFAULT_READ_ALONG_WORD_HIGHLIGHT_STYLE,
      readAlongEpubFontScale: DEFAULT_EPUB_READING_PREFERENCES.fontScale,
      readAlongEpubTheme: DEFAULT_EPUB_READING_PREFERENCES.theme,
      readAlongEpubFont: DEFAULT_EPUB_READING_PREFERENCES.font,
      readAlongEpubPageMargins: DEFAULT_EPUB_READING_PREFERENCES.pageMargins,
      readAlongEpubLineHeight: DEFAULT_EPUB_READING_PREFERENCES.lineHeight,
      readAlongEpubPublisherStyles: DEFAULT_EPUB_READING_PREFERENCES.publisherStyles,
      readAlongEpubSentenceHighlightStyle: normalizeEpubSentenceHighlightStyle(undefined),
      actions: {
        setPlaybackRate: (playbackRate) => set({ playbackRate }),
        setPlaybackRateRangeMin: (playbackRateRangeMin) =>
          set((state) => {
            const normalizedRange = normalizePlaybackRateRange(
              playbackRateRangeMin,
              state.playbackRateRangeMax,
            );
            return {
              playbackRateRangeMin: normalizedRange.min,
              playbackRateRangeMax: normalizedRange.max,
            };
          }),
        setPlaybackRateRangeMax: (playbackRateRangeMax) =>
          set((state) => {
            const normalizedRange = normalizePlaybackRateRange(
              state.playbackRateRangeMin,
              playbackRateRangeMax,
            );
            return {
              playbackRateRangeMin: normalizedRange.min,
              playbackRateRangeMax: normalizedRange.max,
            };
          }),
        setPitchCorrectionQuality: (pitchCorrectionQuality) =>
          set({ pitchCorrectionQuality }),
        setSeekBackwardSeconds: (seekBackwardSeconds) =>
          set({ seekBackwardSeconds: clampSkipSeconds(seekBackwardSeconds) }),
        setSeekForwardSeconds: (seekForwardSeconds) =>
          set({ seekForwardSeconds: clampSkipSeconds(seekForwardSeconds) }),
        setSkipSeconds: (seconds) => {
          const clampedSeconds = clampSkipSeconds(seconds);
          set({
            seekBackwardSeconds: clampedSeconds,
            seekForwardSeconds: clampedSeconds,
          });
        },
        setUseFolioBookDetails: (useFolioBookDetails) => set({ useFolioBookDetails }),
        setBookDetailsLayout: (layout) =>
          set({
            useFolioBookDetails: layout !== "original",
            useOpenFolioBookDetails: layout === "open-folio",
          }),
        setDefaultBookProgressTimeDisplay: (defaultBookProgressTimeDisplay) =>
          set({ defaultBookProgressTimeDisplay }),
        setHomePreviewSize: (homePreviewSize) => set({ homePreviewSize }),
        setHomeShowTitles: (homeShowTitles) => set({ homeShowTitles }),
        setDownloadOnWifiOnly: (downloadOnWifiOnly) => set({ downloadOnWifiOnly }),
        setAutoCreateDarkAccent: (autoCreateDarkAccent) => set({ autoCreateDarkAccent }),
        setLightAccentColorOverride: (lightAccentColorOverride) =>
          set({
            lightAccentColorOverride: normalizeAccentOverride(
              lightAccentColorOverride,
              DEFAULT_LIGHT_ACCENT_COLOR,
            ),
          }),
        resetLightAccentColorOverride: () => set({ lightAccentColorOverride: null }),
        setDarkAccentColorOverride: (darkAccentColorOverride) =>
          set({
            darkAccentColorOverride: normalizeAccentOverride(
              darkAccentColorOverride,
              DEFAULT_DARK_ACCENT_COLOR,
            ),
          }),
        resetDarkAccentColorOverride: () => set({ darkAccentColorOverride: null }),
        setProgressLoggingEnabled: (progressLoggingEnabled) =>
          set({ progressLoggingEnabled }),
        setUseTokenWithCoverImages: (useTokenWithCoverImages) =>
          set({ useTokenWithCoverImages }),
        setDisableLockScreenSeek: (disableLockScreenSeek) =>
          set({ disableLockScreenSeek }),
        setRemoteCommandMode: (remoteCommandMode) => set({ remoteCommandMode }),
        setShowFavoriteBadgeOnCovers: (showFavoriteBadgeOnCovers) =>
          set({ showFavoriteBadgeOnCovers }),
        setShowFinishedBadgeOnCovers: (showFinishedBadgeOnCovers) =>
          set({ showFinishedBadgeOnCovers }),
        setRestoreLastBookOnStartup: (restoreLastBookOnStartup) =>
          set({ restoreLastBookOnStartup }),
        setOpenPlayerOnPlaybackStart: (openPlayerOnPlaybackStart) =>
          set({ openPlayerOnPlaybackStart }),
        setAutoRewindEnabled: (autoRewindEnabled) =>
          set((state) => {
            return {
              autoRewindEnabled,
              autoRewindRules:
                autoRewindEnabled && state.autoRewindRules.length === 0
                  ? DEFAULT_AUTO_REWIND_RULES
                  : state.autoRewindRules,
            };
          }),
        setAutoRewindRules: (autoRewindRules) =>
          set(() => {
            const normalizedRules = normalizeAutoRewindRules(autoRewindRules);
            return {
              autoRewindRules: normalizedRules,
              autoRewindEnabled: normalizedRules.length > 0,
            };
          }),
        sortAutoRewindRules: () =>
          set((state) => {
            const normalizedRules = normalizeAutoRewindRules(state.autoRewindRules);
            return {
              autoRewindRules: normalizedRules,
              autoRewindEnabled: normalizedRules.length > 0,
            };
          }),
        addAutoRewindRule: (rule) =>
          set((state) => {
            if (state.autoRewindRules.length >= MAX_AUTO_REWIND_RULES) return state;
            const existingThresholds = new Set(
              state.autoRewindRules.map((candidate) => candidate.thresholdMinutes),
            );
            const fallbackThreshold = [0, 5, 10, 15, 20, 30, 45, 60, 90, 120].find(
              (threshold) => !existingThresholds.has(threshold),
            );
            if (fallbackThreshold === undefined && !rule) return state;
            const normalizedRules = normalizeAutoRewindRules([
              ...state.autoRewindRules,
              normalizeAutoRewindRule(
                rule ?? {
                  thresholdMinutes: fallbackThreshold ?? 0,
                  rewindSeconds: 15,
                },
              ),
            ]);
            return {
              autoRewindEnabled: normalizedRules.length > 0,
              autoRewindRules: normalizedRules,
            };
          }),
        updateAutoRewindRule: (index, rule) =>
          set((state) => {
            if (index < 0 || index >= state.autoRewindRules.length) return state;
            const nextRules = [...state.autoRewindRules];
            nextRules[index] = normalizeAutoRewindRule(rule);
            return {
              autoRewindEnabled: nextRules.length > 0,
              autoRewindRules: nextRules,
            };
          }),
        removeAutoRewindRule: (index) =>
          set((state) => {
            if (index < 0 || index >= state.autoRewindRules.length) return state;
            const normalizedRules = normalizeAutoRewindRules(
              state.autoRewindRules.filter((_, ruleIndex) => ruleIndex !== index),
            );
            return {
              autoRewindEnabled: normalizedRules.length > 0 ? state.autoRewindEnabled : false,
              autoRewindRules: normalizedRules,
            };
          }),
        setAutoRewindLimitToChapter: (autoRewindLimitToChapter) =>
          set({ autoRewindLimitToChapter }),
        setHomeShelfVisibility: (scopeKey, shelfId, isVisible) => {
          const normalizedScopeKey = normalizeScopeKey(scopeKey);
          const normalizedShelfId = normalizeShelfId(shelfId);
          if (!normalizedScopeKey || !normalizedShelfId) return;

          set((state) => {
            const scopeSettings = resolveScopeSettings(
              state.homeShelvesByScope,
              normalizedScopeKey,
            );
            const currentShelfSettings =
              scopeSettings.shelfSettingsById[normalizedShelfId] ??
              defaultShelfSettingsForId(normalizedShelfId);
            if (currentShelfSettings.isVisible === isVisible) return state;

            return {
              ...state,
              homeShelvesByScope: {
                ...state.homeShelvesByScope,
                [normalizedScopeKey]: {
                  shelfOrder: scopeSettings.shelfOrder,
                  shelfSettingsById: {
                    ...scopeSettings.shelfSettingsById,
                    [normalizedShelfId]: {
                      ...currentShelfSettings,
                      isVisible,
                    },
                  },
                },
              },
            };
          });
        },
        setHomeShelfItemCount: (scopeKey, shelfId, homeItemCount) => {
          const normalizedScopeKey = normalizeScopeKey(scopeKey);
          const normalizedShelfId = normalizeShelfId(shelfId);
          if (!normalizedScopeKey || !normalizedShelfId) return;

          const clampedCount = clampHomeShelfItemCount(homeItemCount);

          set((state) => {
            const scopeSettings = resolveScopeSettings(
              state.homeShelvesByScope,
              normalizedScopeKey,
            );
            const currentShelfSettings =
              scopeSettings.shelfSettingsById[normalizedShelfId] ??
              defaultShelfSettingsForId(normalizedShelfId);
            if (currentShelfSettings.homeItemCount === clampedCount) return state;

            return {
              ...state,
              homeShelvesByScope: {
                ...state.homeShelvesByScope,
                [normalizedScopeKey]: {
                  shelfOrder: scopeSettings.shelfOrder,
                  shelfSettingsById: {
                    ...scopeSettings.shelfSettingsById,
                    [normalizedShelfId]: {
                      ...currentShelfSettings,
                      homeItemCount: clampedCount,
                    },
                  },
                },
              },
            };
          });
        },
        setHomeShelfOrder: (scopeKey, orderedShelfIds) => {
          const normalizedScopeKey = normalizeScopeKey(scopeKey);
          if (!normalizedScopeKey) return;

          const nextOrder = dedupeShelfOrder(orderedShelfIds);

          set((state) => {
            const scopeSettings = resolveScopeSettings(
              state.homeShelvesByScope,
              normalizedScopeKey,
            );
            const currentOrder = scopeSettings.shelfOrder;
            const unchanged =
              currentOrder.length === nextOrder.length &&
              currentOrder.every((id, index) => id === nextOrder[index]);
            if (unchanged) return state;

            return {
              ...state,
              homeShelvesByScope: {
                ...state.homeShelvesByScope,
                [normalizedScopeKey]: {
                  ...scopeSettings,
                  shelfOrder: nextOrder,
                },
              },
            };
          });
        },
        clearHomeShelf: (scopeKey, shelfId) => {
          const normalizedScopeKey = normalizeScopeKey(scopeKey);
          const normalizedShelfId = normalizeShelfId(shelfId);
          if (!normalizedScopeKey || !normalizedShelfId) return;

          set((state) => {
            const scopeSettings = resolveScopeSettings(
              state.homeShelvesByScope,
              normalizedScopeKey,
            );
            const hasSettings = Boolean(scopeSettings.shelfSettingsById[normalizedShelfId]);
            const hasOrder = scopeSettings.shelfOrder.includes(normalizedShelfId);
            if (!hasSettings && !hasOrder) return state;

            const { [normalizedShelfId]: _removedShelfSettings, ...remainingShelfSettings } =
              scopeSettings.shelfSettingsById;
            const remainingOrder = scopeSettings.shelfOrder.filter(
              (id) => id !== normalizedShelfId,
            );

            return {
              ...state,
              homeShelvesByScope: {
                ...state.homeShelvesByScope,
                [normalizedScopeKey]: {
                  shelfOrder: remainingOrder,
                  shelfSettingsById: remainingShelfSettings,
                },
              },
            };
          });
        },
        setDailyDiscoverShelf: (scopeKey, payload) => {
          const normalizedScopeKey = normalizeScopeKey(scopeKey);
          const normalizedDateKey = payload.dateKey.trim();
          if (!normalizedScopeKey || !normalizedDateKey) return;

          const dedupedBookIds = dedupeShelfOrder(payload.bookIds);
          const updatedAt = Math.max(0, Math.floor(payload.updatedAt ?? Date.now()));

          set((state) => {
            const existing = state.discoverShelfByScope[normalizedScopeKey];
            const unchanged =
              existing?.dateKey === normalizedDateKey &&
              existing?.seed === payload.seed &&
              existing?.updatedAt === updatedAt &&
              existing?.bookIds.length === dedupedBookIds.length &&
              existing.bookIds.every((bookId, index) => bookId === dedupedBookIds[index]);

            if (unchanged) return state;

            return {
              ...state,
              discoverShelfByScope: {
                ...state.discoverShelfByScope,
                [normalizedScopeKey]: {
                  dateKey: normalizedDateKey,
                  seed: payload.seed,
                  bookIds: dedupedBookIds,
                  updatedAt,
                },
              },
            };
          });
        },
        setReadAlongFontSize: (fontSize) =>
          set({ readAlongFontSize: clampReadAlongFontSize(fontSize) }),
        setReadAlongFollowAlignment: (alignment) =>
          set({ readAlongFollowAlignment: normalizeReadAlongFollowAlignment(alignment) }),
        setReadAlongWordHighlightCount: (count) =>
          set({ readAlongWordHighlightCount: normalizeReadAlongWordHighlightCount(count) }),
        setReadAlongWordHighlightStyle: (style) =>
          set({ readAlongWordHighlightStyle: normalizeReadAlongWordHighlightStyle(style) }),
        setReadAlongEpubFontScale: (scale) =>
          set({ readAlongEpubFontScale: clampEpubFontScale(scale) }),
        setReadAlongEpubTheme: (theme) =>
          set({ readAlongEpubTheme: normalizeEpubReaderTheme(theme) }),
        setReadAlongEpubFont: (font) => set({ readAlongEpubFont: normalizeEpubReaderFont(font) }),
        setReadAlongEpubPageMargins: (margins) =>
          set({ readAlongEpubPageMargins: clampEpubPageMargins(margins) }),
        setReadAlongEpubLineHeight: (lineHeight) =>
          set({ readAlongEpubLineHeight: clampEpubLineHeight(lineHeight) }),
        setReadAlongEpubPublisherStyles: (readAlongEpubPublisherStyles) =>
          set({ readAlongEpubPublisherStyles }),
        setReadAlongEpubSentenceHighlightStyle: (style) =>
          set({
            readAlongEpubSentenceHighlightStyle: normalizeEpubSentenceHighlightStyle(style),
          }),
      },
    }),
    {
      name: "settings-store",
      storage: createJSONStorage(() => mmkvStorage),
      partialize: (state) => ({
        playbackRate: state.playbackRate,
        playbackRateRangeMin: state.playbackRateRangeMin,
        playbackRateRangeMax: state.playbackRateRangeMax,
        pitchCorrectionQuality: state.pitchCorrectionQuality,
        seekBackwardSeconds: state.seekBackwardSeconds,
        seekForwardSeconds: state.seekForwardSeconds,
        defaultBookProgressTimeDisplay: state.defaultBookProgressTimeDisplay,
        useFolioBookDetails: state.useFolioBookDetails,
        useOpenFolioBookDetails: state.useOpenFolioBookDetails,
        homePreviewSize: state.homePreviewSize,
        homeShowTitles: state.homeShowTitles,
        downloadOnWifiOnly: state.downloadOnWifiOnly,
        autoCreateDarkAccent: state.autoCreateDarkAccent,
        lightAccentColorOverride: state.lightAccentColorOverride,
        darkAccentColorOverride: state.darkAccentColorOverride,
        progressLoggingEnabled: state.progressLoggingEnabled,
        useTokenWithCoverImages: state.useTokenWithCoverImages,
        disableLockScreenSeek: state.disableLockScreenSeek,
        remoteCommandMode: state.remoteCommandMode,
        restoreLastBookOnStartup: state.restoreLastBookOnStartup,
        openPlayerOnPlaybackStart: state.openPlayerOnPlaybackStart,
        autoRewindEnabled: state.autoRewindEnabled,
        autoRewindRules: state.autoRewindRules,
        autoRewindLimitToChapter: state.autoRewindLimitToChapter,
        homeShelvesByScope: state.homeShelvesByScope,
        discoverShelfByScope: state.discoverShelfByScope,
        readAlongFontSize: state.readAlongFontSize,
        readAlongFollowAlignment: state.readAlongFollowAlignment,
        readAlongWordHighlightCount: state.readAlongWordHighlightCount,
        readAlongWordHighlightStyle: state.readAlongWordHighlightStyle,
        readAlongEpubFontScale: state.readAlongEpubFontScale,
        readAlongEpubTheme: state.readAlongEpubTheme,
        readAlongEpubFont: state.readAlongEpubFont,
        readAlongEpubPageMargins: state.readAlongEpubPageMargins,
        readAlongEpubLineHeight: state.readAlongEpubLineHeight,
        readAlongEpubPublisherStyles: state.readAlongEpubPublisherStyles,
        readAlongEpubSentenceHighlightStyle: state.readAlongEpubSentenceHighlightStyle,
      }),
      version: 19,
      migrate: (persistedState, version) => {
        const state = (persistedState as Partial<SettingsState> | undefined) ?? undefined;

        if (!state) {
          return {
            playbackRate: 1,
            playbackRateRangeMin: DEFAULT_PLAYBACK_RATE_RANGE_MIN,
            playbackRateRangeMax: DEFAULT_PLAYBACK_RATE_RANGE_MAX,
            pitchCorrectionQuality: "medium",
            seekBackwardSeconds: DEFAULT_SEEK_BACKWARD_SECONDS,
            seekForwardSeconds: DEFAULT_SEEK_FORWARD_SECONDS,
            defaultBookProgressTimeDisplay: "elapsed",
            homePreviewSize: DEFAULT_HOME_PREVIEW_SIZE,
            homeShowTitles: true,
            autoCreateDarkAccent: false,
            lightAccentColorOverride: null,
            darkAccentColorOverride: null,
            progressLoggingEnabled: true,
            useTokenWithCoverImages: false,
            disableLockScreenSeek: true,
            remoteCommandMode: DEFAULT_REMOTE_COMMAND_MODE,
            restoreLastBookOnStartup: true,
            openPlayerOnPlaybackStart: true,
            autoRewindEnabled: false,
            autoRewindRules: [],
            autoRewindLimitToChapter: true,
            homeShelvesByScope: EMPTY_HOME_SHELVES_BY_SCOPE,
            discoverShelfByScope: {},
            readAlongFontSize: DEFAULT_READ_ALONG_FONT_SIZE,
            readAlongFollowAlignment: DEFAULT_READ_ALONG_FOLLOW_ALIGNMENT,
            readAlongWordHighlightCount: DEFAULT_READ_ALONG_WORD_HIGHLIGHT_COUNT,
            readAlongWordHighlightStyle: DEFAULT_READ_ALONG_WORD_HIGHLIGHT_STYLE,
            readAlongEpubFontScale: DEFAULT_EPUB_READING_PREFERENCES.fontScale,
            readAlongEpubTheme: DEFAULT_EPUB_READING_PREFERENCES.theme,
            readAlongEpubFont: DEFAULT_EPUB_READING_PREFERENCES.font,
            readAlongEpubPageMargins: DEFAULT_EPUB_READING_PREFERENCES.pageMargins,
            readAlongEpubLineHeight: DEFAULT_EPUB_READING_PREFERENCES.lineHeight,
            readAlongEpubPublisherStyles: DEFAULT_EPUB_READING_PREFERENCES.publisherStyles,
            readAlongEpubSentenceHighlightStyle:
              normalizeEpubSentenceHighlightStyle(undefined),
          };
        }

        const playbackRateRange = normalizePlaybackRateRange(
          version >= 16
            ? state.playbackRateRangeMin ?? DEFAULT_PLAYBACK_RATE_RANGE_MIN
            : DEFAULT_PLAYBACK_RATE_RANGE_MIN,
          version >= 16
            ? state.playbackRateRangeMax ?? DEFAULT_PLAYBACK_RATE_RANGE_MAX
            : DEFAULT_PLAYBACK_RATE_RANGE_MAX,
        );

        return {
          playbackRate: state.playbackRate ?? 1,
          playbackRateRangeMin: playbackRateRange.min,
          playbackRateRangeMax: playbackRateRange.max,
          pitchCorrectionQuality: state.pitchCorrectionQuality ?? "medium",
          seekBackwardSeconds:
            version >= 5
              ? clampSkipSeconds(
                  state.seekBackwardSeconds ?? DEFAULT_SEEK_BACKWARD_SECONDS,
                )
              : DEFAULT_SEEK_BACKWARD_SECONDS,
          seekForwardSeconds:
            version >= 5
              ? clampSkipSeconds(state.seekForwardSeconds ?? DEFAULT_SEEK_FORWARD_SECONDS)
              : DEFAULT_SEEK_FORWARD_SECONDS,
          defaultBookProgressTimeDisplay:
            version >= 4
              ? state.defaultBookProgressTimeDisplay ?? "elapsed"
              : "elapsed",
          homePreviewSize:
            version >= 7
              ? state.homePreviewSize ?? DEFAULT_HOME_PREVIEW_SIZE
              : DEFAULT_HOME_PREVIEW_SIZE,
          homeShowTitles:
            version >= 17
              ? state.homeShowTitles ?? true
              : true,
          autoCreateDarkAccent:
            version >= 9
              ? state.autoCreateDarkAccent ?? false
              : false,
          lightAccentColorOverride:
            version >= 8
              ? normalizeAccentOverride(
                  state.lightAccentColorOverride ?? null,
                  DEFAULT_LIGHT_ACCENT_COLOR,
                )
              : null,
          darkAccentColorOverride:
            version >= 8
              ? normalizeAccentOverride(
                  state.darkAccentColorOverride ?? null,
                  DEFAULT_DARK_ACCENT_COLOR,
                )
              : null,
          progressLoggingEnabled:
            version >= 10
              ? state.progressLoggingEnabled ?? true
              : true,
          useTokenWithCoverImages:
            version >= 6
              ? state.useTokenWithCoverImages ?? false
              : false,
          disableLockScreenSeek:
            version >= 12
              ? state.disableLockScreenSeek ?? true
              : true,
          remoteCommandMode:
            version >= 13
              ? state.remoteCommandMode ?? DEFAULT_REMOTE_COMMAND_MODE
              : DEFAULT_REMOTE_COMMAND_MODE,
          restoreLastBookOnStartup:
            version >= 14
              ? state.restoreLastBookOnStartup ?? true
              : true,
          openPlayerOnPlaybackStart:
            version >= 18
              ? state.openPlayerOnPlaybackStart ?? true
              : true,
          autoRewindEnabled:
            version >= 15
              ? state.autoRewindEnabled ?? false
              : false,
          autoRewindRules:
            version >= 15
              ? normalizeAutoRewindRules(state.autoRewindRules)
              : [],
          autoRewindLimitToChapter:
            version >= 15
              ? state.autoRewindLimitToChapter ?? true
              : true,
          homeShelvesByScope:
            version >= 11
              ? state.homeShelvesByScope ?? EMPTY_HOME_SHELVES_BY_SCOPE
              : EMPTY_HOME_SHELVES_BY_SCOPE,
          discoverShelfByScope:
            version >= 11
              ? state.discoverShelfByScope ?? {}
              : {},
          readAlongFontSize:
            version >= 19
              ? clampReadAlongFontSize(
                  state.readAlongFontSize ?? DEFAULT_READ_ALONG_FONT_SIZE,
                )
              : DEFAULT_READ_ALONG_FONT_SIZE,
          // Added after version 19 without a bump; older blobs normalize to Top.
          readAlongFollowAlignment: normalizeReadAlongFollowAlignment(
            state.readAlongFollowAlignment,
          ),
          readAlongWordHighlightCount: normalizeReadAlongWordHighlightCount(
            state.readAlongWordHighlightCount,
          ),
          // Added after version 19 without a bump: absent on every older blob,
          // and the normalizer turns that absence into the default.
          readAlongWordHighlightStyle: normalizeReadAlongWordHighlightStyle(
            state.readAlongWordHighlightStyle,
          ),
          // Same treatment as `readAlongWordHighlightStyle` above: added without a
          // version bump, because every one of these is absent on an older blob
          // and its normalizer turns that absence into the default.
          readAlongEpubFontScale: clampEpubFontScale(
            state.readAlongEpubFontScale ?? DEFAULT_EPUB_READING_PREFERENCES.fontScale,
          ),
          readAlongEpubTheme: normalizeEpubReaderTheme(state.readAlongEpubTheme),
          readAlongEpubFont: normalizeEpubReaderFont(state.readAlongEpubFont),
          readAlongEpubPageMargins: clampEpubPageMargins(
            state.readAlongEpubPageMargins ?? DEFAULT_EPUB_READING_PREFERENCES.pageMargins,
          ),
          readAlongEpubLineHeight: clampEpubLineHeight(
            state.readAlongEpubLineHeight ?? DEFAULT_EPUB_READING_PREFERENCES.lineHeight,
          ),
          readAlongEpubPublisherStyles:
            state.readAlongEpubPublisherStyles ??
            DEFAULT_EPUB_READING_PREFERENCES.publisherStyles,
          readAlongEpubSentenceHighlightStyle: normalizeEpubSentenceHighlightStyle(
            state.readAlongEpubSentenceHighlightStyle,
          ),
        };
      },
    }
  )
);

export const useSettingsStore = <T,>(selector: (state: SettingsState) => T) =>
  useStore(settingsStore, selector);

export const useSettingsActions = () =>
  useSettingsStore((state) => state.actions);

export const selectHomeShelfSettings = (
  state: SettingsState,
  scopeKey: string | null,
  shelfId: string,
): HomeShelfSettings => {
  const normalizedScopeKey = normalizeScopeKey(scopeKey);
  const normalizedShelfId = normalizeShelfId(shelfId);
  if (!normalizedScopeKey || !normalizedShelfId) return DEFAULT_HOME_SHELF_SETTINGS;

  return (
    state.homeShelvesByScope[normalizedScopeKey]?.shelfSettingsById[normalizedShelfId] ??
    defaultShelfSettingsForId(normalizedShelfId)
  );
};

export const selectHomeShelfOrder = (state: SettingsState, scopeKey: string | null) => {
  const normalizedScopeKey = normalizeScopeKey(scopeKey);
  if (!normalizedScopeKey) return EMPTY_SCOPE_SETTINGS.shelfOrder;
  return state.homeShelvesByScope[normalizedScopeKey]?.shelfOrder ?? EMPTY_SCOPE_SETTINGS.shelfOrder;
};
