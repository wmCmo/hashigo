import { describe, expect, it } from "vitest";

import { DISTRUSTED_VOICES_KEY, distrustedVoices } from "../src/blobs/generation.js";
import { audioHashCandidates } from "../src/cards/audio.js";
import { MEMORY, openDatabase } from "../src/db/index.js";
import { storeGeneratedSpeech } from "../src/generate/speech.js";

const SENTENCE = "彼の服は泥まみれだった。";

function memoryStore() {
  const held = new Map<string, Uint8Array>();
  return {
    has: (hash: string) => held.has(hash),
    write: (hash: string, bytes: Uint8Array) => {
      held.set(hash, bytes);
      return { hash, written: true, bytes: bytes.length };
    },
    read: (hash: string) => held.get(hash)!,
  } as never;
}

describe("distrusted voices never play — decision 78, まみれ 2026-12-04", () => {
  it("skips Mochi's Nanami clip once the setting names it, and falls through to the Google one", () => {
    const db = openDatabase(MEMORY);
    try {
      const store = memoryStore();
      const nanami = storeGeneratedSpeech(db as never, store, { text: SENTENCE, lang: "ja-JP", voice: "ja-JP-NanamiNeural", options: {} }, new Uint8Array([1, 2, 3]));
      const google = storeGeneratedSpeech(db as never, store, { text: SENTENCE, lang: "ja-JP", voice: "ja-JP-Neural2-C", options: {} }, new Uint8Array([4, 5, 6, 7]));
      const address = {
        origin: "generator",
        request: { kind: "speech", text: SENTENCE, lang: "ja-JP", voice: "ja-JP-NanamiNeural", options: {} },
      } as never;

      // Without the setting the card's own voice comes first: Nanami.
      expect(audioHashCandidates(db as never, "card", address)[0]).toBe(nanami);

      db.prepare("INSERT INTO settings (key, value) VALUES (?, ?)").run(
        DISTRUSTED_VOICES_KEY,
        JSON.stringify(["ja-JP-NanamiNeural", "ja-JP-DaichiNeural"]),
      );
      expect(distrustedVoices(db as never)).toEqual(["ja-JP-NanamiNeural", "ja-JP-DaichiNeural"]);
      expect(audioHashCandidates(db as never, "card", address)).toEqual([google]);
    } finally {
      db.close();
    }
  });

  it("a broken setting distrusts nothing rather than everything", () => {
    const db = openDatabase(MEMORY);
    try {
      const store = memoryStore();
      const nanami = storeGeneratedSpeech(db as never, store, { text: SENTENCE, lang: "ja-JP", voice: "ja-JP-NanamiNeural", options: {} }, new Uint8Array([1, 2, 3]));
      const address = {
        origin: "generator",
        request: { kind: "speech", text: SENTENCE, lang: "ja-JP", voice: "ja-JP-NanamiNeural", options: {} },
      } as never;
      for (const broken of ["not json", '"ja-JP-NanamiNeural"', "{}"]) {
        db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)").run(DISTRUSTED_VOICES_KEY, broken);
        expect(distrustedVoices(db as never)).toEqual([]);
        expect(audioHashCandidates(db as never, "card", address)).toEqual([nanami]);
      }
    } finally {
      db.close();
    }
  });
});
