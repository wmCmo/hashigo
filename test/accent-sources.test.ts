import { describe, expect, it } from "vitest";

import { sourcesFor } from "../app/accent-sources.js";

// Decision 91: behind the Worker everyone asks the cloud service first; the owner's
// laptop helper is the fallback; without a Worker it is the laptop helper alone (56).
describe("where 読み, 型 and OJAD come from", () => {
  it("the owner on his laptop: the service, then his helper", () => {
    expect(sourcesFor({ owner: true }, true)).toEqual(["service", "laptop"]);
  });
  it("the owner on his phone: the service (before 91, nothing at all)", () => {
    expect(sourcesFor({ owner: true }, false)).toEqual(["service"]);
  });
  it("anyone else, on any device: the service only, never a helper on 127.0.0.1", () => {
    expect(sourcesFor({ owner: false }, true)).toEqual(["service"]);
    expect(sourcesFor({ owner: false }, false)).toEqual(["service"]);
  });
  it("no Worker (dev server, tailnet build): the laptop helper as before, and nothing on a phone", () => {
    expect(sourcesFor(null, true)).toEqual(["laptop"]);
    expect(sourcesFor(null, false)).toEqual([]);
  });
});
