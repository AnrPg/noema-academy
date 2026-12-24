#!/usr/bin/env python3
"""Explanation facades of a language course (D19, docs/language-packs.md §3–§4). No network.

  python3 tools/lang_facade.py extract   <course> [--locale en] [--shown-only] [--out DIR]
  python3 tools/lang_facade.py parity    <course> --locale <loc> [--out DIR] [--strict] [--no-write]
  python3 tools/lang_facade.py lint      <course> [--locale <loc>] [--json] [--strict] [--max N]
  python3 tools/lang_facade.py task      <course> --locale <loc> --tier 1 [--lang L|core|ph:L|typology] [--max-chars 12000] [--out DIR]
  python3 tools/lang_facade.py merge     <course> --locale <loc> <answers.json> … [--by claude]
  python3 tools/lang_facade.py roundtrip <course>
  python3 tools/lang_facade.py fields    <course>            (every registered field: count, chars, tier, kind)

extract    the master (English, inline in the course files) as a facade: facades/en/{core,<L>}.json,
           _phenomena/facades/en/<L>.json, _typology/facades/en.json + facades/en/facade.json. Every note is in it (the
           master is the translators' reference); --shown-only keeps only the notes an English native sees.
           The output is generated and reproducible: it is not committed (.gitignore).
parity     a locale facade against the master: every address present, nothing stale (src = hash of the master text),
           target-language runs preserved; counts per tier / field / language. A locale facade carries EVERY note (R1: the
           folded “From other languages” section is in the explanation language too); the locale's own notes and the
           type / branch / family notes are Tier 1, the notes for other languages Tier 3.
           Writes facades/<loc>/PARITY.md.
lint       the D19 rules: every text field is registered (src/contracts/schemas/noema.langfacade.fields.json); general texts name
           no language outside the course (CLDR names: tools/i18n/langnames/<locale>.json) — provenance cues
           (from / borrowed / via / Proto- / Old …), older stages, varieties of the course languages (Egyptian,
           Cantonese, Swiss German), cuisine / plant / people adjectives (Welsh onion) and quoted glosses are exempt in every
           field, cognates in an etymology too unless they compare with a supported native; English-anchored explanations (“no ‘do’”, “-ing”, “is not ‘the’”) flagged; notes: `for`
           allowed, a note names only its own language, a type note none; every grammar page has the required notes
           (every supported native but the page's own language + type:fusional, type:agglutinating, type:isolating,
           type:polysynthetic, branch:Semitic); R2: notes and comparison-like texts use the structured Markdown subset
           (warnings: a long paragraph without structure, markup outside the subset). With --locale: the facade's texts and notes too.
task       translation chunks for Claude (instructions, the locale's glossary from i18n/glossary/, the items to translate);
           merge writes the answers ({address: text}) into the facade with the master's hash.
roundtrip  extract → strip every registered text → re-apply = byte-identical files (the parity of the English master).

Exit 0 when nothing is wrong (lint: no error; with --strict no warning either), 1 otherwise.

The work is the TypeScript of src/features/languages/domain (facade-text.ts, facade-course.ts, facade-lint.ts,
facade-tasks.ts), run in node through the bridge (noema_core.py → build/noema-tools.cjs, operation lang.facade): this file
keeps the command line and the Python names of the functions (tests/lang_facade.py, validate_lang.py, lang_course.py,
i18n/weblate_facades.py call them) and hands their arguments over. Without node or the bridge it says so and exits 1.
"""
import argparse, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import noema_core

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(HERE)
def _first(*ps):
    return next((p for p in ps if os.path.exists(p)), ps[0])
# the repository (src/contracts/schemas, tools/i18n) or the skill toolkit (schemas/ next to scripts/, scripts/i18n)
REG_PATH = _first(os.path.join(REPO, 'src', 'contracts', 'schemas', 'noema.langfacade.fields.json'), os.path.join(REPO, 'schemas', 'noema.langfacade.fields.json'))
NAMES_DIR = _first(os.path.join(HERE, 'i18n', 'langnames'), os.path.join(REPO, 'i18n', 'langnames'))
GLOSSARY_DIR = os.path.join(REPO, 'i18n', 'glossary')
ENV = {'registry': REG_PATH, 'names': NAMES_DIR, 'glossary': GLOSSARY_DIR}


def _call(name, *args):
    """one function of the TypeScript facades (one node process kept for many calls)"""
    return noema_core.serve_call('lang.facade', name, ENV, *args)


_CONSTANTS = None


def __getattr__(name):   # MASTER, SUPPORTED, LOCALES, TYPES, REQUIRED_GROUPS, GROUP_PREFIXES, TEXT_KINDS: from the TypeScript
    global _CONSTANTS
    if _CONSTANTS is None: _CONSTANTS = _call('constants')
    if name in _CONSTANTS:
        v = _CONSTANTS[name]
        return tuple(v) if name in ('GROUP_PREFIXES', 'TEXT_KINDS') else v
    raise AttributeError(name)


def _abs(p):
    return os.path.abspath(p) if p else p


def _list(x):
    return sorted(x) if isinstance(x, (set, frozenset)) else (list(x) if x is not None else None)


