import { BlobUrlScope } from "../src/blobs/url.js";
import { audioAddress } from "../src/render/audio.js";
import { browserDocument, CLASS } from "../src/render/index.js";
import { mountPrepared, type MountedCard, type PreparedCard } from "../src/review/index.js";
import { ask, listenToWorker } from "./worker-client.js";
import {
  bareLayer,
  closeIfTop,
  closeTop,
  layerHost,
  layers,
  registerLayer,
  type Layer,
} from "./layers.js";
import { el } from "./dom.js";
import { checkEviction, checkPersistence, exportBackup } from "./backup-ui.js";
import {
  attachLinkEditing,
  confirmDelete,
  openEditorById,
  pushUndo,
  refreshAfterOp,
  runCardOp,
  runUndo,
  holdUndo,
  templateRow,
} from "./ops.js";
import { deckButton } from "./deck-picker.js";
import { newCardFrom, setReviewCard } from "./found-in.js";
import { fillAccents } from "./accent-fill.js";
import { watchForUpdates } from "./update-check.js";
import { localDate, shouldStartNewDay } from "./new-day.js";
import { isFocused, restoreMode } from "./focus.js";
import { keptDay, LATE_NIGHT_ENDED_KEY, LATE_NIGHT_KEY, stampNow } from "../src/session/late-night.js";
import {
  closeSidebar,
  fillSidebar,
  openSidebar,
  pushAfterBoot,
  railStanding,
  schedulePush,
} from "./sidebar.js";
import { openGalleryFromUrl } from "./gallery.js";
import { openPalette } from "./palette.js";
import { checkDevice, showDeviceGuard, whoami } from "./account.js";
import { provideShell } from "./shell.js";
import { line, say } from "./ui.js";
import { openVoiceDialog } from "./voice-dialog.js";
import { hydrateIcons, icon, opIcon, prependIcon, setIcon, type IconName } from "./icons.js";
import { versionLabel } from "./version.js";
import { count } from "./plural.js";
import { forgetMergedPeers } from "./sync-client.js";
import { attachDraw, type DrawHandle, type DrawSurface } from "../src/render/draw.js";
import {
  attachInput,
  type AnswerCheck,
  type InputHandle,
  type InputSurface,
} from "../src/render/input.js";
import type { RenderResult } from "../src/render/index.js";
import type { ShadowingSide } from "../src/render/reveal.js";
import { isTypingTarget, type KeyTarget } from "./keys.js";
import { cardIdToCopy } from "./copy-id.js";
import { handleLineKeys } from "./line-edit.js";
import { clearVisits, noteVisit } from "./visits.js";
import { mountClimb } from "./climb.js";
import { overdueLabel, overdueTitle } from "./overdue.js";
import { lastSeenLabel, lastSeenTitle } from "./last-seen.js";
import { barValueText, barWidths } from "./progress.js";
import { reviewAction } from "./review-keys.js";
import {
  heroLength,
  promptPositions as promptBoundary,
  sideScale,
  visiblePositions,
  type BoundarySide,
} from "./review-boundary.js";
import { toggleCloze } from "./cloze-toggle.js";
import { fieldKind } from "../src/fields/index.js";
import { exampleSentencePrompt, isEnglishSentenceField } from "./example-sentence.js";
import { revealScroll } from "./review-scroll.js";
import { revealSteps, type RevealStep } from "./review-steps.js";
import {
  CAPTURE,
  DEFAULT_PLAYBACK,
  mayPlayClip,
  nextSpeed,
  pickRecordingType,
  readPlayback,
  speedLabel,
  takeLabels,
  writePlayback,
  type Playback,
  type TakeState,
} from "./shadow-controls.js";
import type {
  AnswerRefusal,
  ReplyFor,
  TemplateChoice,
} from "./protocol.js";
import type { FieldOutput } from "./field-ops.js";
import { bootSync, showFetchProgress, stopClimb } from "./boot-screen.js";
import { backlinkSection, clearBacklinks, paintBacklinks } from "./backlinks.js";
import {
  autoFill,
  fillGeneratedText,
  generateGap,
  MAKING_CLIP_HINT,
  NO_CLIP_HINT,
  offerMissingClip,
  openRedoDialog,
  stillMaking,
} from "./generation.js";

listenToWorker({ log: (m) => line(m.text, m.level), fetching: showFetchProgress });
provideShell({
  showSessionCard,
  restartReview: async () => {
    doneView.hidden = true;
    reviewView.hidden = false;
    await showSessionCard();
  },
  repaintReviewFlags,
  openPreview,
  paintLayerOps,
  openEditorFor,
  currentCard: () => mounted,
  scaleSides,
  remountAfterEdit,
  showCardAt,
});

const bootView = el("boot");
const reviewView = el("review");
const deckLine = el("deck");
const cardHost = el("cardhost");
const hintLine = el("hint");
const peekLine = el("peek");
const peekText = el("peektext");
const progressLabel = el("progress");
const progressBar = el("progressbar");
const progressFill = el("progressfill");
const progressMiss = el("progressmiss");
const revealButton = el<HTMLButtonElement>("reveal");
const revealWord = el("revealword");
const forgotButton = el<HTMLButtonElement>("forgot");
const rememberedButton = el<HTMLButtonElement>("remembered");
const replayButton = el<HTMLButtonElement>("replay");
hydrateIcons();
el("bootversion").textContent = versionLabel();
const readingButton = el<HTMLButtonElement>("readingtoggle");
const doneView = el("done");
const doneText = el("donetext");
const doneHead = el("donehead");
const firstCardButton = el<HTMLButtonElement>("firstcard");
/** Set at boot: the collection held no card at all (a new user, decision 83). */
let collectionEmpty = false;
firstCardButton.addEventListener("click", () => {
  openSidebar();
  el("sidebar").querySelector<HTMLInputElement>(".newcard-title")?.focus();
});

const climb = mountClimb(
  document.getElementById("climbmark") as unknown as SVGSVGElement,
);


let scope: BlobUrlScope | null = null;
let mounted: MountedCard<HTMLElement> | null = null;
let drill: ShadowingSide<HTMLElement> | null = null;
let steps: RevealStep[] = [];
let stepIndex = 0;
let quietEntry = false;
let replayState: "ready" | "missing" = "ready";
let shownAt = 0;
let revealed = false;
let askedOnEntry = false;
let currentCardId: string | null = null;
let previewOfCurrent: PreparedCard | null = null;
setReviewCard(() => ({ host: cardHost, prepared: previewOfCurrent }));
let drawHandles: DrawHandle[] = [];
let inputHandles: InputHandle[] = [];
let currentPinned = false;
let currentArchived = false;
let peekOffset = 0;
// PREVIEW (2026-12-04, Zach: "preview should show the actual review screen, except that
// we're not reviewing anything"). The review screen shows this card instead of the plan's:
// the same prompt side, audio on entry, canvas and reveal steps. Nothing is graded; a
// grade, the arrows or the tag end it and the view it came from reopens.
let lastProgress: ReplyFor["next"]["progress"] | null = null;
let previewing: { cardId: string; reply: ReplyFor["preview"] } | null = null;

function makeDrawable(result: { widgets: readonly { element: HTMLElement; name: string; attributes: Readonly<Record<string, string>> }[] }): DrawHandle[] {
  const handles: DrawHandle[] = [];
  for (const widget of result.widgets) {
    if (widget.name !== "draw") continue;
    if (!(widget.element instanceof HTMLCanvasElement)) continue;
    const handle = attachDraw(widget, widget.element as unknown as DrawSurface);
    handles.push(handle);
    const bar = document.createElement("div");
    bar.className = "draw-bar";
    for (const [label, run] of [
      ["undo stroke", () => handle.undo()],
      ["clear", () => handle.clear()],
    ] as const) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "draw-button";
      button.textContent = label;
      button.addEventListener("click", (event) => {
        event.preventDefault();
        run();
      });
      bar.appendChild(button);
    }
    widget.element.insertAdjacentElement("afterend", bar);
    if (DRAW_DEBUG) instrumentDraw(widget.element, bar);
  }
  return handles;
}

const DRAW_DEBUG = new URLSearchParams(location.search).has("drawdebug");

