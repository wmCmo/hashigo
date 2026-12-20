import { describe, expect, it } from "vitest";

import { createCard } from "../src/cards/index.js";
import { MEMORY, openDatabase, type Db } from "../src/db/index.js";
import { gradeTrack } from "../src/scheduler/index.js";
import {
  deltaPayload,
  exportEditDelta,
  exportSync,
  indexPayload,
  maxLocalReviewId,
  mergeSync,
  type SyncDelta,
  type SyncPayload,
} from "../src/sync/index.js";

const EPOCH = "2020-01-01T00:00:00.000Z";
const NOW = "2026-11-10T12:00:00.000Z";
const LATER = "2026-11-10T13:00:00.000Z";
const CARDS = 200;

function device(): Db {
  const db = openDatabase(MEMORY);
  db.prepare("INSERT INTO decks (id, name, updated_at) VALUES ('d', '日本語', ?)").run(EPOCH);
  db.prepare("INSERT INTO decks (id, name, updated_at) VALUES ('n', '数字', ?)").run(EPOCH);
  db.prepare(
    "INSERT INTO templates (id, name, content, updated_at) VALUES ('tango', '単語', '<<単語>>', ?)",
  ).run(EPOCH);
  const field = db.prepare(
    `INSERT INTO template_fields (template_id, id, name, type, pos, updated_at)
     VALUES ('tango', ?, ?, ?, ?, ?)`,
  );
  field.run("name", "単語", "plain", "a", EPOCH);
  field.run("imi", "意味", "plain", "b", EPOCH);
  field.run("reading", "Reading", "boolean", "c", EPOCH);
  db.prepare("INSERT INTO settings (key, value, updated_at) VALUES ('queue.new-per-day', '10', ?)").run(EPOCH);
  const card = db.prepare(
    "INSERT INTO cards (id, deck_id, template_id, name, updated_at) VALUES (?, 'd', 'tango', ?, ?)",
  );
  const value = db.prepare("INSERT INTO card_field_values (card_id, field_id, value) VALUES (?, ?, ?)");
  const track = db.prepare("INSERT INTO card_tracks (card_id, kind) VALUES (?, 'forward')");
  for (let i = 0; i < CARDS; i += 1) {
    const id = `imp${String(i).padStart(4, "0")}`;
    card.run(id, `言葉${i}`, EPOCH);
    value.run(id, "name", `言葉${i}`);
    value.run(id, "imi", `meaning number ${i}, long enough to look like a real one`);
    value.run(id, "reading", i % 3 === 0 ? "true" : "false");
    track.run(id);
  }
  db.prepare("UPDATE cards SET archived = 1 WHERE id = 'imp0007'").run();
  return db;
}

function dump(db: Db): unknown {
  const all = (sql: string): unknown[] => db.prepare(sql).all();
  return {
    cards: all(
      `SELECT id, deck_id, template_id, name, archived, pinned, voice, local, updated_at
         FROM cards ORDER BY id`,
    ),
    values: all("SELECT card_id, field_id, value FROM card_field_values ORDER BY card_id, field_id"),
    tracks: all(
      `SELECT card_id, kind, due_at, reps, lapses, last_reviewed_at, scheduler_state
         FROM card_tracks ORDER BY card_id, kind`,
    ),
    reviews: all(
      `SELECT t.card_id, t.kind, r.reviewed_at, r.remembered, r.source
         FROM reviews r JOIN card_tracks t ON t.id = r.track_id ORDER BY 1, 2, 3`,
    ),
    templates: all("SELECT id, name, content, updated_at FROM templates ORDER BY id"),
    fields: all(
      `SELECT template_id, id, name, type, source_field_id, options, pos, local, updated_at
         FROM template_fields ORDER BY template_id, id`,
    ),
    decks: all("SELECT id, archived, voice, updated_at FROM decks ORDER BY id"),
    settings: all("SELECT key, value FROM settings ORDER BY key"),
  };
}

const bytes = (value: unknown): number => new TextEncoder().encode(JSON.stringify(value)).length;

function synced(): { laptop: Db; phone: Db; base: SyncPayload; sent: Record<string, string> } {
  const laptop = device();
  const phone = device();
  const base = exportSync(laptop, NOW);
  mergeSync(phone, base);
  return { laptop, phone, base, sent: indexPayload(base) };
}

