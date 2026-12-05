import { copyFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";

import { openDatabase } from "../src/db/index.js";
import { MOVED_KEY, mergeSync, parseMoves, uniteMoves, type CardMoves, type SyncPayload } from "../src/sync/index.js";

const SLOT = "dev-manual-fix";
const args = process.argv.slice(2);
const apply = args.includes("--apply");

process.loadEnvFile(".env");
const base = (process.env["VITE_MAILBOX_URL"] ?? "").replace(/\/+$/, "");
const headers = { Authorization: `Bearer ${process.env["VITE_MAILBOX_TOKEN"] ?? ""}` };

async function payloadOf(id: string): Promise<SyncPayload | null> {
  const response = await fetch(`${base}/sync/${encodeURIComponent(id)}`, { headers });
  if (!response.ok) return null;
  let bytes = Buffer.from(await response.arrayBuffer());
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) bytes = gunzipSync(bytes);
  return JSON.parse(bytes.toString("utf8")) as SyncPayload;
}

interface Want {
  cardId: string;
  fieldId: string;
  value?: string;
  from?: string;
}
const wants: Want[] = [];
// --archive <cardId>: archive the card (a card flag, last writer wins by clock). Undo in the app.
const archives: string[] = [];
// --move <cardId> <deck path or id>: put the card in another deck (decision 76, `cards.moved`).
const moves: { cardId: string; deck: string }[] = [];
// --setting <key> <value>: a synced setting (e.g. audio.distrusted-voices, decision 78).
const settingArgs: { key: string; value: string }[] = [];
for (let i = 0; i < args.length; i += 1) {
  const flag = args[i];
  const next = args[i + 1] ?? "";
  if (flag === "--card") wants.push({ cardId: next, fieldId: "" });
  else if (flag === "--field") wants.at(-1)!.fieldId = next;
  else if (flag === "--value") wants.at(-1)!.value = next;
  else if (flag === "--from") wants.at(-1)!.from = next;
  else if (flag === "--archive") archives.push(next);
  else if (flag === "--move") moves.push({ cardId: next, deck: args[i + 2] ?? "" });
  else if (flag === "--setting") settingArgs.push({ key: next, value: args[i + 2] ?? "" });
  // --values <file.jsonl>: one {"cardId","fieldId","value"} per line, for a bulk fill
  // (2026-12-05: 3,294 読み values from the cards' own furigana).
  else if (flag === "--values") {
    for (const line of readFileSync(next, "utf8").split(/\r?\n/)) {
      if (line.trim() === "") continue;
      const v = JSON.parse(line) as { cardId: string; fieldId: string; value: string };
      wants.push({ cardId: v.cardId, fieldId: v.fieldId, value: v.value });
    }
  }
}
if ((wants.length === 0 && archives.length === 0 && moves.length === 0 && settingArgs.length === 0) || wants.some((w) => w.fieldId === "" || (w.value === undefined) === (w.from === undefined))) {
  console.error("each --card needs a --field and exactly one of --value / --from");
  process.exit(2);
}

const peers = (
  (await (await fetch(`${base}/sync/`, { headers })).json()) as { peers: { deviceId: string }[] }
).peers;
let freshest: SyncPayload | null = null;
for (const { deviceId } of peers) {
  if (!/^dev-[0-9a-f]{12}$/.test(deviceId)) continue;
  const payload = await payloadOf(deviceId);
  if (payload !== null && (freshest === null || payload.archive.createdAt > freshest.archive.createdAt)) {
    freshest = payload;
  }
}
if (freshest === null) throw new Error("no device payload in the mailbox");
// Cards made by scripts/cards-add.ts live in its own slot until a device sends
// them back. Read it too, so a fix to a card made minutes ago is not refused as
// "no such card" (2026-11-28: six 四字熟語 Reference links).
const made = await payloadOf("dev-cards-add");

const now = new Date().toISOString();
const values = new Map<string, { cardId: string; fieldId: string; value: string }>();
const clocks = new Map<string, string>();
const previous = await payloadOf(SLOT);
for (const v of previous?.archive.fieldValues ?? []) values.set(`${v.cardId}|${v.fieldId}`, v);
for (const f of previous?.cardFlags ?? []) clocks.set(f.cardId, f.updatedAt);
// Carry this slot's own earlier flags as sent, so a later run can't send a device's
// older "not archived" under the archive's clock before every device has pulled it.
const sentFlags = new Map((previous?.cardFlags ?? []).map((f) => [f.cardId, f]));
for (const cardId of archives) clocks.set(cardId, now);

const sources = new Map<string, SyncPayload>();
for (const want of wants) {
  let value = want.value;
  if (want.from !== undefined) {
    if (!sources.has(want.from)) sources.set(want.from, (await payloadOf(want.from))!);
    value = sources
      .get(want.from)!
      .archive.fieldValues.find((v) => v.cardId === want.cardId && v.fieldId === want.fieldId)?.value;
    if (value === undefined) throw new Error(`${want.from} carries no ${want.cardId}/${want.fieldId}`);
  }
  values.set(`${want.cardId}|${want.fieldId}`, { cardId: want.cardId, fieldId: want.fieldId, value: value! });
  clocks.set(want.cardId, now);
}

const flags = new Map([...(made?.cardFlags ?? []), ...freshest.cardFlags].map((f) => [f.cardId, f]));

