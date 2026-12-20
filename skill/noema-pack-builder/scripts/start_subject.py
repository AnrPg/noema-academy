#!/usr/bin/env python3
"""Create the working folder of a new subject (or of an additive update).
  python3 start_subject.py WORKDIR SUBJECT_ID "Title" [--lang en] [--emoji 📘] [--group other] [--math] [--code] [--by claude|learner]
WORKDIR/<id>/ gets subject.json, sources.json, glossary.json + ontology.json (empty: CONTENT_SPEC.md Q11), chapters/, patches/, media/media.json, sources/, coverage/, map/ (knowledge maps)
and review/ (second-pass reviews). authoring.rules = 3: make_pack.py holds every chapter to the quality rules
(CONTENT_SPEC.md Q1–Q8, references/PIPELINES.md §4)."""
import os, sys, json
for _s in (sys.stdout, sys.stderr):   # UTF-8 output on Windows / macOS / Linux alike
    try: _s.reconfigure(encoding='utf-8', errors='replace')
    except Exception: pass
a = [x.encode('utf-8', 'surrogateescape').decode('utf-8', 'replace') for x in sys.argv[1:]]   # non-UTF-8 terminals
if len(a) < 3: print(__doc__); sys.exit(1)
work, sid, title = a[0], a[1], a[2]
opt = lambda k, d=None: a[a.index(k) + 1] if k in a else d
import re
if not re.fullmatch(r'[a-z0-9][a-z0-9-]{1,60}', sid): sys.exit('SUBJECT_ID: lowercase letters, digits and hyphens only')
d = os.path.join(work, sid)
if os.path.exists(os.path.join(d, 'subject.json')): sys.exit(f'{d} already exists')
for sub in ('chapters', 'patches', 'media', 'sources', 'coverage', 'map', 'review'): os.makedirs(os.path.join(d, sub), exist_ok=True)
json.dump({'id': sid, 'title': title, 'appTitle': f'{title} Quest', 'emoji': opt('--emoji', '📘'), 'group': opt('--group', 'other'), 'description': '', 'language': opt('--lang', 'en'),
           'features': {'math': '--math' in a, 'code': '--code' in a}, 'hero': {'headline': f'Master **{title}**, one bite at a time.', 'mantra': ''}, 'searchExamples': '',
           'authoring': {'minVisualPerChapter': 3, 'minExercisesPerPicture': 3, 'rules': 5, 'by': opt('--by', 'claude')},
           'tutor': {'name': 'Brick', 'avatar': '🦉', 'domain': title, 'prior': '', 'examples': '', 'interviewer': f'an examiner for {title}', 'simulation': '', 'terminology': '', 'examinerRole': f'{title} examiner'}},
          open(os.path.join(d, 'subject.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
json.dump({'sources': [], 'chapters': {}, 'patches': {}}, open(os.path.join(d, 'sources.json'), 'w', encoding='utf-8'), indent=1)
json.dump({'format': 'noema.media/v1', 'items': []}, open(os.path.join(d, 'media', 'media.json'), 'w', encoding='utf-8'), indent=1)
json.dump({'format': 'noema-glossary', 'entries': []}, open(os.path.join(d, 'glossary.json'), 'w', encoding='utf-8'), indent=1)   # every term and acronym of the lessons (CONTENT_SPEC.md Q11), written after the chapters
json.dump({'nodes': [], 'relations': []}, open(os.path.join(d, 'ontology.json'), 'w', encoding='utf-8'), indent=1)   # the map of the field: every card a node
print('created', d)