function equivalent(laptop: Db, phone: () => Db, sent: Record<string, string>): SyncDelta {
  const { delta } = exportEditDelta(laptop, 0, sent, NOW);
  const byDelta = phone();
  const byFull = phone();
  mergeSync(byDelta, deltaPayload(delta, NOW));
  mergeSync(byFull, exportSync(laptop, NOW));
  expect(dump(byDelta)).toEqual(dump(byFull));
  return delta;
}

const phoneFrom =
  (base: SyncPayload, after: (db: Db) => void = () => {}) =>
  (): Db => {
    const db = device();
    mergeSync(db, base);
    after(db);
    return db;
  };

describe("an edit travels as a delta, not as the whole base", () => {
  it("ONE NEW CARD carries that card and nothing else — and merges to where the full base would", () => {
    const { laptop, base, sent } = synced();
    const made = createCard(laptop, {
      deckId: "d",
      templateId: "tango",
      name: "停滞",
      values: { imi: "stagnation", reading: "false" },
    });
    const delta = equivalent(laptop, phoneFrom(base), sent);

    expect(delta.edits?.cardFlags.map((f) => f.cardId)).toEqual([made.cardId]);
    expect(delta.edits?.localCards.map((c) => c.id)).toEqual([made.cardId]);
    expect(new Set(delta.edits?.fieldValues.map((v) => v.cardId))).toEqual(new Set([made.cardId]));
    expect(delta.edits?.templates).toEqual([]);
    expect(delta.edits?.localFields).toEqual([]);
    expect(delta.edits?.deckFlags).toEqual([]);
    expect(delta.edits?.settings).toEqual([]);
    expect(bytes(delta)).toBeLessThan(2_000);
    expect(bytes(exportSync(laptop, NOW))).toBeGreaterThan(40 * bytes(delta));
  });

  it("the new card arrives whole on the phone: its values, its track, its clock", () => {
    const { laptop, phone, sent } = synced();
    const made = createCard(laptop, { deckId: "d", templateId: "tango", name: "停滞", values: { imi: "stagnation" } });
    const { delta } = exportEditDelta(laptop, 0, sent, NOW);
    mergeSync(phone, deltaPayload(delta, NOW));
    expect(phone.prepare("SELECT value FROM card_field_values WHERE card_id = ? AND field_id = 'imi'").get(made.cardId)).toEqual({ value: "stagnation" });
    expect(phone.prepare("SELECT reps, due_at FROM card_tracks WHERE card_id = ?").all(made.cardId)).toEqual([{ reps: 0, due_at: null }]);
    expect(phone.prepare("SELECT local FROM cards WHERE id = ?").get(made.cardId)).toEqual({ local: 1 });
  });

  it("a field value edited on an IMPORTED card carries that card's group only", () => {
    const { laptop, base, sent } = synced();
    laptop.prepare("UPDATE card_field_values SET value = '停滞' WHERE card_id = 'imp0042' AND field_id = 'imi'").run();
    laptop.prepare("UPDATE cards SET updated_at = ? WHERE id = 'imp0042'").run(NOW);
    const delta = equivalent(laptop, phoneFrom(base), sent);
    expect(delta.edits?.cardFlags.map((f) => f.cardId)).toEqual(["imp0042"]);
    expect(delta.edits?.fieldValues.map((v) => v.fieldId).sort()).toEqual(["imi", "name", "reading"]);
  });

  it("the phone's NEWER edit to the same card is kept — card-level LWW, exactly as the full base", () => {
    const { laptop, base, sent } = synced();
    laptop.prepare("UPDATE card_field_values SET value = 'laptop' WHERE card_id = 'imp0042' AND field_id = 'imi'").run();
    laptop.prepare("UPDATE cards SET updated_at = ? WHERE id = 'imp0042'").run(NOW);
    const phoneEdited = phoneFrom(base, (db) => {
      db.prepare("UPDATE card_field_values SET value = 'phone' WHERE card_id = 'imp0042' AND field_id = 'imi'").run();
      db.prepare("UPDATE cards SET updated_at = ? WHERE id = 'imp0042'").run(LATER);
    });
    equivalent(laptop, phoneEdited, sent);
    const phone = phoneEdited();
    mergeSync(phone, deltaPayload(exportEditDelta(laptop, 0, sent, NOW).delta, NOW));
    expect(phone.prepare("SELECT value FROM card_field_values WHERE card_id = 'imp0042' AND field_id = 'imi'").get()).toEqual({ value: "phone" });
  });

  it("an UNARCHIVE travels — the flag row is present, so a cleared flag is not an absence", () => {
    const { laptop, phone, base, sent } = synced();
    expect(phone.prepare("SELECT archived FROM cards WHERE id = 'imp0007'").get()).toEqual({ archived: 1 });
    laptop.prepare("UPDATE cards SET archived = 0, updated_at = ? WHERE id = 'imp0007'").run(NOW);
    const delta = equivalent(laptop, phoneFrom(base), sent);
    mergeSync(phone, deltaPayload(delta, NOW));
    expect(phone.prepare("SELECT archived FROM cards WHERE id = 'imp0007'").get()).toEqual({ archived: 0 });
  });

  it("an archive with its cardState row never travels without the flag row (the 2026-10-22 re-archive)", () => {
    const { laptop, base, sent } = synced();
    laptop.prepare("UPDATE cards SET archived = 1, updated_at = ? WHERE id = 'imp0099'").run(NOW);
    const phoneEdited = phoneFrom(base, (db) => {
      db.prepare("UPDATE cards SET archived = 0, updated_at = ? WHERE id = 'imp0007'").run(LATER);
    });
    const delta = equivalent(laptop, phoneEdited, sent);
    const flagged = new Set(delta.edits?.cardFlags.map((f) => f.cardId));
    for (const state of delta.edits?.cardState ?? []) expect(flagged.has(state.cardId)).toBe(true);
  });

  it("a deck archive, a template body and a setting travel by their own groups", () => {
    const { laptop, base, sent } = synced();
    laptop.prepare("UPDATE decks SET archived = 1, updated_at = ? WHERE id = 'n'").run(NOW);
    laptop.prepare("UPDATE templates SET content = '<<単語>><<意味>>', updated_at = ? WHERE id = 'tango'").run(NOW);
    laptop.prepare("UPDATE settings SET value = '15' WHERE key = 'queue.new-per-day'").run();
    const delta = equivalent(laptop, phoneFrom(base), sent);
    expect(delta.edits?.deckFlags.map((d) => d.deckId)).toEqual(["n"]);
    expect(delta.edits?.templates.map((t) => t.id)).toEqual(["tango"]);
    expect(delta.edits?.settings.map((s) => s.key)).toEqual(["queue.new-per-day"]);
    expect(delta.edits?.cardFlags).toEqual([]);
  });

  it("grades and an edit in the same delta both arrive", () => {
    const { laptop, phone, sent } = synced();
    const track = laptop.prepare("SELECT id FROM card_tracks WHERE card_id = 'imp0001'").get() as { id: number };
    gradeTrack(laptop, { trackId: track.id, remembered: 1, reviewedAt: NOW });
    createCard(laptop, { deckId: "d", templateId: "tango", name: "停滞" });
    const { delta } = exportEditDelta(laptop, 0, sent, NOW);
    expect(delta.reviews).toHaveLength(1);
    expect(delta.edits?.cardFlags.map((f) => f.cardId)).not.toContain("imp0001");
    mergeSync(phone, deltaPayload(delta, NOW));
    expect(phone.prepare("SELECT reps FROM card_tracks WHERE card_id = 'imp0001'").get()).toEqual({ reps: 1 });
    expect(phone.prepare("SELECT count(*) AS n FROM cards WHERE name = '停滞'").get()).toEqual({ n: 1 });
  });
});

