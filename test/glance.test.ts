import Database from "better-sqlite3";
import { describe, expect, it } from "vitest";

import { openDatabase } from "../src/db/index.js";
import { collectGlance, compareDeckPaths, shiftDate, shiftMonth, type Glance } from "../src/dashboard/index.js";
import { LEFT_OPEN_MS, spokenTime } from "../src/dashboard/active-time.js";
import { heatDates } from "../src/dashboard/heat.js";
import { rangeView } from "../src/dashboard/ranges.js";
import { recallOf } from "../src/dashboard/recall.js";

const fortnight = (g: Glance) =>
  rangeView(g.days, g.today.date, "14d").bars.map((bar) => ({ ...bar, date: bar.from }));

const CORPUS = "build/hashigo.db";

const VIEW_LOCAL_DATE = `date(datetime(reviewed_at, printf('%+d minutes', tz_offset_minutes)))`;

function corpus(): Database.Database | null {
  try {
    return new Database(CORPUS, { readonly: true, fileMustExist: true });
  } catch {
    return null;
  }
}

describe("the substring shortcut", () => {
  it("AGREES WITH `review_log` ON EVERY ROW OF THE REAL CORPUS", () => {
    const db = corpus();
    if (db === null) return;
    try {
      const bad = db
        .prepare(
          `SELECT count(*) AS n FROM reviews
            WHERE substr(reviewed_at, 1, 10) <> ${VIEW_LOCAL_DATE}`,
        )
        .get() as { n: number };
      const total = (db.prepare("SELECT count(*) AS n FROM reviews").get() as { n: number }).n;
      expect(total).toBeGreaterThan(100_000);
      expect(
        bad.n,
        "substr(reviewed_at,1,10) is only the local date while tz_offset_minutes " +
          "matches the offset in the string. It no longer does.",
      ).toBe(0);
    } finally {
      db.close();
    }
  });

  it("holds for a row whose offset is NOT +09:00", () => {
    const db = openDatabase(":memory:");
    try {
      db.prepare("INSERT INTO decks (id, name) VALUES ('d', 'D')").run();
      db.prepare("INSERT INTO cards (id, deck_id) VALUES ('c', 'd')").run();
      db.prepare("INSERT INTO card_tracks (card_id, kind) VALUES ('c', 'forward')").run();
      const track = (
        db.prepare("SELECT id FROM card_tracks WHERE card_id = 'c'").get() as { id: number }
      ).id;
      const rows: readonly (readonly [string, number])[] = [
        ["2026-08-18T23:30:00+09:00", 540],
        ["2026-08-18T00:30:00+09:00", 540],
        ["2026-08-18T23:30:00+01:00", 60],
        ["2026-08-18T00:30:00-05:00", -300],
      ];
      for (const [at, offset] of rows) {
        db.prepare(
          `INSERT INTO reviews (track_id, reviewed_at, tz_offset_minutes, time_unknown,
                                remembered, elapsed_days, scheduled_days,
                                next_scheduled_days, due_at, source)
           VALUES (?, ?, ?, 0, 1, 1, 1, 2, '2026-08-20T00:00:00+09:00', 'local')`,
        ).run(track, at, offset);
      }
      const bad = db
        .prepare(
          `SELECT count(*) AS n FROM reviews
            WHERE substr(reviewed_at, 1, 10) <> ${VIEW_LOCAL_DATE}`,
        )
        .get() as { n: number };
      expect(bad.n).toBe(0);
    } finally {
      db.close();
    }
  });
});

describe("a day's % remembered leaves out a new card's first press", () => {
  it("counts the press in the reviews and not in the recall — 2026-10-29", () => {
    const db = openDatabase(":memory:");
    try {
      db.prepare("INSERT INTO decks (id, name) VALUES ('d', 'D')").run();
      db.prepare("INSERT INTO cards (id, deck_id) VALUES ('new', 'd'), ('old', 'd')").run();
      db.prepare("INSERT INTO card_tracks (card_id, kind) VALUES ('new', 'forward'), ('old', 'forward')").run();
      const id = (card: string) =>
        (db.prepare("SELECT id FROM card_tracks WHERE card_id = ?").get(card) as { id: number }).id;
      const review = db.prepare(
        `INSERT INTO reviews (track_id, reviewed_at, tz_offset_minutes, time_unknown,
                              remembered, elapsed_days, scheduled_days,
                              next_scheduled_days, due_at, source)
         VALUES (?, ?, 540, 0, ?, 1, 1, 2, '2026-10-30T00:00:00+09:00', 'local')`,
      );
      review.run(id("old"), "2026-10-20T09:00:00+09:00", 1);
      review.run(id("old"), "2026-10-29T09:00:00+09:00", 1);
      review.run(id("new"), "2026-10-29T09:05:00+09:00", 0);

      const g = collectGlance(db as never, { today: "2026-10-29" });
      const day = fortnight(g).at(-1)!;
      expect(day).toMatchObject({ reviews: 2, remembered: 1, firsts: 1, firstsRemembered: 0 });
      expect(recallOf(day)).toBe(1);
      const first = fortnight(g).find((d) => d.date === "2026-10-20")!;
      expect(first).toMatchObject({ reviews: 1, firsts: 1 });
      expect(recallOf(first)).toBeNull();
    } finally {
      db.close();
    }
  });
});

