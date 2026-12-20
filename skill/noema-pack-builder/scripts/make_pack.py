#!/usr/bin/env python3
"""Validate a subject folder and build its package for noema-lite.
  python3 make_pack.py SUBJECT_DIR [OUT_DIR]
    → OUT_DIR/<id>.noema.zip   THE PACKAGE: pack.json + sources/<every original file> + activities/<id>/item.h5p (each H5P
                               activity's package)  (default OUT_DIR: /mnt/user-data/outputs or .)
    → SUBJECT_DIR/build/<id>.json   the pack alone (for noema_start_upload / noema_save_pack)
Every source with "file": "sources/<name>" must have that file in SUBJECT_DIR/sources/ (exactly the files the learner
gave — or the parts of a split PDF, one source per part), and every file there must belong to a source.
Exit code 1 (and a list of errors) when anything is wrong — fix and run again. Never deliver a pack that fails."""
import os, sys, json, datetime, hashlib
for _s in (sys.stdout, sys.stderr):   # UTF-8 output on Windows / macOS / Linux alike
    try: _s.reconfigure(encoding='utf-8', errors='replace')
    except Exception: pass
from collections import Counter
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
from noema_lib import load_subject, load_media, PICTURE_FIELDS, load_multimedia, content_hash, package_sources, write_bundle, load_translations, pack_i18n, translation_file, \
    load_activities, fallback_media, hash_part, multimedia_version, ACTIVITIES_FORMAT, load_glossary, glossary_part   # interactive activities (docs/INTERACTIVE.md): activities/activities.json + activities/<id>/
import noema_core   # the content checks: the app's and the connector's own code, run in node (scripts/noema-tools.cjs)
a = sys.argv[1:]
if not a: print(__doc__); sys.exit(1)
sdir = os.path.abspath(a[0])
out_dir = a[1] if len(a) > 1 else ('/mnt/user-data/outputs' if os.path.isdir('/mnt/user-data/outputs') else '.')
meta, sources, chapters, report = load_subject(sdir)
acts, arep = load_activities(sdir)   # None when the subject has no activities/ folder
media, mrep = load_media(sdir, stills=fallback_media(acts))
mmedia, mmrep = load_multimedia(sdir); mrep += mmrep   # videos, audio, animations: media/multimedia.json (references/MULTIMEDIA.md)
gl, onto, gl_tr, gprobs = load_glossary(sdir)   # glossary.json + ontology.json (+ translations/<locale>/glossary.json): every term and acronym of the lessons (CONTENT_SPEC.md Q11, references/GLOSSARY.md)
translations = load_translations(sdir, chapters)   # optional: translations/<locale>/chNN.json (CONTENT_SPEC.md "Packs in several languages")
base_ids, base_chapters = (), ()
try:
    _u = json.load(open(os.path.join(sdir, '.unpacked.json'), encoding='utf-8'))
    base_ids, base_chapters = set(_u.get('sourcesWithFiles') or []), set(_u.get('chapters') or [])
except Exception: pass
sources, files, ferrs, fwarns = package_sources(sdir, sources, chapters, base_ids)
errs = [r for r in report + mrep + arep + gprobs if r.startswith('ERROR')] + ferrs
try:
    requires = noema_core.requires(acts)
    # activities: the registry, the blocks and sim exercises that use it (a block naming an activity that is not there too), and the strings in every language the pack is read in
    ae, aw = noema_core.check_activities({'activities': acts, 'media': media, 'subject': meta, 'chapters': chapters, 'requires': requires}, list(translations))
except noema_core.CoreUnavailable as e: print(f'ERROR {e}'); print('\n✗ the checks could not run — pack NOT written.'); sys.exit(1)
errs += ['activities: ' + x for x in ae]
for w in aw: print('WARN activities: ' + w)
# h5p@1: each .h5p file travels BESIDE the pack (in the .noema.zip as activities/<id>/item.h5p; the connector asks for it as for the
# source files) — checked here like the app and the connector check it: sha256, bytes, the package rules (the h5p@1 checks, src/runtimes/h5p)
def _h5p_bytes(x):
    f = os.path.join(sdir, *str(x.get('entry') or '').split('/'))
    return open(f, 'rb').read() if os.path.isfile(f) else None
h5p_files = {x['entry']: _h5p_bytes(x) for x in (acts or {}).get('items') or [] if isinstance(x, dict) and x.get('runtime') == 'h5p@1' and isinstance(x.get('entry'), str) and _h5p_bytes(x) is not None}
if h5p_files:
    he, hw = noema_core.check_packages({'activities': acts}, sdir)
    errs += ['activities: ' + x for x in he]
    for w in hw: print('WARN activities: ' + w)