function instrumentDraw(canvas: HTMLCanvasElement, bar: HTMLElement): void {
  const readout = document.createElement("pre");
  readout.className = "draw-debug";
  bar.insertAdjacentElement("afterend", readout);

  const counts: Record<string, number> = Object.create(null) as Record<string, number>;
  const paint = (): void => {
    const rect = canvas.getBoundingClientRect();
    const seen = Object.keys(counts)
      .map((type) => `${type} ${counts[type] ?? 0}`)
      .join("  ");
    readout.textContent =
      `touch-action  ${getComputedStyle(canvas).touchAction}\n` +
      `css           ${Math.round(rect.width)} x ${Math.round(rect.height)}\n` +
      `backing       ${canvas.width} x ${canvas.height}   dpr ${devicePixelRatio}\n` +
      `strokes       ${canvas.getAttribute("data-strokes") ?? "?"}\n` +
      `events        ${seen === "" ? "none yet — draw on the canvas" : seen}`;
  };

  for (const type of [
    "pointerdown",
    "pointermove",
    "pointerup",
    "pointercancel",
    "lostpointercapture",
    "touchstart",
    "touchmove",
  ]) {
    canvas.addEventListener(
      type,
      () => {
        counts[type] = (counts[type] ?? 0) + 1;
        paint();
      },
      { passive: true },
    );
  }
  paint();
}

const footer = el("footer");
const measureFooter = (): void => {
  document.documentElement.style.setProperty("--footer-h", `${footer.offsetHeight}px`);
};
new ResizeObserver(measureFooter).observe(footer);
measureFooter();

function makeCheckable(
  result: {
    widgets: readonly {
      element: HTMLElement;
      name: string;
      expected: string | null;
    }[];
  },
  onSubmit: ((check: AnswerCheck | null) => void) | null,
): InputHandle[] {
  const handles: InputHandle[] = [];
  for (const widget of result.widgets) {
    if (widget.name !== "input") continue;
    if (!(widget.element instanceof HTMLInputElement)) continue;
    handles.push(
      attachInput(widget, widget.element as unknown as InputSurface, {
        foldKana: true,
        ...(onSubmit === null ? {} : { onSubmit }),
      }),
    );
  }
  return handles;
}

function setState(state: "prompt" | "revealing" | "revealed"): void {
  reviewView.setAttribute("data-state", state);
}

function visibleSides(result: RenderResult<HTMLElement>): number[] {
  return visiblePositions(boundarySides(result));
}

function promptPositions(card: MountedCard<HTMLElement>): number[] {
  return promptBoundary(boundarySides(card.result));
}

function boundarySides(result: RenderResult<HTMLElement>): BoundarySide[] {
  return result.sides.map((side) => ({
    position: side.position,
    index: side.index,
    empty: side.empty,
    text: side.element.textContent ?? "",
  }));
}

function releaseCard(): void {
  dropTake();
  for (const handle of drawHandles) handle.detach();
  drawHandles = [];
  for (const handle of inputHandles) handle.detach();
  inputHandles = [];
  mounted?.dispose();
  scope?.releaseAll();
  mounted = null;
  scope = null;
  drill = null;
  steps = [];
  stepIndex = 0;
  cardHost.replaceChildren();
  clearBacklinks();
}

async function showCardAt(): Promise<void> {
  const reply = previewing === null ? await ask<"next">({ kind: "next", offset: peekOffset }) : previewReply(previewing.reply);
  if (previewing !== null) {
    doneView.hidden = true;
    reviewView.hidden = false;
  }
  maxLookBehind = reply.progress.answered;
  lastProgress = reply.progress;
  progressLabel.textContent =
    `${reply.progress.answeredToday}/${reply.progress.plannedToday}` +
    (reply.progress.reasksRemaining > 0 ? ` +${reply.progress.reasksRemaining}` : "");
  progressLabel.title =
    `${reply.progress.answeredToday} answered of ${reply.progress.plannedToday} planned today` +
    (reply.progress.reasksRemaining > 0 ? ` · ${reply.progress.reasksRemaining} to see again` : "");

  const widths = barWidths(reply.progress);
  progressFill.style.width = `${widths.donePercent.toFixed(2)}%`;
  progressMiss.style.width = `${widths.missedPercent.toFixed(2)}%`;
  progressBar.setAttribute("aria-valuenow", String(widths.done));
  progressBar.setAttribute("aria-valuemax", String(widths.planned));
  progressBar.setAttribute("aria-valuetext", barValueText(widths));

  if (reply.card === null) {
    if (peekOffset !== 0) {
      peekOffset = 0;
      await showCardAt();
      say("that is the end of the plan — back to your card");
      return;
    }
    releaseCard();
    reviewView.hidden = true;
    doneView.hidden = false;
    const welcoming =
      collectionEmpty && reply.progress.answeredToday === 0 && reply.progress.plannedToday === 0;
    firstCardButton.hidden = !welcoming;
    el("backup").hidden = welcoming;
    doneHead.textContent = welcoming ? "welcome to hashigo" : "congrats, one rung up";
    doneText.textContent = welcoming
      ? "your collection is empty. make a card, and it joins your reviews the next time you open hashigo."
      : `${reply.progress.answeredToday} answered · ${reply.progress.reasksQueued} shown again`;
    if (!welcoming) void climb.step();
    void endLateNight();
    return;
  }

  releaseCard();
  revealed = false;
  currentCardId = reply.card.cardId;
  previewOfCurrent = reply.card;
  currentPinned = reply.pinned;
  currentArchived = reply.archived;
  paintCardOps();
  scope = new BlobUrlScope();

  const card = mountPrepared<HTMLElement>(reply.card, {
    document: browserDocument(document),
    playback: currentPlayback,
    resolve: async (address) => (await ask<"payload">({
      kind: "payload",
      cardId: reply.card!.cardId,
      address,
    })).payload,
    onOutcome: (outcome) => {
      const button = outcome.mount.element.nextElementSibling;
      if (button instanceof HTMLButtonElement && button.classList.contains("clip")) {
        button.setAttribute("data-clip", outcome.kind);
        button.disabled = outcome.kind === "missing" || outcome.kind === "unaddressable";
        if (button.disabled) button.title = `no clip on this device for ${outcome.mount.alt}`;
        if (outcome.kind === "missing") offerMissingClip(card, outcome.mount, button);
      }
      if (outcome.kind === "playing" || outcome.kind === "replayed") {
        replayState = "ready";
        paintReplay(drill === null ? "none" : "ready");
        return;
      }
      const asked = card.loop.log.some((event) => event.kind === "prompt");
      const showHint = asked || card.mode.mode === "identify";
      if (outcome.kind === "deferred") return;
      if (outcome.kind === "blocked" && !(outcome.detail ?? "").includes("NotSupportedError")) {
        if (showHint) hintLine.textContent = "tap play to hear it, then reveal";
        replayState = "ready";
        paintReplay(drill === null ? "none" : "ready");
        return;
      }
      if (showHint) {
        const making = stillMaking(card.cardId);
        hintLine.textContent =
          outcome.kind === "missing"
            ? making
              ? MAKING_CLIP_HINT
              : NO_CLIP_HINT
            : outcome.kind === "unaddressable"
              ? "no clip for this card — reveal to read it"
              : "the clip didn't play — reveal to read it";
      }
      replayState = "missing";
      paintReplay("missing");
    },
  });
  mounted = card;
  void fillGeneratedText(card);

  const shown = visibleSides(card.result);
  const prompt = new Set(promptPositions(card));
  steps = revealSteps(
    shown.map((position) => {
      const side = card.loop.side(position);
      return {
        position,
        clozes: side?.clozes.length ?? 0,
        audio: side?.audio.length ?? 0,
        prompt: prompt.has(position),
      };
    }),
  );
  stepIndex = 0;
  drill = null;
  replayState = "ready";

  for (const side of card.result.sides) {
    side.element.hidden = side.empty || !prompt.has(side.position);
    if (prompt.has(side.position)) side.element.classList.add("drill");
  }
  scaleSides(card);
  markAccentLabel(card);
  mountClipButtons(card);

  cardHost.appendChild(card.result.root);
  drawHandles = makeDrawable(card.result as never);
  inputHandles = makeCheckable(card.result as never, (check) => {
    if (check !== null) {
      hintLine.textContent = check.ok
        ? `correct — ${check.expected}`
        : `you typed ${check.typed || "nothing"} · the card says ${check.expected}`;
    }
    if (!revealed) reveal();
  });
  const path = document.createElement("span");
  path.className = "deck-path";
  path.textContent = reply.deckPath;
  deckLine.replaceChildren(path);
  if (previewing !== null) {
    const chip = tag("preview · not graded", "reasktag", "eye");
    chip.setAttribute("role", "button");
    chip.tabIndex = 0;
    chip.title = "end the preview and go back to the plan";
    chip.addEventListener("click", () => void endPreview());
    deckLine.appendChild(chip);
    progressLabel.textContent = "preview";
    progressLabel.title = "previewing a card — nothing is graded";
  }
  if (reply.isNew) deckLine.appendChild(tag("new card", "newtag", "sparkle"));
  if (reply.reask) deckLine.appendChild(tag("again · not graded", "reasktag", "repeat-once"));
  if (reply.card.direction === "reverse") deckLine.appendChild(tag("reversed", "reversetag", "arrows-left-right"));
  const late = overdueLabel(reply.overdueDays);
  if (late !== null) {
    const chip = tag(late, "latetag", "clock");
    chip.title = overdueTitle(reply.overdueDays, reply.dueAt);
    deckLine.appendChild(chip);
  }
  const seen = lastSeenLabel(reply.lastReviewedAt);
  if (seen !== null) {
    const chip = tag(seen, "seentag", "calendar-blank");
    chip.title = lastSeenTitle(reply.lastReviewedAt) ?? "";
    deckLine.appendChild(chip);
  }

  readingButton.hidden = card.mode.readingFieldId === null;
  paintReadingButton(card.mode.reading);

  setState("prompt");
  revealWord.textContent = "reveal";
  prependIcon(revealButton, "eye");
  if (!quietEntry) for (const position of prompt) card.enter(position);

  const prompted = card.loop.log.find((event) => event.kind === "prompt");
  const asked = prompted !== undefined;
  if (prompted !== undefined) drill = prompted.side;
  const typing = card.result.widgets.length > 0;
  hintLine.textContent = asked
    ? "listen, name the word, then reveal"
    : card.mode.mode === "identify"
      ? "name it, then reveal"
      : card.mode.accentDrill
        ? "say the contour aloud, then reveal"
        : typing
          ? "answer on the card, then reveal"
          : "answer, then reveal";

  askedOnEntry = asked;
  reviewView.toggleAttribute("data-asked", asked);
  paintReplay(drill === null ? "none" : "ready");

  shownAt = performance.now();
  paintPeek();
}