describe("active time — 2026-12-31", () => {
  it("adds up the time on cards, and leaves out a card left open over 5 minutes", () => {
    const db = openDatabase(":memory:");
    try {
      db.prepare("INSERT INTO decks (id, name) VALUES ('d', 'D')").run();
      db.prepare("INSERT INTO cards (id, deck_id) VALUES ('c', 'd')").run();
      const track = (db.prepare("INSERT INTO card_tracks (card_id, kind) VALUES ('c', 'forward') RETURNING id").get() as { id: number }).id;
      const review = db.prepare(
        `INSERT INTO reviews (track_id, reviewed_at, tz_offset_minutes, time_unknown,
                              remembered, elapsed_days, scheduled_days,
                              next_scheduled_days, due_at, duration_ms, source)
         VALUES (?, ?, 540, 0, 1, 1, 1, 2, '2027-01-02T00:00:00+09:00', ?, 'local')`,
      );
      review.run(track, "2026-12-30T09:00:00+09:00", 30_000);
      review.run(track, "2026-12-31T09:00:00+09:00", 40_000);
      review.run(track, "2026-12-31T09:10:00+09:00", LEFT_OPEN_MS);
      review.run(track, "2026-12-31T10:20:00+09:00", LEFT_OPEN_MS + 1);
      review.run(track, "2026-12-31T10:21:00+09:00", null);

      const g = collectGlance(db as never, { today: "2026-12-31" });
      expect(g.today).toMatchObject({ reviews: 4, activeMs: 340_000, leftOpen: 1 });
      expect(fortnight(g).at(-1)).toMatchObject({ activeMs: 340_000, leftOpen: 1 });
      expect(fortnight(g).at(-2)).toMatchObject({ activeMs: 30_000, leftOpen: 0 });
      expect(fortnight(g).at(-3)).toMatchObject({ activeMs: 0, leftOpen: 0 });
    } finally {
      db.close();
    }
  });

  it("reads as hours and minutes", () => {
    expect([0, 20_000, 60_000, 3_570_000, 5_052_000].map(spokenTime)).toEqual([
      "0 min",
      "under 1 min",
      "1 min",
      "1h 0m",
      "1h 24m",
    ]);
  });
});

describe("new tracks per day, against the daily limit — 2026-11-30", () => {
  it("carries the limit, and a day with no study is a zero, not a gap", () => {
    const db = openDatabase(":memory:");
    try {
      db.prepare("INSERT INTO settings (key, value) VALUES ('new.limit', '15')").run();
      db.prepare("INSERT INTO decks (id, name) VALUES ('d', 'D')").run();
      const review = db.prepare(
        `INSERT INTO reviews (track_id, reviewed_at, tz_offset_minutes, time_unknown,
                              remembered, elapsed_days, scheduled_days,
                              next_scheduled_days, due_at, source)
         VALUES (?, ?, 540, 0, 1, 1, 1, 2, '2026-12-02T00:00:00+09:00', 'local')`,
      );
      for (let i = 0; i < 3; i += 1) {
        db.prepare("INSERT INTO cards (id, deck_id) VALUES (?, 'd')").run(`c${i}`);
        const track = (db.prepare("INSERT INTO card_tracks (card_id, kind) VALUES (?, 'forward') RETURNING id").get(`c${i}`) as { id: number }).id;
        review.run(track, `2026-11-28T09:0${i}:00+09:00`);
        if (i === 0) review.run(track, "2026-11-30T09:00:00+09:00");
      }
      const g = collectGlance(db as never, { today: "2026-11-30" });
      expect(g.newLimit).toBe(15);
      expect(fortnight(g)).toHaveLength(14);
      const on = (date: string) => fortnight(g).find((d) => d.date === date)!;
      expect(on("2026-11-28").firsts).toBe(3);
      expect(on("2026-11-29")).toMatchObject({ reviews: 0, firsts: 0 });
      expect(on("2026-11-30")).toMatchObject({ reviews: 1, firsts: 0 });
    } finally {
      db.close();
    }
  });
});

