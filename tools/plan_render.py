#!/usr/bin/env python3
"""Render docs/plan/<name>.plan.json into docs/plan/<NAME>_PLAN.md (Greek): phases, task tables, dependency graph,
critical path, parallel waves and feature coverage. The JSON is the source; the Markdown is generated.

  python3 tools/plan_render.py                 # write docs/plan/INSTITUTIONS_PLAN.md
  python3 tools/plan_render.py --check         # exit 1 if the Markdown is out of date
"""
import json, sys, pathlib, collections

ROOT = pathlib.Path(__file__).resolve().parent.parent
PLAN = ROOT / 'docs/plan/institutions.plan.json'
OUT = ROOT / 'docs/plan/INSTITUTIONS_PLAN.md'


def analyse(plan):
    tasks = {t['id']: t for t in plan['tasks']}
    level, state = {}, {}

    def lv(i):
        if state.get(i) == 1:
            raise ValueError(f'cycle at {i}')
        if i in level:
            return level[i]
        state[i] = 1
        v = 1 + max([lv(d) for d in tasks[i]['depends_on']] or [-1])
        state[i] = 2
        level[i] = v
        return v

    for i in tasks:
        lv(i)
    w = plan['weights']
    best = {}

    def cp(i):
        if i not in best:
            prev = max((cp(d) for d in tasks[i]['depends_on']), key=lambda x: x[0], default=(0, []))
            best[i] = (prev[0] + w[tasks[i]['complexity']], prev[1] + [i])
        return best[i]

    critical = max((cp(i) for i in tasks), key=lambda x: (x[0], x[1]))
    return tasks, level, critical


def esc(s):
    return str(s).replace('|', '\\|').replace('\n', ' ')


