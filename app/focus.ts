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
const review = el("review");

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

type ModeCounts = Record<ListenMode, FocusCount>;

// The last counts, kept across repaints: switching mode doesn't change them, and
// blanking them while a fresh count runs made the switch jump.
let lastCounts: ModeCounts | null = null;
// The mode a tap asked for, painted before the worker has rebuilt anything.
let shown: ListenMode = "all";
let switching: Promise<void> | null = null;
let wanted: ListenMode | null = null;

function paintModes(): void {
  modes.replaceChildren(
    ...MODES.map(({ mode, text, glyph, title }) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "listenmode";
      button.setAttribute("aria-pressed", String(shown === mode));
      const label = document.createElement("span");
      label.className = "listenmode-label";
      label.textContent = text;
      prependIcon(label, glyph);
      const count = lastCounts?.[mode];
      const num = document.createElement("span");
      num.className = "listenmode-n";
      num.textContent = count === undefined ? "" : (count.due + count.fresh).toLocaleString();
      button.append(label, num);
      button.title = count === undefined ? title : `${title} — ${count.due} due, ${count.fresh} new`;
      button.addEventListener("click", () => chooseMode(mode));
      return button;
    }),
  );
}

/** A tap: the pill and a skeleton change NOW; the plan follows. */
function chooseMode(mode: ListenMode): void {
  if (shown === mode) return;
  shown = mode;
  paintModes();
  review.setAttribute("data-switching", "");
  wanted = mode;
  if (switching !== null) return; // the running switch picks up the latest tap
  switching = (async () => {
    try {
      // Two frames: let the highlight and skeleton reach the screen before the worker
      // starts rebuilding the plan.
      await new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));
      while (wanted !== null && wanted !== current.mode) {
        const next = wanted;
        await startFocus(current.deckId, current.deckName, next);
      }
    } finally {
      wanted = null;
      switching = null;
      review.removeAttribute("data-switching");
      if (shown !== current.mode) {
        shown = current.mode; // the switch failed: show the mode actually in force
        paintModes();
      }
    }
  })();
}

let countTimer: number | undefined;

/** Counts are the slow part; ask for them once the card is up and the clip has had its turn. */
function refreshCountsSoon(delay = 1500): void {
  window.clearTimeout(countTimer);
  countTimer = window.setTimeout(() => void refreshModeCounts(), delay);
}

export async function refreshModeCounts(): Promise<void> {
  lastCounts = await ask<"focusCounts">({ kind: "focusCounts", deckId: current.deckId });
  paintModes();
}

export async function startFocus(
  deckId: string | null,
  deckName: string | null,
  mode: ListenMode,
): Promise<void> {
  const scopeChanged = deckId !== current.deckId;
  const reply = await ask<"focus">({ kind: "focus", deckId, mode });
  current = { deckId, deckName: deckId === null ? null : deckName, mode };
  shown = mode;
  storeMode(mode);
  paintChip();
  if (scopeChanged) lastCounts = null;
  paintModes();
  document.body.setAttribute("data-view", "review");
  await shell().restartReview();
  review.removeAttribute("data-switching");
  const scope = focusLabel(current.deckName, current.mode) ?? "everything";
  say(`${scope}: ${reply.dueCount} due, ${reply.newCount} new`);
  refreshCountsSoon();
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
  shown = current.mode;
  paintChip();
  paintModes();
  refreshCountsSoon();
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
paintModes();
