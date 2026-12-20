import type { SqliteHandle } from "../db/browser.js";

/**
 * What a new user's empty collection starts with (roadmap 3/8, decision 83): one
 * deck and one front/back template, so the first card can be made at once.
 *
 * The ids are FIXED, not minted. Sync does not carry deck rows (a card whose deck
 * is missing on the other device is dropped), so every device of a new user has
 * to make the very same deck for their cards to travel. The same ids on each
 * device make the template and its fields merge as one, too.
 */
export const STARTER_DECK_ID = "STARTdk1";
export const STARTER_DECK_NAME = "My cards";
export const STARTER_TEMPLATE_ID = "STARTtp1";
export const STARTER_TEMPLATE_NAME = "Basic";
export const STARTER_BACK_FIELD_ID = "local-STARTbk1";

export interface StarterReport {
  readonly deck: boolean;
  readonly template: boolean;
}

/** Idempotent: adds only what is missing, and nothing at all to a collection that has decks. */
export function addStarterContent(db: SqliteHandle): StarterReport {
  let deck = false;
  let template = false;
  db.transaction(() => {
    const decks = Number((db.prepare("SELECT count(*) AS n FROM decks").get() as { n: number }).n);
    if (decks === 0) {
      db.prepare(
        `INSERT INTO decks (id, parent_id, name, reverse, archived, pos)
         VALUES (?, NULL, ?, 'inherit', 0, '000000')`,
      ).run(STARTER_DECK_ID, STARTER_DECK_NAME);
      deck = true;
    }
    if (db.prepare("SELECT 1 FROM templates WHERE id = ?").get(STARTER_TEMPLATE_ID) === undefined) {
      const templates = Number((db.prepare("SELECT count(*) AS n FROM templates").get() as { n: number }).n);
      if (templates === 0) {
        db.prepare("INSERT INTO templates (id, name, content) VALUES (?, ?, ?)").run(
          STARTER_TEMPLATE_ID,
          STARTER_TEMPLATE_NAME,
          "<< Front >>\n---\n<< Back >>",
        );
        const field = db.prepare(
          `INSERT INTO template_fields (template_id, id, name, type, source_field_id, options, pos, local)
           VALUES (?, ?, ?, 'plain', NULL, '{}', ?, 1)`,
        );
        field.run(STARTER_TEMPLATE_ID, "name", "Front", "a");
        field.run(STARTER_TEMPLATE_ID, STARTER_BACK_FIELD_ID, "Back", "b");
        template = true;
      }
    }
  })();
  return { deck, template };
}
