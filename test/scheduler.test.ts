import { existsSync } from "node:fs";
import { join, resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { MEMORY, openDatabase, type Db } from "../src/db/index.js";
import { importExportDirs } from "../src/import/index.js";
import { formatInstant as importerFormatInstant } from "../src/import/reviews.js";
import {
  FSRS6_DEFAULT_PARAMETERS,
  FSRS6_UNIDENTIFIABLE,
  respectsFrozenWeights,
} from "../src/scheduler/algorithms/fsrs6.js";
import { GRADE_AGAIN, GRADE_GOOD, type ReviewObservation } from "../src/scheduler/algorithms/index.js";
import {
  DormantTrackError,
  FUZZ_MAY_EXCEED_MAX_INTERVAL,
  INTERVAL_FUZZ,
  InstantFormatError,
  MAX_INTERVAL_DAYS,
  PARAMETERS_ARE_PROVISIONAL,
  SCHEDULER_ALGORITHM,
  SCHEDULER_PARAMETERS,
  SchedulerStateError,
  TARGET_RETENTION,
  TrackNotFoundError,
  dueInstant,
  dueTracks,
  exactDaysBetween,
  formatInstant,
  fuzzFactor,
  fuzzInterval,
  gradeMemory,
  gradeTrack,
  intervalForMemory,
  localDate,
  localDayNumber,
  newTracks,
  priorityCardIds,
  KANKEN_LEVELS,
  examTarget,
  examTierLevels,
  hasExamTierKanji,
  kankenLevel,
  nowInHostOffset,
  parseInstant,
  parseMemory,
  queueCounts,
  retrievabilityOf,
  reviewForecast,
  seedMemory,
  seedTrackMemory,
  serialiseMemory,
  targetRetentionForCard,
  trackMemory,
  trackObservations,
  wholeDaysBetween,
} from "../src/scheduler/index.js";

const EXPORT_NAMES = ["日本語", "English", "基本情報"] as const;
const EXPORT_DIRS = EXPORT_NAMES.map((name) => resolve(import.meta.dirname, "..", "exports", name));
const HAVE_EXPORTS = EXPORT_DIRS.every((dir) => existsSync(join(dir, "data.json")));

describe("instants and the local day", () => {
  it("keeps the offset it was given and refuses one it was not", () => {
    expect(parseInstant("2026-08-22T09:00:00+09:00").offsetMinutes).toBe(540);
    expect(parseInstant("2026-08-22T09:00:00-05:30").offsetMinutes).toBe(-330);
    expect(parseInstant("2026-08-22T00:00:00Z").offsetMinutes).toBe(0);
    expect(() => parseInstant("2026-08-22T09:00:00")).toThrow(InstantFormatError);
    expect(() => parseInstant("yesterday")).toThrow(InstantFormatError);
  });

  it("emits exactly what the importer emits", () => {
    for (const iso of [
      "2022-06-28T00:00:00Z",
      "2026-08-22T14:37:09Z",
      "2026-01-01T15:00:00Z",
      "2026-12-31T23:59:59Z",
    ]) {
      for (const offset of [540, 0, -300, 330, -720]) {
        const ms = Date.parse(iso);
        expect(formatInstant(ms, offset)).toBe(importerFormatInstant(new Date(ms), offset));
      }
    }
  });

  it("reads the local date off the string, because that is what an offset means", () => {
    expect(localDate("2026-08-21T15:00:00Z")).toBe("2026-08-21");
    expect(localDate(formatInstant(Date.parse("2026-08-21T15:00:00Z"), 540))).toBe("2026-08-22");
    expect(formatInstant(Date.parse("2026-08-21T15:00:00Z"), 540)).toBe("2026-08-22T00:00:00+09:00");
  });

  it("counts WHOLE days between local dates, and 0 within one", () => {
    const morning = "2026-08-22T09:00:00+09:00";
    const night = "2026-08-22T23:40:00+09:00";
    const tomorrow = "2026-08-23T00:10:00+09:00";
    expect(wholeDaysBetween(morning, night)).toBe(0);
    expect(wholeDaysBetween(morning, tomorrow)).toBe(1);
    expect(exactDaysBetween(morning, night)).toBeCloseTo(0.6111, 3);
    expect(exactDaysBetween(morning, tomorrow)).toBeCloseTo(0.6319, 3);
    expect(localDayNumber("1970-01-01T00:00:00Z")).toBe(0);
    expect(localDayNumber("1970-01-01T00:00:00+09:00")).toBe(0);
  });

  it("puts a due date at local midnight, N whole days on", () => {
    expect(dueInstant("2026-08-22T23:40:00+09:00", 1)).toBe("2026-08-23T00:00:00+09:00");
    expect(dueInstant("2026-08-22T00:10:00+09:00", 1)).toBe("2026-08-23T00:00:00+09:00");
    expect(dueInstant("2026-08-22T09:00:00+09:00", 365)).toBe("2027-08-22T00:00:00+09:00");
    expect(dueInstant("2026-08-22T09:00:00+09:00", 30)).toMatch(/^\d{4}-\d{2}-\d{2}T00:00:00\+09:00$/);
    expect(() => dueInstant("2026-08-22T09:00:00+09:00", 1.5)).toThrow(/whole days/);
  });

  it("stamps now in the host's offset rather than inventing a timezone", () => {
    const at = new Date("2026-08-22T05:00:00Z");
    const stamped = nowInHostOffset(at);
    expect(parseInstant(stamped).ms).toBe(at.getTime());
    expect(parseInstant(stamped).offsetMinutes).toBe(-at.getTimezoneOffset());
  });
});

function observations(...spec: readonly (readonly [number, 0 | 1])[]): ReviewObservation[] {
  return spec.map(([elapsedDays, remembered], ordinal) => ({
    ordinal,
    elapsedDays,
    remembered,
    grade: remembered === 1 ? GRADE_GOOD : GRADE_AGAIN,
  }));
}

describe("the settled policy", () => {
  it("ships FSRS-6, 365 days, 0.90, and says the weights are provisional", () => {
    expect(SCHEDULER_ALGORITHM).toBe("fsrs6");
    expect(MAX_INTERVAL_DAYS).toBe(365);
    expect(TARGET_RETENTION).toBe(0.9);
    expect(SCHEDULER_PARAMETERS.length).toBe(21);
    expect(PARAMETERS_ARE_PROVISIONAL).toBe(true);
    expect(SCHEDULER_PARAMETERS[20]).toBeCloseTo(0.1, 4);
    expect(FSRS6_DEFAULT_PARAMETERS[20]).toBeCloseTo(0.1542, 4);
  });

  it("agrees with the schema's seeded default, so a fresh database is consistent", () => {
    const db = openDatabase(MEMORY);
    const row = db.prepare("SELECT value FROM settings WHERE key = ?").get("target_retention.default") as
      | { value: string }
      | undefined;
    expect(Number(row?.value)).toBe(TARGET_RETENTION);
    db.close();
  });
});

describe("grading, as arithmetic", () => {
  it("initialises a new card from the grade alone, with no retrievability", () => {
    const remembered = gradeMemory({ memory: null, elapsedDays: 0, remembered: 1 });
    const forgot = gradeMemory({ memory: null, elapsedDays: 0, remembered: 0 });
    expect(remembered.firstReview).toBe(true);
    expect(remembered.retrievability).toBeNull();
    expect(remembered.grade).toBe(GRADE_GOOD);
    expect(forgot.grade).toBe(GRADE_AGAIN);
    expect(remembered.memory.stability).toBeGreaterThan(forgot.memory.stability);
    expect(remembered.intervalDays).toBeGreaterThanOrEqual(1);
  });

  it("lengthens on a pass and shortens on a lapse, from the same state", () => {
    const memory = { stability: 40, difficulty: 5 };
    const pass = gradeMemory({ memory, elapsedDays: 30, remembered: 1 });
    const lapse = gradeMemory({ memory, elapsedDays: 30, remembered: 0 });
    expect(pass.memory.stability).toBeGreaterThan(memory.stability);
    expect(lapse.memory.stability).toBeLessThan(memory.stability);
    expect(pass.intervalDays).toBeGreaterThan(lapse.intervalDays);
    expect(pass.retrievability).toBe(lapse.retrievability);
    expect(pass.retrievability).toBeCloseTo(retrievabilityOf(memory, 30), 12);
  });

  it("never issues less than a day or more than the cap, and says when the cap bound", () => {
    const weak = gradeMemory({ memory: { stability: 0.01, difficulty: 9 }, elapsedDays: 5, remembered: 0 });
    expect(weak.intervalDays).toBe(1);
    expect(weak.clippedByCap).toBe(false);

    const strong = gradeMemory({ memory: { stability: 20_000, difficulty: 2 }, elapsedDays: 1, remembered: 1 });
    expect(strong.intervalDays).toBe(MAX_INTERVAL_DAYS);
    expect(strong.clippedByCap).toBe(true);
    expect(strong.rawIntervalDays).toBeGreaterThan(MAX_INTERVAL_DAYS);

    const uncapped = gradeMemory({
      memory: { stability: 20_000, difficulty: 2 },
      elapsedDays: 1,
      remembered: 1,
      maxIntervalDays: 100_000,
    });
    expect(uncapped.intervalDays).toBeGreaterThan(MAX_INTERVAL_DAYS);
    expect(uncapped.clippedByCap).toBe(false);
  });

  it("asks for a longer interval at a lower target retention", () => {
    const memory = { stability: 100, difficulty: 5 };
    const at85 = intervalForMemory(memory, 0.85, 100_000);
    const at90 = intervalForMemory(memory, 0.9, 100_000);
    const at95 = intervalForMemory(memory, 0.95, 100_000);
    expect(at85).toBeGreaterThan(at90);
    expect(at90).toBeGreaterThan(at95);
  });

  it("cannot reach the two weights binary grading makes unreachable", () => {
    const tampered = [...SCHEDULER_PARAMETERS];
    tampered[15] = 0.1;
    tampered[16] = 6;
    for (const remembered of [0, 1] as const) {
      for (const elapsedDays of [0, 1, 30, 400]) {
        const base = gradeMemory({ memory: { stability: 25, difficulty: 6 }, elapsedDays, remembered });
        const other = gradeMemory({
          memory: { stability: 25, difficulty: 6 },
          elapsedDays,
          remembered,
          parameters: tampered,
        });
        expect(other.memory).toEqual(base.memory);
        expect(other.intervalDays).toBe(base.intervalDays);
      }
    }
  });

  it("ships a parameter vector that leaves every unreachable weight at its default", () => {
    expect(respectsFrozenWeights(SCHEDULER_PARAMETERS)).toBe(true);
    expect(respectsFrozenWeights(SCHEDULER_PARAMETERS, FSRS6_UNIDENTIFIABLE)).toBe(true);
    expect([...FSRS6_UNIDENTIFIABLE].sort((a, b) => a - b)).toEqual([1, 3, 15, 16]);

    const moved = [...SCHEDULER_PARAMETERS] as unknown as typeof SCHEDULER_PARAMETERS;
    (moved as number[])[15] = 0.1234;
    expect(respectsFrozenWeights(moved)).toBe(false);
  });

  it("treats a same-day re-review as elapsed 0, which is a different branch", () => {
    const memory = { stability: 30, difficulty: 5 };
    const sameDay = gradeMemory({ memory, elapsedDays: 0, remembered: 1 });
    const nextDay = gradeMemory({ memory, elapsedDays: 1, remembered: 1 });
    expect(sameDay.memory.stability).not.toBeCloseTo(nextDay.memory.stability, 6);
    expect(sameDay.retrievability).toBe(1);
  });

  it("rounds a fractional elapsedDays rather than passing it to the model", () => {
    const memory = { stability: 30, difficulty: 5 };
    const whole = gradeMemory({ memory, elapsedDays: 7, remembered: 1 });
    for (const fraction of [6.6, 7.0, 7.4]) {
      const rounded = gradeMemory({ memory, elapsedDays: fraction, remembered: 1 });
      expect(rounded.intervalDays, `elapsedDays ${fraction}`).toBe(whole.intervalDays);
      expect(rounded.memory.stability, `elapsedDays ${fraction}`).toBeCloseTo(
        whole.memory.stability,
        9,
      );
    }
    expect(gradeMemory({ memory, elapsedDays: 7.6, remembered: 1 }).intervalDays).toBe(
      gradeMemory({ memory, elapsedDays: 8, remembered: 1 }).intervalDays,
    );
    expect(gradeMemory({ memory, elapsedDays: 7.6, remembered: 1 }).rawIntervalDays).not.toBeCloseTo(
      gradeMemory({ memory, elapsedDays: 7, remembered: 1 }).rawIntervalDays,
      9,
    );
  });

  it("spreads an interval by ±5%, keyed on the track and nothing coarser", () => {
    const shipped = new Set<number>();
    for (let trackId = 1; trackId <= 200; trackId += 1) {
      shipped.add(fuzzInterval(365, trackId));
    }
    expect(shipped.size).toBeGreaterThan(20);
    const cohortKeyed = new Set([...Array(200)].map(() => fuzzInterval(365, 365)));
    expect(cohortKeyed.size).toBe(1);

    for (const interval of shipped) {
      expect(interval).toBeGreaterThanOrEqual(Math.floor(365 * (1 - INTERVAL_FUZZ)));
      expect(interval).toBeLessThanOrEqual(Math.ceil(365 * (1 + INTERVAL_FUZZ)));
    }
    expect(fuzzInterval(365, 42)).toBe(fuzzInterval(365, 42));
  });

  it("keeps the fuzz factor centred and bounded over many keys", () => {
    let low = 1;
    let high = -1;
    let sum = 0;
    const N = 20_000;
    for (let key = 0; key < N; key += 1) {
      const f = fuzzFactor(key);
      expect(f).toBeGreaterThanOrEqual(-INTERVAL_FUZZ);
      expect(f).toBeLessThan(INTERVAL_FUZZ);
      low = Math.min(low, f);
      high = Math.max(high, f);
      sum += f;
    }
    expect(Math.abs(sum / N)).toBeLessThan(0.001);
    expect(low).toBeLessThan(-INTERVAL_FUZZ * 0.99);
    expect(high).toBeGreaterThan(INTERVAL_FUZZ * 0.99);
  });

  it("leaves one and two days alone, and never returns less than a day", () => {
    for (let key = 0; key < 50; key += 1) {
      expect(fuzzInterval(1, key)).toBe(1);
      expect(fuzzInterval(2, key)).toBe(2);
      expect(fuzzInterval(3, key)).toBeGreaterThanOrEqual(1);
    }
    expect(fuzzInterval(365, 7, 0)).toBe(365);
  });

  it("applies fuzz AFTER the cap, which is the only order that moves anything", () => {
    const strong = { stability: 20_000, difficulty: 2 };
    const shipped = new Set<number>();
    for (let trackId = 1; trackId <= 100; trackId += 1) {
      const result = gradeMemory({ memory: strong, elapsedDays: 1, remembered: 1, fuzzKey: trackId });
      expect(result.cappedIntervalDays).toBe(MAX_INTERVAL_DAYS);
      expect(result.clippedByCap).toBe(true);
      shipped.add(result.intervalDays);
    }
    expect(shipped.size).toBeGreaterThan(10);
    expect(Math.min(...shipped)).toBeLessThan(MAX_INTERVAL_DAYS);
    expect(Math.max(...shipped)).toBeGreaterThan(MAX_INTERVAL_DAYS);
    expect(Math.max(...shipped)).toBeLessThanOrEqual(383);
    expect(FUZZ_MAY_EXCEED_MAX_INTERVAL).toBe(true);
  });

  it("is off unless a key is given, so the pure tests stay exact", () => {
    const unfuzzed = gradeMemory({ memory: { stability: 100, difficulty: 5 }, elapsedDays: 30, remembered: 1 });
    expect(unfuzzed.intervalDays).toBe(unfuzzed.cappedIntervalDays);
  });

  it("replays a history into a state, and returns null for no history", () => {
    expect(seedMemory([])).toBeNull();
    const seeded = seedMemory(observations([0, 1], [3, 1], [10, 1], [30, 0], [1, 1]));
    expect(seeded).not.toBeNull();
    expect(seeded?.stability).toBeGreaterThan(0);
    const easy = seedMemory(observations([0, 1], [7, 1], [30, 1], [90, 1], [200, 1]));
    const hard = seedMemory(observations([0, 0], [1, 0], [1, 0], [1, 0], [1, 0]));
    expect(easy?.stability).toBeGreaterThan(hard?.stability as number);
    expect(easy?.difficulty).toBeLessThan(hard?.difficulty as number);
  });

  it("round-trips scheduler_state, and throws rather than resetting a card", () => {
    const memory = { stability: 12.5, difficulty: 6.25 };
    expect(parseMemory(serialiseMemory(memory))).toEqual(memory);
    expect(parseMemory(null)).toBeNull();
    expect(parseMemory("")).toBeNull();
    for (const bad of ["{", "null", "[]", '{"stability":0,"difficulty":5}', '{"stability":"x","difficulty":5}', '{"stability":5}']) {
      expect(() => parseMemory(bad)).toThrow(SchedulerStateError);
    }
  });
});

function fixture(options: { readonly history?: readonly (readonly [string, 0 | 1, number | null])[] } = {}): {
  db: Db;
  trackId: number;
} {
  const db = openDatabase(MEMORY);
  db.prepare("INSERT INTO decks (id, name) VALUES ('d', '日本語')").run();
  db.prepare("INSERT INTO cards (id, deck_id, name) VALUES ('c', 'd', '橋')").run();
  const track = db
    .prepare("INSERT INTO card_tracks (card_id, kind, scheduler) VALUES ('c', 'forward', ?) RETURNING id")
    .get(options.history === undefined ? null : "mochi") as { id: number };

  let previousNext: number | null = null;
  let previousAt: string | null = null;
  let reps = 0;
  let lapses = 0;
  let lastDue: string | null = null;
  for (const [reviewedAt, remembered, nextScheduledDays] of options.history ?? []) {
    const dueAt = nextScheduledDays === null ? null : dueInstant(reviewedAt, nextScheduledDays);
    db.prepare(
      `INSERT INTO reviews (track_id, reviewed_at, tz_offset_minutes, time_unknown, remembered,
                            elapsed_days, scheduled_days, next_scheduled_days, due_at, source)
       VALUES (?, ?, 540, 1, ?, ?, ?, ?, ?, 'mochi')`,
    ).run(
      track.id,
      reviewedAt,
      remembered,
      previousAt === null ? null : exactDaysBetween(previousAt, reviewedAt),
      previousNext,
      nextScheduledDays,
      dueAt,
    );
    previousNext = nextScheduledDays;
    previousAt = reviewedAt;
    reps += 1;
    if (remembered === 0) lapses += 1;
    lastDue = dueAt;
  }
  if (reps > 0) {
    db.prepare(
      `UPDATE card_tracks SET reps = ?, lapses = ?, last_reviewed_at = ?, due_at = ?, scheduled_days = ?
        WHERE id = ?`,
    ).run(reps, lapses, previousAt, lastDue, previousNext, track.id);
  }
  return { db, trackId: track.id };
}

const MOCHI_HISTORY = [
  ["2026-01-05T00:00:00+09:00", 1, 3],
  ["2026-01-08T00:00:00+09:00", 1, 10],
  ["2026-01-18T00:00:00+09:00", 0, 1],
  ["2026-01-19T00:00:00+09:00", 1, 12],
  ["2026-01-31T00:00:00+09:00", 1, 40],
] as const satisfies readonly (readonly [string, 0 | 1, number | null])[];

function auditRows(db: Db): unknown[] {
  return db.prepare("SELECT * FROM review_interval_audit").all();
}

describe("grading against the database", () => {
  it("writes a review and advances the track in one step", () => {
    const { db, trackId } = fixture();
    const result = gradeTrack(db, {
      trackId,
      remembered: 1,
      reviewedAt: "2026-08-22T21:30:00+09:00",
      durationMs: 4200,
    });

    expect(result.firstReview).toBe(true);
    expect(result.memorySource).toBe("new");
    expect(result.dueAt.endsWith("T00:00:00+09:00")).toBe(true);
    expect(result.dueAt).toBe(dueInstant("2026-08-22T21:30:00+09:00", result.intervalDays));

    const review = db.prepare("SELECT * FROM reviews WHERE id = ?").get(result.reviewId) as Record<
      string,
      unknown
    >;
    expect(review["source"]).toBe("local");
    expect(review["time_unknown"]).toBe(0);
    expect(review["tz_offset_minutes"]).toBe(540);
    expect(review["remembered"]).toBe(1);
    expect(review["elapsed_days"]).toBeNull();
    expect(review["scheduled_days"]).toBeNull();
    expect(review["next_scheduled_days"]).toBe(result.intervalDays);
    expect(review["duration_ms"]).toBe(4200);
    expect(review["import_key"]).toBeNull();

    const track = db.prepare("SELECT * FROM card_tracks WHERE id = ?").get(trackId) as Record<
      string,
      unknown
    >;
    expect(track["reps"]).toBe(1);
    expect(track["lapses"]).toBe(0);
    expect(track["scheduler"]).toBe("fsrs6");
    expect(track["due_at"]).toBe(result.dueAt);
    expect(track["scheduled_days"]).toBe(result.intervalDays);
    expect(track["last_reviewed_at"]).toBe("2026-08-22T21:30:00+09:00");
    expect(parseMemory(track["scheduler_state"] as string)).toEqual(result.memory);
    expect(auditRows(db)).toEqual([]);
    db.close();
  });

  it("puts a card graded at 23:40 into TOMORROW MORNING's queue, not tomorrow night's", () => {
    const { db, trackId } = fixture();
    const result = gradeTrack(db, {
      trackId,
      remembered: 0,
      reviewedAt: "2026-08-22T23:40:00+09:00",
    });
    expect(result.intervalDays).toBe(1);
    expect(dueTracks(db, { now: "2026-08-23T07:00:00+09:00" }).map((r) => r.trackId)).toEqual([
      trackId,
    ]);
    expect(dueTracks(db, { now: "2026-08-22T23:59:00+09:00" })).toEqual([]);
    db.close();
  });

  it("SEEDS an imported Mochi track from its history rather than treating it as new", () => {
    const { db, trackId } = fixture({ history: MOCHI_HISTORY });

    const before = trackMemory(db, {
      id: trackId,
      cardId: "c",
      kind: "forward",
      dormant: 0,
      dueAt: null,
      scheduledDays: null,
      reps: 5,
      lapses: 1,
      lastReviewedAt: null,
      scheduler: "mochi",
      schedulerState: null,
    });
    expect(before.source).toBe("seeded");
    expect(before.memory).toEqual(seedMemory(trackObservations(db, trackId)));

    const result = gradeTrack(db, {
      trackId,
      remembered: 1,
      reviewedAt: "2026-03-12T20:00:00+09:00",
    });
    expect(result.memorySource).toBe("seeded");
    expect(result.firstReview).toBe(false);
    expect(result.retrievability).not.toBeNull();
    expect(result.elapsedDaysWhole).toBe(40);
    expect(result.elapsedDaysExact).toBeCloseTo(40.8333, 3);
    expect(result.scheduledDays).toBe(40);

    const asNew = gradeMemory({ memory: null, elapsedDays: 0, remembered: 1 });
    expect(result.intervalDays).toBeGreaterThan(asNew.intervalDays);
    expect(auditRows(db)).toEqual([]);
    db.close();
  });

  it("feeds the model WHOLE days, so the time of day cannot move the schedule", () => {
    const early = fixture({ history: MOCHI_HISTORY });
    const late = fixture({ history: MOCHI_HISTORY });
    const a = gradeTrack(early.db, { trackId: early.trackId, remembered: 1, reviewedAt: "2026-03-12T02:00:00+09:00" });
    const b = gradeTrack(late.db, { trackId: late.trackId, remembered: 1, reviewedAt: "2026-03-12T20:00:00+09:00" });

    expect(a.elapsedDaysWhole).toBe(40);
    expect(b.elapsedDaysWhole).toBe(40);
    expect(a.memory).toEqual(b.memory);
    expect(a.retrievability).toBe(b.retrievability);
    expect(a.cappedIntervalDays).toBe(b.cappedIntervalDays);

    expect(a.elapsedDaysExact).toBeCloseTo(40.0833, 3);
    expect(b.elapsedDaysExact).toBeCloseTo(40.8333, 3);
    expect(a.elapsedDaysExact).not.toBe(b.elapsedDaysExact);
    const stored = early.db.prepare("SELECT elapsed_days FROM reviews WHERE id = ?").get(a.reviewId) as {
      elapsed_days: number;
    };
    expect(stored.elapsed_days).toBeCloseTo(40.0833, 3);
    early.db.close();
    late.db.close();
  });

  it("fuzzes with the TRACK ID, so two identical cards do not stack on one day", () => {
    const db = openDatabase(MEMORY);
    db.prepare("INSERT INTO decks (id, name) VALUES ('d', '日本語')").run();
    const dueDates = new Set<string>();
    const intervals = new Set<number>();
    const preFuzz = new Set<number>();
    for (let i = 0; i < 40; i += 1) {
      const cardId = `c${i}`;
      db.prepare("INSERT INTO cards (id, deck_id, name) VALUES (?, 'd', '橋')").run(cardId);
      const track = db
        .prepare("INSERT INTO card_tracks (card_id, kind) VALUES (?, 'forward') RETURNING id")
        .get(cardId) as { id: number };
      gradeTrack(db, { trackId: track.id, remembered: 1, reviewedAt: "2026-01-01T20:00:00+09:00" });
      const second = gradeTrack(db, {
        trackId: track.id,
        remembered: 1,
        reviewedAt: "2026-03-01T20:00:00+09:00",
      });
      dueDates.add(second.dueAt);
      intervals.add(second.intervalDays);
      preFuzz.add(second.cappedIntervalDays);
    }
    expect(preFuzz.size).toBe(1);
    expect(intervals.size).toBeGreaterThan(5);
    expect(dueDates.size).toBeGreaterThan(5);
    expect(auditRows(db)).toEqual([]);
    db.close();
  });

  it("stores the FUZZED interval, which is what keeps the audit honest", () => {
    const { db, trackId } = fixture({ history: MOCHI_HISTORY });
    const first = gradeTrack(db, { trackId, remembered: 1, reviewedAt: "2026-03-12T20:00:00+09:00" });
    const stored = db.prepare("SELECT next_scheduled_days FROM reviews WHERE id = ?").get(first.reviewId) as {
      next_scheduled_days: number;
    };
    expect(stored.next_scheduled_days).toBe(first.intervalDays);
    const second = gradeTrack(db, { trackId, remembered: 1, reviewedAt: "2026-06-01T20:00:00+09:00" });
    expect(second.scheduledDays).toBe(first.intervalDays);
    expect(auditRows(db)).toEqual([]);
    db.close();
  });

  it("takes the planned interval from the previous REVIEW, not from the track column", () => {
    const { db, trackId } = fixture({ history: MOCHI_HISTORY });
    db.prepare("UPDATE card_tracks SET scheduled_days = 999 WHERE id = ?").run(trackId);
    const result = gradeTrack(db, { trackId, remembered: 1, reviewedAt: "2026-03-12T20:00:00+09:00" });
    expect(result.scheduledDays).toBe(40);
    expect(auditRows(db)).toEqual([]);
    const track = db.prepare("SELECT scheduled_days FROM card_tracks WHERE id = ?").get(trackId) as {
      scheduled_days: number;
    };
    expect(track.scheduled_days).toBe(result.intervalDays);
    db.close();
  });

  it("keeps the interval chain intact across a run of local reviews", () => {
    const { db, trackId } = fixture({ history: MOCHI_HISTORY });
    const days = ["2026-03-12", "2026-04-02", "2026-05-01", "2026-05-02", "2026-08-01"];
    const grades: (0 | 1)[] = [1, 1, 0, 1, 1];
    let previousInterval: number | null = null;
    for (let i = 0; i < days.length; i += 1) {
      const result = gradeTrack(db, {
        trackId,
        remembered: grades[i] as 0 | 1,
        reviewedAt: `${days[i] as string}T20:00:00+09:00`,
      });
      if (previousInterval !== null) expect(result.scheduledDays).toBe(previousInterval);
      previousInterval = result.intervalDays;
    }
    expect(auditRows(db)).toEqual([]);
    const track = db.prepare("SELECT reps, lapses FROM card_tracks WHERE id = ?").get(trackId) as {
      reps: number;
      lapses: number;
    };
    expect(track.reps).toBe(MOCHI_HISTORY.length + days.length);
    expect(track.lapses).toBe(2);
    const state = db.prepare("SELECT scheduler, scheduler_state FROM card_tracks WHERE id = ?").get(trackId) as {
      scheduler: string;
      scheduler_state: string;
    };
    expect(state.scheduler).toBe("fsrs6");
    expect(trackMemory(db, {
      id: trackId,
      cardId: "c",
      kind: "forward",
      dormant: 0,
      dueAt: null,
      scheduledDays: null,
      reps: 10,
      lapses: 2,
      lastReviewedAt: null,
      scheduler: "fsrs6",
      schedulerState: state.scheduler_state,
    }).source).toBe("stored");
    db.close();
  });

  it("reseeds instead of losing a track to unusable stored state", () => {
    const { db, trackId } = fixture({ history: MOCHI_HISTORY });
    db.prepare("UPDATE card_tracks SET scheduler = 'fsrs6', scheduler_state = ? WHERE id = ?").run(
      "{not json",
      trackId,
    );
    const result = gradeTrack(db, { trackId, remembered: 1, reviewedAt: "2026-03-12T20:00:00+09:00" });
    expect(result.memorySource).toBe("reseeded");
    expect(result.firstReview).toBe(false);
    db.close();
  });

  it("refuses a dormant track and a track that does not exist", () => {
    const { db, trackId } = fixture();
    db.prepare("UPDATE card_tracks SET dormant = 1 WHERE id = ?").run(trackId);
    expect(() => gradeTrack(db, { trackId, remembered: 1 })).toThrow(DormantTrackError);
    expect(() => gradeTrack(db, { trackId: 9999, remembered: 1 })).toThrow(TrackNotFoundError);
    expect(db.prepare("SELECT count(*) AS n FROM reviews").get()).toEqual({ n: 0 });
    db.close();
  });

  it("leaves reviews append-only — history is corrected by adding, never rewriting", () => {
    const { db, trackId } = fixture();
    const result = gradeTrack(db, { trackId, remembered: 0, reviewedAt: "2026-08-22T20:00:00+09:00" });
    expect(() =>
      db.prepare("UPDATE reviews SET remembered = 1 WHERE id = ?").run(result.reviewId),
    ).toThrow(/append-only/);
    db.close();
  });

  it("resolves target retention per deck, inheriting down the tree", () => {
    const db = openDatabase(MEMORY);
    db.prepare("INSERT INTO decks (id, name) VALUES ('root', '日本語')").run();
    db.prepare("INSERT INTO decks (id, parent_id, name) VALUES ('kid', 'root', '漢字')").run();
    db.prepare("INSERT INTO cards (id, deck_id) VALUES ('c1', 'kid')").run();
    expect(targetRetentionForCard(db, "c1")).toBe(TARGET_RETENTION);

    db.prepare("UPDATE decks SET target_retention = 0.95 WHERE id = 'root'").run();
    expect(targetRetentionForCard(db, "c1")).toBe(0.95);
    db.prepare("UPDATE decks SET target_retention = 0.8 WHERE id = 'kid'").run();
    expect(targetRetentionForCard(db, "c1")).toBe(0.8);

    const track = db
      .prepare("INSERT INTO card_tracks (card_id, kind) VALUES ('c1', 'forward') RETURNING id")
      .get() as { id: number };
    const strict = gradeTrack(db, {
      trackId: track.id,
      remembered: 1,
      reviewedAt: "2026-08-22T20:00:00+09:00",
      targetRetention: 0.99,
    });
    expect(strict.targetRetention).toBe(0.99);
    const loose = gradeMemory({ memory: null, elapsedDays: 0, remembered: 1, targetRetention: 0.7 });
    expect(loose.intervalDays).toBeGreaterThan(strict.intervalDays);
    db.close();
  });

  it("seeds every track in bulk without moving a single due date", () => {
    const { db, trackId } = fixture({ history: MOCHI_HISTORY });
    const dueBefore = db.prepare("SELECT due_at FROM card_tracks WHERE id = ?").get(trackId) as {
      due_at: string;
    };
    const report = seedTrackMemory(db);
    expect(report).toEqual({
      tracks: 1,
      seeded: 1,
      alreadyStored: 0,
      withoutHistory: 0,
      dormant: 0,
    });
    const after = db.prepare("SELECT due_at, scheduler, scheduler_state FROM card_tracks WHERE id = ?").get(
      trackId,
    ) as { due_at: string; scheduler: string; scheduler_state: string };
    expect(after.due_at).toBe(dueBefore.due_at);
    expect(after.scheduler).toBe("fsrs6");
    expect(parseMemory(after.scheduler_state)).toEqual(seedMemory(trackObservations(db, trackId)));
    expect(seedTrackMemory(db)).toEqual({
      tracks: 1,
      seeded: 0,
      alreadyStored: 1,
      withoutHistory: 0,
      dormant: 0,
    });
    db.close();
  });

  it("reports dormant tracks separately instead of counting them as already seeded", () => {
    const { db, trackId } = fixture({ history: MOCHI_HISTORY });
    db.prepare(
      `INSERT INTO card_tracks (card_id, kind, dormant, reps, lapses)
       SELECT card_id, 'reverse', 1, 0, 0 FROM card_tracks WHERE id = ?`,
    ).run(trackId);

    const report = seedTrackMemory(db);
    expect(report.tracks).toBe(2);
    expect(report.dormant).toBe(1);
    expect(report.alreadyStored).toBe(0);
    expect(report.seeded).toBe(1);

    expect(report.seeded + report.alreadyStored + report.withoutHistory + report.dormant).toBe(
      report.tracks,
    );

    const dormantRow = db
      .prepare("SELECT scheduler_state FROM card_tracks WHERE dormant <> 0")
      .get() as { scheduler_state: string | null };
    expect(dormantRow.scheduler_state).toBeNull();
    db.close();
  });
});

describe("the queue", () => {
  function queueFixture(): Db {
    const db = openDatabase(MEMORY);
    db.prepare("INSERT INTO decks (id, name) VALUES ('root', '日本語')").run();
    db.prepare("INSERT INTO decks (id, parent_id, name) VALUES ('kid', 'root', '単語')").run();
    db.prepare("INSERT INTO decks (id, name) VALUES ('other', 'English')").run();
    const rows: readonly (readonly [string, string, string | null, number, number])[] = [
      ["overdue", "kid", "2026-08-01", 4, 0],
      ["today", "kid", "2026-08-22", 9, 0],
      ["tomorrow", "kid", "2026-08-23", 2, 0],
      ["fresh", "kid", null, 0, 0],
      ["archived-due", "kid", "2026-08-01", 3, 1],
      ["other-deck", "other", "2026-08-02", 5, 0],
    ];
    for (const [id, deck, due, reps, archived] of rows) {
      db.prepare("INSERT INTO cards (id, deck_id, name, archived, pos) VALUES (?, ?, ?, ?, ?)").run(
        id,
        deck,
        id,
        archived,
        id,
      );
      db.prepare(
        "INSERT INTO card_tracks (card_id, kind, due_at, reps) VALUES (?, 'forward', ?, ?)",
      ).run(id, due === null ? null : `${due}T00:00:00+09:00`, reps);
    }
    return db;
  }

  const NOW = "2026-08-22T09:00:00+09:00";

  it("returns what is due on or before today, most overdue first", () => {
    const db = queueFixture();
    const due = dueTracks(db, { now: NOW });
    expect(due.map((row) => row.cardId)).toEqual(["overdue", "other-deck", "today"]);
    expect(due[0]?.overdueDays).toBe(21);
    expect(due[2]?.overdueDays).toBe(0);
    expect(due.map((row) => row.cardId)).not.toContain("tomorrow");
    expect(due.map((row) => row.cardId)).not.toContain("archived-due");
    expect(due.map((row) => row.cardId)).not.toContain("fresh");
    db.close();
  });

  it("treats a deck as its subtree unless told otherwise", () => {
    const db = queueFixture();
    expect(dueTracks(db, { now: NOW, deckId: "root" }).map((r) => r.cardId)).toEqual([
      "overdue",
      "today",
    ]);
    expect(dueTracks(db, { now: NOW, deckId: "root", includeSubdecks: false })).toEqual([]);
    expect(dueTracks(db, { now: NOW, deckId: "kid" }).map((r) => r.cardId)).toEqual([
      "overdue",
      "today",
    ]);
    expect(dueTracks(db, { now: NOW, kinds: ["reverse"] })).toEqual([]);
    expect(dueTracks(db, { now: NOW, limit: 1 }).map((r) => r.cardId)).toEqual(["overdue"]);
    expect(() => dueTracks(db, { now: NOW, limit: -1 })).toThrow(RangeError);
    db.close();
  });

  it("counts due, overdue, new and scheduled separately, and reports dormant", () => {
    const db = queueFixture();
    expect(queueCounts(db, { now: NOW })).toEqual({
      due: 3,
      overdue: 2,
      fresh: 1,
      scheduled: 1,
      dormant: 0,
      asOf: "2026-08-22",
    });
    db.prepare("UPDATE card_tracks SET dormant = 1 WHERE card_id = 'today'").run();
    const after = queueCounts(db, { now: NOW });
    expect(after).toMatchObject({ due: 2, overdue: 2, dormant: 1 });
    db.close();
  });

  it("compares due dates by local date, so a second offset cannot misjudge a day", () => {
    const db = queueFixture();
    for (const [id, dueAt] of [
      ["utc-today", "2026-08-22T00:00:00Z"],
      ["tokyo-today", "2026-08-22T00:00:00+09:00"],
      ["hawaii-today", "2026-08-22T00:00:00-10:00"],
    ] as const) {
      db.prepare("INSERT INTO cards (id, deck_id, name, archived, pos) VALUES (?, 'kid', ?, 0, ?)").run(
        id,
        id,
        id,
      );
      db.prepare(
        "INSERT INTO card_tracks (card_id, kind, due_at, reps) VALUES (?, 'forward', ?, 3)",
      ).run(id, dueAt);
    }

    const due = dueTracks(db, { now: NOW }).map((row) => row.cardId);
    for (const id of ["utc-today", "tokyo-today", "hawaii-today"]) {
      expect(due, `${id} should be due today`).toContain(id);
    }

    expect(queueCounts(db, { now: NOW }).due).toBe(due.length);

    db.prepare("INSERT INTO cards (id, deck_id, name, archived, pos) VALUES ('hawaii-tmr', 'kid', 'x', 0, 'z')").run();
    db.prepare(
      "INSERT INTO card_tracks (card_id, kind, due_at, reps) VALUES ('hawaii-tmr', 'forward', '2026-08-23T00:00:00-10:00', 3)",
    ).run();
    expect(dueTracks(db, { now: NOW }).map((r) => r.cardId)).not.toContain("hawaii-tmr");

    db.close();
  });

  it("lists new tracks separately", () => {
    const db = queueFixture();
    expect(newTracks(db, { now: NOW }).map((r) => r.cardId)).toEqual(["fresh"]);
    db.prepare("UPDATE card_tracks SET due_at = NULL WHERE card_id = 'today'").run();
    expect(newTracks(db, { now: NOW }).map((r) => r.cardId)).toEqual(["fresh"]);
    db.close();
  });

  it("picks `優先` cards first, still inside the limit — decision 53", () => {
    const db = queueFixture();
    for (let i = 0; i < 30; i += 1) {
      db.prepare("INSERT INTO cards (id, deck_id, name, archived, pos) VALUES (?, 'kid', ?, 0, ?)").run(
        `new-${i}`,
        `new-${i}`,
        `new-${i}`,
      );
      db.prepare("INSERT INTO card_tracks (card_id, kind, due_at, reps) VALUES (?, 'forward', NULL, 0)").run(`new-${i}`);
    }
    db.prepare("INSERT INTO templates (id, name) VALUES ('tango', '単語')").run();
    db.prepare(
      "INSERT INTO template_fields (template_id, id, name, type, pos, local) VALUES ('tango', 'yusen', '優先', 'boolean', 'z', 1)",
    ).run();
    db.prepare("UPDATE cards SET template_id = 'tango' WHERE id IN ('new-7', 'new-23')").run();
    db.prepare("INSERT INTO card_field_values (card_id, field_id, value) VALUES ('new-7', 'yusen', 'true')").run();
    db.prepare("INSERT INTO card_field_values (card_id, field_id, value) VALUES ('new-23', 'yusen', 'false')").run();

    expect(priorityCardIds(db)).toEqual(new Set(["new-7"]));
    for (const day of ["2026-08-22", "2026-08-23", "2026-08-24", "2026-08-25"]) {
      const picked = newTracks(db, { now: `${day}T09:00:00+09:00`, limit: 2 }).map((t) => t.cardId);
      expect(picked[0], day).toBe("new-7");
      expect(picked).toHaveLength(2);
    }
    const all = newTracks(db, { now: NOW });
    expect(all[0]?.cardId).toBe("new-7");
    expect(all).toHaveLength(31);
    db.close();
  });

  it("`優先` pulls the FORWARD track only; the reverse keeps its own place — 2026-10-26", () => {
    const db = queueFixture();
    for (let i = 0; i < 30; i += 1) {
      db.prepare("INSERT INTO cards (id, deck_id, name, archived, pos) VALUES (?, 'kid', ?, 0, ?)").run(
        `new-${i}`,
        `new-${i}`,
        `new-${i}`,
      );
      db.prepare("INSERT INTO card_tracks (card_id, kind, due_at, reps) VALUES (?, 'forward', NULL, 0)").run(`new-${i}`);
    }
    db.prepare("INSERT INTO card_tracks (card_id, kind, due_at, reps) VALUES ('new-7', 'reverse', NULL, 0)").run();
    db.prepare("INSERT INTO templates (id, name) VALUES ('tango', '単語')").run();
    db.prepare(
      "INSERT INTO template_fields (template_id, id, name, type, pos, local) VALUES ('tango', 'yusen', '優先', 'boolean', 'z', 1)",
    ).run();
    db.prepare("UPDATE cards SET template_id = 'tango' WHERE id = 'new-7'").run();
    const key = (t: { cardId: string; kind: string }): string => `${t.cardId}/${t.kind}`;

    for (const day of ["2026-08-22", "2026-08-23", "2026-08-24", "2026-08-25"]) {
      const now = `${day}T09:00:00+09:00`;
      db.prepare("DELETE FROM card_field_values WHERE card_id = 'new-7'").run();
      const unflagged = newTracks(db, { now }).map(key);
      db.prepare("INSERT INTO card_field_values (card_id, field_id, value) VALUES ('new-7', 'yusen', 'true')").run();
      const flagged = newTracks(db, { now }).map(key);
      expect(flagged[0], day).toBe("new-7/forward");
      expect(flagged.slice(1), day).toEqual(unflagged.filter((k) => k !== "new-7/forward"));
    }
    db.close();
  });

  it("puts 3級 / 準2級 words in 日本語 after `優先` and before the rest — decision 53", () => {
    const db = queueFixture();
    const add = (id: string, deck: string) => {
      db.prepare("INSERT INTO cards (id, deck_id, name, archived, pos) VALUES (?, ?, ?, 0, ?)").run(id, deck, id, id);
      db.prepare("INSERT INTO card_tracks (card_id, kind, due_at, reps) VALUES (?, 'forward', NULL, 0)").run(id);
    };
    for (let i = 0; i < 20; i += 1) add(`学校${i}`, "kid");
    add("寡黙", "kid");
    add("抑制", "kid");
    add("寡黙English", "other");
    db.prepare("INSERT INTO templates (id, name) VALUES ('tango', '単語')").run();
    db.prepare(
      "INSERT INTO template_fields (template_id, id, name, type, pos, local) VALUES ('tango', 'yusen', '優先', 'boolean', 'z', 1)",
    ).run();
    db.prepare("UPDATE cards SET template_id = 'tango' WHERE id = '学校3'").run();
    db.prepare("INSERT INTO card_field_values (card_id, field_id, value) VALUES ('学校3', 'yusen', 'true')").run();

    for (const day of ["2026-08-22", "2026-08-23", "2026-08-24"]) {
      const picked = newTracks(db, { now: `${day}T09:00:00+09:00`, limit: 3 }).map((t) => t.cardId);
      expect(picked[0], day).toBe("学校3");
      expect(new Set(picked.slice(1)), day).toEqual(new Set(["寡黙", "抑制"]));
    }
    const all = newTracks(db, { now: NOW }).map((t) => t.cardId);
    expect(all.indexOf("寡黙English")).toBeGreaterThan(2);

    const set = (value: string) =>
      db.prepare("INSERT INTO settings (key, value) VALUES ('queue.exam-target', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").run(value);
    const firstThree = () =>
      newTracks(db, { now: "2026-08-22T09:00:00+09:00", limit: 3 }).map((t) => t.cardId);
    expect(examTarget(db)).toBe("準2");
    set("off");
    expect(examTarget(db)).toBe("off");
    let picked = firstThree();
    expect(picked[0]).toBe("学校3");
    expect(picked.includes("寡黙") && picked.includes("抑制")).toBe(false);
    set("2");
    picked = firstThree();
    expect(picked.slice(0, 2)).toEqual(["学校3", "寡黙"]);
    set("4級ぐらい");
    expect(examTarget(db)).toBe("準2");
    expect(new Set(firstThree().slice(1))).toEqual(new Set(["寡黙", "抑制"]));
    db.close();
  });

  it("swaps a word with an unlearned kanji for that kanji's card — decision 54", () => {
    const db = queueFixture();
    db.prepare("INSERT INTO templates (id, name) VALUES ('kanji', '漢字'), ('tango', '単語')").run();
    db.prepare(
      "INSERT INTO template_fields (template_id, id, name, type, pos, local) VALUES ('tango', 'yusen', '優先', 'boolean', 'z', 1)",
    ).run();
    const card = (id: string, name: string, template: string, deck = "kid") =>
      db.prepare("INSERT INTO cards (id, deck_id, name, template_id, archived, pos) VALUES (?, ?, ?, ?, 0, ?)").run(id, deck, name, template, id);
    const track = (cardId: string, kind: string, reps: number) =>
      db.prepare("INSERT INTO card_tracks (card_id, kind, due_at, reps) VALUES (?, ?, ?, ?)").run(
        cardId, kind, reps > 0 ? "2026-09-01T00:00:00+09:00" : null, reps,
      );
    for (let i = 0; i < 20; i += 1) {
      card(`filler-${i}`, `たべもの${i}`, "tango");
      track(`filler-${i}`, "forward", 0);
    }
    card("k-ko", "恒", "kanji");
    track("k-ko", "reverse", 0);
    track("k-ko", "forward", 0);
    card("k-kyu", "久", "kanji");
    track("k-kyu", "forward", 3);
    track("k-kyu", "reverse", 0);
    card("w-kokyu", "恒久", "tango");
    track("w-kokyu", "forward", 0);
    track("w-kokyu", "reverse", 0);
    card("w-eikyu", "永久", "tango");
    track("w-eikyu", "forward", 0);
    card("w-other", "恒久", "tango", "other");
    track("w-other", "forward", 0);
    db.prepare("INSERT INTO card_field_values (card_id, field_id, value) VALUES ('w-kokyu', 'yusen', 'true')").run();

    for (const day of ["2026-08-22", "2026-08-23", "2026-08-24"]) {
      const picked = newTracks(db, { now: `${day}T09:00:00+09:00`, limit: 3 });
      expect(picked[0]?.cardId, day).toBe("k-ko");
      expect(picked[0]?.kind, day).toBe("forward");
      expect(picked).toHaveLength(3);
    }
    const all = newTracks(db, { now: NOW }).map((t) => `${t.cardId}:${t.kind}`);
    expect(all.filter((id) => id.startsWith("w-kokyu"))).toEqual([]);
    expect(all.filter((id) => id === "k-ko:forward")).toHaveLength(1);
    expect(all).toContain("k-ko:reverse");
    expect(all).toContain("w-eikyu:forward");
    expect(all).toContain("w-other:forward");

    db.prepare("UPDATE card_tracks SET reps = 1, due_at = '2026-09-01T00:00:00+09:00' WHERE card_id = 'k-ko' AND kind = 'forward'").run();
    const after = newTracks(db, { now: NOW, limit: 1 }).map((t) => `${t.cardId}:${t.kind}`);
    expect(after).toEqual(["w-kokyu:forward"]);

    db.prepare("UPDATE card_tracks SET reps = 0, due_at = NULL WHERE card_id = 'k-ko'").run();
    db.prepare("UPDATE cards SET archived = 1 WHERE id = 'k-ko'").run();
    expect(newTracks(db, { now: NOW, limit: 1 }).map((t) => t.cardId)).toEqual(["w-kokyu"]);
    db.close();
  });

  it("chains: a 熟語 waits for the words it links to, and they wait for their kanji — decision 74", () => {
    const db = queueFixture();
    db.prepare("INSERT INTO templates (id, name) VALUES ('kanji', '漢字'), ('tango', '単語')").run();
    db.prepare(
      "INSERT INTO template_fields (template_id, id, name, type, pos, local) VALUES ('tango', 'ref', 'Reference', 'plain', 'b', 0)",
    ).run();
    const card = (id: string, name: string, template: string) =>
      db.prepare("INSERT INTO cards (id, deck_id, name, template_id, archived, pos) VALUES (?, 'kid', ?, ?, 0, ?)").run(id, name, template, id);
    const track = (cardId: string, kind: string, reps: number) =>
      db.prepare("INSERT INTO card_tracks (card_id, kind, due_at, reps) VALUES (?, ?, ?, ?)").run(
        cardId, kind, reps > 0 ? "2026-09-01T00:00:00+09:00" : null, reps,
      );
    const ref = (cardId: string, value: string) =>
      db.prepare("INSERT INTO card_field_values (card_id, field_id, value) VALUES (?, 'ref', ?)").run(cardId, value);
    // Every kanji of 活殺自在 is learned except 在.
    for (const [id, ch, reps] of [["k-katsu", "活", 2], ["k-satsu", "殺", 2], ["k-ji", "自", 2], ["k-zai", "在", 0]] as const) {
      card(id, ch, "kanji");
      track(id, "forward", reps);
    }
    card("w-jizai", "自在", "tango");
    track("w-jizai", "forward", 0);
    ref("w-jizai", "[[自|k-ji]]‎[[在|k-zai]]");
    card("y-kassatsu", "活殺自在", "tango");
    track("y-kassatsu", "forward", 0);
    ref("y-kassatsu", "[[活|k-katsu]]‎[[殺|k-satsu]]‎[[自在|w-jizai]]");
    const ids = () => newTracks(db, { now: NOW }).map((t) => t.cardId);

    // 在 first; neither the word nor the 熟語 yet.
    let picked = ids();
    expect(picked).toContain("k-zai");
    expect(picked).not.toContain("w-jizai");
    expect(picked).not.toContain("y-kassatsu");
    expect(picked.filter((id) => id === "k-zai")).toHaveLength(1);

    // 在 reviewed → 自在 comes, the 熟語 still waits for it.
    db.prepare("UPDATE card_tracks SET reps = 1, due_at = '2026-09-01T00:00:00+09:00' WHERE card_id = 'k-zai'").run();
    picked = ids();
    expect(picked).toContain("w-jizai");
    expect(picked).not.toContain("y-kassatsu");

    // 自在 reviewed → the 熟語 is free.
    db.prepare("UPDATE card_tracks SET reps = 1, due_at = '2026-09-01T00:00:00+09:00' WHERE card_id = 'w-jizai'").run();
    expect(ids()).toContain("y-kassatsu");

    // A link loop does not hang or drop both cards.
    card("a", "あ", "tango"); track("a", "forward", 0); ref("a", "[[い|b]]");
    card("b", "い", "tango"); track("b", "forward", 0); ref("b", "[[あ|a]]");
    picked = ids();
    expect(picked.includes("a") || picked.includes("b")).toBe(true);
    db.close();
  });

  it("forecasts forward only, and keeps the empty days", () => {
    const db = queueFixture();
    const forecast = reviewForecast(db, { now: NOW, days: 3 });
    expect(forecast).toEqual([
      { date: "2026-08-23", count: 1 },
      { date: "2026-08-24", count: 0 },
      { date: "2026-08-25", count: 0 },
    ]);
    expect(forecast.some((day) => day.date === "2026-08-22")).toBe(false);
    expect(() => reviewForecast(db, { now: NOW, days: 0 })).toThrow(RangeError);
    db.close();
  });
});

const describeCorpus = HAVE_EXPORTS ? describe : describe.skip;

describeCorpus("the real collection", () => {
  it("picks new tracks at random, unpaired, and stably within a day", () => {
    const db = openDatabase(MEMORY);
    importExportDirs(db, EXPORT_DIRS);

    const morning = newTracks(db, { now: "2026-08-22T02:00:00+09:00", limit: 10 });
    const evening = newTracks(db, { now: "2026-08-22T20:00:00+09:00", limit: 10 });
    const tomorrow = newTracks(db, { now: "2026-08-23T10:00:00+09:00", limit: 10 });

    expect(morning).toHaveLength(10);

    expect(evening.map((t) => t.trackId)).toEqual(morning.map((t) => t.trackId));

    expect(tomorrow.map((t) => t.trackId)).not.toEqual(morning.map((t) => t.trackId));

    expect(new Set(morning.map((t) => t.cardId)).size).toBe(10);

    const all = newTracks(db, {});
    expect(all.length).toBeGreaterThan(3_000);
    const ids = all.map((t) => t.trackId).sort((a, b) => a - b);
    const cutoff = ids[Math.floor(ids.length * 0.1)] as number;
    expect(morning.filter((t) => t.trackId <= cutoff).length).toBeLessThan(10);

    db.close();
  });

  it("REGRESSION: reports the queue the export actually implies", () => {
    const db = openDatabase(MEMORY);
    importExportDirs(db, EXPORT_DIRS);

    const tracks = db.prepare("SELECT count(*) AS n FROM card_tracks").get() as { n: number };
    expect(tracks.n).toBe(13_393);

    const counts = queueCounts(db, { now: "2026-08-22T09:00:00+09:00" });
    expect(counts).toEqual({
      due: 76,
      overdue: 76,
      fresh: 3_907,
      scheduled: 8_940,
      dormant: 0,
      asOf: "2026-08-22",
    });

    const withArchived = db
      .prepare(
        `SELECT count(*) AS n FROM card_tracks t JOIN cards c ON c.id = t.card_id
          WHERE t.dormant = 0 AND t.due_at IS NOT NULL AND substr(t.due_at, 1, 10) <= '2026-08-22'`,
      )
      .get() as { n: number };
    expect(withArchived.n - counts.due).toBe(36);

    const retentions = db
      .prepare("SELECT DISTINCT target_retention AS r FROM deck_target_retention_resolved")
      .all() as { r: number }[];
    expect(retentions).toEqual([{ r: TARGET_RETENTION }]);

    const [first] = dueTracks(db, { now: "2026-08-22T09:00:00+09:00", limit: 1 });
    expect(first).toBeDefined();
    const graded = gradeTrack(db, {
      trackId: (first as { trackId: number }).trackId,
      remembered: 1,
      reviewedAt: "2026-08-22T09:05:00+09:00",
    });
    expect(graded.memorySource).toBe("seeded");
    expect(graded.intervalDays).toBeGreaterThanOrEqual(1);
    expect(graded.cappedIntervalDays).toBeLessThanOrEqual(MAX_INTERVAL_DAYS);
    expect(graded.intervalDays).toBeLessThanOrEqual(
      Math.round(MAX_INTERVAL_DAYS * (1 + INTERVAL_FUZZ)),
    );
    expect(db.prepare("SELECT count(*) AS n FROM reviews").get()).toEqual({ n: 103_111 });
    expect(auditRows(db)).toEqual([]);
    db.close();
  }, 120_000);
});

describe("the FY2020 漢検 table", () => {
  it("has the 協会's per-level counts and every 常用漢字 exactly once", () => {
    const counts = Object.fromEntries(KANKEN_LEVELS.map(([level, kanji]) => [level, [...kanji].length]));
    expect(counts).toEqual({
      "10": 80, "9": 160, "8": 200, "7": 202, "6": 193, "5": 191,
      "4": 313, "3": 284, "準2": 328, "2": 185,
    });
    const all = KANKEN_LEVELS.flatMap(([, kanji]) => [...kanji]);
    expect(all).toHaveLength(2_136);
    expect(new Set(all).size).toBe(2_136);
  });

  it("puts all 57 kanji the 2020 change moved at their NEW level", () => {
    const moved: Record<string, string> = {
      "7": "茨媛岡熊埼鹿栃奈梨阪阜潟佐崎滋縄岐香井沖城賀群徳富",
      "6": "囲紀喜救型航告殺士史象賞貯停堂得毒費粉脈歴",
      "5": "恩券承舌銭退敵俵預胃腸",
    };
    let n = 0;
    for (const [level, kanji] of Object.entries(moved)) {
      for (const ch of kanji) {
        expect(kankenLevel(ch), ch).toBe(level);
        n += 1;
      }
    }
    expect(n).toBe(57);
  });

  it("finds a level under either codepoint of the four variant kanji", () => {
    for (const [typed, joyo] of [["叱", "𠮟"], ["填", "塡"], ["頬", "頰"], ["剥", "剝"]] as const) {
      expect(kankenLevel(typed), typed).not.toBeNull();
      expect(kankenLevel(typed)).toBe(kankenLevel(joyo));
    }
    expect(kankenLevel("あ")).toBeNull();
    const jun2 = examTierLevels("準2");
    expect(hasExamTierKanji("寡黙", jun2)).toBe(true);
    expect(hasExamTierKanji("学校", jun2)).toBe(false);
    expect(hasExamTierKanji("寡黙", examTierLevels("off"))).toBe(false);
  });

  it("maps each exam target to the level it adds and the one below", () => {
    expect([...examTierLevels("off")]).toEqual([]);
    expect([...examTierLevels("3")]).toEqual(["4", "3"]);
    expect([...examTierLevels("準2")]).toEqual(["3", "準2"]);
    expect([...examTierLevels("2")]).toEqual(["準2", "2"]);
  });
});
