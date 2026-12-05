
import type { Db } from "../src/db/index.js";
import { exportSync, mergeSync, type SyncPayload } from "../src/sync/index.js";
import { openMailbox } from "./lib/mailbox.js";

// Change one exact piece of text in named templates, on every device, through the
// mailbox. Dry until --apply.
//
//   npx vite-node scripts/template-set.ts -- --template 単語 --template 漢字 \
//     --from 'brushColor="#FFFFFF"' --to 'brushColor="currentColor"' [--apply]
//
// Each template must contain --from exactly once, or nothing is sent.

const SLOT = "dev-template-set";
const args = process.argv.slice(2);
const apply = args.includes("--apply");
const all = (flag: string): string[] => args.flatMap((a, i) => (a === flag && args[i + 1] !== undefined ? [args[i + 1]!] : []));
const templates = all("--template");
const from = all("--from")[0];
const to = all("--to")[0];
// --voice <old> <new>: every speech field asking for <old> asks for <new> instead
// (2026-12-05: the templates still asked for Mochi's Nanami, decision 78).
const voiceSwaps = args.flatMap((a, i) => (a === "--voice" ? [{ from: args[i + 1] ?? "", to: args[i + 2] ?? "" }] : []));
const voiceSwap = voiceSwaps.length === 0 ? null : voiceSwaps;
if (voiceSwap === null && (templates.length === 0 || from === undefined || to === undefined)) {
  console.error("usage: template-set.ts -- --template <name|id> [--template …] --from <text> --to <text> [--apply]");
  console.error("   or: template-set.ts -- --voice <old voice> <new voice> [--apply]");
  process.exit(2);
}

// Every slot and delta (scripts/lib/mailbox.ts), this slot's last send included.
const mailbox = await openMailbox();
const { freshest } = mailbox;
console.log(`freshest payload: ${freshest.archive.createdAt}`);
const fresh = (file: string): Db => mailbox.state(file);

const db = fresh("hashigo.db");
try {
  const now = new Date().toISOString();
  const changed = new Map<string, string>();
  const fieldsChanged = new Map<string, string>();
  if (voiceSwap !== null) {
    const fields = db.prepare("SELECT template_id, id, name, options FROM template_fields WHERE type = 'speech'").all() as {
      template_id: string;
      id: string;
      name: string;
      options: string | null;
    }[];
    for (const f of fields) {
      const options = JSON.parse(f.options ?? "{}") as Record<string, unknown>;
      const swap = voiceSwap.find((v) => v.from === options["voice"]);
      if (swap === undefined) continue;
      const next = JSON.stringify({ ...options, voice: swap.to });
      db.prepare("UPDATE template_fields SET options = ?, updated_at = ? WHERE template_id = ? AND id = ?").run(next, now, f.template_id, f.id);
      fieldsChanged.set(`${f.template_id}|${f.id}`, next);
      const tpl = (db.prepare("SELECT name FROM templates WHERE id = ?").get(f.template_id) as { name: string }).name;
      console.log(`  ~ ${tpl}.${f.name}: ${swap.from} → ${swap.to}`);
    }
    if (fieldsChanged.size === 0) throw new Error("no speech field asks for those voices");
  }
  for (const key of voiceSwap === null ? templates : []) {
    const rows = db.prepare("SELECT id, name, content FROM templates WHERE id = ? OR name = ?").all(key, key) as {
      id: string;
      name: string;
      content: string;
    }[];
    if (rows.length !== 1) throw new Error(`template ${key} matches ${rows.length} templates`);
    const row = rows[0]!;
    const count = row.content.split(from!).length - 1;
    if (count !== 1) throw new Error(`${row.name}: contains the text ${count} time(s), not once — nothing sent`);
    const next = row.content.replace(from!, to!);
    db.prepare("UPDATE templates SET content = ?, updated_at = ? WHERE id = ?").run(next, now, row.id);
    changed.set(row.id, next);
    console.log(`  ~ ${row.name} (${row.id}): ${from} → ${to}`);
  }

  const out = exportSync(db, now);
  const rows = (out.archive.templates ?? []).filter((t) => changed.has(t.id));
  const fieldRows = out.archive.localFields.filter((f) => fieldsChanged.has(`${f.templateId}|${f.id}`));
  const payload: SyncPayload = {
    syncVersion: freshest.syncVersion,
    archive: {
      archiveVersion: out.archive.archiveVersion,
      schemaVersion: out.archive.schemaVersion,
      createdAt: now,
      reviews: [],
      trackState: [],
      localFields: fieldRows,
      localCards: [],
      templates: rows,
      fieldValues: [],
      settings: [],
      cardState: [],
      counts: { reviews: 0, trackState: 0, localFields: fieldRows.length, localCards: 0, templates: rows.length, fieldValues: 0, settings: 0, cardState: 0 },
    },
    cardFlags: [],
    deckFlags: [],
    retiredClips: [],
  };

  const check = fresh("check.db");
  try {
    const cardsBefore = (check.prepare("SELECT count(*) AS n FROM cards").get() as { n: number }).n;
    const others = (check.prepare("SELECT id, content FROM templates").all() as { id: string; content: string }[]).filter(
      (t) => !changed.has(t.id),
    );
    mergeSync(check, payload);
    const problems: string[] = [];
    for (const [id, content] of changed) {
      const got = (check.prepare("SELECT content FROM templates WHERE id = ?").get(id) as { content: string }).content;
      if (got !== content) problems.push(`${id}: the new body did not land`);
    }
    for (const t of others) {
      const got = (check.prepare("SELECT content FROM templates WHERE id = ?").get(t.id) as { content: string }).content;
      if (got !== t.content) problems.push(`${t.id}: another template changed`);
    }
    for (const [key, options] of fieldsChanged) {
      const [templateId, id] = key.split("|");
      const got = (check.prepare("SELECT options FROM template_fields WHERE template_id = ? AND id = ?").get(templateId, id) as { options: string }).options;
      if (got !== options) problems.push(`${key}: the new voice did not land`);
    }
    if (fieldsChanged.size > 0) console.log(`self-check: ${fieldsChanged.size} field(s) — ${problems.length === 0 ? "all landed" : "see below"}`);
    const cardsAfter = (check.prepare("SELECT count(*) AS n FROM cards").get() as { n: number }).n;
    if (cardsAfter !== cardsBefore) problems.push("the card count changed");
    console.log(`self-check: ${changed.size - problems.filter((p) => p.includes("did not land")).length} of ${changed.size} landed · other templates untouched: ${!problems.some((p) => p.includes("another"))}`);
    if (problems.length > 0) {
      for (const p of problems) console.error(`  ! ${p}`);
      throw new Error("self-check failed — nothing sent");
    }
  } finally {
    check.close();
  }

  if (!apply) {
    console.log(`DRY RUN — would send ${changed.size} template(s), ${fieldsChanged.size} field(s) from ${SLOT}. Add --apply to send.`);
  } else {
    const response = await mailbox.put(SLOT, payload);
    console.log(`sent ${changed.size} template(s), ${fieldsChanged.size} field(s) from ${SLOT}: ${response.line}`);
    if (!response.ok) process.exitCode = 1;
  }
} finally {
  mailbox.close();
}
