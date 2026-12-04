import { describe, expect, it } from "vitest";

import { planAudioGc, type AudioReach, type AudioRow } from "../src/review/audio-reach.js";

const NOW = new Date("2026-09-28T00:00:00.000Z");
const OLD = "2026-09-08T00:47:53.614Z";

function row(hash: string, createdAt = OLD): AudioRow {
  return { hash, byteSize: 1000, voice: null, createdAt };
}

function reach(plays: string[], fallback: string[] = []): AudioReach {
  return { plays: new Set(plays), fallback: new Set(fallback), cards: 1, mounts: 1, silentMounts: 0 };
}

describe("planAudioGc", () => {
  it("removes only what no reach, no retirement and no grace period keeps", () => {
    const rows = [
      row("a-plays-on-laptop"),
      row("b-plays-only-on-a-device"),
      row("c-fallback-only"),
      row("d-retired"),
      row("e-made-yesterday", "2026-09-27T00:00:00.000Z"),
      row("f-orphan"),
    ];
    const laptop = reach(["a-plays-on-laptop"]);
    const devices = reach(["a-plays-on-laptop", "b-plays-only-on-a-device"], ["c-fallback-only"]);
    const plan = planAudioGc(rows, [laptop, devices], new Set(["d-retired"]), { now: NOW, graceDays: 14 });
    expect(plan.doomed.map((r) => r.hash)).toEqual(["f-orphan"]);
    expect(plan.kept).toEqual({ reached: 3, retired: 1, recent: 1, distrusted: 0 });
  });

  it("keeps a clip in a distrusted voice even though nothing plays it — decision 78", () => {
    const nanami = { ...row("g-mochi-nanami"), voice: "ja-JP-NanamiNeural" };
    const plan = planAudioGc([nanami, row("f-orphan")], [reach([])], new Set(), {
      now: NOW,
      graceDays: 0,
      distrusted: ["ja-JP-NanamiNeural"],
    });
    expect(plan.doomed.map((r) => r.hash)).toEqual(["f-orphan"]);
    expect(plan.kept.distrusted).toBe(1);
  });

  it("would remove the device-only clip if it judged by the laptop alone — which is why it never does", () => {
    const rows = [row("26a267-exponent-edit")];
    const withLaptopOnly = planAudioGc(rows, [reach([])], new Set(), { now: NOW, graceDays: 0 });
    expect(withLaptopOnly.doomed).toHaveLength(1);
    const withDevices = planAudioGc(rows, [reach([]), reach(["26a267-exponent-edit"])], new Set(), {
      now: NOW,
      graceDays: 0,
    });
    expect(withDevices.doomed).toHaveLength(0);
  });

  it("a grace period of 0 keeps nothing on age alone", () => {
    const plan = planAudioGc([row("x", "2026-09-27T23:59:00.000Z")], [reach([])], new Set(), {
      now: NOW,
      graceDays: 0,
    });
    expect(plan.doomed).toHaveLength(1);
  });
});
