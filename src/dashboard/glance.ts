import { queueCounts, reviewForecast } from "../scheduler/queue.js";
import { liveTrack } from "../scheduler/predicates.js";
import { readSessionSettings } from "../session/settings.js";
import { planNow } from "../session/session.js";
import { LEFT_OPEN_MS } from "./active-time.js";
import { shiftDate, shiftMonth } from "./dates.js";
import { historyFrom, sumDays, type StudyDay, type StudySums } from "./ranges.js";
import type { RecallDay } from "./recall.js";

import type { SqliteHandle } from "../db/browser.js";

export type GlanceDay = StudyDay;

export interface GlanceForecastDay {
  readonly date: string;
  readonly due: number;
}

export interface GlanceLearnedMonth {
  readonly month: string;
  readonly learned: number;
  readonly cumulative: number;
}

export interface GlanceDeck {
  readonly deckId: string;
  readonly path: string;
  readonly depth: number;
  readonly live: number;
  readonly learned: number;
  /** Learned, with a year or more between its last review and the next (decision 96). */
  readonly wellKnown: number;
}

export interface Glance {
  readonly today: StudyDay & {
    readonly due: number;
    readonly fresh: number;
  };
  readonly streakDays: number;
  /** The daily new-card limit (`new.limit`), what a full day of `days[].firsts` reaches. */
  readonly newLimit: number;
  readonly last30: StudySums & { readonly activeDays: number };
  readonly allTime: RecallDay & {
    readonly firstDate: string | null;
    readonly lastDate: string | null;
  };
  readonly collection: {
    readonly cards: number;
    readonly tracks: number;
    readonly live: number;
    readonly learned: number;
  };
  /** Days with a review, oldest first, as far back as the longest range compares. */
  readonly days: readonly GlanceDay[];
  readonly forecast: readonly GlanceForecastDay[];
  readonly learnedByMonth: readonly GlanceLearnedMonth[];
  readonly decks: readonly GlanceDeck[];
}

const PER_DAY = `
SELECT substr(reviewed_at, 1, 10) AS date, count(*) AS reviews,
       COALESCE(sum(remembered), 0) AS remembered,
       COALESCE(sum(CASE WHEN duration_ms <= ${LEFT_OPEN_MS} THEN duration_ms END), 0) AS active_ms,
       COALESCE(sum(duration_ms > ${LEFT_OPEN_MS}), 0) AS left_open
  FROM reviews
 WHERE reviewed_at >= ?
 GROUP BY date ORDER BY date`;

// SQLite takes a bare column beside min() from the row that holds the minimum, so
// `remembered` here is the first press's own.
const FIRSTS_PER_DAY = `
SELECT substr(first_at, 1, 10) AS date, count(*) AS firsts,
       COALESCE(sum(remembered), 0) AS remembered
  FROM (SELECT min(reviewed_at) AS first_at, remembered FROM reviews GROUP BY track_id)
 GROUP BY date`;

const ALL_TIME = `SELECT count(*) AS reviews, COALESCE(sum(remembered), 0) AS remembered FROM reviews`;

const SPAN = `SELECT min(reviewed_at) AS first_at, max(reviewed_at) AS last_at FROM reviews`;

const COLLECTION = `
SELECT (SELECT count(*) FROM cards) AS cards,
       (SELECT count(*) FROM card_tracks) AS tracks,
       t.live    AS live,
       t.learned AS learned
  FROM (SELECT count(*) AS live,
               sum(CASE WHEN t.reps > 0 THEN 1 ELSE 0 END) AS learned
          FROM card_tracks t
          JOIN cards c ON c.id = t.card_id
         WHERE ${liveTrack()}) t`;

const LEARNED_MONTHS = 12;

const LEARNED_BY_MONTH = `
WITH firsts AS (
  SELECT track_id, substr(min(reviewed_at), 1, 7) AS month
    FROM reviews
   GROUP BY track_id
)
SELECT f.month AS month, count(*) AS learned
  FROM firsts f
  JOIN card_tracks t ON t.id = f.track_id
  JOIN cards c ON c.id = t.card_id
 WHERE ${liveTrack()}
 GROUP BY f.month ORDER BY f.month`;

/** Not the full report's 21 days: 98% of what he has learned is past that. */
const WELL_KNOWN_DAYS = 365;

const DECK_LEARNED = `
WITH per_deck AS (
  SELECT c.deck_id AS deck_id,
         count(*) AS live,
         sum(CASE WHEN t.reps > 0 THEN 1 ELSE 0 END) AS learned,
         sum(CASE WHEN t.reps > 0 AND COALESCE(t.scheduled_days, 0) >= ${WELL_KNOWN_DAYS}
                  THEN 1 ELSE 0 END) AS well_known
    FROM card_tracks t
    JOIN cards c ON c.id = t.card_id
   WHERE ${liveTrack()}
   GROUP BY c.deck_id
)
SELECT an.ancestor_id            AS deck_id,
       dp.path                   AS path,
       dp.depth                  AS depth,
       COALESCE(sum(p.live), 0)    AS live,
       COALESCE(sum(p.learned), 0) AS learned,
       COALESCE(sum(p.well_known), 0) AS well_known
  FROM deck_ancestry an
  JOIN deck_paths dp ON dp.deck_id = an.ancestor_id
  LEFT JOIN per_deck p ON p.deck_id = an.deck_id
 GROUP BY an.ancestor_id, dp.path, dp.depth
 ORDER BY dp.path`;

