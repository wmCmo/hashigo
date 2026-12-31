import { whoami } from "./account.js";
import { ask } from "./worker-client.js";
import type { DeriveResult } from "../src/accent/fill.js";
import type { AnnotatedLine } from "../src/accent/marks.js";

/** The Worker's forward to the accent service (decisions 87, 91 and 94). The Worker takes this many at a time. */
const SERVICE = "/accent";
const AT_A_TIME = 50;

/** Only the Worker has the service behind it: the dev server and the tailnet build have none. */
let available = false;
async function serviceAvailable(): Promise<boolean> {
  // Only a yes is kept: opened offline, the app asks again once it is back online.
  available ||= (await whoami()) !== null;
  return available;
}

async function post<T>(path: string, body: unknown): Promise<T> {
  const response = await fetch(`${SERVICE}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    // It may be waking from zero and loading two dictionaries.
    signal: AbortSignal.timeout(25_000),
  });
  if (!response.ok) throw new Error(`accent service ${path}: ${response.status}`);
  return (await response.json()) as T;
}

/** One sentence's OJAD line, for a clip made before the card's own line is filled; null if nobody answers. */
export async function lineOf(sentence: string): Promise<string | null> {
  if (!(await serviceAvailable())) return null;
  try {
    const { lines } = await post<{ lines: AnnotatedLine[] }>("/sentences", { texts: [sentence] });
    return lines[0]?.marks ?? null;
  } catch {
    return null;
  }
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
    if (!(await serviceAvailable())) return null;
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
      for (let at = 0; at < keys.length; at += AT_A_TIME) {
        const values = keys.slice(at, at + AT_A_TIME);
        derived.push(...(await post<{ results: DeriveResult[] }>("/derive", { values })).results);
      }
      for (let at = 0; at < texts.length; at += AT_A_TIME) {
        const chunk = texts.slice(at, at + AT_A_TIME);
        lines.push(...(await post<{ lines: AnnotatedLine[] }>("/sentences", { texts: chunk })).lines);
      }
    } catch {
      warn("the accent service didn't answer, so 読み, 型 and OJAD fill the next time the app opens");
      return null;
    }
    const { report } = await ask<"accentFill">({
      kind: "accentFill",
      items,
      derived: keys.map((key, index) => [key, derived[index] as DeriveResult] as const),
      lines,
    });
    if (report.labels + report.yomi + report.ojad > 0) {
      log(`accents: ${report.labels} 型 · ${report.yomi} 読み · ${report.ojad} OJAD filled`);
    }
    return report;
  });
  running = next.catch(() => undefined);
  return next.catch(() => null);
}
