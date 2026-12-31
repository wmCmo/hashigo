import { describe, expect, it } from "vitest";
import { readingsFromLine } from "../src/accent/readings.js";
import { pausedSsml } from "../src/accent/speech.js";

const pairs = (sentence: string, marks: string): string[] =>
  readingsFromLine(sentence, marks).map((r) => `${r.base}=${r.alias}`);

describe("the readings a sentence's OJAD line gives its kanji (decision 93)", () => {
  it("reads 入れる as いれる, whole word", () => {
    expect(pairs("この薬は水に入れるとすぐに溶解する。", "この|くすりわ|みずに|いれると|す*ぐに|よーかいする")).toEqual([
      "薬=くすり", "水=みず", "入れる=いれる", "溶解=よーかい",
    ]);
  });

  it("starts words on the line's phrases when two fits are possible", () => {
    // Without the breaks 彼女 + の + 声 and 彼 + … could both be made to fit かのじょのこえ.
    expect(pairs("彼女の声がやかましい。", "か*のじょの|こ*えが|やかまし*い")).toEqual(["彼女=かのじょ", "声=こえ"]);
  });

  it("keeps a verb with its ending, and a compound verb in one piece", () => {
    expect(pairs("彼は最後まで努力を尽くした。", "か*れわ|さ*いごまで|ど*りょくを|つくし_た")).toContain("尽くした=つくした");
    expect(pairs("私は犬を引き取りました。", "わたしわ|いぬ*を|ひ_きとりま*し_た")).toContain("引き取りました=ひきとりました");
  });

  it("gives nothing when the line is for another sentence, and nothing without a line", () => {
    expect(readingsFromLine("猫が寝ている。", "いぬが|は*しる")).toEqual([]);
    expect(readingsFromLine("猫が寝ている。", "")).toEqual([]);
  });

  it("leaves a number and its counter to the voice", () => {
    expect(pairs("猫が5匹いる。", "ね*こが|ご*ひき|いる").map((r) => r.split("=")[0])).toEqual(["猫"]);
  });

  it("places a reading by position, so the same kanji can be read two ways", () => {
    const text = "一日は一日だ。";
    const ssml = pausedSsml(text, [
      { base: "一日", alias: "ついたち", at: 0 },
      { base: "一日", alias: "いちにち", at: 3 },
    ]);
    expect(ssml).toContain('<sub alias="ついたち">一日</sub>は<sub alias="いちにち">一日</sub>だ');
  });
});
