/** Allows for the fractions of a point that text layout leaves behind. */
const ROUNDING = 0.5;

/** The height that ends on the last line fitting in `limit`, or `limit` when no line fits. */
export const resolveWholeLinesHeight = (lineBottoms: number[], limit: number) => {
  const fitting = lineBottoms.filter((bottom) => bottom <= limit + ROUNDING);
  return fitting.length ? Math.min(limit, Math.max(...fitting)) : limit;
};
