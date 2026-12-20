import { describe, expect, it } from "vitest";

import { generate, parse } from "../cloud/mailbox/src/generate.js";
import { handle, spendOne, tokyoDay, type Env, type KvLike } from "../cloud/mailbox/src/mailbox.js";

// Decision 86: a friend's uncached generations are capped per Tokyo day; the owner's are not.

function memoryKv(): KvLike & { readonly data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    async get(key) {
      return data.get(key) ?? null;
    },
    async getWithMetadata(key) {
      return { value: data.get(key) ?? null, metadata: null };
    },
    async put(key, value) {
      data.set(key, value);
    },
    async delete(key) {
      data.delete(key);
    },
    async list(options) {
      const keys = [...data.keys()].filter((name) => name.startsWith(options?.prefix ?? "")).map((name) => ({ name }));
      return { keys, list_complete: true };
    },
  };
}

function env(extra: Partial<Omit<Env, "MAILBOX">> = {}): Env {
  return { MAILBOX: memoryKv(), MAILBOX_TOKEN: "t", ALLOWED_ORIGINS: "https://x.example", GOOGLE_TTS_SECRET: "g", ...extra };
}

const speech = (text: string) => parse({ kind: "speech", text, lang: "ja-JP", voice: "ja-JP-Neural2-B", options: {} }) as never;

describe("a friend's daily generation cap", () => {
  it("allows the limit, then refuses, and starts again the next Tokyo day", async () => {
    const e = env({ FRIEND_DAILY_GENERATIONS: "3" });
    const day = new Date("2026-12-20T10:00:00Z");
    const answers: boolean[] = [];
    for (let i = 0; i < 4; i += 1) answers.push(await spendOne(e, "g-aki", day));
    expect(answers).toEqual([true, true, true, false]);
    expect(await spendOne(e, "g-ben", day)).toBe(true);
    // 15:00Z is midnight in Tokyo.
    expect(await spendOne(e, "g-aki", new Date("2026-12-20T15:00:00Z"))).toBe(true);
    expect(tokyoDay(new Date("2026-12-20T14:59:59Z"))).toBe("2026-12-20");
  });

  it("caps all friends together too (decision 88), default 1000, and the day resets it", async () => {
    const e = env({ FRIENDS_DAILY_GENERATIONS: "5" });
    const day = new Date("2026-12-20T10:00:00Z");
    const answers: boolean[] = [];
    for (const who of ["g-a", "g-b", "g-c", "g-d", "g-e", "g-f", "g-g"]) answers.push(await spendOne(e, who, day));
    expect(answers).toEqual([true, true, true, true, true, false, false]);
    expect(await spendOne(e, "g-a", new Date("2026-12-20T15:00:00Z"))).toBe(true);

    const d = env();
    let allowed = 0;
    for (let i = 0; i < 11; i += 1) while (await spendOne(d, `g-${i}`, day)) allowed += 1;
    expect(allowed).toBe(1000);
  });

  it("defaults to 100 a day", async () => {
    const e = env();
    const day = new Date("2026-12-20T10:00:00Z");
    let allowed = 0;
    while (await spendOne(e, "g-aki", day)) allowed += 1;
    expect(allowed).toBe(100);
  });

  it("counts only calls that cost money: a cache hit is free even over the cap", async () => {
    const e = env();
    let paid = 0;
    let budget = 1;
    const deps = {
      synthesise: async () => {
        paid += 1;
        return new Uint8Array([0xff, 0xfb, 1]);
      },
      spend: async () => budget-- > 0,
    };
    expect((await generate(speech("梯子"), e, deps))[0]).toBe(200);
    expect((await generate(speech("梯子"), e, deps))[1]).toMatchObject({ cached: true });
    const [status, body] = await generate(speech("階段"), e, deps);
    expect(status).toBe(429);
    expect(body).toMatchObject({ limit: true });
    expect(paid).toBe(1);
  });

  it("a friend over the cap gets 429 from /generate/ before any provider is called", async () => {
    const e = env({ FRIEND_DAILY_GENERATIONS: "0" });
    const request = new Request("https://hashigo.example/generate/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "speech", text: "梯子", lang: "ja-JP", voice: "ja-JP-Neural2-B", options: {} }),
    });
    const response = await handle(request, e, true, "g-aki");
    expect(response.status).toBe(429);
    expect(await response.json()).toMatchObject({ limit: true });
  });
});
