import { describe, expect, it } from "vitest";

import { forwardToAccent, MAX_ITEMS } from "../cloud/app/src/accent.js";

// Decision 87: friends' 読み, 型 and OJAD come from the accent service, through the Worker.

const post = (path: string, body: unknown): Request =>
  new Request(`https://hashigo.example${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

const env = { ACCENT_URL: "https://accent.example/", ACCENT_SECRET: "s3cret" };

describe("the Worker's forward to the accent service", () => {
  it("sends the secret and only the list, and hands back the service's answer unchanged", async () => {
    const seen: { url: string; headers: Headers; body: string }[] = [];
    const fetcher = (async (url: string, init: RequestInit) => {
      seen.push({ url, headers: new Headers(init.headers), body: String(init.body) });
      return new Response(JSON.stringify({ results: [{ kana: "ハシゴ" }] }), { status: 200 });
    }) as unknown as typeof fetch;
    const response = await forwardToAccent(post("/accent/derive", { values: ["梯子"], extra: "x" }), env, "/derive", fetcher);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ results: [{ kana: "ハシゴ" }] });
    expect(seen).toHaveLength(1);
    expect(seen[0]?.url).toBe("https://accent.example/derive");
    expect(seen[0]?.headers.get("X-Hashigo-Secret")).toBe("s3cret");
    expect(JSON.parse(seen[0]?.body ?? "")).toEqual({ values: ["梯子"] });
  });

  it("says offline, never an error page, when the service is down, failing or not set up", async () => {
    const down = (async () => {
      throw new TypeError("fetch failed");
    }) as unknown as typeof fetch;
    const failing = (async () => new Response("", { status: 500 })) as unknown as typeof fetch;
    for (const [e, fetcher] of [
      [env, down],
      [env, failing],
      [{}, down],
      [{ ACCENT_URL: "https://accent.example" }, down],
    ] as const) {
      const response = await forwardToAccent(post("/accent/sentences", { texts: ["梯子を使う。"] }), e, "/sentences", fetcher);
      expect(response.status).toBe(503);
      expect(await response.json()).toMatchObject({ offline: true });
    }
  });

  it("refuses more than the cap, and anything that is not a list of strings, without asking the service", async () => {
    let asked = 0;
    const fetcher = (async () => {
      asked += 1;
      return new Response("{}");
    }) as unknown as typeof fetch;
    const many = Array.from({ length: MAX_ITEMS + 1 }, (_, i) => `語${i}`);
    expect((await forwardToAccent(post("/accent/derive", { values: many }), env, "/derive", fetcher)).status).toBe(413);
    expect((await forwardToAccent(post("/accent/derive", { values: [1] }), env, "/derive", fetcher)).status).toBe(400);
    expect((await forwardToAccent(post("/accent/derive", "nope"), env, "/derive", fetcher)).status).toBe(400);
    expect(asked).toBe(0);
  });
});
