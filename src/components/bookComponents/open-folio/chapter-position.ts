import type { Chapter } from "@/types/absTypes";

export type ChapterPosition = {
  eyebrow: string;
  title: string;
  /** Only while the listener is inside a chapter. */
  current: { fraction: number; remainingSeconds: number } | null;
};

/** What the chapter line says: the chapter being heard, or what the book holds. */
export const resolveChapterPosition = ({
  chapters,
  progressSeconds,
  isInProgress,
}: {
  chapters: readonly Pick<Chapter, "start" | "end" | "title">[];
  progressSeconds: number;
  isInProgress: boolean;
}): ChapterPosition => {
  const count = chapters.length;
  const index = isInProgress
    ? chapters.findIndex(({ start, end }) => start <= progressSeconds && progressSeconds < end)
    : -1;

  if (index < 0) {
    return {
      eyebrow: count ? `${count} ${count === 1 ? "chapter" : "chapters"}` : "Contents",
      title: "Browse chapters",
      current: null,
    };
  }

  const { start, end, title } = chapters[index];
  const position = `${index + 1} of ${count}`;
  const trimmedTitle = title?.trim();
  return {
    // Prologues shift the numbering, so "Chapter 7 of 35" over "Chapter 6" would look like a mistake.
    eyebrow:
      count === 1
        ? "Now listening"
        : `${/^chapter\b/i.test(trimmedTitle ?? "") ? "Part" : "Chapter"} ${position}`,
    title: trimmedTitle || `Chapter ${index + 1}`,
    current: {
      fraction: (progressSeconds - start) / (end - start),
      remainingSeconds: end - progressSeconds,
    },
  };
};
