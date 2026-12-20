import { describe, expect, it } from "vitest";

import { createCard } from "../src/cards/index.js";
import {
  addStarterContent,
  STARTER_DECK_ID,
  STARTER_DECK_NAME,
  STARTER_TEMPLATE_ID,
} from "../src/cards/starter.js";
import { MEMORY, openDatabase } from "../src/db/index.js";
import { buildSession } from "../src/session/index.js";
import { exportSync, mergeSync } from "../src/sync/index.js";

// Roadmap 3/8 (decision 83): a new user's device starts from an empty database.

const count = (db: ReturnType<typeof openDatabase>, table: string): number =>
  Number((db.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n);

describe("an empty collection", () => {
  it("gets one deck and one front/back template, and nothing else", () => {
    const db = openDatabase(MEMORY);
    expect(addStarterContent(db)).toEqual({ deck: true, template: true });
    expect(db.prepare("SELECT id, name FROM decks").all()).toEqual([{ id: STARTER_DECK_ID, name: STARTER_DECK_NAME }]);
    expect(count(db, "templates")).toBe(1);
    expect(count(db, "template_fields")).toBe(2);
    expect(count(db, "cards")).toBe(0);
  });

  it("is topped up only once — a second boot adds nothing", () => {
    const db = openDatabase(MEMORY);
    addStarterContent(db);
    expect(addStarterContent(db)).toEqual({ deck: false, template: false });
    expect(count(db, "decks")).toBe(1);
    expect(count(db, "templates")).toBe(1);
  });

  it("leaves a collection that already has decks and templates alone", () => {
    const db = openDatabase(MEMORY);
    db.prepare("INSERT INTO decks (id, name) VALUES ('abc', '日本語')").run();
    db.prepare("INSERT INTO templates (id, name, content) VALUES ('t1', '単語', '')").run();
    expect(addStarterContent(db)).toEqual({ deck: false, template: false });
    expect(count(db, "decks")).toBe(1);
    expect(count(db, "templates")).toBe(1);
  });

  it("opens a review session over zero cards without complaint", () => {
    const db = openDatabase(MEMORY);
    addStarterContent(db);
    const session = buildSession(db);
    expect(session.peek(0)).toBeNull();
    expect(session.progress().plannedToday).toBe(0);
  });

  it("a card made on one new device reaches the user's other new device", () => {
    const phone = openDatabase(MEMORY);
    const laptop = openDatabase(MEMORY);
    addStarterContent(phone);
    addStarterContent(laptop);
    const made = createCard(phone, {
      deckId: STARTER_DECK_ID,
      templateId: STARTER_TEMPLATE_ID,
      name: "ladder",
      values: {},
    });
    mergeSync(laptop, exportSync(phone, new Date().toISOString()));
    expect(laptop.prepare("SELECT deck_id, template_id, name FROM cards WHERE id = ?").get(made.cardId)).toEqual({
      deck_id: STARTER_DECK_ID,
      template_id: STARTER_TEMPLATE_ID,
      name: "ladder",
    });
    expect(count(laptop, "templates")).toBe(1);
  });
});
