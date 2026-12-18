#!/usr/bin/env python3
"""Copy the glossary cards the learner's other packs already have into this pack, each linked to where it came from
(docs/GLOSSARY.md "Shared cards across packs").

  1. noema_glossary_lookup (terms = every term, acronym, symbol, alias and expansion of glossary.json, subject_id = <id>)
     → curl -o work/<id>/glossary.lookup.json "<the link it gives>"
  2. python3 scripts/glossary_shared.py work/<id>                 what it would copy, term by term (nothing written)
     python3 scripts/glossary_shared.py work/<id> --write         copy them: glossary.json and translations/<loc>/glossary.json

A card of the term list is filled from a match when one card of another pack names it (its term, an alias or its expansion
was looked up and found). The copy keeps this pack's id and its `concepts`, gets `shared: {pack, card, hash}`, and keeps
`related`, `confusedWith` and `parts[].ref` only where they name a card of this pack. Its words in every translation the
source has go into translations/<loc>/glossary.json (the ids in the pack's order). The source's place in its own map is
printed for the ontology; ontology.json is not changed.

  --pick TERM=PACK/CARD    which card, when the term has cards in several packs (or to take one the script would not)
  --skip TERM              this pack uses the term in another sense: write its own card
  --replace                also fill cards that already have their own words (otherwise only empty ones are filled)

Exit 1 while a term has cards in more than one pack and no --pick or --skip says which."""
import argparse, copy, json, os, sys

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


def words(e):
    return [w for w in [e.get('term'), *(e.get('aliases') or []), e.get('expansion')] if isinstance(w, str) and w.strip()]


def written(e):
    return bool((e.get('short') or '').strip() and (e.get('explain') or '').strip())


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
    lk = load(a.lookup or os.path.join(a.dir, 'glossary.lookup.json'))
    if not isinstance(lk, dict) or lk.get('format') != 'noema-glossary-lookup':
        print('no lookup file: call noema_glossary_lookup and download what it gives to ' + (a.lookup or os.path.join(a.dir, 'glossary.lookup.json'))); return 1
    me = (load(os.path.join(a.dir, 'subject.json'), {}) or {}).get('id')
    cards = {(r['pack_id'], r['card_id']): r for r in lk.get('cards') or [] if isinstance(r, dict) and r.get('pack_id') != me}
    by_term = {}
    for m in lk.get('matches') or []:
        k = (m.get('pack'), m.get('card'))
        if k in cards and k not in by_term.setdefault(m.get('term'), []): by_term[m['term']].append(k)
    picks = {}
    for p in a.pick:
        t, _, ref = p.partition('=')
        pk, _, cd = ref.partition('/')
        if not (t and pk and cd): print(f'--pick {p}: TERM=PACK/CARD'); return 2
        picks[t.strip()] = (pk.strip(), cd.strip())
    skips = {s.strip() for s in a.skip}
    entries = g['entries']
    ids = {e.get('id') for e in entries if isinstance(e, dict)}
    plan, open_choices, lines = [], 0, []
    for e in entries:
        if not isinstance(e, dict) or not e.get('id'): continue
        ws = words(e)
        if any(w in skips for w in ws): lines.append(f'  skip  {e["id"]}: --skip, this pack writes its own card'); continue
        chosen = next((picks[w] for w in ws if w in picks), None)
        if chosen and chosen not in cards:
            lines.append(f'  ✗     {e["id"]}: --pick {chosen[0]}/{chosen[1]} is not in the lookup file (look it up again)'); open_choices += 1; continue
        found = []
        for w in ws:
            for k in by_term.get(w, []):
                if k not in found: found.append(k)
        prev = (e.get('shared') or {}).get('pack'), (e.get('shared') or {}).get('card')
        if not chosen and prev in found: chosen = prev   # copied before: the same card again
        if not chosen:
            if not found: continue
            hashes = {cards[k]['hash'] for k in found}
            if len(found) > 1 and len(hashes) > 1:
                lines.append(f'  ?     {e["id"]} ({e.get("term")}): cards in {len(found)} packs — ' + ', '.join(f'{p}/{c} “{cards[(p, c)]["card"].get("term")}”' for p, c in found) +
                             f' → --pick "{e.get("term")}=PACK/CARD" or --skip "{e.get("term")}"'); open_choices += 1; continue
            chosen = found[0]   # newest first (the lookup's order); copies of one card have one hash
        src = cards[chosen]
        sh = e.get('shared') or {}
        if sh.get('pack') == chosen[0] and sh.get('card') == chosen[1]:
            if sh.get('hash') == src['hash']: lines.append(f'  =     {e["id"]}: already copied from {chosen[0]}/{chosen[1]}, unchanged since'); continue
            if not a.replace: lines.append(f'  Δ     {e["id"]}: {chosen[0]}/{chosen[1]} changed since it was copied — --replace to copy it again'); continue
        elif written(e) and not a.replace:
            lines.append(f'  own   {e["id"]}: has its own words — {chosen[0]}/{chosen[1]} could replace them (--replace)'); continue
        plan.append((e, chosen, src))
    for e, (pk, cd), src in plan:
        new = copy.deepcopy(src['card'])
        new['id'] = e['id']
        if e.get('concepts'): new['concepts'] = e['concepts']
        new.pop('derived', None)
        dropped = []
        if isinstance(new.get('related'), list):
            keep = [r for r in new['related'] if r in ids]; dropped += [r for r in new['related'] if r not in ids]; new['related'] = keep
            if not keep: new.pop('related')
        if isinstance(new.get('confusedWith'), list):
            keep = [c for c in new['confusedWith'] if isinstance(c, dict) and c.get('id') in ids]; dropped += [c.get('id') for c in new['confusedWith'] if isinstance(c, dict) and c.get('id') not in ids]; new['confusedWith'] = keep
            if not keep: new.pop('confusedWith')
        for part in new.get('parts') or []:
            if isinstance(part, dict) and part.get('ref') and part['ref'] not in ids: dropped.append(part.pop('ref'))
        new['shared'] = {'pack': pk, 'card': cd, 'hash': src['hash']}
        e.clear(); e.update(new)
        up = '; '.join(f'{u.get("rel")} {u.get("label") or u.get("to")}' for u in (src.get('onto') or {}).get('up') or [])
        lines.append(f'  copy  {e["id"]} ← {pk}/{cd}' + (f' · in its map there: {up}' if up else ''))
        if dropped: lines.append(f'        links to cards this pack lacks were left out: {", ".join(sorted(set(map(str, dropped))))}')
        for loc, w in (src.get('i18n') or {}).items():
            if not isinstance(w, dict): continue
            tp = os.path.join(a.dir, 'translations', loc, 'glossary.json')
            t = load(tp, None) or {'entries': []}
            have = {x.get('id'): x for x in t.get('entries') or [] if isinstance(x, dict)}
            have[e['id']] = {**w, 'id': e['id']}
            t['entries'] = [have[i] for i in [x.get('id') for x in entries if isinstance(x, dict)] if i in have]
            if a.write: save(tp, t)
        lines.append(f'        translations: {", ".join(sorted((src.get("i18n") or {}).keys())) or "none — translate it with the others"}')
    print(f'{len(plan)} card(s) {"copied" if a.write else "to copy"} from other packs' + ('' if a.write else ' (nothing written: --write)'))
    for l in lines: print(l)
    if a.write and plan: save(gp, g)
    if open_choices: print(f'{open_choices} term(s) need --pick or --skip'); return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