describe("the glance", () => {
  it("agrees with the database it was derived from", () => {
    const db = corpus();
    if (db === null) return;
    try {
      const g = collectGlance(db as never);

      const all = db
        .prepare("SELECT count(*) AS n, sum(remembered) AS ok FROM reviews")
        .get() as { n: number; ok: number };
      expect(g.allTime.reviews).toBe(all.n);
      expect(g.allTime.reviews).toBe(103_110);
      expect(g.allTime.remembered / g.allTime.reviews).toBeCloseTo(0.9624, 4);
      const firsts = db
        .prepare("SELECT count(DISTINCT track_id) AS n FROM reviews")
        .get() as { n: number };
      expect(g.allTime.firsts).toBe(firsts.n);

      const cards = (db.prepare("SELECT count(*) AS n FROM cards").get() as { n: number }).n;
      expect(g.collection.cards).toBe(cards);
      expect(g.collection.live).toBeLessThanOrEqual(g.collection.tracks);

      expect(fortnight(g)).toHaveLength(14);
      for (let i = 1; i < fortnight(g).length; i += 1) {
        expect(fortnight(g)[i]!.date).toBe(shiftDate(fortnight(g)[i - 1]!.date, 1));
      }
      expect(fortnight(g).at(-1)!.date).toBe(g.today.date);

      expect(g.forecast).toHaveLength(14);
      expect(g.forecast[0]!.date).toBe(shiftDate(g.today.date, 1));
    } finally {
      db.close();
    }
  });

  it("counts a streak back from the last ACTIVE day, not from today", () => {
    const db = openDatabase(":memory:");
    try {
      db.prepare("INSERT INTO decks (id, name) VALUES ('d', 'D')").run();
      db.prepare("INSERT INTO cards (id, deck_id) VALUES ('c', 'd')").run();
      db.prepare("INSERT INTO card_tracks (card_id, kind) VALUES ('c', 'forward')").run();
      const track = (
        db.prepare("SELECT id FROM card_tracks WHERE card_id = 'c'").get() as { id: number }
      ).id;
      const add = (date: string): void => {
        db.prepare(
          `INSERT INTO reviews (track_id, reviewed_at, tz_offset_minutes, time_unknown,
                                remembered, elapsed_days, scheduled_days,
                                next_scheduled_days, due_at, source)
           VALUES (?, ?, 540, 0, 1, 1, 1, 2, '2026-09-01T00:00:00+09:00', 'local')`,
        ).run(track, `${date}T10:00:00+09:00`);
      };

      add("2026-08-20");
      add("2026-08-24");
      add("2026-08-25");
      add("2026-08-26");

      expect(collectGlance(db, { today: "2026-08-26" }).streakDays).toBe(3);
      expect(collectGlance(db, { today: "2026-08-27" }).streakDays).toBe(3);
      expect(collectGlance(db, { today: "2026-08-28" }).streakDays).toBe(0);
    } finally {
      db.close();
    }
  });

  it("is empty-safe — a database with no reviews must not divide by zero", () => {
    const db = openDatabase(":memory:");
    try {
      const g = collectGlance(db, { today: "2026-08-26" });
      expect(g.allTime.reviews).toBe(0);
      expect(recallOf(g.allTime)).toBeNull();
      expect(g.allTime.firstDate).toBeNull();
      expect(recallOf(g.last30)).toBeNull();
      expect(g.streakDays).toBe(0);
      expect(fortnight(g)).toHaveLength(14);
      expect(fortnight(g).every((day) => day.reviews === 0)).toBe(true);
    } finally {
      db.close();
    }
  });
});