describe("the fingerprint, not a clock, decides what changed", () => {
  it("a write that forgot to stamp the card clock is still SENT", () => {
    const { laptop, sent } = synced();
    laptop.prepare("UPDATE card_field_values SET value = 'unstamped' WHERE card_id = 'imp0003' AND field_id = 'imi'").run();
    const { delta } = exportEditDelta(laptop, 0, sent, NOW);
    expect(delta.edits?.fieldValues.some((v) => v.cardId === "imp0003" && v.value === "unstamped")).toBe(true);
  });

  it("the next delta carries only what changed since the LAST send, not since the base", () => {
    const { laptop, sent } = synced();
    const first = createCard(laptop, { deckId: "d", templateId: "tango", name: "停滞" });
    const one = exportEditDelta(laptop, 0, sent, NOW);
    const second = createCard(laptop, { deckId: "d", templateId: "tango", name: "躊躇" });
    const two = exportEditDelta(laptop, maxLocalReviewId(laptop), one.index, NOW);
    expect(one.delta.edits?.cardFlags.map((f) => f.cardId)).toEqual([first.cardId]);
    expect(two.delta.edits?.cardFlags.map((f) => f.cardId)).toEqual([second.cardId]);
  });

  it("an edit undone before the send sends nothing — the database is back to what was sent", () => {
    const { laptop, sent } = synced();
    const was = laptop.prepare("SELECT value FROM card_field_values WHERE card_id = 'imp0005' AND field_id = 'imi'").get() as { value: string };
    laptop.prepare("UPDATE card_field_values SET value = 'oops' WHERE card_id = 'imp0005' AND field_id = 'imi'").run();
    laptop.prepare("UPDATE card_field_values SET value = ? WHERE card_id = 'imp0005' AND field_id = 'imi'").run(was.value);
    const { delta, rows } = exportEditDelta(laptop, 0, sent, NOW);
    expect(rows).toBe(0);
    expect(delta.edits).toBeUndefined();
  });

  it("an empty fingerprint makes every group new — the caller must never pass one for a real send", () => {
    const { laptop } = synced();
    const { rows } = exportEditDelta(laptop, 0, {}, NOW);
    expect(rows).toBeGreaterThan(CARDS);
  });
});

