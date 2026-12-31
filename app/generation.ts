import { audioAddress } from "../src/render/audio.js";
import type { MountedCard, Pronunciation, SentenceVoice } from "../src/review/index.js";
import { readingsFromLine, type SentenceReading } from "../src/accent/readings.js";
import { lineOf } from "./accent-helper.js";
import { ask } from "./worker-client.js";
import { bareLayer, closeIfTop, closeTop, layerHost, layers, registerLayer } from "./layers.js";
import { el } from "./dom.js";
import { say } from "./ui.js";
import { icon } from "./icons.js";
import { cloudHeaders, cloudUrl, IN_CLOUD, SERVER_NAME } from "./cloud.js";
import { setOfflineFiller } from "./settings.js";
import { shell } from "./shell.js";

// Generated parts of a card: example sentences, translations and clips, made through
// the Worker's /generate/, filled on entry, retried by hand, and redone from the card menu.

const hintLine = el("hint");
const mounted = (): MountedCard<HTMLElement> | null => shell().currentCard();
const scaleSides = (card: MountedCard<HTMLElement>): void => shell().scaleSides(card);
const remountAfterEdit = (cardId: string): Promise<void> => shell().remountAfterEdit(cardId);
const showCardAt = (): Promise<void> => shell().showCardAt();
const openPreview = (cardId: string): Promise<void> => shell().openPreview(cardId);

/** A missing clip is still being made (or not tried yet) rather than given up on. */
export function stillMaking(cardId: string): boolean {
  return !autoFillTried.has(cardId) || autoFilling.has(cardId);
}

export async function fillGeneratedText(card: MountedCard<HTMLElement>): Promise<void> {
  if (card.textSlots.length === 0) {
    void autoFill(card.cardId);
    return;
  }
  try {
    const reply = await ask<"generatedText">({
      kind: "generatedText",
      cardId: card.cardId,
      slots: card.textSlots.map((slot) => ({
        kind: slot.kind,
        text: slot.text,
        lang: slot.lang,
        voice: slot.voice,
        options: slot.options,
      })),
    });
    card.fillText(reply.texts);
    const tried = autoFillTried.has(card.cardId) && !autoFilling.has(card.cardId);
    if (tried) {
      settleMissing(card);
      offerMissingGenerations(card, reply.texts);
    } else {
      markGenerating(card, reply.texts);
      void autoFill(card.cardId).then(() => {
        settleMissing(card);
        offerMissingGenerations(card, reply.texts);
      });
    }
    if (card === mounted()) scaleSides(card);
  } catch {
  }
}

const GENERATE_ENDPOINT = "/generate/";

const CLIP_TIMEOUT_MS = 30_000;
const TEXT_TIMEOUT_MS = 120_000;

