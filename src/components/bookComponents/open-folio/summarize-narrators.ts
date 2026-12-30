/** Full-cast books can list a dozen narrators; Book Info has them all. */
export const summarizeNarrators = (narrators: string) => {
  const names = narrators
    .split(",")
    .map((name) => name.trim())
    .filter(Boolean);
  return names.length <= 2 ? names.join(", ") : `${names[0]} and ${names.length - 1} more`;
};

/** About what fits on one line at the credits' size. */
const ONE_LINE_LENGTH = 46;

/** Narrator and length on one line, or cleanly split over two, never with a dot left hanging. */
export const formatCredits = (narrators: string | null, duration: string | null) => {
  const summary = narrators ? summarizeNarrators(narrators) : "";
  const parts = [summary && `Read by ${summary}`, duration].filter(Boolean);
  const line = parts.join("  ·  ");
  return line.length > ONE_LINE_LENGTH ? parts.join("\n") : line;
};
