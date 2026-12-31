"""What the accent service answers: one word's reading and 型, one sentence's OJAD line.

NOTHING HERE IS A SECOND PIPELINE. Every answer comes from the functions the batch run
uses — `accent.derive_value` (the probe rule), `accent_crosscheck`'s UniDic lookup,
`accent_sentence.analyse` / `notation` (OJAD) — in the SAME JSON shapes
`accent_derive.py` / `accent_crosscheck.py` write to their files, so the app stores them
through the same `loadAccents` path. Served by `accent_service.py` (decisions 87, 94).
"""
import os
import sys

TOOLS = os.path.dirname(os.path.abspath(__file__))

sys.path.insert(0, TOOLS)

import accent  # noqa: E402
import accent_crosscheck  # noqa: E402
import accent_sentence  # noqa: E402
from accent_derive import accent_version  # noqa: E402

PROBE = "が"
VERSION = accent_version()
TAGGER = accent_crosscheck.fugashi.Tagger()


def derive(value):
    """One key -> the openjtalk row, the unidic row (or None), and UniDic's kana."""
    row = accent.derive_value(value, PROBE)
    row["version"] = VERSION
    row["probe"] = PROBE
    row["analyser"] = "openjtalk"
    # What `accent_derive.py` writes is the whole dict; the loader reads the same
    # keys from it here. `segments`, `bare` and friends travel along unused.

    unidic = None
    kana = None
    pron = None
    tokens = list(TAGGER(value))
    if len(tokens) == 1:
        feature = tokens[0].feature
        kana = getattr(feature, "kana", None) or None
        pron = getattr(feature, "pron", None) or None
    accent_type, ukana, _ = accent_crosscheck.unidic_accent(TAGGER, value)
    if accent_type is not None and ukana:
        moras = accent_crosscheck.mora_count(ukana)
        # The SAME shape `accent_crosscheck.py --emit-rows` writes.
        unidic = {
            "value": value,
            "ok": True,
            "basis": "bare",
            "type": accent_crosscheck.type_for(accent_type, moras) if moras else None,
            "accent_type": accent_type,
            "phrases": [[moras, accent_type]] if moras else [],
            "reading": ukana,
            "version": "unidic/2.3.0",
            "probe": "",
            "analyser": "unidic",
            "reason": None,
        }
    return {"openjtalk": row, "unidic": unidic, "kana": kana, "pron": pron}


def sentence(text):
    """The same record `accent_sentence.py` writes for one sentence."""
    phrases, why = accent_sentence.analyse(text)
    if phrases is None:
        return {"text": text, "ok": False, "why": why}
    return {"text": text, "ok": True, "marks": accent_sentence.notation(phrases)}
