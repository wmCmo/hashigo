import { describe, expect, it } from "vitest";

import { MEMORY, openDatabase, type Db } from "../src/db/index.js";
import { priorityLine, priorityOutlook } from "../src/dashboard/priority-outlook.js";

const TODAY = "2026-12-15";

// 活殺自在 is 優先 and waits for 自在, which waits for 在: three new tracks, one of them 優先.
function fixture(): Db {
  const db = openDatabase(MEMORY);
  db.prepare("INSERT INTO decks (id, name) VALUES ('root', '日本語')").run();
  db.prepare("INSERT INTO decks (id, parent_id, name) VALUES ('kid', 'root', '単語')").run();
  db.prepare("INSERT INTO templates (id, name) VALUES ('kanji', '漢字'), ('tango', '単語')").run();
  db.prepare(
    `INSERT INTO template_fields (template_id, id, name, type, pos, local) VALUES
       ('tango', 'ref', 'Reference', 'plain', 'b', 0), ('tango', 'yusen', '優先', 'boolean', 'z', 1)`,
  ).run();
  const card = (id: string, name: string, template: string) =>
    db.prepare("INSERT INTO cards (id, deck_id, name, template_id, archived, pos) VALUES (?, 'kid', ?, ?, 0, ?)").run(id, name, template, id);
  const track = (cardId: string, reps: number) =>
    db.prepare("INSERT INTO card_tracks (card_id, kind, due_at, reps) VALUES (?, 'forward', ?, ?)").run(
      cardId, reps > 0 ? "2026-12-01T00:00:00+09:00" : null, reps,
    );
  const value = (cardId: string, field: string, v: string) =>
    db.prepare("INSERT INTO card_field_values (card_id, field_id, value) VALUES (?, ?, ?)").run(cardId, field, v);
  for (const [id, ch, reps] of [["k-katsu", "活", 2], ["k-satsu", "殺", 2], ["k-ji", "自", 2], ["k-zai", "在", 0]] as const) {
    card(id, ch, "kanji");
    track(id, reps);
  }
  card("w-jizai", "自在", "tango");
  track("w-jizai", 0);
  value("w-jizai", "ref", "[[自|k-ji]]‎[[在|k-zai]]");
  card("y-kassatsu", "活殺自在", "tango");
  track("y-kassatsu", 0);
  value("y-kassatsu", "ref", "[[活|k-katsu]]‎[[殺|k-satsu]]‎[[自在|w-jizai]]");
  value("y-kassatsu", "yusen", "true");
  for (let i = 0; i < 10; i += 1) {
    card(`f-${i}`, `たべもの${i}`, "tango");
    track(`f-${i}`, 0);
  }
  return db;
}

describe("the 優先 outlook — decision 81", () => {
  it("counts the cards the chain is still holding back, and the pieces before them", () => {
    const db = fixture();
    // One new track a day: 在 today, 自在 tomorrow, 活殺自在 the day after.
    const p = priorityOutlook(db, { today: TODAY, todayFirsts: 0, newLimit: 1 });
    expect(p).toMatchObject({ waiting: 1, pieces: 2, allSeenOn: "2026-12-17" });
    expect(priorityLine(p, TODAY)).toBe("優先 · 1 waiting · 2 pieces first · all seen ~Thu 17 Dec");
    db.close();
  });

  it("writes nothing: every simulated review is rolled back", () => {
    const db = fixture();
    const snapshot = () => JSON.stringify(db.prepare("SELECT id, reps, due_at FROM card_tracks ORDER BY id").all());
    const before = snapshot();
    priorityOutlook(db, { today: TODAY, todayFirsts: 0, newLimit: 15 });
    expect(snapshot()).toBe(before);
    db.close();
  });

  it("uses the real pace, never above the limit; today's new cards already used count", () => {
    const db = fixture();
    // No history: the pace floors at one a day. Today already had its one, so 在 is tomorrow.
    const p = priorityOutlook(db, { today: TODAY, todayFirsts: 1, newLimit: 15 });
    expect(p.pace).toBe(1);
    expect(p.allSeenOn).toBe("2026-12-18");
    db.close();
  });

  it("says so when nothing waits, or when it is further off than the horizon", () => {
    const db = fixture();
    db.prepare("UPDATE card_tracks SET reps = 1, due_at = '2026-12-20' WHERE card_id = 'y-kassatsu'").run();
    const none = priorityOutlook(db, { today: TODAY, todayFirsts: 0, newLimit: 15 });
    expect(priorityLine(none, TODAY)).toBe("優先 · all seen");
    expect(priorityLine({ waiting: 3, pieces: 0, allSeenOn: null, pace: 0.5 }, TODAY)).toBe(
      "優先 · 3 waiting · more than 60 days at 0.5 a day",
    );
    expect(priorityLine({ waiting: 1, pieces: 0, allSeenOn: TODAY, pace: 9 }, TODAY)).toBe("優先 · 1 waiting · all seen today");
    db.close();
  });
});