# ---------------------------------------------------------------- the registry and the course's texts
class Registry:
    """The field registry (src/contracts/schemas/noema.langfacade.fields.json) as data: raw, structural keys, records."""
    def __init__(self, path=REG_PATH):
        import json
        with open(path, encoding='utf-8') as f: self.raw = json.load(f)
        self.path = path
        self.structural = set(self.raw.get('structuralKeys') or [])
        self.records = [dict(r) for r in self.raw['records']]

    def field_rows(self):
        return [(r, f) for r in self.records for f in r['fields']]


class Text:
    """A registered text of a course: addr, rec, field, pat, tier, kind, note, for_, prov, file, rel, span (UTF-16 offsets in
    its file), text, facade (scope, name), L, ptr."""
    __slots__ = ('addr', 'rec', 'field', 'pat', 'tier', 'kind', 'note', 'for_', 'prov', 'file', 'rel', 'span', 'text', 'facade', 'L', 'ptr')

    def __init__(self, **kw):
        for k, v in kw.items(): setattr(self, k, v)

    def where(self):
        return f'{self.rel} · {self.addr}'


def _text_in(d):
    return Text(addr=d['addr'], rec=d['rec'], field=d['field'], pat=d['pat'], tier=d['tier'], kind=d['kind'], note=d['note'], for_=d.get('for'),
                prov=d['prov'], file=tuple(d['file']), rel=d['rel'], span=tuple(d['span']), text=d['text'], facade=tuple(d['facade']), L=d.get('L'),
                ptr=tuple(d['ptr']))


def _text_out(t):
    return {'addr': t.addr, 'rec': t.rec, 'field': t.field, 'pat': t.pat, 'tier': t.tier, 'kind': t.kind, 'note': t.note, 'for': t.for_,
            'prov': t.prov, 'file': list(t.file), 'rel': t.rel, 'span': list(t.span), 'text': t.text, 'facade': list(t.facade), 'L': t.L, 'ptr': list(t.ptr)}


def text_hash(text): return _call('text_hash', text)
def locale_lang(loc): return _call('locale_lang', loc)
def shows(loc, for_): return _call('shows', loc, for_)
def tier_of(t, loc): return _call('tier_of', _text_out(t), loc)


def for_locale(texts, loc, all_notes=True):
    texts = list(texts)
    return [texts[i] for i in _call('for_locale', [_text_out(t) for t in texts], loc, all_notes)]


def string_spans(raw):
    """[(path, start, end)] of every string VALUE of a JSON text (object keys excluded); path = keys and indexes."""
    return [(tuple(p), a, b) for p, a, b in _call('string_spans', raw)]


def course_langs(course): return _call('course_langs', _abs(course))


def collect(course, reg=None, langs=None):
    """Every registered text of a course (with the shared phenomena / typology files) and every unregistered string."""
    r = _call('collect', _abs(course), _list(langs))
    return [_text_in(t) for t in r['texts']], [tuple(u) for u in r['unreg']], r['dup']


# ---------------------------------------------------------------- facade files
def load_facade(course, loc, texts, out=None):
    """address → entry, over every facade file the course's texts can live in (+ the manifest, or None)."""
    r = _call('load_facade', _abs(course), loc, [_text_out(t) for t in texts], _abs(out))
    return r['entries'], r['man']


def coverage(texts, entries, loc='en'): return _call('coverage', [_text_out(t) for t in texts], entries, loc)


def write_manifest(course, loc, texts, entries, status, notes, out=None):
    return _call('write_manifest', _abs(course), loc, [_text_out(t) for t in texts], {a: {k: v for k, v in e.items() if k != '_file'} for a, e in entries.items()},
                 status, list(notes), _abs(out))


def extract(course, loc='en', all_notes=True, out=None, reg=None):
    """The master as a facade (all notes unless all_notes=False). → (texts, {file: entries})."""
    r = _call('extract', _abs(course), loc, all_notes, _abs(out))
    return [_text_in(t) for t in r['texts']], {p: d for p, d in r['files']}


# ---------------------------------------------------------------- target-language runs, parity
def starred(s): return _call('starred', s)
def run_kept(r, text, loc=None): return _call('run_kept', r, text)


def runs(t, forms=None, course=(), all_forms=None):
    """The parts of a master text that every locale keeps byte-identical."""
    return _call('runs', {'text': t.text, 'L': getattr(t, 'L', None), 'kind': t.kind}, _list(forms), _list(course), _list(all_forms))


def parity(course, loc, out=None, write=True, reg=None):
    r = _call('parity', _abs(course), loc, _abs(out), write)
    r['problems'] = [tuple(p) for p in r['problems']]
    r['unregistered'] = [tuple(u) for u in r['unregistered']]
    return r


def parity_md(res, limit=60): return _call('parity_md', res)


# ---------------------------------------------------------------- language names, the lint
def names_of(loc): return _call('names_of', loc)


