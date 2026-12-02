import type { SqliteHandle } from "../db/browser.js";

/**
 * CARD DECK MOVES — decision 76.
 *
 * A card's deck is set when it is made and sync never changed it afterwards: a merge
 * inserts unknown cards and leaves known ones alone. Moves travel in one synced setting,
 * `cards.moved`, as `{ cardId: { deck, at } }`. Settings merge "last merged wins", so the
 * map is united entry by entry by `at` on every merge (an older device's copy can't drop
 * a newer move), then every entry is applied. Not on each card's sync record: a new field
 * there would change every card's sent-hash, and each device would resend its whole
 * collection once.
 */
export const MOVED_KEY = "cards.moved";

export interface CardMove {
  readonly deck: string;
  readonly at: string;
}

export type CardMoves = Readonly<Record<string, CardMove>>;

export function parseMoves(value: string | null | undefined): CardMoves {
  if (value === null || value === undefined || value.trim() === "") return {};
  try {
    const parsed = JSON.parse(value) as unknown;
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: Record<string, CardMove> = {};
    for (const [cardId, move] of Object.entries(parsed as Record<string, unknown>)) {
      const m = move as { deck?: unknown; at?: unknown };
      if (typeof m?.deck === "string" && typeof m.at === "string") out[cardId] = { deck: m.deck, at: m.at };
    }
    return out;
  } catch {
    return {};
  }
}

export function readMoves(db: SqliteHandle): CardMoves {
  const row = db.prepare("SELECT value FROM settings WHERE key = ?").get(MOVED_KEY) as { value: string } | undefined;
  return parseMoves(row?.value);
}

/** Entry by entry, the later `at` wins. */
export function uniteMoves(a: CardMoves, b: CardMoves): CardMoves {
  const out: Record<string, CardMove> = { ...a };
  for (const [cardId, move] of Object.entries(b)) {
    const held = out[cardId];
    if (held === undefined || move.at > held.at) out[cardId] = move;
  }
  return out;
}

/** Store the united map and put every listed card in its deck. Returns the cards moved now. */
export function applyMoves(db: SqliteHandle, moves: CardMoves): number {
  const stored = readMoves(db);
  const value = JSON.stringify(Object.fromEntries(Object.entries(moves).sort(([x], [y]) => (x < y ? -1 : 1))));
  if (JSON.stringify(stored) !== JSON.stringify(parseMoves(value)) && Object.keys(moves).length > 0) {
    db.prepare(
      `INSERT INTO settings (key, value) VALUES (?, ?)
       ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`,
    ).run(MOVED_KEY, value);
  }
  let moved = 0;
  const deckExists = db.prepare("SELECT 1 FROM decks WHERE id = ? LIMIT 1");
  const move = db.prepare("UPDATE cards SET deck_id = ? WHERE id = ? AND deck_id IS NOT ?");
  for (const [cardId, entry] of Object.entries(moves)) {
    if (deckExists.get(entry.deck) === undefined) continue;
    moved += move.run(entry.deck, cardId, entry.deck).changes;
  }
  return moved;
}