function paintReplay(state: "none" | "ready" | "missing"): void {
  replayButton.hidden = state === "none";
  replayButton.disabled = state === "missing";
  replayButton.title =
    state === "missing" ? "no clip on this device for this card" : "play the clip again";
}

function paintPeek(): void {
  const peeking = peekOffset !== 0;
  reviewView.toggleAttribute("data-peek", peeking);
  const behind = peekOffset < 0;
  forgotButton.disabled = behind;
  rememberedButton.disabled = behind;
  peekLine.hidden = !peeking;
  peekText.textContent = peeking
    ? behind
      ? `${peekOffset} back — already answered, so it cannot be graded again`
      : `+${peekOffset} ahead — grade it here and it leaves the queue`
    : "";
}

async function showSessionCard(): Promise<void> {
  peekOffset = 0;
  previewing = null;
  await showCardAt();
}

function previewReply(card: ReplyFor["preview"]): ReplyFor["next"] {
  return {
    card: card.card,
    deckPath: card.deckPath,
    pinned: card.pinned,
    archived: card.archived,
    isNew: false,
    reask: false,
    overdueDays: 0,
    dueAt: null,
    lastReviewedAt: null,
    progress: lastProgress!,
    kind: "card",
    id: 0,
  };
}

async function startPreview(cardId: string): Promise<void> {
  const reply = await ask<"preview">({ kind: "preview", cardId });
  if (reply.card === null) {
    say("that card is not in this database", true);
    return;
  }
  lastProgress ??= (await ask<"next">({ kind: "next", offset: 0 })).progress;
  while (layers.length > 0) closeTop();
  peekOffset = 0;
  previewing = { cardId, reply };
  await showCardAt();
}

holdUndo(async () => {
  if (previewing === null) return false;
  say("undo is off in a preview — nothing was graded, back to the plan");
  await endPreview();
  return true;
});

async function endPreview(): Promise<void> {
  const cardId = previewing?.cardId ?? null;
  await showSessionCard();
  if (cardId !== null) await openPreview(cardId);
}

function tag(text: string, className: string, glyph?: IconName): HTMLElement {
  const span = document.createElement("span");
  span.className = className;
  span.textContent = text;
  if (glyph !== undefined) prependIcon(span, glyph);
  return span;
}

function reveal(): void {
  const card = mounted;
  if (card === null) return;

  const step = steps[stepIndex];
  let arrived: HTMLElement | null = null;
  if (step !== undefined) {
    stepIndex += 1;
    arrived = runStep(card, step);
  }
  settleReveal(card);
  if (arrived !== null) followReveal(arrived);
}

function runStep(
  card: MountedCard<HTMLElement>,
  step: RevealStep,
  silent = false,
): HTMLElement | null {
  const side = card.loop.side(step.position);
  if (side === null) return null;
  if (step.show) {
    side.element.hidden = false;
    card.loop.enter(step.position);
  }
  const mount = step.cloze === null ? undefined : side.clozes[step.cloze];
  if (mount !== undefined) side.revealCloze(mount, "caller", { silent });
  else side.reveal("caller", { silent });
  if (side.revealed && side.audio.length > 0) drill = side;
  return step.show ? side.element : (mount?.element ?? side.element);
}

function followReveal(target: HTMLElement): void {
  requestAnimationFrame(() => {
    const header = document.querySelector<HTMLElement>(".review header");
    const rect = target.getBoundingClientRect();
    const by = revealScroll({
      top: header === null ? 0 : header.offsetHeight,
      bottom: window.innerHeight - footer.offsetHeight,
      elementTop: rect.top,
      elementBottom: rect.bottom,
      gap: 16,
    });
    if (by === 0) return;
    window.scrollBy({
      top: by,
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
    });
  });
}

function settleReveal(card: MountedCard<HTMLElement>): void {
  while (stepIndex < steps.length && stepDone(card, steps[stepIndex]!)) stepIndex += 1;
  if (stepIndex > 0) revealed = true;

  if (stepIndex >= steps.length) {
    revealed = true;
    for (const rendered of card.result.sides) {
      if (!rendered.empty) rendered.element.hidden = false;
    }
    for (const side of card.loop.sides) side.reveal("caller", { silent: true });
    setState("revealed");
    if (currentCardId !== null) paintBacklinks(currentCardId);
  } else {
    setState("revealing");
    revealWord.textContent = `next · ${steps.length - stepIndex}`;
    prependIcon(revealButton, "arrow-down");
  }
  paintReplay(drill === null ? "none" : replayState);
}

function mountClipButtons(card: MountedCard<HTMLElement>): void {
  for (const side of card.loop.sides) {
    for (const clip of side.audio) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "clip";
      button.append(icon("play"), icon("play-fill"));
      button.setAttribute("aria-label", "play this clip");

      const media = clip.element as unknown as HTMLMediaElement;
      const paint = (): void => {
        const at = media.duration > 0 ? Math.min(1, media.currentTime / media.duration) : 0;
        button.style.setProperty("--played", `${(at * 100).toFixed(1)}%`);
      };
      media.addEventListener("timeupdate", paint);
      media.addEventListener("ended", () => button.style.setProperty("--played", "0%"));
      media.addEventListener("play", () => {
        const frame = (): void => {
          if (media.ended) {
            button.style.setProperty("--played", "0%");
            return;
          }
          paint();
          if (!media.paused) requestAnimationFrame(frame);
        };
        requestAnimationFrame(frame);
      });

      button.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        if (!mayPlayClip(takeState)) return;
        side.play(clip, { unmask: false });
      });
      clip.element.insertAdjacentElement("afterend", button);
    }
  }
}

function stepDone(card: MountedCard<HTMLElement>, step: RevealStep): boolean {
  const side = card.loop.side(step.position);
  if (side === null) return true;
  if (step.cloze === null) return side.revealed;
  return side.clozes[step.cloze]?.revealed === true;
}

const REFUSAL: Record<AnswerRefusal, string> = {
  "already-answered": "you already answered this one — ctrl+z to take it back",
  "nothing-there": "there is no card there",
};


