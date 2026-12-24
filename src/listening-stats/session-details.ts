import type { ListeningSessionRow } from "@/data/sqlite/listening-sessions-repository";
import { MAX_PLAUSIBLE_SPEED, sessionListeningSeconds, sessionSpeed } from "./listening-stats";

export type SessionChapter = { start: number; end: number; title?: string | null };

export type SessionDetails = {
  startSeconds: number;
  endSeconds: number;
  /** "Ch. 8", "Ch. 8 to Ch. 9" or chapter titles; null when the book has no chapters. */
  chapters: string | null;
  endedAt: number;
  /** How far the book moved; null when the session skipped around. */
  coveredSeconds: number | null;
  /** 0 to 1. */
  coveredFraction: number | null;
  speed: number | null;
  playedFrom: string | null;
};

/** Audiobookshelf's PlayMethod values. */
const PLAYED_FROM: Record<number, string> = {
  0: "Streamed",
  1: "Streamed",
  2: "Streamed, converted by server",
  3: "Downloaded",
};

/**
 * Uses the number in the title, not the place in the list: with opening credits first, the
 * chapter titled "Chapter 1" is the second entry.
 */
const chapterName = (chapter: SessionChapter, index: number) => {
  const title = chapter.title?.trim();
  if (!title) return `Ch. ${index + 1}`;
  const number = /^(?:(?:chapter|ch\.?)\s*)?(\d+)$/i.exec(title)?.[1];
  return number ? `Ch. ${Number(number)}` : title;
};

const chapterIndexAt = (chapters: readonly SessionChapter[], seconds: number) => {
  let found = 0;
  chapters.forEach((chapter, index) => {
    if (chapter.start <= seconds) found = index;
  });
  return found;
};

const describeChapters = (
  chapters: readonly SessionChapter[],
  startSeconds: number,
  endSeconds: number,
) => {
  if (chapters.length === 0) return null;
  const from = chapterIndexAt(chapters, startSeconds);
  // Stopping exactly where a chapter ends is still that chapter, not the next one.
  const to = chapterIndexAt(
    chapters,
    endSeconds > startSeconds ? Math.max(startSeconds, endSeconds - 1) : endSeconds,
  );
  const fromName = chapterName(chapters[from], from);
  return from === to ? fromName : `${fromName} to ${chapterName(chapters[to], to)}`;
};

/**
 * What one session row shows. The server keeps only where a session started and where it was
 * last, so a skip can only be noticed when it makes the distance impossible for the time spent.
 */
export const describeSession = (
  session: ListeningSessionRow,
  chapters: readonly SessionChapter[],
): SessionDetails => {
  const { startTimeSeconds: startSeconds, currentTimeSeconds: endSeconds } = session;
  const moved = endSeconds - startSeconds;
  const isPlausible =
    moved > 0 && moved <= sessionListeningSeconds(session) * MAX_PLAUSIBLE_SPEED;
  return {
    startSeconds,
    endSeconds,
    chapters: describeChapters(
      [...chapters].sort((a, b) => a.start - b.start),
      startSeconds,
      endSeconds,
    ),
    endedAt: Math.max(session.startedAt, session.updatedAt),
    coveredSeconds: isPlausible ? moved : null,
    coveredFraction:
      isPlausible && session.durationSeconds > 0
        ? Math.min(1, moved / session.durationSeconds)
        : null,
    speed: sessionSpeed(session),
    playedFrom: session.playMethod === null ? null : (PLAYED_FROM[session.playMethod] ?? null),
  };
};
