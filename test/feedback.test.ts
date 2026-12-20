import { describe, expect, it } from "vitest";

import { FEEDBACK_ADDRESS, feedbackHref } from "../app/feedback.js";

// Decision 88: one feedback address, a mailto that carries the version and device.
describe("send feedback", () => {
  it("opens an email to the one address with the version and device in the body", () => {
    const href = feedbackHref("0.10.39", "Mozilla/5.0 (Linux; Android 15)");
    expect(href.startsWith(`mailto:${FEEDBACK_ADDRESS}?`)).toBe(true);
    const query = new URLSearchParams(href.slice(href.indexOf("?") + 1));
    expect(query.get("subject")).toBe("Hashigo feedback");
    expect(query.get("body")).toContain("Hashigo 0.10.39");
    expect(query.get("body")).toContain("Android 15");
  });

  it("is a placeholder that cannot deliver until Zach picks an address", () => {
    expect(FEEDBACK_ADDRESS.endsWith(".invalid")).toBe(true);
  });
});
