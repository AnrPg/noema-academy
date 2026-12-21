#!/usr/bin/env python3
"""The blind view of a chapter's exercises, for the blind solve (references/steps/blind_solve.md, Q-rule review.done):
  python3 blind_view.py SUBJECT_DIR [chNN ...]          → build/blind/chNN.json (no key), one per chapter
  python3 blind_view.py check SUBJECT_DIR [chNN ...]    → compares the answers written into build/blind/chNN.json with the key

Each exercise is REBUILT from what the learner sees before answering (an allow-list, never a copy with fields removed): no
answer, explanation, why, fb, ok, to, scores, best, reason, outcome, model, rubric, keywords, solution, fix, trap, cite… ever
reach the view. Lists whose order is the key are shuffled (order's items, match's right sides, a cloze's chips, the label
chips), the same way on every run. Picture exercises point at their PNG of visual_render.js (build/visual/<id>.png) and
number their places as it does.

Every exercise carries "answer": the SHAPE to fill (null or [] where your answer goes) — write your answer there, in the view
file, without opening chapters/. Then `check` grades every filled answer against the key and lists the mismatches, the ones
to judge yourself (free text, a place on a picture) and those left empty, and prints the review/chNN.json "blind" record.
Hand the blind-solver only build/blind/ (and build/visual/): never chapters/, map/ or review/."""
import json, os, random, re, sys
for _s in (sys.stdout, sys.stderr):   # ✓ ✗ on a Windows console (cp1252)
    try: _s.reconfigure(encoding='utf-8', errors='replace')
    except (AttributeError, ValueError): pass

TEXT = ('q', 'code', 'lang', 'asCode', 'unit', 'attach')   # what every exercise shows, when it has it


def rj(p):
    with open(p, encoding='utf-8') as f: return json.load(f)


def shuffled(seed, n):
    """a fixed permutation of range(n) (never the identity when n > 1): the same view on every run"""
    r = random.Random(seed); ix = list(range(n))
    for _ in range(8):
        r.shuffle(ix)
        if n < 2 or ix != list(range(n)): break
    return ix


def media_of(d):
    p = os.path.join(d, 'media', 'media.json')
    if not os.path.exists(p): return {}
    reg = rj(p)
    return {it['id']: it for it in (reg.get('items') or []) if isinstance(it, dict) and 'id' in it}


def regions(e, media):
    m = media.get(e.get('media')) or {}
    return [r for r in (e.get('regions') or m.get('regions') or []) if isinstance(r, dict)]


def targets(e, regs):
    """the places to fill, in the order visual_render.js numbers them"""
    by = {r.get('id'): r for r in regs}
    ids = e['targets'] if isinstance(e.get('targets'), list) else [r.get('id') for r in regs]
    return [by[i] for i in ids if i in by]


def bank(e, tg):
    labels = [r.get('label') for r in tg if r.get('label')] + [x for x in (e.get('distractors') or []) if isinstance(x, str)]
    labels = list(dict.fromkeys(labels))
    return [labels[i] for i in shuffled(str(e.get('id')) + ':bank', len(labels))]


BLANK = re.compile(r'\[\[(.+?)\]\]')


