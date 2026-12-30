/** Endings that belong to the name before them: "Martin Luther King, Jr." is one author. */
const NAME_SUFFIX_PATTERN = /^(jr|sr|ii|iii|iv|ph\.?\s?d|m\.?d|esq)\.?$/i;

/**
 * The separate authors in a book's author text. Audiobookshelf joins co-authors with ", ", so
 * each name returned can be found again in that text by the author search filter.
 */
export const splitAuthorNames = (author: string | null | undefined): string[] => {
  const names: string[] = [];
  for (const part of (author ?? "").split(",")) {
    const name = part.trim();
    if (!name) continue;
    if (names.length > 0 && NAME_SUFFIX_PATTERN.test(name)) {
      names[names.length - 1] += `, ${name}`;
    } else {
      names.push(name);
    }
  }
  return [...new Set(names)];
};