for w in mrep + fwarns:
    if w.startswith('WARN'): print(w)
auth = meta.get('authoring') or {}
per_pic = int(auth.get('minExercisesPerPicture', 3)); min_vis = int(auth.get('minVisualPerChapter', 3))
feats = [k for k, v in (meta.get('features') or {}).items() if v]
if int(auth.get('rules', 0)) >= 2:
    # the quality rules (CONTENT_SPEC.md Q1–Q8, docs/PIPELINES.md §4): every chapter needs its knowledge map
    # (map/chNN.json, written BEFORE the exercises) and its second-pass review (review/chNN.json); both go into the pack
    # (chapter.map for the Info window, chapter.review). Errors for packs made by Claude/Gemini, warnings for the learner's own.
    level = 'error' if auth.get('by', 'claude') in ('claude', 'gemini') else 'warn'
    for c in chapters:
        for k, sub in (('map', 'map'), ('review', 'review')):
            f = os.path.join(sdir, sub, c['id'] + '.json')
            if os.path.exists(f):
                try: c[k] = json.load(open(f, encoding='utf-8'))
                except Exception as e: errs.append(f'ERROR {sub}/{c["id"]}.json: invalid JSON ({e})')
    # a translation's knowledge map (translations/<locale>/map/chNN.json) is read by load_translations (noema_lib.py)
    # the same level as the server (noema_finish_upload): an unpacked chapter is checked as strictly as a new one, so no pack passes here and fails there
    # Q0 (gradual introduction) reads the concepts of the other chapters: no concept a later chapter introduces is used early
    slim = [{'id': c['id'], 'map': {'concepts': (c.get('map') or {}).get('concepts') or []}} for c in chapters]
    pos = {c['id']: i for i, c in enumerate(chapters)}
    balance = lambda cid: {'quality': level, 'features': feats, 'rules': int(auth.get('rules', 0)),
                           'before': slim[:pos.get(cid, 0)], 'after': slim[pos.get(cid, 0) + 1:]}
else:
    # older subjects: every exercise type, difficulty and focus tag >= minPerKind times per chapter (CONTENT_SPEC.md, the quantity rules);
    # chapters of an older pack being extended (unpack.py) only warn
    per_kind = int(auth.get('minPerKind', 0))
    balance = lambda cid: ({'balanceWarn' if cid in base_chapters else 'balance': per_kind, 'features': feats} if per_kind else {})
used = Counter(e.get('media') for c in chapters for e in c['exercises'] if e['type'].startswith('img_'))
for m in media:   # (an activity's still picture, its fallback, needs no exercises)
    if used[m] < per_pic and m not in fallback_media(acts): errs.append(f'ERROR media {m}: used by {used[m]} exercise(s); every picture needs >= {per_pic}')
# the authoring check of every chapter, of subject.json and of every translated chapter (validate.py's own code:
# src/features/content/domain/chapter.ts), in ONE run of the bridge (noema_core.py → noema-tools.cjs)
mm = {k: {'w': v['w'], 'h': v['h'], 'regions': v.get('regions'), **{f: v[f] for f in PICTURE_FIELDS if f in v}} for k, v in media.items()}
areg = {a['id']: {k: v for k, v in a.items() if k not in ('html', 'python')} for a in (acts or {}).get('items', []) if isinstance(a, dict) and 'id' in a} if acts else None
base = {'media': mm, 'minVisual': min_vis, **({'activities': areg} if areg is not None else {}), 'multimedia': {k: {'kind': v['kind']} for k, v in mmedia.items()}}
jobs, what = [], []
for c in chapters: jobs.append(('chapter.check', c, {**base, **balance(c['id'])})); what.append(('chapter', c['id']))
if translations or 'i18n' in meta:   # the other languages: subject.i18n, and every translated chapter against its source
    jobs.append(('subject.check', meta, list(translations))); what.append(('subject', 'subject.json'))
for loc, chs in translations.items():
    for c in chs:
        src = next((x for x in chapters if x['id'] == c.get('id')), None)
        if src is None: errs.append(f'ERROR translations/{loc}/{c.get("id")}: not a chapter of the subject'); continue
        jobs.append(('chapter.check', c, {**base, 'source': src})); what.append(('translation', f'translations/{loc}/{c["id"]}'))
