import { GEN_PREFIX, generate, parse, type GenerateEnv } from "./generate.js";

export interface KvLike {
  get(key: string, type: "text"): Promise<string | null>;
  getWithMetadata(key: string, type: "text"): Promise<{ value: string | null; metadata: unknown }>;
  put(key: string, value: string, options?: { metadata?: unknown; expirationTtl?: number }): Promise<void>;
  delete(key: string): Promise<void>;
  list(options?: { prefix?: string; cursor?: string }): Promise<{
    keys: { name: string; metadata?: unknown }[];
    list_complete: boolean;
    cursor?: string;
  }>;
}

export interface Env extends GenerateEnv {
  readonly MAILBOX: KvLike;
  readonly MAILBOX_TOKEN: string;
  readonly ALLOWED_ORIGINS: string;
  /** A friend's uncached generations per Tokyo day (decision 86); unset = 100. */
  readonly FRIEND_DAILY_GENERATIONS?: string;
  /** All friends' uncached generations together per Tokyo day (decision 88); unset = 1000. */
  readonly FRIENDS_DAILY_GENERATIONS?: string;
}

const SYNC_ID = /^[a-z0-9][a-z0-9-]{5,63}$/;

const MAX_BYTES = 24 * 1024 * 1024;

/**
 * Whose sync this is. Every device of one user merges every other device of that
 * user, so the payload keys are scoped by user (roadmap 1/8, 2026-12-20). The
 * owner's keys stay where they have always been — `payload:<device>` — so his
 * live data is never moved; anyone else's live under `user:<id>:payload:`, which
 * a `payload:` listing can never reach, and the other way round.
 */
export const OWNER = "owner";

export const USER_ID = /^[a-z][a-z0-9-]{1,31}$/;

export function payloadPrefix(user: string): string {
  if (user === OWNER) return "payload:";
  if (!USER_ID.test(user)) throw new Error(`not a user id: ${user}`);
  return `user:${user}:payload:`;
}

const DELTA_SUFFIX = "~delta";

const MAX_DELTA_BYTES = 512 * 1024;

interface DeltaEntry {
  readonly mark: number;
}

function isDeltaEntry(value: unknown): value is DeltaEntry & { delta: 1 } {
  return (
    value !== null &&
    typeof value === "object" &&
    (value as { delta?: unknown }).delta === 1 &&
    typeof (value as { mark?: unknown }).mark === "number" &&
    Array.isArray((value as { reviews?: unknown }).reviews)
  );
}

async function readDeltas(env: Env, prefix: string, id: string): Promise<unknown[]> {
  const body = await env.MAILBOX.get(`${prefix}${id}${DELTA_SUFFIX}`, "text");
  if (body === null) return [];
  try {
    const parsed: unknown = JSON.parse(body);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function writeDeltas(env: Env, prefix: string, id: string, entries: readonly unknown[]): Promise<PayloadMeta | null> {
  const key = `${prefix}${id}${DELTA_SUFFIX}`;
  if (entries.length === 0) {
    await env.MAILBOX.delete(key);
    return null;
  }
  const body = JSON.stringify(entries);
  const meta: PayloadMeta = {
    bytes: new TextEncoder().encode(body).length,
    updatedAt: new Date().toISOString(),
    sha: await sha256Hex(body),
  };
  await env.MAILBOX.put(key, body, { metadata: meta });
  return meta;
}

interface PayloadMeta {
  readonly bytes: number;
  readonly updatedAt: string;
  readonly sha?: string;
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function requestText(request: Request): Promise<string> {
  if ((request.headers.get("X-Payload-Encoding") ?? "").toLowerCase() !== "gzip") return request.text();
  if (request.body === null) return "";
  const plain = request.body.pipeThrough(new DecompressionStream("gzip"));
  return new Response(plain).text();
}

function corsHeaders(request: Request, env: Env): Record<string, string> {
  const origin = request.headers.get("Origin") ?? "";
  const allowed = env.ALLOWED_ORIGINS.split(",").map((entry) => entry.trim());
  if (!allowed.includes(origin)) return {};
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, PUT, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, Content-Type, X-Payload-Encoding, X-Covers-Mark",
    "Access-Control-Expose-Headers": "X-Payload-Sha",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}

function json(status: number, body: unknown, cors: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...cors,
    },
  });
}

