import { shiftDate } from "./dates.js";

export type HeatThresholds = readonly [number, number, number];

export function heatThresholds(days: readonly { readonly reviews: number }[]): HeatThresholds {
  const counts = days.map((d) => d.reviews).sort((a, b) => a - b);
  if (counts.length === 0) return [1, 2, 3];
  const at = (q: number): number =>
    counts[Math.min(counts.length - 1, Math.floor(counts.length * q))] ?? 1;
  const t1 = Math.max(1, at(0.25));
  const t2 = Math.max(t1 + 1, at(0.5));
  const t3 = Math.max(t2 + 1, at(0.75));
  return [t1, t2, t3];
}

export function heatBin(reviews: number, thresholds: HeatThresholds): number {
  if (reviews <= 0) return 0;
  if (reviews <= thresholds[0]) return 1;
  if (reviews <= thresholds[1]) return 2;
  if (reviews <= thresholds[2]) return 3;
  return 4;
}

/** Whole weeks, Monday first, from the week holding the day a year ago to `today`. */
export function heatDates(today: string): string[] {
  const yearAgo = shiftDate(today, -364);
  const weekday = (new Date(`${yearAgo}T00:00:00Z`).getUTCDay() + 6) % 7;
  const dates: string[] = [];
  for (let date = shiftDate(yearAgo, -weekday); date <= today; date = shiftDate(date, 1)) {
    dates.push(date);
  }
  return dates;
}