try: results = noema_core.batch(jobs)
except noema_core.CoreUnavailable as e: print(f'ERROR {e}'); print('\n✗ the checks could not run — pack NOT written.'); sys.exit(1)
for (kind, w), r in zip(what, results):
    if kind != 'subject':
        S = r['summary']; print(f"{'translations/' + w.split('/')[1] + ': ' if kind == 'translation' else ''}== {w.split('/')[-1]}: {S['sections']} sections, {S['exercises']} exercises ({S['visual']} visual, {S['figures']} figures), {S['playbooks']} playbooks, {S['flashcards']} flashcards, {S['pitfalls']} pitfalls")
    for m in r['warnings']:
        if kind == 'subject' or m.startswith('['): print(f'{w}: WARN: {m}')
    errs += [f'{w}: ERROR: {m}' for m in r['errors']]
if errs:
    print('\n'.join(errs)); print(f'\n✗ {len(errs)} error(s) — pack NOT written.'); sys.exit(1)
counts = {'chapters': len(chapters), 'sections': sum(len(c['sections']) for c in chapters), 'exercises': sum(len(c['exercises']) for c in chapters),
          'playbooks': sum(len(c.get('debug', [])) for c in chapters), 'flashcards': sum(len(c.get('flashcards', [])) for c in chapters),
          'visual': sum(1 for c in chapters for e in c['exercises'] if e['type'].startswith('img_')), 'media': len(media), **({'activities': len(acts['items'])} if acts else {}), **({'multimedia': len(mmedia)} if mmedia else {})}
meta = dict(meta); meta['owner'] = None
pack = {'format': 'noema-pack', 'v': 3, 'subject': meta, 'sources': sources, 'chapters': chapters, 'media': media, 'counts': counts,
        'builtAt': datetime.datetime.now(datetime.timezone.utc).replace(microsecond=0).isoformat(), 'builtWith': 'noema-pack-builder skill'}
if gl: pack['glossary'] = gl   # the glossary and the acronym appendix (the app shows the acronyms first)
if onto: pack['ontology'] = onto   # the map of the field
if acts and acts['items']: pack['activities'] = {'format': ACTIVITIES_FORMAT, 'items': acts['items'], **({'parts': acts['parts']} if acts.get('parts') else {})}; pack['requires'] = requires   # inline, like the pictures (docs/adr/001 D2); activities/_parts with them (§12.8)
if mmedia: pack['multimedia'] = mmedia   # inline, like the pictures (docs/MULTIMEDIA.md)
tr = pack_i18n(pack, translations, external=True)   # pack format v3; each translation in its own file (docs/i18n.md §10)
pack['version'] = content_hash({'s': meta, 'src': sources, 'c': chapters, 'm': {k: v.get('sha') or v.get('url') for k, v in media.items()}, **({'t': tr} if tr else {}), **({'a': hash_part(acts)} if acts and acts['items'] else {}), **({'mv': multimedia_version(mmedia)} if mmedia else {}), **({'g': glossary_part(gl, onto, gl_tr)} if gl or onto else {})})
counts['sourceFiles'] = len(files)
jout = os.path.join(sdir, 'build', meta['id'] + '.json'); os.makedirs(os.path.dirname(jout), exist_ok=True)
trfiles = {loc: translation_file(pack, loc, chs, gl_tr.get(loc)) for loc, chs in translations.items()}
trbytes = {loc: json.dumps(t, ensure_ascii=False, separators=(',', ':')).encode('utf-8') for loc, t in trfiles.items()}   # written after the check below: a refused rebuild leaves the last good package whole
for loc, b in trbytes.items(): pack['translations'][loc]['sha256'] = hashlib.sha256(b).hexdigest()   # the exact file this pack goes with: a stored one that differs is stale (noema_finish_upload re-issues its upload)
# THE UPLOAD'S OWN CHECK, here, before anything is written: the pack and each translation file get the verdict
# noema_finish_upload will give them (checkPack with requireQuality, checkTranslation — the same code), answer leaks and the
# no-knowledge bots included (docs/ANSWER_LEAKS.md §14). A package that leaves the sandbox passes the upload the first time:
# no rejected upload, no second upload and server read of the same pack.
try: final = noema_core.batch([('pack.check', pack, None, {'requireQuality': True})] + [('translation.check', t, pack, {'fresh': True}) for t in trfiles.values()])
except noema_core.CoreUnavailable as e: print(f'ERROR {e}'); print('\n✗ the checks could not run — pack NOT written.'); sys.exit(1)
allerr = [f'ERROR: {m}' for m in final[0]['errors']] + [f'translations/{loc}: ERROR: {m}' for loc, r in zip(trfiles, final[1:]) for m in r['errors']]
ferrs = [m for m in allerr if '[leak.' in m]   # answer leaks and the bots: mandatory here (the glossary, Q11, and the other pack rules: listed below, refused by the upload)
later = [m for m in allerr if m not in ferrs]   # the upload's other pack-level rules: shown, so the package is fixed before it is sent
leakw = [m for r in final for m in r['warnings'] if '[leak.' in m]
for m in leakw[:30]: print(f'WARN: {m}')
if len(leakw) > 30: print(f'WARN: … +{len(leakw) - 30} more answer-leak warnings (scripts/audit.py lists them with the bots)')
# the rules a switch may pause (src/features/content/domain/switches.ts RULE_SWITCHES: pack.glossary, pack.games, pack.engines): their
# issues come back as "[paused]" warnings — listed, so the author still sees them, refused by nothing
pausew = [f'WARN: {m}' for m in final[0]['warnings'] if m.startswith('[paused] ')] + [f'translations/{loc}: WARN: {m}' for loc, r in zip(trfiles, final[1:]) for m in r['warnings'] if m.startswith('[paused] ')]
for m in list(dict.fromkeys(pausew))[:60]: print(m)
if len(pausew) > 60: print(f'WARN: … +{len(pausew) - 60} more [paused] warnings')
for m in dict.fromkeys(later): print(f'UPLOAD WILL REFUSE: {m}')
if later: print('⚠ fix the lines above before uploading: noema_finish_upload refuses the pack with them')
if ferrs:
    print('\n'.join(dict.fromkeys(ferrs))); print(f'\n✗ {len(set(ferrs))} error(s) the upload would refuse — pack NOT written.'); sys.exit(1)
