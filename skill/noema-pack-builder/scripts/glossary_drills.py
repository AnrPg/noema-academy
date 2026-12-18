#!/usr/bin/env python3
"""The drills of the glossary's cards, built by code from the author's kit (references/GLOSSARY.md "The drill kit").

You write per card only what needs research: short, explain, refs (glossary.json) and the kit (glossary.kit.json, never
shipped in the pack):
  {"format": "noema.glossary-kit/v1", "cards": {"cmg": {
      "gist": "what it is, in one line of your own words", "wrongGists": [">= 3 plausible wrong ones, about as long"],
      "does": "what it does or why it matters, in one line", "wrongDoes": [">= 3"],
      "example": "one concrete example, without the term", "wrongExamples": [">= 2"],
      "nearTerms": [">= 3 terms of the field a learner could mistake for it"],
      "cue": "a hint of <= 14 words for the typed drill",
      "wrongExpansions": ["an acronym: >= 2 wrong expansions in the form of the right one"]}}}
This script writes >= 6 drills per card (what it is, what it does, which term the card's summary describes, an example, the
class the ontology puts it under, an acronym's expansion and letters, one typed answer of <= 3 words), with the option
lengths balanced and the answer never in a question, then runs the answer-leak checks of a lesson's choices on them.

  python3 glossary_drills.py DIR                 build, print the notes and the leak findings, write nothing
  python3 glossary_drills.py DIR --write         ... and write the drills into DIR/glossary.json
  python3 glossary_drills.py DIR --locale el [--write]   a translation: translations/el/glossary.json (its words and nodes)
                                                 read with the pack's own cards, and translations/el/glossary.kit.json; only
                                                 the drills of the translation are written
Exit code 1 when a note or a leak finding remains: rewrite the kit field it names and run it again."""
import json, os, sys
HERE = os.path.dirname(os.path.abspath(__file__))
for p in (HERE, os.path.join(HERE, '..', '..', '..', 'tools')):
    if os.path.isfile(os.path.join(p, 'noema_core.py')): sys.path.insert(0, os.path.abspath(p)); break
import noema_core

def rj(p, d=None):
    try:
        with open(p, encoding='utf-8') as f: return json.load(f)
    except FileNotFoundError: return d

def main(a):
    if not a or a[0] in ('-h', '--help'): print(__doc__); return 0
    d = a[0]; loc = a[a.index('--locale') + 1] if '--locale' in a else None
    base = os.path.join(d, 'translations', loc) if loc else d
    gp, kp = os.path.join(base, 'glossary.json'), os.path.join(base, 'glossary.kit.json')
    g, k = rj(gp), rj(kp)
    if g is None: print(f'no {gp}: write the cards first (term, short, explain, refs …)'); return 1
    if k is None: print(f'no {kp}: write the kit of every card (see --help)'); return 1
    onto = rj(os.path.join(d, 'ontology.json'), {}) or {}
    lang = loc or ((rj(os.path.join(d, 'subject.json'), {}) or {}).get('language') or 'en')
    # a translation: its overlay read merged with the pack's own cards (kind, parts, ids), only its drills written back
    basecards = rj(os.path.join(d, 'glossary.json')) if loc else None
    if loc and basecards is None: print(f'no {os.path.join(d, "glossary.json")}: the pack\'s own glossary comes first'); return 1
    r = noema_core.call('glossary.drills', g, onto, k, lang, basecards)
    for n in r['notes']: print('NOTE  ' + n)
    for m in r['leaks']: print('LEAK  ' + m)
    missing = [e.get('id') for e in g.get('entries') or [] if e.get('id') not in (k.get('cards') or {})]
    if missing: print(f'NOTE  no kit yet for {len(missing)} card(s): {", ".join(missing[:20])}{" …" if len(missing) > 20 else ""}')
    print(f'{len(r["built"])} card(s) built, {sum(len(e.get("drills") or []) for e in r["glossary"].get("entries") or [] if e.get("id") in r["built"])} drills')
    if '--write' in a:
        with open(gp, 'w', encoding='utf-8') as f: json.dump(r['glossary'], f, ensure_ascii=False, indent=1)
        print(f'→ {gp}')
    return 1 if (r['notes'] or r['leaks'] or missing) else 0

if __name__ == '__main__': sys.exit(main(sys.argv[1:]))
