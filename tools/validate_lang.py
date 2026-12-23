#!/usr/bin/env python3
"""Validate a language course (docs/LANGUAGES.md §4 and §11). No network, no dependencies.

  python3 tools/validate_lang.py <course-dir> [--lang de] [--strict] [--d19-lenient] [--json] [--batch fd.00,fd.01] [--alone]

Without --strict a course may be unfinished: a node without its lexicon file in a language is “not prepared yet”
and a frame without a sentence is reported as a warning. --strict (the tests, a finished course) makes both errors.
--lang checks one language only (the language-neutral core is always checked).
--batch: while a content batch is written, only the listed nodes must have a word (or an absent entry) for every concept.
The parallel order (D13, a hard constraint) is checked against every language of this course, the path of every
language type, and every language of the other courses in the same folder (library/languages/*); --alone skips the others.
D19 (taught through the learner's native language, docs/language-packs.md): every grammar page has notes for every
supported native but its own language + type:fusional / agglutinating / isolating / polysynthetic + branch:Semitic, and
the lint of tools/lang_facade.py runs over every learner text (word profiles, phenomena, typology, quiz, facts, seeAlso,
function titles …: no language outside the course, no English-anchored explanation, every text field registered).
Supported natives (R1, 2026-10-11): en el ru fr ar de hi zh ja it es sq pt tr.
R2: notes and comparison-like texts (pitfalls, subtleties, fun facts, feeling) use the structured Markdown subset —
a note over ~220 characters in one paragraph, or markup outside the subset (headings, links, HTML, tables, code), is a
WARNING (never an error, not even with --d19-strict).
R3: the first step of a language is the exhaustive map of its word parameters — lang/<L>/WORD_PARAMETERS.md (a section
per part of speech naming every parameter of wordFeatures) and wordFeatures with prominent / order; every word states
every parameter of its part of speech (a value or {"none": "<why>"}: an ERROR); the map covers the checklist of the
language's type and typological profile (R3_CHECKLIST, R3_TYPE: warnings; wordFeaturesChecklist says why an item is
not a word parameter).
These D19 rules and the R3 map file are ERRORS (since 2026-10-11: the library course passes them). --d19-lenient (or
"d19": "lenient" in course.json — only for a pre-D19 test fixture such as tests/fixtures/lang-mini) makes them warnings;
--d19-strict (the old switch, kept) makes them errors even then.

Exit 0 when valid, 1 with the list of problems otherwise. Every check here has a negative test in tests/lang_validate.py.

The checks are the TypeScript of src/features/languages/domain (validate.ts and the files it imports), run in node through
the bridge (noema_core.py → build/noema-tools.cjs, operation lang.validate): this file only hands its arguments over, then
runs the lint of tools/lang_facade.py (D19) over every learner text, as before. Without node or the bridge it says so and
exits 1: a course is never left unchecked.
"""
import json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import noema_core

# the repository's (or the toolkit's) library/languages: its _typology and _phenomena, read when a course has none next to it
SHARED = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'library', 'languages')
REPO_PHENOMENA = os.path.join(SHARED, '_phenomena')
TYPOLOGIES = {'isolating', 'agglutinating', 'fusional', 'polysynthetic'}   # D10: one path of foundation lessons per type
D19_NATIVES = ['en', 'el', 'ru', 'fr', 'ar', 'de', 'hi', 'zh', 'ja', 'it', 'es', 'sq', 'pt', 'tr']   # supported natives = the UI locales' languages


class V:
    """The problems of a check: errors and warnings, each "where: message"."""
    def __init__(self, root):
        self.root = root; self.errors = []; self.warns = []
    def E(self, where, msg): self.errors.append(f'{where}: {msg}')
    def W(self, where, msg): self.warns.append(f'{where}: {msg}')


