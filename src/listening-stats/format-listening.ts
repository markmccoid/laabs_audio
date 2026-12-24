/** "6h 12m", "45m", "0m". */
export const formatListeningTime = (seconds: number) => {
  const minutes = Math.round(Math.max(0, seconds) / 60);
  if (minutes === 0) return seconds >= 1 ? "<1m" : "0m";
  const hours = Math.floor(minutes / 60);
  if (hours === 0) return `${minutes}m`;
  return minutes % 60 === 0 ? `${hours}h` : `${hours}h ${minutes % 60}m`;
};

const plural = (count: number, unit: string) => `${count} ${unit}${count === 1 ? "" : "s"}`;

/** The same time in words, for VoiceOver. */
export const speakListeningTime = (seconds: number) => {
  const minutes = Math.round(Math.max(0, seconds) / 60);
  const hours = Math.floor(minutes / 60);
  if (hours === 0) return plural(minutes, "minute");
  return minutes % 60 === 0
    ? plural(hours, "hour")
    : `${plural(hours, "hour")} ${plural(minutes % 60, "minute")}`;
};

/** A place in the book in words, to the second: "1 hour 2 minutes 5 seconds". */
export const speakPosition = (seconds: number) => {
  const total = Math.floor(Math.max(0, seconds));
  const parts = [
    { count: Math.floor(total / 3600), unit: "hour" },
    { count: Math.floor((total % 3600) / 60), unit: "minute" },
    { count: total % 60, unit: "second" },
  ].filter((part) => part.count > 0);
  return parts.map((part) => plural(part.count, part.unit)).join(" ") || "the start";
};

export const formatDays = (count: number) => `${count} ${count === 1 ? "day" : "days"}`;

export const formatShortDate = (date: Date, now: Date = new Date()) =>
  date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    ...(date.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
  });
