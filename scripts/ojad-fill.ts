import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";

import { extractSentences, loadMarks, type AnnotatedLine } from "../src/accent/marks.js";
import { generationIdentity, generationKey } from "../src/blobs/generation.js";
import { loadCard } from "../src/cards/index.js";
import { wordPronunciation } from "../src/review/gaps.js";
import { openDatabase } from "../src/db/index.js";
import { fieldWithRole } from "../src/fields/roles.js";
import {
  fieldGenerationRequest,
  resolveDescriptorText,
  storeDescriptorText,
  storeTextResolver,
  stripThinking,
} from "../src/generate/index.js";
import { deltaPayload, mergeSync, type CardFlags, type SyncDelta, type SyncPayload } from "../src/sync/index.js";

const SLOT = "dev-ojad-fill";
const apply = process.argv.includes("--apply");
// --generate: make a missing example sentence through the Worker (the same request, and so the
// same cached sentence, the app would get when the card is first shown). --cards a,b: only these.
const generate = process.argv.includes("--generate");
const cardsArg = process.argv.indexOf("--cards");
// --redo (with --cards): recompute those cards' OJAD even though they have one — after an
// analyser fix (2026-12-04: 何年 read なにねん on seven cards).
const redo = process.argv.includes("--redo");
const only = cardsArg === -1 ? null : new Set((process.argv[cardsArg + 1] ?? "").split(",").filter((id) => id !== ""));

if (existsSync(".env")) process.loadEnvFile(".env");
const base = (process.env["VITE_MAILBOX_URL"] ?? "").replace(/\/+$/, "");
const token = process.env["VITE_MAILBOX_TOKEN"] ?? "";
if (base === "" || token === "") {
  console.error("VITE_MAILBOX_URL and VITE_MAILBOX_TOKEN must be in .env");
  process.exit(2);
}
const headers = { Authorization: `Bearer ${token}` };

async function payloadOf(id: string): Promise<SyncPayload | null> {
  const response = await fetch(`${base}/sync/${encodeURIComponent(id)}`, { headers });
  if (!response.ok) return null;
  let bytes = Buffer.from(await response.arrayBuffer());
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) bytes = gunzipSync(bytes);
  return JSON.parse(bytes.toString("utf8")) as SyncPayload;
}

const listing = (await (await fetch(`${base}/sync/`, { headers })).json()) as {
  peers: { deviceId: string }[];
};
// Every slot, bases and deltas, cards-add's included: a card a batch made a minute ago is in
// no device's payload yet (2026-11-30: 晴耕雨読 waited two days for its OJAD).
let freshest: SyncPayload | null = null;
const merged: SyncPayload[] = [];
for (const { deviceId } of listing.peers) {
  if (deviceId === SLOT) continue;
  const payload = await payloadOf(deviceId);
  if (payload === null) continue;
  merged.push(payload);
  if (/^dev-[0-9a-f]{12}$/.test(deviceId) &&
      (freshest === null || payload.archive.createdAt > freshest.archive.createdAt)) {
    freshest = payload;
  }
  const deltas = await fetch(`${base}/sync/${encodeURIComponent(deviceId)}/delta`, { headers });
  if (deltas.ok) {
    let bytes = Buffer.from(await deltas.arrayBuffer());
    if (bytes[0] === 0x1f && bytes[1] === 0x8b) bytes = gunzipSync(bytes);
    const text = bytes.toString("utf8").trim();
    if (text.startsWith("[")) {
      for (const delta of JSON.parse(text) as SyncDelta[]) merged.push(deltaPayload(delta, new Date().toISOString()));
    }
  }
}
if (freshest === null) throw new Error("no device payload in the mailbox");
console.log(`freshest device payload: ${freshest.archive.createdAt} · ${merged.length} payloads merged`);

const scratchDir = mkdtempSync(join(tmpdir(), "ojad-fill-"));
const scratch = join(scratchDir, "hashigo.db");
copyFileSync("build/hashigo.db", scratch);
const db = openDatabase(scratch, { applySchema: false });

