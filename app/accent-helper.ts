import { sourcesFor, type Source } from "./accent-sources.js";
import { whoami } from "./account.js";
import { ask } from "./worker-client.js";
import type { DeriveResult } from "../src/accent/fill.js";
import type { AnnotatedLine } from "../src/accent/marks.js";

const HELPER = "http://127.0.0.1:47474";
/** The Worker's forward to the accent service (decisions 87 and 91). */
const SERVICE = "/accent";


/**
 * Where this device's accent answers come from, in the order to try them. Behind the
 * Worker everyone asks the accent service first, the owner too since decision 91; the
 * owner's laptop helper stays as the fallback when the service can't be reached.
 * Without a Worker (the dev server, the tailnet build) it is the laptop helper alone,
 * exactly as before (decision 56).
 */
let sources: Promise<Source[]> | null = null;
function accentSources(): Promise<Source[]> {
  sources ??= whoami().then((who) => sourcesFor(who, onLaptop()));
  return sources;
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

/** One sentence's OJAD line, for a clip made before the card's own line is filled; null if nobody answers. */
export async function lineOf(sentence: string): Promise<string | null> {
  for (const source of await accentSources()) {
    try {
      const { lines } = await post<{ lines: AnnotatedLine[] }>(source === "service" ? SERVICE : HELPER, "/sentences", {
        texts: [sentence],
      });
      return lines[0]?.marks ?? null;
    } catch {
      // the next source, or none
    }
  }
  return null;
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
    const from = await accentSources();
    if (from.length === 0) return null;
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
    // The Worker takes 50 at a time; the laptop helper takes 500 (both cap it).
    const askAll = async (source: Source): Promise<{ derived: DeriveResult[]; lines: AnnotatedLine[] }> => {
      const base = source === "service" ? SERVICE : HELPER;
      const size = source === "service" ? 50 : 500;
      const derived: DeriveResult[] = [];
      const lines: AnnotatedLine[] = [];
      for (let at = 0; at < keys.length; at += size) {
        const values = keys.slice(at, at + size);
        derived.push(...(await post<{ results: DeriveResult[] }>(base, "/derive", { values })).results);
      }
      for (let at = 0; at < texts.length; at += size) {
        const chunk = texts.slice(at, at + size);
        lines.push(...(await post<{ lines: AnnotatedLine[] }>(base, "/sentences", { texts: chunk })).lines);
      }
      return { derived, lines };
    };
    let answers: { derived: DeriveResult[]; lines: AnnotatedLine[] } | null = null;
    for (const source of from) {
      try {
        answers = await askAll(source);
        break;
      } catch {
        log(`accent ${source === "service" ? "service not answering" : "helper not running"}`);
      }
    }
    if (answers === null) {
      if (!from.includes("laptop")) {
        // Nothing to fix on this device: the fields fill on a later open.
        log("reading, 型 and OJAD left for later");
        return null;
      }
      const cards = new Set(items.map((item) => item.cardId)).size;
      warn(
        `neither the accent service nor the helper on this laptop answered — 読み, 型 and OJAD ` +
          `stay empty on ${cards} card${cards === 1 ? "" : "s"} until one does`,
      );
      return null;
    }
    const { derived, lines } = answers;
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