function markAccentLabel(card: MountedCard<HTMLElement>): void {
  const field = card.loaded.template?.fields.find((f) => f.type === "accent");
  if (field === undefined) return;
  const value = (card.loaded.values.get(field.id) ?? "").trim();
  if (value === "") return;
  const title = `${field.name} — the accent pattern`;
  for (const side of card.result.sides) {
    for (const element of side.element.querySelectorAll<HTMLElement>("*")) {
      if ((element.textContent ?? "").trim() !== value) continue;
      if (element.querySelector("*") !== null) continue;
      element.classList.add("accent-label");
      element.setAttribute("title", title);
    }
    const walker = document.createTreeWalker(side.element, NodeFilter.SHOW_TEXT);
    const bare: Text[] = [];
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      if ((node.textContent ?? "").trim() !== value) continue;
      if ((node.parentElement?.classList.contains("accent-label") ?? false)) continue;
      bare.push(node as Text);
    }
    for (const node of bare) {
      const span = document.createElement("span");
      span.className = "accent-label";
      span.setAttribute("title", title);
      span.textContent = node.textContent;
      node.parentNode?.replaceChild(span, node);
    }
  }
}

function contentText(element: HTMLElement): string {
  let text = "";
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    if (node.parentElement?.closest("button") !== null) continue;
    text += node.textContent ?? "";
  }
  return text;
}

function scaleSides(card: MountedCard<HTMLElement>): void {
  for (const side of card.result.sides) {
    const text = contentText(side.element);
    side.element.setAttribute("data-scale", sideScale(text));
    const hero = heroLength(text);
    if (hero > 0) side.element.setAttribute("data-hero", String(hero));
    else side.element.removeAttribute("data-hero");
  }
}

async function grade(remembered: boolean): Promise<void> {
  if (mounted === null) return;
  if (previewing !== null) {
    say(`preview over — nothing was graded (you'd have pressed ${remembered ? "remembered" : "forgot"})`);
    await endPreview();
    return;
  }
  const durationMs = Math.round(performance.now() - shownAt);
  forgotButton.disabled = true;
  rememberedButton.disabled = true;
  const offset = peekOffset;
  try {
    const reply = await ask<"answer">({
      kind: "answer",
      remembered,
      durationMs,
      offset: peekOffset,
    });
    if (reply.refused !== null) {
      say(REFUSAL[reply.refused], true);
      paintPeek();
      return;
    }
    peekOffset = offset;
    if (reply.graded && reply.dueAt !== null) {
      line(
        `graded · due ${reply.dueAt.slice(0, 10)} · ${reply.writeMs.toFixed(1)} ms write · ` +
          `${reply.openStatements} open / ${reply.cachedStatements} cached statements`,
        "good",
      );
      schedulePush();
    }
    pushUndo({
      describe: `${remembered ? "remembered" : "forgot"} ${
        previewOfCurrent?.loaded.name ?? "a card"
      }`,
      run: async () => {
        const undone = await ask<"ungrade">({ kind: "ungrade" });
        say(undone.describe);
        await showSessionCard();
      },
    });
    await showCardAt();
  } finally {
    forgotButton.disabled = false;
    rememberedButton.disabled = false;
  }
}

function paintReadingButton(value: boolean): void {
  readingButton.setAttribute("aria-pressed", String(value));
  readingButton.title = value
    ? "Reading = true — press to make it false"
    : "Reading = false — press to make it true";
}

async function flipReading(): Promise<void> {
  const card = mounted;
  if (card === null || card.mode.readingFieldId === null || currentCardId === null) return;
  const value = !card.mode.reading;
  readingButton.disabled = true;
  try {
    await ask<"reading">({ kind: "reading", cardId: currentCardId, value });
    paintReadingButton(value);
    hintLine.textContent = `Reading = ${value} — takes effect next time this card comes up`;
  } finally {
    readingButton.disabled = false;
  }
}

revealButton.addEventListener("click", reveal);
forgotButton.addEventListener("click", () => void grade(false));
rememberedButton.addEventListener("click", () => void grade(true));
replayButton.addEventListener("click", () => {
  if (!mayPlayClip(takeState)) return;
  drill?.replay();
});
readingButton.addEventListener("click", () => void flipReading());
el("backup").addEventListener("click", () => void exportBackup());
window.addEventListener("appinstalled", () => void checkPersistence());

const moreButton = el<HTMLButtonElement>("opmore");

function paintCardOps(): void {
  const flags = [currentPinned ? "pinned" : "", currentArchived ? "archived" : ""].filter(
    (flag) => flag !== "",
  );
  moreButton.classList.toggle("on", flags.length > 0);
  moreButton.title = flags.length === 0 ? "card actions" : `card actions — ${flags.join(", ")}`;
}

async function repaintReviewFlags(): Promise<void> {
  if (currentCardId === null) return;
  const state = await ask<"preview">({ kind: "preview", cardId: currentCardId });
  currentPinned = state.pinned;
  currentArchived = state.archived;
  paintCardOps();
}

moreButton.addEventListener("click", () => {
  if (currentCardId !== null) {
    openCardMenu(currentCardId, previewOfCurrent?.loaded.name ?? currentCardId);
  }
});

const PLAYBACK_KEY = "hashigo.playback";

let playbackState: Playback = DEFAULT_PLAYBACK;
try {
  playbackState = readPlayback(localStorage.getItem(PLAYBACK_KEY));
} catch {
}

function currentPlayback(): Playback {
  return playbackState;
}

const loopButton = el<HTMLButtonElement>("oploop");
const speedButton = el<HTMLButtonElement>("opspeed");
const recordButton = el<HTMLButtonElement>("oprecord");
const takeButton = el<HTMLButtonElement>("optake");

let takeState: TakeState = "idle";
let takeUrl: string | null = null;
let recorder: MediaRecorder | null = null;
let recordingStream: MediaStream | null = null;
const takeAudio = new Audio();
let takeGeneration = 0;

function savePlayback(): void {
  try {
    localStorage.setItem(PLAYBACK_KEY, writePlayback(playbackState));
  } catch {
  }
  paintShadowbar();
}

function opLabel(button: HTMLElement): HTMLElement {
  return button.querySelector<HTMLElement>(".op-label") ?? button;
}

function paintShadowbar(): void {
  loopButton.classList.toggle("on", playbackState.loop);
  loopButton.setAttribute("aria-pressed", String(playbackState.loop));
  opLabel(speedButton).textContent = speedLabel(playbackState.rate);
  speedButton.classList.toggle("on", playbackState.rate !== 1);

  const labels = takeLabels(takeState);
  opLabel(recordButton).textContent = labels.record;
  recordButton.disabled = labels.recordDisabled;
  recordButton.classList.toggle("arm", takeState === "recording");
  recordButton.title =
    takeState === "denied"
      ? "no microphone here — the permission was refused, or this browser has none"
      : "record yourself saying it, then play both back";
  takeButton.hidden = labels.take === null;
  if (labels.take !== null) opLabel(takeButton).textContent = labels.take;
}

function silenceClips(): void {
  for (const media of mounted?.result.media ?? []) {
    const element = media.element as unknown as { pause?: () => void };
    element.pause?.();
  }
}

function releaseTake(): void {
  takeAudio.pause();
  if (takeUrl !== null) URL.revokeObjectURL(takeUrl);
  takeUrl = null;
}

function dropTake(): void {
  takeGeneration += 1;
  if (takeState === "recording") recorder?.stop();
  recorder = null;
  for (const track of recordingStream?.getTracks() ?? []) track.stop();
  recordingStream = null;
  releaseTake();
  if (takeState !== "denied") takeState = "idle";
  paintShadowbar();
}

async function toggleRecord(): Promise<void> {
  if (takeState === "recording") {
    recorder?.stop();
    return;
  }
  if (takeState === "arming" || takeState === "denied") return;

  silenceClips();
  releaseTake();
  takeState = "arming";
  paintShadowbar();

  const generation = takeGeneration;
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: CAPTURE });
  } catch (cause) {
    takeState = "denied";
    paintShadowbar();
    say(`no microphone — ${(cause as Error).message}`, true);
    return;
  }
  if (generation !== takeGeneration) {
    for (const track of stream.getTracks()) track.stop();
    return;
  }

  recordingStream = stream;
  const type = pickRecordingType((candidate) => MediaRecorder.isTypeSupported(candidate));
  recorder = new MediaRecorder(stream, type === "" ? {} : { mimeType: type });
  const chunks: Blob[] = [];
  recorder.addEventListener("dataavailable", (event) => {
    if (event.data.size > 0) chunks.push(event.data);
  });
  recorder.addEventListener("stop", () => {
    for (const track of stream.getTracks()) track.stop();
    if (generation !== takeGeneration) return;
    recordingStream = null;
    takeUrl = URL.createObjectURL(new Blob(chunks, type === "" ? {} : { type }));
    takeAudio.src = takeUrl;
    takeState = "take";
    paintShadowbar();
  });
  recorder.start();
  takeState = "recording";
  paintShadowbar();
}