describe("merging an edit delta moves nothing it does not carry", () => {
  it("the phone's own flags, values and settings are untouched by a delta about another card", () => {
    const { laptop, base, sent } = synced();
    createCard(laptop, { deckId: "d", templateId: "tango", name: "停滞" });
    const phone = phoneFrom(base, (db) => {
      db.prepare("UPDATE cards SET pinned = 1, updated_at = ? WHERE id = 'imp0010'").run(EPOCH);
      db.prepare("UPDATE card_field_values SET value = 'mine' WHERE card_id = 'imp0011' AND field_id = 'imi'").run();
      db.prepare("UPDATE settings SET value = '20' WHERE key = 'queue.new-per-day'").run();
    })();
    mergeSync(phone, deltaPayload(exportEditDelta(laptop, 0, sent, NOW).delta, NOW));
    expect(phone.prepare("SELECT pinned FROM cards WHERE id = 'imp0010'").get()).toEqual({ pinned: 1 });
    expect(phone.prepare("SELECT value FROM card_field_values WHERE card_id = 'imp0011' AND field_id = 'imi'").get()).toEqual({ value: "mine" });
    expect(phone.prepare("SELECT value FROM settings WHERE key = 'queue.new-per-day'").get()).toEqual({ value: "20" });
  });

  it("is idempotent — the delta stack is re-merged whole every time it changes", () => {
    const { laptop, phone, sent } = synced();
    createCard(laptop, { deckId: "d", templateId: "tango", name: "停滞" });
    const payload = deltaPayload(exportEditDelta(laptop, 0, sent, NOW).delta, NOW);
    mergeSync(phone, payload);
    const once = dump(phone);
    mergeSync(phone, payload);
    expect(dump(phone)).toEqual(once);
  });
});

describe("SYNC_VERSION 3", () => {
  it("still merges a version-1 or -2 payload — the slots written before the bumps", () => {
    for (const syncVersion of [1, 2]) {
      const { laptop, phone } = synced();
      laptop.prepare("UPDATE cards SET archived = 0, updated_at = ? WHERE id = 'imp0007'").run(NOW);
      mergeSync(phone, { ...exportSync(laptop, NOW), syncVersion });
      expect(phone.prepare("SELECT archived FROM cards WHERE id = 'imp0007'").get()).toEqual({ archived: 0 });
    }
  });

  it("refuses a version it does not know, rather than guess", () => {
    const { laptop, phone } = synced();
    expect(() => mergeSync(phone, { ...exportSync(laptop, NOW), syncVersion: 4 })).toThrow(/version 4/);
    expect(() => mergeSync(phone, { ...exportSync(laptop, NOW), syncVersion: 0 })).toThrow(/version 0/);
  });
});