def view(e, media):
    """→ (the blind view of one exercise, its key in the view's own terms)"""
    t = e.get('type'); eid = str(e.get('id'))
    v = {'id': eid, 'type': t}
    for k in TEXT:
        if k in e: v[k] = e[k]
    key = None
    if t in ('mcq', 'odd'):
        v['options'] = e.get('options') or []
        if e.get('multi'): v['multi'] = True
        a = e.get('answer'); v['answer'] = {'picked': []}; key = {'picked': sorted(a if isinstance(a, list) else [a])}
    elif t == 'tf':
        v['answer'] = {'value': None}; key = {'value': e.get('answer')}
    elif t == 'predict':
        if isinstance(e.get('options'), list):
            v['options'] = e['options']; v['answer'] = {'picked': None}; key = {'picked': e.get('answer')}
        else:
            v['answer'] = {'value': None}; key = {'value': e.get('answer'), 'tolerance': e.get('tolerance', 0)}
    elif t == 'order':
        items = e.get('items') or []; ix = shuffled(eid, len(items))
        v['items'] = [items[i] for i in ix]
        v['answer'] = {'order': []}   # the indices of the items above, in the right order
        key = {'order': [ix.index(i) for i in range(len(items))]}
    elif t == 'match':
        pairs = [p for p in (e.get('pairs') or []) if isinstance(p, list) and len(p) == 2]; ix = shuffled(eid, len(pairs))
        v['left'] = [p[0] for p in pairs]; v['right'] = [pairs[i][1] for i in ix]
        v['answer'] = {'links': [None] * len(pairs)}   # for each left item, the index of its right item
        key = {'links': [ix.index(i) for i in range(len(pairs))]}
    elif t == 'bucket':
        items = [i for i in (e.get('items') or []) if isinstance(i, dict)]
        v['buckets'] = e.get('buckets') or []; v['items'] = [i.get('text') for i in items]
        v['answer'] = {'place': [None] * len(items)}   # for each item, the index of its bucket
        key = {'place': [i.get('bucket') for i in items]}
    elif t == 'cloze':
        text = e.get('text') or ''; ans = [m.group(1).split('|') for m in BLANK.finditer(text)]
        n = iter(range(1, len(ans) + 1))
        v['text'] = BLANK.sub(lambda m: f'[[{next(n)}]]', text)
        if isinstance(e.get('bank'), list):
            chips = list(dict.fromkeys([a[0] for a in ans] + [x for x in e['bank'] if isinstance(x, str)]))
            v['chips'] = [chips[i] for i in shuffled(eid, len(chips))]
        if e.get('anyOrder'): v['anyOrder'] = e['anyOrder']
        v['answer'] = {'blanks': [None] * len(ans)}   # the text of blank 1, 2, …
        key = {'blanks': ans, 'anyOrder': e.get('anyOrder') or []}
    elif t == 'spotbug':
        v['lines'] = e.get('lines') or []; v['answer'] = {'lines': []}; key = {'lines': sorted(e.get('bugs') or [])}
    elif t == 'calc':
        v['answer'] = {'value': None}; key = {'value': e.get('answer'), 'tolerance': e.get('tolerance', 0)}
    elif t == 'write':
        v['answer'] = {'text': None}; key = {'keywords': e.get('keywords') or [], 'judge': e.get('solution')}
    elif t == 'free':
        v['answer'] = {'text': None}; key = {'judge': {'model': e.get('model'), 'rubric': e.get('rubric')}}
    elif t == 'flaw':
        v['lines'] = e.get('lines') or []
        v['choices'] = e.get('reasons') or []   # the reasons the learner picks from (no index of the right one)
        v['answer'] = {'lines': [], 'choice': None}
        key = {'lines': sorted(e.get('flaws') or []), 'choice': e.get('reason')}
    elif t == 'case':
        parts, keys = [], []
        for i, p in enumerate(e.get('parts') or []):
            pv, pk = view({**p, 'id': f'{eid}#{i + 1}'}, media); pv.pop('id', None); parts.append(pv); keys.append(pk)
        v['parts'] = parts; v['answer'] = {'parts': [p['answer'] for p in parts]}; key = {'parts': keys}
        for p in parts: p.pop('answer', None)
    elif t == 'inquiry':
        v['options'] = e.get('options') or []; sc = e.get('scores') or []
        v['answer'] = {'picked': None}   # the option that tells you the most
        key = {'picked': sc.index(max(sc)) if sc else None}
    elif t == 'debate':
        sides = [s for s in (e.get('sides') or []) if isinstance(s, dict)]
        v['sides'] = [{'position': s.get('position'), 'counters': s.get('counters') or []} for s in sides]
        v['answer'] = {'strongest': [None] * len(sides)}   # for each side, the index of the strongest objection to it
        key = {'strongest': [s.get('best') for s in sides]}
    elif t == 'tree':
        nodes = e.get('nodes') or {}
        v['start'] = e.get('start')
        v['nodes'] = {nid: {'q': n.get('q'), 'options': [o.get('text') for o in (n.get('options') or [])]} for nid, n in nodes.items()}
        v['answer'] = {'picks': {nid: None for nid in nodes}}   # at each node, the index of the option you would take
        key = {'picks': {nid: next((i for i, o in enumerate(n.get('options') or []) if o.get('ok')), None) for nid, n in nodes.items()}}
    elif t == 'scenario':
        steps = [s for s in (e.get('steps') or []) if isinstance(s, dict)]
        v['steps'] = [{k: s[k] for k in ('prompt', 'code') if k in s} | {'options': [o.get('text') for o in (s.get('options') or [])]} for s in steps]
        v['answer'] = {'picks': [None] * len(steps)}   # at each step, the index of the option you would take
        key = {'picks': [next((i for i, o in enumerate(s.get('options') or []) if o.get('ok')), None) for s in steps]}
    elif t in ('img_drag', 'img_select', 'img_label', 'img_occlusion'):
        tg = targets(e, regions(e, media))
        v['picture'] = f'build/visual/{eid}.png'   # node scripts/visual_render.js SUBJECT_DIR build/visual chNN
        if t == 'img_drag': v['chips'] = bank(e, tg)
        if t == 'img_select':
            shared = bank(e, tg)
            v['options'] = {str(k + 1): (r['options'] if isinstance(r.get('options'), list) else shared) for k, r in enumerate(tg)}
        v['answer'] = {'slots': {str(k + 1): None for k in range(len(tg))}}   # the label of each numbered place
        key = {'slots': {str(k + 1): r.get('label') for k, r in enumerate(tg)}}
        if t == 'img_label':   # typed: the region's other accepted names, and small typos (fuzzy, on by default), as the app grades it
            key['accept'] = {str(k + 1): r['accept'] for k, r in enumerate(tg) if isinstance(r.get('accept'), list)}
            key['fuzzy'] = e.get('fuzzy') is not False
    elif t == 'img_reveal':
        v['picture'] = f'build/visual/{eid}.png'; v['options'] = e.get('options') or []
        if e.get('multi'): v['multi'] = True
        v['answer'] = {'picked': []}; a = e.get('answer'); key = {'picked': sorted(a if isinstance(a, list) else [a])}
    elif t in ('img_hotspot', 'img_sequence'):
        regs = {r.get('id'): r for r in regions(e, media)}
        v['picture'] = f'build/visual/{eid}.png'
        v['answer'] = {'where': None}   # in words: the place(s) to tap (hotspot) or the parts in order (sequence)
        key = {'judge': [regs.get(i, {}).get('label') or i for i in ([e.get('answer')] if not isinstance(e.get('answer'), list) else e['answer'])]}
    else:   # sim and any type to come: solved in its activity (activity_test.py), not here
        v['answer'] = {'note': None}; key = {'judge': 'solve it in its activity'}
    return v, key