async function askLaptop(
  body: unknown,
  timeoutMs: number,
): Promise<{ response: Response } | { failure: string }> {
  const started = performance.now();
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  try {
    const response = await fetch(cloudUrl(GENERATE_ENDPOINT), {
      method: "POST",
      headers: cloudHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    return { response };
  } catch (cause) {
    const waited = ((performance.now() - started) / 1000).toFixed(0);
    return {
      failure: timedOut
        ? IN_CLOUD
          ? `Cloudflare did not answer in ${waited}s — this device may be offline. Press again to retry.`
          : `the laptop did not answer in ${waited}s — it may be asleep, or off the tailnet. Press again to retry.`
        : `could not reach ${SERVER_NAME}: ${(cause as Error).message}`,
    };
  } finally {
    clearTimeout(timer);
  }
}

const GENERATABLE: ReadonlySet<string> = new Set(["ai", "translate"]);

function markGenerating(card: MountedCard<HTMLElement>, texts: readonly (string | null)[]): void {
  card.textSlots.forEach((slot, index) => {
    if (texts[index] !== null || !GENERATABLE.has(slot.kind)) return;
    const target = card.result.generations.find(
      (mount) => mount.request?.text === slot.text && mount.request?.kind === slot.kind,
    );
    target?.element.setAttribute("data-state", "generating");
  });
}

function settleMissing(card: MountedCard<HTMLElement>): void {
  for (const mount of card.result.generations) {
    if (mount.request === null || !GENERATABLE.has(mount.request.kind)) continue;
    const state = mount.element.getAttribute("data-state");
    if (state === "pending" || state === "generating") mount.element.setAttribute("data-state", "missing");
  }
}

function offerMissingGenerations(
  card: MountedCard<HTMLElement>,
  texts: readonly (string | null)[],
): void {
  card.textSlots.forEach((slot, index) => {
    if (texts[index] !== null) return;
    if (!GENERATABLE.has(slot.kind)) return;
    const target = card.result.generations.find(
      (mount) => mount.request?.text === slot.text && mount.request?.kind === slot.kind,
    );
    const output = target?.output;
    if (output === undefined || output === null) return;
    if (output.querySelector(".regen") !== null) return;

    const button = document.createElement("button");
    button.type = "button";
    button.className = "regen";
    button.textContent = "try again";
    button.title = slot.text;
    button.addEventListener("click", () => {
      void requestGeneration(card, slot, button);
    });
    output.appendChild(button);
  });
}

export function offerMissingClip(
  card: MountedCard<HTMLElement>,
  mount: MountedCard<HTMLElement>["result"]["media"][number],
  clipButton: HTMLButtonElement,
): void {
  const address = audioAddress(card.result, mount);
  if (address === null || address.origin !== "generator") return;
  const request = address.request;
  if (request.kind !== "speech" || request.text.trim() === "") return;
  if (clipButton.nextElementSibling instanceof HTMLButtonElement &&
      clipButton.nextElementSibling.classList.contains("regen")) return;

  const button = document.createElement("button");
  button.type = "button";
  button.className = "regen";
  button.textContent = "try again";
  button.title = request.text;
  button.addEventListener("click", () => {
    void requestClip(card, mount, request, button, clipButton);
  });
  const running = autoFillRuns.get(card.cardId);
  if (running !== undefined) {
    button.disabled = true;
    button.textContent = "making it…";
    void running.then(() => {
      button.disabled = false;
      button.textContent = "try again";
    });
  }
  clipButton.insertAdjacentElement("afterend", button);
}

/**
 * The readings a new sentence clip carries, so the voice says what the OJAD line shows
 * (decision 93). With no line and no analyser in reach the clip is made without them: a
 * clip that may misread a word beats a silent card.
 */
async function sentenceReadings(sentence: SentenceVoice | null | undefined): Promise<readonly SentenceReading[]> {
  if (sentence == null) return [];
  if (sentence.readings.length > 0) return sentence.readings;
  const line = await lineOf(sentence.ask);
  return line === null ? [] : readingsFromLine(sentence.spoken, line);
}

async function requestClip(
  card: MountedCard<HTMLElement>,
  mount: MountedCard<HTMLElement>["result"]["media"][number],
  request: {
    text: string;
    lang: string | null;
    voice: string | null;
    options: Readonly<Record<string, string>>;
  },
  button: HTMLButtonElement,
  clipButton: HTMLButtonElement,
): Promise<void> {
  button.disabled = true;
  const was = button.textContent;
  const word = await ask<"pronunciation">({ kind: "pronunciation", cardId: card.cardId, text: request.text });
  if (word.waiting) {
    say("this word's clip waits for its reading — the laptop's helper fills 読み and 型 first");
    button.disabled = false;
    return;
  }
  button.textContent = "speaking…";
  try {
    const readings = await sentenceReadings(word.sentence);
    const attempt = await askLaptop(
      {
        kind: "speech",
        text: request.text,
        lang: request.lang,
        voice: request.voice,
        options: request.options,
        ...(word.pronounce === null ? {} : { pronounce: word.pronounce }),
        ...(readings.length === 0 ? {} : { readings }),
      },
      CLIP_TIMEOUT_MS,
    );
    if ("failure" in attempt) {
      say(attempt.failure, true);
      button.disabled = false;
      button.textContent = was;
      return;
    }
    const response = attempt.response;
    const raw = await response.text();
    let body: {
      audio?: string;
      error?: string;
      cached?: boolean;
      voice?: string;
      mismatch?: string;
    } = {};
    try {
      body = raw === "" ? {} : (JSON.parse(raw) as typeof body);
    } catch {
    }
    if (!response.ok || typeof body.audio !== "string" || body.audio === "") {
      say(
        body.error ??
          (response.status === 404 || response.status === 405
            ? "this server has no /generate/ — it started before the endpoint existed. " +
              "On the laptop: npx kill-port 4274, then npm run phone"
            : `${SERVER_NAME} said ${response.status} ${response.statusText}`),
        true,
      );
      button.disabled = false;
      button.textContent = was;
      return;
    }
    const saved = await ask<"storeClip">({
      kind: "storeClip",
      slot: {
        text: request.text,
        lang: request.lang,
        voice: body.voice ?? null,
        options: request.options,
      },
      audio: body.audio,
    }).catch((cause: unknown) => ({ hash: null, failure: (cause as Error).message }));
    // The Worker had the clip, but this device could not keep it (2026-12-02: 終始 said
    // "already on Cloudflare" again and again while nothing was saved).
    if (saved.hash === null) {
      say(`the clip arrived but this device could not save it: ${saved.failure ?? "no reason given"}`, true);
      button.disabled = false;
      button.textContent = was;
      return;
    }
    button.remove();
    clipButton.disabled = false;
    if (body.mismatch !== undefined) say(body.mismatch, true);
    else if (body.cached === true) say(`already on ${SERVER_NAME} — ${body.voice ?? "fill voice"}`);
    const side = card.loop.sides.find((entry) => entry.index === mount.side);
    side?.play(mount, { unmask: false });
  } catch (cause) {
    say(`could not reach ${SERVER_NAME} to generate: ${(cause as Error).message}`, true);
    button.disabled = false;
    button.textContent = was;
  }
}

export function openRedoDialog(card: MountedCard<HTMLElement>): void {
  const clips = card.result.media
    .map((mount) => ({ mount, address: audioAddress(card.result, mount) }))
    .filter(
      (entry): entry is { mount: typeof entry.mount; address: Extract<NonNullable<typeof entry.address>, { origin: "generator" }> } =>
        entry.address !== null && entry.address.origin === "generator" && entry.address.request.kind === "speech",
    );

  const root = document.createElement("div");
  root.className = "layer layer-confirm layer-menu";
  root.setAttribute("role", "dialog");
  root.setAttribute("aria-modal", "true");
  root.setAttribute("aria-label", "redo a clip");
  const backdrop = document.createElement("div");
  backdrop.className = "layer-backdrop";
  backdrop.addEventListener("click", () => closeIfTop(root));
  const panel = document.createElement("div");
  panel.className = "confirm-panel";
  const heading = document.createElement("h2");
  heading.textContent = "Redo a clip";
  const text = document.createElement("p");
  text.textContent =
    clips.length === 0
      ? "This card has no generated clips to redo."
      : "The old clip is retired, not deleted, and the new one is told how this card reads its word.";
  panel.append(heading, text);

  const list = document.createElement("div");
  list.className = "menu-list";
  for (const { mount, address } of clips) {
    const request = address.request;
    const row = document.createElement("div");
    row.className = "redo-row";
    const label = document.createElement("span");
    label.className = "redo-text";
    label.textContent = request.text.replace(/\s+/g, " ").trim().slice(0, 80);
    const play = document.createElement("button");
    play.type = "button";
    play.className = "clip";
    play.setAttribute("aria-label", `play ${mount.alt}`);
    play.append(icon("play"), icon("play-fill"));
    play.addEventListener("click", () => {
      const side = card.loop.sides.find((entry) => entry.index === mount.side);
      side?.play(mount, { unmask: false });
    });
    const redo = document.createElement("button");
    redo.type = "button";
    redo.className = "gcard-op";
    redo.append(icon("arrows-clockwise"), document.createTextNode(" redo"));
    redo.addEventListener("click", () => void redoClip(card, request, redo));
    row.append(play, label, redo);
    list.appendChild(row);
  }
  panel.appendChild(list);
  root.append(backdrop, panel);
  layerHost.appendChild(root);
  document.body.classList.add("layered");
  registerLayer(bareLayer(root));
}

async function redoClip(
  card: MountedCard<HTMLElement>,
  request: { text: string; lang: string | null; voice: string | null; options: Readonly<Record<string, string>> },
  button: HTMLButtonElement,
): Promise<void> {
  const info = await ask<"redoInfo">({
    kind: "redoInfo",
    cardId: card.cardId,
    request: { text: request.text, lang: request.lang, voice: request.voice, options: request.options },
  });
  const reading = info.readings[0];
  const confirmText = button.dataset["armed"] === "yes";
  if (!confirmText) {
    button.dataset["armed"] = "yes";
    button.replaceChildren(
      icon("arrows-clockwise"),
      document.createTextNode(
        reading === undefined ? " discard + redo?" : ` discard, redo reading ${reading.base} as ${reading.alias}?`,
      ),
    );
    return;
  }
  button.disabled = true;
  button.replaceChildren(document.createTextNode("speaking…"));
  const attempt = await askLaptop(
    {
      kind: "speech",
      text: request.text,
      lang: request.lang,
      voice: request.voice,
      options: request.options,
      force: true,
      // The line's readings sit at a place in the sentence and win; the word's own covers the rest.
      readings: [...(await sentenceReadings(info.sentence)), ...info.readings],
      ...(info.pronounce === null ? {} : { pronounce: info.pronounce }),
      ...(info.hash === null ? {} : { replaces: info.hash }),
    },
    CLIP_TIMEOUT_MS,
  );
  if ("failure" in attempt) {
    say(attempt.failure, true);
    button.disabled = false;
    button.replaceChildren(icon("arrows-clockwise"), document.createTextNode(" redo"));
    delete button.dataset["armed"];
    return;
  }
  const raw = await attempt.response.text();
  let body: { audio?: string; voice?: string; error?: string } = {};
  try {
    body = raw === "" ? {} : (JSON.parse(raw) as typeof body);
  } catch {
  }
  if (!attempt.response.ok || typeof body.audio !== "string") {
    say(body.error ?? `${SERVER_NAME} said ${attempt.response.status}`, true);
    button.disabled = false;
    button.replaceChildren(icon("arrows-clockwise"), document.createTextNode(" redo"));
    delete button.dataset["armed"];
    return;
  }
  const stored = await ask<"storeClip">({
    kind: "storeClip",
    slot: { text: request.text, lang: request.lang, voice: body.voice ?? null, options: request.options },
    audio: body.audio,
    ...(info.hash === null ? {} : { retire: info.hash }),
  });
  closeIfTop(button.closest(".layer") as HTMLElement);
  if (stored.hash === null) {
    say(`the new clip arrived but this device could not save it: ${stored.failure ?? "no reason given"}`, true);
    return;
  }
  if (stored.same === true) {
    say("Google gave back the same clip, so it was kept. The misreading needs a different voice or wording.", true);
    return;
  }
  say(`redone in ${body.voice ?? "the fill voice"}${reading === undefined ? "" : ` — ${reading.base} read as ${reading.alias}`}`);
  await showCardAt();
}

const autoFilling = new Set<string>();
const autoFillTried = new Set<string>();

export const MAKING_CLIP_HINT = "making the clip — reveal to read it";
export const NO_CLIP_HINT = "no clip on this device — reveal to read it";
function settleMakingHint(cardId: string): void {
  if (mounted()?.cardId === cardId && hintLine.textContent === MAKING_CLIP_HINT) {
    hintLine.textContent = NO_CLIP_HINT;
  }
}
const autoFillRuns = new Map<string, Promise<boolean>>();

export function autoFill(cardId: string, options: { readonly force?: boolean } = {}): Promise<boolean> {
  const running = autoFillRuns.get(cardId);
  if (running !== undefined) return running;
  if (options.force !== true && autoFillTried.has(cardId)) return Promise.resolve(true);
  const run = fillGaps(cardId).finally(() => autoFillRuns.delete(cardId));
  autoFillRuns.set(cardId, run);
  return run;
}

async function makeCardGaps(cardId: string): Promise<{ made: number; failure: string | null }> {
  let made = 0;
  let failure: string | null = null;
  try {
    for (let pass = 0; pass < 3 && failure === null; pass += 1) {
      const reply = await ask<"cardGaps">({ kind: "cardGaps", cardId });
      if (reply.gaps.length === 0) break;
      let progress = 0;
      for (const gap of reply.gaps) {
        const result = await generateGap(gap);
        if ("failure" in result) {
          failure ??= result.failure;
          continue;
        }
        if ("text" in result) {
          await ask<"storeGeneration">({ kind: "storeGeneration", cardId, slot: gap, text: result.text });
        } else {
          const saved = await ask<"storeClip">({
            kind: "storeClip",
            slot: { text: gap.text, lang: gap.lang, voice: result.voice, options: gap.options },
            audio: result.audio,
          });
          if (saved.hash === null) {
            failure ??= `this device could not save a clip: ${saved.failure ?? "no reason given"}`;
            continue;
          }
        }
        progress += 1;
        made += 1;
      }
      if (progress === 0) break;
    }
  } catch (cause) {
    return { made, failure: (cause as Error).message };
  }
  return { made, failure };
}

async function fillGaps(cardId: string): Promise<boolean> {
  autoFilling.add(cardId);
  autoFillTried.add(cardId);
  let made = 0;
  try {
    const result = await makeCardGaps(cardId);
    made = result.made;
    if (result.failure !== null) {
      say(`could not fill this card's generated parts: ${result.failure}`, true);
      return false;
    }
  } finally {
    autoFilling.delete(cardId);
    if (made > 0) await redrawFilled(cardId, made);
    else settleMakingHint(cardId);
  }
  return true;
}

const OFFLINE_DAYS = 3;
const OFFLINE_WORKERS = 3;
const OFFLINE_GIVE_UP_AFTER = 5;

async function fillUpcoming(progress: (line: string) => void): Promise<void> {
  const { cardIds } = await ask<"upcomingCards">({ kind: "upcomingCards", days: OFFLINE_DAYS });
  let next = 0;
  let done = 0;
  let made = 0;
  let failed = 0;
  let failingInARow = 0;
  let lastFailure = "";
  const report = (): void =>
    progress(`${done.toLocaleString()} of ${cardIds.length.toLocaleString()} cards checked · ${made.toLocaleString()} parts made` +
      (failed > 0 ? ` · ${failed} cards failed` : ""));
  report();
  const worker = async (): Promise<void> => {
    while (next < cardIds.length && failingInARow < OFFLINE_GIVE_UP_AFTER) {
      const cardId = cardIds[next++]!;
      const running = autoFillRuns.get(cardId);
      if (running !== undefined) await running;
      const result = await makeCardGaps(cardId);
      made += result.made;
      if (result.failure === null) {
        failingInARow = 0;
        autoFillTried.add(cardId);
      } else {
        failed += 1;
        failingInARow += 1;
        lastFailure = result.failure;
      }
      if (result.made > 0 && mounted()?.cardId === cardId) await remountAfterEdit(cardId);
      done += 1;
      report();
    }
  };
  await Promise.all(Array.from({ length: OFFLINE_WORKERS }, worker));
  if (failingInARow >= OFFLINE_GIVE_UP_AFTER) {
    throw new Error(`stopped after ${done} of ${cardIds.length} cards: ${lastFailure}`);
  }
  const summary =
    `ready for offline: ${cardIds.length.toLocaleString()} cards due or new in the next ${OFFLINE_DAYS} days, ` +
    `${made.toLocaleString()} parts made` + (failed > 0 ? `, ${failed} cards failed (${lastFailure})` : "");
  progress(summary);
}
setOfflineFiller(fillUpcoming);

export async function generateGap(gap: {
  readonly kind: string;
  readonly text: string;
  readonly lang: string | null;
  readonly voice: string | null;
  readonly options: Readonly<Record<string, string>>;
  readonly pronounce?: Pronunciation;
  readonly sentence?: SentenceVoice;
}): Promise<{ text: string } | { audio: string; voice: string | null } | { failure: string }> {
  const speech = gap.kind === "speech";
  const readings = await sentenceReadings(gap.sentence);
  const attempt = await askLaptop(
    {
      kind: gap.kind,
      text: gap.text,
      lang: gap.lang,
      voice: gap.voice,
      options: gap.options,
      ...(gap.pronounce === undefined ? {} : { pronounce: gap.pronounce }),
      ...(readings.length === 0 ? {} : { readings }),
    },
    speech ? CLIP_TIMEOUT_MS : TEXT_TIMEOUT_MS,
  );
  if ("failure" in attempt) return attempt;
  const response = attempt.response;
  const raw = await response.text();
  let body: { text?: string; audio?: string; voice?: string; error?: string } = {};
  try {
    body = raw === "" ? {} : (JSON.parse(raw) as typeof body);
  } catch {
  }
  const value = speech ? body.audio : body.text;
  if (!response.ok || typeof value !== "string" || value === "") {
    return { failure: body.error ?? `${SERVER_NAME} said ${response.status} ${response.statusText}` };
  }
  return speech ? { audio: value, voice: body.voice ?? null } : { text: value };
}

async function redrawFilled(cardId: string, made: number): Promise<void> {
  say(`filled ${made} generated part${made === 1 ? "" : "s"} of this card`);
  await remountAfterEdit(cardId);
  const top = layers.at(-1);
  if (top !== undefined && top.ops && top.cardId === cardId) {
    closeTop();
    await openPreview(cardId);
  }
}

async function requestGeneration(
  card: MountedCard<HTMLElement>,
  slot: MountedCard<HTMLElement>["textSlots"][number],
  button: HTMLButtonElement,
): Promise<void> {
  button.disabled = true;
  const was = button.textContent;
  button.textContent = "generating…";
  try {
    const attempt = await askLaptop(
      {
        kind: slot.kind,
        text: slot.text,
        lang: slot.lang,
        voice: slot.voice,
        options: slot.options,
      },
      TEXT_TIMEOUT_MS,
    );
    if ("failure" in attempt) {
      say(attempt.failure, true);
      button.disabled = false;
      button.textContent = was;
      return;
    }
    const response = attempt.response;
    const raw = await response.text();
    let body: { text?: string; error?: string } = {};
    try {
      body = raw === "" ? {} : (JSON.parse(raw) as typeof body);
    } catch {
    }
    if (!response.ok || typeof body.text !== "string" || body.text === "") {
      const reason =
        body.error ??
        (response.status === 404 || response.status === 405
          ? "this server has no /generate/ — it started before the endpoint existed. " +
            "On the laptop: npx kill-port 4274, then npm run phone"
          : `${SERVER_NAME} said ${response.status} ${response.statusText}`);
      say(reason, true);
      button.disabled = false;
      button.textContent = was;
      return;
    }
    await ask<"storeGeneration">({
      kind: "storeGeneration",
      cardId: card.cardId,
      slot,
      text: body.text,
    }).catch(
      () => undefined,
    );
    button.remove();
    card.fillText(card.textSlots.map((s) => (s === slot ? body.text! : null)));
    if (card === mounted()) scaleSides(card);
  } catch (cause) {
    say(`could not reach ${SERVER_NAME} to generate: ${(cause as Error).message}`, true);
    button.disabled = false;
    button.textContent = was;
  }
}
