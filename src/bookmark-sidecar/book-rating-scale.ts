import type { JournalRating, RatingScale } from "./journal-format";

/** LAABS Audio rates books 1–5 whole stars. */
export const BOOK_RATING_SCALE: RatingScale = "5-star";
export const BOOK_RATING_MAX = 5;

/**
 * A stored rating as whole stars 1–5, or null when unrated or cleared.
 * Values written on another scale are converted: `10-star` and unlabelled
 * values above 5 are halved, and halves round up.
 */
export const bookRatingStars = (rating: JournalRating | null | undefined): number | null => {
  const value = rating?.value;
  if (value === null || value === undefined || !Number.isFinite(value) || value <= 0) return null;
  const onTen = rating?.scale === "10-star" || (!rating?.scale && value > BOOK_RATING_MAX);
  const stars = Math.ceil(onTen ? value / 2 : value);
  return Math.min(BOOK_RATING_MAX, Math.max(1, stars));
};
