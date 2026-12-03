import { describe, expect, it } from "vitest";

import { gateWeekLine } from "../app/gate-week.js";

describe("gate 1's week in Settings — 2026-12-03", () => {
  it("counts from the last fix and names the day a clean week ends", () => {
    expect(gateWeekLine("2026-12-02", "2026-12-02")).toBe("2 Dec, today · a clean week ends 9 Dec");
    expect(gateWeekLine("2026-12-02", "2026-12-03")).toBe("2 Dec, 1 day ago · a clean week ends 9 Dec");
    expect(gateWeekLine("2026-12-02", "2026-12-09")).toBe("2 Dec, 7 days ago · a clean week ends 9 Dec");
  });

  it("says the week has passed once the seven days are behind", () => {
    expect(gateWeekLine("2026-12-02", "2026-12-10")).toBe("2 Dec, 8 days ago · a clean week since 9 Dec");
    expect(gateWeekLine("2026-11-28", "2026-12-10")).toBe("28 Nov, 12 days ago · a clean week since 5 Dec");
  });

  it("crosses a month and a year", () => {
    expect(gateWeekLine("2026-12-28", "2026-12-29")).toBe("28 Dec, 1 day ago · a clean week ends 4 Jan");
  });

  it("says so when the build found no fix", () => {
    expect(gateWeekLine(null, "2026-12-03")).toBe("no fix found in this build's history");
  });
});
