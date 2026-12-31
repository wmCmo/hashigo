/** A card open longer than this was left, not studied, so none of its time counts. Writing
 *  practice makes minutes on one card real study, which is why this is not shorter. */
export const LEFT_OPEN_MS = 5 * 60_000;

export function spokenTime(ms: number): string {
  if (ms <= 0) return "0 min";
  const minutes = Math.round(ms / 60_000);
  if (minutes === 0) return "under 1 min";
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}
