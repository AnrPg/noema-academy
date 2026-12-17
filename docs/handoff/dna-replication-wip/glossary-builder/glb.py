# Glossary builder: compact card DSL -> glossary.json entries, with self-checks.
import json, re, hashlib, sys

CARDS = []

def W(title):  # English Wikipedia ref
    return ("Wikipedia: " + title.replace('_', ' '), "https://en.wikipedia.org/wiki/" + title)

def C(id, kind, term, short, explain, cat, drills, refs, aliases=(), concepts=(), related=(),
      confused=(), expansion=None, parts=(), mnemonic=None, domain=False):
    CARDS.append(dict(id=id, kind=kind, term=term, short=short, explain=explain, cat=cat, drills=drills,
                      refs=refs, aliases=list(aliases), concepts=list(concepts), related=list(related),
                      confused=list(confused), expansion=expansion, parts=list(parts), mnemonic=mnemonic,
                      domain=domain))

def _norm(s):
    return re.sub(r'\s+', ' ', s.lower()).strip()

FIX = []   # (card id, question substring, new wrong list or None, new right or None, new question or None)

def fix(cid, qs, wrong=None, right=None, q=None):
    FIX.append((cid, qs, wrong, right, q))

def _apply_fixes(problems):
    for cid, qs, wrong, right, q in FIX:
        hit = False
        for c in CARDS:
            if c['id'] != cid: continue
            for i, d in enumerate(c['drills']):
                if qs in d[1]:
                    d = list(d); hit = True
                    if d[0] == 'c':
                        if wrong is not None: d[3] = wrong
                        if right is not None: d[2] = right
                    else:
                        if right is not None: d[2] = right
                    if q is not None: d[1] = q
                    c['drills'][i] = tuple(d)
        if not hit: problems.append(f'fix miss: {cid} {qs}')

def build(problems):
    _apply_fixes(problems)
    ids = {c['id'] for c in CARDS}
    out = []
    for c in CARDS:
        e = {"id": c['id'], "kind": c['kind'], "term": c['term']}
        if c['aliases']: e['aliases'] = c['aliases']
        if c['expansion']:
            e['expansion'] = c['expansion']
            ps = []
            for p in c['parts']:
                part, stands, what, ref = (list(p) + [None, None])[:4]
                d = {"part": part, "stands": stands}
                if what: d['what'] = what
                if ref: d['ref'] = ref
                ps.append(d)
            e['parts'] = ps
        e['short'] = c['short']; e['explain'] = c['explain']; e['category'] = c['cat']
        if c['concepts']: e['concepts'] = c['concepts']
        if c['related']: e['related'] = c['related']
        if c['confused']: e['confusedWith'] = [{"id": i, "why": w} for i, w in c['confused']]
        if c['mnemonic']: e['mnemonic'] = c['mnemonic']
        if c['domain']: e['domain'] = True
        dr = []
        qs = []
        for i, d in enumerate(c['drills']):
            if d[0] == 'c':
                _, q, right, wrong, why = d
                opts = list(wrong)
                pos = int(hashlib.md5((c['id'] + q).encode()).hexdigest(), 16) % (len(opts) + 1)
                opts.insert(pos, right)
                dr.append({"q": q, "a": right, "options": opts, "why": why})
                if len(set(map(_norm, opts))) != len(opts): problems.append(f"{c['id']} d{i}: duplicate option")
            else:
                _, q, a, why = d
                dr.append({"q": q, "a": a, "why": why})
                if len(a.split()) > 3: problems.append(f"{c['id']} d{i}: typed answer > 3 words: {a!r}")
            qs.append(q)
        for i, d in enumerate(dr):
            a = _norm(d['a'])
            for j, q in enumerate(qs):
                if len(a) >= 4 and a in _norm(q) and len(a.split()) <= 3:
                    problems.append(f"{c['id']}: answer of d{i} {d['a']!r} is inside question d{j}")
        e['drills'] = dr
        e['refs'] = [{"title": t, "url": u} for t, u in c['refs']]
        # checks
        if not (30 <= len(c['short']) <= 320): problems.append(f"{c['id']}: short is {len(c['short'])} chars")
        nw = len(c['explain'].split())
        if nw < 62: problems.append(f"{c['id']}: explain has {nw} words")
        if len(dr) < 6: problems.append(f"{c['id']}: {len(dr)} drills")
        if sum(1 for d in dr if 'options' in d) * 2 < len(dr): problems.append(f"{c['id']}: too few choices")
        for r in c['related']:
            if r not in ids: problems.append(f"{c['id']}: related {r} missing")
        for r, _ in c['confused']:
            if r not in ids: problems.append(f"{c['id']}: confused {r} missing")
        for p in c['parts']:
            ref = (list(p) + [None, None])[3]
            if ref and ref not in ids: problems.append(f"{c['id']}: part ref {ref} missing")
        out.append(e)
    if len(ids) != len(CARDS): problems.append("duplicate ids")
    return out