def render(plan):
    tasks, level, critical = analyse(plan)
    crit = set(critical[1])
    o = []
    w = o.append
    w('# Σχέδιο υλοποίησης: ιδρύματα, πράκτορες μάθησης και επιμόρφωση')
    w('')
    w('> Παράγεται από το `docs/plan/institutions.plan.json` με `python3 tools/plan_render.py`. Μην το αλλάζεις με το χέρι: '
      'άλλαξε το JSON και ξανατρέξε. Το `tests/plan_institutions.py` ελέγχει τον γράφο, την κάλυψη και ότι το αρχείο είναι ενημερωμένο.')
    w('')
    s = plan['sources']
    w(f"Πηγές: [λειτουργίες]({s['features']}) (κλειδωμένο), [20 άξονες]({s['axes']}) (κλειδωμένο), "
      f"[έλεγχος παιδαγωγικής]({s['pedagogy_audit']}) (κλειδωμένο), [αρχιτεκτονική]({s['architecture']}), "
      f"[λεπτομέρειες ανά λειτουργία]({s['feature_details']}), [κατάλογος συμβολαίων]({s['contracts']}).")
    w('')
    n_ops = len({op for t in tasks.values() for op in t['operations']})
    n_ev = len({e for t in tasks.values() for e in t['events']})
    w(f"Σύνολο: {len(tasks)} εργασίες σε {len(plan['packages'])} πακέτα και {len(plan['phases'])} φάσεις, "
      f"{len(plan['features'])} κωδικοί λειτουργιών, {n_ops} λειτουργίες API/MCP, {n_ev} γεγονότα. Κατάσταση: {plan['status']}.")
    w('')
    w('## Κανόνες')
    w('')
    for k, v in plan['rules'].items():
        if isinstance(v, str):
            w(f'- **{k}**: {v}')
    w('')
    w('## Φάσεις')
    w('')
    w('| Φάση | Τίτλος | Εργασίες | Βάρος | Σημείωση |')
    w('| --- | --- | --- | --- | --- |')
    for p in plan['phases']:
        ts = [t for t in tasks.values() if t['phase'] == p['n']]
        wt = sum(plan['weights'][t['complexity']] for t in ts)
        w(f"| {p['n']} | {p['title']} | {len(ts)} | {wt} | {p['note']} |")
    w('')
    w('## Γράφος εξαρτήσεων πακέτων')
    w('')
    pkg_of = {t['id']: t['package'] for t in tasks.values()}
    edges = sorted({(pkg_of[d], pkg_of[t['id']]) for t in tasks.values() for d in t['depends_on'] if pkg_of[d] != pkg_of[t['id']]})
    w('```mermaid')
    w('flowchart LR')
    for p in plan['packages']:
        w(f"  {p['id']}[\"{p['id']} {p['title']}\"]")
    for a, b in edges:
        w(f'  {a} --> {b}')
    w('```')
    w('')
    w('## Γράφος εξαρτήσεων εργασιών')
    w('')
    w('Οι εργασίες του κρίσιμου μονοπατιού έχουν έντονο περίγραμμα.')
    w('')
    w('```mermaid')
    w('flowchart TB')
    for p in plan['phases']:
        w(f"  subgraph PH{p['n']}[\"Φάση {p['n']}: {p['title']}\"]")
        for t in sorted((t for t in tasks.values() if t['phase'] == p['n']), key=lambda t: (level[t['id']], t['id'])):
            nid = t['id'].replace('-', '_')
            w(f"    {nid}[\"{t['id']}<br/>{esc(t['title'])}\"]")
        w('  end')
    for t in tasks.values():
        for d in t['depends_on']:
            w(f"  {d.replace('-', '_')} --> {t['id'].replace('-', '_')}")
    w('  classDef crit stroke-width:3px')
    w('  class ' + ','.join(i.replace('-', '_') for i in critical[1]) + ' crit')
    w('```')
    w('')
    w(f"## Κρίσιμο μονοπάτι (βάρος {critical[0]})")
    w('')
    w(' → '.join(f'`{i}`' for i in critical[1]))
    w('')
    w('## Κύματα παράλληλης εργασίας')
    w('')
    w('Το κύμα δείχνει το νωρίτερο σημείο που μπορεί να ξεκινήσει μια εργασία με βάση μόνο τις εξαρτήσεις της. Εργασίες του ίδιου κύματος '
      'δεν εξαρτώνται η μία από την άλλη και τρέχουν παράλληλα. Οι φάσεις κυκλοφορούν με τη σειρά τους: εργασία επόμενης φάσης σε νωρίτερο '
      'κύμα σημαίνει ότι μπορεί να προετοιμαστεί νωρίτερα, όχι να κυκλοφορήσει πριν από τη φάση της.')
    w('')
    w('| Κύμα | Εργασίες |')
    w('| --- | --- |')
    waves = collections.defaultdict(list)
    for i, l in level.items():
        waves[l].append(i)
    for l in sorted(waves):
        w(f"| {l + 1} | {', '.join(f'`{i}`' for i in sorted(waves[l]))} |")
    w('')
    w('## Εργασίες ανά φάση')
    for p in plan['phases']:
        ts = sorted((t for t in tasks.values() if t['phase'] == p['n']), key=lambda t: (level[t['id']], t['id']))
        if not ts:
            continue
        w('')
        w(f"### Φάση {p['n']}: {p['title']}")
        w('')
        w('| Εργασία | Προαπαιτεί | Κωδικοί | Παραδοτέα | Αποδοχή και πύλη | Μέγεθος, κίνδυνος |')
        w('| --- | --- | --- | --- | --- | --- |')
        for t in ts:
            star = ' ★' if t['id'] in crit else ''
            w(f"| **{t['id']}**{star} {esc(t['title'])} | {', '.join(t['depends_on']) or '—'} | {', '.join(t['codes']) or '—'} | "
              f"{esc('; '.join(t['deliverables']))} | {esc(t['acceptance'])} Πύλη: {esc(t['gate_fixture'])} | {t['complexity']}, {t['risk']} |")
    w('')
    w('## Λεπτομέρειες εργασιών')
    for t in sorted(tasks.values(), key=lambda t: (t['phase'], level[t['id']], t['id'])):
        w('')
        w(f"### {t['id']} {t['title']}")
        w('')
        w(f"- Φάση {t['phase']}, πακέτο {t['package']}, ροή εργασίας `{t['workstream']}`, μέγεθος {t['complexity']}, κίνδυνος {t['risk']}.")
        w(f"- Προαπαιτεί: {', '.join(f'`{d}`' for d in t['depends_on']) or '—'}.")
        w(f"- Contexts: {', '.join(t['contexts'])}. ADR: {', '.join(t['adrs'])}. Μοτίβα: {', '.join(t['patterns'])}.")
        w(f"- Αρχεία: {', '.join(f'`{p}`' for p in t['allowed_paths'])}.")
        if t['operations']:
            w(f"- Λειτουργίες ({len(t['operations'])}): {', '.join(f'`{x}`' for x in t['operations'])}.")
        if t['events']:
            w(f"- Γεγονότα ({len(t['events'])}): {', '.join(f'`{x}`' for x in t['events'])}.")
        w(f"- Παραδοτέα: {'; '.join(t['deliverables'])}.")
        w(f"- Αποδοχή: {t['acceptance']}")
        w(f"- Πύλη: {t['gate_fixture']}")
        w(f"- Μετάβαση: {t['migration']}")
        w(f"- Επαναφορά: {t['rollback']}")
    w('')
    w('## Κάλυψη λειτουργιών')
    w('')
    cov = collections.defaultdict(list)
    for t in tasks.values():
        for c in t['codes']:
            cov[c].append(t['id'])
    w('| Κωδικός | Εργασίες |')
    w('| --- | --- |')
    for c in plan['features']:
        w(f"| {c} | {', '.join(sorted(cov[c]))} |")
    w('')
    w('## Ανοιχτές αποφάσεις')
    w('')
    w('| # | Ερώτηση | Πρόταση | Μπλοκάρει | Κατάσταση |')
    w('| --- | --- | --- | --- | --- |')
    for d in plan['open_decisions']:
        w(f"| {d['id']} | {d['question']} | {d['proposal']} | {', '.join(d['blocks'])} | {d.get('status', 'open')} |")
    w('')
    return '\n'.join(o)


def main():
    plan = json.loads(PLAN.read_text(encoding='utf-8'))
    md = render(plan)
    if '--check' in sys.argv:
        if not OUT.exists() or OUT.read_text(encoding='utf-8') != md:
            print(f'{OUT.relative_to(ROOT)} is out of date: run python3 tools/plan_render.py')
            sys.exit(1)
        print('plan markdown up to date')
        return
    OUT.write_text(md, encoding='utf-8')
    print(f'wrote {OUT.relative_to(ROOT)}')


if __name__ == '__main__':
    main()