function playTake(): void {
  if (takeUrl === null) return;
  takeAudio.currentTime = 0;
  takeAudio.preservesPitch = true;
  takeAudio.playbackRate = playbackState.rate;
  void takeAudio.play().catch(() => say("could not play your take", true));
}

loopButton.addEventListener("click", () => {
  playbackState = { ...playbackState, loop: !playbackState.loop };
  savePlayback();
});
speedButton.addEventListener("click", () => {
  playbackState = { ...playbackState, rate: nextSpeed(playbackState.rate) };
  savePlayback();
});
recordButton.addEventListener("click", () => void toggleRecord());
takeButton.addEventListener("click", playTake);
paintShadowbar();

function openCardIdToCopy(): string | null {
  const top = layers.at(-1);
  return cardIdToCopy({
    selection: window.getSelection()?.toString() ?? "",
    typing: isTypingTarget(document.activeElement as KeyTarget | null),
    layerCardId: top === undefined ? null : top.cardId,
    reviewCardId:
      !reviewView.hidden && document.body.getAttribute("data-view") !== "gallery" ? currentCardId : null,
  });
}
document.addEventListener("keydown", handleLineKeys);
document.addEventListener("keydown", (event) => {
  if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return;
  if (event.key.toLowerCase() !== "c" && event.key !== "Insert") return;
  const id = openCardIdToCopy();
  if (id === null) return;
  event.preventDefault();
  copyingId = false;
  const raised = document.execCommand("copy");
  if (raised && copyingId) return;
  if (navigator.clipboard === undefined) {
    say(`could not copy — the card id is ${id}`, true);
    return;
  }
  navigator.clipboard.writeText(id).then(
    () => say(`copied card id ${id}`),
    () => say(`could not copy — the card id is ${id}`, true),
  );
});
let copyingId = false;
document.addEventListener("copy", (event) => {
  const id = openCardIdToCopy();
  if (id === null || event.clipboardData === null) return;
  event.clipboardData.setData("text/plain", id);
  event.preventDefault();
  copyingId = true;
  say(`copied card id ${id}`);
});

document.addEventListener("keydown", (event) => {
  const action = reviewAction(event, {
    typing: isTypingTarget(event.target as KeyTarget | null),
    layerOpen: layerHost.childElementCount > 0,
    layerActs: layers.at(-1)?.ops === true,
    sidebarOpen: document.body.classList.contains("sidebar-open"),
    hasTake: takeUrl !== null,
    reviewHidden: reviewView.hidden,
    revealed,
    moreToReveal: stepIndex < steps.length || !revealed,
    asked: askedOnEntry,
    peeking: peekOffset !== 0,
    hasCard: currentCardId !== null,
  });
  if (action === null) return;

  event.preventDefault();

  const top = layers.at(-1);
  switch (action) {
    case "palette":
      openPalette();
      return;
    case "undo":
      void runUndo();
      return;
    case "closeLayer":
      closeTop();
      return;
    case "editLayer":
      openEditor();
      return;
    case "layerPin":
      if (top !== undefined) void runCardOp(top.pinned ? "unpin" : "pin", top.cardId);
      return;
    case "layerArchive":
      if (top !== undefined) {
        void runCardOp(top.archived ? "unarchive" : "archive", top.cardId);
      }
      return;
    case "layerDelete":
      if (top !== undefined) {
        confirmDelete(top.cardId, top.prepared?.loaded.name ?? top.cardId);
      }
      return;
    case "closeSidebar":
      closeSidebar();
      return;
    case "openSidebar":
      openSidebar();
      return;
    case "edit":
      openEditor();
      return;
    case "reveal":
      reveal();
      return;
    case "archive":
      if (currentCardId !== null) {
        void runCardOp(currentArchived ? "unarchive" : "archive", currentCardId);
      }
      return;
    case "pin":
      if (currentCardId !== null) void runCardOp(currentPinned ? "unpin" : "pin", currentCardId);
      return;
    case "delete":
      if (currentCardId !== null) {
        confirmDelete(currentCardId, previewOfCurrent?.loaded.name ?? currentCardId);
      }
      return;
    case "next":
      void stepCard(1);
      return;
    case "previous":
      void stepCard(-1);
      return;
    case "toggleLoop":
      loopButton.click();
      return;
    case "cycleSpeed":
      speedButton.click();
      return;
    case "toggleRecord":
      void toggleRecord();
      return;
    case "playTake":
      playTake();
      return;
    case "backToCard":
      void showSessionCard();
      return;
    case "gradeBlocked":
      say("looking ahead — press ← or Escape to get back to your card first");
      return;
    case "gradeTooEarly":
      say(`${steps.length - stepIndex} more to see — space, then j`);
      return;
    case "gradeForgot":
      void grade(false);
      return;
    case "gradeRemembered":
      void grade(true);
      return;
    case "replay":
      if (mayPlayClip(takeState)) drill?.replay();
      return;
  }
});

async function stepCard(delta: number): Promise<void> {
  if (previewing !== null) {
    await endPreview();
    return;
  }
  const next = peekOffset + delta;
  if (next < -maxLookBehind) {
    say("that is as far back as this session goes");
    return;
  }
  const previous = peekOffset;
  peekOffset = next;
  await showCardAt();
  if (peekOffset === previous) return;
  if (peekOffset === 0) say("back to the card you were on");
}

let maxLookBehind = 0;

el("prevcard").addEventListener("click", () => void stepCard(-1));
el("nextcard").addEventListener("click", () => void stepCard(1));

el("peekback").addEventListener("click", () => {
  void showSessionCard().then(() => say("back to the card you were on"));
});
el("palettebutton").addEventListener("click", () => {
  closeSidebar();
  openPalette();
});

document.addEventListener(
  "click",
  (event) => {
    const target = event.target as HTMLElement | null;
    if (target?.closest(".layer") != null) return;
    if (target?.closest(`.${CLASS.cloze}`) === null) return;
    const card = mounted;
    if (card !== null) settleReveal(card);
  },
  false,
);

async function maybeReset(): Promise<boolean> {
  if (new URLSearchParams(location.search).get("reset") !== "1") return false;
  if (
    !confirm(
      "Delete Hashigo's local database? Any grades made in this app are lost — " +
        "exports/ cannot rebuild them. Take a backup first if you have not.",
    )
  ) {
    line("reset cancelled — nothing was removed.", "info");
    return false;
  }
  const reply = await ask<"reset">({ kind: "reset" });
  clearVisits();
  line(
    `reset: removed ${reply.removed.join(", ")} · ${count(reply.localReviews, "local grade")} gone. ` +
      `Reload without ?reset=1 to re-import.`,
    "bad",
  );
  return true;
}

