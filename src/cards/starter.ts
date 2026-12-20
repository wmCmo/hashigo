import type { SqliteHandle } from "../db/browser.js";
import { YOMI_FIELD } from "../fields/yomi.js";
import { refreshSearchText } from "../generate/search-text.js";
import { refreshCardTags } from "./tags.js";

/**
 * What a new user's empty collection starts with (roadmap 3/8, decision 83): a
 * front/back template, so a first card of any kind can be made at once, and the
 * Japanese start below (decision 85). The *My cards* deck is no longer made; its
 * id stays because the first beta accounts already hold it.
 *
 * The ids are FIXED, not minted. Sync does not carry deck rows (a card whose deck
 * is missing on the other device is dropped), so every device of a new user has
 * to make the very same deck for their cards to travel. The same ids on each
 * device make the template and its fields merge as one, too.
 */
export const STARTER_DECK_ID = "STARTdk1";
export const STARTER_DECK_NAME = "My cards";
export const STARTER_TEMPLATE_ID = "STARTtp1";
export const STARTER_TEMPLATE_NAME = "Basic";
export const STARTER_BACK_FIELD_ID = "local-STARTbk1";

export interface StarterReport {
  readonly deck: boolean;
  readonly template: boolean;
  /** The 日本語 decks, the 漢字 and 単語 templates and the 梯 · 子 · 梯子 chain were added. */
  readonly japanese: boolean;
}

/*
 * THE JAPANESE START: 梯 → 子 → 梯子. Zach, 2026-12-20: *"it would be interesting
 * if the first card is seeded as 梯子, with our chain rule"*. A new user gets the
 * shape his own collection has — 日本語/漢字 and 日本語/単語, his 漢字 and 単語
 * templates — and three cards, so the first session shows decision 74
 * working: 梯 and 子 take 梯子's slot until each has a review.
 *
 * Every id is FIXED, for the same reason as the deck above: each of a user's
 * devices seeds the same rows, and sync then merges them as one.
 */
export const STARTER_JAPANESE_DECK_ID = "STARTjp1";
export const STARTER_KANJI_DECK_ID = "STARTkd1";
export const STARTER_WORD_DECK_ID = "STARTwd1";
export const STARTER_KANJI_TEMPLATE_ID = "STARTkt1";
export const STARTER_WORD_TEMPLATE_ID = "STARTwt1";
export const STARTER_CARD_IDS = { 梯: "STARTc01", 子: "STARTc02", 梯子: "STARTc03" } as const;
/** Set once the Japanese start is in; a card the user deletes is never put back. */
export const STARTER_JAPANESE_KEY = "starter.japanese";

const STARTER_DECK_IDS: ReadonlySet<string> = new Set([
  STARTER_DECK_ID,
  STARTER_JAPANESE_DECK_ID,
  STARTER_KANJI_DECK_ID,
  STARTER_WORD_DECK_ID,
]);

// His 漢字 template, as it is.
const KANJI_TEMPLATE_CONTENT = `<<Kanji>>
---
<draw height="400px" brushColor="#FF0000" brushRadius="4"/>
---
<<Reading>>
---
<<Meaning>>
#### <ai>Describe <<Kanji>> using emojis. Answer using only emojis</ai>
🐊[Wanikani](https://www.wanikani.com/kanji/<< Kanji >>)
🔗[Words with Kanji](https://jisho.org/search/\\*<< Kanji >>\\*)
📗[Jisho](https://jisho.org/search/<< Kanji >>%20%23kanji)
🟦[Kakimashou](https://www.kakimashou.com/dictionary/character/<< Kanji >>)`;

// His 単語 template, as it is: since decision 87 the accent service fills 読み, 型 and
// OJAD for every user, as his laptop helper does for him.
const WORD_TEMPLATE_CONTENT = `<< #Reading>>
<< Reference >>
<< #かな主流 >>
◎かな主流
<< /かな主流 >>
<< /Reading >>
---
<< ^Reading >>
{{<< Reference >>}}
<< /Reading>>
{{<furigana><< 単語 >></furigana>}}
<< #型 >>
<< #Reading >>
{{<< 型 >>}}
<< /Reading >>
<< ^Reading >>
<< 型 >>
<< /Reading >>
<< /型 >>
<< Speech >>
---
><< 例文 >>
><ojad></ojad>
<< Translate >>
<< Audio >>
---
<< 意味 >>
#### {{<ai>Describe a word << 単語 >> using emojis only</ai>}}
🀄[JPDB](https://jpdb.io/search?q=<< 単語 >>)
🎬[IKD](https://www.immersionkit.com/dictionary?keyword=<< 単語 >>)`;

const VOICE = '{"lang":"ja-JP","voice":"ja-JP-NanamiNeural"}';

