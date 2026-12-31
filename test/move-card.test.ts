import { describe, expect, it } from "vitest";

import { deckChoices, splitDeckPath } from "../app/deck-choices.js";
import type { ScopedDb } from "../app/deck-scope.js";
import { recentDeckIds } from "../app/recent.js";
import { createCard, moveCard } from "../src/cards/index.js";
import { addStarterContent, STARTER_WORD_TEMPLATE_ID } from "../src/cards/starter.js";
import { MEMORY, openDatabase } from "../src/db/index.js";
import { gradeTrack } from "../src/scheduler/index.js";
import { deltaPayload, exportEditDelta } from "../src/sync/index.js";
import { exportSync, mergeSync } from "../src/sync/merge.js";

// Decision 97: a card's deck is changed from the editor's header.

type Db = ReturnType<typeof openDatabase>;
const WORDS = "STARTwd1";
const OLD = "2026-12-01T10:00:00.000Z";
const now = (): string => new Date().toISOString();

function device(): Db {
  const db = openDatabase(MEMORY);
  addStarterContent(db);
  const deck = db.prepare(
    "INSERT INTO decks (id, parent_id, name, reverse, archived, pos, updated_at) VALUES (?, NULL, ?, ?, ?, '000000', ?)",
  );
  deck.run("dk-idiom", "四字熟語", "inherit", 0, OLD);
  deck.run("dk-oneway", "片道", "off", 0, OLD);
  deck.run("dk-shelf", "棚", "inherit", 1, OLD);
  return db;
}

function studied(db: Db): string {
  const { cardId } = createCard(db, {
    deckId: WORDS,
    templateId: STARTER_WORD_TEMPLATE_ID,
    name: "佳境",
    values: { name: "佳境 #漢検" },
  });
  const track = db.prepare("SELECT id FROM card_tracks WHERE card_id = ? AND kind = 'forward'").get(cardId) as { id: number };
  gradeTrack(db, { trackId: track.id, remembered: 1 });
  db.prepare("UPDATE cards SET updated_at = ? WHERE id = ?").run(OLD, cardId);
  return cardId;
}

const deckOf = (db: Db, cardId: string): string =>
  (db.prepare("SELECT deck_id FROM cards WHERE id = ?").get(cardId) as { deck_id: string }).deck_id;

function everythingElse(db: Db, cardId: string): unknown {
  const { deck_id: _deck, updated_at: _clock, ...card } = db.prepare("SELECT * FROM cards WHERE id = ?").get(cardId) as Record<string, unknown>;
  const all = (sql: string): unknown[] => db.prepare(sql).all(cardId);
  return {
    card,
    values: all("SELECT * FROM card_field_values WHERE card_id = ? ORDER BY field_id"),
    tags: all("SELECT * FROM card_tags WHERE card_id = ? ORDER BY tag_path"),
    tracks: all("SELECT * FROM card_tracks WHERE card_id = ? ORDER BY id"),
    reviews: all("SELECT r.* FROM reviews r JOIN card_tracks t ON t.id = r.track_id WHERE t.card_id = ? ORDER BY r.id"),
  };
}

describe("moving a card to another deck", () => {
  it("changes the deck and nothing else, even where the new deck's reverse setting differs", () => {
    const db = device();
    const cardId = studied(db);
    const before = everythingElse(db, cardId) as { reviews: unknown[]; tags: unknown[] };
    expect(before.reviews).toHaveLength(1);
    expect(before.tags).toHaveLength(1);
    const move = moveCard(db, cardId, "dk-oneway");
    expect(move).toEqual({ fromDeckId: WORDS, toPath: "片道", moved: true });
    expect(deckOf(db, cardId)).toBe("dk-oneway");
    expect(everythingElse(db, cardId)).toEqual(before);
    moveCard(db, cardId, move.fromDeckId);
    expect(deckOf(db, cardId)).toBe(WORDS);
  });

  it("leaves the clock alone when the card is there already, and refuses an unknown deck", () => {
    const db = device();
    const cardId = studied(db);
    expect(moveCard(db, cardId, WORDS).moved).toBe(false);
    expect(db.prepare("SELECT updated_at FROM cards WHERE id = ?").get(cardId)).toEqual({ updated_at: OLD });
    expect(() => moveCard(db, cardId, "nope")).toThrow(/no deck nope/);
    expect(deckOf(db, cardId)).toBe(WORDS);
  });

  it("reaches the other device in the everyday delta, with its history, and an old copy can't undo it", () => {
    const laptop = device();
    const phone = device();
    const cardId = studied(laptop);
    const first = exportSync(laptop, now());
    mergeSync(phone, first);
    const sent = exportEditDelta(laptop, 0, {}, now());
    const phoneBefore = exportSync(phone, now());

    moveCard(laptop, cardId, "dk-idiom");
    const { delta } = exportEditDelta(laptop, 0, sent.index, now());
    expect(delta.edits?.cardFlags.map((flag) => flag.cardId)).toEqual([cardId]);
    expect(mergeSync(phone, deltaPayload(delta, now())).cardsMoved).toBe(1);
    expect(deckOf(phone, cardId)).toBe("dk-idiom");
    expect(phone.prepare("SELECT count(*) AS n FROM reviews").get()).toEqual({ n: 1 });

    mergeSync(laptop, phoneBefore);
    expect(deckOf(laptop, cardId)).toBe("dk-idiom");
  });

  it("puts the deck a card just moved to first among the recent ones", () => {
    const db = device();
    const cardId = studied(db);
    moveCard(db, cardId, "dk-idiom");
    expect(recentDeckIds(db as unknown as ScopedDb, 8)[0]).toBe("dk-idiom");
  });
});

describe("the deck picker's list", () => {
  const decks = ["English/Vocabulary", "日本語", "日本語/単語", "日本語/単語/尊敬語", "日本語/言葉", "日本語/漢字", "日本語/文法", "棚"].map(
    (path) => ({ id: path, path, archived: path === "棚" }),
  );
  const list = (query: string, currentId = "日本語/単語", recentIds: readonly string[] = []) =>
    deckChoices(decks, { query, currentId, recentIds });

  it("opens with four recent decks, without the card's own or an archived one", () => {
    const recentIds = ["日本語/単語", "棚", "日本語/言葉", "日本語/漢字", "日本語/文法", "日本語", "English/Vocabulary"];
    const { recent, all } = list("", "日本語/単語", recentIds);
    expect(recent.map((deck) => deck.id)).toEqual(["日本語/言葉", "日本語/漢字", "日本語/文法", "日本語"]);
    expect(all.map((deck) => deck.id)).toEqual(decks.filter((deck) => !deck.archived).map((deck) => deck.id));
  });

  it("matches every typed word anywhere in the path, in any case or width", () => {
    expect(list("ＶＯＣ").all.map((deck) => deck.id)).toEqual(["English/Vocabulary"]);
    expect(list("日本 尊敬", "日本語", ["日本語/言葉"])).toEqual({ recent: [], all: [decks[3]] });
    expect(list("nothing here").all).toEqual([]);
  });

  it("still lists an archived deck for a card that is in it", () => {
    expect(list("", "棚").all.some((deck) => deck.id === "棚")).toBe(true);
  });

  it("splits a path into its parents and its own name", () => {
    expect(splitDeckPath("日本語/単語/尊敬語")).toEqual({ parents: "日本語/単語/", name: "尊敬語" });
    expect(splitDeckPath("日本語")).toEqual({ parents: "", name: "日本語" });
  });
});
