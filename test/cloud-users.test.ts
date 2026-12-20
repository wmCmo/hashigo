import { createHash, createHmac } from "node:crypto";

import { describe, expect, it } from "vitest";

import { cookieUser, handleApp, otherUsers, type AppEnv } from "../cloud/app/src/app.js";
import { handle, payloadPrefix, type KvLike } from "../cloud/mailbox/src/mailbox.js";

// Roadmap 1/8 (2026-12-20): each user's devices sync only with each other. The
// owner's keys stay where they were, so his live data does not move.

const BASE = "https://hashigo.titan-zp4.workers.dev";
const OWNER_PASS = "ladder-kite-orbit-mango";
const AKI_PASS = "aki-river-stone-lamp";
const BEN_PASS = "ben-cloud-paper-fox";
const COOKIE_KEY = "cookie-key-for-tests";
const TOKEN = "bearer-for-tests";

const sha = (text: string): string => createHash("sha256").update(text).digest("hex");

function memoryKv(): KvLike & { readonly data: Map<string, { value: string; metadata?: unknown }> } {
  const data = new Map<string, { value: string; metadata?: unknown }>();
  return {
    data,
    async get(key) {
      return data.get(key)?.value ?? null;
    },
    async getWithMetadata(key) {
      const entry = data.get(key);
      return { value: entry?.value ?? null, metadata: entry?.metadata ?? null };
    },
    async put(key, value, options) {
      data.set(key, { value, metadata: options?.metadata });
    },
    async delete(key) {
      data.delete(key);
    },
    async list(options) {
      const keys = [...data.entries()]
        .filter(([name]) => name.startsWith(options?.prefix ?? ""))
        .map(([name, entry]) => ({ name, metadata: entry.metadata }));
      return { keys, list_complete: true };
    },
  };
}

/** The live layout as it is today: the owner's two devices, a delta, and a generated clip. */
function liveKv() {
  const kv = memoryKv();
  const meta = (body: string) => ({ bytes: body.length, updatedAt: "2026-12-19T00:00:00.000Z", sha: sha(body) });
  for (const [key, body] of [
    ["payload:laptop-abc123", '{"cards":["駆け引き"]}'],
    ["payload:phone-def456", '{"cards":["駆け引き","十人十色"]}'],
    ["payload:phone-def456~delta", '[{"delta":1,"mark":5,"reviews":[]}]'],
    ["gen:speech-abc", '{"kind":"speech","text":"駆け引き"}'],
  ] as const) {
    kv.data.set(key, { value: body, metadata: meta(body) });
  }
  return kv;
}

function env(kv = liveKv(), users: Record<string, string> | string | null = { aki: sha(AKI_PASS), ben: sha(BEN_PASS) }): AppEnv & { MAILBOX: ReturnType<typeof memoryKv> } {
  return {
    MAILBOX: kv,
    MAILBOX_TOKEN: TOKEN,
    ALLOWED_ORIGINS: "",
    SEED: {
      async get(key: string) {
        if (key !== "hashigo-app.db") return null;
        const data = new TextEncoder().encode("owner-seed");
        return { body: new Response(data as BodyInit).body as ReadableStream<Uint8Array>, size: data.length };
      },
      async head() {
        return null;
      },
    },
    ASSETS: { fetch: async () => new Response("<!doctype html><title>app</title>", { headers: { "Content-Type": "text/html" } }) },
    UNLOCK_HASH: sha(OWNER_PASS),
    COOKIE_KEY,
    ...(users === null ? {} : { USERS: typeof users === "string" ? users : JSON.stringify(users) }),
  };
}

async function unlock(e: AppEnv, passphrase: string): Promise<string> {
  const response = await handleApp(new Request(`${BASE}/unlock`, { method: "POST", body: new URLSearchParams({ passphrase }) }), e);
  expect(response.status, passphrase).toBe(303);
  return (response.headers.get("Set-Cookie") ?? "").split(";")[0] as string;
}

