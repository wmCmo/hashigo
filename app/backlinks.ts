import { ask } from "./worker-client.js";
import { el } from "./dom.js";
import { shell } from "./shell.js";
import type { ReplyFor } from "./protocol.js";

// "found in" and "N cards link here" under the card being reviewed or previewed.

const BACKLINK_ROWS = 6;

const backlinksHost = el("backlinks");
let backlinksFor: string | null = null;

export async function backlinkSection(cardId: string): Promise<HTMLElement | null> {
  let reply: ReplyFor["backlinks"];
  try {
    reply = await ask<"backlinks">({ kind: "backlinks", cardId });
  } catch {
    return null;
  }
  const cards = reply.cards;
  const found = reply.foundIn;
  if (cards.length === 0 && found === null) return null;

  const section = document.createElement("section");
  section.className = "backlinks";

  if (found !== null) {
    const head = document.createElement("h2");
    head.className = "backlinks-head";
    head.textContent = "found in";
    const row = document.createElement("button");
    row.type = "button";
    row.className = "link-item found-in";
    const name = document.createElement("b");
    name.textContent = found.name === "" ? found.cardId : found.name;
    const line = document.createElement("i");
    line.textContent = found.sentence !== "" ? found.sentence : found.deckPath;
    row.append(name, line);
    if (found.deckPath === "") row.disabled = true;
    else row.addEventListener("click", () => void shell().openPreview(found.cardId));
    section.append(head, row);
  }
  if (cards.length === 0) return section;

  const head = document.createElement("h2");
  head.className = "backlinks-head";
  head.textContent = cards.length === 1 ? "1 card links here" : `${cards.length} cards link here`;
  const list = document.createElement("div");
  list.className = "backlinks-list";
  section.append(head, list);

  const paint = (limit: number): void => {
    list.replaceChildren();
    for (const card of cards.slice(0, limit)) {
      const row = document.createElement("button");
      row.type = "button";
      row.className = "link-item";
      const name = document.createElement("b");
      name.textContent = card.name === "" ? card.cardId : card.name;
      const deck = document.createElement("i");
      deck.textContent = card.archived ? `${card.deckPath} · archived` : card.deckPath;
      row.append(name, deck);
      row.addEventListener("click", () => void shell().openPreview(card.cardId));
      list.appendChild(row);
    }
    if (cards.length > limit) {
      const more = document.createElement("button");
      more.type = "button";
      more.className = "backlinks-more";
      more.textContent = `show all ${cards.length}`;
      more.addEventListener("click", () => paint(cards.length));
      list.appendChild(more);
    }
  };
  paint(BACKLINK_ROWS);
  return section;
}

export function paintBacklinks(cardId: string): void {
  if (backlinksFor === cardId) return;
  backlinksFor = cardId;
  void (async () => {
    const section = await backlinkSection(cardId);
    if (section === null || backlinksFor !== cardId) return;
    backlinksHost.replaceChildren(section);
    backlinksHost.hidden = false;
  })();
}

export function clearBacklinks(): void {
  backlinksFor = null;
  backlinksHost.replaceChildren();
  backlinksHost.hidden = true;
}
