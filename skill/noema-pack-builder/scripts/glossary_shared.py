#!/usr/bin/env python3
"""Copy the cards the app's own glossary already has into this pack, each linked to its entry there
(docs/GLOSSARY.md "The app's glossary").

  1. noema_glossary_lookup (items = every term, acronym and symbol of glossary.json, each {term, qid} with its Wikidata
     item when you know it; subject_id = <id>) → curl -o work/<id>/glossary.lookup.json "<the link it gives>"
  2. python3 scripts/glossary_shared.py work/<id>                 what it would copy, term by term (nothing written)
     python3 scripts/glossary_shared.py work/<id> --write         copy them: glossary.json and translations/<loc>/glossary.json

Which entry a card of the term list takes:
  * --skip TERM              none: this pack writes its own card for TERM
  * --pick TERM=ENTRY        that entry (its id, or the first 8 or more characters of it, as the lookup shows it)
  * the entry of the card's Wikidata item (the card's `wikidata`, or the item the lookup was sent): THE match
  * the entry the card was copied from before (its `shared.id`), when the lookup found it again
  * the one meaning the lookup marked `likely` (the only one in this pack's field): read its definition — --skip if it is
    another idea
  Any other word with meanings in the glossary needs --pick or --skip (exit 1 until each has one).

The copy is in this pack's language: the entry's own card when it is written in it, else the entry's words in that language
(its i18n), else the card is not copied (a note says so). It keeps this pack's id and its own `concepts` (also when empty;
the source's concept ids are never carried), gets `shared: {id, hash}` and the entry's `wikidata`, and keeps `related`,
`confusedWith` and `parts[].ref` only where they name a card of this pack. The entry's words in each other language this pack
has go into translations/<loc>/glossary.json (the ids in the pack's order). The entry's place in its own map is printed for
the ontology; ontology.json is not changed.

  --replace                also fill cards that already have their own words (otherwise only empty ones are filled)"""
import argparse, copy, json, os, re, sys, unicodedata

for _s in (sys.stdout, sys.stderr):
    try: _s.reconfigure(encoding='utf-8', errors='replace')
    except Exception: pass


def load(p, default=None):
    try:
        with open(p, encoding='utf-8') as f: return json.load(f)
    except FileNotFoundError: return default


def save(p, v):
    os.makedirs(os.path.dirname(p), exist_ok=True)
    with open(p, 'w', encoding='utf-8') as f: json.dump(v, f, ensure_ascii=False, indent=1); f.write('\n')


def fold(w):
    """the glossary's folding (glossary_share.ts foldWord): no accents, lower case, dashes and spaces as one space"""
    t = ''.join(c for c in unicodedata.normalize('NFD', w or '') if unicodedata.category(c) != 'Mn').lower()
    t = re.sub(r'[\s\u2010-\u2015_-]+', ' ', t)
    return re.sub(r'[^\w ]', '', t).strip()


ACRONYM = re.compile(r'^[A-Z0-9][A-Z0-9-]*[A-Z][A-Z0-9-]*$')


def word_keys(w, exact=None):
    """the keys a written word is found by — the same as glossary_share.ts wordKeys: x:<exact> for an acronym, a symbol or a
    word of one or two characters (K is not k), w:<folded> for the rest (and its singular)"""
    t = (w or '').strip()
    if not t: return []
    if exact is None: exact = len(t) <= 2 or bool(ACRONYM.match(t))
    if exact: return ['x:' + t]
    f = fold(t)
    if not f: return []
    out = ['w:' + f]
    if re.search(r'[a-z]{3}s$', f) and not f.endswith('ss'): out.append('w:' + f[:-1])
    return out


def card_keys(e):
    """a card's keys: its term (exact for an acronym or a symbol), its aliases, its expansion (folded)"""
    out = word_keys(e.get('term'), True if e.get('kind') in ('acronym', 'symbol') else None)
    for a in e.get('aliases') or []:
        if isinstance(a, str): out += word_keys(a)
    if isinstance(e.get('expansion'), str): out += word_keys(e['expansion'], False)
    return set(out)


def asked_keys(w):
    """what a lookup tries for a word: its keys, and the word exactly as written"""
    return set(word_keys(w) + word_keys(w, True))


