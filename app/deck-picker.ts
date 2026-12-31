import type { PreparedCard } from "../src/review/index.js";
import type { DeckBrief } from "./protocol.js";
import { deckChoices, splitDeckPath } from "./deck-choices.js";
import { icon } from "./icons.js";
import { bareLayer, closeIfTop, pushLayer } from "./layers.js";
import { runCardOp } from "./ops.js";
import { count } from "./plural.js";
import { deckIndex, loadDecks, recentDecks } from "./sidebar.js";
import { ask } from "./worker-client.js";

export interface DeckButton {
  readonly button: HTMLButtonElement;
  readonly deckId: () => string;
  readonly refresh: () => Promise<void>;
}

/** The deck name in the editor's header. Pressing it moves the card (decision 97). */
export function deckButton(card: PreparedCard): DeckButton {
  let deckId = card.loaded.deckId;
  const button = document.createElement("button");
  button.type = "button";
  button.className = "gcard-op deck-pick";
  button.setAttribute("aria-haspopup", "dialog");
  const parents = document.createElement("span");
  parents.className = "deck-pick-parents";
  const name = document.createElement("span");
  name.className = "deck-pick-name";
  button.append(parents, name, icon("caret-down"));

  const paint = (path: string): void => {
    const split = splitDeckPath(path);
    parents.textContent = split.parents;
    name.textContent = split.name;
    button.title = path;
    button.setAttribute("aria-label", `${path}, change deck`);
  };
  paint(card.loaded.deckPath);

  button.addEventListener("click", () =>
    openDeckPicker(card.loaded.name || card.cardId, deckId, button, (deck) =>
      void runCardOp("setDeck", card.cardId, { deckId: deck.id }),
    ),
  );

  return {
    button,
    deckId: () => deckId,
    refresh: async () => {
      const now = (await ask<"preview">({ kind: "preview", cardId: card.cardId })).card;
      if (now === null) return;
      deckId = now.loaded.deckId;
      paint(now.loaded.deckPath);
    },
  };
}

function openDeckPicker(
  cardName: string,
  currentId: string,
  opener: HTMLElement,
  onPick: (deck: DeckBrief) => void,
): void {
  const root = document.createElement("div");
  root.className = "layer palette deck-picker";
  root.setAttribute("role", "dialog");
  root.setAttribute("aria-modal", "true");
  root.setAttribute("aria-label", `deck for ${cardName}`);
  const close = (): void => closeIfTop(root);
  const backdrop = document.createElement("div");
  backdrop.className = "layer-backdrop";
  backdrop.addEventListener("click", close);

  const panel = document.createElement("div");
  panel.className = "palette-panel";
  panel.tabIndex = -1;
  const input = document.createElement("input");
  input.className = "palette-input";
  input.type = "search";
  input.placeholder = `move ${cardName} to…`;
  input.setAttribute("aria-label", "search decks");
  input.autocomplete = "off";
  input.spellcheck = false;
  const list = document.createElement("div");
  list.className = "palette-list";
  panel.append(input, list);
  root.append(backdrop, panel);

  let rows: { readonly deck: DeckBrief; readonly row: HTMLElement }[] = [];
  let index = 0;
  const mark = (): void => {
    rows.forEach(({ row }, at) => row.classList.toggle("on", at === index));
    rows[index]?.row.scrollIntoView({ block: "nearest" });
  };
  const choose = (deck: DeckBrief): void => {
    close();
    if (deck.id !== currentId) onPick(deck);
  };
  const section = (label: string): void => {
    const head = document.createElement("p");
    head.className = "deck-picker-head";
    head.textContent = label;
    list.appendChild(head);
  };
  const add = (deck: DeckBrief): void => {
    const row = document.createElement("button");
    row.type = "button";
    row.className = "palette-row";
    const name = document.createElement("span");
    name.className = "palette-name";
    name.textContent = deck.path;
    const meta = document.createElement("span");
    meta.className = "palette-meta";
    meta.textContent = count(deck.cards, "card");
    if (deck.id === currentId) {
      row.setAttribute("aria-current", "true");
      meta.textContent += " · this card's deck";
      name.appendChild(icon("check"));
    }
    row.append(name, meta);
    row.addEventListener("click", () => choose(deck));
    list.appendChild(row);
    rows.push({ deck, row });
  };
  // On a phone the keyboard would cover half the list, and the recent decks are on top. Nor
  // is a row marked there before he types: it would read as the card's own deck.
  const keyboard = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
  const repaint = (): void => {
    const { recent, all } = deckChoices(deckIndex, { query: input.value, currentId, recentIds: recentDecks });
    list.replaceChildren();
    rows = [];
    index = keyboard || input.value.trim() !== "" ? 0 : -1;
    if (recent.length > 0) {
      section("recent");
      recent.forEach(add);
      section("all decks");
    }
    all.forEach(add);
    if (all.length === 0) section(input.value.trim() === "" ? "no decks" : `no deck matching ${input.value.trim()}`);
    mark();
    list.scrollTop = 0;
  };

  input.addEventListener("input", repaint);
  input.addEventListener("keydown", (event) => {
    if (event.isComposing) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      index = Math.max(0, Math.min(rows.length - 1, index + (event.key === "ArrowDown" ? 1 : -1)));
      mark();
    } else if (event.key === "Enter") {
      event.preventDefault();
      event.stopPropagation();
      const hit = rows[index];
      if (hit !== undefined) choose(hit.deck);
    }
  });

  pushLayer({ ...bareLayer(root), onClose: () => opener.focus() });
  repaint();
  if (deckIndex.length === 0) void loadDecks().then(repaint);
  if (keyboard) input.focus();
  else panel.focus();
}
