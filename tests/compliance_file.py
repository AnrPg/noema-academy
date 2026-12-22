#!/usr/bin/env python3
"""Checks the AI Act technical file (docs/compliance/): every high-risk code of high_risk.json has a section
"### <code>" in TECHNICAL_FILE.md with a Status line (planned, built, in service); a code whose plan task is done has a
section that is no longer "planned"; the file names articles 9-15, 17, 27, 72 and 73; DPIA.md exists."""
import json, pathlib, re, sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
C = ROOT / 'docs' / 'compliance'
hr = json.loads((C / 'high_risk.json').read_text(encoding='utf-8'))['codes']
text = (C / 'TECHNICAL_FILE.md').read_text(encoding='utf-8')
plan = json.loads((ROOT / 'docs' / 'plan' / 'institutions.plan.json').read_text(encoding='utf-8'))
done = {c for t in plan['tasks'] if t['status'] == 'done' for c in t['codes']}
errors = []
sections = {m.group(1): m.group(2) for m in re.finditer(r'^### (\S+)\n(.*?)(?=^### |\Z)', text, re.M | re.S)}
for code in hr:
    s = sections.get(code)
    if s is None:
        errors.append(f'TECHNICAL_FILE.md: no section for {code}'); continue
    m = re.search(r'\*\*Status:\*\* (planned|built|in service)', s)
    if not m:
        errors.append(f'{code}: no Status line'); continue
    if code in done and m.group(1) == 'planned':
        errors.append(f'{code}: its task is done, but its section still says planned')
for art in ['art. 9', 'art. 10', 'art. 11, 12', 'art. 13', 'art. 14', 'art. 15', 'art. 17', 'art. 27', 'art. 72', 'art. 73']:
    if art not in text:
        errors.append(f'TECHNICAL_FILE.md: {art} missing')
if not (C / 'DPIA.md').exists():
    errors.append('DPIA.md missing')
if errors:
    print('\n'.join(errors)); sys.exit(1)
print(f'compliance_file: {len(hr)} high-risk functions, each with its section')
