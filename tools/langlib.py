#!/usr/bin/env python3
"""Shared helpers for the language courses (docs/LANGUAGES.md): feature cells, vowel marks, Chinese and pinyin, sentences
from their tokens. The one source is src/features/languages/domain/langlib.ts (the language runtime, which replaced engine/langcore.js, is
checked against the same vectors, tests/fixtures/lang-vectors.json); this file hands each call over to it through
noema_core.py (one node process, build/noema-tools.cjs serve, kept for the many small calls). nfc is Python's own
Unicode normalization (the same in both)."""
import os, sys, unicodedata
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import noema_core

def nfc(s): return unicodedata.normalize('NFC', s)
def _lib(name, *args): return noema_core.serve_call('lang.lib', name, *args)

# ---------- the constants, read once from the TypeScript (CELL_POS, TAGS, UD_POS, AR_MARKS, HE_MARKS, TONE_MARKS, MARK_OF, FINALS) ----------
_CONST = None
def __getattr__(name):
    global _CONST
    if name not in ('CELL_POS', 'TAGS', 'UD_POS', 'AR_MARKS', 'HE_MARKS', 'TONE_MARKS', 'MARK_OF', 'FINALS'): raise AttributeError(name)
    if _CONST is None:
        c = noema_core.serve_call('lang.constants')
        tm = {m: (v, t) for m, (v, t) in c['TONE_MARKS'].items()}
        _CONST = {'CELL_POS': set(c['CELL_POS']), 'TAGS': set(c['TAGS']), 'UD_POS': set(c['UD_POS']), 'AR_MARKS': set(c['AR_MARKS']),
                  'HE_MARKS': set(c['HE_MARKS']), 'TONE_MARKS': tm, 'MARK_OF': {vt: m for m, vt in tm.items()}, 'FINALS': list(c['FINALS'])}
    return _CONST[name]

# ---------- feature cells (UniMorph-style) ----------
def cell_parts(cell): return _lib('cell_parts', str(cell))
def canon(cell):
    """'V;PRS;IND;3;SG;FEM' → 'V;3;FEM;IND;PRS;SG' (POS first, the rest sorted) — the order of tags never matters."""
    return _lib('canon', str(cell))
def cell_errors(cell, extra=()): return _lib('cell_errors', str(cell), list(extra))
def cell_has(cell, tags): return _lib('cell_has', str(cell), list(tags))

# ---------- vowel marks (Arabic ḥarakāt, Hebrew niqqud) ----------
def marks_of(lang): return __getattr__('AR_MARKS') if lang == 'ar' else __getattr__('HE_MARKS') if lang == 'he' else set()
def strip_marks(lang, s):
    """The unvocalized spelling: remove the vowel marks (and turn alif waṣla into a plain alif)."""
    return _lib('strip_marks', lang, s)
def has_marks(lang, s): return _lib('has_marks', lang, s)
def letters(s): return _lib('letters', s)

# ---------- Chinese ----------
def is_han(ch): return _lib('is_han', ch)
def pinyin_split(s): return _lib('pinyin_split', s)
def pinyin_tone(syl):
    """'luó' → ('luo', 2); 'bo' → ('bo', 5). Error text instead of a tuple when there are two tone marks."""
    r = _lib('pinyin_tone', syl)
    return r if isinstance(r, str) else tuple(r)
def mark_position(base):
    """Index of the vowel that carries the tone mark: a or e, else the o of ou, else the last vowel."""
    return _lib('mark_position', base)
def pinyin_syllable_errors(syl): return _lib('pinyin_syllable_errors', syl)
def pinyin_numbers_to_marks(s):
    """'hu2 luo2 bo5' / 'lv4' → 'hú luó bo' / 'lǜ'."""
    return _lib('pinyin_numbers_to_marks', s)
def pinyin_marks_to_numbers(s): return _lib('pinyin_marks_to_numbers', s)

# ---------- sentences ----------
def join_tokens(tokens, how):
    """The written sentence from its tokens: 'space' (words separated, punctuation attached to the word before;
    p: 'open' attaches to the word after) or 'none' (Chinese)."""
    return _lib('join_tokens', tokens, how)
def cap_first(s): return _lib('cap_first', s)
