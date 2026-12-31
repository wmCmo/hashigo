import { toHiragana } from "./sentence.js";

/** A stretch of a sentence and the kana it is read as. */
export interface SentenceReading {
  readonly base: string;
  readonly alias: string;
  readonly at: number;
}

const KANJI = /[㐀-䶿一-鿿豈-﫿々〇ヶ]/u;
const KANA = /[ぁ-ゖァ-ヺー]/u;
// Digits and letters are read somehow too, but Google counts better than a borrowed reading.
const OPAQUE = /[\p{L}\p{N}]/u;

/** The ways one written kana appears in a line, which is spelled as it sounds. */
function heardAs(ch: string, before: string): string {
  const own = toHiragana(ch);
  const sounds: Record<string, string> = {
    は: "はわ", へ: "へえ", を: "をお", づ: "づず", ぢ: "ぢじ", ゔ: "ゔぶ",
    あ: "あー", い: "いー", う: "うー", え: "えー", お: "おー", ー: "ーあいうえお",
  };
  // 言う is ゆう: the い of いう, and the う that follows it.
  if (own === "い" && before === "と") return "いーゆ";
  return sounds[own] ?? own;
}

interface Piece {
  readonly kind: "kanji" | "opaque" | "kana";
  readonly text: string;
  readonly at: number;
}

function piecesOf(sentence: string): Piece[] {
  const pieces: Piece[] = [];
  let at = 0;
  for (const ch of sentence) {
    const kind = KANJI.test(ch) ? "kanji" : KANA.test(ch) ? "kana" : OPAQUE.test(ch) ? "opaque" : null;
    const last = pieces.at(-1);
    if (kind !== null) {
      // A number and its counter (５匹, 1947年) are one reading, and not one to borrow.
      const joins = last !== undefined && last.at + last.text.length === at && kind !== "kana" && last.kind !== "kana";
      if (joins) {
        const mixed = last.kind === "opaque" || kind === "opaque" ? "opaque" : "kanji";
        pieces[pieces.length - 1] = { kind: mixed, text: last.text + ch, at: last.at };
      } else pieces.push({ kind, text: ch, at });
    }
    at += ch.length;
  }
  return pieces;
}

/**
 * The readings a card's OJAD line gives the kanji of its sentence (decision 93).
 *
 * The sentence's own kana pin the line down, and each kanji run takes the kana left between
 * them. Where a run could take more than one stretch (かのじょの: 彼女の, or 彼 + の + じょ…),
 * the fit that starts words on the line's phrase breaks wins; a run that is still undecided
 * is left out, since no reading beats a wrong one. An empty list means the line and the
 * sentence do not match (an edited sentence, say).
 */
export function readingsFromLine(sentence: string, marks: string): SentenceReading[] {
  const line: string[] = [];
  const breaks = new Set<number>([0]);
  for (const ch of toHiragana(marks)) {
    if (ch === "|") breaks.add(line.length);
    else if (KANA.test(ch)) line.push(ch);
  }
  const pieces = piecesOf(sentence);
  const n = line.length;

  /** Each place piece `index` can end when it starts at `from`, with what that fit costs. */
  const steps = (index: number, from: number): (readonly [end: number, cost: number])[] => {
    const piece = pieces[index] as Piece;
    const previous = pieces[index - 1];
    const afterPause = previous !== undefined && previous.at + previous.text.length < piece.at;
    const pause = afterPause && !breaks.has(from) ? 2 : 0;
    if (piece.kind === "kana") {
      const heard = heardAs(piece.text, toHiragana(previous?.text ?? ""));
      return from < n && heard.includes(line[from] as string) ? [[from + 1, pause]] : [];
    }
    const start = pause === 0 && previous?.kind === "kana" && !breaks.has(from) ? 1 : pause;
    const size = [...piece.text].length;
    const out: [number, number][] = [];
    for (let end = from + 1; end <= n; end += 1) out.push([end, start + (end - from < size ? 1 : 0)]);
    return out;
  };

  // best[i][p]: the cheapest way to have fitted the pieces before i, ending at line position p.
  const best: Map<number, number>[] = [new Map([[0, 0]])];
  pieces.forEach((_, i) => {
    const next = new Map<number, number>();
    for (const [from, sofar] of best[i] as Map<number, number>) {
      for (const [end, cost] of steps(i, from)) {
        if (sofar + cost < (next.get(end) ?? Infinity)) next.set(end, sofar + cost);
      }
    }
    best.push(next);
  });
  const total = best[pieces.length]?.get(n);
  if (total === undefined) return [];
  // on[i]: the line positions where piece i starts in some cheapest fit.
  const on: Set<number>[] = Array.from({ length: pieces.length + 1 }, () => new Set<number>());
  (on[pieces.length] as Set<number>).add(n);
  for (let i = pieces.length - 1; i >= 0; i -= 1) {
    for (const [from, sofar] of best[i] as Map<number, number>) {
      const fits = steps(i, from).some(
        ([end, cost]) => on[i + 1]?.has(end) === true && best[i + 1]?.get(end) === sofar + cost,
      );
      if (fits) (on[i] as Set<number>).add(from);
    }
  }

  const known = new Map<number, { end: number; alias: string }>();
  const unknown = new Set<number>();
  pieces.forEach((piece, i) => {
    if (piece.kind === "kana") return;
    const starts = [...(on[i] as Set<number>)];
    const stops = [...(on[i + 1] as Set<number>)];
    if (piece.kind === "opaque" || starts.length !== 1 || stops.length !== 1) unknown.add(piece.at);
    else known.set(piece.at, { end: piece.at + piece.text.length, alias: line.slice(starts[0], stops[0]).join("") });
  });

  // Whole words only (入れる, not 入 + れる). Google leaves a sentence exactly as it was when a
  // word is given the reading it already had; half a word makes it read the rest afresh.
  const readings: SentenceReading[] = [];
  for (const [from, to] of wordSpans(sentence, pieces)) {
    let alias = "";
    let kanji = false;
    let at = from;
    while (at < to) {
      if (unknown.has(at)) break;
      const run = known.get(at);
      if (run !== undefined) {
        alias += run.alias;
        kanji = true;
        at = run.end;
        continue;
      }
      alias += sentence[at] as string;
      at += 1;
    }
    if (kanji && at === to) readings.push({ base: sentence.slice(from, to), alias, at: from });
  }
  return readings;
}