function sameSecret(a: string, b: string): boolean {
  const left = new TextEncoder().encode(a);
  const right = new TextEncoder().encode(b);
  let diff = left.length ^ right.length;
  for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
    diff |= (left[index] ?? 0) ^ (right[index] ?? 0);
  }
  return diff === 0;
}

function authorised(request: Request, env: Env): boolean {
  const header = request.headers.get("Authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice("Bearer ".length) : "";
  return env.MAILBOX_TOKEN !== "" && token !== "" && sameSecret(token, env.MAILBOX_TOKEN);
}

interface PeerListing {
  deviceId: string;
  bytes: number;
  updatedAt: string;
  sha?: string;
  noPayload?: true;
  delta?: { bytes: number; updatedAt: string; sha?: string };
}

async function listPeers(env: Env, prefix: string): Promise<PeerListing[]> {
  const peers = new Map<string, PeerListing>();
  const entry = (id: string): PeerListing => {
    let peer = peers.get(id);
    if (peer === undefined) {
      peer = { deviceId: id, bytes: 0, updatedAt: new Date(0).toISOString(), noPayload: true };
      peers.set(id, peer);
    }
    return peer;
  };
  let cursor: string | undefined;
  do {
    const page = await env.MAILBOX.list({ prefix, ...(cursor === undefined ? {} : { cursor }) });
    for (const key of page.keys) {
      const meta = (key.metadata ?? {}) as Partial<PayloadMeta>;
      const name = key.name.slice(prefix.length);
      const bytes = typeof meta.bytes === "number" ? meta.bytes : 0;
      const updatedAt = typeof meta.updatedAt === "string" ? meta.updatedAt : new Date(0).toISOString();
      if (name.endsWith(DELTA_SUFFIX)) {
        entry(name.slice(0, -DELTA_SUFFIX.length)).delta = {
          bytes,
          updatedAt,
          ...(typeof meta.sha === "string" ? { sha: meta.sha } : {}),
        };
        continue;
      }
      const peer = entry(name);
      delete peer.noPayload;
      peer.bytes = bytes;
      peer.updatedAt = updatedAt;
      if (typeof meta.sha === "string") peer.sha = meta.sha;
    }
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor !== undefined);
  return [...peers.values()];
}

/**
 * A FRIEND'S DAILY CAP ON PAID GENERATION — decision 86. Zach, 2026-12-20: *"they
 * could use sonnet too, but let's set a limit anyway lol"*. Each user other than
 * the owner may make `FRIEND_DAILY_GENERATIONS` (default 100) uncached
 * generations a Tokyo day; cache hits are free and never counted. KV is eventually
 * consistent, so a burst from two devices at once can overshoot by a few: a cap
 * on a bill, not an exact meter.
 */
export const FRIEND_DAILY_DEFAULT = 100;
const QUOTA_PREFIX = "quota:";

export function tokyoDay(now: Date): string {
  return new Date(now.getTime() + 9 * 3_600_000).toISOString().slice(0, 10);
}

/**
 * AND A CEILING OVER ALL FRIENDS TOGETHER — decision 88. Per-user caps don't bound
 * the bill when one person signs up with ten Google accounts, or a bug loops; this
 * does. `FRIENDS_DAILY_GENERATIONS`, default 1000 a Tokyo day. The owner is never
 * counted. Its key has no `:` before the day that a user id could forge.
 */
export const FRIENDS_DAILY_DEFAULT = 1000;
const ALL_FRIENDS_PREFIX = "quota-all:";

function limitFrom(raw: string | undefined, fallback: number): number {
  const parsed = raw === undefined ? NaN : Number(raw);
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : fallback;
}

export async function spendOne(env: Env, user: string, now = new Date()): Promise<boolean> {
  const day = tokyoDay(now);
  const mine = `${QUOTA_PREFIX}${user}:${day}`;
  const everyone = `${ALL_FRIENDS_PREFIX}${day}`;
  const [usedMine, usedAll] = await Promise.all([
    env.MAILBOX.get(mine, "text").then((v) => Number(v ?? "0") || 0),
    env.MAILBOX.get(everyone, "text").then((v) => Number(v ?? "0") || 0),
  ]);
  if (usedMine >= limitFrom(env.FRIEND_DAILY_GENERATIONS, FRIEND_DAILY_DEFAULT)) return false;
  if (usedAll >= limitFrom(env.FRIENDS_DAILY_GENERATIONS, FRIENDS_DAILY_DEFAULT)) return false;
  await Promise.all([
    env.MAILBOX.put(mine, String(usedMine + 1), { expirationTtl: 2 * 86_400 }),
    env.MAILBOX.put(everyone, String(usedAll + 1), { expirationTtl: 2 * 86_400 }),
  ]);
  return true;
}

/**
 * `user` is who the app Worker's cookie says is asking. A bearer-token caller
 * (Zach's scripts, the standalone mailbox Worker) is always the owner.
 */
export async function handle(request: Request, env: Env, preAuthorised = false, user = OWNER): Promise<Response> {
  const cors = corsHeaders(request, env);
  const url = new URL(request.url);

  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (url.pathname === "/" || url.pathname === "/ping") {
    return new Response("hashigo mailbox is up\n", {
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", ...cors },
    });
  }
  const known =
    url.pathname.startsWith("/sync/") ||
    url.pathname === "/generate/" ||
    url.pathname.startsWith("/generated/");
  if (!known) return json(404, { error: "not found" }, cors);
  if (!preAuthorised && !authorised(request, env)) return json(401, { error: "unauthorised" }, cors);
  if (!preAuthorised) user = OWNER;
  const prefix = payloadPrefix(user);

  if (url.pathname === "/generate/") {
    if (request.method.toUpperCase() !== "POST") return json(405, { error: "POST only" }, cors);
    const text = await request.text();
    if (text.length > 64 * 1024) return json(413, { error: "body too large" }, cors);
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch {
      return json(400, { error: "body is not JSON" }, cors);
    }
    const parsed = parse(raw);
    if (typeof parsed === "string") return json(400, { error: parsed }, cors);
    try {
      const [status, body] = await generate(parsed, env, user === OWNER ? {} : { spend: () => spendOne(env, user) });
      return json(status, body, cors);
    } catch (cause) {
      return json(502, { error: (cause as Error).message }, cors);
    }
  }

  // The generation cache is shared and content-addressed, so POST /generate/ is
  // open to every user. Listing and reading it back by key is not: the records
  // hold card words and sentences, and only the owner's scripts use it.
  if (url.pathname.startsWith("/generated/") && user !== OWNER) {
    return json(403, { error: "the generation cache is listed only for the owner" }, cors);
  }

  if (url.pathname === "/generated/") {
    const keys: string[] = [];
    let cursor: string | undefined;
    do {
      const page = await env.MAILBOX.list({ prefix: GEN_PREFIX, ...(cursor === undefined ? {} : { cursor }) });
      for (const key of page.keys) keys.push(key.name.slice(GEN_PREFIX.length));
      cursor = page.list_complete ? undefined : page.cursor;
    } while (cursor !== undefined);
    return json(200, { keys }, cors);
  }
  if (url.pathname.startsWith("/generated/")) {
    const id = decodeURIComponent(url.pathname.slice("/generated/".length));
    if (!/^[A-Za-z0-9:_-]{1,200}$/.test(id)) return json(400, { error: "bad key" }, cors);
    const body = await env.MAILBOX.get(`${GEN_PREFIX}${id}`, "text");
    if (body === null) return json(404, { error: "no such generation" }, cors);
    return new Response(body, {
      headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...cors },
    });
  }

  const rest = url.pathname.slice("/sync/".length);
  const method = request.method.toUpperCase();

  if (rest === "" && method === "GET") return json(200, { peers: await listPeers(env, prefix) }, cors);

  if (rest.endsWith("/delta")) {
    const id = rest.slice(0, -"/delta".length);
    if (!SYNC_ID.test(id)) {
      return json(400, { error: "device id must match ^[a-z0-9][a-z0-9-]{5,63}$" }, cors);
    }
    const key = `${prefix}${id}${DELTA_SUFFIX}`;
    if (method === "GET") {
      const { value: body, metadata } = await env.MAILBOX.getWithMetadata(key, "text");
      const sha = (metadata as Partial<PayloadMeta> | null)?.sha;
      return new Response(body ?? "[]", {
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store",
          ...(typeof sha === "string" ? { "X-Payload-Sha": sha } : {}),
          ...cors,
        },
      });
    }
    if (method === "POST") {
      if (Number(request.headers.get("Content-Length") ?? "0") > 64 * 1024) {
        return json(413, { error: "a delta is at most 64 KB — send the full payload" }, cors);
      }
      let incoming: unknown;
      try {
        incoming = JSON.parse(await requestText(request));
      } catch {
        return json(400, { error: "body is not JSON" }, cors);
      }
      if (!isDeltaEntry(incoming)) return json(400, { error: "body is not a sync delta" }, cors);
      const held = await readDeltas(env, prefix, id);
      const body = JSON.stringify(incoming);
      if (held.some((entry) => JSON.stringify(entry) === body)) {
        return json(200, { deviceId: id, entries: held.length, duplicate: true }, cors);
      }
      const next = [...held, incoming];
      if (new TextEncoder().encode(JSON.stringify(next)).length > MAX_DELTA_BYTES) {
        return json(413, { error: "deltas are full — send the full payload" }, cors);
      }
      const meta = await writeDeltas(env, prefix, id, next);
      return json(200, { deviceId: id, entries: next.length, sha: meta?.sha }, cors);
    }
    return json(405, { error: `${method} not allowed on a delta` }, cors);
  }

  if (!SYNC_ID.test(rest)) {
    return json(400, { error: "device id must match ^[a-z0-9][a-z0-9-]{5,63}$" }, cors);
  }

  if (method === "GET") {
    const { value: body, metadata } = await env.MAILBOX.getWithMetadata(`${prefix}${rest}`, "text");
    if (body === null) return json(404, { error: `no payload from ${rest}` }, cors);
    const sha = (metadata as Partial<PayloadMeta> | null)?.sha;
    return new Response(body, {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
        ...(typeof sha === "string" ? { "X-Payload-Sha": sha } : {}),
        ...cors,
      },
    });
  }

  if (method === "PUT" || method === "POST") {
    const declared = Number(request.headers.get("Content-Length") ?? "0");
    if (declared > MAX_BYTES) return json(413, { error: `payload over ${MAX_BYTES} bytes` }, cors);
    let body: string;
    try {
      body = await requestText(request);
    } catch {
      return json(400, { error: "body said gzip and did not decompress" }, cors);
    }
    const bytes = new TextEncoder().encode(body).length;
    if (bytes > MAX_BYTES) return json(413, { error: `payload over ${MAX_BYTES} bytes` }, cors);
    try {
      JSON.parse(body);
    } catch {
      return json(400, { error: "body is not JSON" }, cors);
    }
    const meta: PayloadMeta = { bytes, updatedAt: new Date().toISOString(), sha: await sha256Hex(body) };
    await env.MAILBOX.put(`${prefix}${rest}`, body, { metadata: meta });
    const covers = Number(request.headers.get("X-Covers-Mark") ?? "NaN");
    if (Number.isFinite(covers)) {
      const held = await readDeltas(env, prefix, rest);
      const kept = held.filter((entry) => !isDeltaEntry(entry) || entry.mark > covers);
      if (kept.length !== held.length) await writeDeltas(env, prefix, rest, kept);
    }
    return json(200, { deviceId: rest, bytes, sha: meta.sha }, cors);
  }

  return json(405, { error: `${method} not allowed on /sync/` }, cors);
}

export default {
  fetch: (request: Request, env: Env): Promise<Response> => handle(request, env),
};
