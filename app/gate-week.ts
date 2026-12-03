/**
 * GATE 1's WEEK, in Settings (RELEASE.md): seven days with no commit that fixes the app.
 * Zach, 2026-12-03: "I just want to know when was the last time … so that I can know that
 * 1 week has already passed." The build stamps the last `fix` commit touching app/, src/ or
 * cloud/ (vite.app.config.ts); features don't count, so a release date would mislead.
 */
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function dayNumber(date: string): number {
  return Math.floor(Date.parse(`${date}T00:00:00Z`) / 86_400_000);
}

function dateOf(day: number): string {
  return new Date(day * 86_400_000).toISOString().slice(0, 10);
}

function short(date: string): string {
  return `${Number(date.slice(8, 10))} ${MONTHS[Number(date.slice(5, 7)) - 1]}`;
}

/** `fixedOn` and `today` are local dates, YYYY-MM-DD. */
export function gateWeekLine(fixedOn: string | null, today: string): string {
  if (fixedOn === null) return "no fix found in this build's history";
  const since = dayNumber(today) - dayNumber(fixedOn);
  const ago = since <= 0 ? "today" : since === 1 ? "1 day ago" : `${since} days ago`;
  const weekEnds = dateOf(dayNumber(fixedOn) + 7);
  if (since >= 8) return `${short(fixedOn)}, ${ago} · a clean week since ${short(weekEnds)}`;
  return `${short(fixedOn)}, ${ago} · a clean week ends ${short(weekEnds)}`;
}