// What follows a word without being part of it. A lone は or へ is always one of these, and
// inside an alias it would be read ha or he.
const FOLLOWS: ReadonlySet<string> = new Set(
  ("が を に で と も や か の ね よ な ぞ さえ から まで より など だけ しか ほど くらい ぐらい ばかり のが のを のに ので " +
    "として という といった について によって による に対して にとって だ だっ だろ です でし でしょ である なら なの " +
    "こと もの とき ため よう そう はず つもり まま うち ところ らしい みたい かも けど けれど のだ のです " +
    "する し した して しま さ さん され され せ させ でき できる いる ある い いた また そして たち ごと ずつ たる").split(" "),
);
// A verb's own ending can look like a word of its own: 許 + さ, 分 + から, 過ご + し, 着 + た.
const VERB_ENDINGS: ReadonlySet<string> = new Set("し した して しま さ され され せ させ た い いた".split(" "));

const WORDS = new Intl.Segmenter("ja", { granularity: "word" });

/**
 * The words of a sentence as [from, to). The splitter cuts verbs from their endings (使 + って)
 * and compound verbs in two (取り + 組んで), and may cut inside a kanji run; those are joined.
 */
function wordSpans(sentence: string, pieces: readonly Piece[]): [number, number][] {
  const spans: [number, number][] = [];
  for (const { segment, index } of WORDS.segment(sentence)) {
    const last = spans.at(-1);
    const end = index + segment.length;
    if (last !== undefined && joins(sentence, pieces, last, segment, index)) last[1] = end;
    else spans.push([index, end]);
  }
  return spans;
}

function joins(
  sentence: string,
  pieces: readonly Piece[],
  last: readonly [number, number],
  segment: string,
  index: number,
): boolean {
  if (pieces.some((piece) => piece.kind !== "kana" && piece.at < index && piece.at + piece.text.length > index)) return true;
  const word = sentence.slice(last[0], last[1]);
  if (!KANJI.test(word)) return false;
  const inflected = /[㐀-鿿々][ぁ-ゖ]+$/u.test(word);
  const oneKanji = /(?:^|[^㐀-鿿々])[㐀-鿿々]$/u.test(word);
  if (/^[㐀-鿿々]/u.test(segment)) return inflected && /[㐀-鿿々][いきぎしちにびみりえけげせてねべめれ]$/u.test(word) && !/て$/u.test(word);
  if (!/^[ぁ-ゖ]+$/u.test(segment) || /[はへ]/u.test(segment)) return false;
  const after = sentence.slice(index + segment.length);
  if ((inflected || oneKanji) && ((segment === "から" && /^(?:な|ず)/u.test(after)) || (segment === "わ" && /^[なずれせ]/u.test(after)))) return true;
  // 向 + か + った, 広 + が + って, 異 + な + って
  if ((inflected || oneKanji) && /^[かがな]$/u.test(segment) && /^[っりるれんしすせなずべ]/u.test(after)) return true;
  if (oneKanji && segment === "しか" && after.startsWith("った")) return true;
  if ((inflected || oneKanji) && VERB_ENDINGS.has(segment)) return true;
  return !FOLLOWS.has(segment);
}
