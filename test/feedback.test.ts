import { describe, expect, it } from "vitest";

import { FEEDBACK_FORM, feedbackHref } from "../app/feedback.js";

// Decision 90: feedback goes to Zach's Suisei form, with the version and device in its hidden fields.
describe("send feedback", () => {
  it("opens his Suisei form with the version and device as hidden fields", () => {
    const href = feedbackHref("0.10.39", "Mozilla/5.0 (Linux; Android 15) & more");
    expect(href.startsWith(FEEDBACK_FORM)).toBe(true);
    const url = new URL(href);
    expect(url.origin + url.pathname).toBe("https://wmcmo.github.io/suisei/app.html");
    expect(url.searchParams.get("form")).toBe("f5d9mmdme5bkgvbj8");
    expect(url.searchParams.get("version")).toBe("0.10.39");
    expect(url.searchParams.get("device")).toBe("Mozilla/5.0 (Linux; Android 15) & more");
  });
});
