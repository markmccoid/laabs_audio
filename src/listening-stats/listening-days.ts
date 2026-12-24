/** Calendar-day helpers in the phone's timezone. Days step by date, not 24 h, so DST is safe. */

const pad = (value: number) => String(value).padStart(2, "0");

export const dayKey = (at: number | Date) => {
  const date = typeof at === "number" ? new Date(at) : at;
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};

export const startOfDay = (at: number | Date) => {
  const date = typeof at === "number" ? new Date(at) : at;
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
};

export const addDays = (date: Date, days: number) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);

export const dateFromDayKey = (key: string) => {
  const [year, month, day] = key.split("-").map(Number);
  return new Date(year, month - 1, day);
};

/** Whole calendar days from `from` to `to` (0 for the same day). */
export const daysBetween = (from: Date, to: Date) =>
  Math.round((startOfDay(to).getTime() - startOfDay(from).getTime()) / 86_400_000);
