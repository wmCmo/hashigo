import { OWNER, USER_ID, handle as mailbox, type Env as MailboxEnv } from "../../mailbox/src/mailbox.js";
import { forwardToAccent, type AccentEnv } from "./accent.js";

interface R2ObjectBodyLike {
  readonly body: ReadableStream<Uint8Array>;
  readonly size: number;
}

interface R2UploadedPartLike {
  readonly partNumber: number;
  readonly etag: string;
}

interface R2MultipartUploadLike {
  readonly uploadId: string;
  uploadPart(partNumber: number, body: ReadableStream<Uint8Array> | ArrayBuffer): Promise<R2UploadedPartLike>;
  complete(parts: readonly R2UploadedPartLike[]): Promise<unknown>;
  abort(): Promise<void>;
}

interface R2Like {
  get(key: string): Promise<R2ObjectBodyLike | null>;
  head(key: string): Promise<{ readonly size: number } | null>;
  createMultipartUpload?(key: string): Promise<R2MultipartUploadLike>;
  resumeMultipartUpload?(key: string, uploadId: string): R2MultipartUploadLike;
  delete?(keys: string | string[]): Promise<void>;
}

interface AssetsLike {
  fetch(request: Request): Promise<Response>;
}

export interface AppEnv extends MailboxEnv, AccentEnv {
  readonly SEED: R2Like;
  readonly ASSETS: AssetsLike;
  readonly UNLOCK_HASH: string;
  readonly COOKIE_KEY: string;
  /**
   * Everyone but the owner (roadmap 1/8): a JSON object of user id → SHA-256 hex of
   * that user's passphrase, e.g. `{"aki":"9f86d0…"}`. A secret, optional; absent or
   * empty means the owner is the only user. Removing a user here locks out their
   * cookies at once. Accounts and sign-in (2/8) replace it.
   */
  readonly USERS?: string;
  /** Google sign-in (roadmap 2/8, decision 84). Both absent: no Google button. */
  readonly GOOGLE_CLIENT_ID?: string;
  readonly GOOGLE_CLIENT_SECRET?: string;
  /**
   * Optional JSON object of Google email → user id, e.g. `{"me@gmail.com":"owner"}`.
   * Any other verified email Google lets through (in Testing mode, only the test
   * users) gets a user id made from its hash, `g-<16 hex>`.
   */
  readonly GOOGLE_USERS?: string;
}

const COOKIE = "hashigo_unlock";
const COOKIE_DAYS = 400;
const SEED_NAME = /^\/(hashigo-app[a-z-]*\.(?:db|json))$/;

function hex(bytes: ArrayBuffer): string {
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function sha256(text: string): Promise<string> {
  return hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
}

async function hmac(key: string, message: string): Promise<string> {
  const imported = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(key),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return hex(await crypto.subtle.sign("HMAC", imported, new TextEncoder().encode(message)));
}

function sameText(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
    diff |= (a.charCodeAt(index) || 0) ^ (b.charCodeAt(index) || 0);
  }
  return diff === 0;
}

