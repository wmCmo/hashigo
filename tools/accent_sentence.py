"""Annotate example SENTENCES per mora — accent head and devoicing — as JSONL.

    npx vite-node src/accent/cli.ts -- sentences --db build/hashigo.db --out build/sentences.txt
    .venv-accent/Scripts/python tools/accent_sentence.py --in build/sentences.txt --out build/sentence-accents.jsonl
    npx vite-node src/accent/cli.ts -- marks --db build/hashigo.db --in build/sentence-accents.jsonl

THE SAME BOUNDARY AS `accent_derive.py`, FOR THE SAME REASON. This reads the
strings it is HANDED and never the database: an earlier generation of that script
read authored values directly and mis-read his vocabulary, because a wiki-link id
and a U+200E are invisible in a value and audible in a reading. The cleaning that
produces `--in` lives in `src/accent/sentence.ts`, next to the schema.

─── WHAT COMES OUT OF THE LABELS, AND WHAT DOES NOT ─────────────────────────

OpenJTalk emits one HTS full-context label per phoneme. Three fields matter and
`tools/accent.py` already documents two of them:

    /A:a1+a2+a3     a2 = this mora's position in its accent phrase, 1-based
    /F:f1_f2#...@f5 f1 = morae in the phrase, f2 = accent position, f5 = phrase index
    /I:...@i3+      i3 = this breath group's index in the utterance

An accent phrase is keyed by (i3, f5) — NOT by "a2 reset to 1", which fails on
`に引き換え` where both phrases start at a2=1. A MORA is therefore keyed by
(i3, f5, a2), and that is what makes this alignment-free: phonemes group into
morae by their own label rather than by anyone counting kana.

DEVOICING IS ALREADY HERE AND NOBODY HAD NOTICED. A devoiced vowel is written as
an UPPERCASE phoneme:

    しました   sh i m a sh I t a      the second し
    学生です   g a k U s e e d e s U  both く and す

So the second half of what Zach asked for costs one `isupper()` and no new tool.

─── 平板 IS `f2 == f1`, NOT `f2 == 0` ───────────────────────────────────────

    鼻が (3, 3)  accent on the LAST mora -> 平板, no drop, no mark
    花が (3, 2)  accent strictly inside  -> 尾高, drops after な

Measured on this corpus, ZERO phrases in a sample of real sentences report f2=0,
so a naive `f2 > 0` test marks every flat phrase. It painted 21.1% of all morae;
the correct rule gives 13.9%. This is CLAUDE.md's *"2,065 phantom 尾高"* trap
arriving somewhere the probe particle cannot reach, because a sentence already
has a following word.
"""
import argparse
import json
import re
import sys
from collections import Counter

sys.path.insert(0, "tools")
sys.stdout.reconfigure(encoding="utf-8", errors="replace")
sys.stderr.reconfigure(encoding="utf-8", errors="replace")

import pyopenjtalk  # noqa: E402

PHONEME_RE = re.compile(r"\-([^\+]+)\+")
A_RE = re.compile(r"/A:(-?\d+)\+(\d+)\+")
F_RE = re.compile(r"/F:(\d+)_(\d+)#[^@]*@(\d+)_(\d+)")
I_RE = re.compile(r"/I:[^@]*@(\d+)\+")

DEVOICED_VOWELS = frozenset("AIUEO")
SMALL = "ゃゅょぁぃぅぇぉゎャュョァィゥェォヮ"
READING_CHAR = re.compile(r"[ぁ-ゖァ-ヺー]")

PHRASE_MARK, HEAD_MARK, DEVOICED_MARK = "|", "*", "_"


def to_hiragana(text):
    out = []
    for ch in text:
        code = ord(ch)
        out.append(chr(code - 0x60) if 0x30A1 <= code <= 0x30F6 else ch)
    return "".join(out)


def split_morae(reading):
    out = []
    for ch in reading:
        if ch in SMALL and out:
            out[-1] += ch
        else:
            out.append(ch)
    return out


