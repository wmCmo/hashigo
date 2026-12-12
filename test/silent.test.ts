import { describe, expect, it } from "vitest";

import { MEMORY, openDatabase, type Db } from "../src/db/index.js";
import { audibleTemplateIds, templateSpeaks } from "../src/scheduler/index.js";
import { buildSession, modeCounts, newTracksStartedOn } from "../src/session/index.js";

describe("templateSpeaks", () => {
  it("finds a speech field however the token is spaced", () => {
    expect(templateSpeaks("<< 単語 >>\n---\n<< Speech >>", ["Speech"])).toBe(true);
    expect(templateSpeaks("<<#Audio>>x<</Audio>>", ["Audio"])).toBe(true);
  });

  it("hears an inline <speech> in a body that declares no speech field", () => {
    expect(templateSpeaks('<< 言葉 >>\n___\n<speech lang="jp"><< 言葉 >></speech>', [])).toBe(true);
  });

  it("calls a body silent when its speech field is declared but never used", () => {
    expect(templateSpeaks("<< Kanji >>\n---\n<< Meaning >>", ["Audio"])).toBe(false);
  });
});

function fixture(): Db {
  const db = openDatabase(MEMORY);
  db.prepare("INSERT INTO decks (id, name) VALUES ('d', 'deck')").run();
  const template = db.prepare("INSERT INTO templates (id, name, content) VALUES (?, ?, ?)");
  template.run("loud", "単語", "<< 単語 >>\n---\n<< Speech >>");
  template.run("quiet", "漢字", "<< Kanji >>\n---\n<draw/>");
  db.prepare(
    `INSERT INTO template_fields (template_id, id, name, type, pos, local)
     VALUES ('loud', 'sp', 'Speech', 'speech', 1, 0)`,
  ).run();
  const card = db.prepare(
    "INSERT INTO cards (id, deck_id, template_id, name, content) VALUES (?, 'd', ?, ?, ?)",
  );
  card.run("word", "loud", "word", "");
  card.run("kanji", "quiet", "kanji", "");
  card.run("plain", null, "plain", "just text");
  card.run("inline", null, "inline", '<speech lang="ja-JP">こんにちは</speech>');
  card.run("attached", null, "attached", "![clip.mp3](abc.mp3)");
  db.prepare(
    `INSERT INTO blobs (hash, kind, mime, byte_size) VALUES ('${"a".repeat(64)}', 'file', 'audio/mpeg', 1)`,
  ).run();
  db.prepare(
    `INSERT INTO blob_refs (blob_hash, card_id, ref_key) VALUES ('${"a".repeat(64)}', 'attached', 'clip.mp3')`,
  ).run();
  const track = db.prepare("INSERT INTO card_tracks (card_id, kind) VALUES (?, 'forward')");
  for (const id of ["word", "kanji", "plain", "inline", "attached"]) track.run(id);
  return db;
}

describe("a silent session", () => {
  it("keeps only the cards nothing on can sound", () => {
    const db = fixture();
    try {
      expect(audibleTemplateIds(db as never)).toEqual(["loud"]);
      const ids = (silent: boolean) =>
        buildSession(db as never, { silent, newLimit: 50 })
          .planned()
          .map((item) => item.cardId)
          .sort();
      expect(ids(false)).toEqual(["attached", "inline", "kanji", "plain", "word"]);
      expect(ids(true)).toEqual(["kanji", "plain"]);
      const commute = buildSession(db as never, { audible: true, newLimit: 50 })
        .planned()
        .map((item) => item.cardId)
        .sort();
      expect(commute).toEqual(["attached", "inline", "word"]);
    } finally {
      db.close();
    }
  });
});

