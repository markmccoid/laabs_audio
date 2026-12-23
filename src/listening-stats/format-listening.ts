/** "6h 12m", "45m", "0m". */
export const formatListeningTime = (seconds: number) => {
  const minutes = Math.round(Math.max(0, seconds) / 60);
  if (minutes === 0) return seconds >= 1 ? "<1m" : "0m";
  const hours = Math.floor(minutes / 60);
  if (hours === 0) return `${minutes}m`;
  return minutes % 60 === 0 ? `${hours}h` : `${hours}h ${minutes % 60}m`;
};

/** The same time in words, for VoiceOver. */
export const speakListeningTime = (seconds: number) => {
  const minutes = Math.round(Math.max(0, seconds) / 60);
  const hours = Math.floor(minutes / 60);
  const plural = (count: number, unit: string) => `${count} ${unit}${count === 1 ? "" : "s"}`;
  if (hours === 0) return plural(minutes, "minute");
  return minutes % 60 === 0
    ? plural(hours, "hour")
    : `${plural(hours, "hour")} ${plural(minutes % 60, "minute")}`;
};

export const formatDays = (count: number) => `${count} ${count === 1 ? "day" : "days"}`;

export const formatShortDate = (date: Date, now: Date = new Date()) =>
  date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    ...(date.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
  });
