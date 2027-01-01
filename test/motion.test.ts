import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

const css = readFileSync("app/style.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

/** Every selector stilled inside a `prefers-reduced-motion: reduce` block, by property. */
function stilled(property: "animation" | "transition"): Set<string> {
  const found = new Set<string>();
  for (const block of css.matchAll(/@media \(prefers-reduced-motion: reduce\) \{((?:[^{}]*\{[^{}]*\})*)\s*\}/g)) {
    for (const rule of (block[1] as string).matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      if (!new RegExp(`${property}:\\s*none`).test(rule[2] as string)) continue;
      for (const selector of (rule[1] as string).split(",")) found.add(selector.trim());
    }
  }
  return found;
}

describe("the fades on sheets and toasts (decision 97)", () => {
  it("stop under reduced motion", () => {
    const still = stilled("animation");
    for (const selector of [".layer.is-entering > .layer-backdrop", ".layer.is-entering > :not(.layer-backdrop)", ".say"]) {
      expect(css, `${selector} no longer animates`).toMatch(/animation: (?:dim|rise)-in/);
      expect([...still]).toContain(selector);
    }
    expect([...stilled("transition")]).toContain(".sidebar-scrim");
  });

  it("leave the card alone: nothing animates the card host except the mode-switch skeleton", () => {
    const animated = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .filter((rule) => /(?:^|[\s;])(?:animation|transition):(?!\s*none)/.test(rule[2] as string))
      .map((rule) => (rule[1] as string).trim())
      .filter((selector) => /\.cardhost/.test(selector));
    expect(animated).toEqual([".review[data-switching] .cardhost"]);
  });
});
