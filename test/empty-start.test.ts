import { describe, expect, it } from "vitest";

import { createCard } from "../src/cards/index.js";
import {
  addStarterContent,
  STARTER_CARD_IDS,
  STARTER_DECK_ID,
  STARTER_JAPANESE_KEY,
  STARTER_TEMPLATE_ID,
  STARTER_WORD_DECK_ID,
  STARTER_WORD_TEMPLATE_ID,
} from "../src/cards/starter.js";
import { MEMORY, openDatabase } from "../src/db/index.js";
import { buildSession } from "../src/session/index.js";
import { exportSync, mergeSync } from "../src/sync/index.js";

// Roadmap 3/8 (decision 83): a new user's device starts from an empty database,
// seeded with the Japanese start, 梯 → 子 → 梯子 (decision 85).

type Db = ReturnType<typeof openDatabase>;

const count = (db: Db, table: string): number =>
  Number((db.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n);

const deckPaths = (db: Db): string[] =>
  (
    db
      .prepare(
        `SELECT CASE WHEN p.name IS NULL THEN d.name ELSE p.name || '/' || d.name END AS path
           FROM decks d LEFT JOIN decks p ON p.id = d.parent_id ORDER BY path`,
      )
      .all() as { path: string }[]
  ).map((row) => row.path);

const planNames = (db: Db): string[] => {
  const session = buildSession(db);
  const names: string[] = [];
  for (let at = 0; ; at += 1) {
    const item = session.peek(at);
    if (item === null) return names;
    const row = db.prepare("SELECT name FROM cards WHERE id = ?").get(item.cardId) as { name: string };
    names.push(`${row.name}:${item.kind}`);
  }
};

const review = (db: Db, cardId: string): void => {
  db.prepare("UPDATE card_tracks SET reps = 1, due_at = '2099-01-01T00:00:00.000Z' WHERE card_id = ?").run(cardId);
};

describe("an empty collection", () => {
  it("gets 日本語/漢字, 日本語/単語, three templates and the 梯 · 子 · 梯子 cards", () => {
    const db = openDatabase(MEMORY);
    expect(addStarterContent(db)).toEqual({ deck: true, template: true, japanese: true });
    expect(deckPaths(db)).toEqual(["日本語", "日本語/単語", "日本語/漢字"]);
    expect((db.prepare("SELECT name FROM templates ORDER BY name").all() as { name: string }[]).map((r) => r.name)).toEqual(
      ["Basic", "単語", "漢字"],
    );
    expect(
      db.prepare("SELECT c.name, d.name AS deck FROM cards c JOIN decks d ON d.id = c.deck_id ORDER BY c.id").all(),
    ).toEqual([
      { name: "梯", deck: "漢字" },
      { name: "子", deck: "漢字" },
      { name: "梯子", deck: "単語" },
    ]);
    expect(count(db, "card_tracks")).toBe(6);
  });

  it("is seeded only once — a second boot adds nothing, and a deleted starter card stays deleted", () => {
    const db = openDatabase(MEMORY);
    addStarterContent(db);
    db.prepare("DELETE FROM card_tracks WHERE card_id = ?").run(STARTER_CARD_IDS.梯子);
    db.prepare("DELETE FROM card_field_values WHERE card_id = ?").run(STARTER_CARD_IDS.梯子);
    db.prepare("DELETE FROM cards WHERE id = ?").run(STARTER_CARD_IDS.梯子);
    expect(addStarterContent(db)).toEqual({ deck: false, template: false, japanese: false });
    expect(count(db, "cards")).toBe(2);
    expect(count(db, "templates")).toBe(3);
  });

  it("leaves a collection that already has its own decks and templates alone — the owner's above all", () => {
    const db = openDatabase(MEMORY);
    db.prepare("INSERT INTO decks (id, name) VALUES ('abc', '日本語')").run();
    db.prepare("INSERT INTO templates (id, name, content) VALUES ('t1', '単語', '')").run();
    expect(addStarterContent(db)).toEqual({ deck: false, template: false, japanese: false });
    expect(count(db, "decks")).toBe(1);
    expect(count(db, "templates")).toBe(1);
    expect(count(db, "cards")).toBe(0);
    expect(db.prepare("SELECT 1 FROM settings WHERE key = ?").get(STARTER_JAPANESE_KEY)).toBeUndefined();
  });

  it("tops up a first-beta collection that holds only My cards and Basic", () => {
    // What decision 83's first version made, plus the card Zach wrote in it.
    const db = openDatabase(MEMORY);
    db.prepare("INSERT INTO decks (id, name) VALUES (?, 'My cards')").run(STARTER_DECK_ID);
    db.prepare("INSERT INTO templates (id, name, content) VALUES (?, 'Basic', '<< Front >>\n---\n<< Back >>')").run(
      STARTER_TEMPLATE_ID,
    );
    db.prepare(
      `INSERT INTO template_fields (template_id, id, name, type, source_field_id, options, pos, local)
       VALUES (?, 'name', 'Front', 'plain', NULL, '{}', 'a', 1)`,
    ).run(STARTER_TEMPLATE_ID);
    createCard(db, { deckId: STARTER_DECK_ID, templateId: STARTER_TEMPLATE_ID, name: "hashigo", values: {} });
    expect(addStarterContent(db)).toEqual({ deck: true, template: false, japanese: true });
    expect(deckPaths(db)).toEqual(["My cards", "日本語", "日本語/単語", "日本語/漢字"]);
    expect(count(db, "cards")).toBe(4);
  });

  it("serves the chain on day one: 梯 and 子 take 梯子's place until each has a review", () => {
    const db = openDatabase(MEMORY);
    addStarterContent(db);
    const first = planNames(db);
    expect(first).toContain("梯:forward");
    expect(first).toContain("子:forward");
    expect(first.filter((name) => name.startsWith("梯子"))).toEqual([]);

    review(db, STARTER_CARD_IDS.梯);
    review(db, STARTER_CARD_IDS.子);
    expect(planNames(db).filter((name) => name.startsWith("梯子:"))).not.toEqual([]);
  });

  it("ships 梯子 with 型, a 例文 and its OJAD line already filled, on his full 単語 template", () => {
    const db = openDatabase(MEMORY);
    addStarterContent(db);
    const fields = (
      db.prepare("SELECT name FROM template_fields WHERE template_id = ? ORDER BY pos").all(STARTER_WORD_TEMPLATE_ID) as {
        name: string;
      }[]
    ).map((row) => row.name);
    expect(fields).toEqual(
      expect.arrayContaining(["単語", "読み", "かな主流", "型", "Reference", "意味", "例文", "Reading", "Translate", "Audio", "Speech", "OJAD"]),
    );
    const values = Object.fromEntries(
      (
        db
          .prepare(
            `SELECT f.name AS name, v.value AS value FROM card_field_values v
               JOIN template_fields f ON f.id = v.field_id AND f.template_id = ?
              WHERE v.card_id = ?`,
          )
          .all(STARTER_WORD_TEMPLATE_ID, STARTER_CARD_IDS.梯子) as { name: string; value: string }[]
      ).map((row) => [row.name, row.value]),
    );
    expect(values).toMatchObject({
      読み: "はしご",
      型: "平板",
      例文: "梯子を使って、屋根に上りました。",
      OJAD: "はしごを|つ_かって|や*ねに|のぼりま*し_た",
    });
  });

  it("seeds the same rows on two devices, so sync merges them as one", () => {
    const phone = openDatabase(MEMORY);
    const laptop = openDatabase(MEMORY);
    addStarterContent(phone);
    addStarterContent(laptop);
    const made = createCard(phone, {
      deckId: STARTER_WORD_DECK_ID,
      templateId: STARTER_WORD_TEMPLATE_ID,
      name: "階段",
      values: {},
    });
    mergeSync(laptop, exportSync(phone, new Date().toISOString()));
    expect(laptop.prepare("SELECT deck_id, template_id, name FROM cards WHERE id = ?").get(made.cardId)).toEqual({
      deck_id: STARTER_WORD_DECK_ID,
      template_id: STARTER_WORD_TEMPLATE_ID,
      name: "階段",
    });
    expect(count(laptop, "cards")).toBe(4);
    expect(count(laptop, "templates")).toBe(3);
  });
});