def validate(root, only=None, strict=True, batch=None, peers=None, d19_strict=False, d19_lenient=False):
    """peers: the other courses whose language paths this one must agree with (D13); default: the course folders next to it.
    The D19 rules (required notes, the lint of every learner text, the R3 map file) are errors; d19_lenient (or course.json
    "d19": "lenient", a pre-D19 fixture) makes them warnings; d19_strict makes them errors whatever the course says."""
    v = V(root)
    r = noema_core.call('lang.validate', root, {'only': only, 'strict': bool(strict), 'batch': sorted(batch) if batch else None,
                                                'peers': list(peers) if peers is not None else None, 'd19Strict': bool(d19_strict),
                                                'd19Lenient': bool(d19_lenient), 'shared': SHARED})
    v.errors, v.warns = r['errors'], r['warnings']
    if not r['loaded']: return v
    D19 = v.W if r['lenient'] else v.E
    # D19: the lint of every learner text (tools/lang_facade.py) — the required notes are checked above
    try:
        import lang_facade
        for f in lang_facade.lint(root):
            if f.cat == 'required' or f.sev == 'info': continue
            if only and f'/lang/{only}/' not in f.where and f'_phenomena/{only}.json' not in f.where: continue   # --lang: that language's files only
            if f.cat in ('structure', 'markup'): v.W(f.where, f'{f.msg} (R2 {f.cat})'); continue   # R2: a warning, never an error (docs/language-packs.md §2.3)
            D19(f.where, f'{f.msg} (D19 {f.cat})')
    except Exception as e:   # the lint must never hide the other checks
        v.W('D19 lint', f'not run ({e.__class__.__name__}: {e})')
    return v


def check_phenomena(v, L, path):
    """The catalogue of phenomena of language L at path → its phenomenon ids (its problems go into v)."""
    r = noema_core.call('lang.phenomena', L, path, v.root, SHARED)
    v.errors += r['errors']; v.warns += r['warnings']
    return set(r['ids'])


def phenomena_path(root, L):
    """The catalogue of phenomena of language L (§4.11): next to the course (library/languages/_phenomena), else the repo's."""
    return noema_core.call('lang.phenomenaPath', root, L, SHARED)


def world(root):
    """The shared typology next to the course (or the repo's): (features {id: {values}}, profiles {code: entry}, families, reference codes)."""
    r = noema_core.call('lang.world', root, SHARED)
    if r['features'] is None: return None, {}, set(), []
    return {k: set(x) for k, x in r['features'].items()}, r['profiles'], set(r['families']), r['ref']


def course_paths(root, label=None):
    """The teaching path of every language of the course at root and of every language type: [(name, [(node id, {items})])]."""
    return [(n, [(nid, set(g)) for nid, g in steps]) for n, steps in noema_core.call('lang.coursePaths', root, label)]


def order_conflicts(paths, mine=None, limit=12):
    """Pairs of subjects taught in opposite orders by two paths, then cycles through three or more paths → [message]"""
    return noema_core.call('lang.orderConflicts', [[n, [[nid, sorted(g)] for nid, g in steps]] for n, steps in paths], mine, limit)


def main(a):
    if not a: print(__doc__); sys.exit(2)
    batch = set(a[a.index('--batch') + 1].split(',')) if '--batch' in a else None   # a content batch in progress: only these nodes must be complete
    peers = [] if '--alone' in a else None   # --alone: skip the comparison with the other courses (D13)
    try:
        v = validate(a[0], a[a.index('--lang') + 1] if '--lang' in a else None, '--strict' in a, batch, peers, d19_strict='--d19-strict' in a, d19_lenient='--d19-lenient' in a)
    except (noema_core.CoreUnavailable, noema_core.CoreError) as e: print('❌', e); sys.exit(1)
    if '--json' in a: print(json.dumps({'errors': v.errors, 'warnings': v.warns}, ensure_ascii=False, indent=1))
    else:
        for e in v.errors: print('❌', e)
        for w in v.warns: print('⚠️ ', w)
        print(f'{"✅ valid" if not v.errors else "❌ " + str(len(v.errors)) + " problem(s)"} — {a[0]}')
    sys.exit(1 if v.errors else 0)

if __name__ == '__main__': main(sys.argv[1:])