describe("an imported card's template travels (decision 66)", () => {
  function pair(): { laptop: Db; phone: Db; sent: Record<string, string> } {
    const vocab = (db: Db): Db => {
      db.prepare(
        "INSERT INTO templates (id, name, content, updated_at) VALUES ('vocab', 'New Vocab', '<<単語>>', ?)",
      ).run(EPOCH);
      return db;
    };
    const laptop = vocab(device());
    const phone = vocab(device());
    const base = exportSync(laptop, NOW);
    mergeSync(phone, base);
    return { laptop, phone, sent: indexPayload(base) };
  }
  const templateOf = (db: Db, id: string): unknown =>
    (db.prepare("SELECT template_id FROM cards WHERE id = ?").get(id) as { template_id: string | null }).template_id;

  it("a switch made on the laptop reaches the phone in an edit delta", () => {
    const { laptop, phone, sent } = pair();
    laptop.prepare("UPDATE cards SET template_id = 'vocab', updated_at = ? WHERE id = 'imp0042'").run(LATER);
    const { delta } = exportEditDelta(laptop, 0, sent, LATER);
    expect(delta.edits?.cardFlags).toEqual([expect.objectContaining({ cardId: "imp0042", templateId: "vocab" })]);
    mergeSync(phone, deltaPayload(delta, LATER));
    expect(templateOf(phone, "imp0042")).toBe("vocab");
  });

  it("HEALS a card with no template here, whatever the clocks say — the dissident case", () => {
    const { laptop, phone } = pair();
    laptop.prepare("UPDATE cards SET template_id = 'vocab', updated_at = ? WHERE id = 'imp0050'").run(NOW);
    phone.prepare("UPDATE cards SET template_id = NULL, updated_at = ? WHERE id = 'imp0050'").run(LATER);
    const report = mergeSync(phone, exportSync(laptop, NOW));
    expect(templateOf(phone, "imp0050")).toBe("vocab");
    expect(report.cardTemplatesTaken).toBe(1);
  });

  it("a NEWER set template wins; an older one does not", () => {
    const { laptop, phone } = pair();
    laptop.prepare("UPDATE cards SET template_id = 'vocab', updated_at = ? WHERE id = 'imp0060'").run(LATER);
    mergeSync(phone, exportSync(laptop, LATER));
    expect(templateOf(phone, "imp0060")).toBe("vocab");

    phone.prepare("UPDATE cards SET template_id = 'tango', updated_at = ? WHERE id = 'imp0061'").run(LATER);
    laptop.prepare("UPDATE cards SET template_id = 'vocab', updated_at = ? WHERE id = 'imp0061'").run(NOW);
    mergeSync(phone, exportSync(laptop, LATER));
    expect(templateOf(phone, "imp0061")).toBe("tango");
  });

  it("NEVER REMOVES a template, even from a newer clock — a stale device cannot undo his switch", () => {
    const { laptop, phone } = pair();
    phone.prepare("UPDATE cards SET template_id = 'vocab', updated_at = ? WHERE id = 'imp0070'").run(NOW);
    laptop.prepare("UPDATE cards SET template_id = NULL, pinned = 1, updated_at = ? WHERE id = 'imp0070'").run(LATER);
    mergeSync(phone, exportSync(laptop, LATER));
    expect(templateOf(phone, "imp0070")).toBe("vocab");
    expect(phone.prepare("SELECT pinned FROM cards WHERE id = 'imp0070'").get()).toEqual({ pinned: 1 });
  });

  it("a payload from before the bump moves no template", () => {
    const { laptop, phone } = pair();
    laptop.prepare("UPDATE cards SET template_id = 'vocab', updated_at = ? WHERE id = 'imp0080'").run(LATER);
    phone.prepare("UPDATE cards SET template_id = NULL WHERE id = 'imp0080'").run();
    const { templatesCarried: _dropped, ...old } = exportSync(laptop, LATER);
    mergeSync(phone, { ...old, syncVersion: 2 });
    expect(templateOf(phone, "imp0080")).toBe(null);
  });

  it("the export says no template by leaving it out, and marks the payload", () => {
    const { laptop } = pair();
    laptop.prepare("UPDATE cards SET template_id = NULL WHERE id = 'imp0090'").run();
    const payload = exportSync(laptop, NOW);
    expect(payload.templatesCarried).toBe(true);
    expect(payload.cardFlags.find((f) => f.cardId === "imp0090")).not.toHaveProperty("templateId");
    expect(payload.cardFlags.find((f) => f.cardId === "imp0091")).toMatchObject({ templateId: "tango" });
  });
});