def counted_nani(features):
    """何 BEFORE A COUNTER IS なん, NOT なに (2026-12-04).

    OpenJTalk tags that 何 as a number (名詞・数) and reads it ナニ with the head on
    its second mora: 何年も came out なに*ねんも on 恥辱's sentence, and 何度/何時/何世代
    the same way on six more cards. The pronoun 何 (何も "nothing", 何が) is tagged
    代名詞 and its ナニ is right, so only the number-before-a-counter case changes:
    ナン, head on な, as 何年 なんねん [1]. The counter keeps its own reading, so 何本
    stays なんぼん and 何分 なんぷん; feeding the text as なん would lose that
    (なんほん, なんぶん, measured). Also before a counting noun tagged 一般 (何曜日,
    何世代). Not before 色: OpenJTalk reads that one ショク ("how many colours") where
    the sentence almost always means なにいろ, so it is wrong either way and left alone.
    The accent moves only off the second mora, which would now be ん; any other head is
    OpenJTalk's own and is kept. Words that are one dictionary entry (何語, 何様, 何事)
    never reach this."""
    for index, feature in enumerate(features[:-1]):
        following = features[index + 1]
        if (feature["string"] == "何" and feature.get("pos_group1") == "数"
                and feature["pron"] == "ナニ" and following.get("pos") == "名詞"
                and following.get("pos_group1") in ("接尾", "一般")
                and following["string"] != "色"):
            feature["pron"] = "ナン"
            feature["read"] = "ナン"
            if feature["acc"] == 2:
                feature["acc"] = 1
    return features


# The adjective endings whose head sits one mora before the dictionary form's.
INFLECTED_ADJECTIVE_ENDINGS = {"連用テ接続": "ク", "連用タ接続": "カッ", "仮定形": "ケレ"}
KATAKANA = re.compile(r"[ァ-ヺー]")
HIRAGANA_WORD = re.compile(r"[ぁ-ゖー]+")
SPECIAL_MORAE = frozenset("ンーッ")


def inflected_adjective(features):
    """うまく IS う*まく, NOT うま*く (2026-12-04).

    An accented い-adjective has its head on the last mora of the stem: うま*い,
    たか*い, たのし*い. Its く, かった and ければ forms move the head back one: う*まく,
    た*かかった, た*かければ, たの*しく [NHK, OJAD's 活用 table]. OpenJTalk's dictionary
    does this for some words (早く, ひどく, 旨く) and not others: うまく/上手く, 高く, 白く,
    長く, 遅く, 楽しく, 難しく and おいしく all keep the dictionary head, so 切り抜ける's
    sentence showed うま*く while the audio said う*まく. A head still on the stem's
    last mora in one of these forms moves back one. A one-mora stem (良く よ*く) has
    nowhere to go; a flat adjective (赤く) has acc 0 and a chained phrase (赤くなった)
    carries a head past the stem, so neither matches. A head that would land on
    ん, ー or っ goes one further back (しんどかった し*んどかった). Only 自立: やすく in
    読みやすく is the compound's and stays OpenJTalk's. Measured on the September
    sentence corpus: 97 of 3,704 sentences change, every one an adjective."""
    for feature in features:
        ending = INFLECTED_ADJECTIVE_ENDINGS.get(feature.get("cform"))
        if (ending is None or feature.get("pos") != "形容詞"
                or feature.get("pos_group1") != "自立"):
            continue
        pron = "".join(KATAKANA.findall(feature["pron"]))
        if not pron.endswith(ending):
            continue
        stem = split_morae(pron[: -len(ending)])
        if len(stem) < 2 or feature["acc"] != len(stem):
            continue
        head = len(stem) - 1
        while head > 1 and stem[head - 1] in SPECIAL_MORAE:
            head -= 1
        feature["acc"] = head
    return features


