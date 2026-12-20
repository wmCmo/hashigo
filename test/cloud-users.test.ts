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

describe("Google sign-in (decision 84)", () => {
  const CLIENT = "client-123.apps.googleusercontent.com";
  const googleEnv = (users?: Record<string, string>) => ({
    ...env(),
    GOOGLE_CLIENT_ID: CLIENT,
    GOOGLE_CLIENT_SECRET: "secret-xyz",
    ...(users === undefined ? {} : { GOOGLE_USERS: JSON.stringify(users) }),
  });
  const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const idToken = (claims: Record<string, unknown>) => `${b64({ alg: "RS256" })}.${b64(claims)}.sig`;
  const good = (email: string) => ({
    iss: "https://accounts.google.com",
    aud: CLIENT,
    exp: Math.floor(Date.now() / 1000) + 3600,
    email,
    email_verified: true,
  });

  async function start(e: AppEnv): Promise<{ state: string; cookie: string }> {
    const response = await handleApp(new Request(`${BASE}/auth/google`), e);
    expect(response.status).toBe(303);
    const target = new URL(response.headers.get("Location") ?? "");
    expect(target.origin).toBe("https://accounts.google.com");
    expect(target.searchParams.get("redirect_uri")).toBe(`${BASE}/auth/google/callback`);
    expect(target.searchParams.get("client_id")).toBe(CLIENT);
    const state = target.searchParams.get("state") ?? "";
    return { state, cookie: (response.headers.get("Set-Cookie") ?? "").split(";")[0] as string };
  }

  async function finish(e: AppEnv, claims: Record<string, unknown>, tamper?: { state?: string }) {
    const { state, cookie } = await start(e);
    const seen: { body?: string } = {};
    const fetcher = (async (_url: unknown, init?: RequestInit) => {
      seen.body = String(init?.body);
      return new Response(JSON.stringify({ id_token: idToken(claims) }), { headers: { "Content-Type": "application/json" } });
    }) as typeof fetch;
    const response = await handleApp(
      new Request(`${BASE}/auth/google/callback?code=abc&state=${tamper?.state ?? state}`, { headers: { Cookie: cookie } }),
      e,
      fetcher,
    );
    return { response, seen };
  }

  const sessionCookie = (response: Response): string | undefined =>
    response.headers
      .getSetCookie()
      .find((c) => c.startsWith("hashigo_unlock=") && !c.startsWith("hashigo_unlock=;"))
      ?.split(";")[0];

  it("the sign-in page offers Google only when it is configured", async () => {
    expect(await (await handleApp(new Request(`${BASE}/unlock`), env())).text()).not.toMatch(/continue with Google/);
    expect(await (await handleApp(new Request(`${BASE}/unlock`), googleEnv())).text()).toMatch(/continue with Google/);
  });

  it("a mapped email signs in as its user — his as the owner", async () => {
    const e = googleEnv({ "Zach@Example.com": "owner" });
    const { response } = await finish(e, good("zach@example.com"));
    expect(response.headers.get("Location")).toBe("/");
    const cookie = sessionCookie(response) as string;
    expect(await cookieUser(new Request(BASE, { headers: { Cookie: cookie } }), e)).toBe("owner");
    expect(await (await call(e, cookie, "GET", "/whoami")).json()).toMatchObject({ user: "owner", owner: true, email: "zach@example.com" });
  });

  it("any other verified email gets its own user, which starts empty and sees nobody else", async () => {
    const e = googleEnv();
    const { response } = await finish(e, good("friend@gmail.com"));
    const cookie = sessionCookie(response) as string;
    const who = (await (await call(e, cookie, "GET", "/whoami")).json()) as { user: string; owner: boolean };
    expect(who.owner).toBe(false);
    expect(who.user).toMatch(/^g-[0-9a-f]{16}$/);
    expect(await peers(e, cookie)).toEqual([]);
  });

  it("refuses a wrong state, a wrong audience, an expired token and an unverified email", async () => {
    const e = googleEnv();
    for (const [claims, tamper] of [
      [good("a@gmail.com"), { state: "forged" }],
      [{ ...good("a@gmail.com"), aud: "someone-else" }, undefined],
      [{ ...good("a@gmail.com"), exp: 1 }, undefined],
      [{ ...good("a@gmail.com"), email_verified: false }, undefined],
      [{ ...good("a@gmail.com"), iss: "https://evil.example" }, undefined],
    ] as const) {
      const { response } = await finish(e, claims, tamper);
      expect(response.headers.get("Location")).toMatch(/^\/unlock\?error=/);
      expect(sessionCookie(response)).toBeUndefined();
    }
  });

  it("the token exchange sends the secret to Google with the same redirect", async () => {
    const { seen } = await finish(googleEnv(), good("a@gmail.com"));
    const sent = new URLSearchParams(seen.body);
    expect(sent.get("client_secret")).toBe("secret-xyz");
    expect(sent.get("redirect_uri")).toBe(`${BASE}/auth/google/callback`);
  });

  it("sign out clears the cookie", async () => {
    const response = await handleApp(new Request(`${BASE}/auth/signout`, { method: "POST" }), env());
    expect(response.status).toBe(303);
    expect(response.headers.get("Set-Cookie")).toMatch(/^hashigo_unlock=; .*Max-Age=0/);
  });
});

