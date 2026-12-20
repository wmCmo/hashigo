import { describe, expect, it } from "vitest";

import { createCard } from "../src/cards/index.js";
import { addStarterContent, STARTER_WORD_TEMPLATE_ID } from "../src/cards/starter.js";
import { MEMORY, openDatabase } from "../src/db/index.js";
import { deletedDecks, writeDeletedDecks } from "../src/sync/decks.js";
import { deltaPayload, exportEditDelta } from "../src/sync/delta.js";
import { exportSync, mergeSync, type SyncPayload } from "../src/sync/merge.js";

// Decision 88: a deck made on one device reaches the others, with its cards.

type Db = ReturnType<typeof openDatabase>;
const JAPANESE = "STARTjp1";

function device(): Db {
  const db = openDatabase(MEMORY);
  addStarterContent(db);
  return db;
}

function makeDeck(db: Db, id: string, name: string, parent: string | null, at: string): void {
  db.prepare(
    "INSERT INTO decks (id, parent_id, name, reverse, archived, pos, updated_at) VALUES (?, ?, ?, 'inherit', 0, '000000', ?)",
  ).run(id, parent, name, at);
}

const deck = (db: Db, id: string) =>
  db.prepare("SELECT name, parent_id AS parentId FROM decks WHERE id = ?").get(id) as
    | { name: string; parentId: string | null }
    | undefined;

const now = (): string => new Date().toISOString();

describe("decks travel between a user's devices", () => {
  it("a new deck and sub-deck reach the other device, and so does the card inside", () => {
    const phone = device();
    const laptop = device();
    const parent = (phone.prepare("SELECT parent_id FROM decks WHERE id = 'STARTwd1'").get() as { parent_id: string }).parent_id;
    makeDeck(phone, "dk-verbs", "動詞", parent, "2026-12-20T10:00:00.000Z");
    makeDeck(phone, "dk-ru", "る動詞", "dk-verbs", "2026-12-20T10:00:01.000Z");
    const made = createCard(phone, { deckId: "dk-ru", templateId: STARTER_WORD_TEMPLATE_ID, name: "食べる", values: {} });

    const report = mergeSync(laptop, exportSync(phone, now()));

    expect(report.decksMade).toBe(2);
    expect(deck(laptop, "dk-verbs")).toEqual({ name: "動詞", parentId: parent });
    expect(deck(laptop, "dk-ru")).toEqual({ name: "る動詞", parentId: "dk-verbs" });
    expect(laptop.prepare("SELECT deck_id FROM cards WHERE id = ?").get(made.cardId)).toEqual({ deck_id: "dk-ru" });
  });

  it("travels in the everyday delta too, not only a full payload", () => {
    const phone = device();
    const laptop = device();
    makeDeck(phone, "dk-adj", "形容詞", null, "2026-12-20T10:00:00.000Z");
    const made = createCard(phone, { deckId: "dk-adj", templateId: STARTER_WORD_TEMPLATE_ID, name: "高い", values: {} });

    const { delta } = exportEditDelta(phone, 0, {}, now());
    mergeSync(laptop, deltaPayload(delta, now()));

    expect(deck(laptop, "dk-adj")).toEqual({ name: "形容詞", parentId: null });
    expect(laptop.prepare("SELECT 1 AS ok FROM cards WHERE id = ?").get(made.cardId)).toEqual({ ok: 1 });
  });

  it("a newer rename or move wins; an older one doesn't", () => {
    const phone = device();
    const laptop = device();
    makeDeck(phone, "dk-x", "draft", null, "2026-12-20T10:00:00.000Z");
    mergeSync(laptop, exportSync(phone, now()));

    laptop.prepare("UPDATE decks SET name = '副詞', parent_id = ?, updated_at = '2026-12-20T11:00:00.000Z' WHERE id = 'dk-x'").run(JAPANESE);
    phone.prepare("UPDATE decks SET name = 'older', updated_at = '2026-12-20T10:30:00.000Z' WHERE id = 'dk-x'").run();
    mergeSync(phone, exportSync(laptop, now()));
    expect(deck(phone, "dk-x")).toEqual({ name: "副詞", parentId: JAPANESE });

    mergeSync(laptop, exportSync(phone, now()));
    expect(deck(laptop, "dk-x")).toEqual({ name: "副詞", parentId: JAPANESE });
  });

  it("a deleted deck stays deleted: the other device drops it and can't bring it back", () => {
    const phone = device();
    const laptop = device();
    makeDeck(phone, "dk-gone", "temp", null, "2026-12-20T10:00:00.000Z");
    mergeSync(laptop, exportSync(phone, now()));
    const laptopBefore = exportSync(laptop, now());

    phone.prepare("DELETE FROM decks WHERE id = 'dk-gone'").run();
    writeDeletedDecks(phone, [...deletedDecks(phone), "dk-gone"]);

    mergeSync(phone, laptopBefore);
    expect(deck(phone, "dk-gone")).toBeUndefined();

    const report = mergeSync(laptop, exportSync(phone, now()));
    expect(report.decksDropped).toBe(1);
    expect(deck(laptop, "dk-gone")).toBeUndefined();
    expect(deletedDecks(laptop)).toEqual(["dk-gone"]);
  });

  it("never drops a deleted deck that still holds cards on this device", () => {
    const phone = device();
    const laptop = device();
    makeDeck(laptop, "dk-full", "full", null, "2026-12-20T10:00:00.000Z");
    createCard(laptop, { deckId: "dk-full", templateId: STARTER_WORD_TEMPLATE_ID, name: "残る", values: {} });
    writeDeletedDecks(phone, ["dk-full"]);
    mergeSync(laptop, exportSync(phone, now()));
    expect(deck(laptop, "dk-full")).toEqual({ name: "full", parentId: null });
  });

  it("an older build's deck rows carry no name, and make no deck", () => {
    const phone = device();
    const laptop = device();
    makeDeck(phone, "dk-old", "old", null, "2026-12-20T10:00:00.000Z");
    const full = exportSync(phone, now());
    const old: SyncPayload = {
      ...full,
      deckFlags: (full.deckFlags ?? []).map(({ deckId, archived, updatedAt }) => ({ deckId, archived, updatedAt })),
    };
    expect(mergeSync(laptop, old).decksMade).toBe(0);
    expect(deck(laptop, "dk-old")).toBeUndefined();
  });

  it("two devices that already share every deck make none and drop none", () => {
    const phone = device();
    const laptop = device();
    const report = mergeSync(laptop, exportSync(phone, now()));
    expect([report.decksMade, report.decksDropped]).toEqual([0, 0]);
  });
});
