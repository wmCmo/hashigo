import { newTracks, priorityCardIds } from "../scheduler/queue.js";
import { liveTrack } from "../scheduler/predicates.js";

import type { SqliteHandle } from "../db/browser.js";

/**
 * WHEN WILL EVERY 優先 CARD HAVE BEEN SEEN ONCE — decision 81.
 *
 * The chain (decision 74) holds a 熟語 back until its kanji and halves have a review, so the
 * new-card queue alone hides most of what is left: on 15 Dec 2026 it showed 11 優先 cards
 * while 26 were waiting. So the queue is played forward, day by day, inside a savepoint that
 * is always rolled back: each day takes the queue's first `pace` tracks exactly as the review
 * screen would, marks them seen, and the chain opens the next gates. Nothing is written.
 *
 * The pace is what he really introduces (first reviews per calendar day over the last 21
 * days, zero days included), never above the daily limit: the limit alone promised a day early.
 */
export interface PriorityOutlook {
  /** 優先 cards whose forward track has never been reviewed. */
  readonly waiting: number;
  /** Other new tracks the chain shows before the last of them (kanji, halves). */
  readonly pieces: number;
  /** Plan day the last one comes up, YYYY-MM-DD; null when none wait or beyond the horizon. */
  readonly allSeenOn: string | null;
  /** New tracks a day the estimate assumes. */
  readonly pace: number;
}

const PACE_DAYS = 21;
const HORIZON_DAYS = 60;

const FIRSTS_SINCE = `
SELECT count(*) AS n FROM reviews r
 WHERE r.reviewed_at >= ? AND r.reviewed_at < ?
   AND NOT EXISTS (SELECT 1 FROM reviews p WHERE p.track_id = r.track_id AND p.reviewed_at < r.reviewed_at)`;

const UNSEEN_FORWARD = `
SELECT t.card_id AS card_id FROM card_tracks t JOIN cards c ON c.id = t.card_id
 WHERE ${liveTrack()} AND t.kind = 'forward' AND t.reps = 0 AND t.due_at IS NULL`;

function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function priorityOutlook(
  db: SqliteHandle,
  options: { readonly today: string; readonly todayFirsts: number; readonly newLimit: number },
): PriorityOutlook {
  const priority = priorityCardIds(db);
  const unseen = (): number =>
    (db.prepare(UNSEEN_FORWARD).all() as { card_id: string }[]).filter((r) => priority.has(r.card_id)).length;
  const waiting = unseen();

  const from = addDays(options.today, -PACE_DAYS);
  const introduced = Number((db.prepare(FIRSTS_SINCE).get(from, options.today) as { n: number }).n);
  const pace = Math.max(1, Math.min(options.newLimit, introduced / PACE_DAYS));
  if (waiting === 0) return { waiting, pieces: 0, allSeenOn: null, pace };

  const mark = db.prepare("UPDATE card_tracks SET reps = 1, due_at = '2099-01-01' WHERE id = ?");
  let pieces = 0;
  let allSeenOn: string | null = null;
  db.exec("SAVEPOINT priority_outlook");
  try {
    let carry = Math.max(0, Math.min(options.newLimit, Math.round(pace)) - options.todayFirsts);
    for (let day = 0; day <= HORIZON_DAYS && allSeenOn === null; day += 1) {
      if (day > 0) carry += pace;
      const slots = Math.floor(carry);
      carry -= slots;
      if (slots === 0) continue;
      let shownOther = 0;
      // Each day's own shuffle (dailyOrderKey), as the review screen will draw it that day.
      for (const track of newTracks(db, { limit: slots, now: `${addDays(options.today, day)}T12:00:00.000Z` })) {
        mark.run(track.trackId);
        if (priority.has(track.cardId) && track.kind === "forward") {
          pieces += shownOther;
          shownOther = 0;
        } else {
          shownOther += 1;
        }
      }
      if (unseen() === 0) allSeenOn = addDays(options.today, day);
      else pieces += shownOther;
    }
  } finally {
    db.exec("ROLLBACK TO priority_outlook; RELEASE priority_outlook");
  }
  return { waiting, pieces, allSeenOn, pace };
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** 優先 · 26 waiting · 24 pieces first · all seen ~Mon 21 Dec (decision 81). */
export function priorityLine(p: PriorityOutlook, today: string): string {
  if (p.waiting === 0) return "優先 · all seen";
  const head = `優先 · ${p.waiting} waiting${p.pieces > 0 ? ` · ${p.pieces} pieces first` : ""}`;
  if (p.allSeenOn === null) return `${head} · more than 60 days at ${p.pace.toFixed(1)} a day`;
  if (p.allSeenOn === today) return `${head} · all seen today`;
  const d = new Date(`${p.allSeenOn}T00:00:00Z`);
  return `${head} · all seen ~${WEEKDAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}
