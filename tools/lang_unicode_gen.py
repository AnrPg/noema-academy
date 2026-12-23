#!/usr/bin/env python3
"""Writes src/features/languages/domain/script-unicode.json: the Unicode facts the script-module check
(src/features/languages/domain/script-check.ts) needs and JavaScript has no API for — which characters are named ARABIC… or
HEBREW… (ranges), the names of the Arabic and Hebrew letters and vowel marks below U+FB50 (for the messages; any other
character is named “?”), and which positional
presentation forms each Arabic letter (or lām-alif) has (FB50–FDFF, FE70–FEFF). Run it again after a Python (Unicode) upgrade:

    python3 tools/lang_unicode_gen.py && npx prettier --write src/features/languages/domain/script-unicode.json"""
import json, os, sys, unicodedata

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'src', 'features', 'languages', 'domain', 'script-unicode.json')
AR_MARKS = set(range(0x064B, 0x0653)) | {0x0670}
HE_MARKS = set(range(0x0591, 0x05BE)) | {0x05BF, 0x05C1, 0x05C2, 0x05C4, 0x05C5, 0x05C7}

def ranges(prefix):
    out, start, prev = [], None, None
    for o in range(0x110000):
        if unicodedata.name(chr(o), '').startswith(prefix):
            if start is None: start = o
            elif o != prev + 1: out.append([start, prev]); start = o
            prev = o
    if start is not None: out.append([start, prev])
    return out

def main():
    names = {}
    for o in range(0x110000):
        c = chr(o); n = unicodedata.name(c, '')
        if not n.startswith(('ARABIC', 'HEBREW')): continue
        if o >= 0xFB50 and o not in AR_MARKS: continue   # presentation forms and mathematical letters: never in a course's text
        if unicodedata.category(c).startswith('L') or o in AR_MARKS or o in HE_MARKS: names[f'{o:04X}'] = n
    pf = {}
    for o in list(range(0xFB50, 0xFE00)) + list(range(0xFE70, 0xFF00)):
        d = unicodedata.decomposition(chr(o))
        if d.startswith('<'):
            tag, *cps = d.split()
            k = ''.join(chr(int(c, 16)) for c in cps); t = tag.strip('<>')
            if t not in pf.setdefault(k, []): pf[k].append(t)
    data = {'unicode': unicodedata.unidata_version, 'ARABIC': ranges('ARABIC'), 'HEBREW': ranges('HEBREW'), 'names': names,
            'presentationForms': {k: sorted(v) for k, v in pf.items()}}
    with open(OUT, 'w', encoding='utf-8') as f: json.dump(data, f, ensure_ascii=False, indent=1); f.write('\n')
    print(OUT, len(names), 'names', len(pf), 'letters with presentation forms')

if __name__ == '__main__': main()