try {
  for (const payload of merged) mergeSync(db, payload);

  // Named cards are taken whatever made them (a Mochi card's OJAD can need a redo too);
  // otherwise only app-made cards, the ones no batch run ever annotated.
  const localIds =
    only !== null
      ? [...only]
      : (db.prepare("SELECT id FROM cards WHERE local = 1 AND archived = 0").all() as { id: string }[]).map((row) => row.id);
  const targets: { cardId: string; fieldId: string }[] = [];
  let missingSentence = 0;
  for (const cardId of localIds) {
    const card = loadCard(db, cardId);
    if (card?.template == null) continue;
    const marks = fieldWithRole(card.template.fields, "ojad");
    const source = card.template.fields.find((f) => f.id === marks?.sourceFieldId);
    if (marks === null || source === undefined) continue;
    const held = db
      .prepare("SELECT value FROM card_field_values WHERE card_id = ? AND field_id = ?")
      .get(cardId, marks.id) as { value: string } | undefined;
    const again = redo && only !== null && only.has(cardId);
    if (held !== undefined && held.value.trim() !== "" && !again) continue;
    if (again) db.prepare("DELETE FROM card_field_values WHERE card_id = ? AND field_id = ?").run(cardId, marks.id);
    const request = fieldGenerationRequest(source, {
      fields: card.template.fields,
      values: card.values,
      resolveGenerated: storeTextResolver(db),
    });
    if (request === null) continue;
    if (resolveDescriptorText(db, request) === null) {
      const key = generationKey(
        generationIdentity({
          kind: request.kind,
          text: request.text,
          voice: request.voice,
          lang: request.lang,
          options: request.options,
        }),
      );
      const response = await fetch(`${base}/generated/${encodeURIComponent(key)}`, { headers });
      const record = response.ok ? ((await response.json()) as { output?: string }) : null;
      let sentence = record?.output ?? "";
      if (sentence === "" && generate) {
        const made = await fetch(`${base}/generate/`, {
          method: "POST",
          headers: { ...headers, "Content-Type": "application/json" },
          body: JSON.stringify({ kind: request.kind, text: request.text, lang: request.lang, voice: request.voice, options: request.options }),
        });
        const body = (await made.json().catch(() => ({}))) as { text?: string; error?: string };
        sentence = made.ok ? (body.text ?? "") : "";
        if (sentence === "") console.log(`  ${card.name}: the Worker made no sentence (${made.status} ${body.error ?? ""})`);
        else console.log(`  ${card.name}: sentence made — ${sentence}`);
      }
      if (sentence === "") {
        missingSentence += 1;
        console.log(`  ${card.name}: no example sentence generated yet — skipped`);
        continue;
      }
      storeDescriptorText(db, request, stripThinking(sentence));
    }
    targets.push({ cardId, fieldId: marks.id });
  }
  console.log(`${targets.length} card(s) to fill · ${missingSentence} without a sentence yet`);
  if (targets.length === 0 && !apply) process.exit(0);

  const wanted = new Set(targets.map((t) => t.cardId));
  const rows = extractSentences(db).clean.filter((row) => wanted.has(row.cardId));
  const sentencesFile = join(scratchDir, "sentences.txt");
  const marksFile = join(scratchDir, "marks.jsonl");
  // Each sentence carries its card's head word and that word's 型 accent, so the marks give
  // the word the same accent the card shows (decision 79, batch B; tools/accent_sentence.py).
  const lineFor = (row: (typeof rows)[number]): string => {
    const name = ((db.prepare("SELECT name FROM cards WHERE id = ?").get(row.cardId) as { name: string } | undefined)?.name ?? "")
      .replace(/[\u200b-\u200f\ufeff]/g, "")
      .trim();
    const word = name === "" ? null : wordPronunciation(db as never, row.cardId, name);
    const accent = word !== null && word.waiting === false ? word.pronounce?.accent : undefined;
    return accent === undefined ? row.sentence : `${row.sentence}\t${name}\t${accent}`;
  };
  writeFileSync(sentencesFile, rows.map(lineFor).join("\n") + "\n", "utf8");
  const python = spawnSync(
    ".venv-accent/Scripts/python",
    ["tools/accent_sentence.py", "--in", sentencesFile, "--out", marksFile],
    { stdio: "inherit" },
  );
  if (python.status !== 0) throw new Error("tools/accent_sentence.py failed");
  const lines = readFileSync(marksFile, "utf8")
    .split("\n")
    .filter((l) => l.trim() !== "")
    .map((l) => JSON.parse(l) as AnnotatedLine);
  const report = loadMarks(db, lines, rows);
  console.log(
    `annotated: ${report.written} · refused by the analyser (left empty, decision 8): ${report.unannotated}`,
  );

  const now = new Date().toISOString();
  const previous = await payloadOf(SLOT);
  const flags = new Map<string, CardFlags>();
  for (const payload of merged) {
    for (const f of payload.cardFlags) {
      const held = flags.get(f.cardId);
      if (held === undefined || f.updatedAt > held.updatedAt) flags.set(f.cardId, f);
    }
  }
  const values = new Map<string, { cardId: string; fieldId: string; value: string }>();
  const clocks = new Map<string, string>();
  const onDevices = new Map(
    (db.prepare("SELECT card_id || '|' || field_id AS k, value FROM card_field_values").all() as { k: string; value: string }[])
      .map((row) => [row.k, row.value] as const),
  );
  for (const v of previous?.archive.fieldValues ?? []) {
    const held = onDevices.get(`${v.cardId}|${v.fieldId}`);
    if (held !== undefined && held.trim() !== "" && held !== v.value) continue;
    values.set(`${v.cardId}|${v.fieldId}`, v);
  }
  for (const f of previous?.cardFlags ?? []) clocks.set(f.cardId, f.updatedAt);
  for (const row of rows) {
    const got = db
      .prepare("SELECT value FROM card_field_values WHERE card_id = ? AND field_id = ?")
      .get(row.cardId, row.fieldId) as { value: string } | undefined;
    if (got === undefined || got.value.trim() === "") continue;
    values.set(`${row.cardId}|${row.fieldId}`, { cardId: row.cardId, fieldId: row.fieldId, value: got.value });
    clocks.set(row.cardId, now);
    const name = loadCard(db, row.cardId)?.name ?? row.cardId;
    console.log(`  ${name}: ${got.value}`);
  }
  const fieldValues = [...values.values()];
  const cardFlags = [...clocks.entries()]
    .filter(([cardId]) => flags.has(cardId))
    .map(([cardId, updatedAt]) => ({ ...flags.get(cardId)!, updatedAt }));
  const payload: SyncPayload = {
    syncVersion: freshest.syncVersion,
    archive: {
      archiveVersion: freshest.archive.archiveVersion,
      schemaVersion: freshest.archive.schemaVersion,
      createdAt: now,
      reviews: [],
      trackState: [],
      localFields: [],
      localCards: [],
      templates: [],
      fieldValues,
      settings: [],
      cardState: [],
      counts: {
        reviews: 0,
        trackState: 0,
        localFields: 0,
        localCards: 0,
        templates: 0,
        fieldValues: fieldValues.length,
        settings: 0,
        cardState: 0,
      },
    },
    cardFlags,
    deckFlags: [],
    retiredClips: [],
  };

  const checkFile = join(scratchDir, "check.db");
  copyFileSync("build/hashigo.db", checkFile);
  const check = openDatabase(checkFile, { applySchema: false });
  try {
    for (const merging of merged) mergeSync(check, merging);
    const snapshot = (): Map<string, string> =>
      new Map(
        (
          check
            .prepare(
              `SELECT card_id || '|' || field_id AS k, value FROM card_field_values
                WHERE card_id IN (${fieldValues.map(() => "?").join(",") || "''"})`,
            )
            .all(...fieldValues.map((v) => v.cardId)) as { k: string; value: string }[]
        ).map((r) => [r.k, r.value]),
      );
    const before = snapshot();
    mergeSync(check, payload);
    const after = snapshot();
    const landed = fieldValues.filter((v) => after.get(`${v.cardId}|${v.fieldId}`) === v.value).length;
    const ojadKeys = new Set(fieldValues.map((v) => `${v.cardId}|${v.fieldId}`));
    const touched = [...before].filter(([k, value]) => !ojadKeys.has(k) && after.get(k) !== value);
    console.log(`self-check: ${landed}/${fieldValues.length} landed · ${touched.length} other value(s) changed`);
    for (const v of fieldValues) {
      const now = after.get(`${v.cardId}|${v.fieldId}`);
      if (now === v.value) continue;
      const name = loadCard(check, v.cardId)?.name ?? v.cardId;
      console.log(`  did not land: ${name} (${v.cardId}) — device holds ${JSON.stringify(now ?? null)}`);
    }
    if (landed !== fieldValues.length || touched.length > 0) {
      throw new Error("self-check failed — nothing sent");
    }
  } finally {
    check.close();
  }

  if (!apply) {
    console.log(`DRY RUN — would send ${fieldValues.length} value(s) from ${SLOT}. Add --apply to send.`);
  } else {
    const response = await fetch(`${base}/sync/${SLOT}`, {
      method: "PUT",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    console.log(`sent ${fieldValues.length} value(s) from ${SLOT}: ${response.status} ${await response.text()}`);
  }
} finally {
  db.close();
  rmSync(scratchDir, { recursive: true, force: true });
}