def written(e):
    return bool((e.get('short') or '').strip() and (e.get('explain') or '').strip())


def lang0(l):
    return (l or 'en').split('-')[0].lower()


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('dir')
    ap.add_argument('--write', action='store_true')
    ap.add_argument('--pick', action='append', default=[])
    ap.add_argument('--skip', action='append', default=[])
    ap.add_argument('--replace', action='store_true')
    ap.add_argument('--lookup', help='the lookup file (default DIR/glossary.lookup.json)')
    a = ap.parse_args(argv)
    gp = os.path.join(a.dir, 'glossary.json')
    g = load(gp)
    if not isinstance(g, dict) or not isinstance(g.get('entries'), list):
        print(f'{gp}: no glossary — write the term list first (pipeline step "ontology")'); return 1
    lp = a.lookup or os.path.join(a.dir, 'glossary.lookup.json')
    lk = load(lp)
    if not isinstance(lk, dict) or lk.get('format') != 'noema-glossary-lookup' or lk.get('v') != 2:
        print(f'no lookup file (or one from an older connector): call noema_glossary_lookup and download what it gives to {lp}'); return 1
    lang = lang0((load(os.path.join(a.dir, 'subject.json'), {}) or {}).get('language'))
    ents = {r['id']: r for r in lk.get('entries') or [] if isinstance(r, dict) and isinstance(r.get('id'), str)}
    # each key a looked-up word was tried by → what the lookup answered for it (exact words stay exact: K is not k)
    asked = {}
    for it in lk.get('items') or []:
        if isinstance(it, dict) and isinstance(it.get('term'), str):
            for k in asked_keys(it['term']): asked.setdefault(k, []).append(it)
    by_qid = {r['qid']: i for i, r in ents.items() if r.get('qid')}

    def entry_ref(ref):
        ref = ref.strip().lower()
        hits = [i for i in ents if i == ref or (len(ref) >= 8 and i.startswith(ref))]
        return hits[0] if len(hits) == 1 else None

    picks = {}
    for p in a.pick:
        t, _, ref = p.partition('=')
        if not (t.strip() and ref.strip()): print(f'--pick {p}: TERM=ENTRY'); return 2
        picks[t.strip()] = ref.strip()
    skips = [s.strip() for s in a.skip if s.strip()]
    entries = g['entries']
    ids = {e.get('id') for e in entries if isinstance(e, dict)}
    plan, open_choices, lines = [], 0, []
    for e in entries:
        if not isinstance(e, dict) or not e.get('id'): continue
        ks = card_keys(e)
        if any(asked_keys(w) & ks for w in skips): lines.append(f'  skip  {e["id"]}: --skip, this pack writes its own card'); continue
        its = []
        for k in ks:
            for it in asked.get(k, []):
                if it not in its: its.append(it)
        meanings = []
        for it in its:
            for m in it.get('meanings') or []:
                if m in ents and m not in meanings: meanings.append(m)
        chosen, why = None, ''
        pk = next((ref for w, ref in picks.items() if asked_keys(w) & ks), None)
        if pk is not None:
            chosen = entry_ref(pk)
            if not chosen:
                lines.append(f'  ✗     {e["id"]}: --pick {pk} is no entry of the lookup file (or not a unique start of one: give more characters)'); open_choices += 1; continue
            why = 'picked'
        if not chosen and e.get('wikidata') in by_qid: chosen, why = by_qid[e['wikidata']], f'its Wikidata item {e["wikidata"]}'
        if not chosen:
            m = next((it['match'] for it in its if it.get('match') in ents), None)
            if m: chosen, why = m, f'its Wikidata item {ents[m].get("qid")}'
        prev = (e.get('shared') or {}).get('id')
        if not chosen and prev in meanings: chosen, why = prev, 'copied before'
        if not chosen:
            lk1 = {it['likely'] for it in its if it.get('likely') in ents}
            if len(lk1) == 1: chosen, why = lk1.pop(), 'likely: the one meaning in this field — check it'
        if not chosen:
            if not meanings: continue
            lines.append(f'  ?     {e["id"]} ({e.get("term")}): {len(meanings)} meaning(s) in the glossary — ' +
                         ' · '.join(f'{i[:8]} “{ents[i].get("expansion") or ents[i].get("term")}” [{ents[i].get("field") or "—"}]' for i in meanings[:6]) +
                         f' → --pick "{e.get("term")}=<entry>" or --skip "{e.get("term")}"'); open_choices += 1; continue
        src = ents[chosen]
        sh = e.get('shared') or {}
        if sh.get('id') == chosen:
            if sh.get('hash') == src.get('hash'): lines.append(f'  =     {e["id"]}: already copied from {chosen[:8]}, unchanged since'); continue
            if not a.replace: lines.append(f'  Δ     {e["id"]}: {chosen[:8]} changed since it was copied — --replace to copy it again'); continue
        elif written(e) and not a.replace:
            lines.append(f'  own   {e["id"]}: has its own words — {chosen[:8]} ({why}) could replace them (--replace)'); continue
        # the card in this pack's language: the entry's own, or its words in that language over it
        base = copy.deepcopy(src.get('card') or {})
        if lang0(src.get('lang')) != lang:
            tr = (src.get('i18n') or {}).get(lang) or next((v for k, v in (src.get('i18n') or {}).items() if lang0(k) == lang), None)
            if not isinstance(tr, dict):
                lines.append(f'  lang  {e["id"]}: {chosen[:8]} is written in {src.get("lang")} and has no words in {lang} — write this card (or translate it)'); continue
            base.update({k: v for k, v in tr.items() if k != 'id'})
        plan.append((e, chosen, src, base, why))
    for e, eid, src, new, why in plan:
        own_concepts = e.get('concepts') if 'concepts' in e else None
        new['id'] = e['id']
        new.pop('concepts', None)
        if own_concepts is not None: new['concepts'] = own_concepts
        new.pop('derived', None)
        if src.get('qid'): new['wikidata'] = src['qid']
        dropped = []
        if isinstance(new.get('related'), list):
            keep = [r for r in new['related'] if r in ids]; dropped += [r for r in new['related'] if r not in ids]; new['related'] = keep
            if not keep: new.pop('related')
        if isinstance(new.get('confusedWith'), list):
            keep = [c for c in new['confusedWith'] if isinstance(c, dict) and c.get('id') in ids]; dropped += [c.get('id') for c in new['confusedWith'] if isinstance(c, dict) and c.get('id') not in ids]; new['confusedWith'] = keep
            if not keep: new.pop('confusedWith')
        for part in new.get('parts') or []:
            if isinstance(part, dict) and part.get('ref') and part['ref'] not in ids: dropped.append(part.pop('ref'))
        new['shared'] = {'id': eid, 'hash': src.get('hash')}
        e.clear(); e.update(new)
        up = '; '.join(f'{u.get("rel")} {u.get("label") or u.get("to")}' for u in (src.get('onto') or {}).get('up') or [])
        lines.append(f'  copy  {e["id"]} ← {eid[:8]} ({why})' + (f' · in its map there: {up}' if up else ''))
        if dropped: lines.append(f'        links to cards this pack lacks were left out: {", ".join(sorted(set(map(str, dropped))))}')
        locs = []
        for loc, w in (src.get('i18n') or {}).items():
            if not isinstance(w, dict) or lang0(loc) == lang: continue
            locs.append(loc)
            tp = os.path.join(a.dir, 'translations', loc, 'glossary.json')
            t = load(tp, None) or {'entries': []}
            have = {x.get('id'): x for x in t.get('entries') or [] if isinstance(x, dict)}
            have[e['id']] = {**w, 'id': e['id']}
            t['entries'] = [have[i] for i in [x.get('id') for x in entries if isinstance(x, dict)] if i in have]
            if a.write: save(tp, t)
        lines.append(f'        translations: {", ".join(sorted(locs)) or "none — translate it with the others"}')
    print(f'{len(plan)} card(s) {"copied" if a.write else "to copy"} from the app\'s glossary' + ('' if a.write else ' (nothing written: --write)'))
    for l in lines: print(l)
    if a.write and plan: save(gp, g)
    if open_choices: print(f'{open_choices} term(s) need --pick or --skip'); return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