describe("learned", () => {
  it("counts `reps > 0`, and is NOT `live - fresh`", () => {
    const db = openDatabase(":memory:");
    try {
      db.prepare("INSERT INTO decks (id, name) VALUES ('d', 'D')").run();
      for (const id of ["a", "b", "c"]) {
        db.prepare("INSERT INTO cards (id, deck_id) VALUES (?, 'd')").run(id);
      }
      db.prepare("INSERT INTO card_tracks (card_id, kind) VALUES ('a', 'forward')").run();
      db.prepare(
        `INSERT INTO card_tracks (card_id, kind, due_at, reps)
         VALUES ('b', 'forward', '2026-09-01T00:00:00+09:00', 0)`,
      ).run();
      db.prepare(
        `INSERT INTO card_tracks (card_id, kind, due_at, reps)
         VALUES ('c', 'forward', '2026-09-01T00:00:00+09:00', 4)`,
      ).run();

      const g = collectGlance(db, { today: "2026-08-26" });
      expect(g.collection.live).toBe(3);
      expect(g.collection.learned).toBe(1);
      expect(g.today.fresh).toBe(1);
      expect(g.collection.live - g.today.fresh).toBe(2);
    } finally {
      db.close();
    }
  });

  it("agrees with the corpus, and the deck rows sum to the headline", () => {
    const db = corpus();
    if (db === null) return;
    try {
      const g = collectGlance(db as never);

      const direct = db
        .prepare(
          `SELECT count(*) AS live, sum(CASE WHEN t.reps > 0 THEN 1 ELSE 0 END) AS learned
             FROM card_tracks t JOIN cards c ON c.id = t.card_id
            WHERE t.dormant = 0 AND c.archived = 0`,
        )
        .get() as { live: number; learned: number };
      expect(g.collection.live).toBe(direct.live);
      expect(g.collection.learned).toBe(direct.learned);
      expect(g.collection.learned).toBeLessThanOrEqual(g.collection.live);

      const roots = g.decks.filter((deck) => deck.depth === 0);
      expect(roots.length).toBeGreaterThan(0);
      expect(roots.reduce((sum, deck) => sum + deck.live, 0)).toBe(g.collection.live);
      expect(roots.reduce((sum, deck) => sum + deck.learned, 0)).toBe(g.collection.learned);

      for (const deck of g.decks) {
        expect(deck.learned).toBeLessThanOrEqual(deck.live);
        expect(deck.wellKnown).toBeLessThanOrEqual(deck.learned);
        expect(deck.depth).toBeGreaterThanOrEqual(0);
      }
      const paths = g.decks.map((deck) => deck.path);
      expect([...paths].sort(compareDeckPaths)).toEqual(paths);
    } finally {
      db.close();
    }
  });

  it("carries a cumulative that ends exactly at the headline", () => {
    const db = corpus();
    if (db === null) return;
    try {
      const g = collectGlance(db as never);

      expect(g.learnedByMonth).toHaveLength(12);
      for (let i = 1; i < g.learnedByMonth.length; i += 1) {
        expect(g.learnedByMonth[i]!.month).toBe(shiftMonth(g.learnedByMonth[i - 1]!.month, 1));
      }
      expect(g.learnedByMonth.at(-1)!.month).toBe(g.today.date.slice(0, 7));

      expect(g.learnedByMonth.at(-1)!.cumulative).toBe(g.collection.learned);
      for (let i = 1; i < g.learnedByMonth.length; i += 1) {
        const previous = g.learnedByMonth[i - 1]!;
        const current = g.learnedByMonth[i]!;
        expect(current.cumulative).toBe(previous.cumulative + current.learned);
      }
    } finally {
      db.close();
    }
  });

  it("is empty-safe, and the months still run", () => {
    const db = openDatabase(":memory:");
    try {
      const g = collectGlance(db, { today: "2026-08-26" });
      expect(g.collection.learned).toBe(0);
      expect(g.decks).toEqual([]);
      expect(g.learnedByMonth).toHaveLength(12);
      expect(g.learnedByMonth.every((month) => month.learned === 0)).toBe(true);
      expect(g.learnedByMonth.every((month) => month.cumulative === 0)).toBe(true);
      expect(g.learnedByMonth.at(-1)!.month).toBe("2026-08");
    } finally {
      db.close();
    }
  });
});

