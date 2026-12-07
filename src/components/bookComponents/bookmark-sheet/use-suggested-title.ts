import {
  findChapterAt,
  resolveDefaultBookmarkTitle,
  type BookmarkSheetKind,
} from "@/bookmarks/bookmark-sheet-model";
import { deriveClipTextForRange } from "@/transcription";
import { useCallback, useEffect, useRef, useState } from "react";

/** How much transcript after the start the suggestion reads. */
const SUGGESTION_TEXT_SECONDS = 12;

export type SheetChapter = { startSeconds: number; endSeconds: number; title: string };

/**
 * The Bookmark Sheet's suggested title: the opening words when a transcript covers the
 * start, else "{Chapter} · {time}". It follows the start until the listener types a
 * title of their own; after that it never overwrites theirs. A late suggestion (the
 * transcript lookup is async) is dropped if a newer one or a typed title beat it.
 */
export const useSuggestedTitle = ({
  libraryItemId,
  chapters,
  suggestOnOpen,
  openingStart,
  setTitle,
}: {
  libraryItemId: string | undefined;
  chapters: readonly SheetChapter[];
  /** A new draft opens with a suggestion (and re-suggests once chapters arrive). */
  suggestOnOpen: boolean;
  openingStart: { startSeconds: number; kind: BookmarkSheetKind };
  setTitle: (title: string) => void;
}) => {
  const [isSuggested, setIsSuggested] = useState(suggestOnOpen);
  const isSuggestedRef = useRef(isSuggested);
  isSuggestedRef.current = isSuggested;
  const requestRef = useRef(0);
  const chaptersRef = useRef(chapters);
  chaptersRef.current = chapters;

  const refresh = useCallback(
    async (startSeconds: number, kind: BookmarkSheetKind) => {
      if (!isSuggestedRef.current || !libraryItemId) return;
      const request = ++requestRef.current;
      const chapterTitle = findChapterAt(chaptersRef.current, startSeconds)?.title ?? null;
      let transcriptText: string | null = null;
      try {
        const derived = await deriveClipTextForRange({
          libraryItemId,
          startSeconds,
          endSeconds: startSeconds + SUGGESTION_TEXT_SECONDS,
        });
        if (derived.covered) transcriptText = derived.text;
      } catch {
        transcriptText = null;
      }
      if (request !== requestRef.current || !isSuggestedRef.current) return;
      setTitle(resolveDefaultBookmarkTitle({ transcriptText, chapterTitle, startSeconds, kind }));
    },
    [libraryItemId, setTitle],
  );

  const chapterCount = chapters.length;
  useEffect(() => {
    if (!suggestOnOpen) return;
    void refresh(openingStart.startSeconds, openingStart.kind);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [suggestOnOpen, chapterCount]);

  /** The listener typed: their title wins from now on. */
  const setUserTitle = useCallback(
    (value: string) => {
      requestRef.current += 1;
      setIsSuggested(false);
      setTitle(value);
    },
    [setTitle],
  );

  /** A saved title was restored (Revert): stop suggesting. */
  const keepCurrentTitle = useCallback(() => {
    requestRef.current += 1;
    setIsSuggested(false);
  }, []);

  return { isSuggested, refresh, setUserTitle, keepCurrentTitle };
};
