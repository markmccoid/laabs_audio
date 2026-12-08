import { usePlaybackStore } from "@/player";
import type { LocalBookmarkRecord } from "@/store/device-books-store";
import { DEFAULT_CREATE_CLIP_DURATION_SECONDS } from "@/bookmarks/bookmark-draft";
import { resolvePointSeedSeconds } from "@/bookmarks/bookmark-sheet-model";
import { useLocalSearchParams } from "expo-router";
import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import {
  clampSeconds,
  MAX_CLIP_DURATION_SECONDS,
  MIN_CLIP_DURATION_SECONDS,
} from "./clip-timing";

type BookmarkDraftKind = "point" | "clip";

type BookmarkDraftState = {
  kind: BookmarkDraftKind;
  sourceBookmarkId?: string | null;
  sourceBookmarkKind?: BookmarkDraftKind | null;
  libraryItemId?: string;
  title: string;
  localNote: string;
  positionSeconds: number;
  clipEndSeconds: number | null;
  createdAt?: number;
  /** The Listening Position when the sheet opened; seeds Point → Clip. */
  anchorSeconds?: number;
};

/**
 * The draft behind a bookmark editor. Books provide it with
 * `BookmarkSheetDraftProvider` (the two-detent Bookmark Sheet, add and detail alike);
 * episodes adapt their own draft through `BookmarkDraftAdapterProvider` for the shared
 * `BookmarkClipEditor`.
 */
export type BookmarkDraftContextValue = BookmarkDraftState & {
  /** Episode adapter only (`BookmarkClipEditor`); the Bookmark Sheet ignores it. */
  targetEpisodeId?: string | null;
  /** Episode adapter only (`BookmarkClipEditor`); the Bookmark Sheet ignores it. */
  mediaDurationSeconds?: number;
  setTitle: (title: string) => void;
  setLocalNote: (localNote: string) => void;
  setPointPosition: (positionSeconds: number) => void;
  setClipRange: (startSeconds: number, endSeconds: number) => void;
  /**
   * Legacy Point → Clip seed (fixed 30s forward), used only by `BookmarkClipEditor`.
   * The Bookmark Sheet seeds with `resolveClipSeedFromPoint` instead.
   */
  convertToClipDraft: (options?: { durationSeconds?: number; bookDurationSeconds?: number }) => void;
  removeClip: () => void;
  seedFromBookmark: (bookmark: LocalBookmarkRecord) => void;
};

export type BookmarkSheetDraft = BookmarkDraftContextValue;

const BookmarkDraftContext = createContext<BookmarkDraftContextValue | null>(null);

export const BookmarkDraftAdapterProvider = ({
  value,
  children,
}: {
  value: BookmarkDraftContextValue;
  children: ReactNode;
}) => <BookmarkDraftContext.Provider value={value}>{children}</BookmarkDraftContext.Provider>;

const resolveParam = (value: string | string[] | undefined) =>
  Array.isArray(value) ? value[0] : value;

export {
  DEFAULT_CREATE_CLIP_DURATION_SECONDS,
  formatBookmarkDraftDuration,
  formatBookmarkDraftTime,
} from "@/bookmarks/bookmark-draft";

const resolveSecondsParam = (value: string | string[] | undefined) => {
  const raw = resolveParam(value);
  if (raw === undefined) return null;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? Math.max(0, Math.round(parsed)) : null;
};

/**
 * The book draft for the Bookmark Sheet, for a new bookmark and a saved one alike
 * (detail seeds it from the record). Named "Add" for history; prefer the
 * `BookmarkSheetDraftProvider` / `useBookmarkSheetDraft` names.
 */