async function openPreview(cardId: string): Promise<void> {
  const reply = await ask<"preview">({ kind: "preview", cardId });
  if (reply.card !== null) noteVisit(cardId);

  const root = document.createElement("div");
  root.className = "layer";
  root.setAttribute("role", "dialog");
  root.setAttribute("aria-modal", "true");
  root.setAttribute("aria-label", `view: ${reply.name}`);

  const backdrop = document.createElement("div");
  backdrop.className = "layer-backdrop";
  backdrop.addEventListener("click", () => closeIfTop(root));
  root.appendChild(backdrop);

  const panel = document.createElement("div");
  panel.className = "layer-panel";
  root.appendChild(panel);

  const head = document.createElement("div");
  head.className = "layer-head layer-head-preview";
  const title = document.createElement("span");
  title.textContent = reply.card === null ? "card not found" : `${reply.deckPath} · view`;
  const close = document.createElement("button");
  close.type = "button";
  close.className = "layer-close";
  close.setAttribute("aria-label", "close this card");
  setIcon(close, "x");
  close.addEventListener("click", () => closeIfTop(root));
  const ops = document.createElement("div");
  ops.className = "layer-ops";
  head.append(title, close, ops);
  panel.appendChild(head);

  const body = document.createElement("div");
  body.className = "layer-body";
  panel.appendChild(body);

  if (reply.card === null) {
    const gone = document.createElement("p");
    gone.className = "layer-missing";
    gone.textContent = `${cardId} is not in this database — it was probably deleted in Mochi.`;
    body.appendChild(gone);
    layerHost.appendChild(root);
    document.body.classList.add("layered");
    registerLayer({
      root,
      mounted: null,
      prepared: null,
      cardId,
      ops: false,
      pinned: false,
      archived: false,
    });
    close.focus();
    return;
  }

  const mounted = mountPrepared<HTMLElement>(reply.card, {
    document: browserDocument(document),
    playback: currentPlayback,
    resolve: async (address) =>
      (await ask<"payload">({ kind: "payload", cardId: reply.card!.cardId, address })).payload,
    onOutcome: (outcome) => {
      const button = outcome.mount.element.nextElementSibling;
      if (!(button instanceof HTMLButtonElement) || !button.classList.contains("clip")) return;
      button.setAttribute("data-clip", outcome.kind);
      button.disabled = outcome.kind === "missing" || outcome.kind === "unaddressable";
      if (button.disabled) button.title = `no clip on this device for ${outcome.mount.alt}`;
      if (outcome.kind === "missing") offerMissingClip(mounted, outcome.mount, button);
    },
  });

  void fillGeneratedText(mounted);
  for (const side of mounted.result.sides) side.element.hidden = side.empty;
  for (const side of mounted.loop.sides) side.reveal("caller", { silent: true });
  markAccentLabel(mounted);
  scaleSides(mounted);

  body.appendChild(mounted.result.root);
  layerHost.appendChild(root);
  mountClipButtons(mounted);
  makeDrawable(mounted.result as never);
  makeCheckable(mounted.result as never, null);
  document.body.classList.add("layered");
  close.focus();

  const layer: Layer = {
    root,
    mounted,
    prepared: reply.card,
    cardId,
    ops: true,
    pinned: reply.pinned,
    archived: reply.archived,
  };
  registerLayer(layer);
  paintLayerOps(layer, ops);

  void (async () => {
    const section = await backlinkSection(cardId);
    if (section !== null && root.isConnected) body.appendChild(section);
  })();
}

function paintLayerOps(layer: Layer, host: HTMLElement): void {
  host.replaceChildren();
  const buttons: readonly (readonly [string, boolean, () => void])[] = [
    [
      "delete",
      false,
      () => confirmDelete(layer.cardId, layer.prepared?.loaded.name ?? layer.cardId),
    ],
    [
      layer.pinned ? "unpin" : "pin",
      layer.pinned,
      () => void runCardOp(layer.pinned ? "unpin" : "pin", layer.cardId),
    ],
    [
      layer.archived ? "unarchive" : "archive",
      layer.archived,
      () => void runCardOp(layer.archived ? "unarchive" : "archive", layer.cardId),
    ],
    ["edit", false, () => openEditor()],
    ...(layer.prepared === null ? [] : ([["preview", false, () => void startPreview(layer.cardId)]] as const)),
    ...(layer.prepared === null
      ? []
      : ([["new card", false, () => newCardFrom(layer.root, layer.prepared as PreparedCard)]] as const)),
  ];
  for (const [label, on, run] of buttons) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "layer-op";
    if (on) button.classList.add("on");
    if (label === "delete") button.classList.add("danger");
    button.textContent = label;
    const glyph = opIcon(label);
    if (glyph !== null) prependIcon(button, glyph);
    button.addEventListener("click", run);
    host.appendChild(button);
  }
}

document.addEventListener(
  "click",
  (event) => {
    const anchor = (event.target as HTMLElement | null)?.closest<HTMLAnchorElement>(
      `a.${CLASS.cardLink}`,
    );
    if (anchor === null || anchor === undefined) return;
    const cardId = anchor.getAttribute("data-card-id");
    if (cardId === null) return;
    event.preventDefault();
    event.stopPropagation();
    void openPreview(cardId);
  },
  true,
);

document.addEventListener(
  "click",
  (event) => {
    const anchor = (event.target as HTMLElement | null)?.closest<HTMLAnchorElement>(
      `a.${CLASS.tag}`,
    );
    if (anchor === null || anchor === undefined) return;
    const path = anchor.getAttribute("data-tag");
    if (path === null) return;
    event.preventDefault();
    event.stopPropagation();
    openPalette(path);
  },
  true,
);

function editableCard(): { card: PreparedCard; onSaved: () => void } | null {
  const top = layers.at(-1);
  if (top !== undefined) {
    return top.prepared === null
      ? null
      : { card: top.prepared, onSaved: () => { } };
  }
  if (mounted === null || previewOfCurrent === null) return null;
  return { card: previewOfCurrent, onSaved: () => { } };
}

function openEditor(): void {
  const target = editableCard();
  if (target === null) return;
  const top = layers.at(-1);
  const replacing = top !== undefined && top.ops && top.cardId === target.card.cardId ? top.root : undefined;
  void openEditorById(target.card.cardId, replacing === undefined ? {} : { replacing });
}

async function fillGeneratedNotes(cardId: string, notes: ReadonlyMap<string, HTMLElement>): Promise<void> {
  let outputs: readonly FieldOutput[];
  try {
    outputs = (await ask<"fieldOutputs">({ kind: "fieldOutputs", cardId })).outputs;
  } catch {
    for (const note of notes.values()) note.textContent = "filled for you — could not look it up";
    return;
  }
  for (const output of outputs) {
    const note = notes.get(output.fieldId);
    if (note === undefined) continue;
    const from = output.from.length === 0 ? "filled for you" : `filled from ${output.from.join(", ")}`;
    if (output.audio !== null) {
      const address = { origin: "generator" as const, request: output.audio };
      note.textContent = `${from} — audio `;
      const play = document.createElement("button");
      play.type = "button";
      play.className = "gcard-op edit-play";
      play.textContent = "play";
      play.addEventListener("click", (event) => {
        event.preventDefault();
        void ask<"payload">({ kind: "payload", cardId, address }).then(({ payload }) => {
          if (payload === null) {
            play.disabled = true;
            play.title = "no clip on this device";
            return;
          }
          const url = URL.createObjectURL(new Blob([payload.bytes as BlobPart], { type: payload.mime }));
          const audio = new Audio(url);
          audio.addEventListener("ended", () => URL.revokeObjectURL(url), { once: true });
          void audio.play();
        });
      });
      note.appendChild(play);
    } else if (output.text !== null && output.text.trim() !== "") {
      note.textContent = `${from} — ${output.text.trim()}`;
    } else {
      note.textContent = `${from} — not made yet; it is made when the card is shown or the editor closes`;
    }
  }
}

