#!/usr/bin/env python3
"""Checks the compliance folder (docs/compliance/, ADR 024 and 050).

The AI Act technical file: every high-risk code of high_risk.json has a section "### <code>" in TECHNICAL_FILE.md with a
Status line (planned, built, in service); a code whose plan task is done has a section that is no longer "planned"; the
file names articles 9-15, 17, 27, 72 and 73; DPIA.md exists.

The gate (X1-GATE): every task of phase 2, and every later task once it has started, has a row in the summary of
RISK_MAP.md and a section "### <task>" whose AI Act class, personal data and risk agree with the row; a task with a
high-risk code is classed high-risk and only such a task is; a task with personal data names records that exist in
RECORDS_OF_PROCESSING.md and has its section in DPIA.md §6; the records name every retention category and consent
purpose; DPA.md carries the version in force, the same as DPA_VERSION and inst.dpa_version(); INSTRUCTIONS_FOR_USE.md names every high-risk code; GATE.md is open, or closed
with every item ticked and every task it depends on done."""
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

# --- the gate (X1-GATE, ADR 050)
def read(name):
    f = C / name
    if not f.exists():
        errors.append(f'{name} missing'); return ''
    return f.read_text(encoding='utf-8')

def sections_of(md, level='###'):
    return {m.group(1): m.group(2) for m in re.finditer(rf'^{level} (\S+)[^\n]*\n(.*?)(?=^#{{2,3}} |\Z)', md, re.M | re.S)}

CLASSES = ('high-risk', 'not high-risk', 'no AI system')
risk_map, dpia, records = read('RISK_MAP.md'), read('DPIA.md'), read('RECORDS_OF_PROCESSING.md')
dpa, instructions, gate = read('DPA.md'), read('INSTRUCTIONS_FOR_USE.md'), read('GATE.md')
tasks = {t['id']: t for t in plan['tasks']}
covered = [t for t in plan['tasks'] if t['id'] != 'X1-GATE' and (t['phase'] == 2 or (t['phase'] > 2 and t['status'] != 'planned'))]
rows = {}
for m in re.finditer(r'^\| ([A-Z0-9]+-[A-Z0-9]+) \| ([^|]+?) \| (yes|no) \| (low|medium|high) \| ([^|]+?) \|$', risk_map, re.M):
    rows[m.group(1)] = (m.group(2), m.group(3), m.group(4), [r.strip() for r in m.group(5).split(',') if r.strip() not in ('—', '')])
map_sections = sections_of(risk_map)
dpia6 = sections_of(dpia.split('## 6.', 1)[1]) if '## 6.' in dpia else {}
if not dpia6:
    errors.append('DPIA.md: no §6 with the provider\'s assessment')
record_ids = set(re.findall(r'^### ([A-Z][0-9]+) ·', records, re.M))
for t in covered:
    tid = t['id']
    row, sec = rows.get(tid), map_sections.get(tid)
    if row is None:
        errors.append(f'RISK_MAP.md: no summary row for {tid}'); continue
    if sec is None:
        errors.append(f'RISK_MAP.md: no section for {tid}'); continue
    cls, personal, risk, recs = row
    if cls not in CLASSES:
        errors.append(f'RISK_MAP.md {tid}: AI Act class "{cls}" is none of {CLASSES}')
    for label, value in (('AI Act', cls), ('Personal data', personal), ('Risk', risk)):
        m = re.search(rf'\*\*{label}:\*\* (.+)', sec)
        if not m or not m.group(1).startswith(value):
            errors.append(f'RISK_MAP.md {tid}: **{label}:** must start with "{value}" as in the summary')
    if '**Oversight:**' not in sec:
        errors.append(f'RISK_MAP.md {tid}: no **Oversight:** line')
    high = any(c in hr for c in t['codes'])
    if high != (cls == 'high-risk'):
        errors.append(f'RISK_MAP.md {tid}: codes {t["codes"]} {"are" if high else "are not"} high-risk, but it is classed "{cls}"')
    if personal == 'yes':
        if not recs:
            errors.append(f'RISK_MAP.md {tid}: personal data without a record')
        for r in recs:
            if r not in record_ids:
                errors.append(f'RISK_MAP.md {tid}: record {r} is not in RECORDS_OF_PROCESSING.md')
        if tid not in dpia6:
            errors.append(f'DPIA.md §6: no section for {tid}')
        elif not re.search(r'\*\*Decision:\*\* (go|no go)', dpia6[tid]):
            errors.append(f'DPIA.md §6 {tid}: no **Decision:** line')
