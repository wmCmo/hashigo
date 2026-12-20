import { whoami } from "./account.js";
import { ask } from "./worker-client.js";
import type { DeriveResult } from "../src/accent/fill.js";
import type { AnnotatedLine } from "../src/accent/marks.js";

const HELPER = "http://127.0.0.1:47474";
/** The Worker's forward to the accent service, for anyone but the owner (decision 87). */
const SERVICE = "/accent";

/**
 * Where this device's accent answers come from. The owner keeps his laptop helper
 * exactly as before (decision 56). Anyone else, on any device, asks the Worker,
 * which asks the accent service — the same pipeline in a container.
 */
let source: Promise<"laptop" | "service"> | null = null;
function accentSource(): Promise<"laptop" | "service"> {
  source ??= whoami().then((who) => (who !== null && !who.owner ? "service" : "laptop"));
  return source;
}

function onLaptop(): boolean {
  const mobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
  return !mobile && window.matchMedia("(pointer: fine)").matches;
}

async function post<T>(base: string, path: string, body: unknown): Promise<T> {
  const response = await fetch(`${base}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    // The service may be waking from zero and loading two dictionaries.
    signal: AbortSignal.timeout(base === SERVICE ? 25_000 : 10_000),
  });
  if (!response.ok) throw new Error(`helper ${path}: ${response.status}`);
  return (await response.json()) as T;
}

let running: Promise<unknown> = Promise.resolve();

const SENTENCES_PER_RUN = 25;

export function fillAccents(
  cardIds?: readonly string[],
  log: (text: string) => void = () => undefined,
  warn: (text: string) => void = () => undefined,
  fetchSentences?: (cardIds: readonly string[]) => Promise<unknown>,
): Promise<{ labels: number; yomi: number; ojad: number } | null> {
  const next = running.then(async () => {
    const from = await accentSource();
    if (from === "laptop" && !onLaptop()) return null;
    const base = from === "service" ? SERVICE : HELPER;
    const request = { kind: "accentPlan", ...(cardIds === undefined ? {} : { cardIds }) } as const;
    let plan = await ask<"accentPlan">(request);
    const pending = plan.items.filter((item) => item.sentencePending).map((item) => item.cardId);
    if (pending.length > 0 && fetchSentences !== undefined) {
      await fetchSentences(pending.slice(0, SENTENCES_PER_RUN));
      plan = await ask<"accentPlan">(request);
    }
    const items = plan.items.filter((i) => i.labelField !== null || i.yomiField !== null || i.ojad !== null);
    if (items.length === 0) return null;
    const keys = [...new Set(items.filter((i) => i.labelField !== null || i.yomiField !== null).map((i) => i.key))];
    const texts = [...new Set(items.flatMap((i) => (i.ojad === null ? [] : [i.ojad.sentence])))];
    const derived: DeriveResult[] = [];
    const lines: AnnotatedLine[] = [];
    try {
      // The Worker takes 50 at a time; the laptop helper takes 500 (both cap it).
      const size = from === "service" ? 50 : 500;
      for (let at = 0; at < keys.length; at += size) {
        const values = keys.slice(at, at + size);
        derived.push(...(await post<{ results: DeriveResult[] }>(base, "/derive", { values })).results);
      }
      for (let at = 0; at < texts.length; at += size) {
        const chunk = texts.slice(at, at + size);
        lines.push(...(await post<{ lines: AnnotatedLine[] }>(base, "/sentences", { texts: chunk })).lines);
      }
    } catch {
      if (from === "service") {
        // Nothing to fix on this device: the fields fill on a later open.
        log("accent service not answering — reading, 型 and OJAD left for later");
        return null;
      }
      log("accent helper not running — reading, 型 and OJAD left for later");
      const cards = new Set(items.map((item) => item.cardId)).size;
      warn(
        `the accent helper isn't running on this laptop — 読み, 型 and OJAD stay empty on ` +
          `${cards} card${cards === 1 ? "" : "s"} until it is (it restarts itself within 30 minutes)`,
      );
      return null;
    }
    const { report } = await ask<"accentFill">({
      kind: "accentFill",
      items,
      derived: keys.map((key, index) => [key, derived[index] as DeriveResult] as const),
      lines,
    });
    if (report.labels + report.yomi + report.ojad > 0) {
      log(`accent helper: ${report.labels} 型 · ${report.yomi} 読み · ${report.ojad} OJAD filled`);
    }
    return report;
  });
  running = next.catch(() => undefined);
  return next.catch(() => null);
}