/** The users other than the owner, from the USERS secret. A malformed secret is no users, never an error page. */
export function otherUsers(env: AppEnv): Map<string, string> {
  const users = new Map<string, string>();
  if (env.USERS === undefined || env.USERS.trim() === "") return users;
  let parsed: unknown;
  try {
    parsed = JSON.parse(env.USERS);
  } catch {
    return users;
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return users;
  for (const [id, hash] of Object.entries(parsed as Record<string, unknown>)) {
    if (id === OWNER || !USER_ID.test(id)) continue;
    if (typeof hash !== "string" || !/^[0-9a-f]{64}$/.test(hash)) continue;
    users.set(id, hash);
  }
  return users;
}

/** Whose passphrase this is: the owner's, another user's, or nobody's (null). */
async function whosePassphrase(env: AppEnv, passphrase: string): Promise<string | null> {
  if (passphrase === "") return null;
  const hash = await sha256(passphrase);
  if (env.UNLOCK_HASH !== "" && sameText(hash, env.UNLOCK_HASH)) return OWNER;
  for (const [id, userHash] of otherUsers(env)) {
    if (sameText(hash, userHash)) return id;
  }
  return null;
}

/**
 * The cookie is `<user>.<expires>.<hmac of "user.expires">`. A cookie made before
 * users existed is `<expires>.<hmac of "expires">` and is the owner's — his
 * devices hold 400-day cookies of that shape and must not be asked again.
 */
export async function makeCookie(env: AppEnv, now = Date.now(), user = OWNER): Promise<string> {
  const expires = now + COOKIE_DAYS * 24 * 60 * 60 * 1000;
  const signed = `${user}.${expires}`;
  const value = `${signed}.${await hmac(env.COOKIE_KEY, signed)}`;
  return `${COOKIE}=${value}; Path=/; Max-Age=${COOKIE_DAYS * 24 * 60 * 60}; HttpOnly; Secure; SameSite=Lax`;
}

/** Who the request's cookie unlocks, or null when it unlocks nothing. */
export async function cookieUser(request: Request, env: AppEnv, now = Date.now()): Promise<string | null> {
  if (env.COOKIE_KEY === "" || env.UNLOCK_HASH === "") return null;
  const cookies = request.headers.get("Cookie") ?? "";
  const match = cookies.split(/;\s*/).find((part) => part.startsWith(`${COOKIE}=`));
  if (match === undefined) return null;
  const parts = match.slice(COOKIE.length + 1).split(".");
  let user: string;
  let expires: string | undefined;
  let signature: string | undefined;
  let signed: string;
  if (parts.length === 2) {
    [expires, signature] = parts;
    user = OWNER;
    signed = expires ?? "";
  } else if (parts.length === 3) {
    user = parts[0] as string;
    [, expires, signature] = parts;
    signed = `${user}.${expires ?? ""}`;
  } else {
    return null;
  }
  if (expires === undefined || signature === undefined) return null;
  if (!(Number(expires) > now)) return null;
  if (!sameText(signature, await hmac(env.COOKIE_KEY, signed))) return null;
  if (user !== OWNER && !otherUsers(env).has(user) && !googleKnows(env, user)) return null;
  if (user !== OWNER && (await deletedSince(env, user, Number(expires) - COOKIE_DAYS * DAY_MS))) return null;
  return user;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const DELETED_PREFIX = "deleted:";

/** A cookie made before its account was deleted opens nothing (decision 89). */
async function deletedSince(env: AppEnv, user: string, issuedAt: number): Promise<boolean> {
  const raw = await env.MAILBOX.get(`${DELETED_PREFIX}${user}`, "text").catch(() => null);
  if (raw === null) return false;
  const at = Number(raw);
  return Number.isFinite(at) && issuedAt <= at;
}

/**
 * DELETE MY ACCOUNT — decision 89. Everything the Worker holds for a user other than
 * the owner: every synced payload (`user:<id>:`), the account record and the
 * generation counters. A tombstone then refuses every cookie issued before now, so a
 * second device still signed in can't upload it all again; signing in afresh later
 * starts a new, empty account. The shared generation cache holds no user's data and
 * stays. The owner's account can never be deleted this way.
 */
export async function deleteAccount(env: AppEnv, user: string, now = Date.now()): Promise<number> {
  if (user === OWNER || !USER_ID.test(user)) throw new Error("this account can't be deleted here");
  await env.MAILBOX.put(`${DELETED_PREFIX}${user}`, String(now), { expirationTtl: Math.ceil((COOKIE_DAYS + 1) * 86_400) });
  let removed = 0;
  for (const prefix of [`user:${user}:`, `quota:${user}:`]) {
    let cursor: string | undefined;
    do {
      const page = await env.MAILBOX.list({ prefix, ...(cursor === undefined ? {} : { cursor }) });
      for (const key of page.keys) {
        await env.MAILBOX.delete(key.name);
        removed += 1;
      }
      cursor = page.list_complete ? undefined : page.cursor;
    } while (cursor !== undefined);
  }
  await env.MAILBOX.delete(`account:${user}`);
  return removed + 1;
}

async function deleteAccountRoute(request: Request, env: AppEnv, user: string): Promise<Response> {
  const headers = { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" };
  if (user === OWNER) return new Response(JSON.stringify({ error: "the owner's account can't be deleted" }), { status: 403, headers });
  // JSON only: a cross-site form can't send it, on top of the SameSite cookie.
  const body = (await request.json().catch(() => null)) as { confirm?: unknown } | null;
  if (!(request.headers.get("Content-Type") ?? "").startsWith("application/json") || body?.confirm !== "delete") {
    return new Response(JSON.stringify({ error: "send {\"confirm\":\"delete\"}" }), { status: 400, headers });
  }
  await deleteAccount(env, user);
  return new Response(JSON.stringify({ deleted: true }), {
    headers: { ...headers, "Set-Cookie": `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax` },
  });
}

export async function unlocked(request: Request, env: AppEnv, now = Date.now()): Promise<boolean> {
  return (await cookieUser(request, env, now)) !== null;
}

const MARK_SVG = `<svg class="mark" viewBox="0 0 100 100" aria-hidden="true">
<g fill="none" stroke="currentColor" stroke-width="10" stroke-linecap="round"><path d="M16 87L27.5 32"/><path d="M84 87L72.5 32"/></g>
<g fill="none" stroke="currentColor" stroke-width="9" stroke-linecap="round"><path d="M18.09 77H81.91"/><path d="M22.27 57H77.73"/><path d="M25.83 40H74.17"/></g>
<path d="M31.47 13H68.53" fill="none" stroke="var(--accent)" stroke-width="9" stroke-linecap="round"/></svg>`;

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

/**
 * The sign-in page (decision 84, after the mock of 2026-12-20). Google first when
 * it is configured; the passphrase stays, folded under "I have a passphrase", for
 * the owner and his scripts. `message` is plain text; it is escaped here.
 */
const UNLOCK_PAGE = (message: string, google = false, passphraseOpen = !google): string => `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>sign in · hashigo</title>
<style>
  :root { color-scheme: light dark; --ink:#3a3a3a; --strong:#262626; --ink2:#686868; --canvas:#f2f2f2; --sunk:#ebebeb; --card:#fcfcfc; --accent:#1f5fe0; --danger:#a8261b; }
  @media (prefers-color-scheme: dark) { :root { --ink:#e8e8e8; --strong:#ffffff; --ink2:#adadad; --canvas:#262626; --sunk:#3d3d3d; --card:#323232; --accent:#5b8cff; --danger:#ff8f80; } }
  * { box-sizing: border-box; }
  body { margin:0; min-height:100vh; display:flex; justify-content:center; background:var(--canvas); color:var(--ink);
         font: 16px/1.5 "Hanken Grotesk", "Noto Sans JP", system-ui, sans-serif; }
  main { width:min(26rem, 100%); min-height:100vh; padding:96px 24px 40px; display:flex; flex-direction:column; gap:32px; }
  .mark { width:72px; height:72px; color:var(--ink); }
  h1 { margin:0; font-size:40px; line-height:1.05; font-weight:800; letter-spacing:-0.03em; color:var(--strong); }
  .lead { margin:8px 0 0; font-size:17px; color:var(--ink2); }
  .actions { margin-top:auto; display:flex; flex-direction:column; gap:12px; }
  .button { display:flex; align-items:center; justify-content:center; gap:12px; height:56px; border:0; border-radius:999px;
            font:inherit; font-size:17px; font-weight:700; text-decoration:none; cursor:pointer; }
  .primary { background:var(--ink); color:var(--card); }
  .secondary { background:var(--sunk); color:var(--ink); }
  details summary { list-style:none; text-align:center; padding:12px; color:var(--ink2); cursor:pointer; font-weight:600; }
  details summary::-webkit-details-marker { display:none; }
  form { display:flex; flex-direction:column; gap:12px; }
  input { height:56px; border:0; border-radius:999px; padding:0 24px; background:var(--sunk); color:var(--ink); font:inherit; }
  .said { margin:0; font-size:15px; color:var(--danger); }
  .small { margin:0; font-size:14px; color:var(--ink2); }
  .small a { color:inherit; }
  .note { margin:0; font-size:15px; color:var(--ink2); }
  :focus-visible { outline:2px solid var(--accent); outline-offset:2px; }
</style></head>
<body><main>
  <div>
    ${MARK_SVG}
    <h1>hashigo</h1>
    <p class="lead">Sign in to keep your cards and reviews on every device.</p>
  </div>
  <div class="actions">
    ${message === "" ? "" : `<p class="${message === ACCOUNT_DELETED ? "note" : "said"}" role="alert">${escapeHtml(message)}</p>`}
    ${google ? `<a class="button primary" href="/auth/google">continue with Google</a>` : ""}
    <details${passphraseOpen ? " open" : ""}>
      <summary>I have a passphrase</summary>
      <form method="post" action="/unlock">
        <input type="password" name="passphrase" autocomplete="current-password" aria-label="passphrase" placeholder="passphrase">
        <button class="button secondary" type="submit">unlock</button>
      </form>
    </details>
  </div>
  <p class="small">Hashigo is invite-only during the beta. <a href="/privacy">Privacy</a> · <a href="/terms">Terms</a></p>
</main></body></html>`;

/**
 * /privacy and /terms, open to anyone (the sign-in page links them). PLACEHOLDERS:
 * the text is being drafted for Zach to review, and goes here once he has.
 */
function legalPage(path: string): Response {
  const title = path === "/privacy" ? "Privacy" : "Terms";
  return html(
    200,
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">` +
      `<title>${title} · hashigo</title><style>:root{color-scheme:light dark}body{margin:0;display:flex;justify-content:center;` +
      `font:16px/1.5 "Hanken Grotesk","Noto Sans JP",system-ui,sans-serif}main{width:min(40rem,100%);padding:64px 24px}</style></head>` +
      `<body><main><h1>${title}</h1><p>This page is being written. Until it is up, ask through <em>send feedback</em> in the app.</p>` +
      `<p><a href="/">back to hashigo</a></p></main></body></html>`,
  );
}

function html(status: number, body: string, extra: Record<string, string> = {}): Response {
  return new Response(body, {
    status,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", ...extra },
  });
}

/** A user Google sign-in can have made: a hashed `g-` id, or one the GOOGLE_USERS map names. */
function googleKnows(env: AppEnv, user: string): boolean {
  if (!googleOn(env)) return false;
  if (/^g-[0-9a-f]{16}$/.test(user)) return true;
  try {
    return Object.values(JSON.parse(env.GOOGLE_USERS ?? "{}") as Record<string, unknown>).includes(user);
  } catch {
    return false;
  }
}

function googleOn(env: AppEnv): boolean {
  return (env.GOOGLE_CLIENT_ID ?? "") !== "" && (env.GOOGLE_CLIENT_SECRET ?? "") !== "";
}

const ACCOUNT_DELETED = "Your account and everything in it were deleted.";

const SIGN_IN_ERRORS: Readonly<Record<string, string>> = {
  deleted: ACCOUNT_DELETED,
  google: "Google sign-in didn't finish. Try again.",
  unverified: "That Google account has no verified email.",
  "signed-out": "",
};

async function unlock(request: Request, env: AppEnv): Promise<Response> {
  const google = googleOn(env);
  if (request.method === "GET") {
    const said = SIGN_IN_ERRORS[new URL(request.url).searchParams.get("error") ?? ""] ?? "";
    return html(200, UNLOCK_PAGE(said, google));
  }
  if (request.method !== "POST") return html(405, UNLOCK_PAGE("", google));
  const form = await request.formData().catch(() => null);
  const passphrase = String(form?.get("passphrase") ?? "").trim();
  const user = await whosePassphrase(env, passphrase);
  if (user === null) return html(401, UNLOCK_PAGE("That was not it. Try again.", google, true));
  return new Response(null, { status: 303, headers: { Location: "/", "Set-Cookie": await makeCookie(env, Date.now(), user) } });
}

function seedType(name: string): string {
  return name.endsWith(".json") ? "application/json; charset=utf-8" : "application/vnd.sqlite3";
}

async function seed(name: string, env: AppEnv): Promise<Response> {
  const object = await env.SEED.get(name);
  if (object === null) {
    return new Response(JSON.stringify({ error: `no ${name} in the seed bucket — run scripts/cloud-seed-upload.ts` }), {
      status: 404,
      headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
    });
  }
  return new Response(object.body, {
    headers: { "Content-Type": seedType(name), "Cache-Control": "no-store", "Content-Length": String(object.size) },
  });
}

async function multipart(request: Request, env: AppEnv, url: URL): Promise<Response> {
  const header = request.headers.get("Authorization") ?? "";
  if (env.MAILBOX_TOKEN === "" || header !== `Bearer ${env.MAILBOX_TOKEN}`) {
    return new Response("unauthorised", { status: 401 });
  }
  const key = url.searchParams.get("key") ?? "";
  if (SEED_NAME.exec(`/${key}`) === null) return new Response("bad key", { status: 400 });
  const action = url.pathname.slice("/admin/multipart/".length);
  const answer = (body: unknown): Response =>
    new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json; charset=utf-8" } });
  if (env.SEED.createMultipartUpload === undefined || env.SEED.resumeMultipartUpload === undefined) {
    return new Response("this bucket binding cannot do multipart", { status: 500 });
  }
  if (action === "create" && request.method === "POST") {
    const upload = await env.SEED.createMultipartUpload(key);
    return answer({ uploadId: upload.uploadId });
  }
  const uploadId = url.searchParams.get("uploadId") ?? "";
  if (uploadId === "") return new Response("no uploadId", { status: 400 });
  const upload = env.SEED.resumeMultipartUpload(key, uploadId);
  if (action === "part" && request.method === "PUT") {
    const partNumber = Number(url.searchParams.get("part"));
    if (!Number.isInteger(partNumber) || partNumber < 1 || request.body === null) {
      return new Response("bad part", { status: 400 });
    }
    return answer(await upload.uploadPart(partNumber, request.body));
  }
  if (action === "complete" && request.method === "POST") {
    const parts = (await request.json()) as R2UploadedPartLike[];
    await upload.complete(parts);
    return answer({ key, parts: parts.length });
  }
  if (action === "abort" && request.method === "POST") {
    await upload.abort();
    return answer({ aborted: key });
  }
  return new Response("unknown action", { status: 404 });
}

const OAUTH_COOKIE = "hashigo_oauth";
const GOOGLE_AUTH = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN = "https://oauth2.googleapis.com/token";

function cookieValue(request: Request, name: string): string | null {
  const part = (request.headers.get("Cookie") ?? "").split(/;\s*/).find((p) => p.startsWith(`${name}=`));
  return part === undefined ? null : part.slice(name.length + 1);
}

function redirect(location: string, cookies: readonly string[] = []): Response {
  const headers = new Headers({ Location: location, "Cache-Control": "no-store" });
  for (const cookie of cookies) headers.append("Set-Cookie", cookie);
  return new Response(null, { status: 303, headers });
}

function callbackUrl(url: URL): string {
  return `${url.origin}/auth/google/callback`;
}

async function googleStart(env: AppEnv, url: URL): Promise<Response> {
  if (!googleOn(env)) return redirect("/unlock");
  const state = hex(crypto.getRandomValues(new Uint8Array(16)).buffer as ArrayBuffer);
  const target = new URL(GOOGLE_AUTH);
  target.searchParams.set("client_id", env.GOOGLE_CLIENT_ID as string);
  target.searchParams.set("redirect_uri", callbackUrl(url));
  target.searchParams.set("response_type", "code");
  target.searchParams.set("scope", "openid email");
  target.searchParams.set("state", state);
  target.searchParams.set("prompt", "select_account");
  const secure = url.protocol === "https:" ? "; Secure" : "";
  return redirect(target.toString(), [`${OAUTH_COOKIE}=${state}; Path=/auth; Max-Age=600; HttpOnly; SameSite=Lax${secure}`]);
}

/** Google email → user id: the GOOGLE_USERS map first, else `g-` and 16 hex of its hash. */
export async function googleUser(env: AppEnv, email: string): Promise<string> {
  const normal = email.trim().toLowerCase();
  try {
    const map = JSON.parse(env.GOOGLE_USERS ?? "{}") as Record<string, unknown>;
    for (const [key, id] of Object.entries(map)) {
      if (key.trim().toLowerCase() !== normal || typeof id !== "string") continue;
      if (id === OWNER || USER_ID.test(id)) return id;
    }
  } catch {
  }
  return `g-${(await sha256(normal)).slice(0, 16)}`;
}

function idTokenClaims(token: string): Record<string, unknown> | null {
  const payload = token.split(".")[1];
  if (payload === undefined) return null;
  try {
    const text = atob(payload.replace(/-/g, "+").replace(/_/g, "/"));
    const bytes = Uint8Array.from(text, (c) => c.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>;
  } catch {
    return null;
  }
}

async function googleCallback(
  request: Request,
  env: AppEnv,
  url: URL,
  fetcher: typeof fetch,
): Promise<Response> {
  const clear = `${OAUTH_COOKIE}=; Path=/auth; Max-Age=0; HttpOnly; SameSite=Lax`;
  const failed = (error = "google"): Response => redirect(`/unlock?error=${error}`, [clear]);
  if (!googleOn(env)) return failed();
  const state = url.searchParams.get("state") ?? "";
  const held = cookieValue(request, OAUTH_COOKIE) ?? "";
  const code = url.searchParams.get("code") ?? "";
  if (state === "" || code === "" || !sameText(state, held)) return failed();
  // The id_token comes straight from Google's token endpoint over TLS, in answer to
  // our own secret, so its claims are trusted without checking its signature
  // (OpenID Connect Core 3.1.3.7).
  const answer = await fetcher(GOOGLE_TOKEN, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: env.GOOGLE_CLIENT_ID as string,
      client_secret: env.GOOGLE_CLIENT_SECRET as string,
      redirect_uri: callbackUrl(url),
      grant_type: "authorization_code",
    }),
  }).catch(() => null);
  if (answer === null || !answer.ok) return failed();
  const token = ((await answer.json().catch(() => ({}))) as { id_token?: unknown }).id_token;
  const claims = typeof token === "string" ? idTokenClaims(token) : null;
  if (claims === null) return failed();
  const issuer = claims["iss"];
  if (claims["aud"] !== env.GOOGLE_CLIENT_ID) return failed();
  if (issuer !== "https://accounts.google.com" && issuer !== "accounts.google.com") return failed();
  if (!(typeof claims["exp"] === "number" && claims["exp"] * 1000 > Date.now())) return failed();
  const email = claims["email"];
  if (typeof email !== "string" || claims["email_verified"] !== true) return failed("unverified");
  const user = await googleUser(env, email);
  await env.MAILBOX.put(`account:${user}`, JSON.stringify({ email, via: "google", at: new Date().toISOString() }));
  return redirect("/", [clear, await makeCookie(env, Date.now(), user)]);
}

function signOut(): Response {
  return redirect("/unlock?error=signed-out", [
    `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`,
  ]);
}

async function accountOf(env: AppEnv, user: string): Promise<{ email?: string; via?: string }> {
  const raw = await env.MAILBOX.get(`account:${user}`, "text").catch(() => null);
  if (raw === null) return {};
  try {
    const parsed = JSON.parse(raw) as { email?: unknown; via?: unknown };
    return {
      ...(typeof parsed.email === "string" ? { email: parsed.email } : {}),
      ...(typeof parsed.via === "string" ? { via: parsed.via } : {}),
    };
  } catch {
    return {};
  }
}

const PUBLIC_FILES = new Set(["/manifest.webmanifest", "/sw.js"]);
const PUBLIC_DIRS = ["/icons/", "/brand/"];

export function isPublicAsset(pathname: string): boolean {
  return PUBLIC_FILES.has(pathname) || PUBLIC_DIRS.some((dir) => pathname.startsWith(dir));
}

export async function handleApp(request: Request, env: AppEnv, fetcher: typeof fetch = fetch): Promise<Response> {
  const url = new URL(request.url);
  if (url.pathname === "/ping") {
    return new Response("hashigo is up\n", { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
  }
  if (url.pathname === "/unlock") return unlock(request, env);
  if ((url.pathname === "/privacy" || url.pathname === "/terms") && request.method === "GET") return legalPage(url.pathname);
  if (url.pathname === "/auth/google" && request.method === "GET") return googleStart(env, url);
  if (url.pathname === "/auth/google/callback" && request.method === "GET") {
    return googleCallback(request, env, url, fetcher);
  }
  if (url.pathname === "/auth/signout" && request.method === "POST") return signOut();
  if (url.pathname.startsWith("/admin/multipart/")) return multipart(request, env, url);
  if (request.method === "GET" && isPublicAsset(url.pathname)) return env.ASSETS.fetch(request);

  const user = await cookieUser(request, env);
  if (user === null) {
    const navigating = request.headers.get("Sec-Fetch-Mode") === "navigate" || request.headers.get("Accept")?.includes("text/html");
    if (navigating && request.method === "GET") return Response.redirect(new URL("/unlock", url).toString(), 303);
    return new Response(JSON.stringify({ error: "locked — open the app and enter the passphrase" }), {
      status: 401,
      headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
    });
  }

  if (url.pathname === "/whoami") {
    // Read by the app at boot: anyone but the owner starts from an empty
    // collection instead of his seed (decision 83).
    return new Response(JSON.stringify({ user, owner: user === OWNER, ...(await accountOf(env, user)) }), {
      headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
    });
  }
  if (url.pathname === "/account/delete" && request.method === "POST") return deleteAccountRoute(request, env, user);
  if (url.pathname.startsWith("/sync/") || url.pathname === "/generate/" || url.pathname.startsWith("/generated/")) {
    return mailbox(request, env, true, user);
  }
  // 読み, 型 and OJAD from the accent service, for anyone not on the owner's
  // laptop (decision 87).
  if (url.pathname === "/accent/derive") return forwardToAccent(request, env, "/derive", fetcher);
  if (url.pathname === "/accent/sentences") return forwardToAccent(request, env, "/sentences", fetcher);
  const seedMatch = SEED_NAME.exec(url.pathname);
  if (seedMatch !== null && request.method === "GET") {
    // The seed is the owner's collection. Another user starts empty (3/8); until
    // then their first run stops here rather than loading his cards.
    if (user !== OWNER) {
      return new Response(JSON.stringify({ error: "the seed is the owner's collection — this account starts empty" }), {
        status: 403,
        headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
      });
    }
    return seed(seedMatch[1] as string, env);
  }
  return env.ASSETS.fetch(request);
}

export default {
  fetch: (request: Request, env: AppEnv): Promise<Response> => handleApp(request, env),
};