class NameMatcher:
    """Finds names of languages outside the course in a text of one locale. → [(code, name, start, end)]."""
    def __init__(self, loc, course_codes, allow=()):
        self.loc, self.codes, self.allow = loc, list(course_codes), sorted(allow)

    def find(self, text):
        return [tuple(x) for x in _call('names_find', self.loc, self.codes, self.allow, text)]


def provenance_ok(text, start, end): return _call('provenance_ok', text, start, end)
def compared(text, start): return _call('compared', text, start)
def quoted(text, start, end): return _call('quoted', text, start, end)
def historic(text, start, name): return _call('historic', text, start, name)


def exempt(text, start, end, name, course_codes=(), prov_field=False, own=None):
    """Why a name of a language in a text is NOT a comparison with that language (None: it is one, or may be)."""
    return _call('exempt', text, start, end, name, list(course_codes), prov_field, own)


def structure(text): return [tuple(x) for x in _call('structure', text)]
def anchored(text): return _call('anchored', text)


class Finding:
    __slots__ = ('sev', 'cat', 'where', 'msg')

    def __init__(self, sev, cat, where, msg): self.sev, self.cat, self.where, self.msg = sev, cat, where, msg

    def line(self): return f'{self.where}: {self.msg}'

    def json(self): return {'severity': self.sev, 'category': self.cat, 'where': self.where, 'message': self.msg}


def _findings(xs): return [Finding(f['sev'], f['cat'], f['where'], f['msg']) for f in xs]


def typology_world(course):
    """(profiles {code: entry}, families, branches) of _typology/languages.json."""
    p, f, b = _call('typology_world', _abs(course))
    return p, set(f), set(b)


def required_notes(L): return _call('required_notes', L)


def lint(course, loc=None, texts=None, unreg=None, reg=None, langs=None):
    """→ [Finding]. sev: error (the registry) | warn (the D19 content rules) | info."""
    return _findings(_call('lint', _abs(course), loc, None if texts is None else [_text_out(t) for t in texts],
                           None if unreg is None else [list(u) for u in unreg], _list(langs)))


def lint_facade(course, loc, texts): return _findings(_call('lint_facade', _abs(course), loc, [_text_out(t) for t in texts]))


# ---------------------------------------------------------------- translation tasks, merge, round trip
def glossary(loc): return _call('glossary', loc)
def task_instructions(loc, course_langs_names): return _call('task_instructions', loc, course_langs_names)


def make_tasks(course, loc, tiers, only=None, max_chars=12000, out=None, reg=None):
    written, n = _call('make_tasks', _abs(course), loc, sorted(tiers), only, max_chars, _abs(out))
    return [tuple(w) for w in written], n


def merge(course, loc, answer_files, by='claude', reg=None):
    n, bad = _call('merge', _abs(course), loc, [_abs(f) for f in answer_files], by)
    return n, bad


def ascii_style(raw): return _call('ascii_style', raw)
def rewrite(course, entries, blank=False, reg=None, langs=None, styles=None): return _call('rewrite', _abs(course), entries, blank)
def apply_entries(course, entries, reg=None, langs=None, styles=None): return _call('apply_entries', _abs(course), entries)


def roundtrip(course, reg=None):
    """Copy the course (+ _phenomena, _typology) → extract the master → strip → apply → compare bytes. → (ok, report)."""
    ok, rep = _call('roundtrip', _abs(course))
    return ok, rep


# ---------------------------------------------------------------- CLI
def main(argv):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('cmd', choices=['extract', 'parity', 'lint', 'task', 'merge', 'roundtrip', 'fields'])
    ap.add_argument('course')
    ap.add_argument('answers', nargs='*')
    ap.add_argument('--locale', default=None)
    ap.add_argument('--out', default=None)
    ap.add_argument('--shown-only', action='store_true')
    ap.add_argument('--strict', action='store_true')
    ap.add_argument('--no-write', action='store_true')
    ap.add_argument('--json', action='store_true')
    ap.add_argument('--max', type=int, default=40)
    ap.add_argument('--tier', default='1')
    ap.add_argument('--lang', default=None)
    ap.add_argument('--max-chars', type=int, default=12000)
    ap.add_argument('--by', default='claude')
    a = ap.parse_args(argv)
    course = os.path.abspath(a.course.rstrip('/'))
    if not os.path.exists(os.path.join(course, 'course.json')): ap.error(f'{a.course}: not a course folder (course.json missing)')
    try:
        locales = __getattr__('LOCALES')
        if a.locale and a.locale not in locales: ap.error(f'--locale must be one of {", ".join(locales)}')
        if a.cmd == 'parity' and not a.locale: ap.error('parity needs --locale')
        if a.cmd == 'task' and (not a.locale or a.locale == 'en'): ap.error('task needs --locale (not en: the master is written, not translated)')
        if a.cmd == 'merge' and (not a.locale or a.locale == 'en'): ap.error('merge needs --locale (not en)')
        args = dict(vars(a), course=course, out=_abs(a.out), answers=[_abs(f) for f in a.answers])
        r = _call('cli', args, os.getcwd())
    except (noema_core.CoreUnavailable, noema_core.CoreError) as e:
        print('❌', e); return 1
    if r['out']: print(r['out'])
    return r['code']


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
