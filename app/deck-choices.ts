export interface ChoiceDeck {
  readonly id: string;
  readonly path: string;
  readonly archived: boolean;
}

export interface DeckChoices<D extends ChoiceDeck> {
  /** The decks worked in last, for a picker opened with nothing typed. */
  readonly recent: readonly D[];
  readonly all: readonly D[];
}

const RECENT_SHOWN = 4;

const fold = (text: string): string => text.normalize("NFKC").toLowerCase();

/**
 * What the deck picker lists. An archived deck is not a place to put a card, except the one
 * the card is in already. Every typed word has to be somewhere in the path.
 */
export function deckChoices<D extends ChoiceDeck>(
  decks: readonly D[],
  options: { readonly query: string; readonly currentId: string; readonly recentIds: readonly string[] },
): DeckChoices<D> {
  const open = decks.filter((deck) => !deck.archived || deck.id === options.currentId);
  const words = fold(options.query).split(/\s+/).filter((word) => word !== "");
  if (words.length > 0) {
    return { recent: [], all: open.filter((deck) => words.every((word) => fold(deck.path).includes(word))) };
  }
  const byId = new Map(open.map((deck) => [deck.id, deck]));
  const recent = options.recentIds
    .filter((id) => id !== options.currentId)
    .map((id) => byId.get(id))
    .filter((deck): deck is D => deck !== undefined)
    .slice(0, RECENT_SHOWN);
  return { recent, all: open };
}

/** A path as its parents and its own name: a narrow header shortens the parents first. */
export function splitDeckPath(path: string): { readonly parents: string; readonly name: string } {
  const at = path.lastIndexOf("/");
  return { parents: path.slice(0, at + 1), name: path.slice(at + 1) };
}