for tid in rows:
    if tid not in tasks:
        errors.append(f'RISK_MAP.md: {tid} is not a task of the plan')
# what ADR 047, 048 and 051 say the compliance file records (phase-2 review S2-23, S2-24, S2-27): the analysis's basis,
# the small-cell rule as display only, and how far voided exercises reach
for where, text, needle in (
    ('DPIA.md §6 LX-QUAL', dpia6.get('LX-QUAL', ''), '**Basis:**'),
    ('DPIA.md §6 LX-QUAL', dpia6.get('LX-QUAL', ''), 'not the consent purpose `research`'),
    ('DPIA.md §6 G1-DASH', dpia6.get('G1-DASH', ''), 'display, not access'),
    ('RISK_MAP.md LX-QUAL', map_sections.get('LX-QUAL', ''), 'not yet fed back'),
    ('RECORDS_OF_PROCESSING.md P11', records.split('### P11', 1)[-1].split('### P12', 1)[0], 'not on `research`'),
):
    if needle not in text:
        errors.append(f'{where}: does not say "{needle}" (what the code does now: ADR 047, 048, 051)')
src = lambda rel: (ROOT / rel).read_text(encoding='utf-8')
retention_ids = re.findall(r"^\s+id: '([a-z_]+)',", src('src/contracts/retention.ts'), re.M)
purposes = re.findall(r"^\s+'([a-z_]+)',", src('src/contracts/consent.ts').split('CONSENT_PURPOSES', 1)[1].split('] as const', 1)[0], re.M)
if not retention_ids or not purposes:
    errors.append('could not read RETENTION_CATEGORIES or CONSENT_PURPOSES')
for name in retention_ids:
    if f'`{name}`' not in records:
        errors.append(f'RECORDS_OF_PROCESSING.md: retention category `{name}` not named')
for name in purposes:
    if f'`{name}`' not in records:
        errors.append(f'RECORDS_OF_PROCESSING.md: consent purpose `{name}` not named')
if 'art. 30' not in records:
    errors.append('RECORDS_OF_PROCESSING.md: art. 30 not named')
m_dpa = re.search(r'^\*\*Version:\*\* `(dpa@\d{4}-\d{2}-\d{2})`$', dpa, re.M)
if not m_dpa:
    errors.append('DPA.md: no **Version:** `dpa@YYYY-MM-DD` line')
else:
    # the version in force is the same in the text, the code (DPA_VERSION) and the database (inst.dpa_version())
    ts = re.search(r"export const DPA_VERSION = '([^']+)'", src('src/contracts/consent.ts'))
    sql = re.search(r"function inst\.dpa_version\(\).*?select '([^']+)'::text", src('cloud/sql/institutions/005_consent.sql'), re.S)
    for where, found in (('DPA_VERSION in src/contracts/consent.ts', ts), ('inst.dpa_version() in 005_consent.sql', sql)):
        if not found or found.group(1) != m_dpa.group(1):
            errors.append(f'DPA.md is {m_dpa.group(1)}, but {where} is {found.group(1) if found else "missing"}')
for code in hr:
    if f'| {code} |' not in instructions:
        errors.append(f'INSTRUCTIONS_FOR_USE.md: no row for {code}')
for art in ['art. 13', 'art. 14', 'art. 26']:
    if art not in instructions:
        errors.append(f'INSTRUCTIONS_FOR_USE.md: {art} missing')
m = re.search(r'^\*\*Gate:\*\* (open|closed)$', gate, re.M)
if not m:
    errors.append('GATE.md: no **Gate:** open|closed line')
elif m.group(1) == 'closed':
    if re.search(r'^- \[ \]', gate, re.M):
        errors.append('GATE.md: closed with items not ticked')
    for d in tasks['X1-GATE']['depends_on']:
        if tasks[d]['status'] != 'done':
            errors.append(f'GATE.md: closed while {d} is {tasks[d]["status"]}')

if errors:
    print('\n'.join(errors)); sys.exit(1)
print(f'compliance_file: {len(hr)} high-risk functions, each with its section; {len(covered)} tasks mapped, the gate {m.group(1) if m else "?"}')
