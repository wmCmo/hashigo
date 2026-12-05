// THE ONE WAY A SCRIPT READS AND WRITES THE LIVE DATA — decision 79, batch C.
//
// Seven scripts each had their own copy of this, and they disagreed on what "the current
// state" is: some merged only the freshest device, some added their own slot, one added
// every slot and every delta. The same bug was fixed twice (b86f712 for sync-set, 3cf047e for
// ojad-fill: a card made minutes ago is in no device's payload yet). Here it is once: every
// slot's base AND its deltas, devices and tools alike, merged in the order listed.
import { copyFileSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";

import { openDatabase, type Db } from "../../src/db/index.js";
import { deltaPayload, mergeSync, type SyncDelta, type SyncPayload } from "../../src/sync/index.js";

export interface Mailbox {
  readonly base: string;
  readonly headers: Readonly<Record<string, string>>;
  /** Every slot's base payload (devices and tools), then every delta, in merge order. */
  readonly payloads: readonly SyncPayload[];
  /** The newest real device payload (`dev-` + 12 hex): the shape new payloads copy. */
  readonly freshest: SyncPayload;
  /** A slot's own base payload, as last sent (null if it never sent). */
  slot(id: string): SyncPayload | null;
  /** A scratch copy of the seed with every payload merged: the live state, as a device sees it. */
  state(name?: string): Db;
  /** Send a slot's payload. Returns the server's reply line. */
  put(id: string, payload: SyncPayload): Promise<{ ok: boolean; line: string }>;
  close(): void;
}

const DEVICE = /^dev-[0-9a-f]{12}$/;

function decode(bytes: Buffer): string {
  const raw = bytes[0] === 0x1f && bytes[1] === 0x8b ? gunzipSync(bytes) : bytes;
  return raw.toString("utf8");
}

/**
 * Reads the whole mailbox. `exclude` leaves one slot out of `payloads` and `state()` — a
 * script that rebuilds its own slot from scratch reads everything except what it last sent.
 */
export async function openMailbox(options: { readonly exclude?: string } = {}): Promise<Mailbox> {
  if (existsSync(".env")) process.loadEnvFile(".env");
  const base = (process.env["VITE_MAILBOX_URL"] ?? "").replace(/\/+$/, "");
  const token = process.env["VITE_MAILBOX_TOKEN"] ?? "";
  if (base === "" || token === "") throw new Error("VITE_MAILBOX_URL and VITE_MAILBOX_TOKEN must be in .env");
  const headers = { Authorization: `Bearer ${token}`, "User-Agent": "hashigo-scripts/1.0" };

  const fetchBytes = async (path: string): Promise<Buffer | null> => {
    const response = await fetch(`${base}${path}`, { headers });
    return response.ok ? Buffer.from(await response.arrayBuffer()) : null;
  };

  const listing = (await (await fetch(`${base}/sync/`, { headers })).json()) as { peers: { deviceId: string }[] };
  const bases = new Map<string, SyncPayload>();
  const deltas: SyncPayload[] = [];
  let freshest: SyncPayload | null = null;
  for (const { deviceId } of listing.peers) {
    const bytes = await fetchBytes(`/sync/${encodeURIComponent(deviceId)}`);
    if (bytes === null) continue;
    const payload = JSON.parse(decode(bytes)) as SyncPayload;
    bases.set(deviceId, payload);
    if (DEVICE.test(deviceId) && (freshest === null || payload.archive.createdAt > freshest.archive.createdAt)) {
      freshest = payload;
    }
    if (deviceId === options.exclude) continue;
    const delta = await fetchBytes(`/sync/${encodeURIComponent(deviceId)}/delta`);
    const text = delta === null ? "" : decode(delta).trim();
    if (text.startsWith("[")) {
      for (const entry of JSON.parse(text) as SyncDelta[]) deltas.push(deltaPayload(entry, new Date().toISOString()));
    }
  }
  if (freshest === null) throw new Error("no device payload in the mailbox");
  const payloads = [
    ...[...bases].filter(([id]) => id !== options.exclude).map(([, payload]) => payload),
    ...deltas,
  ];

  const scratch = mkdtempSync(join(tmpdir(), "hashigo-mailbox-"));
  const opened: Db[] = [];
  return {
    base,
    headers,
    payloads,
    freshest,
    slot: (id) => bases.get(id) ?? null,
    state(name = `state-${opened.length}.db`) {
      const file = join(scratch, name);
      copyFileSync("build/hashigo.db", file);
      const db = openDatabase(file, { applySchema: false });
      for (const payload of payloads) mergeSync(db, payload);
      opened.push(db);
      return db;
    },
    async put(id, payload) {
      const response = await fetch(`${base}/sync/${encodeURIComponent(id)}`, {
        method: "PUT",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      return { ok: response.ok, line: `${response.status} ${await response.text()}` };
    },
    close() {
      for (const db of opened) {
        try {
          db.close();
        } catch {
          // already closed by its owner
        }
      }
      rmSync(scratch, { recursive: true, force: true });
    },
  };
}

/**
 * THE ONE CARRY-FORWARD RULE. A slot re-sends what it sent before, so a device that missed one
 * send still gets it — EXCEPT a value a device has since changed: re-sending the old one would
 * either lose (older clock) or, worse, fail the self-check and block every later send (the
 * 殉職 failure, 701d731). The comparison is made AFTER merging this slot's own last send, so
 * the merge's clocks decide: a value dropped is one a device changed LATER. Comparing against
 * the devices alone dropped our own sends they had not pulled yet (2026-12-05: 21 re-marked
 * OJAD lines would have stopped travelling). `state` is a scratch database; it is modified.
 */
export function carriedValues(
  previous: SyncPayload | null,
  state: Db,
): Map<string, { cardId: string; fieldId: string; value: string }> {
  if (previous !== null) mergeSync(state, previous);
  const held = state.prepare("SELECT value FROM card_field_values WHERE card_id = ? AND field_id = ?");
  const out = new Map<string, { cardId: string; fieldId: string; value: string }>();
  for (const v of previous?.archive.fieldValues ?? []) {
    const now = (held.get(v.cardId, v.fieldId) as { value: string } | undefined)?.value;
    if (now !== undefined && now.trim() !== "" && now !== v.value) continue;
    out.set(`${v.cardId}|${v.fieldId}`, v);
  }
  return out;
}