export const BookAddBookmarkDraftProvider = ({ children }: { children: ReactNode }) => {
  const playbackLibraryItemId = usePlaybackStore((state) => state.libraryItemId);
  const playbackPositionMs = usePlaybackStore((state) => state.positionMs);
  const {
    libraryItemId: libraryItemIdParam,
    clipStartSeconds: clipStartSecondsParam,
    clipEndSeconds: clipEndSecondsParam,
  } = useLocalSearchParams<{
    libraryItemId?: string | string[];
    clipStartSeconds?: string | string[];
    clipEndSeconds?: string | string[];
  }>();
  const libraryItemId = resolveParam(libraryItemIdParam) ?? playbackLibraryItemId ?? undefined;
  const [draft, setDraft] = useState<BookmarkDraftState>(() => {
    // Read-Along hands over an already-derived Clip Range (ADR 0035). Both bounds
    // must be present and ordered, or the draft falls back to a Point Bookmark at
    // the Listening Position — a half-supplied range is a caller bug, not a clip.
    const seededStartSeconds = resolveSecondsParam(clipStartSecondsParam);
    const seededEndSeconds = resolveSecondsParam(clipEndSecondsParam);
    const hasSeededClip =
      seededStartSeconds !== null &&
      seededEndSeconds !== null &&
      seededEndSeconds - seededStartSeconds >= MIN_CLIP_DURATION_SECONDS;

    return {
      kind: hasSeededClip ? "clip" : "point",
      sourceBookmarkId: null,
      sourceBookmarkKind: null,
      libraryItemId,
      title: "",
      localNote: "",
      // A fresh pin lands a few seconds back: people bookmark what they just heard.
      positionSeconds: hasSeededClip
        ? seededStartSeconds
        : resolvePointSeedSeconds(playbackPositionMs / 1000),
      clipEndSeconds: hasSeededClip ? seededEndSeconds : null,
      createdAt: Date.now(),
      anchorSeconds: hasSeededClip
        ? seededEndSeconds
        : Math.max(0, Math.round(playbackPositionMs / 1000)),
    };
  });

  const value = useMemo<BookmarkDraftContextValue>(
    () => ({
      ...draft,
      libraryItemId: draft.libraryItemId ?? libraryItemId,
      setTitle: (title) => {
        setDraft((current) => ({ ...current, title }));
      },
      setLocalNote: (localNote) => {
        setDraft((current) => ({ ...current, localNote }));
      },
      setPointPosition: (positionSeconds) => {
        setDraft((current) => ({
          ...current,
          positionSeconds: Math.max(0, Math.round(positionSeconds)),
        }));
      },
      setClipRange: (startSeconds, endSeconds) => {
        const normalizedStartSeconds = Math.max(0, Math.round(startSeconds));
        const normalizedEndSeconds = Math.max(
          normalizedStartSeconds + MIN_CLIP_DURATION_SECONDS,
          Math.round(endSeconds),
        );
        setDraft((current) => ({
          ...current,
          kind: "clip",
          positionSeconds: normalizedStartSeconds,
          clipEndSeconds: normalizedEndSeconds,
        }));
      },
      convertToClipDraft: (options) => {
        setDraft((current) => {
          if (current.kind === "clip" && current.clipEndSeconds !== null) return current;
          const bookDurationSeconds = options?.bookDurationSeconds;
          const maxDurationForStart =
            bookDurationSeconds && bookDurationSeconds > current.positionSeconds
              ? Math.max(
                  MIN_CLIP_DURATION_SECONDS,
                  Math.min(MAX_CLIP_DURATION_SECONDS, bookDurationSeconds - current.positionSeconds),
                )
              : MAX_CLIP_DURATION_SECONDS;
          const durationSeconds = clampSeconds(
            options?.durationSeconds ?? DEFAULT_CREATE_CLIP_DURATION_SECONDS,
            MIN_CLIP_DURATION_SECONDS,
            maxDurationForStart,
          );
          return {
            ...current,
            kind: "clip",
            clipEndSeconds: current.positionSeconds + durationSeconds,
          };
        });
      },
      removeClip: () => {
        setDraft((current) => ({
          ...current,
          kind: "point",
          clipEndSeconds: null,
        }));
      },
      seedFromBookmark: (bookmark) => {
        setDraft({
          kind: bookmark.kind,
          sourceBookmarkId: bookmark.id,
          sourceBookmarkKind: bookmark.kind,
          libraryItemId: bookmark.libraryItemId,
          title: bookmark.title,
          localNote: bookmark.note ?? "",
          positionSeconds: bookmark.startTimeSeconds,
          clipEndSeconds: bookmark.kind === "clip" ? (bookmark.endTimeSeconds ?? null) : null,
          createdAt: bookmark.createdAt,
        });
      },
    }),
    [draft, libraryItemId],
  );

  return <BookmarkDraftContext.Provider value={value}>{children}</BookmarkDraftContext.Provider>;
};

export const useBookAddBookmarkDraft = () => {
  const context = useContext(BookmarkDraftContext);
  if (!context) {
    throw new Error("useBookAddBookmarkDraft must be used within BookAddBookmarkDraftProvider");
  }
  return context;
};

export const BookmarkSheetDraftProvider = BookAddBookmarkDraftProvider;
export const useBookmarkSheetDraft = useBookAddBookmarkDraft;