describe("ranges, against the period before — 2026-12-31", () => {
  const day = (date: string, reviews: number) => ({
    date, reviews, remembered: reviews, firsts: 0, firstsRemembered: 0, activeMs: 1000, leftOpen: 0,
  });

  it("14 days and 12 weeks end today and compare with the same length just before", () => {
    const days = [day("2026-12-04", 100), day("2026-12-17", 5), day("2026-12-18", 7), day("2026-12-31", 2)];
    const fortnightView = rangeView(days, "2026-12-31", "14d");
    expect(fortnightView.bars).toHaveLength(14);
    expect(fortnightView.total).toMatchObject({ from: "2026-12-18", to: "2026-12-31", reviews: 9 });
    expect(fortnightView.before).toMatchObject({ from: "2026-12-04", to: "2026-12-17", reviews: 105 });

    const weeks = rangeView(days, "2026-12-31", "12w");
    expect(weeks.bars).toHaveLength(12);
    expect(weeks.bars.at(-1)).toMatchObject({ from: "2026-12-25", to: "2026-12-31", reviews: 2 });
    expect(weeks.bars.reduce((sum, bar) => sum + bar.reviews, 0)).toBe(weeks.total.reviews);
    expect(shiftDate(weeks.before.to, 1)).toBe(weeks.total.from);
  });

  it("12 months compares with the same dates a year earlier, not a full month against a part", () => {
    const days = [day("2025-06-10", 4), day("2025-06-20", 50), day("2026-06-10", 3)];
    const view = rangeView(days, "2026-06-15", "12m");
    expect(view.bars).toHaveLength(12);
    expect(view.bars.at(-1)).toMatchObject({ from: "2026-06-01", to: "2026-06-15", reviews: 3 });
    expect(view.before).toMatchObject({ from: "2024-07-01", to: "2025-06-15", reviews: 4 });
    expect(view.total).toMatchObject({ from: "2025-07-01", to: "2026-06-15", reviews: 3 });
  });

  it("the year chart starts on a Monday and ends today", () => {
    for (const today of ["2026-12-31", "2027-01-03", "2027-01-04"]) {
      const dates = heatDates(today);
      expect(new Date(`${dates[0]}T00:00:00Z`).getUTCDay()).toBe(1);
      expect(dates.at(-1)).toBe(today);
      expect(dates.length).toBeGreaterThanOrEqual(365);
      expect(dates.length).toBeLessThanOrEqual(371);
    }
  });
});

describe("well known", () => {
  it("is learned, with a year or more between reviews", () => {
    const db = openDatabase(":memory:");
    try {
      db.prepare("INSERT INTO decks (id, name) VALUES ('d', 'D')").run();
      const rows = [["a", 4, 364], ["b", 4, 365], ["c", 0, 400]] as const;
      for (const [id, reps, days] of rows) {
        db.prepare("INSERT INTO cards (id, deck_id) VALUES (?, 'd')").run(id);
        db.prepare(
          "INSERT INTO card_tracks (card_id, kind, reps, scheduled_days) VALUES (?, 'forward', ?, ?)",
        ).run(id, reps, days);
      }
      expect(collectGlance(db, { today: "2026-12-31" }).decks[0]).toMatchObject({
        live: 3,
        learned: 2,
        wellKnown: 1,
      });
    } finally {
      db.close();
    }
  });
});

describe("shiftMonth", () => {
  it("does not lose a month when today is the 31st", () => {
    expect(shiftMonth("2026-08", -1)).toBe("2026-07");
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
    expect(shiftMonth("2026-03", -11)).toBe("2025-04");
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftMonth("2026-08", 0)).toBe("2026-08");
  });
});

describe("compareDeckPaths", () => {
  it("orders numbered chapters as numbers, the way 基本情報's 21 read", () => {
    const shuffled = ["基本情報/第10章", "基本情報/第2章", "基本情報/第1章", "基本情報/第21章", "基本情報/科目B"];
    const sorted = [...shuffled].sort(compareDeckPaths).filter((path) => path.includes("第"));
    expect(sorted).toEqual([
      "基本情報/第1章",
      "基本情報/第2章",
      "基本情報/第10章",
      "基本情報/第21章",
    ]);
  });

  it("moves NOTHING but the numbers — kanji keep their code-point order", () => {
    const tree = ["日本語/単語", "日本語/原神", "日本語/数字", "日本語/文法", "日本語/漢字", "日本語/言葉"];
    expect([...tree].reverse().sort(compareDeckPaths)).toEqual(tree);
  });

  it("keeps a parent immediately before its children, whatever the sibling's characters", () => {
    const sorted = ["日本語/単語/ビジネス", "日本語 extra", "日本語/単語", "日本語"].sort(compareDeckPaths);
    expect(sorted.indexOf("日本語")).toBe(sorted.indexOf("日本語/単語") - 1);
    expect(sorted.indexOf("日本語/単語")).toBe(sorted.indexOf("日本語/単語/ビジネス") - 1);
  });
});
