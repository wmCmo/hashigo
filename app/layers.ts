import type { MountedCard, PreparedCard } from "../src/review/index.js";
import { el } from "./dom.js";

export interface Layer {
  readonly root: HTMLElement;
  readonly mounted: MountedCard<HTMLElement> | null;
  readonly prepared: PreparedCard | null;
  readonly cardId: string;
  readonly ops: boolean;
  pinned: boolean;
  archived: boolean;
  onClose?: () => void;
  /** Repaint what a card or deck change, an undo or a sync may have made stale. */
  refresh?: () => Promise<void>;
}

export const layerHost = el("layers");
export const layers: Layer[] = [];

/** A layer opened this soon after another closed is replacing it, so it does not fade in. */
const SWAP_MS = 300;
let closedAt = -Infinity;

// An observer, because several openers append to the host themselves. It runs before the
// browser paints, so a fading layer is never seen at full strength first.
new MutationObserver((records) => {
  if (performance.now() - closedAt < SWAP_MS) return;
  for (const record of records) {
    for (const node of record.addedNodes) {
      if (node instanceof HTMLElement) node.classList.add("is-entering");
    }
  }
}).observe(layerHost, { childList: true });

export function closeIfTop(root: HTMLElement): void {
  if (layers.at(-1)?.root !== root) {
    return;
  }
  closeTop();
}

export function closeTop(): void {
  const top = layers.pop();
  if (top === undefined) return;
  top.mounted?.dispose();
  top.root.remove();
  closedAt = performance.now();
  if (layerHost.childElementCount === 0) document.body.classList.remove("layered");
  const next = layers.at(-1);
  (next?.root.querySelector(".layer-close") as HTMLElement | undefined)?.focus();
  top.onClose?.();
}

export function pushLayer(layer: Layer): void {
  layerHost.appendChild(layer.root);
  document.body.classList.add("layered");
  layers.push(layer);
}

export function registerLayer(layer: Layer): void {
  layers.push(layer);
}

export function bareLayer(root: HTMLElement): Layer {
  return { root, mounted: null, prepared: null, cardId: "", ops: false, pinned: false, archived: false };
}