def norm(x): return re.sub(r'\s+', ' ', str(x)).strip().lower()


def lev(a, b):
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        cur = [i]
        for j, cb in enumerate(b, 1): cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (ca != cb)))
        prev = cur
    return prev[-1]


def label_ok(label, accept, given, fuzzy):
    """the app's labelMatch (src/features/study/domain/grading/text.ts): the label or an accepted name, small typos when fuzzy"""
    v = norm(given or '')
    if not v: return False
    alts = [norm(x) for x in [label or '', *accept]]
    return v in alts or (fuzzy and any(len(x) >= 4 and lev(x, v) <= max(1, len(x) // 7) for x in alts))


def num(x):
    try: return float(str(x).replace(',', '.').split()[0])
    except (ValueError, IndexError): return None


def grade(t, a, k):
    """→ 'ok' | 'mismatch' | 'judge' | 'empty' for an answer of the view against its key"""
    if not isinstance(a, dict) or all(x in (None, [], '') or (isinstance(x, (list, dict)) and all(y is None for y in (x.values() if isinstance(x, dict) else x))) for x in a.values()):
        return 'empty'
    if 'judge' in k and t != 'write': return 'judge'
    if t == 'case':
        pas = list(a.get('parts') or []); pas += [None] * (len(k['parts']) - len(pas))   # a part left out is a part not answered
        gs = [grade(p.get('type'), pa, pk) for p, pa, pk in zip(k.get('_parts', []), pas, k['parts'])]
        if 'empty' in gs and any(g != 'empty' for g in gs): return 'mismatch'
        return 'mismatch' if 'mismatch' in gs else 'judge' if 'judge' in gs else 'ok' if gs and all(g == 'ok' for g in gs) else 'empty'
    if 'tolerance' in k and 'value' in k and isinstance(k['value'], (int, float)):
        y = num(a.get('value')); return 'ok' if y is not None and abs(y - k['value']) <= (k['tolerance'] or 0) + 1e-12 else 'mismatch'
    if t == 'write':
        txt = norm(a.get('text') or ''); return 'ok' if all(norm(w) in txt for w in k['keywords']) else 'mismatch'
    if t == 'cloze':
        got = [norm(x or '') for x in a.get('blanks') or []]; want = [[norm(y) for y in alts] for alts in k['blanks']]
        if len(got) != len(want): return 'mismatch'
        free = {i for g in k['anyOrder'] for i in g}
        if any(i not in free and got[i] not in want[i] for i in range(len(want))): return 'mismatch'
        for g in k['anyOrder']:   # as the app grades it: one answer per blank (a matching), a repeated answer counts once
            if len({got[i] for i in g}) < len(g): return 'mismatch'
            owner = {}
            def place(gi, seen):
                for b in g:
                    if b in seen or got[gi] not in want[b]: continue
                    seen.add(b)
                    if b not in owner or place(owner[b], seen): owner[b] = gi; return True
                return False
            if not all(place(gi, set()) for gi in g): return 'mismatch'
        return 'ok'
    if t in ('img_drag', 'img_select', 'img_label', 'img_occlusion'):
        s = a.get('slots') or {}
        return 'ok' if all(label_ok(lab, k.get('accept', {}).get(n) or [], s.get(n), k.get('fuzzy', False)) for n, lab in k['slots'].items()) else 'mismatch'
    for f, want in k.items():
        got = a.get(f)
        if f in ('picked', 'lines') and isinstance(want, list): got = sorted(got if isinstance(got, list) else [got])
        if got != want: return 'mismatch'
    return 'ok'


def chapters(d, only):
    """[(chNN, chapter)] as make_pack.py packs them: the chapters with their patches (patches/*.json) applied"""
    here = os.path.dirname(os.path.abspath(__file__))
    for p in (here, os.path.join(here, '..', '..', '..', 'tools')):   # the skill's scripts/, or the repository's tools/
        if os.path.exists(os.path.join(p, 'noema_lib.py')) and p not in sys.path: sys.path.insert(0, p)
    if os.path.exists(os.path.join(d, 'subject.json')):
        from noema_lib import load_subject
        _meta, _src, chs, rep = load_subject(d)
        for x in rep:
            if x.startswith('ERROR'): print(x)
    else:
        cd = os.path.join(d, 'chapters')
        chs = [rj(os.path.join(cd, f)) for f in sorted(os.listdir(cd)) if re.fullmatch(r'ch\d+\.json', f)]
    return [(c['id'], c) for c in chs if isinstance(c, dict) and (not only or c.get('id') in only)]


def make(d, only):
    media = media_of(d); out = os.path.join(d, 'build', 'blind'); os.makedirs(out, exist_ok=True)
    for cid, ch in chapters(d, only):
        exs = [view(e, media)[0] for e in ch.get('exercises') or [] if isinstance(e, dict)]
        doc = {'chapter': cid, 'how': 'Answer every exercise from this file only: fill its "answer" (indices count from 0; '
               'picture places are the numbers of build/visual/<id>.png). Then: python3 scripts/blind_view.py check <dir> ' + cid,
               'exercises': exs}
        with open(os.path.join(out, cid + '.json'), 'w', encoding='utf-8') as f: json.dump(doc, f, ensure_ascii=False, indent=1)
        pics = sum(1 for x in exs if 'picture' in x)
        print(f'✓ build/blind/{cid}.json — {len(exs)} exercises' + (f' ({pics} with a picture: node scripts/visual_render.js {d} build/visual {cid})' if pics else ''))


def check(d, only):
    media = media_of(d); bad = 0
    for cid, ch in chapters(d, only):
        bp = os.path.join(d, 'build', 'blind', cid + '.json')
        if not os.path.exists(bp): print(f'✗ {cid}: no build/blind/{cid}.json (run blind_view.py {d} {cid} first)'); bad += 1; continue
        mine = {x.get('id'): x.get('answer') for x in rj(bp).get('exercises') or []}
        res = {'ok': [], 'mismatch': [], 'judge': [], 'empty': []}
        for e in ch.get('exercises') or []:
            if not isinstance(e, dict): continue
            _, k = view(e, media)
            if e.get('type') == 'case': k['_parts'] = e.get('parts') or []
            g = grade(e.get('type'), mine.get(e.get('id')), k); res[g].append(e.get('id'))
            if g == 'mismatch': print(f'✗ {e.get("id")} ({e.get("type")}): yours {json.dumps(mine.get(e.get("id")), ensure_ascii=False)} · key {json.dumps({x: y for x, y in k.items() if x != "_parts"}, ensure_ascii=False)}')
            if g == 'judge': print(f'? {e.get("id")} ({e.get("type")}): judge yours {json.dumps(mine.get(e.get("id")), ensure_ascii=False)} against {json.dumps(k.get("judge"), ensure_ascii=False)}')
        solved = len(res['ok']) + len(res['mismatch']) + len(res['judge'])
        print(f'{cid}: {len(res["ok"])} right, {len(res["mismatch"])} mismatch(es), {len(res["judge"])} to judge, {len(res["empty"])} not answered'
              + (f' ({", ".join(res["empty"][:50])}{" …" if len(res["empty"]) > 50 else ""})' if res['empty'] else ''))
        print('  review/' + cid + '.json "blind": ' + json.dumps({'solved': solved, 'mismatches': [{'id': i, 'fixed': False} for i in res['mismatch']]}, ensure_ascii=False)
              + '  ← add the judged ones you got wrong; set fixed: true once each key or exercise is fixed')
        bad += len(res['mismatch']) + len(res['empty'])
    return 1 if bad else 0


if __name__ == '__main__':
    a = sys.argv[1:]
    if not a or a[0] in ('-h', '--help'): print(__doc__); sys.exit(1)
    if a[0] == 'check': sys.exit(check(a[1], a[2:]) if len(a) > 1 else 1)
    make(a[0], a[1:])
