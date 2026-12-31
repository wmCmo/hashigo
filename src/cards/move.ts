import type { SqliteHandle } from "../db/browser.js";

export interface MovedCard {
  readonly fromDeckId: string;
  readonly toPath: string;
  /** False when the card was in that deck already: nothing was written, its clock included. */
  readonly moved: boolean;
}

/**
 * Put a card in another deck (decision 97). Only `deck_id` and the card's clock change, so
 * its reviews, schedule, directions, tags, template and values stay as they are. The clock
 * is what carries the move to the other devices (decision 76).
 */
export function moveCard(db: SqliteHandle, cardId: string, deckId: string): MovedCard {
  const card = db.prepare("SELECT deck_id FROM cards WHERE id = ?").get(cardId) as
    | { deck_id: string }
    | undefined;
  if (card === undefined) throw new Error(`no card ${cardId}`);
  const deck = db.prepare("SELECT path FROM deck_paths WHERE deck_id = ?").get(deckId) as
    | { path: string }
    | undefined;
  if (deck === undefined) throw new Error(`no deck ${deckId} to move into`);
  if (card.deck_id === deckId) return { fromDeckId: deckId, toPath: deck.path, moved: false };
  db.prepare(
    "UPDATE cards SET deck_id = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?",
  ).run(deckId, cardId);
  return { fromDeckId: card.deck_id, toPath: deck.path, moved: true };
}
