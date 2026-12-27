#!/usr/bin/env python3
"""Erasure drift (phase-2 review S1-11, S1-30, S2-12): every column of cloud/sql/institutions/*.sql that can hold a
person's id (… _by, person_id, learner_id, tutor_id, subject_id, members …) is handled by inst.erase_step
(006_retention.sql: a statement names the table and the column) or listed below with the reason it is not; and
inst.erasure_finish waits for exactly the contexts of ERASURE_CONTEXTS (src/contracts/retention.ts). A new table or
column with a person in it fails here until its erasure is written, and until it is a part of the export
(inst.export_parts, EXPORT_PARTS) or explained. Usage: python3 tests/erasure_columns.py"""
import glob, os, re, sys
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
SQL = os.path.join(ROOT, 'cloud/sql/institutions')
PERSONISH = re.compile(r'^(.*_by|person_id|learner_id|tutor_id|subject_id|actor_id|reviewer_id|author_id|guardian_id|sponsor_id|owner|members|learners|authors|object_id|principal_id|signer_name)$')
# (table, column): why inst.erase_step does not name it in a statement of its own
EXPLAINED = {
    ('credential_awards', 'made_by'): "how an award came ('person' or 'auto'), not a person's id",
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
    ('platform_settings', 'set_by'): 'a platform operator (the database owner), never a member',
    ('pedagogy_corrections', 'decided_by'): 'the import that carries the decision, run by a platform operator (a service), never a member',
    ('lrs_statements', 'object_id'): 'the id of an assignment, a lesson or a grade entry, never a person; the row goes with its learner (docs/adr/097)',
    ('roster_sources', 'paused_by'): 'who paused a source, as a kind (manager or failures), never a person (phase-4 review S1-R2-04)',
    ('child_sign_in_clients', 'person_id'): 'a client\'s count on a card: deleted with the card (the foreign key\'s cascade), which the erasure deletes (phase-4 review S1-19)',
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
# export (S1-12): every table with a person in it is a part of inst.export_parts (028_iam.sql), in EXPORT_PARTS order,
# or below with the reason it is not
NOT_EXPORTED = {
    'jobs': "the jobs a person started are theirs to read (jobs.get) and are erased with the platform step",
    'tenants': "the tenant itself, not data about the person",
    'memberships': "the export document's membership (inst.export_subject)",
    'person_state': "only the tenant a person has open; nothing about them",
    'relations': "the export document's relations (inst.export_subject)",
    'service_principals': "a sponsor's act as staff; erased with the identity step",
    'grants': "grants name service principals",
    'audit_log': "the controller's record (AI Act art. 19, 26(6)); a manager searches it",
    'security_events': "refusals by people outside the tenant, never about a member",
    'oversight_items': "requests made as staff or agents, decided by managers",
    'consents': "the export document's consents",
    'under_age': "the export document's under-age mark",
    'guardian_requests': "the export document's guardian requests",
    'dpa_signatures': "the tenant's contract, signed as its manager",
    'retention_policies': "a manager's setting",
    'erasure_requests': "the receipt is read with audit.get_erasure",
    'erasure_steps': "the receipt is read with audit.get_erasure",
    'invitations': "created as staff",
    'class_spaces': "created as staff",
    'class_roadmaps': "attached as staff",
    'notification_deliveries': "how a notification was sent, not what it said (the notifications part)",
    'webhook_subscriptions': "created as staff",
    'assignment_rubrics': "set as staff",
    'gradebooks': "set as staff",
    'grade_scales': "created as staff",
    'tutor_availability': "a tutor's own calendar, as staff",
    'pedagogy_releases': "imported by a platform operator",
    'pedagogy_corrections': "platform-wide, not the tenant's: the export job adds the subject's own proposals from the catalogue store (part pedagogy_corrections, phase-3 review S1-16)",
    'learning_outcomes': "written as staff (the tenant's teaching material, docs/adr/060)",
    'outcome_frameworks': "imported as staff",
    'outcome_maps': "made as staff",
    'lesson_plans': "made and published as staff; a plan names items and outcomes, never learners",
    'feature_switches': "a manager's setting (the tenant's feature switches, docs/adr/016)",
    'platform_settings': "set by a platform operator, for every tenant",
    'pedagogy_bindings': "saved as staff",
    'pedagogy_policies': "published as staff",
    'org_units': "made as staff (the school's structure, docs/adr/075)",
    'role_definitions': "defined as staff",
    'calendars': "kept as staff",
    'branding': "set as staff",
    'resources': "added as staff",
    'intakes': "kept as staff (the places a school offers, docs/adr/077)",
    'library_items': "made as staff (the institution's library, docs/adr/078)",
    'library_versions': "made, decided on and published as staff",
    'course_copies': "made as staff; a copy names classes and ids, never a learner",
    'sso_connections': "configured as staff (a school's sign-in, docs/adr/079)",
    'scim_tokens': "issued as staff",
    'class_sign_ins': "a class's page, made as staff",
    'child_sign_in_clients': "a client's count of wrong tries for ten minutes, under a hash of its address; it goes with the card (S1-19)",
    'roster_sources': "connected as staff",
    'roster_runs': "imports run as staff; what they say about the person is in the external_ids part",
    'roster_changes': "an import's plan, made as staff; what it says about the person is in the external_ids part",
    'class_syllabi': "dated as staff (a class's schedule, docs/adr/080)",
    'content_releases': "scheduled as staff",
    'timetables': "set as staff",
    'meetings': "a class's lessons, set as staff; a person reads their own with class.get_timetable",
    'calendar_feeds': "a secret address's hash, its version and kinds, nothing about the person; they read it with integ.get_feed_url (docs/adr/085)",
    'staff_profile_parts': "what others read of a profile: the staff_profiles part holds every value and level",
    'class_video_links': "added as staff (a class's meeting links, docs/adr/081)",
    'live_sessions': "started as staff",
    'live_questions': "asked as staff",
    'live_participants': "a device that joined a live session: the live_answers part holds what the learner sent",
    'attendance_lessons': "opened as staff",
    'announcements': "made as staff (a school's announcements, docs/adr/082); the ones that reached the person are the announcement_recipients part",
    'conversation_reads': "when the person last read a conversation, a mark the screen needs, not data about them; erased with them",
    'messaging_rules': "a manager's setting (the school's rules for conversations)",
    'load_limits': "a setting of a unit made as staff (homework load limits, docs/adr/086)",
    'load_overrides': "made as staff: work published over a load limit, counts only, no learner named (docs/adr/086)",
    'exam_items': "written as staff (the item bank, docs/adr/087)",
    'exam_item_versions': "written as staff (the item bank, docs/adr/087)",
    'exams': "made as staff; the learner's own part is the exam_sittings part",
    'exam_plans': "made as staff (blueprint, delivery, rubric)",
    'exam_variants': "drawn as staff; a variant names no learner (the learner's sitting names its variant)",
    'exam_marking': "an exam's marking set up, revealed, finalised and released as staff; it names markers, never a learner (docs/adr/089)",
    'exam_item_analyses': "computed as staff; figures over at least five scripts, no learner named",
    'exam_item_flags': "raised and reviewed as staff, on an item's version; no learner named",
    'exam_diagnosis_maps': "set as staff (the misconceptions of an exam's distractors, docs/adr/090)",
    'grade_rules': "a setting of the school or a unit, made as staff (docs/adr/091)",
    'lrs_configs': "a manager's setting (docs/adr/097)",
    'lrs_statements': "the record of what was sent to the school's own learning record store, not the statements; deleted on erasure (docs/adr/097)",
    'wellbeing_rules': "a setting of the school, made as staff (docs/adr/097)",
    'wellbeing_alerts': "the counsellor's working record, given on an access request by the school as controller; deleted on erasure (docs/adr/097)",
    'wellbeing_reviews': "the counsellor's working record with its alert; deleted on erasure (docs/adr/097)",
    'warning_reviews': "the staff's review of a suggestion that is never shown to the learner or their family (docs/adr/091); the school answers an access request about it as the controller",
    'normalisation_runs': "made as staff: a method and group statistics, no learner named; the learner's adjusted marks are the normalised_marks part",
    'lti_platforms': "registered as staff (a tenant's learning platforms, docs/adr/092)",
    'lti_launches': "a launch's facts while the app takes it, kept at most a day; the person's link is the lti_accounts part (docs/adr/092)",
    'lti_scores': "copies of the learner's grade entries (the grade_entries part) on their way to a learning platform (docs/adr/092)",
    'micro_credentials': "a micro-credential's definition, written as staff (docs/adr/104); no learner named",
    'credential_offers': "a wallet offer that lives ten minutes (OID4VCI, docs/adr/105); its credential is the credentials part, and it goes with the holder's erasure",
    'grad_rules': "a programme's graduation rule, written as staff (docs/adr/101); no learner named",
    'grad_rule_versions': "a published version of a programme's rule, written as staff (docs/adr/101); no learner named",
    'courses': "the school's catalogue, written as staff (docs/adr/093); no learner named",
    'programmes': "the school's catalogue, written as staff (docs/adr/093); no learner named",
    'course_sections': "a class offered as a section, by staff (docs/adr/093); the learner's places are their enrolments",
    'registration_settings': "a setting of the school or a section, made as staff (docs/adr/093)",
    'report_snapshots': "refreshed as staff: numbers past the minimum group of five, no learner named (docs/adr/095)",
    'evaluation_forms': "a questionnaire of the school, written as staff (docs/adr/095)",
    'evaluations': "opened and closed as staff; its results are anonymous aggregates the course's teachers read through the API (docs/adr/095)",
    'evaluation_comments': "anonymous free text, reviewed as staff; it names no learner (docs/adr/095)",
}
iam = open(os.path.join(SQL, '028_iam.sql'), encoding='utf-8').read()
xb = iam[iam.index('create or replace function inst.export_parts'):iam.index('revoke all on function inst.export_parts')]
parts = re.findall(r"^\s+\('(\w+)',\s+'select", xb, re.M)
exported = set(re.findall(r'inst\.(\w+)', xb))
tables = sorted({t for t, _ in cols})
silent = [t for t in tables if t not in exported and t not in NOT_EXPORTED]
ok(not silent, 'every table with a person in it is exported or explained' + (': missing ' + ', '.join(silent) if silent else ''))
stale_x = [t for t in NOT_EXPORTED if t not in tables]
ok(not stale_x, 'every reason names a table that exists' + (': ' + ', '.join(stale_x) if stale_x else ''))
eb = ts[ts.index('export const EXPORT_PARTS = ['):]
eb = eb[:eb.index('] as const')]
ok(re.findall(r"^\s+'([a-z_]+)',", eb, re.M) == parts, f'inst.export_parts gives exactly the {len(parts)} parts of EXPORT_PARTS, in order')

# Retention (phase-4 review S1-08): each of phase 4's personal tables the review named is swept by a category of
# RETENTION_CATEGORIES (inst.retention_sweep_batch, 031) or kept for the reason below; every category has its sweep in
# both of the database's functions (031 and 006's inst.retention_sweep) and in the memory adapter.
KEPT = {
    'announcement_recipients': 'goes with its announcement (on delete cascade; category messages)',
    'roster_changes': 'goes with its run (on delete cascade; category roster_runs)',
    'evaluation_comments': 'anonymous text with no person in it, kept with its evaluation as the school’s record of it (docs/adr/095)',
    'exam_responses': 'a part of the learner’s assessment record, kept with the exam as long as the school must show it; erased with the person (docs/adr/089)',
    'exam_scripts': 'a part of the learner’s assessment record, kept with the exam as long as the school must show it; erased with the person (docs/adr/089)',
    'exam_scores': 'a part of the learner’s assessment record, kept with the exam as long as the school must show it; erased with the person (docs/adr/089)',
    'exam_appeals': 'a part of the learner’s assessment record, kept with the exam as long as the school must show it; erased with the person (docs/adr/089)',
    'report_exports': 'ids and counts only, who exported which report: accountability (GDPR art. 5(2)), as the audit log (docs/adr/095)',
}
NAMED = ['applications', 'roster_runs', 'conversation_messages', 'announcements', 'announcement_recipients', 'attendance_records',
         'absence_excuses', 'live_answers', 'exam_responses', 'exam_scripts', 'exam_scores', 'exam_appeals', 'office_bookings',
         'evaluation_comments', 'report_exports', 'child_credentials', 'external_ids', 'roster_changes']
r2 = open(os.path.join(SQL, '031_platform_r2.sql'), encoding='utf-8').read()
batch = r2[r2.index('create or replace function inst.retention_sweep_batch'):r2.index('revoke all on function inst.retention_sweep_batch')]
swept = set(re.findall(r'(?:delete from|update) inst\.(\w+)', batch))
unkept = [t for t in NAMED if t not in swept and t not in KEPT]
ok(not unkept, 'S1-08: every personal table of phase 4 the review named is swept or kept for a reason' + (': ' + ', '.join(unkept) if unkept else ''))
cats = re.findall(r"^\s+id: '(\w+)',", ts[ts.index('export const RETENTION_CATEGORIES'):ts.index('export type RetentionCategoryId')], re.M)
legacy = erase[erase.index('create or replace function inst.retention_sweep('):erase.index('revoke all on function inst.retention_sweep(')]
mem = open(os.path.join(ROOT, 'src/adapters/memory/tenancy.ts'), encoding='utf-8').read()
mem = mem[mem.index('    sweep(now) {'):]
mem = mem[:mem.index('\n    },\n')]
for c in [c for c in cats if c != 'audit_log']:
    ok(f"'{c}'" in batch and f"'{c}'" in legacy and f"'{c}'" in mem, f'S1-08: the category {c} is swept by 031, 006 and the memory adapter')

# Rotation of the records' key ring (phase-4 review S1-18): every column the FieldCipher seals is one that
# tools/reseal_records.mjs counts and seals again (SEALED_COLUMNS of src/adapters/postgres/record-reseal.ts); a source's
# secret (secret_sealed) is the SecretBox's, rotated by connecting the source again.
sealed_cols = set()
for f in sorted(glob.glob(os.path.join(SQL, '*.sql'))):
    s_ = open(f, encoding='utf-8').read()
    for m in re.finditer(r'create table if not exists inst\.(\w+) \((.*?)\n\);', s_, re.S):
        for line in m.group(2).split('\n'):
            mm = re.match(r'\s+(\w*sealed\w*)\s+text', line)
            if mm and mm.group(1) != 'secret_sealed': sealed_cols.add((m.group(1), mm.group(1)))
rs = open(os.path.join(ROOT, 'src/adapters/postgres/record-reseal.ts'), encoding='utf-8').read()
listed = set(re.findall(r"table: '(\w+)',\s+column: '(\w+)'", rs))
ok(sealed_cols == listed, 'S1-18: every sealed column is one the re-sealing walks' + (f': {sorted(sealed_cols ^ listed)}' if sealed_cols != listed else ''))
print('ALL PASSED' if not fails else f'{fails} FAILED'); sys.exit(1 if fails else 0)