export function compareDeckPaths(a: string, b: string): number {
  const left = a.split("/");
  const right = b.split("/");
  for (let i = 0; i < Math.min(left.length, right.length); i += 1) {
    const order = compareNatural(left[i] as string, right[i] as string);
    if (order !== 0) return order;
  }
  return left.length - right.length;
}

function compareNatural(a: string, b: string): number {
  const left = a.match(/\d+|\D+/g) ?? [];
  const right = b.match(/\d+|\D+/g) ?? [];
  for (let i = 0; i < Math.min(left.length, right.length); i += 1) {
    const x = left[i] as string;
    const y = right[i] as string;
    const numeric = /^\d/.test(x) && /^\d/.test(y);
    const order = numeric
      ? Number(x) - Number(y) || x.length - y.length
      : x < y
        ? -1
        : x > y
          ? 1
          : 0;
    if (order !== 0) return order;
  }
  return left.length - right.length;
}

export { shiftDate, shiftMonth };

export interface GlanceOptions {
  readonly today?: string;
}

export function collectGlance(db: SqliteHandle, options: GlanceOptions = {}): Glance {
  // The plan's day, not the device clock: late night mode keeps yesterday until 06:00.
  const today = options.today ?? planNow(db).slice(0, 10);

  const firstsByDate = new Map(
    (db.prepare(FIRSTS_PER_DAY).all() as { date: string; firsts: number; remembered: number }[]).map(
      (row) => [String(row.date), { firsts: Number(row.firsts), remembered: Number(row.remembered) }],
    ),
  );
  const days: GlanceDay[] = (
    db.prepare(PER_DAY).all(historyFrom(today)) as Record<string, unknown>[]
  )
    .map((row) => {
      const date = String(row["date"]);
      const first = firstsByDate.get(date);
      return {
        date,
        reviews: Number(row["reviews"]),
        remembered: Number(row["remembered"]),
        firsts: first?.firsts ?? 0,
        firstsRemembered: first?.remembered ?? 0,
        activeMs: Number(row["active_ms"]),
        leftOpen: Number(row["left_open"]),
      };
    })
    .filter((day) => day.date <= today);

  const byDate = new Map(days.map((day) => [day.date, day]));
  const from30 = shiftDate(today, -29);
  const last30 = sumDays(days, from30, today);

  let streakDays = 0;
  let cursor = byDate.has(today) ? today : shiftDate(today, -1);
  while (byDate.has(cursor)) {
    streakDays += 1;
    cursor = shiftDate(cursor, -1);
  }

  const allRow = db.prepare(ALL_TIME).get() as { reviews: number; remembered: number };
  const span = db.prepare(SPAN).get() as { first_at: string | null; last_at: string | null };
  const collection = db.prepare(COLLECTION).get() as {
    cards: number;
    tracks: number;
    live: number;
    learned: number;
  };

  const learnedRows = db.prepare(LEARNED_BY_MONTH).all() as {
    month: string;
    learned: number;
  }[];
  const learnedByMonth: GlanceLearnedMonth[] = [];
  {
    const byMonth = new Map(
      learnedRows.map((row) => [String(row.month), Number(row.learned)]),
    );
    const from = shiftMonth(today.slice(0, 7), -(LEARNED_MONTHS - 1));
    let cumulative = 0;
    for (const month of [...byMonth.keys()].sort()) {
      if (month >= from) break;
      cumulative += byMonth.get(month) ?? 0;
    }
    for (let i = LEARNED_MONTHS - 1; i >= 0; i -= 1) {
      const month = shiftMonth(today.slice(0, 7), -i);
      const learned = byMonth.get(month) ?? 0;
      cumulative += learned;
      learnedByMonth.push({ month, learned, cumulative });
    }
  }

  const decks = (
    db.prepare(DECK_LEARNED).all() as {
      deck_id: string;
      path: string;
      depth: number;
      live: number;
      learned: number;
      well_known: number;
    }[]
  ).map((row) => ({
    deckId: String(row.deck_id),
    path: String(row.path),
    depth: Number(row.depth),
    live: Number(row.live),
    learned: Number(row.learned),
    wellKnown: Number(row.well_known),
  }))
  .sort((a, b) => compareDeckPaths(a.path, b.path));

  const allFirsts = [...firstsByDate.values()];
  const counts = queueCounts(db);
  const forecast = reviewForecast(db, { days: 14 }).map((day) => ({
    date: day.date,
    due: day.count,
  }));

  return {
    today: {
      ...sumDays(days, today, today),
      date: today,
      due: counts.due,
      fresh: counts.fresh,
    },
    streakDays,
    last30: { ...last30, activeDays: days.filter((day) => day.date >= from30).length },
    allTime: {
      reviews: Number(allRow.reviews),
      remembered: Number(allRow.remembered),
      firsts: allFirsts.reduce((sum, first) => sum + first.firsts, 0),
      firstsRemembered: allFirsts.reduce((sum, first) => sum + first.remembered, 0),
      firstDate: span.first_at === null ? null : span.first_at.slice(0, 10),
      lastDate: span.last_at === null ? null : span.last_at.slice(0, 10),
    },
    collection: {
      cards: Number(collection.cards),
      tracks: Number(collection.tracks),
      live: Number(collection.live),
      learned: Number(collection.learned),
    },
    days,
    newLimit: readSessionSettings(db).newLimit,
    forecast,
    learnedByMonth,
    decks,
  };
}
