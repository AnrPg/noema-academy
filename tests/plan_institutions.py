#!/usr/bin/env python3
"""Checks docs/plan/institutions.plan.json: required fields, unique ids, known dependencies, no cycles, no task before a
task it depends on (phase order; a phase-7 compliance prerequisite may gate an earlier phase), no task started while a
decision that blocks it is open, every feature code covered, every operation introduced by
one task, open decisions block real tasks, and docs/plan/INSTITUTIONS_PLAN.md generated from it."""
import json, pathlib, subprocess, sys, collections

ROOT = pathlib.Path(__file__).resolve().parent.parent
plan = json.loads((ROOT / 'docs/plan/institutions.plan.json').read_text(encoding='utf-8'))
errors = []
REQ = ['id', 'title', 'phase', 'package', 'workstream', 'depends_on', 'codes', 'contexts', 'adrs', 'patterns', 'complexity',
       'risk', 'allowed_paths', 'deliverables', 'operations', 'events', 'acceptance', 'gate_fixture', 'migration', 'rollback',
       'status']
phases = {p['n'] for p in plan['phases']}
tasks = {}
for t in plan['tasks']:
    for k in REQ:
        if k not in t:
            errors.append(f"{t.get('id')}: missing {k}")
    if t['id'] in tasks:
        errors.append(f"duplicate id {t['id']}")
    tasks[t['id']] = t
    if t['complexity'] not in plan['weights']:
        errors.append(f"{t['id']}: complexity {t['complexity']}")
    if t['risk'] not in ('L', 'M', 'H'):
        errors.append(f"{t['id']}: risk {t['risk']}")
    if t['status'] not in plan['rules']['status_values']:
        errors.append(f"{t['id']}: status {t['status']}")
    if t['phase'] not in phases:
        errors.append(f"{t['id']}: phase {t['phase']}")
    if not t['deliverables'] or not t['acceptance'] or not t['gate_fixture']:
        errors.append(f"{t['id']}: needs deliverables, acceptance and a gate fixture")
for t in tasks.values():
    for d in t['depends_on']:
        if d not in tasks:
            errors.append(f"{t['id']}: unknown dependency {d}")
        elif tasks[d]['phase'] > t['phase'] and tasks[d]['phase'] != 7:
            errors.append(f"{t['id']} (phase {t['phase']}) depends on {d} (phase {tasks[d]['phase']})")
    if t['status'] == 'done' and any(tasks[d]['status'] != 'done' for d in t['depends_on'] if d in tasks):
        errors.append(f"{t['id']}: done before its dependencies")
# cycles
state = {}
def visit(i, path):
    if state.get(i) == 1:
        errors.append('cycle: ' + ' -> '.join(path + [i])); return
    if state.get(i) == 2 or i not in tasks:
        return
    state[i] = 1
    for d in tasks[i]['depends_on']:
        visit(d, path + [i])
    state[i] = 2
for i in tasks:
    visit(i, [])
# coverage
cov = collections.defaultdict(list)
for t in tasks.values():
    for c in t['codes']:
        cov[c].append(t['id'])
for c in plan['features']:
    if c not in cov:
        errors.append(f'feature {c} has no task')
for c in cov:
    if c not in plan['features']:
        errors.append(f'unknown feature code {c}')
owner = collections.defaultdict(list)
for t in tasks.values():
    for op in t['operations']:
        owner[op].append(t['id'])
for op, ts in owner.items():
    if len(ts) > 1:
        errors.append(f'operation {op} in several tasks: {ts}')
for d in plan['open_decisions']:
    if d.get('status') not in ('open', 'decided'):
        errors.append(f"decision {d['id']}: status must be open or decided")
    for b in d['blocks']:
        if b not in tasks:
            errors.append(f"decision {d['id']} blocks unknown task {b}")
        elif d.get('status') != 'decided' and tasks[b]['status'] in ('in_progress', 'done'):
            errors.append(f"{b} is {tasks[b]['status']} while decision {d['id']} is still open")
pk = {t for p in plan['packages'] for t in p['tasks']}
if pk != set(tasks):
    errors.append('packages do not list exactly the tasks')
r = subprocess.run([sys.executable, str(ROOT / 'tools/plan_render.py'), '--check'], capture_output=True, text=True)
if r.returncode:
    errors.append(r.stdout.strip() or r.stderr.strip())
if errors:
    print('\n'.join(errors)); sys.exit(1)
print(f'plan ok: {len(tasks)} tasks, {len(plan["features"])} feature codes covered, {len(owner)} operations, no cycles')