def own_word(features):
    """長年人を騙す IS ながねん ひとを, NOT ながねんじんを (2026-12-31).

    OpenJTalk takes a one-kanji noun after certain words for a suffix: 人 is ジン after a
    time word (長年人を, 昨日人に, 最近人が) and after a hiragana word (だらしない人 splits as
    だら+しない+人), and 酒 is シュ in 毎日酒を. There it is a word of its own, so it takes the
    reading and accent OpenJTalk gives it alone (ヒト, サケ) and starts its own phrase.
    A real suffix keeps its reading: 外国人, 現代人 and アメリカ人 (the word before is an
    ordinary noun or katakana), 三人 (tagged ニン), 果実酒.

    黄金色 is こがねいろ, one dictionary entry that a following particle makes it split as
    黄金+色 (おうごんしょく). Google's voice says こがねいろ on all three sentences that have it.

    日本人 is にほんじ↓ん whatever follows: OpenJTalk has both readings and picks by context
    (日本人は にほんじん, 日本人の にっぽんじん). 十 before 平方 is じゅう, not じゅっ."""
    out = []
    for feature in features:
        previous = out[-1] if out else None
        word = feature["string"]
        if word == "日本人":
            feature = {**feature, "read": "ニホンジン", "pron": "ニホンジン", "acc": 4, "mora_size": 5}
        if word.startswith("平方") and previous is not None and previous["pron"].endswith("ジュッ"):
            out[-1] = {**previous, "read": previous["read"][:-1] + "ウ", "pron": previous["pron"][:-1] + "ー"}
        if previous is not None and feature.get("pos_group1") == "接尾":
            if word == "色" and previous["string"] == "黄金":
                whole = dict(pyopenjtalk.run_frontend("黄金色")[0])
                whole["chain_flag"] = previous["chain_flag"]
                out[-1] = whole
                continue
            after_time = (previous.get("pos_group1") == "副詞可能"
                          or previous["string"] in ("毎日", "毎晩", "毎朝", "毎夜"))
            after_kana = HIRAGANA_WORD.fullmatch(previous["string"]) is not None
            if ((word == "人" and feature["pron"] == "ジン" and (after_time or after_kana))
                    or (word == "酒" and feature["pron"] == "シュ" and after_time)):
                feature = dict(pyopenjtalk.run_frontend(word)[0])
                feature["chain_flag"] = 0
        out.append(feature)
    return out


def head_word(features, word, accent):
    """THE CARD'S OWN WORD TAKES THE CARD'S OWN ACCENT (2026-12-05, decision 79 batch B).

    型 is worked out once per word, with hand adjudications on top; the sentence marks were
    worked out separately, so a fix reached one and never the other (そつなく: 型 頭高, the
    sentence そつ|な*く). Where the head word appears verbatim in its sentence, its nodes are
    merged into one word carrying 型's accent (0 flat, n = the mora after which it drops).
    A conjugated or kana-spelled occurrence is not found and is left as analysed."""
    if not word or accent is None:
        return features, None
    for start in range(len(features)):
        text, end = "", start
        while end < len(features) and len(text) < len(word):
            text += features[end]["string"]
            end += 1
        if text != word:
            continue
        nodes = features[start:end]
        merged = dict(nodes[0])
        merged["string"] = word
        merged["pron"] = "".join(n["pron"] for n in nodes)
        merged["read"] = "".join(n["read"] for n in nodes)
        merged["mora_size"] = sum(n["mora_size"] for n in nodes)
        if not 0 <= accent <= merged["mora_size"]:
            return features, None
        merged["acc"] = accent
        return features[:start] + [merged] + features[end:], (start, len(nodes))
    return features, None


def analyse(text, word=None, accent=None):
    """[[(kana, head, devoiced)] per phrase], or (None, why).

    With a head word: the 型 version is used ONLY if every difference from the plain analysis
    lies inside the word itself. Merging the word changes how OpenJTalk joins it to its
    neighbours, and measured on 417 sentences that rewrote a neighbour's accent in many of the
    48 that changed (いずれ彼女に flattened 彼女). Outside the word, the plain marks stand."""
    base = inflected_adjective(counted_nani(own_word(pyopenjtalk.run_frontend(text))))
    plain = analyse_features(base)
    if word is None or plain[0] is None:
        return plain
    merged, at = head_word([dict(f) for f in base], word, accent)
    if at is None:
        return plain
    headed = analyse_features(merged)
    if headed[0] is None:
        return plain
    first = sum(len(split_morae("".join(READING_CHAR.findall(f["pron"])))) for f in merged[: at[0]])
    span = range(first, first + len(split_morae("".join(READING_CHAR.findall(merged[at[0]]["pron"])))))

    def flat(phrases):
        out = []
        for phrase in phrases:
            for index, mora in enumerate(phrase):
                out.append((mora[0], mora[1], mora[2], index == 0))
        return out

    a, b = flat(plain[0]), flat(headed[0])
    if len(a) != len(b):
        return plain
    for position, (x, y) in enumerate(zip(a, b)):
        if x == y:
            continue
        # A phrase may begin at the word's first mora or right after its last one.
        inside = position in span or (position == span.stop and x[:3] == y[:3])
        if not inside:
            return plain
    return headed