function call(e: AppEnv, cookie: string, method: string, path: string, body?: string): Promise<Response> {
  return handleApp(
    new Request(`${BASE}${path}`, {
      method,
      headers: { Cookie: cookie, Accept: "application/json", ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
      ...(body === undefined ? {} : { body }),
    }),
    e,
  );
}

async function peers(e: AppEnv, cookie: string): Promise<string[]> {
  const response = await call(e, cookie, "GET", "/sync/");
  expect(response.status).toBe(200);
  return ((await response.json()) as { peers: { deviceId: string }[] }).peers.map((peer) => peer.deviceId).sort();
}

describe("each user's devices sync only with each other", () => {
  it("two users never see each other's devices, payloads or deltas", async () => {
    const e = env();
    const aki = await unlock(e, AKI_PASS);
    const ben = await unlock(e, BEN_PASS);
    expect((await call(e, aki, "PUT", "/sync/aki-phone-111", '{"cards":["aki"]}')).status).toBe(200);
    expect((await call(e, aki, "POST", "/sync/aki-phone-111/delta", '{"delta":1,"mark":1,"reviews":[]}')).status).toBe(200);
    expect((await call(e, ben, "PUT", "/sync/ben-phone-222", '{"cards":["ben"]}')).status).toBe(200);

    expect(await peers(e, aki)).toEqual(["aki-phone-111"]);
    expect(await peers(e, ben)).toEqual(["ben-phone-222"]);
    expect((await call(e, ben, "GET", "/sync/aki-phone-111")).status).toBe(404);
    expect(await (await call(e, ben, "GET", "/sync/aki-phone-111/delta")).text()).toBe("[]");
    // Even the owner's device ids are 404 to them.
    expect((await call(e, aki, "GET", "/sync/laptop-abc123")).status).toBe(404);
  });

  it("the same device id under two users is two different payloads", async () => {
    const e = env();
    const aki = await unlock(e, AKI_PASS);
    const ben = await unlock(e, BEN_PASS);
    await call(e, aki, "PUT", "/sync/shared-name-1", '{"who":"aki"}');
    await call(e, ben, "PUT", "/sync/shared-name-1", '{"who":"ben"}');
    expect(await (await call(e, aki, "GET", "/sync/shared-name-1")).json()).toEqual({ who: "aki" });
    expect(await (await call(e, ben, "GET", "/sync/shared-name-1")).json()).toEqual({ who: "ben" });
  });

  it("another user's keys live under user:<id>:, out of reach of the owner's payload: listing", async () => {
    const e = env();
    const aki = await unlock(e, AKI_PASS);
    await call(e, aki, "PUT", "/sync/aki-phone-111", '{"cards":["aki"]}');
    expect(e.MAILBOX.data.has("user:aki:payload:aki-phone-111")).toBe(true);
    expect([...e.MAILBOX.data.keys()].filter((key) => key.startsWith("payload:")).sort()).toEqual([
      "payload:laptop-abc123",
      "payload:phone-def456",
      "payload:phone-def456~delta",
    ]);
    expect(payloadPrefix("owner")).toBe("payload:");
    expect(() => payloadPrefix("../x")).toThrow();
  });

  it("another user gets no seed and no generation cache listing, but can generate", async () => {
    const e = env();
    const aki = await unlock(e, AKI_PASS);
    expect((await call(e, aki, "GET", "/hashigo-app.db")).status).toBe(403);
    expect((await call(e, aki, "GET", "/generated/")).status).toBe(403);
    expect((await call(e, aki, "GET", "/generated/speech-abc")).status).toBe(403);
    // /generate/ itself is reached (it answers 400 for a bad body, not 403).
    expect((await call(e, aki, "POST", "/generate/", "{}")).status).toBe(400);
  });
});

describe("the owner's live data is untouched and still his", () => {
  it("an old-shape cookie (before users) still unlocks, as the owner, and sees his devices", async () => {
    const e = env();
    const expires = String(Date.now() + 1000 * 60 * 60);
    const legacy = `hashigo_unlock=${expires}.${createHmac("sha256", COOKIE_KEY).update(expires).digest("hex")}`;
    expect(await cookieUser(new Request(BASE, { headers: { Cookie: legacy } }), e)).toBe("owner");
    expect(await peers(e, legacy)).toEqual(["laptop-abc123", "phone-def456"]);
    expect(await (await call(e, legacy, "GET", "/hashigo-app.db")).text()).toBe("owner-seed");
  });

  it("his passphrase still unlocks his devices, deltas, seed and generation cache", async () => {
    const e = env();
    const before = new Map(e.MAILBOX.data);
    const zach = await unlock(e, OWNER_PASS);
    expect(await peers(e, zach)).toEqual(["laptop-abc123", "phone-def456"]);
    expect(await (await call(e, zach, "GET", "/sync/phone-def456")).json()).toEqual({ cards: ["駆け引き", "十人十色"] });
    expect(await (await call(e, zach, "GET", "/sync/phone-def456/delta")).json()).toEqual([{ delta: 1, mark: 5, reviews: [] }]);
    expect(await (await call(e, zach, "GET", "/generated/")).json()).toEqual({ keys: ["speech-abc"] });
    expect(await (await call(e, zach, "GET", "/hashigo-app.db")).text()).toBe("owner-seed");
    // Reading changed nothing.
    expect(new Map(e.MAILBOX.data)).toEqual(before);
  });

  it("other users' syncing leaves every one of his keys byte-for-byte as it was", async () => {
    const e = env();
    const before = [...e.MAILBOX.data.entries()];
    const aki = await unlock(e, AKI_PASS);
    await call(e, aki, "PUT", "/sync/phone-def456", '{"cards":["aki"]}');
    await call(e, aki, "POST", "/sync/phone-def456/delta", '{"delta":1,"mark":9,"reviews":[]}');
    for (const [key, entry] of before) expect(e.MAILBOX.data.get(key), key).toEqual(entry);
  });

  it("the bearer token (his scripts) is always the owner, whoever the app thinks is asking", async () => {
    const e = env();
    const response = await handle(
      new Request("https://hashigo-mailbox.example.workers.dev/sync/", { headers: { Authorization: `Bearer ${TOKEN}` } }),
      e,
      false,
      "aki",
    );
    const listed = ((await response.json()) as { peers: { deviceId: string }[] }).peers.map((peer) => peer.deviceId).sort();
    expect(listed).toEqual(["laptop-abc123", "phone-def456"]);
  });

  it("with no USERS secret, nothing changes: only his passphrase works", async () => {
    const e = env(liveKv(), null);
    expect(otherUsers(e).size).toBe(0);
    await unlock(e, OWNER_PASS);
    const wrong = await handleApp(new Request(`${BASE}/unlock`, { method: "POST", body: new URLSearchParams({ passphrase: AKI_PASS }) }), e);
    expect(wrong.status).toBe(401);
  });
});

describe("the USERS secret and the cookie", () => {
  it("removing a user from USERS locks out their cookie at once", async () => {
    const e = env();
    const aki = await unlock(e, AKI_PASS);
    expect(await cookieUser(new Request(BASE, { headers: { Cookie: aki } }), e)).toBe("aki");
    const without = env(e.MAILBOX, { ben: sha(BEN_PASS) });
    expect(await cookieUser(new Request(BASE, { headers: { Cookie: aki } }), without)).toBeNull();
  });

  it("a cookie cannot be renamed to another user, or to the owner", async () => {
    const e = env();
    const aki = await unlock(e, AKI_PASS);
    for (const forged of [aki.replace("=aki.", "=ben."), aki.replace("=aki.", "=owner."), aki.replace("=aki.", "=")]) {
      expect(await cookieUser(new Request(BASE, { headers: { Cookie: forged } }), e), forged).toBeNull();
    }
  });

  it("a malformed USERS secret, a bad id or a bad hash is ignored, never an error", async () => {
    expect(otherUsers(env(liveKv(), "not json")).size).toBe(0);
    expect(otherUsers(env(liveKv(), "[1,2]")).size).toBe(0);
    const mixed = otherUsers(env(liveKv(), { owner: sha("x"), "Bad.Id": sha("y"), ok: "nothex", aki: sha(AKI_PASS) }));
    expect([...mixed.keys()]).toEqual(["aki"]);
  });
});

describe("/whoami tells the app whether to start empty (decision 83)", () => {
  it("says owner for him, not for anyone else, and nothing without a cookie", async () => {
    const e = env();
    expect(await (await call(e, await unlock(e, OWNER_PASS), "GET", "/whoami")).json()).toEqual({ user: "owner", owner: true });
    expect(await (await call(e, await unlock(e, AKI_PASS), "GET", "/whoami")).json()).toEqual({ user: "aki", owner: false });
    expect((await handleApp(new Request(`${BASE}/whoami`), e)).status).toBe(401);
  });
});