with open(jout, 'w', encoding='utf-8') as f: json.dump(pack, f, ensure_ascii=False, separators=(',', ':'))
for loc, b in trbytes.items():   # build/<id>.tr.<locale>.json: what noema_finish_upload asks for, one file per language
    with open(os.path.join(sdir, 'build', f"{meta['id']}.tr.{loc}.json"), 'wb') as f: f.write(b)
os.makedirs(out_dir, exist_ok=True)
out = os.path.join(out_dir, meta['id'] + '.noema.zip')
write_bundle(out, pack, files, {**{f'translations/{loc}.json': t for loc, t in trfiles.items()}, **h5p_files})
mb = lambda n: f'{n / 1048576:.1f} MB' if n >= 1048576 else f'{n // 1024} KB'
print(f'\n✓ {out}  ({mb(os.path.getsize(out))}) · {counts["chapters"]} chapters · {counts["exercises"]} exercises ({counts["visual"]} visual) · {counts["media"]} pictures · {len(files)} source file(s)')
for sid, p, rel in files: print(f'   📎 {sid}: {rel} ({mb(os.path.getsize(p))})')
for rel, b in h5p_files.items(): print(f'   🧩 {rel} ({mb(len(b))}): an H5P activity, beside the pack (noema_finish_upload asks for it)')
print(f'  pack alone (for the connector upload): {jout}')
for loc in trfiles: print(f'  translation {loc}: ' + os.path.join(sdir, 'build', f"{meta['id']}.tr.{loc}.json"))
if int((meta.get('authoring') or {}).get('rules', 0)) >= 2:   # the languages every new pack gets (CONTENT_SPEC.md; pipeline steps translate + bridges)
    # the languages of its Roadmap when subject.json names them (authoring.languages, docs/CURRICULUM.md §10b), else the pack rules' default
    want_t, _want_b, pairs = noema_core.required_locales(meta.get('language'), (meta.get('authoring') or {}).get('languages')); own = (meta.get('language') or 'en').split('-')[0].lower()
    bdir = lambda src: os.path.join(sdir, 'bridges', *([] if src == own else ['from-' + src]))   # a translation's bridges: bridges/from-<locale>/
    miss_t = [l for l in want_t if l not in translations]
    miss_n = [l for l in want_t if not (((meta.get('i18n') or {}).get(l) or {}).get('title'))]   # the subject's name in each translation (subject.json "i18n")
    miss_b = [f'{a}→{b}' for a, b in pairs if not os.path.exists(os.path.join(bdir(a), b + '.json'))]
    todo = [miss_t and 'translations ' + ', '.join(miss_t) + ' (translations/<locale>/chNN.json)', miss_n and "the subject's name in " + ', '.join(miss_n) + ' (subject.json "i18n": {"<locale>": {title, description, hero, …}})',
            miss_b and '文A bridges ' + ', '.join(miss_b) + ' (bridges/<native>.json from the pack\'s language, bridges/from-<locale>/<native>.json from a translation — after it; tools/bridge.py --from)']
    if any(todo): print('  still to do before the flow ends: ' + '; '.join(x for x in todo if x))
