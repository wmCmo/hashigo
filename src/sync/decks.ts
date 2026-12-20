import type { SqliteHandle } from "../db/browser.js";

/**
 * DECKS TRAVEL — decision 88. Before it, sync carried a deck's flags but never the deck
 * itself, so a deck made on one device did not exist on the others and its cards were
 * dropped there (decision 83's gap; the owner's decks all came from the Mochi seed).
 * A deck's flag row now also carries its name, parent and position: a device that has
 * never seen the deck creates it, parents first, before the cards that sit in it land;
 * one that has it takes a newer rename or move (by the deck's clock). Deleting a deck
 * (only an empty one can be deleted) leaves a tombstone in `decks.deleted`, a union
 * across devices like retired clips, so another device's copy doesn't bring it back.
 */

export const DELETED_DECKS_KEY = "decks.deleted";
const DECK_ID = /^[A-Za-z0-9_-]{1,64}$/;

export interface CarriedDeck {
  readonly deckId: string;
  readonly updatedAt: string;
  readonly name?: string;
  readonly parentId?: string | null;
  readonly pos?: string;
  readonly archived?: boolean;
  readonly voice?: string;
}

export function deletedDecks(db: SqliteHandle): string[] {
  const row = db.prepare("SELECT value FROM settings WHERE key = ?").get(DELETED_DECKS_KEY) as
    | { value: string }
    | undefined;
  if (row === undefined) return [];
  try {
    const parsed: unknown = JSON.parse(row.value);
    return Array.isArray(parsed)
      ? [...new Set(parsed.filter((id): id is string => typeof id === "string" && DECK_ID.test(id)))].sort()
      : [];
  } catch {
    return [];
  }
}

export function writeDeletedDecks(db: SqliteHandle, ids: Iterable<string>): void {
  const list = [...new Set([...ids].filter((id) => DECK_ID.test(id)))].sort();
  db.prepare(
    `INSERT INTO settings (key, value) VALUES (?, ?)
     ON CONFLICT (key) DO UPDATE SET value = excluded.value,
       updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
     WHERE settings.value IS NOT excluded.value`,
  ).run(DELETED_DECKS_KEY, JSON.stringify(list));
}

/** Create the decks this device has never seen, parents before children. */
export function insertCarriedDecks(
  db: SqliteHandle,
  incoming: readonly CarriedDeck[],
  deleted: ReadonlySet<string>,
): number {
  const exists = db.prepare("SELECT 1 FROM decks WHERE id = ? LIMIT 1");
  const insert = db.prepare(
    `INSERT OR IGNORE INTO decks (id, parent_id, name, reverse, archived, voice, pos, updated_at)
     VALUES (?, ?, ?, 'inherit', ?, ?, ?, ?)`,
  );
  let waiting = incoming.filter(
    (d) => d.name !== undefined && DECK_ID.test(d.deckId) && !deleted.has(d.deckId) && exists.get(d.deckId) === undefined,
  );
  let made = 0;
  for (;;) {
    const next: CarriedDeck[] = [];
    for (const d of waiting) {
      const parent = d.parentId ?? null;
      if (parent !== null && exists.get(parent) === undefined) {
        next.push(d);
        continue;
      }
      insert.run(d.deckId, parent, d.name as string, d.archived === true ? 1 : 0, d.voice ?? null, d.pos ?? "000000", d.updatedAt);
      made += 1;
    }
    if (next.length === waiting.length || next.length === 0) break;
    waiting = next;
  }
  return made;
}

/** A newer rename or move of a deck this device has. A move that would loop is skipped. */
export function takeDeckShape(db: SqliteHandle, d: CarriedDeck): boolean {
  if (d.name === undefined) return false;
  const parent = d.parentId ?? null;
  if (parent !== null) {
    if (parent === d.deckId) return false;
    if (db.prepare("SELECT 1 FROM decks WHERE id = ? LIMIT 1").get(parent) === undefined) return false;
    const loops = db
      .prepare("SELECT 1 FROM deck_ancestry WHERE deck_id = ? AND ancestor_id = ? LIMIT 1")
      .get(parent, d.deckId);
    if (loops !== undefined) return false;
  }
  db.prepare("UPDATE decks SET name = ?, parent_id = ?, pos = COALESCE(?, pos) WHERE id = ?").run(
    d.name,
    parent,
    d.pos ?? null,
    d.deckId,
  );
  return true;
}

/** Remove the empty local decks another device deleted. A deck still holding cards stays. */
export function dropDeletedDecks(db: SqliteHandle, ids: Iterable<string>): number {
  let dropped = 0;
  const empty = db.prepare(
    "SELECT 1 FROM decks d WHERE d.id = ? AND NOT EXISTS (SELECT 1 FROM cards WHERE deck_id = d.id) AND NOT EXISTS (SELECT 1 FROM decks WHERE parent_id = d.id)",
  );
  const drop = db.prepare("DELETE FROM decks WHERE id = ?");
  for (const id of ids) {
    if (empty.get(id) === undefined) continue;
    drop.run(id);
    dropped += 1;
  }
  return dropped;
}
