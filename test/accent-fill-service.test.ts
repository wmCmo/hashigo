import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../app/worker-client.js", () => ({ ask: vi.fn() }));
vi.mock("../app/ui.js", () => ({ openConfirm: vi.fn(), say: vi.fn() }));

// Decision 94: 読み, 型 and OJAD come from the service behind the Worker and nowhere else.
describe("where a new card's OJAD line comes from", () => {
  afterEach(() => vi.unstubAllGlobals());

  const load = async () => {
    vi.resetModules();
    return import("../app/accent-fill.js");
  };
  const server = (answers: Record<string, () => Response>): string[] => {
    const asked: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      asked.push(url);
      const answer = answers[url];
      if (answer === undefined) throw new Error("offline");
      return answer();
    });
    return asked;
  };
  const me = () => Response.json({ user: "zach", owner: true });
  const line = () => Response.json({ lines: [{ text: "猫。", ok: true, marks: "ね*こ" }] });

  it("asks the Worker's service", async () => {
    const asked = server({ "/whoami": me, "/accent/sentences": line });
    expect(await (await load()).lineOf("猫。")).toBe("ね*こ");
    expect(asked).toEqual(["/whoami", "/accent/sentences"]);
  });

  it("asks nobody without a Worker, and never this machine", async () => {
    const asked = server({});
    expect(await (await load()).lineOf("猫。")).toBe(null);
    expect(asked).toEqual(["/whoami"]);
  });

  it("asks again after a start with no network", async () => {
    server({});
    const { lineOf } = await load();
    expect(await lineOf("猫。")).toBe(null);
    server({ "/whoami": me, "/accent/sentences": line });
    expect(await lineOf("猫。")).toBe("ね*こ");
  });

  it("gives no line when the service fails", async () => {
    server({ "/whoami": me, "/accent/sentences": () => new Response("{}", { status: 503 }) });
    expect(await (await load()).lineOf("猫。")).toBe(null);
  });
});
