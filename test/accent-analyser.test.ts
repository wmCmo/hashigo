import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";

import { describe, expect, it } from "vitest";

const PYTHON = ".venv-accent/Scripts/python.exe";

/** The sentence analyser's own output, one marks line per text. */
function marks(texts: readonly string[]): string[] {
  const run = spawnSync(
    PYTHON,
    [
      "-c",
      "import json,sys; sys.path.insert(0,'tools'); import accent_sentence as a; " +
        "print(json.dumps([a.notation(a.analyse(t)[0]) for t in json.loads(sys.argv[1])]))",
      JSON.stringify(texts),
    ],
    { encoding: "utf8" },
  );
  if (run.status !== 0) throw new Error(run.stderr);
  return JSON.parse(run.stdout.trim().split("\n").at(-1) ?? "[]") as string[];
}

// The analyser is Python in a venv only the laptop has, so elsewhere this is skipped.
describe.skipIf(!existsSync(PYTHON))("the sentence analyser's own words and suffixes", () => {
  it("reads 人 and 酒 as words after a time word, and as suffixes after a noun", () => {
    const [liar, daily, sloppy, foreign, modern, three, fruit] = marks([
      "彼は長年人を騙して稼いできた。",
      "毎日酒を飲む。",
      "ちょっとだらしない人だ。",
      "外国人を見た。",
      "現代人は忙しい。",
      "三人で行く。",
      "果実酒を飲む。",
    ]);
    expect(liar).toContain("ながね*ん|ひとを");
    expect(daily).toContain("さけを");
    expect(sloppy).toContain("|ひとだ");
    expect(foreign).toContain("がいこく*じんを");
    expect(modern).toContain("げんだい*じんわ");
    expect(three).toContain("さんに*んで");
    expect(fruit).toContain("しゅを");
  });

  it("reads 日本人 as にほんじん and 十平方 as じゅうへいほう, whatever surrounds them", () => {
    const [polite, are, ten, twenty, minutes] = marks([
      "典型的な日本人の礼儀正しさ。",
      "日本人です。",
      "面積は１０平方メートルです。",
      "広さは２０平方メートルです。",
      "１０分待つ。",
    ]);
    expect(polite).toContain("にほんじ*んの");
    expect(are).toContain("にほんじ*んです");
    expect(ten).toContain("じゅ*ーへーほー");
    expect(twenty).toContain("にじゅ*ーへーほー");
    expect(minutes).toContain("じゅ*っぷん");
  });

  it("reads 黄金色 as こがねいろ", () => {
    expect(marks(["稲穂が黄金色に輝いていた。"])[0]).toContain("こがねいろに");
  });
}, 60_000);
