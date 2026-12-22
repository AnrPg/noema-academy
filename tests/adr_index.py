#!/usr/bin/env python3
"""Checks docs/adr/: every ADR file has a unique three-digit number, a title line "# ADR NNN · …", a valid status
(proposed, accepted, superseded, deprecated) and a row in docs/adr/README.md with the same number, title and status;
the index lists no ADR that does not exist."""
import pathlib, re, sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
D = ROOT / 'docs' / 'adr'
STATUSES = {'proposed', 'accepted', 'superseded', 'deprecated'}
errors, seen = [], {}
for f in sorted(D.glob('*.md')):
    if f.name == 'README.md':
        continue
    m = re.match(r'(\d{3})-[a-z0-9-]+\.md$', f.name)
    if not m:
        errors.append(f'{f.name}: name must be NNN-slug.md'); continue
    n = m.group(1)
    if n in seen:
        errors.append(f'{f.name}: number {n} already used by {seen[n]}')
    seen[n] = f.name
    text = f.read_text(encoding='utf-8')
    t = re.match(r'# ADR (\d{3}) · (.+)\n', text)
    if not t or t.group(1) != n:
        errors.append(f'{f.name}: first line must be "# ADR {n} · <title>"'); continue
    s = re.search(r'^\* \*\*Status:\*\* (\w+)', text, re.M)
    if not s or s.group(1).lower() not in STATUSES:
        errors.append(f'{f.name}: status must be one of {sorted(STATUSES)}'); continue
    seen[n] = (f.name, t.group(2).strip(), s.group(1).lower())
index = (D / 'README.md').read_text(encoding='utf-8')
rows = {m.group(1): (m.group(2), None, m.group(3).strip(), m.group(4)) for m in
        re.finditer(r'^\| \[(\d{3})\]\(([^)]+)\) \| (.+?) \| (\w+) \|$', index, re.M)}
for n, v in seen.items():
    if isinstance(v, str):
        continue
    name, title, status = v
    r = rows.get(n)
    if not r:
        errors.append(f'README.md: ADR {n} missing'); continue
    if r[0] != name or r[2] != title or r[3] != status:
        errors.append(f'README.md: ADR {n} row differs (file {name}, "{title}", {status})')
for n in rows:
    if n not in seen:
        errors.append(f'README.md: ADR {n} has no file')
nums = sorted(int(n) for n in seen)
if nums and nums != list(range(1, nums[-1] + 1)):
    errors.append('ADR numbers have a gap: ' + str(nums))
if errors:
    print('\n'.join(errors)); sys.exit(1)
print(f'adr_index: {len(seen)} ADRs, index in step')