// Decks are seeded from the Mochi import, so the seed resolves a path to its id.
const seed = openDatabase("build/hashigo.db", { applySchema: false });
const deckIdOf = (pathOrId: string): string => {
  const row = seed.prepare("SELECT deck_id FROM deck_paths WHERE path = ? OR deck_id = ?").get(pathOrId, pathOrId) as
    | { deck_id: string }
    | undefined;
  if (row === undefined) throw new Error(`no deck ${pathOrId}`);
  return row.deck_id;
};
let moved: CardMoves = parseMoves(previous?.archive.settings.find((x) => x.key === MOVED_KEY)?.value);
for (const m of moves) moved = uniteMoves(moved, { [m.cardId]: { deck: deckIdOf(m.deck), at: now } });
seed.close();
// This slot's earlier settings ride along, so a later run doesn't drop one before every device has it.
const carried = new Map((previous?.archive.settings ?? []).filter((x) => x.key !== MOVED_KEY).map((x) => [x.key, x.value]));
for (const s of settingArgs) carried.set(s.key, s.value);
const settings = [
  ...(Object.keys(moved).length === 0 ? [] : [{ key: MOVED_KEY, value: JSON.stringify(moved) }]),
  ...[...carried].map(([key, value]) => ({ key, value })),
];
const fieldValues = [...values.values()];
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
    settings,
    cardState: [],
    counts: {
      reviews: 0,
      trackState: 0,
      localFields: 0,
      localCards: 0,
      templates: 0,
      fieldValues: fieldValues.length,
      settings: settings.length,
      cardState: 0,
    },
  },
  cardFlags: [...clocks.entries()]
    .filter(([cardId]) => flags.has(cardId))
    .map(([cardId, updatedAt]) => {
      const device = flags.get(cardId)!;
      const sent = sentFlags.get(cardId);
      const basis = sent !== undefined && sent.updatedAt >= device.updatedAt ? sent : device;
      return { ...basis, updatedAt, ...(archives.includes(cardId) ? { archived: true } : {}) };
    }),
  deckFlags: [],
  retiredClips: [],
};

const dir = mkdtempSync(join(tmpdir(), "sync-set-"));
const file = join(dir, "check.db");
copyFileSync("build/hashigo.db", file);
const db = openDatabase(file, { applySchema: false });
try {
  mergeSync(db, freshest);
  if (made !== null) mergeSync(db, made);
  const cards = [...new Set([...fieldValues.map((v) => v.cardId), ...archives, ...moves.map((m) => m.cardId)])];
  const snapshot = (): Map<string, string> =>
    new Map(
      (
        db
          .prepare(
            `SELECT card_id || '|' || field_id AS k, value FROM card_field_values
              WHERE card_id IN (${cards.map(() => "?").join(",")})`,
          )
          .all(...cards) as { k: string; value: string }[]
      ).map((r) => [r.k, r.value]),
    );
  const before = snapshot();
  mergeSync(db, payload);
  const after = snapshot();
  const named = new Set(values.keys());
  const landed = fieldValues.filter((v) => after.get(`${v.cardId}|${v.fieldId}`) === v.value).length;
  const touched = [...before].filter(([k, v]) => !named.has(k) && after.get(k) !== v);
  for (const want of wants.length > 20 ? [] : wants) {
    const k = `${want.cardId}|${want.fieldId}`;
    console.log(`  ${k}: ${JSON.stringify(before.get(k) ?? null)} -> ${JSON.stringify(after.get(k) ?? null)}`);
  }
  const unarchived = archives.filter(
    (cardId) => (db.prepare("SELECT archived FROM cards WHERE id = ?").get(cardId) as { archived: number } | undefined)?.archived !== 1,
  );
  for (const cardId of archives) console.log(`  ${cardId}: archive ${unarchived.includes(cardId) ? "did NOT land" : "lands"}`);
  for (const cardId of archives) if (!flags.has(cardId)) console.log(`  ${cardId}: no such card on any device`);
  for (const s of settingArgs) {
    const held = (db.prepare("SELECT value FROM settings WHERE key = ?").get(s.key) as { value: string } | undefined)?.value;
    console.log(`  setting ${s.key}: ${held === s.value ? "lands" : `did NOT land (${held ?? "absent"})`}`);
    if (held !== s.value) throw new Error("self-check failed — nothing sent");
  }
  const misplaced = moves.filter(
    (m) => (db.prepare("SELECT deck_id FROM cards WHERE id = ?").get(m.cardId) as { deck_id: string } | undefined)?.deck_id !== moved[m.cardId]?.deck,
  );
  for (const m of moves) {
    const name = (db.prepare("SELECT name FROM cards WHERE id = ?").get(m.cardId) as { name: string } | undefined)?.name ?? "?";
    console.log(`  ${m.cardId} ${name}: move to ${m.deck} ${misplaced.includes(m) ? "did NOT land" : "lands"}`);
  }
  console.log(`self-check: ${landed}/${fieldValues.length} landed · ${touched.length} other value(s) changed`);
  if (landed !== fieldValues.length || touched.length > 0 || unarchived.length > 0 || misplaced.length > 0) {
    throw new Error("self-check failed — nothing sent");
  }
} finally {
  db.close();
  rmSync(dir, { recursive: true, force: true });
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