describe("a focus serves part of today's plan — decision 75", () => {
  const NOW = "2026-11-29T12:00:00+09:00";

  function mixed(): Db {
    const db = openDatabase(MEMORY);
    db.prepare("INSERT INTO decks (id, name) VALUES ('a', 'a'), ('b', 'b')").run();
    const template = db.prepare("INSERT INTO templates (id, name, content) VALUES (?, ?, ?)");
    template.run("loud", "単語", "<< 単語 >>\n---\n<< Speech >>");
    template.run("quiet", "漢字", "<< Kanji >>\n---\n<draw/>");
    db.prepare(
      `INSERT INTO template_fields (template_id, id, name, type, pos, local)
       VALUES ('loud', 'sp', 'Speech', 'speech', 1, 0)`,
    ).run();
    const card = db.prepare("INSERT INTO cards (id, deck_id, template_id, name, content) VALUES (?, ?, ?, ?, '')");
    const track = db.prepare("INSERT INTO card_tracks (card_id, kind) VALUES (?, 'forward')");
    for (let i = 0; i < 20; i++) {
      const id = `c${i}`;
      card.run(id, i % 3 === 0 ? "b" : "a", i % 2 === 0 ? "loud" : "quiet", id);
      track.run(id);
    }
    return db;
  }

  it("never picks a new card today's whole plan did not", () => {
    const db = mixed();
    try {
      const ids = (options: Record<string, unknown>) =>
        buildSession(db as never, { now: NOW, newLimit: 6, ...options })
          .planned()
          .map((item) => item.cardId);
      const whole = ids({});
      expect(whole).toHaveLength(6);
      const quiet = (id: string) => Number(id.slice(1)) % 2 === 1;
      const inB = (id: string) => Number(id.slice(1)) % 3 === 0;
      expect(ids({ silent: true }).sort()).toEqual(whole.filter(quiet).sort());
      expect(ids({ deckId: "b" }).sort()).toEqual(whole.filter(inB).sort());
      expect(ids({ deckId: "b", silent: true }).sort()).toEqual(whole.filter((id) => inB(id) && quiet(id)).sort());
      // Commute mode (decision 80) is the rest of the same plan: never a card silent
      // would serve, never a card the whole plan did not pick.
      expect(ids({ audible: true }).sort()).toEqual(whole.filter((id) => !quiet(id)).sort());
      expect(ids({ deckId: "b", audible: true }).sort()).toEqual(whole.filter((id) => inB(id) && !quiet(id)).sort());
      // The one-pass counts the switch shows agree with the three builds they replace.
      for (const scope of [{}, { deckId: "b" }]) {
        const counted = modeCounts(db as never, { now: NOW, ...scope });
        const built = (mode: Record<string, unknown>) => {
          const p = buildSession(db as never, { now: NOW, ...scope, ...mode }).progress();
          return { due: p.dueCount, fresh: p.newCount };
        };
        expect(counted).toEqual({ all: built({}), commute: built({ audible: true }), silent: built({ silent: true }) });
      }
    } finally {
      db.close();
    }
  });
});

describe("the new-card limit is per DAY, not per plan", () => {
  const NOW = "2026-10-16T12:00:00+09:00";

  function many(): Db {
    const db = openDatabase(MEMORY);
    db.prepare("INSERT INTO decks (id, name) VALUES ('d', 'deck')").run();
    const card = db.prepare("INSERT INTO cards (id, deck_id, name) VALUES (?, 'd', ?)");
    const track = db.prepare("INSERT INTO card_tracks (card_id, kind) VALUES (?, 'forward')");
    for (let i = 0; i < 30; i++) {
      card.run(`c${i}`, `c${i}`);
      track.run(`c${i}`);
    }
    return db;
  }

  function review(db: Db, trackId: number, at: string): void {
    db.prepare(
      "INSERT INTO reviews (track_id, reviewed_at, tz_offset_minutes, remembered) VALUES (?, ?, 540, 1)",
    ).run(trackId, at);
    db.prepare("UPDATE card_tracks SET reps = reps + 1, due_at = '2026-10-20T00:00:00+09:00' WHERE id = ?").run(trackId);
  }

  it("pays for the new tracks already started today", () => {
    const db = many();
    try {
      expect(newTracksStartedOn(db as never, "2026-10-16")).toBe(0);
      expect(buildSession(db as never, { now: NOW }).progress().newCount).toBe(10);
      review(db, 1, "2026-10-16T09:00:00+09:00");
      review(db, 2, "2026-10-16T09:01:00+09:00");
      review(db, 3, "2026-10-15T09:00:00+09:00");
      review(db, 3, "2026-10-16T09:02:00+09:00");
      expect(newTracksStartedOn(db as never, "2026-10-16")).toBe(2);
      expect(buildSession(db as never, { now: NOW }).progress().newCount).toBe(8);
      expect(buildSession(db as never, { now: NOW, newLimit: 10 }).progress().newCount).toBe(10);
    } finally {
      db.close();
    }
  });
});