function openEditorFor(
  card: PreparedCard,
  choices: readonly TemplateChoice[],
  options: { readonly fromPreview?: boolean } = {},
): void {
  const fields = card.loaded.template?.fields ?? [];

  const root = document.createElement("div");
  root.className = "layer layer-edit";
  root.setAttribute("role", "dialog");
  root.setAttribute("aria-modal", "true");
  root.setAttribute("aria-label", `edit ${card.loaded.name}`);
  root.dataset["cardId"] = card.cardId;

  const backdrop = document.createElement("div");
  backdrop.className = "layer-backdrop";
  backdrop.addEventListener("click", () => closeIfTop(root));
  root.appendChild(backdrop);

  const panel = document.createElement("div");
  panel.className = "layer-panel";
  const head = document.createElement("div");
  head.className = "layer-head";
  const title = document.createElement("span");
  title.className = "edit-title";
  const deck = deckButton(card);
  title.append("edit ·", deck.button);
  const close = document.createElement("button");
  close.type = "button";
  close.className = "layer-close";
  close.setAttribute("aria-label", "close the editor");
  setIcon(close, "x");
  close.addEventListener("click", () => closeIfTop(root));
  head.append(title, close);
  panel.appendChild(head);

  const body = document.createElement("div");
  body.className = "layer-body";
  panel.appendChild(body);
  root.appendChild(panel);

  const status = document.createElement("div");
  status.className = "edit-status";
  status.setAttribute("aria-live", "polite");

  body.appendChild(templateRow(card, choices));

  if (fields.length === 0) {
    const none = document.createElement("p");
    none.className = "settings-note";
    none.textContent =
      "This card has no template, so it has no fields to edit. Pick one above; its " +
      "values are still stored and will reappear for whichever fields the new " +
      "template declares.";
    body.appendChild(none);
  }

  const liveValues = new Map<string, HTMLTextAreaElement>();
  const generatedNotes = new Map<string, HTMLElement>();
  const derivedNotes = new Map<string, (value: string) => void>();
  for (const field of fields) {
    const value = card.loaded.values.get(field.id) ?? "";
    let saved = value;
    const row = document.createElement("label");
    row.className = "edit-row";
    row.dataset["fieldId"] = field.id;
    row.dataset["fieldName"] = field.name;

    const label = document.createElement("span");
    label.className = "edit-label";
    label.textContent = field.name;
    const kind = fieldKind(field);
    const type = document.createElement("i");
    type.className = "edit-type";
    type.textContent = kind.label;
    label.appendChild(type);
    row.appendChild(label);

    if (!EDITABLE_FIELD_TYPES.has(field.type)) {
      const note = document.createElement("p");
      note.className = "edit-readonly";
      note.textContent = "filled for you — looking it up…";
      generatedNotes.set(field.id, note);
      row.appendChild(note);
      body.appendChild(row);
      continue;
    }

    if (kind.derived) {
      const from = fields.find((entry) => entry.id === field.sourceFieldId)?.name;
      const note = document.createElement("p");
      note.className = "edit-readonly";
      const show = (now: string): void => {
        note.textContent =
          now.trim() === ""
            ? `filled for you — empty: ${kind.whenEmpty ?? "nothing has filled it yet"}. Nothing to type here`
            : `${from === undefined ? "filled for you" : `filled from ${from}`} — ${now.trim()}`;
      };
      show(value);
      derivedNotes.set(field.id, show);
      row.appendChild(note);
      body.appendChild(row);
      continue;
    }

    const save = (next: string): void => {
      const before = saved;
      saved = next;
      void ask<"setField">({ kind: "setField", cardId: card.cardId, fieldId: field.id, value: next })
        .then((reply) => {
          for (const gone of reply.cleared) derivedNotes.get(gone.fieldId)?.("");
          status.textContent =
            reply.cleared.length === 0
              ? `saved ${field.name}`
              : `saved ${field.name} — emptied ${reply.cleared.map((gone) => gone.name).join(", ")} ` +
                `to fill again for the new word`;
          status.classList.remove("bad");
          pushUndo({
            describe: `edit of ${field.name} on ${card.loaded.name || card.cardId}`,
            run: async () => {
              await ask<"setField">({
                kind: "setField",
                cardId: card.cardId,
                fieldId: field.id,
                value: reply.previous,
              });
              for (const gone of reply.cleared) {
                await ask<"setField">({
                  kind: "setField",
                  cardId: card.cardId,
                  fieldId: gone.fieldId,
                  value: gone.previous,
                });
              }
              await refreshAfterOp();
            },
          });
        })
        .catch((cause: Error) => {
          if (saved === next) saved = before;
          status.textContent = `${field.name}: ${cause.message}`;
          status.classList.add("bad");
        });
    };

    if (field.type === "boolean") {
      const box = document.createElement("input");
      box.type = "checkbox";
      box.className = "edit-check";
      box.checked = value.trim() !== "" && value.trim() !== "false";
      box.addEventListener("change", () => save(box.checked ? "true" : "false"));
      row.appendChild(box);
    } else {
      const area = document.createElement("textarea");
      area.className = "edit-input";
      area.value = value;
      area.rows = 1;
      area.spellcheck = false;
      area.addEventListener("input", () => fitTextarea(area));
      if (field.type === "number") area.inputMode = "numeric";
      area.addEventListener("blur", () => {
        if (area.value !== saved) save(area.value);
      });
      row.appendChild(area);
      if (field.type === "plain") {
        attachLinkEditing(
          area,
          () => {
            if (area.value !== saved) save(area.value);
          },
          {
            get deckId() {
              return deck.deckId();
            },
            templateId: card.loaded.templateId,
          },
        );
      }
      liveValues.set(field.id, area);
      if (isEnglishSentenceField(field, fields)) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "regen edit-generate";
        button.textContent = "generate";
        const sync = (): void => {
          button.hidden = area.value.trim() !== "";
        };
        area.addEventListener("input", sync);
        sync();
        button.addEventListener("click", (event) => {
          event.preventDefault();
          const values = new Map([...liveValues].map(([id, el]) => [id, el.value]));
          const prompt = exampleSentencePrompt(fields, values);
          if (prompt === null) {
            status.textContent = `${field.name}: write the word first`;
            status.classList.add("bad");
            return;
          }
          button.disabled = true;
          button.textContent = "generating…";
          void generateGap({ kind: "ai", text: prompt, lang: null, voice: null, options: {} }).then((result) => {
            button.disabled = false;
            button.textContent = "generate";
            if (!("text" in result)) {
              status.textContent = `${field.name}: ${"failure" in result ? result.failure : "no text came back"}`;
              status.classList.add("bad");
              return;
            }
            if (area.value.trim() !== "") return;
            area.value = result.text;
            fitTextarea(area);
            sync();
            save(area.value);
          });
        });
        row.appendChild(button);
      }
    }
    body.appendChild(row);
  }
  if (generatedNotes.size > 0) void fillGeneratedNotes(card.cardId, generatedNotes);

  body.appendChild(status);
  layerHost.appendChild(root);
  document.body.classList.add("layered");
  let showPreview = options.fromPreview === true;
  const flushFields = (): void => {
    for (const area of root.querySelectorAll<HTMLTextAreaElement>("textarea.edit-input")) {
      area.dispatchEvent(new Event("blur"));
    }
  };
  registerLayer({
    root,
    mounted: null,
    prepared: null,
    cardId: card.cardId,
    ops: false,
    pinned: false,
    archived: false,
    refresh: deck.refresh,
    onClose: () => {
      flushFields();
      void autoFill(card.cardId, { force: true })
        .then(() => fillAccents([card.cardId], (text) => line(text, "good"), (text) => say(text, true)))
        .then((filled) => {
          if (filled !== null && filled.labels + filled.yomi + filled.ojad > 0) refreshShown(card.cardId);
        });
      void remountAfterEdit(card.cardId);
      if (!showPreview) return;
      const under = layers.at(-1);
      if (under !== undefined && under.ops && under.cardId === card.cardId) closeTop();
      void openPreview(card.cardId);
    },
  });
  for (const area of body.querySelectorAll("textarea.edit-input")) {
    fitTextarea(area as HTMLTextAreaElement);
  }
  (body.querySelector(".edit-input, .edit-check") as HTMLElement | null)?.focus();

  root.addEventListener(
    "keydown",
    (event) => {
      if (!(event.ctrlKey || event.metaKey) || event.key !== "Enter") return;
      event.preventDefault();
      event.stopPropagation();
      if (layers.at(-1)?.root !== root) return;
      showPreview = true;
      (document.activeElement as HTMLElement | null)?.blur();
      closeTop();
    },
    { capture: true },
  );

  root.addEventListener("keydown", (event) => {
    if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey) return;
    if (event.key.toLowerCase() !== "l") return;
    const area = event.target;
    if (!(area instanceof HTMLTextAreaElement) || !area.classList.contains("edit-input")) return;
    event.preventDefault();
    const edit = toggleCloze(area.value, area.selectionStart, area.selectionEnd);
    if (edit === null) return;
    area.setSelectionRange(edit.from, edit.to);
    if (!document.execCommand("insertText", false, edit.insert)) {
      area.setRangeText(edit.insert, edit.from, edit.to);
      area.dispatchEvent(new Event("input", { bubbles: true }));
    }
    area.setSelectionRange(edit.selectStart, edit.selectEnd);
  });
}

async function remountAfterEdit(cardId: string): Promise<void> {
  if (currentCardId !== cardId || reviewView.hidden) return;
  const walked = stepIndex;
  const scroll = window.scrollY;
  quietEntry = true;
  try {
    await showCardAt();
  } finally {
    quietEntry = false;
  }
  const card = mounted;
  if (card === null || currentCardId !== cardId) return;
  while (stepIndex < Math.min(walked, steps.length)) {
    const step = steps[stepIndex]!;
    stepIndex += 1;
    runStep(card, step, true);
  }
  if (walked > 0) settleReveal(card);
  window.scrollTo({ top: scroll });
}

