import type { FocusCount, ListenMode } from "./protocol.js";
import { el } from "./dom.js";
import { prependIcon, type IconName } from "./icons.js";
import { shell } from "./shell.js";
import { say } from "./ui.js";
import { ask } from "./worker-client.js";

interface Focus {
  readonly deckId: string | null;
  readonly deckName: string | null;
  readonly mode: ListenMode;
}

// Decision 80: the last mode is remembered per device, so the phone opens on the train in
// Commute and the laptop stays on All.
const MODE_KEY = "hashigo.listenMode";

function readMode(raw: string | null): ListenMode {
  return raw === "commute" || raw === "silent" ? raw : "all";
}

function storeMode(mode: ListenMode): void {
  try {
    localStorage.setItem(MODE_KEY, mode);
  } catch {
    // A private window can refuse storage; the mode then lasts this visit only.
  }
}

let current: Focus = { deckId: null, deckName: null, mode: "all" };

export function isFocused(): boolean {
  return current.deckId !== null || current.mode !== "all";
}

const chip = el<HTMLButtonElement>("focuschip");
const clear = el<HTMLButtonElement>("focusclear");
const modes = el("listenmodes");

const MODES: readonly { mode: ListenMode; text: string; glyph: IconName; title: string }[] = [
  { mode: "all", text: "All", glyph: "cards", title: "every card in today's plan" },
  { mode: "commute", text: "Commute", glyph: "headphones", title: "every card except the silent-only ones" },
  { mode: "silent", text: "Silent", glyph: "speaker-slash", title: "only the cards with no sound" },
];

function focusLabel(deckName: string | null, mode: ListenMode): string | null {
  const parts = [deckName, mode === "all" ? null : mode].filter((p): p is string => p !== null);
  return parts.length === 0 ? null : parts.join(" · ");
}

function paintChip(): void {
  // The mode has its own switch now; the chip is only for a deck focus.
  const label = current.deckName;
  chip.hidden = label === null;
  clear.hidden = focusLabel(current.deckName, current.mode) === null;
  if (label === null) return;
  chip.textContent = label;
  prependIcon(chip, "x");
  chip.setAttribute("aria-label", `reviewing ${label} only — tap to review every deck`);
  chip.title = "back to every deck";
}

function paintModes(counts: Record<ListenMode, FocusCount> | null): void {
  modes.replaceChildren(
    ...MODES.map(({ mode, text, glyph, title }) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "listenmode";
      button.setAttribute("aria-pressed", String(current.mode === mode));
      const count = counts?.[mode];
      const n = count === undefined ? null : count.due + count.fresh;
      const label = document.createElement("span");
      label.textContent = text;
      button.appendChild(label);
      if (n !== null) {
        const num = document.createElement("span");
        num.className = "listenmode-n";
        num.textContent = n.toLocaleString();
        button.appendChild(num);
      }
      prependIcon(button, glyph);
      button.title = count === undefined ? title : `${title} — ${count.due} due, ${count.fresh} new`;
      button.addEventListener("click", () => {
        if (current.mode === mode) return;
        void startFocus(current.deckId, current.deckName, mode);
      });
      return button;
    }),
  );
}

export async function refreshModeCounts(): Promise<void> {
  const counts = await ask<"focusCounts">({ kind: "focusCounts", deckId: current.deckId });
  paintModes(counts);
}

export async function startFocus(
  deckId: string | null,
  deckName: string | null,
  mode: ListenMode,
): Promise<void> {
  const reply = await ask<"focus">({ kind: "focus", deckId, mode });
  current = { deckId, deckName: deckId === null ? null : deckName, mode };
  storeMode(mode);
  paintChip();
  paintModes(null);
  document.body.setAttribute("data-view", "review");
  await shell().restartReview();
  const scope = focusLabel(current.deckName, current.mode) ?? "everything";
  say(`${scope}: ${reply.dueCount} due, ${reply.newCount} new`);
  void refreshModeCounts();
}

/** At boot, before the first card: put back the mode this device was last in. */
export async function restoreMode(): Promise<void> {
  let stored: ListenMode = "all";
  try {
    stored = readMode(localStorage.getItem(MODE_KEY));
  } catch {
    stored = "all";
  }
  if (stored !== "all") {
    await ask<"focus">({ kind: "focus", deckId: null, mode: stored });
    current = { deckId: null, deckName: null, mode: stored };
  }
  paintChip();
  paintModes(null);
  void refreshModeCounts();
}

export async function paintDeckReview(
  host: HTMLElement,
  deckId: string | null,
  deckName: string | null,
): Promise<void> {
  host.replaceChildren();
  const counts = await ask<"focusCounts">({ kind: "focusCounts", deckId });
  const make = (text: string, glyph: IconName, count: FocusCount, mode: ListenMode) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "gallery-review-go";
    const n = count.due + count.fresh;
    button.disabled = n === 0;
    button.textContent = `${text} · ${n.toLocaleString()}`;
    prependIcon(button, glyph);
    button.title = `${count.due} due, ${count.fresh} new`;
    button.addEventListener("click", () => void startFocus(deckId, deckName, mode));
    return button;
  };
  if (deckId !== null) host.appendChild(make("review this deck", "cards", counts.all, "all"));
  host.appendChild(make("silent only", "speaker-slash", counts.silent, "silent"));
}

chip.addEventListener("click", () => void startFocus(null, null, current.mode));
clear.addEventListener("click", () => void startFocus(null, null, "all"));
paintChip();
paintModes(null);