interface FieldRow {
  readonly id: string;
  readonly name: string;
  readonly type: string;
  readonly source: string | null;
  readonly options: string;
  readonly pos: string;
}

const KANJI_FIELDS: readonly FieldRow[] = [
  { id: "name", name: "Kanji", type: "plain", source: null, options: "{}", pos: "a" },
  { id: "local-STARTkr1", name: "Reading", type: "plain", source: null, options: "{}", pos: "m" },
  { id: "local-STARTkm1", name: "Meaning", type: "plain", source: null, options: "{}", pos: "s" },
];

const WORD_FIELDS: readonly FieldRow[] = [
  { id: "name", name: "単語", type: "plain", source: null, options: "{}", pos: "a" },
  { id: "local-STARTwy1", name: YOMI_FIELD, type: "plain", source: null, options: "{}", pos: "ab" },
  { id: "local-STARTwk1", name: "かな主流", type: "boolean", source: null, options: "{}", pos: "ac" },
  { id: "local-STARTwA1", name: "型", type: "accent", source: "name", options: "{}", pos: "ad" },
  { id: "local-STARTwr1", name: "Reference", type: "plain", source: null, options: "{}", pos: "m" },
  { id: "local-STARTwm1", name: "意味", type: "plain", source: null, options: "{}", pos: "s" },
  {
    id: "local-STARTwe1",
    name: "例文",
    type: "ai",
    source: null,
    options: JSON.stringify({
      "ai-custom-prompt": "Example sentence using <<単語>> in Japanese (Don't translate)",
      "ai-task": "custom",
      randomize: false,
    }),
    pos: "u",
  },
  {
    id: "local-STARTwR1",
    name: "Reading",
    type: "boolean",
    source: null,
    options: JSON.stringify({ "boolean-default": false, "hashigo-role": "reading-switch" }),
    pos: "z",
  },
  { id: "local-STARTwt1", name: "Translate", type: "translate", source: "local-STARTwe1", options: '{"from":"ja","to":"en"}', pos: "zU" },
  { id: "local-STARTwa1", name: "Audio", type: "speech", source: "local-STARTwe1", options: VOICE, pos: "zj" },
  { id: "local-STARTws1", name: "Speech", type: "speech", source: "name", options: VOICE, pos: "zr" },
  {
    id: "local-STARTwo1",
    name: "OJAD",
    type: "plain",
    source: "local-STARTwe1",
    options: JSON.stringify({ "hashigo-role": "ojad" }),
    pos: "zz-ojad",
  },
];

interface StarterCard {
  readonly id: string;
  readonly deckId: string;
  readonly templateId: string;
  readonly name: string;
  readonly values: Readonly<Record<string, string>>;
}

const STARTER_CARDS: readonly StarterCard[] = [
  {
    id: STARTER_CARD_IDS.梯,
    deckId: STARTER_KANJI_DECK_ID,
    templateId: STARTER_KANJI_TEMPLATE_ID,
    name: "梯",
    values: { "local-STARTkr1": "はしご, テイ", "local-STARTkm1": "ladder" },
  },
  {
    id: STARTER_CARD_IDS.子,
    deckId: STARTER_KANJI_DECK_ID,
    templateId: STARTER_KANJI_TEMPLATE_ID,
    name: "子",
    values: { "local-STARTkr1": "こ, シ, ス", "local-STARTkm1": "child" },
  },
  {
    id: STARTER_CARD_IDS.梯子,
    deckId: STARTER_WORD_DECK_ID,
    templateId: STARTER_WORD_TEMPLATE_ID,
    name: "梯子",
    values: {
      "local-STARTwy1": "はしご",
      // His Reference shape: kanji links joined by U+200E (decision 74's links).
      "local-STARTwr1": `[[梯|${STARTER_CARD_IDS.梯}]]\u200e[[子|${STARTER_CARD_IDS.子}]]`,
      "local-STARTwm1": "ladder; stepladder",
      "local-STARTwR1": "true",
      // Made once by the accent pipeline (tools/accent_service.py, 2026-12-20), so the
      // first card looks as his do before any service is asked: 型 from /derive,
      // the OJAD line from /sentences of this 例文.
      "local-STARTwA1": "平板",
      "local-STARTwe1": "梯子を使って、屋根に上りました。",
      "local-STARTwo1": "はしごを|つ_かって|や*ねに|のぼりま*し_た",
    },
  },
];

/**
 * Adds the Japanese start once per device, and only to a collection that holds
 * nothing but starter decks: never the owner's, never a user who has built their own.
 */