def analyse_features(features):
    """[[(kana, head, devoiced)] per phrase], or (None, why), from prepared NJD features."""
    morae, order = {}, []
    for label in pyopenjtalk.make_label(features):
        phoneme = PHONEME_RE.search(label)
        a, f, i = A_RE.search(label), F_RE.search(label), I_RE.search(label)
        if not (phoneme and a and f and i):
            continue
        name = phoneme.group(1)
        if name in ("sil", "pau"):
            continue
        mora_pos, phrase_morae, accent = int(a.group(2)), int(f.group(1)), int(f.group(2))
        key = (int(i.group(1)), int(f.group(3)), mora_pos)
        if key not in morae:
            morae[key] = {
                "phrase": (int(i.group(1)), int(f.group(3))),
                # See the header: `accent == morae` is 平板, which carries NO mark.
                "head": mora_pos == accent and 0 < accent < phrase_morae,
                "devoiced": False,
            }
            order.append(key)
        if name in DEVOICED_VOWELS:
            morae[key]["devoiced"] = True

    labelled = [morae[key] for key in order]
    kana = split_morae("".join(READING_CHAR.findall("".join(f["pron"] for f in features))))
    # THE ONE INVARIANT THAT MATTERS. The labels decide the marks and the kana
    # decides what is shown; if they disagree by one, every mark after that point
    # is on the WRONG kana and the card looks perfectly fine. Refuse instead.
    if len(kana) != len(labelled):
        return None, f"{len(kana)} kana morae vs {len(labelled)} from labels"

    phrases, current, last = [], [], None
    for index, mora in enumerate(labelled):
        if last is not None and mora["phrase"] != last:
            phrases.append(current)
            current = []
        current.append((to_hiragana(kana[index]), mora["head"], mora["devoiced"]))
        last = mora["phrase"]
    if current:
        phrases.append(current)
    return phrases, None


def notation(phrases):
    return PHRASE_MARK.join(
        "".join(
            kana + (HEAD_MARK if head else "") + (DEVOICED_MARK if devoiced else "")
            for kana, head, devoiced in phrase
        )
        for phrase in phrases
    )


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--in", dest="source", required=True,
                        help="one cleaned sentence per line, from `cli.ts sentences`")
    parser.add_argument("--out", required=True)
    parser.add_argument("--limit", type=int, default=0)
    args = parser.parse_args()

    with open(args.source, encoding="utf-8") as handle:
        sentences = [line.rstrip("\n") for line in handle if line.strip()]
    if args.limit:
        sentences = sentences[: args.limit]

    tally = Counter()
    seen = {}
    # Keyed by the SENTENCE, not by card: the same example sentence has the same
    # pronunciation wherever it appears, exactly as a blob has one address
    # whatever references it.
    # A line is "sentence", or "sentence<TAB>head word<TAB>accent" to give the card's own word
    # its 型 (head_word). The record's text is the sentence alone, which loadMarks matches on.
    for line in sentences:
        parts = line.split("\t")
        sentence = parts[0]
        word = parts[1] if len(parts) > 2 else None
        accent = int(parts[2]) if len(parts) > 2 and parts[2].lstrip("-").isdigit() else None
        if sentence in seen:
            continue
        phrases, why = analyse(sentence, word, accent)
        if phrases is None:
            seen[sentence] = {"text": sentence, "ok": False, "why": why}
            tally["REFUSED"] += 1
            continue
        marks = notation(phrases)
        flat = [m for phrase in phrases for m in phrase]
        seen[sentence] = {
            "text": sentence,
            "ok": True,
            "marks": marks,
            "morae": len(flat),
            "phrases": len(phrases),
            "heads": sum(1 for m in flat if m[1]),
            "devoiced": sum(1 for m in flat if m[2]),
        }
        tally["ok"] += 1
        tally["morae"] += len(flat)
        tally["heads"] += sum(1 for m in flat if m[1])
        tally["devoiced"] += sum(1 for m in flat if m[2])

    with open(args.out, "w", encoding="utf-8", newline="\n") as handle:
        for sentence in sorted(seen):
            handle.write(json.dumps(seen[sentence], ensure_ascii=False) + "\n")

    print(f"sentences {len(sentences)}  distinct {len(seen)}")
    for key in ("ok", "REFUSED", "morae", "heads", "devoiced"):
        print(f"  {key:10} {tally[key]}")
    if tally["morae"]:
        print(f"  heads    {100 * tally['heads'] / tally['morae']:.1f}% of morae")
        print(f"  devoiced {100 * tally['devoiced'] / tally['morae']:.1f}% of morae")
    for record in list(seen.values()):
        if not record["ok"]:
            print(f"    ! {record['text'][:40]}  —  {record['why']}")
            break
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
