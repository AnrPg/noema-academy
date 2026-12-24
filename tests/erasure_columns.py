#!/usr/bin/env python3
"""Erasure drift (phase-2 review S1-11, S1-30, S2-12): every column of cloud/sql/institutions/*.sql that can hold a
person's id (… _by, person_id, learner_id, tutor_id, subject_id, members …) is handled by inst.erase_step
(006_retention.sql: a statement names the table and the column) or listed below with the reason it is not; and
inst.erasure_finish waits for exactly the contexts of ERASURE_CONTEXTS (src/contracts/retention.ts). A new table or
column with a person in it fails here until its erasure is written. Usage: python3 tests/erasure_columns.py"""
import glob, os, re, sys
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
SQL = os.path.join(ROOT, 'cloud/sql/institutions')
PERSONISH = re.compile(r'^(.*_by|person_id|learner_id|tutor_id|subject_id|actor_id|reviewer_id|author_id|guardian_id|sponsor_id|owner|members|learners|authors|object_id|principal_id|signer_name)$')
# (table, column): why inst.erase_step does not name it in a statement of its own
EXPLAINED = {
    ('grants', 'principal_id'): 'a service principal, not a person',
    ('audit_log', 'actor_id'): 'kept as the law requires (AI Act art. 19, 26(6); GDPR art. 17(3)(b), (e)): the audit step lists it as retained',
    ('dpa_signatures', 'signed_by'): 'the contract itself: the consent step lists it as retained',
    ('dpa_signatures', 'signer_name'): 'the contract itself: the consent step lists it as retained',
    ('erasure_requests', 'requested_by'): 'the receipt: inst.erasure_finish anonymises it',
    ('notification_deliveries', 'person_id'): 'goes with its notification (on delete cascade)',
    ('submission_versions', 'learner_id'): 'goes with its submission (cascade), or moves to the next group member (the format() loop)',
    ('submission_grades', 'learner_id'): 'goes with its submission (cascade), or moves to the next group member (the format() loop)',
    ('submission_comments', 'learner_id'): 'goes with its submission (cascade), or moves to the next group member (the format() loop)',
    ('submission_parts', 'members'): 'the format() loop over the group tables removes the person',
    ('submission_versions', 'members'): 'the format() loop over the group tables removes the person',
    ('submission_grades', 'members'): 'the format() loop over the group tables removes the person',
    ('submission_comments', 'members'): 'the format() loop over the group tables removes the person',
    ('pedagogy_releases', 'imported_by'): 'a platform operator (a service), never a member',
}
fails = 0
def ok(c, m):
    global fails
    print(('  ✅ ' if c else '  ❌ ') + m); fails += not c

cols = []
for f in sorted(glob.glob(os.path.join(SQL, '*.sql'))):
    if os.path.basename(f).startswith('090'): continue
    s = open(f, encoding='utf-8').read()
    for m in re.finditer(r'create table if not exists inst\.(\w+) \((.*?)\n\);', s, re.S):
        for line in m.group(2).split('\n'):
            mm = re.match(r'\s+(\w+)\s+(text|text\[\])\b', line)
            if mm and PERSONISH.match(mm.group(1)): cols.append((m.group(1), mm.group(1)))
    for m in re.finditer(r'alter table inst\.(\w+) add column if not exists (\w+) text', s):
        if PERSONISH.match(m.group(2)): cols.append((m.group(1), m.group(2)))
erase = open(os.path.join(SQL, '006_retention.sql'), encoding='utf-8').read()
body = erase[erase.index('create or replace function inst.erase_step'):erase.index('revoke all on function inst.erase_step')]
statements = body.split(';')
missing = [f'{t}.{c}' for t, c in cols
           if (t, c) not in EXPLAINED and not any(re.search(r'inst\.' + t + r'\b', st) and re.search(r'\b' + c + r'\b', st) for st in statements)]
ok(len(cols) > 60, f'{len(cols)} columns that can hold a person, in every migration')
ok(not missing, 'every one is erased, anonymised or explained' + (': missing ' + ', '.join(missing) if missing else ''))
stale = [f'{t}.{c}' for t, c in EXPLAINED if (t, c) not in cols]
ok(not stale, 'every explanation names a column that exists' + (': ' + ', '.join(stale) if stale else ''))
ts = open(os.path.join(ROOT, 'src/contracts/retention.ts'), encoding='utf-8').read()
block = ts[ts.index('export const ERASURE_CONTEXTS = ['):]
block = block[:block.index('] as const')]
contexts = re.findall(r"^\s+'([a-z]+)',", block, re.M)
finish = re.search(r"where request_id = p_request\) < (\d+) then return false", erase)
ok(finish is not None and int(finish.group(1)) == len(contexts), f'inst.erasure_finish waits for the {len(contexts)} contexts of ERASURE_CONTEXTS')
check = re.search(r"check \(context in \(([^)]*)\)\)", erase)
ok(check is not None and sorted(re.findall(r"'(\w+)'", check.group(1))) == sorted(contexts), 'erasure_steps accepts exactly those contexts')
print('ALL PASSED' if not fails else f'{fails} FAILED'); sys.exit(1 if fails else 0)
