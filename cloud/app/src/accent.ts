/**
 * 読み, 型 AND OJAD FOR EVERYONE, FROM THE ACCENT SERVICE — decision 87.
 *
 * Zach, 2026-12-20: *"do you think we can let the cloud use my pc workflow...?"*,
 * then Cloud Run rather than a tunnel to his PC. The pipeline is Python, OpenJTalk
 * and two dictionaries (decision 56), so the Worker cannot run it; the service
 * (`tools/accent_service.py`, his laptop helper's own functions in a container)
 * can. A signed-in user who is not the owner asks `/accent/derive` and
 * `/accent/sentences`; this forwards to `ACCENT_URL` with `ACCENT_SECRET` and
 * hands back the service's answer unchanged, so the app stores it through the
 * same `accentFill` path as the owner's laptop answers.
 *
 * Unreachable, or not set up: 503 `offline`, and the app leaves the fields empty
 * for its next open, as the owner's phone cards wait for his laptop today.
 */
export interface AccentEnv {
  /** The service's origin, e.g. https://hashigo-accent-xxxx.a.run.app. */
  readonly ACCENT_URL?: string;
  /** Shared with the service, sent as X-Hashigo-Secret. A Worker secret. */
  readonly ACCENT_SECRET?: string;
}

/** A friend's request is small: one new card is one key and one sentence. */
export const MAX_ITEMS = 50;
// Cloud Run scaled to zero loads both dictionaries on a cold start.
const FORWARD_TIMEOUT_MS = 20_000;

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

export async function forwardToAccent(
  request: Request,
  env: AccentEnv,
  path: "/derive" | "/sentences",
  fetcher: typeof fetch = fetch,
): Promise<Response> {
  if (request.method !== "POST") return json(405, { error: "POST only" });
  const base = (env.ACCENT_URL ?? "").replace(/\/+$/, "");
  const secret = env.ACCENT_SECRET ?? "";
  if (base === "" || secret === "") return json(503, { error: "the accent service is not set up", offline: true });

  const text = await request.text();
  if (text.length > 64 * 1024) return json(413, { error: "body too large" });
  let body: { values?: unknown; texts?: unknown };
  try {
    body = JSON.parse(text) as typeof body;
  } catch {
    return json(400, { error: "body is not JSON" });
  }
  const list = path === "/derive" ? body.values : body.texts;
  if (!Array.isArray(list) || list.some((item) => typeof item !== "string")) {
    return json(400, { error: path === "/derive" ? "values must be strings" : "texts must be strings" });
  }
  if (list.length > MAX_ITEMS) return json(413, { error: `at most ${MAX_ITEMS} at a time` });
  const forwarded = path === "/derive" ? { values: list } : { texts: list };

  let answer: Response;
  try {
    answer = await fetcher(`${base}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Hashigo-Secret": secret },
      body: JSON.stringify(forwarded),
      signal: AbortSignal.timeout(FORWARD_TIMEOUT_MS),
    });
  } catch {
    return json(503, { error: "the accent service is not answering", offline: true });
  }
  if (!answer.ok) return json(503, { error: `the accent service answered ${answer.status}`, offline: true });
  return new Response(await answer.text(), {
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}
