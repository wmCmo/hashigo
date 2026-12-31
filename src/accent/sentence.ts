export const MARKS_FIELD = {
  id: "ojad",
  name: "OJAD",
  type: "plain",
} as const;

export interface Mora {
  readonly kana: string;
  readonly head: boolean;
  readonly devoiced: boolean;
}

export interface Phrase {
  readonly morae: readonly Mora[];
}

export class AnnotationError extends Error {
  constructor(value: string, why: string) {
    super(`not a usable accent annotation: ${JSON.stringify(value.slice(0, 40))} — ${why}`);
    this.name = "AnnotationError";
  }
}

const PHRASE = "|";
const HEAD = "*";
const DEVOICED = "_";
const SMALL = "ゃゅょぁぃぅぇぉゎャュョァィゥェォヮ";
const READING_CHAR = /^[ぁ-ゖァ-ヺー]$/;

export function toHiragana(text: string): string {
  let out = "";
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    out += code >= 0x30a1 && code <= 0x30f6 ? String.fromCodePoint(code - 0x60) : ch;
  }
  return out;
}

export function splitMorae(reading: string): string[] {
  const out: string[] = [];
  for (const ch of reading) {
    if (SMALL.includes(ch) && out.length > 0) out[out.length - 1] += ch;
    else out.push(ch);
  }
  return out;
}

export function cleanSentence(generated: string): string | null {
  const line = generated
    .split("\n")
    .map((candidate) => candidate.trim())
    .find((candidate) => /[぀-ヿ㐀-鿿]/.test(candidate));
  if (line === undefined) return null;

  let text = line.replace(/[（(][^）)]*[A-Za-z][^）)]*[）)]/g, "");
  const wrapped = /^[「『"'](.*)[」』"']$/s.exec(text.trim());
  if (wrapped?.[1] !== undefined) text = wrapped[1];
  text = text.trim();

  if (text === "") return null;
  return text;
}

export function formatAnnotation(phrases: readonly Phrase[]): string {
  return phrases
    .map((phrase) =>
      phrase.morae
        .map((mora) => mora.kana + (mora.head ? HEAD : "") + (mora.devoiced ? DEVOICED : ""))
        .join(""),
    )
    .join(PHRASE);
}

export function parseAnnotation(value: string): Phrase[] {
  if (value === "") return [];
  const phrases: Phrase[] = [];
  for (const chunk of value.split(PHRASE)) {
    const morae: Mora[] = [];
    for (const ch of chunk) {
      if (ch === HEAD || ch === DEVOICED) {
        const last = morae[morae.length - 1];
        if (last === undefined) throw new AnnotationError(value, `${ch} before any mora`);
        if (ch === HEAD) {
          if (last.head) throw new AnnotationError(value, "the same mora marked twice");
          morae[morae.length - 1] = { ...last, head: true };
        } else {
          if (last.devoiced) throw new AnnotationError(value, "devoiced marked twice");
          morae[morae.length - 1] = { ...last, devoiced: true };
        }
        continue;
      }
      if (SMALL.includes(ch) && morae.length > 0) {
        const last = morae[morae.length - 1]!;
        if (last.head || last.devoiced) {
          throw new AnnotationError(value, "a small kana follows a mark");
        }
        morae[morae.length - 1] = { ...last, kana: last.kana + ch };
        continue;
      }
      if (!READING_CHAR.test(ch)) throw new AnnotationError(value, `${JSON.stringify(ch)} is not kana`);
      morae.push({ kana: ch, head: false, devoiced: false });
    }
    if (morae.length === 0) throw new AnnotationError(value, "an empty accent phrase");
    if (morae.filter((mora) => mora.head).length > 1) {
      throw new AnnotationError(value, "two drops in one accent phrase");
    }
    phrases.push({ morae });
  }
  return phrases;
}

export function flatten(phrases: readonly Phrase[]): Mora[] {
  return phrases.flatMap((phrase) => [...phrase.morae]);
}

export const READING_OVERRIDES: ReadonlyMap<string, string> = new Map([
  ["至れり尽くせり", "いたれりつくせり"],
  ["毎正時", "まいしょうじ"],

  ["怒りは", "いかりは"],
  ["怒りに任せて", "いかりに任せて"],
  ["か否か", "かいなか"],
  ["助けよう", "たすけよう"],
  ["数日", "すうじつ"],
  ["数日で", "スージツで"],
  ["数日後", "スージツ後"],

  // 2026-12-31: every sentence's audio was transcribed to kana and compared with its line;
  // these are the lines that were wrong (行って was いって after を, 何ですか was なにですか).
  ["を行っ", "をおこなっ"],
  ["何ですか", "なんですか"],
  ["何でも", "なんでも"],
  ["風に舞", "かぜに舞"],
  ["危惧を抱い", "危惧をいだい"],
  ["悲しみを抱い", "悲しみをいだい"],
  ["屈せず", "くっせず"],
  ["お忙しい中", "お忙しいナカ"],
  ["出さんばかり", "ださんばかり"],
  ["着包み", "キグルミ"],
  ["取り柄", "とりえ"],
  ["搭乗口", "とうじょうぐち"],
  ["一層外", "一層そと"],
  ["縫合し", "ほうごうし"],
  ["お腹が空い", "お腹がすい"],
  ["一国に", "いっこくに"],
  ["栄えて", "さかえて"],
  ["千年以上", "せんねん以上"],
  ["寸前", "すんぜん"],
  ["きつね色", "キツネイロ"],
  ["ピアノを弾ける", "ピアノをひける"],
  ["夜の森", "よるの森"],
  ["同じ話", "おなじはなし"],
  ["空前の", "くうぜんの"],
  ["十分足り", "じゅうぶん足り"],
  ["私の居所", "私のいどころ"],
  ["汚れる", "よごれる"],
  ["を汚す", "をよごす"],
  ["点ける", "つける"],
  ["放ってお", "ほうってお"],
  ["根付", "ねづ"],
  ["ぶどう狩り", "ぶどうがり"],
  ["水上バス", "すいじょうバス"],
  ["私の側に", "私のそばに"],
  ["蒸す", "むす"],
  ["一組で", "ひとくみで"],
  // The same check against Google's own voice, for the sentences that had only a Mochi clip.
  ["一目で", "ひとめで"],
  ["一目見", "ひと目見"],
  ["疎行列", "ソ行列"],
  ["に堪能", "にたんのう"],
]);

export function applyReadingOverrides(sentence: string): string {
  let text = sentence;
  const phrases = [...READING_OVERRIDES.keys()].sort((a, b) => b.length - a.length);
  for (const phrase of phrases) {
    text = text.split(phrase).join(READING_OVERRIDES.get(phrase) ?? phrase);
  }
  return text;
}