function refreshShown(cardId: string): void {
  void remountAfterEdit(cardId);
  const top = layers.at(-1);
  if (top !== undefined && top.ops && top.cardId === cardId) {
    closeTop();
    void openPreview(cardId);
  }
}

function fitTextarea(area: HTMLTextAreaElement): void {
  area.style.height = "auto";
  area.style.height = `${area.scrollHeight + area.offsetHeight - area.clientHeight}px`;
}

const EDITABLE_FIELD_TYPES = new Set(["plain", "boolean", "number", "accent"]);

/** The card's generated speech, word first then the longer lines, for the voice picker. */
function speechSamples(card: MountedCard<HTMLElement>): { text: string; lang: string | null }[] {
  const seen = new Set<string>();
  const out: { text: string; lang: string | null }[] = [];
  for (const mount of card.result.media) {
    const address = audioAddress(card.result, mount);
    if (address === null || address.origin !== "generator" || address.request.kind !== "speech") continue;
    const text = address.request.text.trim();
    if (text === "" || seen.has(text)) continue;
    seen.add(text);
    out.push({ text, lang: address.request.lang });
  }
  return out.sort((a, b) => a.text.length - b.text.length);
}

function openCardMenu(cardId: string, name: string): void {
  const root = document.createElement("div");
  root.className = "layer layer-confirm layer-menu";
  root.setAttribute("role", "dialog");
  root.setAttribute("aria-modal", "true");
  root.setAttribute("aria-label", `${name} actions`);
  const backdrop = document.createElement("div");
  backdrop.className = "layer-backdrop";
  backdrop.addEventListener("click", () => closeIfTop(root));

  const panel = document.createElement("div");
  panel.className = "confirm-panel";
  const heading = document.createElement("h2");
  heading.textContent = name;
  const flags = [currentPinned ? "pinned" : "", currentArchived ? "archived" : ""].filter(
    (flag) => flag !== "",
  );
  const text = document.createElement("p");
  text.textContent =
    flags.length === 0 ? "Nothing flagged on this card." : `Currently ${flags.join(" and ")}.`;
  panel.append(heading, text);

  const list = document.createElement("div");
  list.className = "menu-list";
  const item = (
    glyph: IconName,
    label: string,
    note: string,
    run: () => void,
    danger = false,
  ): void => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "menu-item has-icon";
    if (danger) button.classList.add("danger");
    const bold = document.createElement("b");
    bold.textContent = label;
    const why = document.createElement("i");
    why.textContent = note;
    button.append(icon(glyph), bold, why);
    button.addEventListener("click", () => {
      closeIfTop(root);
      run();
    });
    list.appendChild(button);
  };

  item("pencil-simple", "edit", "the fields, the template, the deck", () => void openEditorById(cardId));

  if (previewOfCurrent !== null && previewOfCurrent.loaded.id === cardId) {
    const prepared = previewOfCurrent;
    item("plus", "new card from this", "select a word first; the new card remembers it came from here", () =>
      newCardFrom(cardHost, prepared),
    );
  }

  item(
    currentPinned ? "push-pin-slash" : "push-pin",
    currentPinned ? "unpin" : "pin",
    currentPinned ? "stop keeping it near the top" : "keep it near the top of a search",
    () => void runCardOp(currentPinned ? "unpin" : "pin", cardId),
  );

  item(
    currentArchived ? "box-arrow-up" : "archive",
    currentArchived ? "unarchive" : "archive",
    currentArchived
      ? "put it back in the queue — its reviews were never touched"
      : "it stops being scheduled. Nothing is deleted and undo puts it back",
    () => void runCardOp(currentArchived ? "unarchive" : "archive", cardId),
  );

  item("speaker-high", "voice", "which voice this card's new clips are made in — hear each on this card", () =>
    openVoiceDialog("card", cardId, name, mounted !== null && mounted.cardId === cardId ? speechSamples(mounted) : []),
  );

  if (mounted !== null && mounted.cardId === cardId) {
    const card = mounted;
    item("arrows-clockwise", "redo a clip", "discard a clip that sounds wrong and make a new one", () => openRedoDialog(card));
  }

  item(
    "trash",
    "delete",
    "the card, its fields, its links and ALL of its review history",
    () => confirmDelete(cardId, name),
    true,
  );

  panel.appendChild(list);
  root.append(backdrop, panel);
  layerHost.appendChild(root);
  document.body.classList.add("layered");
  registerLayer(bareLayer(root));
  (list.firstElementChild as HTMLElement | null)?.focus();
}


let plannedDay = "";

async function endLateNight(): Promise<void> {
  if (isFocused()) return;
  try {
    const settings = await ask<"settings">({ kind: "settings" });
    const stored = settings.values[LATE_NIGHT_KEY];
    if (stored === undefined || stored === "") return;
    if (stored < localDate(new Date())) {
      const now = stampNow();
      if (keptDay(stored, now) !== null) {
        await ask<"setSetting">({ kind: "setSetting", key: LATE_NIGHT_ENDED_KEY, value: now });
      }
      plannedDay = stored;
    }
    await ask<"setSetting">({ kind: "setSetting", key: LATE_NIGHT_KEY, value: "" });
    say(`late night is off — ${stored} is done`);
  } catch (cause) {
    say(`late night could not switch off: ${(cause as Error).message}`, true);
  }
}

function watchForNewDay(plannedOn: string): void {
  plannedDay = plannedOn;
  let reloading = false;
  const check = (): void => {
    if (reloading || document.visibilityState !== "visible") return;
    const fields = document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
      'input:not([type]), input[type="text"], input[type="search"], textarea',
    );
    const typing =
      isTypingTarget(document.activeElement as KeyTarget | null) ||
      [...fields].some((f) => f.value.trim() !== "");
    const go = shouldStartNewDay({
      plannedOn: plannedDay,
      today: localDate(new Date()),
      onDone: !doneView.hidden,
      layered: document.body.classList.contains("layered"),
      typing,
    });
    if (!go) return;
    reloading = true;
    window.location.reload();
  };
  document.addEventListener("visibilitychange", check);
  window.addEventListener("focus", check);
}


async function boot(): Promise<void> {
  try {
    if (await maybeReset()) return;
    const device = checkDevice(await whoami());
    if (device.kind === "other") {
      showDeviceGuard(bootView, device);
      return;
    }
    line("opening the database…", "step");
    const opened = await ask<"open">({ kind: "open", reimport: false });
    if (!opened.cardsWerePresent || opened.imported > 0) forgetMergedPeers();
    collectionEmpty = opened.cards === 0;
    line(
      `sqlite ${opened.sqliteVersion} · schema v${opened.schemaVersion} · ` +
        `${opened.cards.toLocaleString()} cards · ${opened.reviews.toLocaleString()} reviews · ` +
        `${opened.storeRows.toLocaleString()} payloads`,
      "good",
    );
    line(
      `plan: ${opened.progress.planned} cards (${opened.progress.dueCount} due, ` +
        `${opened.progress.newCount} new) · ${opened.localReviews.toLocaleString()} local reviews`,
      "good",
    );
    checkEviction(opened);
    await bootSync();
    // A new user's second device opens empty and then takes in the first one's cards.
    if (collectionEmpty) collectionEmpty = (await ask<"decks">({ kind: "decks" })).cards === 0;
    // An empty collection has nothing to lose, so no "export a backup" banner until it has cards.
    if (!collectionEmpty) await checkPersistence();
    stopClimb();
    bootView.hidden = true;
    reviewView.hidden = false;
    if (railStanding.matches) fillSidebar();
    await restoreMode();
    await showSessionCard();
    await openGalleryFromUrl();
    pushAfterBoot();
    watchForUpdates();
    watchForNewDay(localDate(new Date()));
    void fillAccents(
      undefined,
      (text) => line(text, "good"),
      // Offline at boot is ordinary: only a card he just made says when it had to wait.
      (text) => line(text, "good"),
      async (cardIds) => {
        for (const cardId of cardIds) await autoFill(cardId);
      },
    );
  } catch (cause) {
    line(String((cause as Error).message), "bad");
    line("nothing was written. Fix the above and reload.", "bad");
  }
}

void boot();
