import { readFileSync } from "node:fs";

import { openDatabase } from "../src/db/index.js";
import { mergeSync, type CardFlags, type SyncPayload } from "../src/sync/index.js";
import { carriedValues, openMailbox } from "./lib/mailbox.js";

const SLOT = "dev-manual-fix";
const args = process.argv.slice(2);
const apply = args.includes("--apply");


interface Want {
  cardId: string;
  fieldId: string;
  value?: string;
  from?: string;
}
const wants: Want[] = [];
// --archive <cardId>: archive the card (a card flag, last writer wins by clock). Undo in the app.
const archives: string[] = [];
// --move <cardId> <deck path or id>: put the card in another deck (decision 76: the deck rides
// on the card's flag row under a new clock).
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

// Every slot and delta (scripts/lib/mailbox.ts): a card made minutes ago by cards-add is in
// the state too, so a fix to it is not refused as "no such card" (2026-11-28).
const mailbox = await openMailbox();
const freshest = mailbox.freshest;
const previous = mailbox.slot(SLOT);
const live = mailbox.state("live.db");

const now = new Date().toISOString();
// Earlier values ride along, except one a device has changed since (the one carry rule).
const values = carriedValues(previous, live);
const clocks = new Map<string, string>();
// Every earlier card clock rides along too: an archive (新, 2026-12-01) carries no value.
for (const f of previous?.cardFlags ?? []) clocks.set(f.cardId, f.updatedAt);
// Carry this slot's own earlier flags as sent, so a later run can't send a device's
// older "not archived" under the archive's clock before every device has pulled it.
const sentFlags = new Map((previous?.cardFlags ?? []).map((f) => [f.cardId, f]));
for (const cardId of archives) clocks.set(cardId, now);

const sources = new Map<string, SyncPayload>();
for (const want of wants) {
  let value = want.value;
  if (want.from !== undefined) {
    if (!sources.has(want.from)) sources.set(want.from, mailbox.slot(want.from)!);
    value = sources
      .get(want.from)!
      .archive.fieldValues.find((v) => v.cardId === want.cardId && v.fieldId === want.fieldId)?.value;
    if (value === undefined) throw new Error(`${want.from} carries no ${want.cardId}/${want.fieldId}`);
  }
  values.set(`${want.cardId}|${want.fieldId}`, { cardId: want.cardId, fieldId: want.fieldId, value: value! });
  clocks.set(want.cardId, now);
}

const flags = new Map<string, CardFlags>();
for (const payload of mailbox.payloads) {
  for (const f of payload.cardFlags) {
    const held = flags.get(f.cardId);
    if (held === undefined || f.updatedAt > held.updatedAt) flags.set(f.cardId, f);
  }
}

// Decks are seeded from the Mochi import, so the seed resolves a path to its id.
const seed = openDatabase("build/hashigo.db", { applySchema: false });
const deckIdOf = (pathOrId: string): string => {
  const row = seed.prepare("SELECT deck_id FROM deck_paths WHERE path = ? OR deck_id = ?").get(pathOrId, pathOrId) as
    | { deck_id: string }
    | undefined;
  if (row === undefined) throw new Error(`no deck ${pathOrId}`);
  return row.deck_id;
};
const moved = new Map<string, string>();
for (const m of moves) {
  moved.set(m.cardId, deckIdOf(m.deck));
  clocks.set(m.cardId, now);
}
seed.close();
// This slot's earlier settings ride along, so a later run doesn't drop one before every device has it.
// The retired `cards.moved` list (decision 76's first form) is not carried any more.
const carried = new Map((previous?.archive.settings ?? []).filter((x) => x.key !== "cards.moved").map((x) => [x.key, x.value]));
for (const s of settingArgs) carried.set(s.key, s.value);
const settings = [...carried].map(([key, value]) => ({ key, value }));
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
      return {
        ...basis,
        updatedAt,
        ...(archives.includes(cardId) ? { archived: true } : {}),
        ...(moved.has(cardId) ? { deckId: moved.get(cardId) as string } : {}),
      };
    }),
  deckFlags: [],
  decksCarried: true,
  retiredClips: [],
};

const db = mailbox.state("check.db");
try {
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
    (m) => (db.prepare("SELECT deck_id FROM cards WHERE id = ?").get(m.cardId) as { deck_id: string } | undefined)?.deck_id !== moved.get(m.cardId),
  );
  for (const m of moves) {
    const name = (db.prepare("SELECT name FROM cards WHERE id = ?").get(m.cardId) as { name: string } | undefined)?.name ?? "?";
    console.log(`  ${m.cardId} ${name}: move to ${m.deck} ${misplaced.includes(m) ? "did NOT land" : "lands"}`);
  }
  console.log(`self-check: ${landed}/${fieldValues.length} landed · ${touched.length} other value(s) changed`);
  if (landed !== fieldValues.length || touched.length > 0 || unarchived.length > 0 || misplaced.length > 0) {
    throw new Error("self-check failed — nothing sent");
  }
} catch (cause) {
  mailbox.close();
  throw cause;
}

if (!apply) {
  console.log(`DRY RUN — would send ${fieldValues.length} value(s) from ${SLOT}. Add --apply to send.`);
} else {
  const sent = await mailbox.put(SLOT, payload);
  console.log(`sent ${fieldValues.length} value(s) from ${SLOT}: ${sent.line}`);
}
mailbox.close();