describe("delete my account (decision 89)", () => {
  const erase = (e: AppEnv, cookie: string, body = '{"confirm":"delete"}') => call(e, cookie, "POST", "/account/delete", body);

  it("removes every key of that user, and only theirs, and clears the cookie", async () => {
    const e = env();
    const aki = await unlock(e, AKI_PASS);
    const ben = await unlock(e, BEN_PASS);
    await call(e, aki, "PUT", "/sync/aki-phone-111", '{"cards":["aki"]}');
    await call(e, aki, "POST", "/sync/aki-phone-111/delta", '{"delta":1,"mark":1,"reviews":[]}');
    await call(e, ben, "PUT", "/sync/ben-phone-222", '{"cards":["ben"]}');
    e.MAILBOX.data.set("account:aki", { value: '{"email":"aki@example.com"}' });
    e.MAILBOX.data.set("quota:aki:2026-12-20", { value: "3" });
    e.MAILBOX.data.set("quota:ben:2026-12-20", { value: "4" });
    const before = [...e.MAILBOX.data.keys()].filter((k) => !k.includes("aki")).sort();

    const response = await erase(e, aki);
    expect(response.status).toBe(200);
    expect(response.headers.get("Set-Cookie")).toMatch(/Max-Age=0/);
    const after = [...e.MAILBOX.data.keys()];
    expect(after.filter((k) => k.includes("aki") && !k.startsWith("deleted:"))).toEqual([]);
    expect(after.filter((k) => !k.includes("aki")).sort()).toEqual(before);
    expect(await peers(e, ben)).toEqual(["ben-phone-222"]);
  });

  it("refuses the user's other signed-in devices afterwards, so they can't upload it all again", async () => {
    const e = env();
    const phone = await unlock(e, AKI_PASS);
    const laptop = await unlock(e, AKI_PASS);
    await erase(e, phone);
    expect((await call(e, laptop, "PUT", "/sync/aki-laptop-333", '{"cards":["back"]}')).status).toBe(401);
    expect([...e.MAILBOX.data.keys()].filter((k) => k.startsWith("user:aki:"))).toEqual([]);
  });

  it("a fresh sign-in later starts a new, empty account", async () => {
    const e = env();
    await erase(e, await unlock(e, AKI_PASS));
    await new Promise((resolve) => setTimeout(resolve, 5));
    const again = await unlock(e, AKI_PASS);
    expect(await peers(e, again)).toEqual([]);
  });

  it("is never available to the owner, and needs the JSON confirmation", async () => {
    const e = env();
    const owner = await unlock(e, OWNER_PASS);
    expect((await erase(e, owner)).status).toBe(403);
    expect(e.MAILBOX.data.has("payload:laptop-abc123")).toBe(true);
    const aki = await unlock(e, AKI_PASS);
    expect((await erase(e, aki, '{"confirm":true}')).status).toBe(400);
    const form = await handleApp(
      new Request(`${BASE}/account/delete`, {
        method: "POST",
        headers: { Cookie: aki, "Content-Type": "application/x-www-form-urlencoded" },
        body: "confirm=delete",
      }),
      e,
    );
    expect(form.status).toBe(400);
    expect(await peers(e, aki)).toEqual([]);
  });
});

describe("privacy and terms (decision 89)", () => {
  const text = (html: string) =>
    html.replace(/<style>[\s\S]*?<\/style>/, "").replace(/<\/?(?:a|strong)\b[^>]*>/g, "").replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/\s+/g, " ");

  it("are open without signing in, and carry every line of the approved text", async () => {
    const { PRIVACY_MD, TERMS_MD } = await import("../cloud/app/src/legal.js");
    for (const [path, md, title] of [["/privacy", PRIVACY_MD, "Privacy policy"], ["/terms", TERMS_MD, "Terms of use"]] as const) {
      const response = await handleApp(new Request(`${BASE}${path}`, { headers: { Accept: "text/html" } }), env());
      expect(response.status, path).toBe(200);
      const html = await response.text();
      expect(html).toContain(`<h1>${title}</h1>`);
      expect(html).not.toMatch(/###|\*\*/);
      const page = text(html);
      for (const line of md.split("\n")) {
        for (const piece of line.replace(/^### |^- /, "").replace(/\*\*/g, "").split("|").map((p) => p.trim()).filter(Boolean)) {
          expect(page, `${path}: ${piece}`).toContain(piece);
        }
      }
    }
  });

  it("render the data table with its header, and the contact address as a mail link", async () => {
    const html = await (await handleApp(new Request(`${BASE}/privacy`), env())).text();
    expect(html).toContain('<th scope="col">Where it is kept</th>');
    expect((html.match(/<tr>/g) ?? []).length).toBe(5);
    expect(html).toContain('<a href="mailto:titan.zp4@gmail.com">titan.zp4@gmail.com</a>');
  });
});