function addJapaneseStart(db: SqliteHandle): boolean {
  if (db.prepare("SELECT 1 FROM settings WHERE key = ?").get(STARTER_JAPANESE_KEY) !== undefined) return false;
  const decks = db.prepare("SELECT id FROM decks").all() as { id: string }[];
  if (decks.some((row) => !STARTER_DECK_IDS.has(row.id))) return false;
  const templates = db.prepare("SELECT id FROM templates").all() as { id: string }[];
  if (templates.some((row) => row.id !== STARTER_TEMPLATE_ID)) return false;

  const deck = db.prepare(
    `INSERT OR IGNORE INTO decks (id, parent_id, name, reverse, archived, pos) VALUES (?, ?, ?, ?, 0, ?)`,
  );
  deck.run(STARTER_JAPANESE_DECK_ID, null, "日本語", "inherit", "000001");
  // Reverse on, as his 漢字 and 単語 decks are.
  deck.run(STARTER_KANJI_DECK_ID, STARTER_JAPANESE_DECK_ID, "漢字", "on", "000000");
  deck.run(STARTER_WORD_DECK_ID, STARTER_JAPANESE_DECK_ID, "単語", "on", "000001");

  const template = db.prepare("INSERT OR IGNORE INTO templates (id, name, content) VALUES (?, ?, ?)");
  const field = db.prepare(
    `INSERT OR IGNORE INTO template_fields (template_id, id, name, type, source_field_id, options, pos, local)
     VALUES (?, ?, ?, ?, ?, ?, ?, 1)`,
  );
  template.run(STARTER_KANJI_TEMPLATE_ID, "漢字", KANJI_TEMPLATE_CONTENT);
  for (const row of KANJI_FIELDS) {
    field.run(STARTER_KANJI_TEMPLATE_ID, row.id, row.name, row.type, row.source, row.options, row.pos);
  }
  template.run(STARTER_WORD_TEMPLATE_ID, "単語", WORD_TEMPLATE_CONTENT);
  for (const row of WORD_FIELDS) {
    field.run(STARTER_WORD_TEMPLATE_ID, row.id, row.name, row.type, row.source, row.options, row.pos);
  }

  const card = db.prepare(
    `INSERT OR IGNORE INTO cards (id, deck_id, template_id, name, content, archived, local)
     VALUES (?, ?, ?, ?, '', 0, 1)`,
  );
  const value = db.prepare("INSERT OR IGNORE INTO card_field_values (card_id, field_id, value) VALUES (?, ?, ?)");
  const track = db.prepare(
    `INSERT OR IGNORE INTO card_tracks
       (card_id, kind, dormant, needs_rereview, due_at, scheduled_days, reps, lapses,
        last_reviewed_at, scheduler, scheduler_state)
     VALUES (?, ?, 0, 0, NULL, NULL, 0, 0, NULL, NULL, NULL)`,
  );
  for (const entry of STARTER_CARDS) {
    card.run(entry.id, entry.deckId, entry.templateId, entry.name);
    value.run(entry.id, "name", entry.name);
    for (const [fieldId, text] of Object.entries(entry.values)) value.run(entry.id, fieldId, text);
    track.run(entry.id, "forward");
    track.run(entry.id, "reverse");
  }
  db.prepare("INSERT INTO settings (key, value) VALUES (?, '1')").run(STARTER_JAPANESE_KEY);
  return true;
}

/** Idempotent: adds only what is missing, and nothing at all to a collection that has decks. */
export function addStarterContent(db: SqliteHandle): StarterReport {
  let deck = false;
  let template = false;
  let japanese = false;
  db.transaction(() => {
    if (db.prepare("SELECT 1 FROM templates WHERE id = ?").get(STARTER_TEMPLATE_ID) === undefined) {
      const templates = Number((db.prepare("SELECT count(*) AS n FROM templates").get() as { n: number }).n);
      if (templates === 0) {
        db.prepare("INSERT INTO templates (id, name, content) VALUES (?, ?, ?)").run(
          STARTER_TEMPLATE_ID,
          STARTER_TEMPLATE_NAME,
          "<< Front >>\n---\n<< Back >>",
        );
        const field = db.prepare(
          `INSERT INTO template_fields (template_id, id, name, type, source_field_id, options, pos, local)
           VALUES (?, ?, ?, 'plain', NULL, '{}', ?, 1)`,
        );
        field.run(STARTER_TEMPLATE_ID, "name", "Front", "a");
        field.run(STARTER_TEMPLATE_ID, STARTER_BACK_FIELD_ID, "Back", "b");
        template = true;
      }
    }
    japanese = addJapaneseStart(db);
    deck = japanese;
  })();
  if (japanese) {
    const ids = Object.values(STARTER_CARD_IDS);
    refreshSearchText(db, ids);
    refreshCardTags(db, ids);
  }
  return { deck, template, japanese };
}