describe("a card's deck rides on its flag row — decision 76", () => {
  const deckOf = (db: Db, id: string) => (db.prepare("SELECT deck_id FROM cards WHERE id = ?").get(id) as { deck_id: string }).deck_id;
  const move = (db: Db, id: string, deck: string, at: string) =>
    db.prepare("UPDATE cards SET deck_id = ?, updated_at = ? WHERE id = ?").run(deck, at, id);

  it("a move under a newer clock wins; an older device's copy can't move it back", () => {
    const laptop = device();
    const phone = device();
    move(laptop, "imp0001", "n", LATER);
    const report = mergeSync(phone, exportSync(laptop, LATER));
    expect(report.cardsMoved).toBe(1);
    expect(deckOf(phone, "imp0001")).toBe("n");
    // A device that hasn't seen the move sends its old deck under the old clock.
    expect(mergeSync(phone, exportSync(device(), NOW)).cardsMoved).toBe(0);
    expect(deckOf(phone, "imp0001")).toBe("n");
  });

  it("is passed on: the device that took the move sends it to the next one", () => {
    const laptop = device();
    const phone = device();
    const tablet = device();
    move(laptop, "imp0002", "n", LATER);
    mergeSync(phone, exportSync(laptop, LATER));
    mergeSync(tablet, exportSync(phone, LATER));
    expect(deckOf(tablet, "imp0002")).toBe("n");
    expect(deckOf(tablet, "imp0003")).toBe("d");
  });

  it("reaches the other device in an edit delta", () => {
    const laptop = device();
    const phone = device();
    const sent = indexPayload(exportSync(laptop, NOW));
    move(laptop, "imp0005", "n", LATER);
    const { delta } = exportEditDelta(laptop, 0, sent, LATER);
    expect(delta.edits?.cardFlags).toEqual([expect.objectContaining({ cardId: "imp0005", deckId: "n" })]);
    mergeSync(phone, deltaPayload(delta, LATER));
    expect(deckOf(phone, "imp0005")).toBe("n");
  });

  it("brings a deck this device does not have, then moves the card into it (decision 88)", () => {
    const laptop = device();
    const phone = device();
    laptop.prepare("INSERT INTO decks (id, name, updated_at) VALUES ('x', 'x', ?)").run(EPOCH);
    move(laptop, "imp0004", "x", LATER);
    const report = mergeSync(phone, exportSync(laptop, LATER));
    expect([report.decksMade, report.cardsMoved]).toEqual([1, 1]);
    expect(deckOf(phone, "imp0004")).toBe("x");
  });

  it("skips a deck this device does not have when the rows don't carry it (an older build)", () => {
    const laptop = device();
    const phone = device();
    laptop.prepare("INSERT INTO decks (id, name, updated_at) VALUES ('x', 'x', ?)").run(EPOCH);
    move(laptop, "imp0004", "x", LATER);
    const full = exportSync(laptop, LATER);
    const old = { ...full, deckFlags: (full.deckFlags ?? []).map(({ deckId, archived, updatedAt }) => ({ deckId, archived, updatedAt })) };
    expect(mergeSync(phone, old).cardsMoved).toBe(0);
    expect(deckOf(phone, "imp0004")).toBe("d");
  });

  it("a payload from an older build moves nothing", () => {
    const laptop = device();
    const phone = device();
    move(laptop, "imp0006", "n", LATER);
    const { decksCarried: _dropped, ...old } = exportSync(laptop, LATER);
    mergeSync(phone, old);
    expect(deckOf(phone, "imp0006")).toBe("d");
  });
});
