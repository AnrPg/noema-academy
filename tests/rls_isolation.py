#!/usr/bin/env python3
"""The gate of plan I1-TEN (docs/adr/014): on a throw-away PostgreSQL, cloud/sql/institutions/002_tenancy.sql keeps
tenants apart for the API's role (noema_app, which does not own the tables). Every table, every role of a membership,
tenants crossed: no query sees a row of another tenant, and nobody writes into one. Then the TenancyStore contract runs on
the same database (src/adapters/postgres/tenancy.test.ts). Needs a local PostgreSQL (server binaries); skips itself
otherwise. Usage: python3 tests/rls_isolation.py"""
import json, os, sys, subprocess, tempfile, shutil, glob, re
for _s in (sys.stdout, sys.stderr):
    try: _s.reconfigure(encoding='utf-8', errors='replace')
    except Exception: pass
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
BIN = sorted(glob.glob('/usr/lib/postgresql/*/bin'))[-1] if glob.glob('/usr/lib/postgresql/*/bin') else os.path.dirname(shutil.which('pg_ctl') or '')
if not BIN or not os.path.exists(os.path.join(BIN, 'initdb')):
    # in CI the gate must not pass without running (R2-S1-18): no server binaries there is a failure
    if os.environ.get('CI') == 'true': print('FAILED: no PostgreSQL server binaries on a CI runner'); sys.exit(1)
    print('SKIPPED: no PostgreSQL server binaries'); sys.exit(0)
as_pg = ['runuser', '-u', 'postgres', '--'] if os.geteuid() == 0 else []
data = tempfile.mkdtemp(prefix='noema-rls-'); shutil.chown(data, 'postgres') if as_pg else None
PORT = os.environ.get('NOEMA_RLS_PORT', '54397')   # another run on the same machine takes its own
subprocess.run(as_pg + [f'{BIN}/initdb', '-D', data, '-A', 'trust', '-U', 'postgres'], check=True, capture_output=True)
subprocess.run(as_pg + [f'{BIN}/pg_ctl', '-D', data, '-o', f'-p {PORT} -k /tmp -c listen_addresses=127.0.0.1', '-l', os.path.join(data, 'log'), 'start', '-w'], check=True, capture_output=True)
fails = 0
def ok(c, m):
    global fails; print(('  ✅ ' if c else '  ❌ ') + m); fails += not c
def psql(sql, person=None, expect_error=False, db='postgres'):
    pre = ''
    if person is not None:
        pre = f"set role noema_app;\nselect set_config('noema.person', '{person}', false) \\g /dev/null\n"
    r = subprocess.run(['psql', '-h', '/tmp', '-p', PORT, '-U', 'postgres', '-d', db, '-v', 'ON_ERROR_STOP=1', '-At', '-q'], input=pre + sql, capture_output=True, text=True)
    if expect_error: return r.returncode != 0
    if r.returncode != 0: raise RuntimeError(r.stderr.strip())
    return [l for l in r.stdout.strip().splitlines() if l != '']
try:
    # the roles of a Supabase database that matter here, and the API's own role (as the gitops create it)
    psql("create role anon nologin; create role authenticated nologin; create role noema_app login;")
    platform = open(os.path.join(ROOT, 'cloud/sql/institutions/001_platform.sql'), encoding='utf-8').read()
    platform = re.sub(r'(?m)^create extension if not exists pgmq;$', '-- (pgmq: not needed for these tables)', platform)
    psql(platform)
    psql("grant usage on schema inst to noema_app; grant select, insert, update on inst.outbox to noema_app; grant usage on sequence inst.outbox_seq_seq to noema_app;")
    sql = lambda f: open(os.path.join(ROOT, 'cloud/sql/institutions', f), encoding='utf-8').read()
    FILES = ('002_tenancy.sql', '003_authz.sql', '004_audit.sql', '005_consent.sql', '006_retention.sql', '007_enrolment.sql', '008_classroom.sql', '009_share.sql', '010_notify.sql', '011_webhooks.sql', '012_push.sql', '013_assignments.sql', '014_submissions.sql', '015_feedback.sql', '016_groups.sql', '017_peer.sql', '018_ai_draft.sql', '019_tutoring.sql', '020_payments.sql', '021_reports.sql', '022_gradebook.sql', '023_pending.sql', '024_class_insight.sql', '025_quality.sql', '026_org.sql', '027_pedagogy.sql', '028_iam.sql', '029_features.sql', '030_review_fixes.sql', '031_platform_r2.sql', '032_features_r2.sql', '033_lesson_plans.sql', '034_teacher_dev.sql', '035_pedagogy_runtime.sql', '037_teacher_dev_plans.sql', '038_phase3_r1.sql', '039_feature_switches.sql', '040_org_terms.sql', '041_plan_archive.sql', '042_school.sql', '043_enrolment_life.sql', '044_school_library.sql', '045_sso_roster.sql', '046_schedule.sql', '047_lessons.sql', '048_messaging.sql', '049_calendar_feeds.sql', '050_workload.sql', '051_exams.sql', '052_office_hours.sql', '053_marking.sql', '054_exam_diagnosis.sql', '055_grades_reports.sql', '056_lti.sql', '057_programmes.sql', '058_school_reports.sql', '059_programme_learning.sql', '060_lrs_wellbeing.sql', '061_tdev_reflection.sql', '062_tdev_community.sql', '063_tdev_sim.sql', '064_graduation.sql', '065_phase5_screens.sql', '066_credentials.sql', '067_qa_exports.sql', '068_programme_misconceptions.sql', '069_branding_logos.sql', '070_phase4_r2_features.sql', '071_json_params.sql', '072_cred_sweep_queue.sql', '090_policies.sql')
    for _ in range(2):
        for f in FILES: psql(sql(f))
    ok(True, '002_tenancy.sql to 072_cred_sweep_queue.sql and the generated 090_policies.sql run, and run again (idempotent)')
    # the lists the database checks hold every value the code has, whatever file added it (phase 4's files each add theirs)
    ts = lambda f: open(os.path.join(ROOT, f), encoding='utf-8').read()
    lst = lambda f, name: re.findall(r"'([a-z_.]+)'", re.search(r'export const ' + name + r' = \[(.*?)\]', ts(f), re.S).group(1))
    for table, con, f, name in (('feature_switches', 'feature_switches_feature_check', 'src/contracts/features.ts', 'FEATURES'),
                                ('notifications', 'notifications_kind_check', 'src/contracts/notify.ts', 'NOTIFY_KINDS'),
                                ('role_definitions', 'role_definitions_actions_check', 'src/contracts/authz.ts', 'UNIT_ACTIONS')):
        have = set(psql(f"select unnest(inst.check_values('inst.{table}', '{con}'))"))
        want = set(lst(f, name))
        ok(want <= have, f'inst.{table} accepts every value of {name} ({len(want)}){"" if want <= have else ": missing " + ", ".join(sorted(want - have))}')
    # the simulation engines (063_tdev_sim.sql, docs/adr/098): ids with an @, so read apart from the lists above
    engines = set(re.findall(r"'([a-z]+@\d+)'", re.search(r'export const ENGINE_IDS = \[(.*?)\]', ts('src/contracts/tdev.ts'), re.S).group(1)))
    have = set(psql("select unnest(inst.check_values('inst.tdev_simulations', 'tdev_simulations_engine_check'))"))
    ok(len(engines) == 4 and engines <= have, f'inst.tdev_simulations accepts every engine of ENGINE_IDS ({", ".join(sorted(engines))}){"" if engines <= have else ": missing " + ", ".join(sorted(engines - have))}')
    ok(psql("select count(*) from pg_indexes where schemaname = 'inst' and indexname in ('enrolments_class_current', 'shared_events_contract_order')") == ['2'], 'a class’s current members and a contract’s events in order have their indexes (029, S2-15)')
    ok(psql("select count(*) from pg_trigger where tgname = 'shared_events_forward' and not tgisinternal") == ['1'], 'a shared daily total is replaced only by a newer one (030, S2-18)')
    ok(psql("select string_agg(tgname, ',' order by tgname) from pg_trigger where tgrelid = 'inst.shared_events'::regclass and tgname like 'item_stats_mark%'") == ['item_stats_mark_batch'], 'new answers mark their scopes once per statement (032, R2-S2-11)')
    ok(psql("select count(*) from pg_trigger where tgname in ('tutor_bookings_erased_text', 'tutor_ledger_erased_text') and not tgisinternal") == ['2'], 'an erased client’s kept lessons and entries keep no free text (032, R2-S2-07)')
    ok(psql("select string_agg(name, ',' order by name) from inst.schema_backfills") == ['peer_reviews_version,tutor_bookings_charge_percent'], 'the backfills ran once each, recorded (032, R2-S2-04)')
    tables = psql("select tablename from pg_tables where schemaname = 'inst' and rowsecurity order by 1")
    ok(tables == ['absence_excuses', 'accommodations', 'announcement_recipients', 'announcements', 'applications', 'assignment_extensions', 'assignment_groups', 'assignment_rubrics', 'assignment_variants', 'assignments', 'attendance_lessons', 'attendance_records', 'audit_log', 'branding', 'calendar_feeds', 'calendar_periods', 'calendars', 'case_links', 'child_credentials', 'child_sign_in_clients', 'class_groups', 'class_posts', 'class_predictions', 'class_reteach', 'class_roadmaps', 'class_sign_ins', 'class_spaces', 'class_staff', 'class_syllabi', 'class_video_links', 'consents', 'content_releases', 'conversation_messages', 'conversation_reads', 'conversations', 'course_copies', 'course_sections', 'courses', 'credential_awards', 'credential_offers', 'credentials', 'dpa_signatures', 'enrolment_changes', 'enrolments', 'erasure_requests', 'erasure_steps', 'evaluation_answers', 'evaluation_comments', 'evaluation_forms', 'evaluation_ledger', 'evaluations', 'exam_appeals', 'exam_diagnoses', 'exam_diagnosis_maps', 'exam_item_analyses', 'exam_item_flags', 'exam_item_versions', 'exam_items', 'exam_marking', 'exam_marks', 'exam_plans', 'exam_responses', 'exam_scores', 'exam_scripts', 'exam_sittings', 'exam_variants', 'exams', 'external_ids', 'feature_switches', 'file_garbage', 'grad_rule_versions', 'grad_rules', 'grade_entries', 'grade_rules', 'grade_scales', 'gradebooks', 'grants', 'guardian_links', 'guardian_messaging_rules', 'guardian_requests', 'individual_plans', 'intakes', 'invitations', 'item_stats', 'item_stats_dirty', 'item_stats_scopes', 'learning_outcomes', 'lesson_plans', 'library_items', 'library_versions', 'live_answers', 'live_participants', 'live_questions', 'live_sessions', 'load_limits', 'load_overrides', 'lrs_configs', 'lrs_statements', 'lti_contexts', 'lti_deployments', 'lti_launches', 'lti_line_items', 'lti_platforms', 'lti_scores', 'lti_users', 'meetings', 'memberships', 'messaging_rules', 'micro_credentials', 'normalisation_runs', 'normalised_marks', 'notification_deliveries', 'notifications', 'notify_prefs', 'office_bookings', 'office_hours', 'oral_checks', 'org_settings', 'org_unit_paths', 'org_units', 'outcome_frameworks', 'outcome_maps', 'oversight_items', 'pedagogy_bindings', 'pedagogy_policies', 'peer_reviews', 'person_state', 'portfolio_comments', 'portfolio_pieces', 'programme_cells', 'programme_coverage', 'programme_failures', 'programme_members', 'programme_misconceptions', 'programme_runs', 'programmes', 'progress_reports', 'push_subscriptions', 'registration_settings', 'relations', 'report_exports', 'report_snapshots', 'reservations', 'resources', 'retention_policies', 'role_definitions', 'roster_changes', 'roster_runs', 'roster_salts', 'roster_sources', 'roster_suppressions', 'schema_backfills', 'scim_tokens', 'service_principals', 'share_contracts', 'shared_events', 'sso_connections', 'sso_domains', 'staff_profile_parts', 'staff_profiles', 'student_records', 'submission_comments', 'submission_grades', 'submission_parts', 'submission_versions', 'submissions', 'tdev_advisor_suggestions', 'tdev_badges', 'tdev_group_members', 'tdev_observations', 'tdev_practice_groups', 'tdev_progress', 'tdev_progress_heads', 'tdev_reflections', 'tdev_rehearsals', 'tdev_simulations', 'tdev_studies', 'tenants', 'timetables', 'transcripts', 'tutor_availability', 'tutor_bookings', 'tutor_client_notes', 'tutor_clients', 'tutor_ledger', 'tutor_packages', 'tutor_reports', 'under_age', 'unit_roles', 'warning_reviews', 'webhook_deliveries', 'webhook_subscriptions', 'wellbeing_alerts', 'wellbeing_reviews', 'wellbeing_rules', 'what_if_scenarios'], 'row-level security on every institutions table: ' + ', '.join(tables))
    handmade = psql("select count(*) from pg_policies where schemaname = 'inst' and policyname like '%\\_own'")
    ok(handmade == ['0'], 'only the generated policies are in force (the hand-written ones of 002 are replaced)')
    owners = psql("select distinct tableowner from pg_tables where schemaname = 'inst'")
    ok(owners == ['postgres'], 'the API role owns no table (so the policies always apply to it)')
    ok(psql("select count(*) from inst.tenants", '') == ['0'], 'with no person named, nothing is visible')

    # tenant A (a tutor, person a) and tenant B (a school, person b with a teacher t, a learner l and a guardian g)
    psql("insert into inst.tenants (id, kind, name, country, max_members, structure, created_by) values ('tn_a', 'tutor', 'A', 'GR', 30, 'single', 'a')", 'a')
    psql("insert into inst.memberships (tenant_id, person_id, roles) values ('tn_a', 'a', '{owner,admin}')", 'a')
    psql("insert into inst.tenants (id, kind, name, country, max_members, structure, created_by) values ('tn_b', 'school', 'B', 'GR', 3000, 'units', 'b')", 'b')
    psql("insert into inst.memberships (tenant_id, person_id, roles) values ('tn_b', 'b', '{owner,admin}')", 'b')
    for who, role in (('t', 'teacher'), ('l', 'learner'), ('g', 'guardian'), ('s', 'staff')):
        psql(f"insert into inst.memberships (tenant_id, person_id, roles) values ('tn_b', '{who}', '{{{role}}}')", 'b')
    ok(True, 'owners create their tenants; an admin adds a teacher, a learner, a guardian and staff')

    ok(psql("select id from inst.tenants order by 1", 'a') == ['tn_a'], 'person a (tenant A) sees only tenant A')
    for who in ('b', 't', 'l', 'g', 's'):
        ok(psql("select id from inst.tenants order by 1", who) == ['tn_b'], f'person {who} (tenant B) sees only tenant B')
    ok(psql("select id from inst.tenants", 'x') == [], 'a stranger sees no tenant')
    ok(psql("select count(*) from inst.memberships", 'b') == ['5'], "B's owner sees B's five memberships")
    ok(psql("select tenant_id || ':' || person_id from inst.memberships order by 1", 't') == ['tn_b:t'], "B's teacher sees only their own membership")
    ok(psql("select tenant_id || ':' || person_id from inst.memberships order by 1", 'l') == ['tn_b:l'], "B's learner sees only their own membership")
    ok(psql("select count(*) from inst.memberships where tenant_id = 'tn_b'", 'a') == ['0'], "A's owner sees none of B's memberships")

    # writing across tenants
    ok(psql("insert into inst.memberships (tenant_id, person_id, roles) values ('tn_b', 'a', '{owner}')", 'a', expect_error=True), 'a cannot make themselves owner of B')
    ok(psql("insert into inst.memberships (tenant_id, person_id, roles) values ('tn_b', 'a', '{learner}')", 't', expect_error=True), "B's teacher cannot add members (only managers)")
    ok(psql("update inst.tenants set name = 'hacked' where id = 'tn_b' returning id", 'a') == [], "a's update of tenant B touches no row")
    ok(psql("update inst.tenants set name = 'hacked' where id = 'tn_b' returning id", 't') == [], "B's teacher cannot change tenant B")
    ok(psql("update inst.memberships set roles = '{owner}' where person_id = 't' returning 1", 't') == [], 'a teacher cannot raise their own roles')
    ok(psql("update inst.tenants set name = 'B2' where id = 'tn_b' returning id", 'b') == ['tn_b'], "B's owner changes tenant B")
    ok(psql("insert into inst.tenants (id, kind, name, country, max_members, structure, created_by) values ('tn_c', 'tutor', 'C', 'GR', 30, 'single', 'b')", 'a', expect_error=True), "nobody creates a tenant in another person's name")
    ok(psql("insert into inst.tenants (id, kind, name, country, max_members, structure, created_by) values ('tn_d', 'tutor', 'D', 'GR', 30, 'single', 'x')", 'x') == [] and psql("insert into inst.memberships (tenant_id, person_id, roles) values ('tn_d', 'a', '{owner}')", 'x', expect_error=True), "a founder's first membership is their own")
    ok(psql("delete from inst.tenants where id = 'tn_a'", 'a', expect_error=True), 'no deletes for the API role (retention does that: M2-RET)')

    # a suspended member keeps seeing their own membership, but no longer the tenant (as the store's left join reads it)
    psql("update inst.memberships set status = 'suspended' where tenant_id = 'tn_b' and person_id = 'g'", 'b')
    ok(psql("select m.status || ':' || coalesce(t.name, '-') from inst.memberships m left join inst.tenants t on t.id = m.tenant_id", 'g') == ['suspended:-'],
       'a suspended guardian sees their membership, not the tenant')
    ok(psql("select id from inst.tenants", 'g') == [], 'a suspended member reads no tenant')

    # the active tenant
    psql("insert into inst.person_state (person_id, active_tenant) values ('t', 'tn_b')", 't')
    ok(psql("select person_id || ':' || active_tenant from inst.person_state", 't') == ['t:tn_b'], 'a teacher makes B their active tenant')
    ok(psql("insert into inst.person_state (person_id, active_tenant) values ('a', 'tn_b')", 'a', expect_error=True), 'nobody makes a tenant they do not belong to active')
    ok(psql("insert into inst.person_state (person_id, active_tenant) values ('t', 'tn_a') on conflict (person_id) do update set active_tenant = excluded.active_tenant", 't', expect_error=True), "nor switches to another tenant")
    ok(psql("select count(*) from inst.person_state", 'b') == ['0'], "nobody sees another person's active tenant")

    # relations (ReBAC): t teaches l, c co-teaches with t, g is l's guardian
    for subj, rel, obj in (('t', 'teacher_of', 'l'), ('c', 'co_teacher', 't'), ('g', 'guardian_of', 'l')):
        if subj == 'c': psql("insert into inst.memberships (tenant_id, person_id, roles) values ('tn_b', 'c', '{teacher}')", 'b')
        psql(f"insert into inst.relations (tenant_id, subject_id, relation, object_id, created_by) values ('tn_b', '{subj}', '{rel}', '{obj}', 'b')", 'b')
    ok(True, "B's owner records who teaches whom, who co-teaches, and who is guardian of whom")
    ok(psql("insert into inst.relations (tenant_id, subject_id, relation, object_id, created_by) values ('tn_b', 't', 'teacher_of', 's', 't')", 't', expect_error=True), 'a teacher cannot add relations (only managers)')
    ok(psql("insert into inst.relations (tenant_id, subject_id, relation, object_id, created_by) values ('tn_b', 'a', 'teacher_of', 'l', 'a')", 'a', expect_error=True), 'nobody adds relations in a foreign tenant')
    ok(psql("select subject_id || ':' || relation || ':' || object_id from inst.relations order by 1", 't') == ['c:co_teacher:t', 't:teacher_of:l'], 'a teacher sees the relations they are part of')
    ok(psql("select subject_id || ':' || relation || ':' || object_id from inst.relations order by 1", 'c') == ['c:co_teacher:t', 't:teacher_of:l'], "a co-teacher also sees the relations of the teacher they work with")
    ok(psql("select subject_id || ':' || relation || ':' || object_id from inst.relations order by 1", 'l') == ['g:guardian_of:l', 't:teacher_of:l'], 'a learner sees who teaches them and who is their guardian')
    ok(psql("select count(*) from inst.relations", 's') == ['0'], 'staff see no relations they are not part of')
    ok(psql("select count(*) from inst.relations", 'a') == ['0'], "a foreign tenant's owner sees none")
    ok(psql("select inst.person_related('tn_b', 'teacher_of', 'l')", 't') == ['t'] and psql("select inst.person_related('tn_b', 'teacher_of', 'l')", 'c') == ['f'], 'person_related answers for the person asking only')
    ok(psql("delete from inst.relations where subject_id = 't' returning 1", 't') == [], 'a teacher cannot remove their relation')
    psql("insert into inst.memberships (tenant_id, person_id, roles) values ('tn_b', 'e', '{learner}')", 'b')
    psql("insert into inst.relations (tenant_id, subject_id, relation, object_id, created_by) values ('tn_b', 't', 'teacher_of', 'e', 'b')", 'b')
    ok(psql("select count(*) from inst.relations where object_id = 'e'", 'e') == ['1'], 'a learner sees who teaches them')
    psql("update inst.memberships set status = 'ended' where tenant_id = 'tn_b' and person_id = 'e'", 'b')
    ok(psql("select count(*) from inst.relations", 'e') == ['0'], 'once their membership ended, they no longer see it')
    ok(psql("delete from inst.relations where subject_id = 'g' returning 1", 'b') == ['1'], 'a manager removes one')

    # service principals and grants: managers only, sponsored and issued in their own name
    psql("insert into inst.service_principals (id, tenant_id, name, sponsor_id) values ('sp_report01', 'tn_b', 'Report', 'b')", 'b')
    psql("insert into inst.grants (id, tenant_id, principal_id, actions, issued_by) values ('gr_report01', 'tn_b', 'sp_report01', '{tenant.read}', 'b')", 'b')
    ok(psql("select id from inst.service_principals", 'b') == ['sp_report01'] and psql("select id from inst.grants", 'b') == ['gr_report01'], "B's owner creates a service principal and grants it")
    for who in ('t', 'l', 's', 'a'):
        ok(psql("select count(*) from inst.service_principals", who) == ['0'] and psql("select count(*) from inst.grants", who) == ['0'], f'person {who} sees no service principal nor grant')
    ok(psql("insert into inst.service_principals (id, tenant_id, name, sponsor_id) values ('sp_report02', 'tn_b', 'R', 'x')", 'b', expect_error=True), 'a sponsor is the manager who asks, not someone else')
    ok(psql("insert into inst.grants (id, tenant_id, principal_id, actions, issued_by) values ('gr_report02', 'tn_b', 'sp_report01', '{grant.issue}', 't')", 't', expect_error=True), 'a teacher cannot grant')
    psql("insert into inst.service_principals (id, tenant_id, name, sponsor_id) values ('sp_alpha001', 'tn_a', 'A', 'a')", 'a')
    ok(psql("insert into inst.grants (id, tenant_id, principal_id, actions, issued_by) values ('gr_cross01', 'tn_b', 'sp_alpha001', '{tenant.read}', 'b')", 'b', expect_error=True), "a grant cannot name another tenant's principal")
    ok(psql("update inst.service_principals set status = 'disabled' where id = 'sp_report01' returning 1", 'a') == [], "a foreign owner cannot disable B's principal")
    ok(psql("update inst.service_principals set status = 'disabled' where id = 'sp_report01' returning 1", 'b') == ['1'], "B's owner disables it")

    # the audit log: appended only through inst.audit_append, chained, read by managers; tampering shows
    import hashlib
    for who, action, outcome in (('b', 'org.update_tenant', 'ok'), ('t', 'tenant.update', 'denied'), ('a', 'tenant.read', 'denied'), ('b', 'iam.issue_grant', 'ok')):
        psql(f"select seq from inst.audit_append('tn_b', '{action}', null, '{outcome}', '{{r1,r2}}', 'corr-1', 1766000000000)", who)
    ok(psql("select count(*) from inst.audit_log", 'b') == ['3'], "B's owner reads B's three entries (an outsider's refused attempt is not one of them: S1-10)")
    ok(psql("select actor_id || '|' || action || '|' || attempts from inst.security_events where tenant_id = 'tn_b'") == ['a|tenant.read|1'], "… it is counted apart, per hour, without its target")
    psql("select seq from inst.audit_append('tn_b', 'tenant.read', 'ARBITRARY <script> text', 'denied', '{}', null, 1766000000001)", 'a')
    ok(psql("select attempts from inst.security_events where tenant_id = 'tn_b'") == ['2'] and psql("select count(*) from inst.audit_log where target like 'ARBITRARY%'") == ['0'], "an outsider's text never reaches the tenant's log; a second attempt in the hour adds to the count")
    ok(psql("select count(*) from inst.security_events", 'b', expect_error=True), 'the API role reads no security events')
    psql("select set_config('noema.via', 'agent', false); select seq from inst.audit_append('tn_b', 'org.update_tenant', null, 'ok', '{}', null, 1766000000002)", 'b')
    ok(psql("select actor_kind from inst.audit_log where tenant_id = 'tn_b' order by seq desc limit 1", 'b') == ['agent'], "an agent's entry says so (S1-08)")
    ok(psql("select count(*) from inst.audit_log", 't') == ['0'] and psql("select count(*) from inst.audit_log", 'a') == ['0'], 'a teacher and an outsider read none')
    ok(psql("select count(*) from inst.audit_append('tn_b', 'tenant.update', null, 'ok', '{}', null, 1)", 'a') == ['0'], "an outsider's non-refusal is not written")
    ok(psql("insert into inst.audit_log (tenant_id, seq, at_ms, actor_id, actor_kind, action, outcome, prev_hash, hash) values ('tn_b', 99, 1, 'b', 'person', 'x', 'ok', repeat('0', 64), repeat('0', 64))", 'b', expect_error=True), 'nobody inserts an entry directly')
    ok(psql("update inst.audit_log set action = 'x' returning 1", 'b', expect_error=True) or psql("update inst.audit_log set action = 'x' returning 1", 'b') == [], 'nobody updates an entry')
    ok(psql("delete from inst.audit_log returning 1", 'b', expect_error=True), 'nobody deletes an entry')
    def field(v):
        return '-' if v is None else f"{len(v.encode('utf-8'))}:{v}"
    def canonical(r):
        return (field(r['prev_hash']) + field(r['tenant_id']) + field(str(r['seq'])) + field(str(r['at_ms'])) + field(r['actor_id'])
                + field(r['actor_kind']) + field(r['action']) + field(r['target']) + field(r['outcome'])
                + f"{len(r['reasons'])}[" + ''.join(field(x) for x in r['reasons']) + ']' + field(r['correlation_id']))
    def chain_ok():
        prev, seq = '0' * 64, 0
        for line in psql("select row_to_json(l) from inst.audit_log l where tenant_id = 'tn_b' order by seq"):
            r = json.loads(line)
            if r['seq'] != seq + 1 or r['prev_hash'] != prev or hashlib.sha256(canonical(r).encode('utf-8')).hexdigest() != r['hash']: return r['seq']
            prev, seq = r['hash'], r['seq']
        return 0
    ok(chain_ok() == 0, 'the chain holds, recomputed independently in Python (the SQL and canonicalEntry() agree)')
    psql("update inst.audit_log set action = 'org.get_tenant' where tenant_id = 'tn_b' and seq = 2")
    ok(chain_ok() == 2, "the database's owner changes entry 2: the chain breaks at 2")
    psql("update inst.audit_log set action = 'tenant.update' where tenant_id = 'tn_b' and seq = 2")
    psql("delete from inst.audit_log where tenant_id = 'tn_b' and seq = 3")
    ok(chain_ok() == 4, 'an entry removed: the chain breaks at the next one')
    psql("truncate inst.audit_log")

    # oversight: the requester queues, a manager decides, the requester uses an approval once
    psql("insert into inst.oversight_items (id, tenant_id, kind, operation, input_hash, requested_by) values ('ov_1', 'tn_b', 'approve', 'grade.lock_period', repeat('a', 64), 't')", 't')
    ok(psql("insert into inst.oversight_items (id, tenant_id, kind, operation, input_hash, requested_by) values ('ov_2', 'tn_b', 'approve', 'x', repeat('a', 64), 'a')", 'a', expect_error=True), 'an outsider cannot queue in B')
    ok(psql("insert into inst.oversight_items (id, tenant_id, kind, operation, input_hash, requested_by, status, decided_by) values ('ov_3', 'tn_b', 'approve', 'y', repeat('a', 64), 't', 'approved', 't')", 't', expect_error=True), 'nobody queues an item already approved')
    ok(psql("insert into inst.oversight_items (id, tenant_id, kind, operation, input_hash, requested_by) values ('ov_4', 'tn_b', 'approve', 'grade.lock_period', repeat('a', 64), 't')", 't', expect_error=True), 'one open item per call')
    ok(psql("update inst.oversight_items set status = 'approved', decided_by = 'b' where id = 'ov_1' and tenant_id = 'tn_a' returning 1", 'b') == [], "an item is decided only in its own tenant")
    ok(psql("update inst.oversight_items set status = 'approved' where id = 'ov_1' returning 1", 't') == [], 'the requester cannot approve their own item')
    ok(psql("select inst.oversight_use('ov_1')", 't') == ['f'], '… nor use it before a manager approved it')
    ok(psql("update inst.oversight_items set status = 'approved', decided_by = 'b' where id = 'ov_1' returning 1", 'b') == ['1'], "B's owner approves it")
    ok(psql("select inst.oversight_use('ov_1')", 'b') == ['f'] and psql("select inst.oversight_use('ov_1')", 't') == ['t'] and psql("select inst.oversight_use('ov_1')", 't') == ['f'], 'only the requester uses the approval, once')

    # consents: the learner or a guardian gives and withdraws; managers read; a yes/no for any member; only the owner signs the DPA
    psql("update inst.memberships set status = 'active' where tenant_id = 'tn_b' and person_id = 'g'", 'b')
    psql("insert into inst.relations (tenant_id, subject_id, relation, object_id, created_by) values ('tn_b', 'g', 'guardian_of', 'l', 'b')", 'b')
    cons = "insert into inst.consents (id, tenant_id, subject_id, purpose, text_version, basis, given_by, given_at) values ('{id}', 'tn_b', 'l', 'learning_data', 'learning_data@2026-12-23', '{basis}', '{by}', {at})"
    psql(cons.format(id='cs_1', basis='self', by='l', at=1), 'l')
    ok(psql(cons.format(id='cs_2', basis='guardian', by='t', at=2), 't', expect_error=True), 'a teacher cannot consent for a learner')
    ok(psql(cons.format(id='cs_2', basis='guardian', by='b', at=2), 'b', expect_error=True), '… nor a manager')
    ok(psql(cons.format(id='cs_2', basis='self', by='g', at=2), 'g', expect_error=True), 'a guardian consents only as guardian')
    ok(psql(cons.format(id='cs_2', basis='guardian', by='g', at=2), 'g', expect_error=True), 'a guardian consents only for a learner marked under age')
    psql("insert into inst.under_age (tenant_id, person_id, adult_on, marked_by, marked_at) values ('tn_b', 'l', '2029-09-01', 'b', 1)", 'b')
    psql(cons.format(id='cs_2', basis='guardian', by='g', at=2), 'g')
    ok(psql("update inst.consents set purpose = 'media' where id = 'cs_1' returning 1", 'l', expect_error=True), 'the evidence of a consent is never rewritten (only the withdrawal columns may change)')
    ok(psql("select count(*) from inst.consents", 'b') == ['2'] and psql("select count(*) from inst.consents", 'g') == ['2'] and psql("select count(*) from inst.consents", 't') == ['0'] and psql("select count(*) from inst.consents", 'a') == ['0'], "the learner's consents: the guardian and B's owner read them, a teacher and A's owner do not")
    ok(psql("select inst.consent_in_force('tn_b', 'l', 'learning_data')", 't') == ['t'] and psql("select inst.consent_in_force('tn_b', 'l', 'learning_data')", 'a') == ['f'], 'whether it is in force: a yes for a member, nothing for an outsider')
    ok(psql("update inst.consents set status = 'withdrawn', withdrawn_by = 'b', withdrawn_at = 3 returning 1", 'b') == [], 'a manager cannot withdraw it')
    ok(psql("update inst.consents set status = 'withdrawn', withdrawn_by = 'g', withdrawn_at = 3 where status = 'given' returning 1", 'g') == ['1', '1'], 'the guardian withdraws it')
    ok(psql("select inst.consent_in_force('tn_b', 'l', 'learning_data')", 't') == ['f'], '… and it is no longer in force')
    ok(psql("update inst.consents set status = 'given', withdrawn_by = null, withdrawn_at = null returning 1", 'l', expect_error=True) or psql("update inst.consents set status = 'given', withdrawn_by = null, withdrawn_at = null returning 1", 'l') == [], 'a withdrawal is not undone (a new consent is given instead)')
    ok(psql("insert into inst.under_age (tenant_id, person_id, adult_on, marked_by, marked_at) values ('tn_b', 'l', '2029-09-01', 't', 1)", 't', expect_error=True), 'a teacher cannot mark a learner under age')
    ok(psql("update inst.under_age set adult_on = '2026-01-01' returning 1", 'l', expect_error=True) or psql("update inst.under_age set adult_on = '2026-01-01' returning 1", 'l') == [], 'a learner does not lift their own mark')
    ok(psql("select adult_on from inst.under_age", 'l') == ['2029-09-01'] and psql("select count(*) from inst.under_age", 't') == ['0'], 'the learner sees their mark, a teacher does not')
    dpa = "insert into inst.dpa_signatures (tenant_id, text_version, signed_by, signer_name, signer_role, signed_at) values ('tn_b', 'dpa@2026-12-23', '{by}', 'N', 'R', 1)"
    psql("insert into inst.memberships (tenant_id, person_id, roles) values ('tn_b', 'ad', '{admin}')", 'b')
    ok(psql(dpa.format(by='ad'), 'ad', expect_error=True), 'an admin does not sign the DPA')
    psql(dpa.format(by='b'), 'b')
    ok(psql("select text_version from inst.dpa_signatures", 't') == ['dpa@2026-12-23'] and psql("select count(*) from inst.dpa_signatures", 'a') == ['0'], "B's members see it, A's owner does not")
    ok(psql("update inst.dpa_signatures set signer_name = 'X' returning 1", 'b', expect_error=True) or psql("update inst.dpa_signatures set signer_name = 'X' returning 1", 'b') == [], 'a signature is never changed')

    # retention: members read the periods, a manager sets them; erasure: asked by the person (or a guardian of a marked
    # learner, or a manager), run only through inst.erase_step as the one who asked, once per context
    pol = "insert into inst.retention_policies (tenant_id, category, days, set_by, set_at) values ('tn_b', 'oversight_items', 900, '{by}', 1)"
    ok(psql(pol.format(by='t'), 't', expect_error=True), 'a teacher cannot set a retention period')
    psql(pol.format(by='b'), 'b')
    ok(psql("select days from inst.retention_policies", 't') == ['900'] and psql("select count(*) from inst.retention_policies", 'a') == ['0'], "B's members read it, A's owner does not")
    ok(psql("update inst.retention_policies set days = 800, set_by = 'b' returning 1", 't') == [], 'a teacher cannot change it')
    er = "insert into inst.erasure_requests (id, tenant_id, subject_id, requested_by, created_at) values ('{id}', 'tn_b', '{subject}', '{by}', 1)"
    ok(psql(er.format(id='er_t', subject='l', by='t'), 't', expect_error=True), 'a teacher cannot ask to erase a learner')
    ok(psql(er.format(id='er_a', subject='l', by='a'), 'a', expect_error=True), "… nor A's owner")
    ok(psql("insert into inst.erasure_requests (id, tenant_id, subject_id, requested_by, status, created_at) values ('er_x', 'tn_b', 'l', 'l', 'done', 1)", 'l', expect_error=True), 'nobody asks for one already done')
    psql(er.format(id='er_l', subject='l', by='l'), 'l')
    ok(psql("select count(*) from inst.erasure_requests", 'b') == ['1'] and psql("select count(*) from inst.erasure_requests", 't') == ['0'], "the request: B's owner sees it, a teacher does not")
    ok(psql("update inst.erasure_requests set status = 'done' returning 1", 'l', expect_error=True), 'nobody closes a request by hand')
    ok(psql("insert into inst.erasure_steps (request_id, tenant_id, requested_by, context, at_ms) values ('er_l', 'tn_b', 'l', 'audit', 1)", 'l', expect_error=True), 'nobody writes a step by hand')
    ok(psql("select inst.is_active_owner('tn_b', 'b')", 't') == ['t'] and psql("select inst.is_active_owner('tn_b', 'b')", 'a') == ['f'], 'whether someone is an active owner: answered to members only')
    ok(psql("select inst.erase_step('er_l', 'identity', 5) is null", 'b') == ['t'], 'a step runs only as the one who asked')
    ok(psql("select inst.erasure_finish('er_l', 5)", 'l') == ['f'], 'not finished before every step')
    psql(er.format(id='er_b', subject='b', by='b'), 'b')
    ok(psql("select inst.erase_step('er_b', 'consent', 5) is null", 'b') == ['t'] and psql("select status from inst.erasure_requests where id = 'er_b'", 'b') == ['failed'], 'an active owner who asks directly is not erased: the request fails')
    # S1-16: l's proposals to the catalogue (l belongs to no other tenant): an open one goes, a decided one keeps no words of theirs
    psql("insert into inst.pedagogy_releases (version, hash, body, counts, imported_at, imported_by) values ('9.0.0', repeat('a', 64), '{}', '{}', 1, 'svc')")
    pc = "insert into inst.pedagogy_corrections (id, release, target, target_id, field, proposed, reason, proposed_by, proposed_at, status) values ('{id}', '9.0.0', 'term', 'x', 'name', 'My words', 'My reason', 'l', 1, '{st}')"
    for pid, st in (('pc_lopen01', 'proposed'), ('pc_lappr01', 'approved'), ('pc_lrej001', 'rejected')): psql(pc.format(id=pid, st=st))
    first = psql("select inst.erase_step('er_l', 'identity', 5)", 'l')
    ok(psql("select id || ':' || proposed || ':' || reason || ':' || proposed_by from inst.pedagogy_corrections where release = '9.0.0' order by id") == ['pc_lappr01:My words:-:erased:er_l', 'pc_lrej001:-:-:erased:er_l'], 'S1-16: an open proposal goes; a decided one keeps no reason of theirs, a rejected one not their text either')
    ok(first and '"pedagogy_corrections": 1' in first[0] and '"pedagogy_corrections_text": 2' in first[0], 'S1-16: the receipt counts them')
    psql("truncate inst.pedagogy_corrections, inst.pedagogy_releases")
    ok(first and '"memberships": 1' in first[0] and psql("select inst.erase_step('er_l', 'identity', 9)", 'l') == first, 'identity: the membership goes, once')
    ok(psql("select count(*) from inst.memberships where person_id = 'l'", 'b') == ['0'] and psql("select count(*) from inst.relations where object_id = 'l' or subject_id = 'l'", 'b') == ['0'], '… with its relations')
    psql("insert into inst.roster_sources (id, tenant_id, kind, name, settings, connected_by, created_at, updated_at) values ('rsrc_b00e01', 'tn_b', 'csv', 'CSV', '{\"kind\": \"csv\"}', 'b', 1, 1)")
    psql("insert into inst.external_ids (tenant_id, source_id, kind, external_id, internal_id, person_id, \"values\", state, label, updated_at) values ('tn_b', 'rsrc_b00e01', 'person', 'L-7', 'l', 'l', '{\"givenName\": \"Lena\"}', 'active', 'Lena', 1), ('tn_b', 'rsrc_b00e01', 'enrolment', 'c1|L-7', 'en_y', 'l', '{}', 'active', 'Lena', 1)")
    steps = {c: psql(f"select inst.erase_step('er_l', '{c}', 6)", 'l') for c in ('consent', 'oversight', 'platform', 'audit', 'enrolment')}
    salt_b = (psql("select encode(salt, 'hex') from inst.roster_salts where tenant_id = 'tn_b'") or [''])[0]
    key_b = 's:' + __import__('hmac').new(bytes.fromhex(salt_b or '00'), b'rsrc_b00e01|L-7', 'sha256').hexdigest()
    ok(psql("select count(*) from inst.external_ids where source_id = 'rsrc_b00e01'") == ['0'] and len(salt_b) == 64
       and psql("select key || ':' || length(subject) || ':' || expires_at from inst.roster_suppressions where tenant_id = 'tn_b'") == [f'{key_b}:32:{6 + 180 * 86400000}']
       and '"external_ids": 2' in steps['enrolment'][0],
       'S1-06, S1-R2-06: erasure leaves the sources nothing of the person and the tenant’s list only the HMAC of their id under the tenant’s salt, for 180 days')
    psql("delete from inst.external_ids where source_id = 'rsrc_b00e01'; delete from inst.roster_sources where id = 'rsrc_b00e01'; delete from inst.roster_suppressions")
    enrol = json.loads(steps['enrolment'][0])
    ok(all(enrol['erased'].get(k) == 0 for k in ('tdev_simulations', 'tdev_rehearsals', 'tdev_reflections', 'tdev_advisor_suggestions', 'class_predictions', 'tdev_studies', 'tdev_progress', 'tdev_progress_heads', 'tdev_badges', 'tdev_group_members', 'tdev_observations')) and enrol['anonymised'].get('feature_switches_set_by') == 0 and enrol['anonymised'].get('tdev_observations_observer_id') == 0 and enrol['anonymised'].get('tdev_practice_groups_created_by') == 0 and enrol['anonymised'].get('lesson_plans_made_by') == 0, f'S1-23: teacher development reports its counts like the plans and predictions, zeros too {enrol}')
    ok(psql("select count(*) from inst.consents where subject_id = 'l'") == ['0'] and psql("select count(*) from inst.consents where subject_id = 'erased:er_l'") == ['2'], 'consent: kept as proof under an id linked to nobody')
    ok(psql("select inst.erasure_finish('er_l', 7)", 'l') == ['t'] and psql("select status, subject_id, requested_by from inst.erasure_requests where id = 'er_l'", 'b') == ['done|erased:er_l|erased:er_l'], 'finished once every context ran; the receipt names the person no more')
    ok(psql("select count(*) from inst.erasure_steps where request_id = 'er_l'", 'b') == ['6'] and psql("select count(*) from inst.erasure_steps", 't') == ['0'], 'the receipt: a manager sees its steps, a teacher does not')
    ok(psql("select inst.erase_step('er_l', 'identity', 8) is null", 'l') == ['t'], 'a closed request runs nothing')
    psql("insert into inst.consents (id, tenant_id, subject_id, purpose, text_version, basis, given_by, given_at, status, withdrawn_by, withdrawn_at) select 'cs_y', 'tn_b', 'k', 'media', 'media@2026-12-23', 'self', 'k', 1, 'withdrawn', 'k', (extract(epoch from now()) * 1000)::bigint - 86400000")
    psql("select inst.retention_sweep(9999999999999)", 'b')
    ok(psql("select count(*) from inst.consents where id = 'cs_y'") == ['1'], "a clock far ahead does not shorten a period (the database's clock caps it)")

    # invitations: a manager or a teacher (learners only) invites; the use count moves only by acceptance, which runs in
    # inst.accept_invitation and enrols a person once per invitation, also when two acceptances race
    inv = "insert into inst.invitations (id, tenant_id, code, role, max_uses, created_by, created_at) values ('{id}', 'tn_b', '{code}', '{role}', {uses}, '{by}', 1)"
    psql("insert into inst.dpa_signatures (tenant_id, text_version, signed_by, signer_name, signer_role, signed_at) values ('tn_b', 'dpa@2027-01-01', 'b', 'N', 'R', 2) on conflict do nothing", 'b')
    ok(psql(inv.format(id='iv_t1', code='ABCDEFGH', role='teacher', uses=5, by='t'), 't', expect_error=True), 'a teacher cannot invite a teacher')
    ok(psql(inv.format(id='iv_a1', code='ABCDEFGH', role='learner', uses=5, by='a'), 'a', expect_error=True), "A's owner cannot invite into B")
    ok(psql("insert into inst.invitations (id, tenant_id, code, role, max_uses, uses, created_by, created_at) values ('iv_u', 'tn_b', 'ABCDEFGH', 'learner', 5, 4, 't', 1)", 't', expect_error=True), 'nobody sets the use count')
    psql(inv.format(id='iv_1', code='ABCDEFGH', role='learner', uses=5, by='t'), 't')
    ok(psql("update inst.invitations set uses = 0 returning 1", 'b', expect_error=True), 'nobody moves the use count by hand')
    ok(psql("insert into inst.enrolments (id, tenant_id, person_id, invitation_id, role, from_ms) values ('en_x', 'tn_b', 'z', 'iv_1', 'learner', 1)", 'z', expect_error=True), 'nobody enrols by hand')
    import concurrent.futures
    with concurrent.futures.ThreadPoolExecutor(4) as pool:
        answers = list(pool.map(lambda n: psql(f"select inst.accept_invitation('ABCDEFGH', 'en_{n}', 10) ->> 'status'", 'z')[0], range(4)))
    ok(sorted(answers) == ['already', 'already', 'already', 'enrolled'], 'four acceptances at once by the same person: one enrolment (' + ', '.join(sorted(answers)) + ')')
    ok(psql("select count(*) from inst.enrolments where person_id = 'z'", 'b') == ['1'] and psql("select uses from inst.invitations where id = 'iv_1'", 'b') == ['1'], '… and one use')
    ok(psql("select roles from inst.memberships where tenant_id = 'tn_b' and person_id = 'z'", 'z') == ['{learner}'], 'z is a learner of B')
    # an invited membership becomes active; an ended one takes a place only if there is room; nobody joins while erased
    psql(inv.format(id='iv_2', code='BCDEFGHJ', role='learner', uses=50, by='t'), 't')
    psql("insert into inst.memberships (tenant_id, person_id, roles, status) values ('tn_b', 'vi', '{learner}', 'invited'), ('tn_b', 'we', '{learner}', 'ended')")
    ok(psql("select inst.accept_invitation('BCDEFGHJ', 'en_v', 10) ->> 'status'", 'vi') == ['enrolled'] and psql("select status from inst.memberships where tenant_id = 'tn_b' and person_id = 'vi'") == ['active'], 'an invited member accepts and becomes active')
    psql("update inst.tenants set max_members = (select count(*) from inst.memberships where tenant_id = 'tn_b' and status <> 'ended') where id = 'tn_b'")
    ok(psql("select inst.accept_invitation('BCDEFGHJ', 'en_w', 10) ->> 'status'", 'we') == ['full'] and psql("select status from inst.memberships where tenant_id = 'tn_b' and person_id = 'we'") == ['ended'], 'an ended member finds a full tenant full')
    psql("update inst.tenants set max_members = 100 where id = 'tn_b'")
    psql("insert into inst.erasure_requests (id, tenant_id, subject_id, requested_by, created_at) values ('er_e', 'tn_b', 'we', 'b', 10)")
    ok(psql("select inst.accept_invitation('BCDEFGHJ', 'en_w', 10) ->> 'status'", 'we') == ['suspended'], 'nobody joins while their erasure runs')
    psql("delete from inst.erasure_requests where id = 'er_e'")
    ok(psql("select inst.invitation_preview('ABCDEFGH', 10) ->> 'tenantName'", 'y') != [] and psql("select count(*) from inst.invitations", 'y') == ['0'], 'someone outside sees what a code leads to, not the invitations')
    ok(psql("update inst.invitations set status = 'revoked', revoked_by = 'z', revoked_at = 11 where id = 'iv_1' returning 1", 'z') == [], 'a learner cannot revoke it')
    ok(psql("update inst.invitations set status = 'revoked', revoked_by = 't', revoked_at = 11 where id = 'iv_1' returning 1", 't') == ['1'], 'its maker revokes it')
    ok(psql("select inst.accept_invitation('ABCDEFGH', 'en_9', 12) ->> 'status'", 'y') == ['revoked'], 'a revoked invitation lets nobody in')

    # class spaces: a learner reads only the classes they are enrolled in; their teachers post; nothing is changed by hand
    psql("insert into inst.class_spaces (id, tenant_id, title, created_by, created_at) values ('cl_bclass1', 'tn_b', 'B class', 't', 1)", 't')
    ok(psql("insert into inst.class_spaces (id, tenant_id, title, created_by, created_at) values ('cl_zclass1', 'tn_b', 'Z class', 'z', 1)", 'z', expect_error=True), 'a learner makes no class')
    ok(psql("insert into inst.class_spaces (id, tenant_id, title, created_by, created_at) values ('cl_aclass1', 'tn_b', 'A class', 'a', 1)", 'a', expect_error=True), "A's owner makes no class in B")
    psql(inv.format(id='iv_3', code='CDEFGHJK', role='learner', uses=50, by='t'), 't')
    psql("update inst.invitations set class_id = 'cl_bclass1' where id = 'iv_3'")
    ok(psql("select count(*) from inst.class_spaces", 'z') == ['0'], 'a learner of B not in the class does not see it')
    ok(psql("select inst.accept_invitation('CDEFGHJK', 'en_zc', 20) ->> 'status'", 'z') == ['enrolled'] and psql("select id from inst.class_spaces", 'z') == ['cl_bclass1'], '… and sees it once enrolled in it')
    psql("insert into inst.class_posts (id, tenant_id, class_id, author_id, body, created_at) values ('cp_1', 'tn_b', 'cl_bclass1', 't', 'Hello', 21)", 't')
    ok(psql("insert into inst.class_posts (id, tenant_id, class_id, author_id, body, created_at) values ('cp_2', 'tn_b', 'cl_bclass1', 'z', 'Hi', 22)", 'z', expect_error=True), 'a learner does not post')
    ok(psql("insert into inst.class_posts (id, tenant_id, class_id, author_id, body, created_at, seq) values ('cp_3', 'tn_b', 'cl_bclass1', 't', 'Hi', 22, 1)", 't', expect_error=True), 'nobody sets a post’s place')
    ok(psql("update inst.class_posts set body = 'changed' returning 1", 't', expect_error=True), 'nobody changes a post')
    ok(psql("select body from inst.class_posts", 'z') == ['Hello'] and psql("select count(*) from inst.class_posts", 'vi') == ['0'], 'its members read the stream, other members of B do not')
    psql("insert into inst.class_roadmaps (tenant_id, class_id, roadmap_id, title, attached_by, attached_at) values ('tn_b', 'cl_bclass1', 'cphys2', 'Mechanics', 't', 23)", 't')
    ok(psql("select roadmap_id from inst.class_roadmaps", 'z') == ['cphys2'], 'an attached Roadmap reaches the class’s learner')
    ok(psql("select count(*) from inst.enrolments where class_id = 'cl_bclass1'", 't') == ['1'] and psql("select count(*) from inst.enrolments", 'z') == ['2'], 'its teacher sees the class’s enrolments; a learner only their own')

    ok(psql("insert into inst.class_roadmaps (tenant_id, class_id, roadmap_id, title, attached_by, attached_at) values ('tn_a', 'cl_bclass1', 'cphys3', 'X', 'a', 24)", 'a', expect_error=True) and psql("insert into inst.class_posts (id, tenant_id, class_id, author_id, body, created_at) values ('cp_9', 'tn_a', 'cl_bclass1', 'a', 'X', 24)", expect_error=True), "a post or an attachment names a class of its own tenant only (even A's owner, even as the database's owner)")
    psql("insert into inst.erasure_requests (id, tenant_id, subject_id, requested_by, created_at) values ('er_t', 'tn_b', 't', 'b', 25)")
    ok(psql("select inst.class_write_allowed('tn_b')", 't') == ['f'] and psql("select inst.class_write_allowed('tn_b')", 'z') == ['t'], 'nobody writes in classes while their erasure is open')
    psql("delete from inst.erasure_requests where id = 'er_t'")

    # a school's exams (S1-ASM, 051): the bank is the staff's; an exam's header every member's, its plan its staff's; a
    # learner reads their own sitting and marks only; nothing crosses tenants
    psql("insert into inst.exam_items (id, tenant_id, version, created_by, created_at, updated_by, updated_at) values ('xi_rlsitem1', 'tn_b', 1, 't', 1, 't', 1)", 't')
    psql("""insert into inst.exam_item_versions (tenant_id, item_id, version, content, made_by, made_at) values ('tn_b', 'xi_rlsitem1', 1, '{"stem": "6 x 7"}', 't', 1)""", 't')
    ok(psql("select count(*) from inst.exam_items", 'z') == ['0'] and psql("select count(*) from inst.exam_item_versions", 'z') == ['0'] and psql("select count(*) from inst.exam_items", 'a') == ['0'], 'S1-ASM: a learner and a foreign owner read no item of the bank')
    ok(psql("insert into inst.exam_items (id, tenant_id, version, created_by, created_at, updated_by, updated_at) values ('xi_rlsitem2', 'tn_b', 1, 'z', 1, 'z', 1)", 'z', expect_error=True), 'S1-ASM: a learner adds no item')
    ok(psql("update inst.exam_item_versions set made_by = 't' returning 1", 't', expect_error=True), 'S1-ASM: a version is never changed')
    ex = "insert into inst.exams (id, tenant_id, term_id, class_id, title, kind, minutes, created_by, created_at, updated_by, updated_at) values ('{id}', 'tn_b', 'cp_rlsterm1', 'cl_bclass1', 'Test', 'written', 45, '{by}', 1, '{by}', 1)"
    psql(ex.format(id='ex_rlsexam1', by='t'), 't')
    psql("insert into inst.exam_plans (tenant_id, exam_id, class_id, delivery, seed, updated_by, updated_at) values ('tn_b', 'ex_rlsexam1', 'cl_bclass1', '{}', 'seed-rls-0001', 't', 1)", 't')
    ok(psql(ex.format(id='ex_rlsexam2', by='z'), 'z', expect_error=True) and psql(ex.format(id='ex_rlsexam3', by='a'), 'a', expect_error=True), 'S1-ASM: a learner and a foreign owner set no exam')
    ok(psql("select id from inst.exams", 'z') == ['ex_rlsexam1'] and psql("select count(*) from inst.exams", 'a') == ['0'], 'S1-ASM: a member reads the exam’s header, a foreign owner nothing')
    ok(psql("select count(*) from inst.exam_plans", 'z') == ['0'] and psql("select count(*) from inst.exam_plans", 't') == ['1'], 'S1-ASM: the plan (blueprint, seed) is its staff’s only')
    ok(psql("update inst.exams set title = 'x' returning 1", 'z') == [], 'S1-ASM: a learner changes no exam')
    si = "insert into inst.exam_sittings (tenant_id, exam_id, class_id, learner_id, minutes, updated_by, updated_at) values ('tn_b', 'ex_rlsexam1', 'cl_bclass1', '{l}', 45, '{by}', 1)"
    psql(si.format(l='z', by='t'), 't')
    psql(si.format(l='vi', by='t'), 't')
    ok(psql(si.format(l='y', by='z'), 'z', expect_error=True), 'S1-ASM: a learner makes no sitting')
    ok(psql("select learner_id from inst.exam_sittings", 'z') == ['z'] and psql("select count(*) from inst.exam_sittings", 't') == ['2'] and psql("select count(*) from inst.exam_sittings", 'a') == ['0'], 'S1-ASM: a learner reads their own sitting; its teacher all')
    ok(psql("update inst.exam_sittings set comparable = true returning 1", 'z') == [], 'S1-ASM: a learner changes no sitting')
    psql("insert into inst.exam_marks (tenant_id, exam_id, class_id, learner_id, sheet, criterion, level, points, marked_by, marked_at, recorded_at) values ('tn_b', 'ex_rlsexam1', 'cl_bclass1', 'vi', 'check', 'explains', 'yes', 2, 't', 1, 1)", 't')
    ok(psql("select count(*) from inst.exam_marks", 'z') == ['0'] and psql("select count(*) from inst.exam_marks", 'vi') == ['1'], 'S1-ASM: a learner reads their own marks, not another’s')
    ok(psql("insert into inst.exam_marks (tenant_id, exam_id, class_id, learner_id, sheet, criterion, level, points, marked_by, marked_at, recorded_at) values ('tn_b', 'ex_rlsexam1', 'cl_bclass1', 'z', 'check', 'explains', 'yes', 2, 'z', 1, 1)", 'z', expect_error=True), 'S1-ASM: a learner marks nothing')
    # the diagnosis after the score is final (LX-EXAM, 054): the map and a draft are the exam's staff's; the learner reads
    # their own once a person approved it, another learner never; nothing crosses tenants
    psql("insert into inst.exam_diagnosis_maps (tenant_id, exam_id, class_id, updated_by, updated_at) values ('tn_b', 'ex_rlsexam1', 'cl_bclass1', 't', 1)", 't')
    ok(psql("select count(*) from inst.exam_diagnosis_maps", 'z') == ['0'] and psql("select count(*) from inst.exam_diagnosis_maps", 't') == ['1'] and psql("select count(*) from inst.exam_diagnosis_maps", 'a') == ['0'], 'LX-EXAM: the diagnosis map is the exam’s staff’s only')
    dg = "insert into inst.exam_diagnoses (tenant_id, exam_id, class_id, learner_id, finalised_at, round, outcomes, computed_by, computed_at, updated_by, updated_at) values ('tn_b', 'ex_rlsexam1', 'cl_bclass1', '{l}', 1, 1, '[]', '{by}', 1, '{by}', 1)"
    psql(dg.format(l='z', by='t'), 't')
    ok(psql(dg.format(l='vi', by='z'), 'z', expect_error=True), 'LX-EXAM: a learner diagnoses nobody')
    ok(psql("select count(*) from inst.exam_diagnoses", 'z') == ['0'], 'LX-EXAM: a draft diagnosis is not the learner’s to read')
    ok(psql("update inst.exam_diagnoses set status = 'approved', approved_by = 'z', approved_at = 2 returning 1", 'z') == [], 'LX-EXAM: a learner approves nothing')
    ok(psql("update inst.exam_diagnoses set status = 'approved', approved_by = 't', approved_at = 2, updated_by = 't' returning 1", 't') == ['1'], 'LX-EXAM: the exam’s teacher approves it')
    ok(psql("select learner_id from inst.exam_diagnoses", 'z') == ['z'] and psql("select count(*) from inst.exam_diagnoses", 'vi') == ['0'] and psql("select count(*) from inst.exam_diagnoses", 'a') == ['0'], 'LX-EXAM: approved, the learner reads their own; another learner and a foreign owner nothing')

    # marking (S1-MARK, 053): the staff set it up; a marker (a member of staff named in the setup and on the answer) reads
    # the answers given to them and marks them, under codes; a learner reads their own script once released and appeals
    # it; a mark is never changed; nothing crosses tenants
    psql("insert into inst.memberships (tenant_id, person_id, roles) values ('tn_b', 'mq', '{teacher}')", 'b')
    mk = "insert into inst.exam_marking (tenant_id, exam_id, class_id, markers, updated_by, updated_at) values ('tn_b', 'ex_rlsexam1', 'cl_bclass1', '{{mq,s}}', '{by}', 1)"
    ok(psql(mk.format(by='z'), 'z', expect_error=True) and psql(mk.format(by='mq'), 'mq', expect_error=True), 'S1-MARK: a learner and a marker set up no marking')
    psql(mk.format(by='t'), 't')
    ok(psql("select count(*) from inst.exam_marking", 'mq') == ['1'] and psql("select count(*) from inst.exam_marking", 'z') == ['0'] and psql("select count(*) from inst.exam_marking", 'a') == ['0'], 'S1-MARK: a named marker reads the setup; a learner and a foreign owner do not')
    sc_ = "insert into inst.exam_scripts (tenant_id, exam_id, class_id, learner_id, code, updated_by, updated_at) values ('tn_b', 'ex_rlsexam1', 'cl_bclass1', '{l}', '{code}', '{by}', 1)"
    ok(psql(sc_.format(l='z', code='ABCD-EFGH', by='mq'), 'mq', expect_error=True), 'S1-MARK: a marker makes no script (the link of a code to a learner)')
    psql(sc_.format(l='z', code='ABCD-EFGH', by='t'), 't')
    psql(sc_.format(l='vi', code='JKMN-PQRS', by='t'), 't')
    ok(psql("select count(*) from inst.exam_scripts", 'mq') == ['0'], 'S1-MARK: a marker never reads which learner has which code')
    rs = "insert into inst.exam_responses (tenant_id, exam_id, class_id, code, position, item_id, version, kind, outcome_id, level, max, markers, recorded_by, recorded_at) values ('tn_b', 'ex_rlsexam1', 'cl_bclass1', '{code}', 1, 'xi_rlsitem1', 1, 'open', 'lo_x', 'apply', 4, '{{{m}}}', '{by}', 1)"
    psql(rs.format(code='ABCD-EFGH', m='mq', by='t'), 't')
    psql(rs.format(code='JKMN-PQRS', m='s', by='t'), 't')
    ok(psql("select code from inst.exam_responses", 'mq') == ['ABCD-EFGH'] and psql("select count(*) from inst.exam_responses", 'z') == ['0'] and psql("select count(*) from inst.exam_responses", 'a') == ['0'], 'S1-MARK: a marker reads the answers given to them only; a learner and a foreign owner none')
    xs = "insert into inst.exam_scores (id, tenant_id, exam_id, class_id, code, position, round, points, markers, marked_by, marked_at) values ('{id}', 'tn_b', 'ex_rlsexam1', 'cl_bclass1', '{code}', 1, 'first', 3, '{{{m}}}', '{by}', 1)"
    psql(xs.format(id='xk_rlsscore1', code='ABCD-EFGH', m='mq', by='mq'), 'mq')
    ok(psql(xs.format(id='xk_rlsscore2', code='JKMN-PQRS', m='mq', by='mq'), 'mq', expect_error=True), 'S1-MARK: a marker cannot name themselves on an answer that is not theirs')
    ok(psql(xs.format(id='xk_rlsscore3', code='JKMN-PQRS', m='s', by='mq'), 'mq', expect_error=True), 'S1-MARK: nor mark one given to someone else')
    ok(psql(xs.format(id='xk_rlsscore4', code='ABCD-EFGH', m='mq', by='t'), 'mq', expect_error=True), 'S1-MARK: nobody marks in someone else’s name')
    ok(psql("update inst.exam_scores set points = 4 returning 1", 't', expect_error=True), 'S1-MARK: a mark is never changed, only replaced')
    ok(psql("select count(*) from inst.exam_scores", 's') == ['0'] and psql("select count(*) from inst.exam_scores", 't') == ['1'], 'S1-MARK: another marker does not see it; the staff do')
    ok(psql("select count(*) from inst.exam_scripts", 'z') == ['0'], 'S1-MARK: a learner sees no script before the release')
    psql("update inst.exam_scripts set status = 'released', total = 3, max = 4, released_at = 2, appeal_until = 99 where learner_id = 'z'", 't')
    ok(psql("select code from inst.exam_scripts", 'z') == ['ABCD-EFGH'] and psql("select count(*) from inst.exam_scripts", 'vi') == ['0'], 'S1-MARK: once released, the learner reads their own script; another learner not')
    ok(psql("update inst.exam_scripts set total = 4 returning 1", 'z') == [], 'S1-MARK: a learner changes no result')
    ap = "insert into inst.exam_appeals (id, tenant_id, exam_id, class_id, learner_id, position, reason, filed_by, filed_at, before, updated_by, updated_at) values ('{id}', 'tn_b', 'ex_rlsexam1', 'cl_bclass1', '{l}', 1, 'Please', '{by}', 3, 3, '{by}', 3)"
    psql(ap.format(id='xa_rlsappeal1', l='z', by='z'), 'z')
    ok(psql(ap.format(id='xa_rlsappeal2', l='vi', by='z'), 'z', expect_error=True), 'S1-MARK: a learner appeals only their own result')
    ok(psql("select count(*) from inst.exam_appeals", 't') == ['1'] and psql("select count(*) from inst.exam_appeals", 'mq') == ['0'] and psql("select count(*) from inst.exam_appeals", 'vi') == ['0'], 'S1-MARK: the staff read the appeal; a marker not named its reviewer and another learner do not')
    ok(psql("update inst.exam_appeals set status = 'upheld' returning 1", 'z') == [], 'S1-MARK: the learner decides nothing')

    # share contracts: the class's teacher proposes, only the learner accepts and sends; the terms never change
    sc = "insert into inst.share_contracts (id, tenant_id, enrolment_id, person_id, class_id, subjects, types, detail, from_ms, status, proposed_by, proposed_at) values ('{id}', 'tn_b', 'en_zc', 'z', 'cl_bclass1', '{{math}}', '{{answer.given}}', 'raw', 1, 'proposed', '{by}', 30)"
    psql(sc.format(id='sc_zshare1', by='t'), 't')
    ok(psql(sc.format(id='sc_zshare2', by='z'), 'z', expect_error=True) and psql(sc.format(id='sc_zshare3', by='vi'), 'vi', expect_error=True), 'the learner or another learner proposes nothing')
    ok(psql(sc.format(id='sc_zshare4', by='b'), 't', expect_error=True), 'nobody proposes in someone else’s name')
    ok(psql("select count(*) from inst.share_contracts", 'vi') == ['0'] and psql("select count(*) from inst.share_contracts", 'z') == ['1'] and psql("select count(*) from inst.share_contracts", 'a') == ['0'], 'the learner sees their contract; another learner and the other tenant do not')
    ok(psql("update inst.share_contracts set subjects = '{all}' returning 1", 't', expect_error=True), 'nobody widens the terms')
    ok(psql("update inst.share_contracts set status = 'accepted', accepted_at = 31 returning 1", 'z') == ['1'], 'the learner accepts')
    ev = "insert into inst.shared_events (tenant_id, contract_id, enrolment_id, person_id, class_id, event_id, type, subject, day, hlc, detail, data, received_at) values ('tn_b', 'sc_zshare1', 'en_zc', 'z', 'cl_bclass1', '{id}', 'answer.given', 'math', '2026-12-23', '000000000000032-00000-d', 'raw', '{{}}', 32)"
    psql(ev.format(id='ev_1'), 'z')
    ok(psql(ev.format(id='ev_2'), 't', expect_error=True), 'only the learner sends their events')
    ok(psql("select count(*) from inst.shared_events", 't') == ['1'] and psql("select count(*) from inst.shared_events", 'vi') == ['0'], 'the class’s teacher reads them; another learner does not')
    ok(psql("update inst.shared_events set data = '{\"x\": 1}' returning 1", 'z') == [] and psql("update inst.shared_events set type = 'hint.used' returning 1", 'z', expect_error=True) and psql("delete from inst.shared_events returning 1", 't', expect_error=True), 'nobody changes a raw shared event or deletes one by hand')
    ok(psql("update inst.shared_events set hlc = '000000000000001-00000-d' where event_id = 'ev_1'", expect_error=True) and psql("select hlc from inst.shared_events where event_id = 'ev_1'") == ['000000000000032-00000-d'], 'S2-18: no update takes a shared event’s stamp back, not even the owner’s (030)')
    ok(psql(ev.format(id='ev_3').replace("'cl_bclass1', 'ev_3'", "null, 'ev_3'"), 'z', expect_error=True), 'an event carries its contract’s class (not none)')
    psql("insert into inst.class_spaces (id, tenant_id, title, created_by, created_at) values ('cl_bclass2', 'tn_b', 'B two', 't', 1)", 't')
    ok(psql(sc.format(id='sc_zshare5', by='t').replace("'z', 'cl_bclass1'", "'z', 'cl_bclass2'"), 't', expect_error=True), 'a contract carries its enrolment’s class')
    ok(psql("update inst.share_contracts set status = 'ended', ended_by = 'z', ended_at = 33 returning 1", 't', expect_error=True), 'a teacher ends a contract only in their own name')
    ok(psql("update inst.share_contracts set status = 'ended', ended_by = 't', ended_at = 33 returning 1", 't') == ['1'], 'the class’s teacher ends it')
    ok(psql("update inst.share_contracts set status = 'accepted', ended_by = null, ended_at = null returning 1", 'z', expect_error=True), 'S1-20: the learner cannot open an ended contract again')
    ok(psql(ev.format(id='ev_4'), 'z', expect_error=True), 'S1-20: nothing goes under an ended contract')

    # notifications: a member tells another in their own name; the recipient's choices plan the deliveries, after their
    # quiet hours in their time zone (as quietEnd does); only the recipient reads them
    psql("insert into inst.notify_prefs (person_id, channels, quiet_from, quiet_to, time_zone, updated_at) values ('z', '{\"class.posted\": [\"email\"]}', 1320, 420, 'Europe/Athens', 1)", 'z')
    ok(psql("insert into inst.notify_prefs (person_id, updated_at) values ('vi', 1)", 'z', expect_error=True), 'nobody sets another’s choices')
    nt = "insert into inst.notifications (id, person_id, tenant_id, kind, params, source, created_by, created_at) values ('{id}', '{to}', 'tn_b', 'class.posted', '{{}}', '{src}', '{by}', {at})"
    psql(nt.format(id='nt_rls0001', to='z', src='cp_1', by='t', at=1798061400000), 't')
    ok(psql("select due_at from inst.notification_deliveries", 'z') == ['1798088400000'], 'an e-mail at 23:30 in Athens waits until 07:00 there')
    ok(psql("select count(*) from inst.notification_deliveries", 't') == ['0'] and psql("select count(*) from inst.notifications", 't') == ['0'], 'the teller reads neither the notification nor its deliveries')
    ok(psql(nt.format(id='nt_rls0002', to='z', src='cp_2', by='b', at=1), 't', expect_error=True), 'nobody tells in another’s name')
    ok(psql(nt.format(id='nt_rls0003', to='z', src='cp_3', by='a', at=1), 'a', expect_error=True), 'someone of another tenant tells nobody here')
    ok(psql(nt.format(id='nt_rls0005', to='t', src='cp_5', by='z', at=1), 'z', expect_error=True), 'S1-20: a learner tells nobody (a forged notification)')
    ok(psql(nt.format(id='nt_rls0006', to='t', src='en_forged', by='z', at=1).replace("'class.posted'", "'enrol.joined'"), 'z', expect_error=True), 'S1-20: enrol.joined only of the learner’s own enrolment, to the one who invited them')
    psql(nt.format(id='nt_rls0004', to='y', src='cp_4', by='t', at=1), 't')
    ok(psql("select count(*) from inst.notifications where id = 'nt_rls0004'") == ['0'], 'a notification to someone outside the tenant is dropped')
    ok(psql("update inst.notifications set kind = 'share.ended' returning 1", 'z', expect_error=True) and psql("update inst.notifications set read_at = 5 returning 1", 'z') == ['1'], 'its owner marks it read, nothing else')
    ok(psql("insert into inst.notification_deliveries (notification_id, channel, person_id, due_at) values ('nt_rls0001', 'push', 'z', 1)", 'z', expect_error=True), 'nobody plans a delivery by hand')
    for (now, q, tz, want) in [(1806181200000, (1320, 420), 'Europe/Athens', 1806206400000), (1824926400000, (1320, 420), 'Europe/Athens', 1824958800000), (1805004900000, (1320, 420), 'America/New_York', 1805022000000), (1825565400000, (1320, 420), 'America/New_York', 1825588800000), (1825564500000, (0, 90), 'America/New_York', 1825569000000)]:
        ok(psql(f"select inst.quiet_end({now}, {q[0]}::smallint, {q[1]}::smallint, '{tz}')") == [str(want)], f'quiet hours end where quietEnd says ({tz}, {now})')
    ok(psql("select * from inst.claim_deliveries(1798088400001, 10)", 'z', expect_error=True) and psql("select inst.finish_delivery('nt_rls0001', 'email', 1, 'sent', 1, null, null)", 'z', expect_error=True), 'the worker’s functions refuse inside a person’s unit of work')
    claimed = psql("select notification_id || ' ' || channel || ' ' || locale || ' ' || attempts from inst.claim_deliveries(1798088400001, 10)")
    ok(claimed == ['nt_rls0001 email en 1'], 'the worker claims what is due (' + ', '.join(claimed) + ')')
    ok(psql("select inst.finish_delivery('nt_rls0001', 'email', 0, 'pending', 1798088400002, 1798088400003, 'late')") == ['f'], 'a claim taken over: the late word of the first worker changes nothing')
    ok(psql("select inst.finish_delivery('nt_rls0001', 'email', 1, 'pending', 1798088400002, 1798088400002, 'deferred')") == ['t'] and psql("select attempts from inst.claim_deliveries(1798088400002, 10)") == ['1'], 'S1-29: a deferred try gives its attempt back (claimed again: still the first)')
    ok(psql("select inst.finish_delivery('nt_rls0001', 'email', 1, 'sent', 1798088400002, null, null)") == ['t'] and psql("select status from inst.notification_deliveries", 'z') == ['sent'], 'and records it sent; the person sees it')
    psql("update inst.notification_deliveries set status = 'pending', due_at = 1798145940000")
    ok(psql("select count(*) from inst.claim_deliveries(1798146000000, 10)") == ['0'] and psql("select due_at from inst.notification_deliveries", 'z') == ['1798174800000'], 'a retry that comes due at 23:00 in Athens waits until 07:00')

    # webhooks: B's managers subscribe in their own name; the secret is written, never read back; deliveries come from
    # the worker's fan-out, only for the tenant's own events of the kinds named; a replay is a new delivery, the same event
    sec = 'whsec_' + 'A' * 32
    wh = "insert into inst.webhook_subscriptions (id, tenant_id, url, events, secret, created_by, created_at) values ('{id}', '{tn}', 'https://hooks.example.org/x', '{{InvitationAccepted}}', '" + sec + "', '{by}', 1)"
    psql(wh.format(id='wh_rlstest1', tn='tn_b', by='b'), 'b')
    ok(psql(wh.format(id='wh_rlstest2', tn='tn_b', by='t'), 't', expect_error=True) and psql(wh.format(id='wh_rlstest3', tn='tn_b', by='a'), 'a', expect_error=True), 'only a manager of B subscribes B')
    ok(psql("select secret from inst.webhook_subscriptions", 'b', expect_error=True) and psql("select id from inst.webhook_subscriptions", 'b') == ['wh_rlstest1'], 'the manager reads the subscription, never its secret')
    ok(psql("select count(*) from inst.webhook_subscriptions", 't') == ['0'] and psql("select count(*) from inst.webhook_subscriptions", 'a') == ['0'], 'a teacher of B and the owner of A see none')
    ok(psql("update inst.webhook_subscriptions set url = 'https://evil.example.org/' returning 1", 'b', expect_error=True), 'its address does not change')
    ok(psql("select * from inst.claim_webhooks(1, 10)", 'b', expect_error=True) and psql("select inst.webhook_fanout('{}'::jsonb, '{}', 1)", 'b', expect_error=True), 'the worker’s functions refuse inside a person’s unit of work')
    ev = lambda i, t, tn: "'{\"id\": \"" + i + "\", \"type\": \"noema.enrol." + t + ".v1\", \"tenantid\": \"" + tn + "\"}'::jsonb"
    ok(psql(f"select inst.webhook_fanout({ev('ev_w1', 'InvitationAccepted', 'tn_b')}, '{{\"p\": \"l\"}}', 10)") == ['1'], 'an event of B of a kind named: one delivery')
    ok(psql(f"select inst.webhook_fanout({ev('ev_w1', 'InvitationAccepted', 'tn_b')}, '{{}}', 11)") == ['0'], 'the same event again: none')
    ok(psql(f"select inst.webhook_fanout({ev('ev_w2', 'InvitationCreated', 'tn_b')}, '{{}}', 12)") == ['0'] and psql(f"select inst.webhook_fanout({ev('ev_w3', 'InvitationAccepted', 'tn_a')}, '{{}}', 12)") == ['0'], 'another kind, or another tenant’s event: none')
    psql("insert into inst.erasure_requests (id, tenant_id, subject_id, requested_by, status, created_at) values ('er_whtest1', 'tn_b', 'zz', 'b', 'requested', 1)")
    ok(psql(f"select inst.webhook_fanout({ev('ev_w4', 'InvitationAccepted', 'tn_b')}, '{{\"p\": \"zz\"}}', 13)") == ['0'], 'none that names someone whose erasure is under way')
    psql("delete from inst.erasure_requests where id = 'er_whtest1'")
    claimed = psql("select id || ' ' || url || ' ' || secret || ' ' || event_id || ' ' || attempts from inst.claim_webhooks(20, 10)")
    ok(len(claimed) == 1 and claimed[0].endswith(sec + ' ev_w1 1'), 'the worker claims it, with the address and the secret')
    did = claimed[0].split(' ')[0]
    ok(psql(f"select inst.finish_webhook('{did}', 0, 'pending', 21, 22, null, 'late', false)") == ['f'], 'a late word of a taken-over claim changes nothing')
    ok(psql(f"select inst.finish_webhook('{did}', 1, 'failed', 21, null, 500, 'http_500', false)") == ['t'] and psql("select status || ' ' || last_status from inst.webhook_deliveries", 'b') == ['failed 500'], 'it failed; the manager sees it')
    ok(psql(f"insert into inst.webhook_deliveries (id, subscription_id, tenant_id, event_id, event_type, body, replay, status, due_at, created_at) select 'wd_replay01', subscription_id, tenant_id, event_id, event_type, body, true, 'pending', 30, 30 from inst.webhook_deliveries where id = '{did}'", 'b') == [] and psql("select count(*) from inst.webhook_deliveries where replay", 'b') == ['1'], 'the manager replays it: a new delivery of the same event')
    ok(psql(f"insert into inst.webhook_deliveries (id, subscription_id, tenant_id, event_id, event_type, body, replay, status, due_at, created_at) values ('wd_replay02', 'wh_rlstest1', 'tn_b', 'x', 'x', '{{}}', false, 'pending', 1, 1)", 'b', expect_error=True), 'nobody plans a first delivery by hand')
    ok(psql(f"insert into inst.webhook_deliveries (id, subscription_id, tenant_id, event_id, event_type, body, replay, status, due_at, created_at) values ('wd_replay03', 'wh_rlstest1', 'tn_a', 'x', 'x', '{{}}', true, 'pending', 1, 1)", 'a', expect_error=True), 'nor for another tenant’s subscription')
    ok(psql("select inst.finish_webhook(id, 1, 'failed', 40, null, 410, 'http_410', true) from inst.claim_webhooks(40, 10)") == ['t'] and psql("select status || ' ' || disabled_reason from inst.webhook_subscriptions", 'b') == ['disabled gone'], 'an endpoint that answers 410 stops the subscription')
    ok(psql("update inst.webhook_subscriptions set status = 'active' returning 1", 'b', expect_error=True), 'and a stopped one does not start again')
    # S1-26: one try in flight per subscription; nothing getting through for 5 days stops it
    psql(wh.format(id='wh_rlstest4', tn='tn_b', by='b'), 'b')
    psql(f"select inst.webhook_fanout({ev('ev_w5', 'InvitationAccepted', 'tn_b')}, '{{}}', 50)")
    psql(f"select inst.webhook_fanout({ev('ev_w6', 'InvitationAccepted', 'tn_b')}, '{{}}', 50)")
    first = psql("select id from inst.claim_webhooks(51, 10)")
    ok(len(first) == 1 and psql("select count(*) from inst.claim_webhooks(52, 10)") == ['0'], 'S1-26: one try in flight per subscription')
    ok(psql(f"select inst.finish_webhook('{first[0]}', 1, 'pending', 53, 54, 500, 'http_500', false)") == ['t'], 'a failed try is tried again later')
    nxt = psql("select id || ' ' || attempts from inst.claim_webhooks(55, 10)")
    ok(len(nxt) == 1, 'and the subscription gets one try again')
    nid, natt = nxt[0].split(' ')
    late = 53 + 5 * 86400000
    ok(psql(f"select inst.finish_webhook('{nid}', {natt}, 'pending', {late}, {late + 1}, 500, 'http_500', false)") == ['t'] and psql("select status from inst.webhook_subscriptions where id = 'wh_rlstest4'", 'b') == ['active'], 'R2-S1-15: two failures five days apart do not stop it')
    t = late + 2
    for _ in range(8):
        c = psql(f"select id || ' ' || attempts from inst.claim_webhooks({t}, 10)")[0].split(' ')
        psql(f"select inst.finish_webhook('{c[0]}', {c[1]}, 'pending', {t + 1}, {t + 2}, 500, 'http_500', false)")
        t += 3
    ok(psql("select status || ' ' || disabled_reason from inst.webhook_subscriptions where id = 'wh_rlstest4'", 'b') == ['disabled failing'], 'S1-26: nothing through for 5 days, ten tries in a row: stopped (failing)')

    # Web Push devices: each person's own; adding an endpoint takes it from whoever had it; only the worker reads them
    ps = "select inst.add_push_subscription('https://fcm.googleapis.com/fcm/send/{e}', '" + 'B' * 87 + "', '" + 'a' * 22 + "', {at}, 2)"
    for i in range(1, 4): psql(ps.format(e=f'd{i}', at=i), 'z')
    ok(psql("select endpoint from inst.push_subscriptions order by endpoint", 'z') == ['https://fcm.googleapis.com/fcm/send/d2', 'https://fcm.googleapis.com/fcm/send/d3'], 'a person keeps their newest devices')
    ok(psql("select count(*) from inst.push_subscriptions", 't') == ['0'], 'nobody else reads them')
    psql(ps.format(e='d3', at=9), 't')
    ok(psql("select count(*) from inst.push_subscriptions", 'z') == ['1'] and psql("select count(*) from inst.push_subscriptions", 't') == ['1'], 'the same browser signed in as another person moves to them')
    ok(psql("insert into inst.push_subscriptions (endpoint, person_id, p256dh, auth, created_at) values ('https://x/', 'z', '" + 'B' * 87 + "', '" + 'a' * 22 + "', 1)", 't', expect_error=True), 'nobody adds a device in another’s name')
    ok(psql("delete from inst.push_subscriptions returning 1", 't') == ['1'] and psql("select count(*) from inst.push_subscriptions", 'z') == ['1'], 'a person removes only their own')
    ok(psql("select * from inst.push_targets('z')", 'z', expect_error=True) and psql("select inst.drop_push_subscription('x')", 'z', expect_error=True), 'the worker’s functions refuse inside a person’s unit of work')
    ok(psql("select endpoint from inst.push_targets('z')") == ['https://fcm.googleapis.com/fcm/send/d2'] and psql("select inst.drop_push_subscription('https://fcm.googleapis.com/fcm/send/d2')") == ['t'], 'the worker reads a person’s devices and drops one that is gone')

    # assignments: a class's teacher makes drafts in their own name; a learner of the class reads one once published to
    # the class or to them; published stays published; variants and extensions are the learner's and the teachers'
    asg = "insert into inst.assignments (id, tenant_id, class_id, title, source, learners, due_at, created_by, created_at) values ('{id}', 'tn_b', 'cl_bclass1', 'Set', '{{\"kind\": \"bank\", \"items\": [\"q1\"]}}', {learners}, 100, '{by}', 1)"
    psql(asg.format(id='as_rlswhole', learners='null', by='t'), 't')
    psql(asg.format(id='as_rlsnamed', learners="'{vi}'", by='t'), 't')
    ok(psql(asg.format(id='as_rlsbyz01', learners='null', by='z'), 'z', expect_error=True) and psql(asg.format(id='as_rlsbya01', learners='null', by='a'), 'a', expect_error=True), 'a learner, or someone of another tenant, makes none')
    ok(psql(asg.format(id='as_rlsinname', learners='null', by='b'), 't', expect_error=True), 'nobody makes one in another’s name')
    ok(psql("select count(*) from inst.assignments", 'z') == ['0'], 'a draft stays with the teachers')
    ok(psql("update inst.assignments set status = 'published', published_at = 5 where id in ('as_rlswhole', 'as_rlsnamed') returning 1", 'z') == [] and psql("update inst.assignments set status = 'published', published_at = 5 returning 1", 't') == ['1', '1'], 'its teacher publishes, a learner cannot')
    ok(psql("select id from inst.assignments", 'z') == ['as_rlswhole'], 'a learner of the class reads what goes to the whole class, not what names someone else')
    ok(psql("update inst.assignments set status = 'draft', published_at = null returning 1", 't', expect_error=True), 'published stays published')
    ok(psql("update inst.assignments set title = 'Other' returning 1", 't', expect_error=True) and psql("update inst.assignments set late_policy = '{\"kind\": \"closed\"}' where id = 'as_rlswhole' returning 1", 't') == ['1'], 'once made, only its state and late policy change')
    var = "insert into inst.assignment_variants (tenant_id, class_id, assignment_id, learner_id, extra_days, set_by, set_at) values ('tn_b', '{cls}', 'as_rlswhole', 'z', 2, '{by}', 1)"
    ok(psql(var.format(cls='cl_bclass1', by='z'), 'z', expect_error=True) and psql(var.format(cls='cl_bclass1', by='b'), 't', expect_error=True), 'a learner sets no variant; a teacher only in their own name')
    ok(psql(var.format(cls='cl_bclass2', by='t'), 't', expect_error=True), 'a variant names its assignment’s own class')
    psql(var.format(cls='cl_bclass1', by='t'), 't')
    ok(psql("select extra_days from inst.assignment_variants", 'z') == ['2'] and psql("select count(*) from inst.assignment_variants", 'vi') == ['0'], 'the learner reads their variant; another learner does not')
    psql("insert into inst.assignment_extensions (tenant_id, class_id, assignment_id, learner_id, due_at, granted_by, granted_at) values ('tn_b', 'cl_bclass1', 'as_rlswhole', 'z', 500, 't', 1)", 't')
    ok(psql("update inst.assignment_extensions set due_at = 600 returning 1", 'z') == [] and psql("select due_at from inst.assignment_extensions", 'z') == ['500'], 'and their extension, which they cannot change')

    # submissions: a learner starts and hands in their own, once, to an assignment they can see; a part goes on their
    # open submission; the class's teachers read them; a part's row gone leaves its file to the worker
    sub = "insert into inst.submissions (id, tenant_id, class_id, assignment_id, learner_id, started_at) values ('{id}', 'tn_b', 'cl_bclass1', '{a}', '{who}', 1)"
    ok(psql(sub.format(id='sb_rlsother', a='as_rlswhole', who='z'), 't', expect_error=True), 'nobody starts one in a learner’s name')
    ok(psql(sub.format(id='sb_rlsnamed', a='as_rlsnamed', who='z'), 'z', expect_error=True), 'nor for an assignment that names someone else')
    psql(sub.format(id='sb_rlswhole', a='as_rlswhole', who='z'), 'z')
    ok(psql(sub.format(id='sb_rlsagain', a='as_rlswhole', who='z'), 'z', expect_error=True), 'one per learner and assignment')
    ok(psql("select count(*) from inst.submissions", 't') == ['1'] and psql("select count(*) from inst.submissions", 'vi') == ['0'], 'its class’s teacher reads it, another learner does not')
    part = "insert into inst.submission_parts (id, tenant_id, class_id, submission_id, learner_id, kind, name, mime, size, path, created_at) values ('{id}', 'tn_b', 'cl_bclass1', 'sb_rlswhole', '{who}', 'photo', 'p.jpg', 'image/jpeg', 10, 'tn_b/as_rlswhole/z/{id}/p.jpg', 2)"
    ok(psql(part.format(id='sp_rlsbyt01', who='z'), 't', expect_error=True), 'a teacher adds no part to a learner’s work')
    psql(part.format(id='sp_rlspart1', who='z'), 'z')
    ok(psql("update inst.submissions set status = 'submitted', client_key = 'key-0000001', received_at = 9, submitted_at = 8, time_source = 'device' returning 1", 't') == [], 'a teacher hands nothing in')
    ok(psql("update inst.submissions set status = 'submitted', client_key = 'key-0000001', received_at = 9, submitted_at = 8, time_source = 'device' returning 1", 'z') == ['1'], 'the learner hands it in')
    ok(psql("update inst.submissions set text = 'changed' returning 1", 'z', expect_error=True), 'handed in once: it stays as it was')
    ok(psql(part.format(id='sp_rlspart2', who='z'), 'z', expect_error=True), 'no part after the hand-in')
    ok(psql("select count(*) from inst.file_garbage", 'z', expect_error=True) and psql("select * from inst.take_file_garbage(10)", 'z', expect_error=True), 'the garbage is the worker’s alone')
    psql("delete from inst.submission_parts where id = 'sp_rlspart1'")
    ok(psql("select path from inst.take_file_garbage(10)") == ['tn_b/as_rlswhole/z/sp_rlspart1/p.jpg'], 'a part’s row gone, its file waits for the worker')
    ok(psql("select inst.file_garbage_done((select array_agg(id) from inst.file_garbage))") == ['1'] and psql("select count(*) from inst.file_garbage") == ['0'], 'and is struck off once removed')
    # phase-4 review S1-R2-10: an uploaded logo waits a day after its link ends, unless shown; a logo replaced goes at once
    lu = lambda path, who='b', until=9999999999000: psql(f"select inst.logo_uploaded('tn_b', '{path}', {until})", who)
    ok(lu('tn_b/logo_rls00001.png', 't') == ['f'] and lu('tn_a/logo_rls00001.png') == ['f'] and lu('tn_b/../x.png') == ['f'], 'S1-R2-10: a manager records an upload of their own tenant\u2019s logo, nobody else')
    ok(all(lu(f'tn_b/logo_rls{i:05d}.png') == ['t'] for i in range(20)) and lu('tn_b/logo_rls99999.png') == ['f'],
       'S1-R2-10: at most 20 uploads wait at a time')
    ok(psql("select count(*) from inst.take_file_garbage(100)") == ['0'], 'S1-R2-10: an upload waits until a day after its link ended')
    psql("delete from inst.file_garbage")
    had = psql("select count(*) from inst.branding where tenant_id = 'tn_b'") == ['1']
    if not had: psql("insert into inst.branding (tenant_id, logo, updated_by, updated_at) values ('tn_b', 'vault:branding/tn_b/logo_a.png', 'b', 1)")
    else: psql("update inst.branding set logo = 'vault:branding/tn_b/logo_a.png' where tenant_id = 'tn_b'"); psql("delete from inst.file_garbage")
    psql("update inst.branding set logo = 'vault:branding/tn_b/logo_b.png' where tenant_id = 'tn_b'")
    psql("insert into inst.file_garbage (bucket, path, at) values ('branding', 'tn_b/logo_b.png', 1)")
    ok(psql("select bucket || ':' || path from inst.take_file_garbage(100)") == ['branding:tn_b/logo_a.png'] and psql("select count(*) from inst.file_garbage where path = 'tn_b/logo_b.png'") == ['0'],
       'S1-R2-10: the logo replaced waits for the worker; the one shown is struck off the list, never removed')
    psql("delete from inst.branding where tenant_id = 'tn_b'")
    ok(psql("select count(*) from inst.file_garbage where path = 'tn_b/logo_b.png'") == ['1'], 'S1-R2-10: a tenant\u2019s branding gone (the tenant removed), its logo waits for the worker')
    psql("delete from inst.file_garbage")

    # feedback: the class's teachers set the rubric, grade handed-in work and comment, in their own name; the learner
    # reads their own; a rubric is fixed once used
    rub = "insert into inst.assignment_rubrics (tenant_id, class_id, assignment_id, criteria, set_by, set_at) values ('tn_b', 'cl_bclass1', 'as_rlswhole', '[{{\"id\": \"a\", \"title\": \"A\", \"levels\": []}}]', '{by}', 1)"
    ok(psql(rub.format(by='z'), 'z', expect_error=True), 'a learner sets no rubric')
    psql(rub.format(by='t'), 't')
    ok(psql("select count(*) from inst.assignment_rubrics", 'z') == ['1'] and psql("select count(*) from inst.assignment_rubrics", 'vi') == ['0'], 'the class reads its rubric; another class does not')
    gr = "insert into inst.submission_grades (id, tenant_id, class_id, assignment_id, submission_id, learner_id, choices, points, max_points, final, graded_by, graded_at) values ('{id}', 'tn_b', 'cl_bclass1', 'as_rlswhole', 'sb_rlswhole', 'z', '[{{\"criterion\": \"a\", \"level\": \"x\"}}]', 1, 2, 1, '{by}', 3)"
    ok(psql(gr.format(id='gr_rlsbyz01', by='z'), 'z', expect_error=True), 'a learner grades not')
    psql(gr.format(id='gr_rlsbyt01', by='t'), 't')
    ok(psql("select final from inst.submission_grades", 'z') == ['1.0'] and psql("select count(*) from inst.submission_grades", 'vi') == ['0'], 'the learner reads their grade; another learner does not')
    ok(psql("update inst.assignment_rubrics set criteria = '[]'", 't', expect_error=True), 'a rubric that graded work stays as it is')
    ok(psql("update inst.submission_grades set final = 2 returning 1", 't', expect_error=True), 'a grade is never changed, only given again')
    cm = "insert into inst.submission_comments (id, tenant_id, class_id, submission_id, learner_id, anchor, body, made_by, made_at) values ('{id}', 'tn_b', 'cl_bclass1', 'sb_rlswhole', 'z', '{{\"kind\": \"text\", \"start\": 0, \"end\": 1}}', 'x', '{by}', 4)"
    ok(psql(cm.format(id='cm_rlsbyz01', by='z'), 'z', expect_error=True), 'a learner adds no comment')
    psql(cm.format(id='cm_rlsbyt01', by='t'), 't')
    ok(psql("select body from inst.submission_comments", 'z') == ['x'], 'the learner reads the comment')

    # asking again: a class's teacher, in their own name; the trigger copies the hand-in and opens version 2
    ver = "insert into inst.submission_versions (submission_id, version, tenant_id, class_id, learner_id, reopened_by, reopened_at, reason, next_due_at) values ('sb_rlswhole', {v}, 'tn_b', 'cl_bclass1', 'z', '{by}', 5, 'again', 900)"
    ok(psql(ver.format(v=1, by='z'), 'z', expect_error=True), 'a learner opens no version of their own')
    ok(psql(ver.format(v=1, by='t'), 'vi', expect_error=True), 'nor someone in a teacher’s name')
    ok(psql(ver.format(v=2, by='t'), 't', expect_error=True), 'only the version handed in')
    psql(ver.format(v=1, by='t'), 't')
    ok(psql("select status || ' ' || version || ' ' || due_at || ' [' || text || ']' from inst.submissions", 'z') == ['started 2 900 []'], 'the submission opens as version 2, due when the teacher said')
    ok(psql("select client_key || ' ' || reopened_by from inst.submission_versions", 'z') == ['key-0000001 t'] and psql("select count(*) from inst.submission_versions", 'vi') == ['0'], 'the hand-in is kept, read by the learner and not another learner')
    ok(psql("update inst.submissions set version = 3 returning 1", 'z', expect_error=True), 'the learner opens no version')
    ok(psql(gr.format(id='gr_rlsbyt02', by='t'), 't', expect_error=True), 'version 2 is graded once handed in')
    ok(psql(cm.format(id='cm_rlsbyt02', by='t').replace("made_at)", "made_at, version)").replace("'t', 4)", "'t', 4, 3)"), 't', expect_error=True), 'a comment on no version that exists')

    # tutoring (021): a booking is cancelled once and never confirmed again; a sent report is never changed; the worker's
    # reminders are told once per booking, and only the worker asks for them
    psql("insert into inst.memberships (tenant_id, person_id, roles) values ('tn_b', 'tl', '{learner}')", 'b')
    psql("insert into inst.tutor_clients (id, tenant_id, tutor_id, learner_id, name, payer, created_at) values ('ct_rlsl0001', 'tn_b', 't', 'tl', 'L', 'learner', 1)", 't')
    bk = "insert into inst.tutor_bookings (id, tenant_id, tutor_id, client_id, learner_id, starts_at, ends_at, booked_by, booked_at) values ('{id}', 'tn_b', 't', 'ct_rlsl0001', 'tl', {at}, {at} + 3600000, 't', 1)"
    psql(bk.format(id='bk_rls00001', at=10_000_000), 't')
    psql(bk.format(id='bk_rls00002', at=200_000_000), 't')
    psql("update inst.tutor_bookings set status = 'cancelled', cancelled_by = 't', cancelled_at = 2 where id = 'bk_rls00001'", 't')
    ok(psql("update inst.tutor_bookings set status = 'confirmed', cancelled_by = null, cancelled_at = null where id = 'bk_rls00001'", 't', expect_error=True), 'a cancelled booking is never confirmed again')
    ok(psql("select inst.tutor_remind(1, 86400000, 10)", 't', expect_error=True), 'only the worker asks for reminders')
    ok(psql("select inst.tutor_remind(150000000, 86400000, 10)") == ['1'] and psql("select inst.tutor_remind(150000000, 86400000, 10)") == ['0'], 'the worker reminds of the lesson a day ahead, once')
    ok(psql("select count(*) from inst.notifications where kind = 'tutor.reminder' and source = 'bk_rls00002' and person_id = 'tl'") == ['1'], 'the learner is reminded')
    ok(psql("update inst.tutor_bookings set reminded_at = null where id = 'bk_rls00002'", 't', expect_error=True), 'nobody but the worker marks a reminder')
    rp = "insert into inst.tutor_reports (id, tenant_id, tutor_id, client_id, period_from, period_to, figures, message, created_at) values ('{id}', 'tn_b', '{by}', 'ct_rlsl0001', 0, 10, '{{}}', 'm', 3)"
    ok(psql(rp.format(id='rp_rlsbyl01', by='tl'), 'tl', expect_error=True), 'a learner writes no report')
    psql(rp.format(id='rp_rls00001', by='t'), 't')
    ok(psql("select count(*) from inst.tutor_reports", 'tl') == ['0'], 'a draft is the tutor’s alone')
    ok(psql("update inst.tutor_reports set message = 'changed' where id = 'rp_rls00001'", 't', expect_error=True), 'a draft is sent as previewed, never edited')
    psql("update inst.tutor_reports set status = 'sent', sent_at = 4, recipients = '{tl}' where id = 'rp_rls00001'", 't')
    ok(psql("select message from inst.tutor_reports", 'tl') == ['m'], 'the learner reads it once sent')
    ok(psql("update inst.tutor_reports set status = 'sent', sent_at = 5 where id = 'rp_rls00001'", 't', expect_error=True), 'sent once')

    # the gradebook (022): the class's teachers set it and record grades, in their own name; a lock never moves back;
    # entries are never changed, a correction says why; the learner reads their own
    gb = "insert into inst.gradebooks (tenant_id, class_id, categories, scale, mastery, locked_until, set_by, set_at) values ('tn_b', 'cl_bclass1', '[{{\"key\": \"tests\", \"name\": \"Tests\", \"weight\": 1}}]', 'gr20', 8500, 100, '{by}', 1)"
    ok(psql(gb.format(by='z'), 'z', expect_error=True), 'a learner sets no gradebook')
    psql(gb.format(by='t'), 't')
    ok(psql("update inst.gradebooks set locked_until = 50", 't', expect_error=True), 'a lock never moves back')
    ok(psql("select scale from inst.gradebooks", 'z') == ['gr20'], 'the learner reads the gradebook')
    ge = "insert into inst.grade_entries (id, tenant_id, class_id, learner_id, category, score, raw, outcomes, taken_at, replaces, reason, recorded_by, recorded_at) values ('{id}', 'tn_b', 'cl_bclass1', 'z', 'tests', 8500, '17', '{{}}', {at}, {rep}, '{why}', '{by}', 5)"
    ok(psql(ge.format(id='ge_rlsbyz01', at=200, rep='null', why='', by='z'), 'z', expect_error=True), 'a learner records no grade')
    ok(psql(ge.format(id='ge_rlslate1', at=10, rep='null', why='', by='t'), 't', expect_error=True), 'work before the lock needs a reason')
    psql(ge.format(id='ge_rls00001', at=200, rep='null', why='', by='t'), 't')
    ok(psql(ge.format(id='ge_rlsfix01', at=200, rep="'ge_rls00001'", why='', by='t'), 't', expect_error=True), 'a correction says why')
    psql(ge.format(id='ge_rlsfix02', at=200, rep="'ge_rls00001'", why='typo', by='t'), 't')
    ok(psql(ge.format(id='ge_rlsfix03', at=200, rep="'ge_rls00001'", why='again', by='t'), 't', expect_error=True), 'an entry is corrected once')
    ok(psql("update inst.grade_entries set score = 0 returning 1", 't', expect_error=True), 'an entry is never changed')
    ok(psql("select count(*) from inst.grade_entries", 'z') == ['2'] and psql("select count(*) from inst.grade_entries", 'vi') == ['0'], 'the learner reads their grades; another learner does not')

    # the pending-work board (023): read as the caller; a learner reads no one else's work, a guardian's view needs the relation
    ok(psql("select count(*) from inst.pending_work('tn_b', null, 'z')", 'vi') == ['0'] and psql("select count(*) from inst.pending_ward_work('tn_b', 'z')", 'vi') == ['0'], 'the board shows no one else’s work, and a ward’s only to their guardian')

    # the class picture (024): the class's teachers plan lessons again, in their own name, for its learners; never changed
    rt = "insert into inst.class_reteach (id, tenant_id, class_id, title, item, choice, learners, made_by, made_at) values ('{id}', 'tn_b', 'cl_bclass1', 'Again', 'q1', '1', '{{{who}}}', '{by}', 40)"
    ok(psql(rt.format(id='rt_rlsbyz01', who='z', by='z'), 'z', expect_error=True), 'a learner plans no lesson')
    ok(psql(rt.format(id='rt_rlsbyo01', who='z', by='b'), 't', expect_error=True), 'a teacher plans only in their own name')
    ok(psql(rt.format(id='rt_rlsvi001', who='vi', by='t'), 't', expect_error=True), 'only for the class’s learners')
    psql(rt.format(id='rt_rls00001', who='z', by='t'), 't')
    ok(psql("insert into inst.class_reteach (id, tenant_id, class_id, title, made_by, made_at) values ('rt_rlsnone1', 'tn_b', 'cl_bclass1', 'X', 't', 41)", 't', expect_error=True), 'a plan names what it teaches again')
    ok(psql("update inst.class_reteach set title = 'x' returning 1", 't', expect_error=True), 'a plan is never changed')
    ok(psql("select count(*) from inst.class_reteach", 't') == ['1'] and psql("select count(*) from inst.class_reteach", 'z') == ['0'], 'its teacher reads it; the learner does not')

    # lesson plans and outcomes (033, ADR 060): a teacher writes outcomes and plans in their own name; the managers alone
    # import a framework; a plan is a draft its learners do not read, published once by a person and then never changed
    lo = "insert into inst.learning_outcomes (id, tenant_id, text, made_by, made_at) values ('{id}', '{tn}', 'Reads a graph', '{by}', 50)"
    ok(psql(lo.format(id='lo_rlsbyz01', tn='tn_b', by='z'), 'z', expect_error=True), 'a learner writes no outcome')
    ok(psql(lo.format(id='lo_rlsbyo01', tn='tn_b', by='b'), 't', expect_error=True), 'a teacher writes an outcome only in their own name')
    ok(psql(lo.format(id='lo_rlsina01', tn='tn_b', by='a'), 'a', expect_error=True), "A's owner writes no outcome into B")
    psql(lo.format(id='lo_rls00001', tn='tn_b', by='t'), 't')
    fw = "insert into inst.outcome_frameworks (id, tenant_id, name, version, hash, outcomes, imported_by, imported_at) values ('{id}', 'tn_b', 'F', '{v}', repeat('a', 64), 1, '{by}', 50)"
    ok(psql(fw.format(id='fw_rlsbyt01', v='1', by='t'), 't', expect_error=True), 'a teacher imports no framework')
    psql(fw.format(id='fw_rls00001', v='1', by='b'), 'b')
    lof = "insert into inst.learning_outcomes (id, tenant_id, framework_id, code, text, made_by, made_at) values ('{id}', 'tn_b', 'fw_rls00001', '{code}', 'Reads a graph', '{by}', 50)"
    ok(psql(lof.format(id='lo_rlsfwt01', code='X.1', by='t'), 't', expect_error=True), 'S1-09: a teacher adds no outcome to a framework')
    ok(psql(lof.format(id='lo_rlsfwb01', code='X.1', by='b'), 'b', expect_error=True), 'S1-09: nor a manager, after its import (only in the transaction that imports it)')
    ok(psql("begin;\n" + fw.format(id='fw_rls00002', v='2', by='b') + ";\n" + lof.format(id='lo_rlsfwb02', code='X.1', by='b').replace('fw_rls00001', 'fw_rls00002') + ";\ncommit;\nselect count(*) from inst.learning_outcomes where framework_id = 'fw_rls00002'", 'b') == ['1'], 'S1-09: the import brings its outcomes')
    ok(psql("select count(*) from inst.outcome_frameworks", 'a') == ['0'] and psql("select count(*) from inst.learning_outcomes", 'a') == ['0'], "A's owner reads none of B's outcomes")
    # S1R2-01: the guard ties the outcomes to their import by the transaction id; it still holds once the cluster's
    # transaction-id epoch has moved on (xmin is 32-bit, pg_current_xact_id() 64-bit)
    subprocess.run(as_pg + [f'{BIN}/pg_ctl', '-D', data, 'stop', '-m', 'fast', '-w'], check=True, capture_output=True)
    subprocess.run(as_pg + [f'{BIN}/pg_resetwal', '-e', '1', data], check=True, capture_output=True)
    subprocess.run(as_pg + [f'{BIN}/pg_ctl', '-D', data, '-o', f'-p {PORT} -k /tmp -c listen_addresses=127.0.0.1', '-l', os.path.join(data, 'log'), 'start', '-w'], check=True, capture_output=True)
    ok(psql("select (pg_current_xact_id()::text::bigint > 4294967295)::text") == ['true'], 'S1R2-01: (the epoch is 1 now)')
    ok(psql("begin;\n" + fw.format(id='fw_rls00003', v='3', by='b') + ";\n" + lof.format(id='lo_rlsfwb03', code='X.1', by='b').replace('fw_rls00001', 'fw_rls00003') + ";\ncommit;\nselect count(*) from inst.learning_outcomes where framework_id = 'fw_rls00003'", 'b') == ['1'], 'S1R2-01: after the first epoch, an import still brings its outcomes')
    ok(psql(lof.format(id='lo_rlsfwb04', code='X.2', by='b').replace('fw_rls00001', 'fw_rls00003'), 'b', expect_error=True), 'S1R2-01: and an outcome added later is still refused')
    om = "insert into inst.outcome_maps (id, tenant_id, outcome_id, kind, subject, item, made_by, made_at) values ('{id}', 'tn_b', 'lo_rls00001', 'item', 'math', 'q1', '{by}', 50)"
    ok(psql(om.format(id='om_rlsbyz01', by='z'), 'z', expect_error=True), 'a learner maps no outcome')
    psql(om.format(id='om_rls00001', by='t'), 't')
    lp = ("insert into inst.lesson_plans (id, tenant_id, class_id, title, release, minutes, pedagogy, made_by, made_at, updated_at) "
          "values ('{id}', 'tn_b', {cl}, 'Graphs', '1.0.0', 45, '{{}}', '{by}', 50, 50)")
    ok(psql(lp.format(id='lp_rlsbyz01', cl="'cl_bclass1'", by='z'), 'z', expect_error=True), 'a learner plans no lesson')
    ok(psql(lp.format(id='lp_rlsbyo01', cl="'cl_bclass1'", by='b'), 't', expect_error=True), 'a teacher plans only in their own name')
    ok(psql(lp.format(id='lp_rlsina01', cl='null', by='a'), 'a', expect_error=True), "A's owner plans no lesson in B")
    psql(lp.format(id='lp_rls00001', cl="'cl_bclass1'", by='t'), 't')
    ok(psql("select count(*) from inst.lesson_plans", 't') == ['1'] and psql("select count(*) from inst.lesson_plans", 'b') == ['1'] and psql("select count(*) from inst.lesson_plans", 'z') == ['0'] and psql("select count(*) from inst.lesson_plans", 'a') == ['0'],
       'its teacher and the managers read a draft; its learners and another tenant do not')
    ok(psql("update inst.lesson_plans set status = 'published', revision = revision + 1, published_at = 60 where id = 'lp_rls00001'", 't', expect_error=True), 'S1-02: the API’s role writes no publishing time (038)')
    ok(psql("update inst.lesson_plans set status = 'published', revision = revision + 1 where id = 'lp_rls00001' returning published_by || ':' || (published_at > 1700000000000 and updated_at = published_at)::text", 't') == ['t:true'], 'the person who publishes it, and when, are the database’s (038)')
    ok(psql("select count(*) from inst.lesson_plans where status = 'published'", 'z') == ['1'], 'once published, the class’s learner reads it')
    ok(psql("update inst.lesson_plans set title = 'x', revision = revision + 1 returning 1", 't', expect_error=True), 'a published plan is never changed')
    ok(psql("update inst.lesson_plans set title = 'x' returning 1", 'z') == [], 'a learner changes no plan')
    # an AI draft's review (038; phase-3 review S1-02, S1-03, S1-11, S2-03): the mark is the plan's own ref; publishing
    # settles that plan's own item and nothing else; a manager's rejection stops it; discarding settles it as rejected
    lpa = ("insert into inst.lesson_plans (id, tenant_id, class_id, title, release, minutes, pedagogy, ai_ref, made_by, made_at, updated_at) "
           "values ('{id}', 'tn_b', 'cl_bclass1', 'Graphs', '1.0.0', 45, '{{}}', '{ref}', 't', 50, 50)")
    ok(psql(lpa.format(id='lp_rlsai0x1', ref='corr-X'), 't', expect_error=True) and psql(lpa.format(id='lp_rlsai0x1', ref='plan:lp_rlsai001'), 't', expect_error=True), 'S1-02: an AI mark is the plan’s own ref, never a call’s or another plan’s')
    for pid in ('lp_rlsai001', 'lp_rlsai002', 'lp_rlsai003'): psql(lpa.format(id=pid, ref=f'plan:{pid}'), 't')
    ov = "insert into inst.oversight_items (id, tenant_id, kind, operation, input_hash, requested_by, result_ref) values ('{id}', 'tn_b', 'review', '{op}', repeat('{h}', 64), '{by}', '{ref}')"
    psql(ov.format(id='ov_rlsai01', op='plan.draft_with_ai', h='a', by='t', ref='plan:lp_rlsai001'))
    psql(ov.format(id='ov_rlsai02', op='assign.draft_from_lesson', h='b', by='c', ref='plan:lp_rlsai001'))
    psql(ov.format(id='ov_rlsai03', op='plan.draft_with_ai', h='c', by='t', ref='plan:lp_rlsai002'))
    psql(ov.format(id='ov_rlsai04', op='plan.draft_with_ai', h='d', by='t', ref='plan:lp_rlsai003'))
    psql("update inst.lesson_plans set status = 'published', revision = revision + 1 where id = 'lp_rlsai001'", 't')
    ok(psql("select id || ':' || status || ':' || coalesce(decided_by, '-') from inst.oversight_items where id like 'ov_rlsai%' order by id") == ['ov_rlsai01:approved:t', 'ov_rlsai02:pending:-', 'ov_rlsai03:pending:-', 'ov_rlsai04:pending:-'], 'S1-02: publishing a draft settles its own review item, never another operation’s or another draft’s')
    ok(psql("update inst.lesson_plans set ai_rejected = false, revision = revision + 1 where id = 'lp_rlsai002' returning 1", 't', expect_error=True), 'S1-03: the API’s role never marks or unmarks a rejection')
    psql("update inst.oversight_items set status = 'rejected', decided_by = 'b', decided_at = now() where id = 'ov_rlsai03'", 'b')
    ok(psql("select ai_rejected from inst.lesson_plans where id = 'lp_rlsai002'", 't') == ['t'], 'S1-03: a manager’s rejection in the queue marks the draft')
    ok(psql("update inst.lesson_plans set status = 'published', revision = revision + 1 where id = 'lp_rlsai002' returning 1", 't', expect_error=True), 'S1-03: and the database never publishes it')
    ok(psql("update inst.lesson_plans set status = 'discarded', revision = revision + 1 where id = 'lp_rlsai003' returning status", 't') == ['discarded'] and psql("select status || ':' || decided_by from inst.oversight_items where id = 'ov_rlsai04'") == ['rejected:t'], 'S1-11: discarding a draft settles its review item as rejected by that person')
    ok(psql("update inst.lesson_plans set status = 'draft', revision = revision + 1 where id = 'lp_rlsai003' returning 1", 't', expect_error=True) and psql("select count(*) from inst.lesson_plans where id = 'lp_rlsai003'", 'z') == ['0'], 'a discarded plan never changes, and its learners never read it')
    # phase-3 review S1R2-02: a review item is the database's to date and names a draft its requester made; publishing and a
    # manager's rejection go by the maker's own item only
    for pid in ('lp_rlsfg001', 'lp_rlsfg002'): psql(lpa.format(id=pid, ref=f'plan:{pid}'), 't')
    ovt = "insert into inst.oversight_items (id, tenant_id, kind, operation, input_hash, requested_by, result_ref, created_at) values ('{id}', 'tn_b', 'review', 'plan.draft_with_ai', repeat('{h}', 64), '{by}', '{ref}', '2000-01-01')"
    ok(psql(ovt.format(id='ov_rlsfg01', h='e', by='c', ref='plan:lp_rlsfg001'), 'c', expect_error=True), 'S1R2-02: a co-teacher queues no review item naming another teacher’s draft')
    ok(psql(ovt.format(id='ov_rlsfg02', h='e', by='t', ref='plan:lp_nosuch01'), 't', expect_error=True), 'S1R2-02: nor one naming no draft of theirs')
    psql(ovt.format(id='ov_rlsfg03', h='e', by='t', ref='plan:lp_rlsfg001'), 't')
    ok(psql("select (created_at > now() - interval '1 hour')::text from inst.oversight_items where id = 'ov_rlsfg03'") == ['true'], 'S1R2-02: and its time is the database’s, never a backdated one')
    # a forged item that got in anyway (as the owner, past the trigger): it decides nothing
    psql(ovt.format(id='ov_rlsfg04', h='f', by='c', ref='plan:lp_rlsfg001'))
    psql(ovt.format(id='ov_rlsfg05', h='f', by='c', ref='plan:lp_rlsfg002'))
    psql(ovt.format(id='ov_rlsfg06', h='f', by='t', ref='plan:lp_rlsfg002'))
    psql(ovt.format(id='ov_rlsfg07', h='7', by='t', ref='plan:lp_rlsfg001').replace("'plan.draft_with_ai'", "'plan.update_lesson_plan'"), 't')
    psql("update inst.lesson_plans set status = 'published', revision = revision + 1 where id = 'lp_rlsfg001'", 't')
    ok(psql("select id || ':' || status from inst.oversight_items where id in ('ov_rlsfg03', 'ov_rlsfg04', 'ov_rlsfg07') order by id") == ['ov_rlsfg03:approved', 'ov_rlsfg04:pending', 'ov_rlsfg07:approved'], 'S1R2-02, S1R2-08: publishing settles the maker’s items (an agent’s change too), not an older forged one')
    psql("update inst.oversight_items set status = 'rejected', decided_by = 'b', decided_at = now() where id = 'ov_rlsfg05'", 'b')
    ok(psql("select ai_rejected from inst.lesson_plans where id = 'lp_rlsfg002'", 't') == ['f'], 'S1R2-02: a manager’s rejection of a forged item never blocks the draft')
    ok(psql("update inst.lesson_plans set status = 'published', revision = revision + 1 where id = 'lp_rlsfg002' returning status", 't') == ['published'] and psql("select status from inst.oversight_items where id = 'ov_rlsfg06'") == ['approved'], 'S1R2-02: the draft publishes, and its own item is settled')
    psql("delete from inst.oversight_items where id like 'ov_rlsfg%'")
    ok(psql("select inst.ai_review_rejected('tn_b', 'plan.draft_with_ai', 'plan:lp_rlsai002', 't')", 'a') == ['f'] and psql("select inst.ai_review_rejected('tn_b', 'plan.draft_with_ai', 'plan:lp_rlsai002', 't')", 't') == ['t'], 'S1R2-13: whether a review was rejected is told only to a member of the tenant')
    # 041 (docs/adr/060, phase-3 review S1R3-05): archiving changes nothing else; an archived plan does not change; only a
    # draft never published is deleted; deleting an AI draft settles its maker's own review items as rejected by the person
    psql(lp.format(id='lp_rlsar001', cl="'cl_bclass1'", by='t'), 't')
    ok(psql("update inst.lesson_plans set archived_at = 70 where id = 'lp_rlsar001' returning revision || ':' || status", 't') == ['1:draft'], '041: a draft is archived, its revision and status unchanged')
    ok(psql("update inst.lesson_plans set archived_at = null, title = 'Other' where id = 'lp_rlsar001' returning 1", 't', expect_error=True), '041: archiving or unarchiving changes nothing else')
    ok(psql("update inst.lesson_plans set title = 'Other', revision = revision + 1 where id = 'lp_rlsar001' returning 1", 't', expect_error=True), '041: an archived draft does not change')
    ok(psql("update inst.lesson_plans set status = 'published', revision = revision + 1 where id = 'lp_rlsar001' returning 1", 't', expect_error=True)
       and psql("update inst.lesson_plans set status = 'discarded', revision = revision + 1 where id = 'lp_rlsar001' returning 1", 't', expect_error=True), '041: nor is it published or discarded')
    ok(psql("update inst.lesson_plans set archived_at = null where id = 'lp_rlsar001' returning 1", 't') == ['1']
       and psql("update inst.lesson_plans set title = 'Other', revision = revision + 1 where id = 'lp_rlsar001' returning revision", 't') == ['2'], '041: unarchived, it changes again')
    ok(psql("update inst.lesson_plans set archived_at = 71 where id = 'lp_rls00001' returning status", 't') == ['published'], '041: a published plan is archived, and stays published')
    ok(psql("update inst.lesson_plans set archived_at = 72 where id = 'lp_rlsai003' returning 1", 't', expect_error=True), '041: a discarded plan is not archived')
    gone = lambda pid, who: (psql(f"delete from inst.lesson_plans where id = '{pid}' returning 1", who, expect_error=True) or psql(f"delete from inst.lesson_plans where id = '{pid}' returning 1", who) == []) and psql(f"select count(*) from inst.lesson_plans where id = '{pid}'") == ['1']
    ok(gone('lp_rls00001', 't') and gone('lp_rlsai003', 't'), '041: a published or a discarded plan is never deleted')
    ok(gone('lp_rlsar001', 'z'), '041: a learner deletes no draft')
    for pid in ('lp_rlsdl001', 'lp_rlsdl002'): psql(lpa.format(id=pid, ref=f'plan:{pid}'), 't')
    psql(ovt.format(id='ov_rlsdl01', h='1', by='t', ref='plan:lp_rlsdl001'), 't')
    psql(ovt.format(id='ov_rlsdl02', h='2', by='t', ref='plan:lp_rlsdl001').replace("'plan.draft_with_ai'", "'plan.duplicate_lesson_plan'"), 't')
    psql(ovt.format(id='ov_rlsdl03', h='3', by='c', ref='plan:lp_rlsdl001'))   # a forged item (as the owner, past the trigger)
    psql(ovt.format(id='ov_rlsdl04', h='4', by='t', ref='plan:lp_rlsdl002'), 't')
    ok(psql("delete from inst.lesson_plans where id = 'lp_rlsdl001' returning 1", 't') == ['1'], '041: its maker deletes an AI draft')
    ok(psql("select id || ':' || status || ':' || coalesce(decided_by, '-') from inst.oversight_items where id like 'ov_rlsdl%' order by id")
       == ['ov_rlsdl01:rejected:t', 'ov_rlsdl02:rejected:t', 'ov_rlsdl03:pending:-', 'ov_rlsdl04:pending:-'], '041: deleting it settles its maker’s items (an agent’s copy too) as rejected by the person, never a forged one or another draft’s')
    # round 3 S1R3-10: the policy is as wide as the use case (mayDiscardPlan): a co-teacher of the class reads and changes
    # t's draft but does not delete it; its author and a manager do
    ok(psql("select count(*) from inst.lesson_plans where id = 'lp_rlsar001'", 'c') == ['1'] and gone('lp_rlsar001', 'c'), 'S1R3-10: a co-teacher does not delete another teacher’s draft')
    ok(psql("delete from inst.lesson_plans where id = 'lp_rlsar001' returning 1", 't') == ['1'], '041: a plain draft never published is deleted')
    psql("delete from inst.oversight_items where id like 'ov_rlsdl%'")
    ok(psql("delete from inst.lesson_plans where id = 'lp_rlsdl002' returning 1", 'b') == ['1'], 'S1R3-10: a manager deletes a teacher’s draft')
    # round 4 R4-09: a person asks the log only whether they did an action themselves
    psql("select seq from inst.audit_append('tn_b', 'plan.delete_draft', 'lp_rlsar001', 'ok', '{}', null, 73)", 't')
    ok(psql("select inst.audit_did('tn_b', 'plan.delete_draft', 'lp_rlsar001')", 't') == ['t']
       and psql("select inst.audit_did('tn_b', 'plan.delete_draft', 'lp_rlsar001')", 'c') == ['f']
       and psql("select inst.audit_did('tn_b', 'plan.delete_draft', 'lp_rlsdl002')", 't') == ['f'], 'R4-09: audit_did tells a person only of their own deletes')

    # teacher development (034, docs/adr/062, 063): a rehearsal and a run are their teacher's alone — no manager, no other
    # teacher reads them; a run keeps its teacher and seed, only grows and ends once; only a manager sets the switch
    rh = "insert into inst.tdev_rehearsals (id, tenant_id, person_id, title, terms, scenarios, seed, created_at) values ('{id}', 'tn_b', '{who}', 'Falling bodies', '{{wait-time}}', '{{wait-time}}', 7, 1)"
    ok(psql(rh.format(id='rh_rlsbyz01', who='z'), 'z', expect_error=True), 'a learner rehearses nothing')
    ok(psql(rh.format(id='rh_rlsbyc01', who='c'), 't', expect_error=True), 'a teacher rehearses only in their own name')
    psql(rh.format(id='rh_rls00001', who='t'), 't')
    rp = "insert into inst.tdev_rehearsals (id, tenant_id, person_id, title, plan_id, terms, scenarios, seed, created_at) values ('{id}', 'tn_b', 't', 'Falling bodies', '{plan}', '{{}}', '{{wait-time}}', 7, 2)"
    ok(psql(rp.format(id='rh_rlsplan1', plan='not a plan'), 't', expect_error=True), 'a rehearsal names a lesson plan by its id (037)')
    psql(rp.format(id='rh_rlsplan2', plan='lp_rlsplan01'), 't')
    ok(psql("select plan_id from inst.tdev_rehearsals where id = 'rh_rlsplan2'", 't') == ['lp_rlsplan01'], 'and keeps it')
    psql("delete from inst.tdev_rehearsals where id = 'rh_rlsplan2'")
    sim = "insert into inst.tdev_simulations (id, tenant_id, person_id, rehearsal_id, scenario_id, scenario_version, engine, seed, actions, status, started_at, updated_at, revision) values ('{id}', 'tn_b', '{who}', {rh}, 'wait-time', '1.0.0', 'dialogue@1', 7, '{{}}', 'running', 1, 1, 1)"
    ok(psql(sim.format(id='sim_rlsbyb1', who='t', rh='null'), 'b', expect_error=True), 'a manager starts no run in a teacher’s name')
    ok(psql(sim.format(id='sim_rlsbyz1', who='z', rh='null'), 'z', expect_error=True), 'a learner starts none')
    psql(sim.format(id='sim_rls00001', who='t', rh="'rh_rls00001'"), 't')
    ok(psql("select count(*) from inst.tdev_simulations", 't') == ['1'] and psql("select count(*) from inst.tdev_rehearsals", 't') == ['1'], 'the teacher reads their rehearsal and their run')
    for who, what in (('b', 'the owner (a manager)'), ('c', 'another teacher'), ('z', 'a learner'), ('a', 'another tenant')):
        ok(psql("select count(*) from inst.tdev_simulations", who) == ['0'] and psql("select count(*) from inst.tdev_rehearsals", who) == ['0'], f'{what} reads none of them')
    ok(psql("update inst.tdev_simulations set actions = '{x}', revision = 2 returning 1", 'b') == [], 'a manager changes no run')
    ok(psql("update inst.tdev_simulations set actions = '{wait}', revision = 2, updated_at = 2 returning 1", 't') == ['1'], 'the teacher acts in their run')
    ok(psql("update inst.tdev_simulations set actions = '{}', revision = 3 returning 1", 't', expect_error=True), 'a run only grows')
    ok(psql("update inst.tdev_simulations set seed = 8, revision = 3 returning 1", 't', expect_error=True), 'a run keeps its seed')
    ok(psql("update inst.tdev_simulations set person_id = 'c', revision = 3 returning 1", 't', expect_error=True), 'and its teacher')
    ok(psql("update inst.tdev_simulations set actions = '{wait,pairs}', revision = 5 returning 1", 't', expect_error=True), 'a save moves the revision on by one')
    psql("update inst.tdev_simulations set status = 'completed', result = '{\"criteria\": {}, \"total\": 5000}', completed_at = 3, revision = 3", 't')
    ok(psql("update inst.tdev_simulations set result = '{\"criteria\": {}, \"total\": 10000}', revision = 4 returning 1", 't', expect_error=True), 'a finished run does not change')
    ok(psql("update inst.tdev_rehearsals set title = 'x' returning 1", 't', expect_error=True), 'a rehearsal is never changed')
    # reflections and the advisor (061, docs/adr/099): the teacher's alone — no manager, no other teacher, no learner reads
    # them, not even a count; one reflection per lesson, the revision moves on by one, a note has 500 characters at most;
    # the advisor's record is kept as made, one a week, and only its outcome is written, once
    rf = "insert into inst.tdev_reflections (id, tenant_id, person_id, class_id, lesson_id, plan_id, taught_at, terms, went, next_time, note, created_at, updated_at) values ('{id}', 'tn_b', '{who}', 'cs_x', {lesson}, null, 5, '{{exit-ticket}}', 'partly', 'adjust', {note}, 5, 5)"
    ok(psql(rf.format(id='rf_rlsbyb01', who='t', lesson="'al_rlsrf001'", note='null'), 'b', expect_error=True), 'a manager reflects in no teacher’s name')
    ok(psql(rf.format(id='rf_rlsbyz01', who='z', lesson="'al_rlsrf001'", note='null'), 'z', expect_error=True), 'a learner reflects on nothing')
    ok(psql(rf.format(id='rf_rlslong1', who='t', lesson="'al_rlsrf001'", note="'" + 'x' * 501 + "'"), 't', expect_error=True), 'a note has 500 characters at most')
    ok(psql(rf.format(id='rf_rlsnone1', who='t', lesson='null', note='null'), 't', expect_error=True), 'a reflection is on a lesson or a plan')
    psql(rf.format(id='rf_rls00001', who='t', lesson="'al_rlsrf001'", note="'only mine'"), 't')
    ok(psql(rf.format(id='rf_rls00002', who='t', lesson="'al_rlsrf001'", note='null'), 't', expect_error=True), 'one reflection per lesson per teacher')
    psql(rf.format(id='rf_rlsbyc01', who='c', lesson="'al_rlsrf001'", note='null'), 'c')
    ok(psql("select string_agg(id || ':' || coalesce(note, '-'), ',') from inst.tdev_reflections", 't') == ['rf_rls00001:only mine'], 'the teacher reads their own reflection and note, not a colleague’s')
    for who, what in (('b', 'the owner (a manager)'), ('z', 'a learner'), ('a', 'another tenant')):
        ok(psql("select count(*) from inst.tdev_reflections where person_id = 't'", who) == ['0'], f'{what} reads none of t’s reflections')
    ok(psql("update inst.tdev_reflections set went = 'as_planned', revision = 2 returning 1", 'b') == [], 'a manager changes no reflection')
    ok(psql("update inst.tdev_reflections set went = 'as_planned', revision = 2, updated_at = 6 where id = 'rf_rls00001' returning 1", 't') == ['1'], 'the teacher records it again')
    ok(psql("update inst.tdev_reflections set went = 'partly', revision = 4 where id = 'rf_rls00001' returning 1", 't', expect_error=True), 'the revision moves on by one')
    ok(psql("update inst.tdev_reflections set lesson_id = 'al_rlsrf002', revision = 3 where id = 'rf_rls00001' returning 1", 't', expect_error=True), 'a reflection keeps its lesson')
    ok(psql("delete from inst.tdev_reflections returning 1", 't', expect_error=True), 'nor deleted but by erasure')
    adv = "insert into inst.tdev_advisor_suggestions (id, tenant_id, person_id, week, week_start, pattern, term, axis, scenario_id, evidence_size, evidence_classes, evidence_ids, engine_version, decision, created_at) values ('{id}', 'tn_b', '{who}', '{week}', 1, 'stuck_items', 'testing-effect-retrieval-practice', 'principle', 'wait-time', 2, 1, '{{cs_x}}', 'advisor@1.0.0', '{{}}', 1)"
    ok(psql(adv.format(id='adv_rlsbyb1', who='t', week='2027-W06'), 'b', expect_error=True), 'a manager writes no advice in a teacher’s name')
    psql(adv.format(id='adv_rls0001', who='t', week='2027-W06'), 't')
    ok(psql(adv.format(id='adv_rls0002', who='t', week='2027-W06'), 't', expect_error=True), 'one suggestion a week')
    for who, what in (('b', 'the owner (a manager)'), ('c', 'another teacher'), ('z', 'a learner')):
        ok(psql("select count(*) from inst.tdev_advisor_suggestions", who) == ['0'], f'{what} reads none of the advisor’s records')
    ok(psql("update inst.tdev_advisor_suggestions set term = 'scaffolding' returning 1", 't', expect_error=True), 'a suggestion is kept as it was made')
    ok(psql("update inst.tdev_advisor_suggestions set outcome_value = 1, outcome_at = 9 returning 1", 't') == ['1'], 'its outcome is written')
    ok(psql("update inst.tdev_advisor_suggestions set outcome_value = 0, outcome_at = 10 returning 1", 't', expect_error=True), 'once')
    psql("insert into inst.erasure_requests (id, tenant_id, subject_id, requested_by, created_at) values ('er_rfl1', 'tn_b', 't', 'b', 60)")
    ok(psql(rf.format(id='rf_rlslate1', who='t', lesson="'al_rlsrf009'", note='null'), 't', expect_error=True), 'S1-05: no reflection while the teacher’s erasure is open')
    ok(psql(adv.format(id='adv_rlslate', who='t', week='2027-W07'), 't', expect_error=True), 'nor advice')
    psql("delete from inst.erasure_requests where id = 'er_rfl1'")
    psql("delete from inst.tdev_reflections; delete from inst.tdev_advisor_suggestions")
    # the feature switches (039, docs/adr/016, S2-10): one per tenant and feature, read by every member, set by a manager
    sw = "insert into inst.feature_switches (tenant_id, feature, enabled, set_by, set_at) values ('tn_b', '{f}', false, '{by}', 1)"
    ok(psql(sw.format(f='tdev', by='t'), 't', expect_error=True), 'a teacher does not switch teacher development')
    ok(psql(sw.format(f='tdev', by='t'), 'b', expect_error=True), 'a manager switches it in their own name')
    ok(psql(sw.format(f='quiz', by='b'), 'b', expect_error=True), 'only the features the registry names')
    psql(sw.format(f='tdev', by='b'), 'b')
    psql(sw.format(f='plan', by='b'), 'b')
    ok(psql(sw.format(f='plan', by='b'), 'b', expect_error=True), 'one switch per tenant and feature')
    ok(psql("select string_agg(feature || ':' || enabled, ',' order by feature) from inst.feature_switches", 't') == ['plan:false,tdev:false'] and psql("select count(*) from inst.feature_switches", 'a') == ['0'], 'every member reads the switches; another tenant does not')
    ok(psql("delete from inst.feature_switches returning 1", 'b', expect_error=True), 'a switch is never deleted')
    psql("update inst.feature_switches set enabled = true where feature = 'plan'", 'b')
    # S1R2-05: the platform's level is the operator's (the database owner's); the API's role reads it and writes nothing
    ok(psql("insert into inst.platform_settings (key, value, set_by, set_at) values ('plan.enabled', 'false', 'b', 1)", 'b', expect_error=True), 'S1R2-05: no member, and not the API’s role, sets the platform’s level')
    psql("insert into inst.platform_settings (key, value, set_by, set_at) values ('plan.enabled', 'false', 'operator', 1)")
    ok(psql("select value::text from inst.platform_settings where key = 'plan.enabled'", 'l') == ['false'] and psql("update inst.platform_settings set value = 'true' returning 1", 'b', expect_error=True), 'S1R2-05: everyone reads it; only the owner changes it')
    psql("delete from inst.platform_settings")
    # S1-09: a run starts running, with no result, at revision 1, and is of its teacher's own rehearsal
    psql(rh.format(id='rh_rlsbyc02', who='c'), 'c')
    ok(psql(sim.format(id='sim_rlsofc1', who='t', rh="'rh_rlsbyc02'"), 't', expect_error=True), 'S1-09: no run of another teacher’s rehearsal')
    ok(psql(sim.format(id='sim_rlsdone', who='t', rh='null').replace("'running', 1, 1, 1)", "'completed', 1, 1, 1)"), 't', expect_error=True), 'S1-09: a run starts running')
    ok(psql(sim.format(id='sim_rlsrev9', who='t', rh='null').replace("'running', 1, 1, 1)", "'running', 1, 1, 9)"), 't', expect_error=True), 'S1-09: at revision 1')
    psql("delete from inst.tdev_rehearsals where id = 'rh_rlsbyc02'")
    # S1-05: teacher development takes the erasure lock: nothing is written in the name of a person being erased
    psql("insert into inst.erasure_requests (id, tenant_id, subject_id, requested_by, created_at) values ('er_tdev1', 'tn_b', 't', 'b', 60)")
    ok(psql(rh.format(id='rh_rlslate1', who='t'), 't', expect_error=True), 'S1-05: no rehearsal while the teacher’s erasure is open')
    ok(psql(sim.format(id='sim_rlslate', who='t', rh='null'), 't', expect_error=True), 'S1-05: no run either')
    psql("insert into inst.erasure_requests (id, tenant_id, subject_id, requested_by, created_at) values ('er_tdev2', 'tn_b', 'b', 'b', 60)")
    ok(psql("update inst.feature_switches set enabled = true, set_by = 'b' where feature = 'tdev' returning 1", 'b', expect_error=True), 'S1-05: no switch set by a manager being erased')
    ok(psql("select set_config('noema.person', 'b', false) \\g /dev/null\nupdate inst.feature_switches set set_by = 'erased:er_tdev2' where feature = 'tdev' returning 1") == ['1'], 'S1-05: the erasure’s own anonymising write (as the subject, who asked) passes')
    psql("update inst.feature_switches set set_by = 'b'")
    psql("delete from inst.erasure_requests where id in ('er_tdev1', 'er_tdev2')")
    # S1R2-06: writers take the erasure lock shared: two teachers' writes in a tenant never wait for each other, while
    # an erasure step (which takes it exclusive) still waits for an open write
    import time
    hold = subprocess.Popen(['psql', '-h', '/tmp', '-p', PORT, '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-At', '-q'], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    hold.stdin.write("set role noema_app;\nselect set_config('noema.person', 't', false) \\g /dev/null\nbegin;\n" + rh.format(id='rh_rlsshr01', who='t') + ";\nselect pg_sleep(3);\ncommit;\n"); hold.stdin.close()
    time.sleep(0.8)
    t0 = time.time(); psql(rh.format(id='rh_rlsshr02', who='c'), 'c'); waited = time.time() - t0
    excl = psql("select pg_try_advisory_xact_lock(hashtextextended('inst.memberships:tn_b', 0))::text")
    hold.wait(timeout=30)
    ok(waited < 1.5 and excl == ['false'], f'S1R2-06: a teacher’s write does not wait for another’s open one ({waited:.2f} s), an erasure’s exclusive lock does ({excl})')
    psql("delete from inst.tdev_rehearsals where id in ('rh_rlsshr01', 'rh_rlsshr02')")

    # the teacher's progress and community (062, docs/adr/100): study entries, progress records, the head and badges are
    # their teacher's alone (no manager reads them, not even counts); an observation is read by its pair only, answered
    # once by the observer; practice groups are read by the teaching staff, each member joins and leaves in their own name
    st = "insert into inst.tdev_studies (id, tenant_id, person_id, unit, kind, at) values ('{id}', 'tn_b', '{who}', 'wait-time', 'learned', 1)"
    pr = "insert into inst.tdev_progress (id, tenant_id, person_id, unit, engine, computed_at, through, state, sources) values ('{id}', 'tn_b', '{who}', 'wait-time', 'tdev-progress@1', 1, 1, '{{}}', '{{}}')"
    hd = "insert into inst.tdev_progress_heads (tenant_id, person_id, engine, stamp, refreshed_at) values ('tn_b', '{who}', 'tdev-progress@1', '{{}}', 1)"
    bg = "insert into inst.tdev_badges (id, tenant_id, person_id, unit, criteria, issued_at, record_id, credential) values ('{id}', 'tn_b', '{who}', 'wait-time', 'tdev-badge@1', 1, 'tpr_rls00001', '{{}}')"
    for q, what in ((st.format(id='tst_rlsbyb01', who='t'), 'a study entry'), (pr.format(id='tpr_rlsbyb01', who='t'), 'a progress record'), (hd.format(who='t'), 'a progress head'), (bg.format(id='tbg_rlsbyb01', who='t'), 'a badge')):
        ok(psql(q, 'b', expect_error=True), f'a manager writes no {what} in a teacher’s name')
    ok(psql(st.format(id='tst_rlsbyz01', who='z'), 'z', expect_error=True), 'a learner studies nothing here')
    psql(st.format(id='tst_rls00001', who='t'), 't'); psql(pr.format(id='tpr_rls00001', who='t'), 't'); psql(hd.format(who='t'), 't'); psql(bg.format(id='tbg_rls00001', who='t'), 't')
    ok(psql(bg.format(id='tbg_rls00002', who='t'), 't', expect_error=True), 'a badge is issued once per unit and criteria')
    community = ('tdev_studies', 'tdev_progress', 'tdev_progress_heads', 'tdev_badges')
    ok(all(psql(f"select count(*) from inst.{t}", 't') == ['1'] for t in community), 'the teacher reads their study, record, head and badge')
    for who, what in (('b', 'the owner (a manager)'), ('c', 'another teacher'), ('z', 'a learner'), ('a', 'another tenant')):
        ok(all(psql(f"select count(*) from inst.{t}", who) == ['0'] for t in community), f'{what} reads none of them, not even a count')
    ok(psql("update inst.tdev_progress set state = '{\"x\": 1}' returning 1", 't', expect_error=True) and psql("update inst.tdev_badges set unit = 'pair-work' returning 1", 't', expect_error=True), 'a record and a badge are never changed')
    ok(psql("update inst.tdev_progress_heads set refreshed_at = 2 returning 1", 't') == ['1'] and psql("update inst.tdev_progress_heads set refreshed_at = 3 returning 1", 'b') == [], 'the head moves for its teacher only')
    ob = "insert into inst.tdev_observations (id, tenant_id, person_id, observer_id, kind, focus, rubric, rubric_version, status, requested_at, revision) values ('{id}', 'tn_b', '{who}', '{obs}', 'peer', '{{feedback}}', 'common', '1.0.0', '{st}', 1, 1)"
    ok(psql(ob.format(id='tob_rlsbyc01', who='t', obs='c', st='requested'), 'c', expect_error=True), 'an observation is asked only by the teacher observed')
    ok(psql(ob.format(id='tob_rlsself1', who='t', obs='t', st='requested'), 't', expect_error=True), 'nobody observes themselves')
    ok(psql(ob.format(id='tob_rlsdone1', who='t', obs='c', st='submitted'), 't', expect_error=True), 'an observation starts as an open request')
    psql(ob.format(id='tob_rls00001', who='t', obs='c', st='requested'), 't')
    ok(psql("select count(*) from inst.tdev_observations", 't') == ['1'] and psql("select count(*) from inst.tdev_observations", 'c') == ['1'], 'the pair reads it')
    for who, what in (('b', 'the owner (a manager)'), ('s', 'staff'), ('z', 'a learner'), ('a', 'another tenant')):
        ok(psql("select count(*) from inst.tdev_observations", who) == ['0'], f'{what} does not')
    ok(psql("update inst.tdev_observations set status = 'submitted', notes = '[{\"criterion\": \"feedback\", \"level\": 3, \"evidence\": \"x\"}]', answered_at = 2, revision = 2 returning 1", 't') == [], 'the teacher observed does not answer it')
    ok(psql("update inst.tdev_observations set focus = '{climate}', status = 'submitted', answered_at = 2, revision = 2 returning 1", 'c', expect_error=True), 'an answer keeps what it is about')
    ok(psql("update inst.tdev_observations set status = 'submitted', answered_at = 2, revision = 5 returning 1", 'c', expect_error=True), 'an answer moves the revision on by one')
    ok(psql("update inst.tdev_observations set observer_id = 'b', status = 'declined', answered_at = 2, revision = 2 returning 1", 'c', expect_error=True), 'an answer keeps its observer')
    ok(psql("update inst.tdev_observations set status = 'submitted', notes = '[{\"criterion\": \"feedback\", \"level\": 3, \"evidence\": \"Named the step.\"}]', answered_at = 2, revision = 2 returning 1", 'c') == ['1'], 'the observer answers it')
    ok(psql("update inst.tdev_observations set status = 'declined', notes = '[]', answered_at = 3, revision = 3 returning 1", 'c') == [], 'once')
    ok(psql("delete from inst.tdev_observations returning 1", 't', expect_error=True), 'an observation is never deleted by hand')
    gp = "insert into inst.tdev_practice_groups (id, tenant_id, subject, subject_key, created_by, created_at) values ('{id}', 'tn_b', '{s}', '{k}', '{by}', 1)"
    gm = "insert into inst.tdev_group_members (tenant_id, group_id, person_id, joined_at) values ('tn_b', 'tpg_rls00001', '{who}', 1)"
    ok(psql(gp.format(id='tpg_rlsbyz01', s='Physics', k='physics', by='z'), 'z', expect_error=True), 'a learner starts no practice group')
    ok(psql(gp.format(id='tpg_rlsbyc01', s='Physics', k='physics', by='c'), 't', expect_error=True), 'a teacher starts one only in their own name')
    psql(gp.format(id='tpg_rls00001', s='Physics', k='physics', by='t'), 't')
    ok(psql(gp.format(id='tpg_rls00002', s='physics ', k='physics', by='c'), 'c', expect_error=True), 'one group per subject')
    ok(psql(gm.format(who='c'), 't', expect_error=True), 'nobody joins another person to a group')
    ok(psql(gm.format(who='z'), 'z', expect_error=True), 'a learner joins none')
    psql(gm.format(who='t'), 't'); psql(gm.format(who='c'), 'c')
    ok(psql("select string_agg(person_id, ',' order by person_id) from inst.tdev_group_members", 'b') == ['c,t'] and psql("select count(*) from inst.tdev_practice_groups", 'c') == ['1'], 'the teaching staff sees who is in a group')
    ok(psql("select count(*) from inst.tdev_group_members", 'z') == ['0'] and psql("select count(*) from inst.tdev_group_members", 'a') == ['0'] and psql("select count(*) from inst.tdev_practice_groups", 's') == ['0'], 'a learner, staff and another tenant do not')
    ok(psql("delete from inst.tdev_group_members where person_id = 'c' returning 1", 't') == [] and psql("delete from inst.tdev_group_members where person_id = 't' returning 1", 't') == ['1'], 'a member leaves in their own name only')
    ok(psql("select count(*) from inst.tdev_colleagues('tn_b', array['b', 'c', 'z', 's'])", 't') == ['2'] and psql("select count(*) from inst.tdev_colleagues('tn_b', array['b', 'c'])", 'z') == ['0'], 'a teacher learns the names of the teaching staff only; a learner none')
    ok(psql("select count(*) from inst.tdev_find_colleagues('tn_b', 'zz-nobody', 20)", 't') == ['0'] and psql("select count(*) from inst.tdev_find_colleagues('tn_b', 'a', 20)", 'z') == ['0'], 'a search of the teaching staff answers matching names only, and nothing to a learner')
    # S1-05: the erasure lock covers every table here
    psql("insert into inst.erasure_requests (id, tenant_id, subject_id, requested_by, created_at) values ('er_tcom1', 'tn_b', 't', 'b', 60)")
    ok(psql(st.format(id='tst_rlslate1', who='t'), 't', expect_error=True) and psql(ob.format(id='tob_rlslate1', who='t', obs='c', st='requested'), 't', expect_error=True) and psql(gm.format(who='t'), 't', expect_error=True), 'S1-05: no study, observation or membership while the teacher’s erasure is open')
    psql("delete from inst.erasure_requests where id = 'er_tcom1'")
    for t in community + ('tdev_observations', 'tdev_group_members', 'tdev_practice_groups'): psql(f"delete from inst.{t}")

    # pedagogy at run time (035, docs/adr/064): the managers bind terms in their own name, never a rule of the law, the
    # revision moves on by one; a policy is published once and never changed; a teacher's prediction is theirs alone
    pb = "insert into inst.pedagogy_bindings (tenant_id, term, rules, priority, coverage, pending_reason, saved_by, saved_at, revision) values ('tn_b', '{term}', '{{{rules}}}', 20, '{cov}', {why}, '{by}', 40, 1)"
    ok(psql(pb.format(term='scaffolding', rules='graded_hints', cov='executable', why='null', by='t'), 't', expect_error=True), 'a teacher binds no term')
    ok(psql(pb.format(term='scaffolding', rules='graded_hints', cov='executable', why='null', by='t'), 'b', expect_error=True), 'a manager binds only in their own name')
    ok(psql(pb.format(term='scaffolding', rules='infer_emotion', cov='executable', why='null', by='b'), 'b', expect_error=True), 'a rule of the law is never bound')
    ok(psql(pb.format(term='scaffolding', rules='graded_hints', cov='pending', why='null', by='b'), 'b', expect_error=True), 'a pending binding says why')
    psql(pb.format(term='scaffolding', rules='graded_hints', cov='executable', why='null', by='b'), 'b')
    ok(psql("update inst.pedagogy_bindings set priority = 5, revision = 3, saved_by = 'b' returning 1", 'b', expect_error=True), 'a save moves the revision on by one')
    ok(psql("update inst.pedagogy_bindings set priority = 5, revision = 2, saved_by = 'b' returning 1", 'b') == ['1'], 'the manager saves it again')
    ok(psql("update inst.pedagogy_bindings set priority = 6, revision = 3, saved_by = 't' returning 1", 't') == [], 'a teacher changes none')
    ok(psql("select count(*) from inst.pedagogy_bindings", 't') == ['1'] and psql("select count(*) from inst.pedagogy_bindings", 'a') == ['0'], 'its members read the bindings; the other tenant does not')
    pp = "insert into inst.pedagogy_policies (tenant_id, id, name, version, release, bindings, coverage, complete, published_by, published_at) values ('tn_b', '{name}@1.0.0', '{name}', '1.0.0', '1.0.0', '[]', '{{}}', true, '{by}', 41)"
    ok(psql(pp.format(name='school', by='t'), 't', expect_error=True), 'a teacher publishes no policy')
    ok(psql(pp.format(name='noema-self-study', by='b'), 'b', expect_error=True), 'the platform’s name is reserved')
    psql(pp.format(name='school', by='b'), 'b')
    ok(psql("update inst.pedagogy_policies set complete = false returning 1", 'b', expect_error=True), 'a policy never changes')
    ok(psql("select id from inst.pedagogy_policies", 'z') == ['school@1.0.0'] and psql("select count(*) from inst.pedagogy_policies", 'a') == ['0'], 'its members read it; the other tenant does not')
    soon = "(floor(extract(epoch from clock_timestamp()) * 1000)::bigint + 60000)"
    cp = "insert into inst.class_predictions (id, tenant_id, class_id, made_by, subject, item, predicted_bp, from_ms, recorded_at) values ('{id}', 'tn_b', 'cl_bclass1', '{by}', 'math', 'q1', 6000, " + soon + ", 40)"
    ok(psql(cp.format(id='pr_rlsbyz01', by='z'), 'z', expect_error=True), 'a learner predicts nothing')
    ok(psql(cp.format(id='pr_rlsbyb01', by='b'), 'b', expect_error=True), 'a manager who does not teach the class predicts nothing')
    ok(psql(cp.format(id='pr_rlsbyo01', by='b'), 't', expect_error=True), 'a teacher predicts only in their own name')
    psql(cp.format(id='pr_rls00001', by='t'), 't')
    ok(psql("update inst.class_predictions set predicted_bp = 1 returning 1", 't', expect_error=True), 'a prediction is never changed')
    ok(psql("select (recorded_at > 1700000000000)::text || ':' || (to_ms - from_ms)::text from inst.class_predictions where id = 'pr_rls00001'", 't') == ['true:604800000'], 'S1R2-12: a prediction is recorded at the database’s time, not the one written; its window is a week unless named (038)')
    cpl = "insert into inst.class_predictions (id, tenant_id, class_id, made_by, lesson_ref, subject, item, predicted_bp, from_ms, recorded_at) values ('{id}', 'tn_b', '{cl}', 't', 'lp_w1', 'math', '{item}', 6000, {frm}, 4000000)"
    ok(psql(cpl.format(id='pr_rlslate1', cl='cl_bclass1', item='q1', frm=4000000), 't', expect_error=True), 'S1-17, S1R2-12: a prediction is made before the lesson, also when the row names a matching recording time (038)')
    ok(psql(cpl.format(id='pr_rlsfar01', cl='cl_bclass1', item='q1', frm="(floor(extract(epoch from clock_timestamp()) * 1000)::bigint + 40000000000)"), 't', expect_error=True), 'S2-R2-16: nor more than a year ahead')
    ok(psql(cpl.format(id='pr_rlswide1', cl='cl_bclass1', item='q1', frm=soon).replace(", recorded_at)", ", recorded_at, to_ms)").replace(", 4000000)", ", 4000000, " + soon + " + 2592000001)"), 't', expect_error=True), 'S2-R2-01: a window is at most 30 days long')
    psql(cpl.format(id='pr_rlsonce1', cl='cl_bclass1', item='q1', frm=soon), 't')
    ok(psql(cpl.format(id='pr_rlsonce2', cl='cl_bclass1', item='q1', frm=soon), 't', expect_error=True), 'S1-17: a question of a lesson once per teacher and class, also in a race (038)')
    psql("delete from inst.class_predictions where id = 'pr_rlsonce1'")
    ok(psql("select count(*) from inst.class_predictions", 't') == ['1'] and all(psql("select count(*) from inst.class_predictions", p) == ['0'] for p in ('b', 'z', 'a')), 'only the teacher who predicted reads it; not the managers, the learners or the other tenant')

    # content quality (025): only the worker reads the shared answers and writes the statistics; the class's teacher and
    # the managers read them, a learner does not; the whole tenant's only the managers
    psql("insert into inst.shared_events (tenant_id, contract_id, enrolment_id, person_id, class_id, event_id, type, subject, item, day, hlc, detail, data, received_at) values ('tn_b', 'sc_zshare1', 'en_zc', 'z', 'cl_bclass1', 'ev_qual01', 'answer.given', 'math', 'q1', '2026-12-23', '000000000000040-00000-d', 'raw', '{\"ok\": true, \"choice\": 0}', 40)")  # a fixture: the contract has ended since (S1-20)
    ok(psql("select count(*) from inst.item_stats_due(10)", 't', expect_error=True) and psql("select count(*) from inst.item_stats_answers('tn_b', null, 'math')", 'b', expect_error=True), 'a person never calls the worker’s functions')
    ok(sorted(psql("select coalesce(class_id, '*') || '|' || subject from inst.item_stats_due(10)")) == ['*|math', 'cl_bclass1|math'], 'the worker finds the class and the whole tenant due')
    ok(psql("select person_id || ':' || item || ':' || (data ->> 'choice') from inst.item_stats_answers('tn_b', 'cl_bclass1', 'math')") == ['z:q1:0'], 'and reads their answers with an item')
    items = '[{"item": "q1", "n": 5, "p": 6000, "d": -2000, "median_ms": 8000, "helped": 0, "options": [], "flags": ["negative_discrimination"], "voided": false}]'
    psql("select count(*) from inst.item_stats_answers('tn_b', null, 'math')")
    # an answer arriving after the class's answers were read (S2-14): the class stays due after its save
    psql("insert into inst.shared_events (tenant_id, contract_id, enrolment_id, person_id, class_id, event_id, type, subject, item, day, hlc, detail, data, received_at) values ('tn_b', 'sc_zshare1', 'en_zc', 'z', 'cl_bclass1', 'ev_qual02', 'answer.given', 'math', 'q1', '2026-12-23', '000000000000030-00000-d', 'raw', '{\"ok\": false, \"choice\": 1}', 30)")  # a fixture: the contract has ended since (S1-20)
    psql(f"select inst.item_stats_save('tn_b', 'cl_bclass1', 'math', '{{\"learners\": 5, \"answers\": 5, \"hidden\": 0, \"rounds\": 1, \"through\": 40, \"computed_at\": 50}}', '{items}')")
    ok(sorted(psql("select coalesce(class_id, '*') || '|' || subject from inst.item_stats_due(10)")) == ['*|math', 'cl_bclass1|math'], 'an answer that came after the read (even with an older time) keeps its scopes due (S2-14)')
    ok(psql("select count(*) from inst.item_stats_dirty", 'b', expect_error=True) or psql("select count(*) from inst.item_stats_dirty", 'b') == ['0'], 'nobody reads the worker’s marks')
    for cls in ("'cl_bclass1'", 'null'):
        psql(f"select count(*) from inst.item_stats_answers('tn_b', {cls}, 'math')")
        psql(f"select inst.item_stats_save('tn_b', {cls}, 'math', '{{\"learners\": 5, \"answers\": 5, \"hidden\": 0, \"rounds\": 1, \"through\": 40, \"computed_at\": 50}}', '{items}')")
    ok(psql("select count(*) from inst.item_stats_due(10)") == ['0'], 'once saved, nothing is due')
    ok(psql("select flags[1] from inst.item_stats where class_id = 'cl_bclass1'", 't') == ['negative_discrimination'], 'the class’s teacher reads the class’s statistics')
    ok(psql("select count(*) from inst.item_stats", 'z') == ['0'] and psql("select count(*) from inst.item_stats_scopes", 'z') == ['0'] and psql("select count(*) from inst.item_stats", 'a') == ['0'], 'a learner and the other tenant read none')
    ok(psql("select count(*) from inst.item_stats where class_id is null", 't') == ['0'] and psql("select count(*) from inst.item_stats where class_id is null", 'b') == ['1'], 'the whole tenant’s only the managers')
    ok(psql("insert into inst.item_stats (tenant_id, class_id, subject, item, n, p, d, helped, computed_at) values ('tn_b', 'cl_bclass1', 'math', 'q2', 5, 1, 1, 0, 1)", 'b', expect_error=True) and psql("update inst.item_stats set flags = '{}' returning 1", 'b', expect_error=True), 'nobody writes the statistics by hand')
    ok(psql("insert into inst.item_stats (tenant_id, class_id, subject, item, n, p, d, helped, computed_at) values ('tn_b', 'cl_bclass1', 'math', 'q3', 4, 1, 1, 0, 1)", expect_error=True), 'fewer than five learners are never kept')

    # the pedagogy catalogue (027_pedagogy.sql, docs/adr/055): platform tables; a release is written once and never changes
    for _ in range(2): psql(sql('027_pedagogy.sql'))
    ok(True, '027_pedagogy.sql runs, and runs again (idempotent)')
    psql("insert into inst.pedagogy_releases (version, hash, body, counts, imported_at, imported_by) values ('1.0.0', repeat('a', 64), '{}', '{}', 1, 'svc')", 'svc')
    ok(psql("update inst.pedagogy_releases set hash = repeat('b', 64) returning 1", 'svc', expect_error=True) and psql("delete from inst.pedagogy_releases returning 1", 'svc', expect_error=True) and psql("update inst.pedagogy_releases set imported_by = 'x' returning 1", expect_error=True), 'a release never changes, whoever asks')
    ok(psql("insert into inst.pedagogy_corrections (id, release, target, target_id, field, proposed, reason, proposed_by, proposed_at) values ('pc_aaaaaa1', '2.0.0', 'term', 'x', 'name', 'p', 'r', 't', 1)", 't', expect_error=True), 'a proposal names a release that is kept')
    psql("truncate inst.pedagogy_corrections, inst.pedagogy_releases")
    env = dict(os.environ, NOEMA_TEST_DATABASE_URL=f'postgres://noema_app@127.0.0.1:{PORT}/postgres', NOEMA_TEST_ADMIN_URL=f'postgres://postgres@127.0.0.1:{PORT}/postgres')
    r = subprocess.run(['node', '--test', '--experimental-strip-types', '--no-warnings', os.path.join(ROOT, 'src/adapters/postgres/pedagogy.test.ts')], cwd=ROOT, env=env, capture_output=True, text=True)
    ok(r.returncode == 0 and re.search(r'^# fail 0', r.stdout, re.M) and not re.search(r'^# pass 0', r.stdout, re.M), 'the PedagogyCatalogStore contract passes on PostgreSQL as noema_app' + ('' if r.returncode == 0 else '\n' + r.stdout[-3000:] + r.stderr[-2000:]))

    # a school's structure (042_school.sql, docs/adr/075, 076): a role given in a unit holds there and below, never above
    # or beside; rooms are never booked twice for the same time, whoever writes
    ou = "insert into inst.org_units (id, tenant_id, parent_id, kind, name, class_id, created_by, created_at, updated_at) values ('{id}', 'tn_b', {parent}, '{kind}', '{id}', {cls}, '{who}', 1, 1)"
    mk = lambda i, parent, kind, who='b', cls='null': psql(ou.format(id=i, parent=f"'{parent}'" if parent else 'null', kind=kind, who=who, cls=cls), who)
    mk('ou_broot01', None, 'school'); mk('ou_bmath01', 'ou_broot01', 'department'); mk('ou_blang01', 'ou_broot01', 'department')
    mk('ou_bcls001', 'ou_bmath01', 'class', cls="'cl_bclass1'")
    ok(psql("select count(*) from inst.org_unit_paths where descendant_id = 'ou_bcls001'", 'b') == ['3'], 'the closure table holds a unit and every unit above it')
    ok(psql(ou.format(id='ou_broot02', parent='null', kind='school', who='b', cls='null'), 'b', expect_error=True), 'one school at the top')
    ok(psql(ou.format(id='ou_bunder1', parent="'ou_bcls001'", kind='other', who='b', cls='null'), 'b', expect_error=True), 'nothing under a class')
    ok(psql(ou.format(id='ou_bteach1', parent="'ou_bmath01'", kind='other', who='t', cls='null'), 't', expect_error=True), 'a teacher with no role there makes no unit')
    psql("insert into inst.unit_roles (id, tenant_id, unit_id, person_id, role, granted_by, granted_at) values ('ur_bt00001', 'tn_b', 'ou_bmath01', 't', 'admin', 'b', 1)", 'b')
    ok(psql("insert into inst.unit_roles (id, tenant_id, unit_id, person_id, role, granted_by, granted_at) values ('ur_bx00001', 'tn_b', 'ou_bmath01', 'x', 'admin', 'b', 1)", 'b', expect_error=True), 'a role goes to a member only')
    ok(psql("select string_agg(u || ':' || inst.person_may_in_unit('tn_b', u, 'unit.manage')::text, ',' order by u) from unnest(array['ou_blang01', 'ou_bcls001', 'ou_bmath01', 'ou_broot01']) u", 't') == ['ou_bcls001:true,ou_blang01:false,ou_bmath01:true,ou_broot01:false'],
       'the unit admin of maths may manage maths and the class below, not the school above or languages beside')
    mk('ou_bteach1', 'ou_bmath01', 'other', who='t')
    ok(psql(ou.format(id='ou_bteach2', parent="'ou_blang01'", kind='other', who='t', cls='null'), 't', expect_error=True) and psql(ou.format(id='ou_bteach3', parent="'ou_broot01'", kind='other', who='t', cls='null'), 't', expect_error=True), '… so they make a unit in maths, and none beside or above it')
    ok(psql("insert into inst.unit_roles (id, tenant_id, unit_id, person_id, role, granted_by, granted_at) values ('ur_bt00002', 'tn_b', 'ou_blang01', 's', 'staff', 't', 1)", 't', expect_error=True), 'they give no role beside')
    ok(psql("select count(*) from inst.org_units", 'a') == ['0'] and psql("select count(*) from inst.unit_roles", 'a') == ['0'], 'another tenant sees no unit and no role of B')
    # phase-4 review S1-01: nobody gives themselves a wellbeing role, the owner neither; who is told of one given or ended
    ok(all(psql(f"insert into inst.unit_roles (id, tenant_id, unit_id, person_id, role, granted_by, granted_at) values ('ur_bself01', 'tn_b', 'ou_broot01', 'b', '{r}', 'b', 1)", 'b', expect_error=True) for r in ('counsellor', 'wellbeing_reviewer')),
       'S1-01: the owner gives themselves no counsellor or wellbeing reviewer role')
    psql("insert into inst.unit_roles (id, tenant_id, unit_id, person_id, role, granted_by, granted_at) values ('ur_bcoun01', 'tn_b', 'ou_broot01', 's', 'counsellor', 'b', 1)", 'b')
    admins_b = ','.join(psql("select person_id from inst.memberships where tenant_id = 'tn_b' and status = 'active' and roles && array['owner', 'admin'] and person_id <> 's' order by 1"))
    ok(psql("select string_agg(x, ',') from inst.wellbeing_role_watchers('tn_b', 'ou_broot01', 't') x", 'b') == ['s'] and psql("select string_agg(x, ',') from inst.wellbeing_role_watchers('tn_b', 'ou_broot01', 's') x", 'b') == [admins_b] and 'b' in admins_b.split(','),
       'S1-01, S1-R2-07: a wellbeing role given or ended is told to the other counsellors, else the owners and admins')
    ok(psql("select count(*) from inst.wellbeing_role_watchers('tn_b', 'ou_broot01', 'x')", 'a') == ['0'] and psql("select count(*) from inst.wellbeing_role_watchers('tn_b', 'ou_broot01', 'x')", 's') == ['0'],
       'S1-01: … answered only to whom may give roles in the unit')
    psql("delete from inst.unit_roles where id = 'ur_bcoun01'")
    psql("update inst.unit_roles set revoked_by = 'b', revoked_at = 2 where id = 'ur_bt00001'", 'b')
    ok(psql("select inst.person_may_in_unit('tn_b', 'ou_bcls001', 'unit.manage')", 't') == ['f'], 'an ended role allows nothing')
    psql("insert into inst.resources (id, tenant_id, kind, name, created_by, created_at) values ('rs_broom01', 'tn_b', 'room', 'Room 1', 'b', 1)", 'b')
    ok(psql("insert into inst.resources (id, tenant_id, kind, name, created_by, created_at) values ('rs_broom02', 'tn_b', 'room', 'Room 2', 't', 1)", 't', expect_error=True), 'a teacher keeps no rooms')
    rv = "insert into inst.reservations (id, tenant_id, resource_id, starts_at, ends_at, title, reserved_by, reserved_at) values ('{id}', 'tn_b', 'rs_broom01', {a}, {b}, 'x', '{who}', 1)"
    psql(rv.format(id='rv_b000001', a=1000, b=2000, who='t'), 't')
    ok(psql(rv.format(id='rv_b000002', a=1500, b=2500, who='s'), 's', expect_error=True), 'no double booking, even writing straight to the database (the exclusion constraint)')
    psql(rv.format(id='rv_b000003', a=2000, b=3000, who='s'), 's')
    ok(True, '… back to back is fine')
    ok(psql(rv.format(id='rv_b000004', a=1, b=10, who='l'), 'l', expect_error=True), 'a learner books nothing')
    psql("update inst.reservations set status = 'cancelled', cancelled_by = 't', cancelled_at = 5 where id = 'rv_b000001'", 't')
    psql(rv.format(id='rv_b000005', a=1000, b=2000, who='s'), 's')
    ok(True, 'cancelled, the time is free again')
    ok(psql("select count(*) from inst.reservations", 'a') == ['0'], 'another tenant sees no booking of B')

    # the school's learning aggregates (LX-INST, 059, docs/adr/096): written by the worker only (no person, whatever
    # their role); the managers read every unit's rows, a teacher without learning.overview and another tenant nothing; a
    # cell shown counts five learners or more, a cell held back counts nothing
    psql("insert into inst.programme_runs (tenant_id, from_day, to_day, weeks, time_zone, term, units, outcomes, shown, hidden, computed_at) values ('tn_b', '2027-01-04', '2027-01-10', 1, 'UTC', false, 3, 1, 1, 0, 1)")
    psql("insert into inst.programme_cells (tenant_id, unit_id, outcome_id, week, n, counted, mastered, developing, not_yet, none, exams, practice) values ('tn_b', 'ou_bmath01', '', 1, 5, 5, 3, 1, 1, 0, 0, 5)")
    ok(psql("insert into inst.programme_cells (tenant_id, unit_id, outcome_id, week, n, counted, mastered, developing, not_yet, none, exams, practice) values ('tn_b', 'ou_blang01', '', 1, 4, 4, 4, 0, 0, 0, 0, 4)", expect_error=True)
       and psql("insert into inst.programme_cells (tenant_id, unit_id, outcome_id, week, n, counted, mastered, developing, not_yet, none, exams, practice, hidden) values ('tn_b', 'ou_blang01', '', 1, 6, 6, 6, 0, 0, 0, 0, 6, 'one_teacher')", expect_error=True),
       'LX-INST: no cell of fewer than five learners is shown, and a cell held back counts nothing')
    ok(psql("select count(*) from inst.programme_cells", 'b') == ['1'] and psql("select count(*) from inst.programme_runs", 'b') == ['1'], 'LX-INST: the owner reads the aggregates')
    ok(psql("select count(*) from inst.programme_cells", 'z') == ['0'] and psql("select count(*) from inst.programme_cells", 'a') == ['0'], 'LX-INST: a learner and another tenant read none')
    ok(psql("insert into inst.programme_cells (tenant_id, unit_id, outcome_id, week, n, counted, mastered, developing, not_yet, none, exams, practice) values ('tn_b', 'ou_bmath01', 'lo_x', 1, 5, 5, 5, 0, 0, 0, 0, 5)", 'b', expect_error=True)
       and psql("update inst.programme_cells set mastered = 5, developing = 0, not_yet = 0 returning 1", 'b', expect_error=True),
       'LX-INST: not even the owner writes an aggregate')
    ok(psql("select inst.programme_save('tn_b', '{}'::jsonb, '[]'::jsonb, '[]'::jsonb)", 'b', expect_error=True)
       and psql("select count(*) from inst.programme_answers('tn_b', 0, 9, 10)", 'b', expect_error=True)
       and psql("select count(*) from inst.programme_due(0, 1, 1, 5)", 'b', expect_error=True)
       and psql("select inst.programme_failed('tn_b', 1)", 'b', expect_error=True), 'LX-INST: the worker’s functions refuse a person')
    # phase-4 review S1-03: a tenant whose run failed waits the gap and goes after the others; a saved run clears it
    ok(psql("select count(*) from inst.programme_due(1000, 1, 100, 5) where tenant_id = 'tn_b'") == ['1'], 'S1-03: B is due a run')
    psql("select inst.programme_failed('tn_b', 1000)"); psql("select inst.programme_failed('tn_b', 1000)")
    ok(psql("select count(*) from inst.programme_due(1050, 1, 100, 5) where tenant_id = 'tn_b'") == ['0'] and psql("select count(*) from inst.programme_due(1100, 1, 100, 5) where tenant_id = 'tn_b'") == ['1']
       and psql("select failures from inst.programme_failures where tenant_id = 'tn_b'") == ['2'] and psql("select count(*) from inst.programme_failures", 'b', expect_error=True),
       'S1-03: after a failure B waits the gap; the failures are counted, and no person reads them')
    psql("delete from inst.programme_failures")
    # phase-4 review S1-07: an erasure takes a learner's line of the ledger but keeps their answer; later learners still answer
    psql("insert into inst.evaluation_forms (id, tenant_id, scope, title, questions, status, created_by, created_at, updated_by, updated_at) values ('evf_rls0001', 'tn_b', 'school', 'F', '[{\"id\": \"q1\"}]', 'active', 'b', 1, 'b', 1)")
    psql("insert into inst.evaluations (id, tenant_id, form_id, form_revision, title, questions, class_id, opens_at, closes_at, status, opened_by, opened_at) values ('ev_rls00001', 'tn_b', 'evf_rls0001', 1, 'E', '[{\"id\": \"q1\"}]', 'cl_bclass1', 1, 1000, 'open', 'b', 1)")
    answer = lambda i: psql(f"insert into inst.evaluation_ledger (evaluation_id, tenant_id, class_id, person_id) values ('ev_rls00001', 'tn_b', 'cl_bclass1', 'p{i}'); insert into inst.evaluation_answers (id, evaluation_id, tenant_id, class_id, answer) values ('eva_rls{i:05d}', 'ev_rls00001', 'tn_b', 'cl_bclass1', '{{}}'); insert into inst.evaluation_comments (id, evaluation_id, tenant_id, class_id, question_id, body, status) values ('evc_rls{i:05d}', 'ev_rls00001', 'tn_b', 'cl_bclass1', 'q1', 'x', 'pending')", expect_error=True)
    for i in range(1, 6): answer(i)
    psql("delete from inst.evaluation_ledger where evaluation_id = 'ev_rls00001' and person_id = 'p1'")
    ok(not answer(6) and not answer(7) and psql("select count(*) || ':' || (select answered from inst.evaluations where id = 'ev_rls00001') from inst.evaluation_answers where evaluation_id = 'ev_rls00001'") == ['7:7'],
       'S1-07: an erased learner\u2019s kept answer refuses no later learner (answers and texts counted against those who answered, not the ledger)')
    ok(psql("insert into inst.evaluation_answers (id, evaluation_id, tenant_id, class_id, answer) values ('eva_rls99999', 'ev_rls00001', 'tn_b', 'cl_bclass1', '{}')", expect_error=True),
       'S1-07: … and still no more answers than learners who answered')
    ok(psql("update inst.evaluations set answered = 99 where id = 'ev_rls00001' returning 1", 'b', expect_error=True)
       or psql("update inst.evaluations set answered = 99 where id = 'ev_rls00001' returning 1", 'b') == [],
       'S1-07: … a manager does not change the count')
    # phase-4 review S1-16: an evaluation is answered by a learner of the class, never by its teacher
    ok(psql("insert into inst.evaluation_ledger (evaluation_id, tenant_id, class_id, person_id) values ('ev_rls00001', 'tn_b', 'cl_bclass1', 't')", 't', expect_error=True)
       and psql("insert into inst.evaluation_answers (id, evaluation_id, tenant_id, class_id, answer) values ('eva_rlst0001', 'ev_rls00001', 'tn_b', 'cl_bclass1', '{}')", 't', expect_error=True)
       and psql("insert into inst.evaluation_comments (id, evaluation_id, tenant_id, class_id, question_id, body, status) values ('evc_rlst0001', 'ev_rls00001', 'tn_b', 'cl_bclass1', 'q1', 'x', 'pending')", 't', expect_error=True),
       'S1-16: the class\u2019s teacher writes no line of the ledger, no answer and no text')
    psql("delete from inst.evaluations where id = 'ev_rls00001'; delete from inst.evaluation_forms where id = 'evf_rls0001'")
    ok(psql("select inst.programme_request_refresh('tn_b', 7)", 'z') == ['f'] and psql("select inst.programme_request_refresh('tn_b', 7)", 'b') == ['t'], 'LX-INST: a manager asks for a refresh, a learner does not')

    # the institution's library (044_school_library.sql, docs/adr/078): its staff only; a version on its way is its maker's
    # and of those who may approve in the item's unit (library.approve there or above); nobody decides on their own version
    def refused(q, who):
        try:
            return psql(q + ' returning 1', who) == []
        except RuntimeError:
            return True
    psql("insert into inst.unit_roles (id, tenant_id, unit_id, person_id, role, granted_by, granted_at) values ('ur_bs00001', 'tn_b', 'ou_bmath01', 's', 'admin', 'b', 1)", 'b')
    li = "insert into inst.library_items (id, tenant_id, unit_id, kind, title, created_by, created_at, updated_at) values ('{id}', 'tn_b', {unit}, 'lesson_plan', 'Plan', '{who}', 1, 1)"
    psql(li.format(id='li_bplan001', unit="'ou_bmath01'", who='t'), 't')
    ok(refused(li.format(id='li_blrn0001', unit='null', who='l'), 'l') and refused(li.format(id='li_bgrd0001', unit='null', who='g'), 'g'), 'a learner or a guardian puts nothing in the library')
    ok(refused(li.format(id='li_bfake001', unit='null', who='s'), 't'), 'nobody makes an item in another’s name')
    lv = "insert into inst.library_versions (tenant_id, item_id, version, content, made_by, made_at) values ('tn_b', 'li_bplan001', {v}, '{{\"kind\": \"lesson_plan\"}}', '{who}', 1)"
    psql(lv.format(v=1, who='t'), 't')
    ok(psql("select coalesce(unit_id, '-') || ':' || status from inst.library_versions", 't') == ['ou_bmath01:draft'], 'a version is made as a draft in its item’s unit')
    ok(refused(lv.format(v=2, who='t'), 't'), 'one version on its way at a time')
    ok(psql("select count(*) from inst.library_versions", 'c') == ['0'] and psql("select count(*) from inst.library_items", 'c') == ['1'], 'another teacher sees the item, not the draft')
    ok(psql("select count(*) from inst.library_items", 'l') == ['0'] and psql("select count(*) from inst.library_items", 'a') == ['0'], 'a learner and another tenant see no library')
    v1 = " where item_id = 'li_bplan001' and version = 1"
    psql("update inst.library_versions set status = 'submitted', submitted_at = 2" + v1, 't')
    ok(refused("update inst.library_versions set content = '{\"kind\": \"roadmap\"}'" + v1, 't'), 'a version sent never changes')
    ok(refused("update inst.library_versions set status = 'approved', decided_by = 't', decided_at = 3" + v1, 't'), 'its maker never approves it (four eyes)')
    ok(refused("update inst.library_versions set status = 'approved', decided_by = 'c', decided_at = 3" + v1, 'c'), 'a teacher with no role in maths does not approve it')
    ok(refused("update inst.library_versions set status = 'returned', decided_by = 's', decided_at = 3" + v1, 's'), 'a return carries its note')
    ok(psql("update inst.library_versions set status = 'approved', decided_by = 's', decided_at = 3" + v1 + " returning status", 's') == ['approved'], 'the unit admin of maths approves it')
    ok(psql("update inst.library_versions set status = 'published', published_by = 't', published_at = 4" + v1 + " returning status", 't') == ['published']
       and psql("select published_version from inst.library_items", 't') == ['1'], 'its maker publishes it; the item follows')
    ok(psql("select count(*) from inst.library_versions", 'c') == ['1'] and psql("select count(*) from inst.library_versions", 'l') == ['0'], 'a published version is read by the staff, never by a learner')
    cc = "insert into inst.course_copies (id, tenant_id, source, source_key, to_class_id, to_term_id, made, copied_by, copied_at) values ('{id}', 'tn_b', '{{\"kind\": \"library\"}}', 'library:li_bplan001:1', 'cl_bclass1', 'cp_bterm001', '{{}}', '{who}', 1)"
    ok(refused(cc.format(id='cc_bcopy01', who='l'), 'l') and refused(cc.format(id='cc_bcopy02', who='s'), 's'), 'a learner, or staff who do not teach the class, copy nothing into it')
    psql(cc.format(id='cc_bcopy03', who='t'), 't')
    ok(refused(cc.format(id='cc_bcopy04', who='t'), 't'), 'the same course is copied once into a class for a term')
    ok(psql("select count(*) from inst.course_copies", 'a') == ['0'], 'another tenant sees no copy')
    psql("delete from inst.course_copies; delete from inst.library_versions; delete from inst.library_items")
    # a class's schedule (046_schedule.sql, docs/adr/080): its members read its syllabus and releases, its teachers change
    # them in their own name; a meeting holds its room's reservation, a teacher is never in two lessons at once, and a
    # cancelled meeting gives its room back
    sy = "insert into inst.class_syllabi (tenant_id, class_id, roadmap_id, steps, updated_by, updated_at) values ('tn_b', 'cl_bclass1', 'cphys2', '[{{\"stepId\": \"s1\", \"title\": \"Forces\", \"on\": null}}]', '{who}', 1)"
    ok(psql(sy.format(who='z'), 'z', expect_error=True) and psql(sy.format(who='b'), 't', expect_error=True), 'a learner dates no syllabus; a teacher only in their own name')
    psql(sy.format(who='t'), 't')
    ok(psql("select roadmap_id from inst.class_syllabi", 'z') == ['cphys2'] and psql("select count(*) from inst.class_syllabi", 'a') == ['0'], "the class's learner reads its syllabus; another tenant does not")
    rl = "insert into inst.content_releases (tenant_id, class_id, roadmap_id, step_id, opens_on, opens_time, time_zone, opens_at, scheduled_by, scheduled_at) values ('tn_b', 'cl_bclass1', 'cphys2', 's1', '2027-01-18', '08:00', 'Europe/Athens', 1800000000000, '{who}', 1)"
    ok(psql(rl.format(who='z'), 'z', expect_error=True), 'a learner schedules no release')
    psql(rl.format(who='t'), 't')
    ok(psql("select opens_time from inst.content_releases", 'z') == ['08:00'] and psql("delete from inst.content_releases", 'z') == [] and psql("select count(*) from inst.content_releases", 't') == ['1'], "the learner reads when it opens, and cannot take the hold away")
    psql("insert into inst.reservations (id, tenant_id, resource_id, starts_at, ends_at, title, class_id, reserved_by, reserved_at) values ('rv_bmeet01', 'tn_b', 'rs_broom01', 5000, 6000, 'B class', 'cl_bclass1', 't', 1)", 't')
    mt = "insert into inst.meetings (id, tenant_id, class_id, slot_id, day, starts_at, ends_at, teacher_id, resource_id, reservation_id) values ('{id}', 'tn_b', 'cl_bclass1', 'ts_bslot01', '2027-01-18', {a}, {b}, 't', {room}, {rv})"
    ok(psql(mt.format(id='mt_bmeet00', a=5000, b=6000, room="'rs_broom01'", rv="'rv_bmeet01'"), 'z', expect_error=True), 'a learner adds no lesson')
    psql(mt.format(id='mt_bmeet01', a=5000, b=6000, room="'rs_broom01'", rv="'rv_bmeet01'"), 't')
    ok(psql(mt.format(id='mt_bmeet02', a=5500, b=6500, room='null', rv='null'), 't', expect_error=True), 'a teacher (and a class) is never in two lessons at once, even writing straight to the database')
    ok(psql("select count(*) from inst.meetings", 'z') == ['1'] and psql("select count(*) from inst.meetings", 'a') == ['0'], "the tenant's members see when a lesson is held; another tenant does not")
    ok(psql("update inst.meetings set starts_at = 7000, ends_at = 8000 where id = 'mt_bmeet01'", 't', expect_error=True), 'a meeting is never moved, only cancelled')
    psql("update inst.meetings set status = 'cancelled', cancelled_by = 't', cancelled_at = 9 where id = 'mt_bmeet01'", 't')
    ok(psql("select status || ':' || cancelled_by from inst.reservations where id = 'rv_bmeet01'", 'b') == ['cancelled:t'], 'cancelled, the lesson gives its room back (its reservation is cancelled with it)')
    psql(mt.format(id='mt_bmeet03', a=5500, b=6500, room='null', rv='null'), 't')
    ok(True, '… and the teacher is free again then')
    psql("delete from inst.meetings; delete from inst.content_releases; delete from inst.class_syllabi")
    # a class at work (047_lessons.sql, docs/adr/081): a role in the unit above a class that allows learner.view reads the
    # class (oversees) and runs nothing in it; a live session's version is the database's; another tenant sees nothing
    # (the library's section above gave s the role admin in maths: taken away first, so s starts with no role here)
    psql("delete from inst.unit_roles where id = 'ur_bs00001'")
    ok(psql("select count(*) from inst.class_spaces where id = 'cl_bclass1'", 's') == ['0'], 'staff with no role above the class do not see it')
    psql("insert into inst.unit_roles (id, tenant_id, unit_id, person_id, role, granted_by, granted_at) values ('ur_bs00001', 'tn_b', 'ou_bmath01', 's', 'teacher', 'b', 1)", 'b')
    ok(psql("select count(*) from inst.class_spaces where id = 'cl_bclass1'", 's') == ['1'] and psql("select count(*) from inst.class_posts where class_id = 'cl_bclass1'", 's') == ['1'],
       'a teacher role in maths reads the class below it and its stream (oversees)')
    ok(psql("select inst.person_oversees_class('tn_b', 'cl_bclass1')", 'a') == ['f'], 'another tenant’s person oversees nothing of B')
    lv = "insert into inst.live_sessions (id, tenant_id, class_id, join_code, started_by, started_at) values ('{id}', 'tn_b', 'cl_bclass1', '{code}', '{who}', 1)"
    ok(psql(lv.format(id='lv_bs00001', code='111111', who='s'), 's', expect_error=True), 'an overseer starts no live lesson')
    psql(lv.format(id='lv_bt00001', code='222222', who='t'), 't')
    ok(psql(lv.format(id='lv_bt00002', code='333333', who='t'), 't', expect_error=True), 'one open live lesson a class')
    ok(psql("update inst.live_sessions set version = 99 where id = 'lv_bt00001'", 't', expect_error=True), 'the API never writes a session’s version')
    ok(psql("select count(*) from inst.live_sessions", 's') == ['1'] and psql("select count(*) from inst.live_sessions", 'a') == ['0'], 'the overseer reads it; another tenant does not')
    psql("update inst.live_sessions set status = 'ended', ended_by = 't', ended_at = 2 where id = 'lv_bt00001'", 't')
    ok(psql("select version from inst.live_sessions where id = 'lv_bt00001'", 't') == ['2'], 'ending it moves the version on')
    ok(psql("update inst.live_sessions set status = 'open', ended_by = 't', ended_at = 3 where id = 'lv_bt00001'", 't', expect_error=True), 'an ended session stays ended')
    psql("delete from inst.live_sessions")
    psql("delete from inst.reservations; delete from inst.resources; delete from inst.unit_roles; delete from inst.org_unit_paths; delete from inst.org_units")

    # enrolment and the student record (043_enrolment_life.sql, docs/adr/077): the office keeps intakes, the lifecycle and
    # the record's details; the support part is record.support's; the other tenant sees none of it; a family applies only
    # through inst.submit_application, to an open intake while the switch `enrolment` is on
    psql("insert into inst.memberships (tenant_id, person_id, roles) values ('tn_b', 'm', '{learner}')")
    psql("insert into inst.intakes (id, tenant_id, name, unit_id, class_id, places, open, offer_days, updated_by, updated_at) values ('in_b000001', 'tn_b', 'Year 1', 'ou_bschool', null, 2, true, 14, 's', 1)", 's')
    ok(psql("insert into inst.intakes (id, tenant_id, name, unit_id, class_id, places, open, offer_days, updated_by, updated_at) values ('in_b000002', 'tn_b', 'Year 2', 'ou_bschool', null, 2, true, 14, 't', 1)", 't', expect_error=True), 'a teacher opens no intake')
    ok(psql("select count(*) from inst.intakes", 'a') == ['1'] and psql("select count(*) from inst.intakes", 'x') == ['1'], 'anyone signed in sees an open intake (to apply)')
    psql("update inst.intakes set open = false where id = 'in_b000001'", 's')
    ok((psql("select count(*) from inst.intakes", 'x'), psql("select count(*) from inst.intakes", 'm')) == (['0'], ['1']), '… a closed one only the members of B')
    ok(psql("select inst.submit_application('ap_bx00009', 'tn_b', 'in_b000001', 'fe1.k.x', 2)", 'x') == ['closed'], 'nobody applies to a closed intake')
    psql("update inst.intakes set open = true where id = 'in_b000001'", 's')
    ok(psql("select inst.submit_application('ap_bx00001', 'tn_b', 'in_b000001', 'fe1.k.x', 2)", 'x') == ['ok'], 'a family applies to an open intake')
    ok(psql("insert into inst.applications (id, tenant_id, intake_id, applicant_id, status, details_sealed, submitted_at, updated_by, updated_at) values ('ap_bx00002', 'tn_b', 'in_b000001', 'x', 'submitted', 'y', 1, 'x', 1)", 'x', expect_error=True), '… never by writing the table')
    ok(psql("select id from inst.applications", 'x') == ['ap_bx00001'] and psql("select count(*) from inst.applications", 't') == ['0'] and psql("select count(*) from inst.applications", 'a') == ['0'], 'the family and the office see it; a teacher and the other tenant do not')
    psql("insert into inst.feature_switches (tenant_id, feature, enabled, set_by, set_at) values ('tn_b', 'enrolment', false, 'b', 3)", 'b')
    ok(psql("select inst.submit_application('ap_bx00003', 'tn_b', 'in_b000001', 'fe1.k.x', 4)", 'x') == ['closed'], 'the switch off: nobody applies')
    psql("update inst.feature_switches set enabled = true where tenant_id = 'tn_b' and feature = 'enrolment'", 'b')
    psql("insert into inst.student_records (tenant_id, person_id, details_sealed, updated_by, updated_at) values ('tn_b', 'm', 'fe1.k.d', 's', 1)", 's')
    ok(psql("insert into inst.accommodations (tenant_id, person_id, sealed, updated_by, updated_at) values ('tn_b', 'm', 'fe1.k.a', 's', 1)", 's', expect_error=True), 'the office keeps no accommodations (record.support)')
    psql("insert into inst.accommodations (tenant_id, person_id, sealed, updated_by, updated_at) values ('tn_b', 'm', 'fe1.k.a', 'b', 1)", 'b')
    ok(psql("select count(*) from inst.student_records", 'm') == ['1'] and psql("select count(*) from inst.student_records", 'g') == ['0'] and psql("select count(*) from inst.student_records", 'a') == ['0'], 'the learner reads their details; a guardian of someone else and the other tenant do not')
    ok(psql("select count(*) from inst.accommodations", 'a') == ['0'] and psql("select count(*) from inst.accommodations", 's') == ['0'], 'nor the accommodations: the other tenant, the office')
    ok(psql("update inst.student_records set details_sealed = 'fe1.z' where person_id = 'm' returning 1", 't') == [], 'a teacher changes no details')
    psql("delete from inst.accommodations; delete from inst.student_records; delete from inst.applications; delete from inst.intakes; delete from inst.feature_switches where feature = 'enrolment'; delete from inst.memberships where person_id = 'm'")

    # a school's sign-in and roster (045_sso_roster.sql, docs/adr/079): a tenant's managers alone keep connections, tokens,
    # sources and the ExternalIdMap; nobody yet (a sign-in page, a SCIM bearer) reaches only what the definer functions answer
    psql("insert into inst.sso_connections (id, tenant_id, kind, name, status, settings, default_role, created_at, updated_by, updated_at) values ('sso_b000001', 'tn_b', 'google', 'G', 'active', '{\"kind\": \"google\", \"hostedDomain\": null}', 'learner', 1, 'b', 1)", 'b')
    ok(psql("insert into inst.sso_connections (id, tenant_id, kind, name, status, settings, default_role, created_at, updated_by, updated_at) values ('sso_b000002', 'tn_b', 'google', 'G', 'active', '{\"kind\": \"google\"}', 'learner', 1, 't', 1)", 't', expect_error=True), 'a teacher keeps no SSO connection')
    ok(psql("select count(*) from inst.sso_connections", 't') == ['0'] and psql("select count(*) from inst.sso_connections", 'a') == ['0'], 'a teacher and another tenant see no connection of B')
    psql("insert into inst.sso_domains (domain, tenant_id, connection_id) values ('bschool.gr', 'tn_b', 'sso_b000001')", 'b')
    ok(psql("select inst.sso_route('bschool.gr') ->> 'connectionId'", '') == ['sso_b000001'], 'anyone learns which connection a verified domain goes to, and nothing more')
    ok(psql("select inst.sso_domain_taken(array['bschool.gr'], 'sso_a000001')", 'a') == ['bschool.gr'], 'another tenant learns the domain is taken (not by whom)')
    psql("insert into inst.roster_sources (id, tenant_id, kind, name, settings, connected_by, created_at, updated_at) values ('rsrc_b00001', 'tn_b', 'csv', 'CSV', '{\"kind\": \"csv\"}', 'b', 1, 1)", 'b')
    psql("insert into inst.external_ids (tenant_id, source_id, kind, external_id, internal_id, person_id, \"values\", state, label, updated_at) values ('tn_b', 'rsrc_b00001', 'person', 's1', 'l', 'l', '{}', 'active', 'L', 1)", 'b')
    ok(psql("select count(*) from inst.external_ids", 't') == ['0'] and psql("select count(*) from inst.roster_sources", 'a') == ['0'], 'the roster and its map are the managers’ alone')
    ok(psql("insert into inst.enrolments (id, tenant_id, person_id, invitation_id, role, class_id, from_ms) values ('en_bros001', 'tn_b', 'l', null, 'learner', null, 1)", 't', expect_error=True), 'only a manager enrols with no invitation')
    # phase-4 review S1-03: the worker's queue holds only sources a sync could serve, and pauses one that keeps failing
    psql("update inst.roster_sources set every_hours = 1 where id = 'rsrc_b00001'")
    ok(psql("select string_agg(source_id, ',') from inst.roster_due(9999999999999, 20)") == ['rsrc_b00001'], 'S1-03: a source is due')
    ok(psql("select count(*) from inst.roster_due(9999999999999, 20)", 'b', expect_error=True) and psql("select inst.roster_failed('tn_b', 'rsrc_b00001', 1, 'x', 5)", 'b', expect_error=True), 'S1-03: the queue is the worker’s, never a person’s')
    psql("insert into inst.feature_switches (tenant_id, feature, enabled, set_by, set_at) values ('tn_b', 'sso', false, 'b', 1)", 'b')
    ok(psql("select count(*) from inst.roster_due(9999999999999, 20)") == ['0'], 'S1-03: the switch sso off: not due (it holds up no other tenant)')
    psql("delete from inst.feature_switches where tenant_id = 'tn_b' and feature = 'sso'")
    psql("update inst.roster_sources set connected_by = 't' where id = 'rsrc_b00001'")
    ok(psql("select count(*) from inst.roster_due(9999999999999, 20)") == ['0'], 'S1-03: nor when the one who connected it is no manager any more')
    told = lambda reason: psql(f"select count(*) from inst.notifications where person_id = 'b' and kind = 'roster.attention' and params->>'sourceId' = 'rsrc_b00001' and params->>'reason' = '{reason}'")
    psql("select count(*) from inst.roster_due(9999999999999, 20)")
    ok(psql("select last_error from inst.roster_sources where id = 'rsrc_b00001'") == ['manager_left'] and told('manager_left') == ['1'],
       'S1-R2-04: a source whose manager left says so, once, and the managers are told')
    psql("update inst.roster_sources set connected_by = 'b' where id = 'rsrc_b00001'")
    psql("select inst.roster_failed('tn_b', 'rsrc_b00001', 100, 'source_unreachable', 5)")
    ok(told('failing') == ['1'] and psql("select count(*) from inst.roster_due(100 + 3600000, 20)") == ['0'] and psql("select count(*) from inst.roster_due(100 + 7200000, 20)") == ['1'],
       'S1-R2-04: the first failure tells the managers, and the next try waits twice the period')
    for i in range(1, 5): psql(f"select inst.roster_failed('tn_b', 'rsrc_b00001', {100 + i}, 'source_unreachable', 5)")
    ok(psql("select status || ':' || failures || ':' || last_error || ':' || last_tried_at || ':' || paused_by || ':' || coalesce(last_sync_at::text, '-') from inst.roster_sources where id = 'rsrc_b00001'") == ['paused:5:source_unreachable:104:failures:-'],
       'S1-03, S1-R2-04: each failure is kept with its try’s time (never as the last sync) and reason; five in a row pause the source, by its failures')
    ok(told('failing') == ['1'] and told('paused') == ['1'], 'S1-R2-04: the managers are told it paused, once')
    # phase-4 review S1-04: a sealed secret goes only where it went, the database's floor under the API's refusal
    psql("insert into inst.roster_sources (id, tenant_id, kind, name, settings, secret_sealed, connected_by, created_at, updated_at) values ('rsrc_b00002', 'tn_b', 'oneroster_rest', 'SIS', '{\"kind\": \"oneroster_rest\", \"baseUrl\": \"https://sis.b.gr\", \"tokenUrl\": \"https://sis.b.gr/token\", \"clientId\": \"n\"}', 'v1.sealed', 'b', 1, 1)", 'b')
    ok(psql("update inst.roster_sources set settings = jsonb_set(settings, '{baseUrl}', '\"https://evil.example.net\"') where id = 'rsrc_b00002'", 'b', expect_error=True)
       and psql("update inst.roster_sources set settings = jsonb_set(settings, '{tokenUrl}', '\"https://evil.example.net/token\"') where id = 'rsrc_b00002'", 'b', expect_error=True),
       'S1-04: a roster source sent to another host keeps no secret')
    ok(psql("update inst.roster_sources set settings = jsonb_set(settings, '{tokenUrl}', '\"https://SIS.b.gr:443/oauth/token\"') where id = 'rsrc_b00002' returning 1", 'b') == ['1']
       and psql("update inst.roster_sources set settings = jsonb_set(settings, '{baseUrl}', '\"https://new.b.gr\"'), secret_sealed = 'v1.again' where id = 'rsrc_b00002' returning 1", 'b') == ['1'],
       'S1-04: … the same origin keeps it, a secret given again goes anywhere')
    psql("insert into inst.sso_connections (id, tenant_id, kind, name, status, settings, default_role, created_at, updated_by, updated_at) values ('sso_b000003', 'tn_b', 'oidc', 'K', 'active', '{\"kind\": \"oidc\", \"issuer\": \"https://id.b.gr\", \"clientId\": \"n\", \"secretSealed\": \"v1.s\"}', 'learner', 1, 'b', 1)", 'b')
    ok(psql("update inst.sso_connections set settings = jsonb_set(settings, '{issuer}', '\"https://evil.example.net\"') where id = 'sso_b000003'", 'b', expect_error=True)
       and psql("update inst.sso_connections set settings = jsonb_set(jsonb_set(settings, '{issuer}', '\"https://evil.example.net\"'), '{secretSealed}', 'null') where id = 'sso_b000003' returning 1", 'b') == ['1'],
       'S1-04: an OIDC connection with a new issuer keeps no client secret')
    psql("insert into inst.lrs_configs (tenant_id, endpoint, version, home_page, kinds, key_hint, credentials, pseudonym_key, created_by, created_at, updated_by, updated_at) values ('tn_b', 'https://lrs.b.gr/xapi', '2.0.0', 'https://b.gr', array['submitted'], 'k…', 'v1.credentials', 'v1.pseudonym', 'b', 1, 'b', 1)")
    ok(psql("update inst.lrs_configs set endpoint = 'https://evil.example.net/xapi' where tenant_id = 'tn_b'", expect_error=True)
       and psql("update inst.lrs_configs set endpoint = 'https://lrs.b.gr/v2/xapi' where tenant_id = 'tn_b' returning 1") == ['1'],
       'S1-04: the LRS’s credentials do not follow an endpoint to another host')
    psql("delete from inst.lrs_configs where tenant_id = 'tn_b'")
    # phase-4 reviews S1-06, S1-R2-06: a person the school took out goes on the tenant's suppression list (keyed hashes only),
    # which every source's plan asks, until readmitted (g, B's guardian, ended by hand; s1 stays, an entry about another person)
    psql("insert into inst.external_ids (tenant_id, source_id, kind, external_id, internal_id, person_id, \"values\", state, label, updated_at) values ('tn_b', 'rsrc_b00001', 'person', 'sg', 'g', 'g', '{\"email\": \"G@Home.example.org\"}', 'active', 'G', 1), ('tn_b', 'rsrc_b00001', 'enrolment', 'c1|sg', 'en_x', 'g', '{}', 'active', 'G', 1), ('tn_b', 'rsrc_b00001', 'guardian', 'sg|s1', 'g|l', 'l', '{}', 'active', 'G', 1)", 'b')
    ok(psql("select inst.roster_suppress('tn_b', 'g', 5)", 'b') == ['0'], 'S1-06: nothing is suppressed while the membership is active')
    psql("update inst.memberships set status = 'ended' where tenant_id = 'tn_b' and person_id = 'g'")
    ok(psql("select inst.roster_suppress('tn_b', 'g', 5)", 't') == ['0'] and psql("select inst.roster_suppress_rows('tn_b', 'g', 5)", 'b', expect_error=True),
       'S1-06: a teacher suppresses nobody; the rows themselves are the definer functions\u2019 alone')
    ok(psql("select inst.roster_suppress('tn_b', 'g', 5)", 'b') == ['3']
       and psql("select string_agg(kind || ':' || state || ':' || external_id || ':' || internal_id || ':' || coalesce(person_id, '-') || ':' || \"values\"::text || ':' || label, ',' order by external_id) from inst.external_ids where tenant_id = 'tn_b'")
       == ["person:active:s1:l:l:{}:L"],
       'S1-06: the sources keep nothing of them; the person\u2019s enrolments and guardian links go')
    salt_b = (psql("select encode(salt, 'hex') from inst.roster_salts where tenant_id = 'tn_b'") or [''])[0]
    mac = lambda v: __import__('hmac').new(bytes.fromhex(salt_b or '00'), v.encode(), 'sha256').hexdigest()
    ok(sorted(psql("select key from inst.roster_suppressions where tenant_id = 'tn_b'")) == sorted([f"e:{mac('g@home.example.org')}", f"s:{mac('rsrc_b00001|sg')}"])
       and psql("select count(distinct subject) from inst.roster_suppressions where tenant_id = 'tn_b'") == ['1'],
       'S1-R2-06: the list keeps the HMAC of their address and of the source\u2019s id for them, one subject, nothing else')
    ok(psql("select count(*) from inst.roster_suppressions", 'b', expect_error=True) and psql("select count(*) from inst.roster_salts", 'b', expect_error=True)
       and psql("select has_table_privilege('noema_app', 'inst.roster_suppressions', 'select') or has_table_privilege('noema_app', 'inst.roster_salts', 'select')") == ['f'],
       'S1-R2-06: the list and the salt are the definer functions\u2019 alone')
    held = lambda who, src, people, at=6: psql(f"select inst.roster_held('tn_b', '{src}', '{people}'::jsonb, {at})", who)
    ok(held('t', 'rsrc_b00001', '[{"id": "sg"}]') == ['{}'] and held('b', 'rsrc_b00001', '[{"id": "sg"}, {"id": "s1"}]') == ['{sg}']
       and held('b', 'rsrc_b00001', '[{"id": "zz", "email": " g@HOME.example.org"}]') == ['{zz}'] and held('b', 'rsrc_b00001', '[{"id": "sg"}]', 5 + 181 * 86400000) == ['{}'],
       'S1-R2-06: a source\u2019s plan finds them by its id or by their address, as a manager, within their lifetime')
    ok(psql("select inst.roster_readmit('tn_b', 'rsrc_b00001', 'zz')", 't') == ['f'] and psql("select inst.roster_readmit('tn_b', 'rsrc_b00001', 'zz')", 'b') == ['t']
       and psql("select count(*) from inst.roster_suppressions where tenant_id = 'tn_b'") == ['0'], 'S1-06: a manager readmits them (by the id the plan held them under), a teacher does not')
    psql("update inst.memberships set status = 'active' where tenant_id = 'tn_b' and person_id = 'g'")
    psql("delete from inst.external_ids; delete from inst.roster_sources; delete from inst.sso_domains; delete from inst.sso_connections")

    # each person's calendar feed (049_calendar_feeds.sql, docs/adr/085): a person keeps their own feed only; a calendar app
    # (nobody) reaches a feed through inst.calendar_feed_use alone, while its person is an active member and the switch is on
    psql("insert into inst.memberships (tenant_id, person_id, roles) values ('tn_b', 'fl', '{learner}')", 'b')
    H = lambda c: c * 64
    feed_row = lambda fid, who, h: f"insert into inst.calendar_feeds (id, tenant_id, person_id, version, token_hash, kinds, created_at, updated_at) values ('{fid}', 'tn_b', '{who}', 1, '{h}', '{{lessons}}', 1, 1)"
    psql(feed_row('cf_rls0001', 'fl', H('a')), 'fl')
    ok(psql(feed_row('cf_rls0002', 'fl', H('b')), 't', expect_error=True) and psql(feed_row('cf_rls0003', 'a', H('c')), 'a', expect_error=True), 'nobody makes a feed in another’s name, nor in a tenant they are not a member of')
    ok(psql("select count(*) from inst.calendar_feeds", 't') == ['0'] and psql("select count(*) from inst.calendar_feeds", 'b') == ['0'] and psql("select count(*) from inst.calendar_feeds", 'fl') == ['1'], 'a feed is its person’s alone: not the teacher’s, not the owner’s')
    ok(psql("update inst.calendar_feeds set revoked_at = 2 returning 1", 'b') == [] and psql("delete from inst.calendar_feeds", 'fl', expect_error=True), 'the owner changes no feed; nobody deletes one (a disconnect revokes it)')
    ok(psql(feed_row('cf_rls0004', 'fl', H('d')).replace("'{lessons}'", "'{grades}'"), 'fl', expect_error=True), 'a feed holds the kinds there are')
    ok(psql(f"select inst.calendar_feed_use('{H('a')}', 10, 3600000) ->> 'id'", '') == ['cf_rls0001'] and psql(f"select inst.calendar_feed_use('{H('f')}', 10, 3600000) is null", '') == ['t'], 'nobody finds a live feed by its token’s hash, and nothing else')
    ok(psql("select last_read_at from inst.calendar_feeds", 'fl') == ['10'], 'the fetch is noted')
    psql("insert into inst.feature_switches (tenant_id, feature, enabled, set_by, set_at) values ('tn_b', 'calendar', false, 'b', 1)", 'b')
    ok(psql(f"select inst.calendar_feed_use('{H('a')}', 20, 3600000) is null", '') == ['t'], 'the switch `calendar` off: no feed answers')
    psql("delete from inst.feature_switches where feature = 'calendar'")
    psql("update inst.calendar_feeds set revoked_at = 30, updated_at = 30", 'fl')
    ok(psql(f"select inst.calendar_feed_use('{H('a')}', 40, 3600000) is null", '') == ['t'], 'a disconnected feed answers nothing')
    psql("delete from inst.calendar_feeds; delete from inst.memberships where person_id = 'fl'")

    # LTI 1.3 (056_lti.sql, docs/adr/092): a tenant's managers keep its platforms, deployments, links and launches, in their
    # own name; its staff read the platforms; a person reads their own launch; nobody yet finds an active platform by its
    # issuer and client id (inst.lti_platform_find) and nothing else
    lp = "insert into inst.lti_platforms (id, tenant_id, issuer, client_id, auth_login_url, auth_token_url, jwks_url, registered_by, status, revision, created_at, updated_at) values ('{id}', '{tn}', 'https://lms.b.test', '{c}', 'https://lms.b.test/auth', 'https://lms.b.test/token', 'https://lms.b.test/jwks', '{who}', 'active', 1, 1, 1)"
    ok(psql(lp.format(id='lp_rls00001', tn='tn_b', c='c1', who='t'), 't', expect_error=True), 'a teacher registers no learning platform')
    ok(psql(lp.format(id='lp_rls00001', tn='tn_b', c='c1', who='t'), 'b', expect_error=True), 'nobody registers one in another’s name')
    ok(psql(lp.format(id='lp_rls00009', tn='tn_b', c='c9', who='b').replace("'https://lms.b.test/jwks'", "'http://lms.b.test/jwks'"), 'b', expect_error=True), 'a platform’s endpoints are https')
    psql(lp.format(id='lp_rls00001', tn='tn_b', c='c1', who='b'), 'b')
    ok(psql(lp.format(id='lp_rls00002', tn='tn_a', c='c1', who='a'), 'a', expect_error=True), 'one platform per issuer and client id, across tenants')
    ok(psql("select count(*) from inst.lti_platforms", 't') == ['1'] and psql("select count(*) from inst.lti_platforms", 'l') == ['0'] and psql("select count(*) from inst.lti_platforms", 'a') == ['0'] and psql("select count(*) from inst.lti_platforms", '') == ['0'],
       'B’s staff read its platform; a learner, another tenant and nobody do not')
    ok(psql("insert into inst.lti_deployments (tenant_id, platform_id, deployment_id, created_at) values ('tn_b', 'lp_rls00001', 'dep-1', 1)", 't', expect_error=True), 'a teacher adds no deployment')
    psql("insert into inst.lti_deployments (tenant_id, platform_id, deployment_id, created_at) values ('tn_b', 'lp_rls00001', 'dep-1', 1)", 'b')
    ok(psql("select inst.lti_platform_find('https://lms.b.test', 'c1') -> 'platform' ->> 'id'", '') == ['lp_rls00001'] and psql("select inst.lti_platform_find('https://lms.b.test', 'c1') -> 'deployments' ->> 0", '') == ['dep-1'],
       'nobody yet finds the active platform by its issuer and client id, with its deployments')
    ok(psql("select inst.lti_platform_find('https://lms.b.test', null) -> 'platform' ->> 'id'", '') == ['lp_rls00001'] and psql("select inst.lti_platform_find('https://lms.b.test', 'c2') is null", '') == ['t'],
       'a login without a client id finds the issuer’s only platform; another client id none')
    ll_row = lambda lid, nonce, who: f"insert into inst.lti_launches (id, tenant_id, platform_id, nonce, person_id, facts, created_at, expires_at) values ('{lid}', 'tn_b', 'lp_rls00001', '{nonce}', '{who}', '{{}}', 1, 600001)"
    ok(psql(ll_row('ll_rls00001', 'nonce-rls-000000001', 'l'), 'l', expect_error=True), 'a person keeps no launch themselves (the launch acts as the platform’s manager)')
    psql(ll_row('ll_rls00001', 'nonce-rls-000000001', 'l'), 'b')
    ok(psql(ll_row('ll_rls00002', 'nonce-rls-000000001', 'l'), 'b', expect_error=True), 'a nonce is used once (a replay)')
    ok(psql("select count(*) from inst.lti_launches", 'l') == ['1'] and psql("select count(*) from inst.lti_launches", 't') == ['0'] and psql("select count(*) from inst.lti_launches", 'a') == ['0'],
       'a person reads their own launch; a teacher and another tenant do not')
    psql("insert into inst.lti_users (tenant_id, platform_id, sub, person_id, created_at, last_launch_at) values ('tn_b', 'lp_rls00001', 'u-1', 'l', 1, 1)", 'b')
    ok(psql("select count(*) from inst.lti_users", 'l') == ['1'] and psql("select count(*) from inst.lti_users", 'g') == ['0'] and psql("select count(*) from inst.lti_users", 'a') == ['0'], 'a person reads their own link; others outside the school do not')
    psql("insert into inst.feature_switches (tenant_id, feature, enabled, set_by, set_at) values ('tn_b', 'lti', false, 'b', 1)", 'b')
    ok(psql("select inst.lti_platform_find('https://lms.b.test', 'c1') is null", '') == ['t'], 'the switch `lti` off: no platform is found')
    psql("delete from inst.feature_switches where feature = 'lti'")
    psql("delete from inst.lti_users; delete from inst.lti_launches; delete from inst.lti_deployments; delete from inst.lti_platforms")

    # homework load and oral checks (050_workload.sql, docs/adr/086): every member of B reads the limits, a manager sets the
    # school's, a unit's admin only lowers its own (limit_raises, whoever writes); the other tenant sees and weighs nothing
    mk('ou_broot01', None, 'school'); mk('ou_byear01', 'ou_broot01', 'section'); mk('ou_bcls001', 'ou_byear01', 'class', cls="'cl_bclass1'")
    ll = "insert into inst.load_limits (tenant_id, unit_id, scope, minutes_per_day, set_by, set_at) values ('tn_b', '{u}', '{scope}', {m}, '{who}', 1)"
    ok(psql(ll.format(u='ou_byear01', scope='school', m=90, who='t'), 't', expect_error=True), 'a teacher sets no limit')
    psql(ll.format(u='ou_byear01', scope='school', m=90, who='b'), 'b')
    psql("insert into inst.unit_roles (id, tenant_id, unit_id, person_id, role, granted_by, granted_at) values ('ur_bs00009', 'tn_b', 'ou_bcls001', 's', 'admin', 'b', 1)", 'b')
    ok(psql(ll.format(u='ou_bcls001', scope='school', m=60, who='s'), 's', expect_error=True), 'a unit’s admin sets none of the school’s')
    ok(psql(ll.format(u='ou_bcls001', scope='unit', m=120, who='s'), 's', expect_error=True), 'nor one above the year’s (limit_raises)')
    ok(psql(ll.format(u='ou_bcls001', scope='unit', m=100, who='b'), 'b', expect_error=True), '… not even a manager: a unit only lowers (the database’s own rule)')
    psql(ll.format(u='ou_bcls001', scope='unit', m=45, who='s'), 's')
    ok(psql("select count(*) from inst.load_limits", 't') == ['2'] and psql("select count(*) from inst.load_limits", 'a') == ['0'], 'every member of B reads the limits; the other tenant none')
    ok(psql("select count(*) from inst.learner_load('tn_b', array['l'], 0, 9999999999999)", 'a') == ['0'] and psql("select count(*) from inst.learner_load('tn_b', array['l'], 0, 9999999999999)", 'g') == ['0'], 'nobody outside weighs a learner of B, nor a guardian through the load views')
    # phase-4 review S2-R2-11 (070): a wall time passed twice is its first passing whatever the shift, as laterOnCalendar
    ok(psql("select inst.local_days(1806677100000, 1, 'Australia/Lord_Howe')") == ['1806763500000'] and psql("select inst.local_days(1824856200000, 1, 'Europe/Athens')") == ['1824942600000'], 'a due time moved onto a repeated wall time is its first passing: Lord Howe’s 30 minutes and Athens’ hour (070, S2-R2-11)')
    # phase-4 review S2-R2-05 (070): an agent's message keeps what its approver reads while pending; its requester decides it
    psql("insert into inst.oversight_items (id, tenant_id, kind, operation, input_hash, requested_by, decider, copy) values ('ov_msg1', 'tn_b', 'approve', 'comm.send_message', repeat('b', 64), 't', 'requester', '{\"to\": \"g\", \"body\": \"Hello\"}')", 't')
    ok(psql("insert into inst.oversight_items (id, tenant_id, kind, operation, input_hash, requested_by, decider, copy) values ('ov_msg2', 'tn_b', 'review', 'x', repeat('b', 64), 't', 'requester', '{}')", 't', expect_error=True), 'what an approver reads is an approve item’s only (070)')
    ok(psql("select copy ->> 'body' from inst.oversight_items where id = 'ov_msg1'", 'a') == [], 'nobody outside reads what the approver reads')
    ok(psql("update inst.oversight_items set operation = 'other' where id = 'ov_msg1'", 't', expect_error=True), 'an item keeps what it is about (070)')
    psql("update inst.oversight_items set status = 'approved', decided_by = 't', decided_at = now() where id = 'ov_msg1'", 't')
    ok(psql("select status || ':' || coalesce(copy::text, 'gone') from inst.oversight_items where id = 'ov_msg1'", 't') == ['approved:gone'], 'the person the agent acted for approves their own agent’s message, and what was read goes with the decision (070, S2-R2-05)')
    psql("insert into inst.oversight_items (id, tenant_id, kind, operation, input_hash, requested_by) values ('ov_msg3', 'tn_b', 'approve', 'grade.lock_period', repeat('c', 64), 't')", 't')
    psql("update inst.oversight_items set status = 'approved', decided_by = 't', decided_at = now() where id = 'ov_msg3'", 't')
    ok(psql("select status from inst.oversight_items where id = 'ov_msg3'", 't') == ['pending'], '… any other item stays the managers’ to decide')
    ok(psql("select count(*) from inst.oral_checks", 'a') == ['0'] and psql("select count(*) from inst.load_overrides", 'a') == ['0'], 'the other tenant reads no oral check, no work published over a limit')
    psql("delete from inst.load_limits; delete from inst.unit_roles; delete from inst.org_unit_paths; delete from inst.org_units")

    # credentials (066_credentials.sql, docs/adr/104, 105): a credential never changes but for its revocation, once; the
    # app's role reaches no other column; nobody learns of a tenant's lists or offers but through the functions
    psql("insert into inst.credentials (id, tenant_id, person_id, holder_name, kind, achievement, language, formats, status_list, status_index, valid_from, vc, jwt, kid, issued_by, issued_at) values ('cr_rlscred000000001', 'tn_b', 'tl', 'L', 'certificate', '{\"name\": \"C\"}', 'en', '{ob3}', 1, 4, 1, '{}', 'x', 'k1', 'b', 1)")
    ok(psql("update inst.credentials set vc = '{\"forged\": true}' where id = 'cr_rlscred000000001' returning 1", 'b', expect_error=True), "the app's role cannot change a credential's document")
    ok(psql("update inst.credentials set revoked_at = 2, revoked_by = 'b', revoke_reason = 'other' where id = 'cr_rlscred000000001' and revoked_at is null returning 1", 'b') == ['1'], 'the office revokes a credential')
    ok(psql("update inst.credentials set revoked_at = 3, revoked_by = 'b', revoke_reason = 'misconduct' where id = 'cr_rlscred000000001' returning 1", 'b', expect_error=True), 'a revocation is never changed or undone')
    ok(psql("select inst.cred_revoked('tn_b', 1)", 'zz') == ['{4}'] and psql("select coalesce(inst.cred_revoked('tn_b', 2)::text, 'null')", 'zz') == ['null'], 'a stranger reads the revoked places of a list, nothing else')
    ok(psql("select inst.cred_public('cr_rlscred000000001') ->> 'revokeReason'", 'zz') == ['other'] and psql("select count(*) from inst.credentials", 'zz') == ['0'], 'a stranger checks a code but reads no credential')
    ok(psql("insert into inst.credentials (id, tenant_id, person_id, holder_name, kind, achievement, language, formats, status_list, status_index, valid_from, vc, jwt, kid, issued_by, issued_at) values ('cr_rlscred000000002', 'tn_b', 'tl', 'L', 'certificate', '{}', 'en', '{ob3}', 1, 4, 1, '{}', 'x', 'k1', 'b', 1)", 'b', expect_error=True), 'a place in a status list is never given twice')
    psql("delete from inst.credentials")
    # review 2 S1-R2-12: an issue that holds a place to the end of its transaction (a sweep signing and printing a page)
    # keeps no other issue of the institution waiting: another takes a place at once, never the same one
    pre = "set role noema_app; select set_config('noema.person', 'b', false) \\g /dev/null\n"
    held = subprocess.Popen(['psql', '-h', '/tmp', '-p', PORT, '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-At', '-q'],
                            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    held.stdin.write(pre + "begin; select inst.cred_take_place('tn_b', 8); select pg_sleep(4); commit;\n"); held.stdin.flush()
    import time; time.sleep(1)
    t0 = time.time()
    other = psql("set statement_timeout = 2000; select inst.cred_take_place('tn_b', 8)", 'b')
    waited = time.time() - t0
    first = held.communicate(timeout=30)[0].strip().splitlines()
    ok(waited < 2 and other and first and json.loads(other[0]) != json.loads(first[0]), f'S1-R2-12: a second issue takes its place without waiting for the first ({waited:.2f} s), and another place')
    ok(psql("select inst.cred_take_place('tn_b', 8)", 'zz', expect_error=True), 'only a member takes a place')

    # the TenancyStore contract over the same database, as noema_app
    env = dict(os.environ, NOEMA_TEST_DATABASE_URL=f'postgres://noema_app@127.0.0.1:{PORT}/postgres', NOEMA_TEST_ADMIN_URL=f'postgres://postgres@127.0.0.1:{PORT}/postgres')
    r = subprocess.run(['node', '--test', '--experimental-strip-types', '--no-warnings', os.path.join(ROOT, 'src/adapters/postgres/tenancy.test.ts')], cwd=ROOT, env=env, capture_output=True, text=True)
    passed = re.search(r'^# pass (\d+)', r.stdout, re.M); failed = re.search(r'^# fail (\d+)', r.stdout, re.M)
    stores = ', '.join(dict.fromkeys(re.findall(r'^\s*# Subtest: (.+?) contracts?: postgres$', r.stdout, re.M))) or 'TenancyStore'
    ok(r.returncode == 0 and passed and int(passed.group(1)) >= 39 and failed and failed.group(1) == '0',
       f'the {stores} contracts pass on PostgreSQL as noema_app ({passed.group(1) if passed else "?"} tests)' + ('' if r.returncode == 0 else '\n' + r.stdout[-3000:] + r.stderr[-2000:]))
    # the line names the stores that ran, read from the run itself, so it keeps in step (phase-3 review S1-22)
    ran = list(dict.fromkeys(re.findall(r'^\s*# Subtest: (.+?) contracts?: postgres$', r.stdout, re.M)))
    called = len(re.findall(r"^\s+\w+Contract\('postgres'", open(os.path.join(ROOT, 'src/adapters/postgres/tenancy.test.ts'), encoding='utf-8').read(), re.M))
    ok(len(ran) >= called and 'LessonPlanStore' in ran and 'PedagogyPolicyStore and PredictionStore' in ran, f'S1-22: every contract the file calls ran ({len(ran)} of {called}: {", ".join(ran)})')
    # U1-PROG (docs/adr/093): the gate over the bus, and eight learners at once for a section's last seat on PostgreSQL. The
    # gates' PostgreSQL races run here, in CI (image.yml's verify, the e2e shard): each gate says so (phase-5 review 2 S1-R2-13)
    r = subprocess.run(['node', '--experimental-strip-types', '--no-warnings', os.path.join(ROOT, 'tests/enrol_window.js')], cwd=ROOT, env=env, capture_output=True, text=True, timeout=180)
    ok(r.returncode == 0 and 'postgres race: ran' in r.stdout and re.search(r'^enrol_window: \d+ passed, 0 failed$', r.stdout, re.M), 'U1-PROG: the last seat of a section goes to exactly one learner on PostgreSQL (tests/enrol_window.js)' + ('' if r.returncode == 0 else '\n' + r.stdout[-3000:] + r.stderr[-2000:]))
    # phase-5 review S1-03, S1-23: a lecture hall's first launches into a new course at once, on PostgreSQL (tests/lti_conformance.js)
    r = subprocess.run(['node', '--experimental-strip-types', '--no-warnings', os.path.join(ROOT, 'tests/lti_conformance.js')], cwd=ROOT, env=env, capture_output=True, text=True, timeout=300)
    ok(r.returncode == 0 and 'postgres race: ran' in r.stdout and re.search(r'^lti_conformance: \d+ passed, 0 failed$', r.stdout, re.M), 'U1-LTI: concurrent first launches make one class and enrol each learner once on PostgreSQL (tests/lti_conformance.js)' + ('' if r.returncode == 0 else '\n' + r.stdout[-3000:] + r.stderr[-2000:]))
    # phase-3 review S1-01: more calls that read the catalogue at a time than the pool has connections all finish
    r = subprocess.run(['node', '--test', '--experimental-strip-types', '--no-warnings', os.path.join(ROOT, 'src/composition/pool.test.ts')], cwd=ROOT, env=env, capture_output=True, text=True, timeout=120)
    ok(r.returncode == 0 and re.search(r'^# fail 0', r.stdout, re.M) and not re.search(r'^# pass 0', r.stdout, re.M), 'S1-01: eight concurrent plan checks and policy reads over a pool of two connections all finish (no catalogue transaction inside a tenancy one)' + ('' if r.returncode == 0 else '\n' + r.stdout[-3000:] + r.stderr[-2000:]))
    # phase-4 review S1-18: the records' key ring is rotated: every value an old key sealed is sealed again with the first
    r = subprocess.run(['node', '--test', '--experimental-strip-types', '--no-warnings', os.path.join(ROOT, 'src/adapters/postgres/record-reseal.test.ts')], cwd=ROOT, env=env, capture_output=True, text=True, timeout=120)
    ok(r.returncode == 0 and re.search(r'^# fail 0', r.stdout, re.M) and not re.search(r'^# pass 0', r.stdout, re.M) and re.search(r'^# skipped 0', r.stdout, re.M), 'S1-18: the records\u2019 key ring is rotated on PostgreSQL (src/adapters/postgres/record-reseal.test.ts)' + ('' if r.returncode == 0 else '\n' + r.stdout[-3000:] + r.stderr[-2000:]))
    # the outbox's events are stored as objects, not JSON strings (071_json_params.sql, the rollback alerts of 2026-12-28)
    r = subprocess.run(['node', '--test', '--experimental-strip-types', '--no-warnings', os.path.join(ROOT, 'src/adapters/postgres/json-params.test.ts')], cwd=ROOT, env=env, capture_output=True, text=True, timeout=120)
    ok(r.returncode == 0 and re.search(r'^# fail 0', r.stdout, re.M) and re.search(r'^# skipped 0', r.stdout, re.M), 'JSON parameters are stored once encoded on PostgreSQL (src/adapters/postgres/json-params.test.ts)' + ('' if r.returncode == 0 else '\n' + r.stdout[-3000:] + r.stderr[-2000:]))
    # S2-25: once the cluster has noema_worker, the worker-only functions are its own; the API's role cannot call them
    psql("create role noema_worker login")
    # the files that follow 027 run again in their order (a later file redefines what an earlier one made), then 090
    for f in ('028_iam.sql', '029_features.sql', '030_review_fixes.sql', '031_platform_r2.sql'): psql(sql(f))
    # S1R2-13: each guard of an AI draft is defined once, in the file that made it: re-running 018 or 033 alone keeps the
    # final version (the maker's own review item), as running 038 again does
    for f in ('018_ai_draft.sql', '033_lesson_plans.sql', '038_phase3_r1.sql'):
        psql(sql(f))
        ok(psql("select count(*) from pg_proc where proname in ('lesson_plan_ai_settle', 'assignment_ai_draft_settle', 'oversight_rejects_plan') and prosrc like '%requested_by%'") == ['3']
           and psql("select count(*) from pg_proc where proname = 'ai_review_rejected'") == ['1'], f'S1R2-13: after re-running {f} alone, the guards of an AI draft are the final ones')
    def as_role(role, q, expect_error=False):
        return psql(f"set role {role};\n{q}", None, expect_error)
    ok(as_role('noema_app', "select count(*) from inst.claim_webhooks(1, 1)", True) and as_role('noema_app', "select inst.retention_sweep(1)", True), 'S2-25: the API’s role cannot call the worker’s functions')
    ok(as_role('noema_worker', "select count(*) from inst.claim_webhooks(1, 1)") == ['0'] and as_role('noema_worker', "select count(*) from inst.claim_deliveries(1, 1)") == ['0'], 'S2-25: the worker’s role can')
    ok(as_role('noema_worker', "select count(*) from inst.outbox") is not None, 'and it reads the outbox as noema_app does (a member of it)')
    # S1-09: the anchors are reached only through their functions; a person may neither list nor write them
    ok(psql("select count(*) from inst.audit_anchors", 'a', expect_error=True), 'S1-09: nobody reads the anchors table directly')
    ok(psql("select count(*) from inst.audit_unanchored(10)", 'a', expect_error=True) and as_role('noema_app', "select inst.audit_anchor_put('tn_a', 1, repeat('a', 64), 1, repeat('b', 64))", True), 'S1-09: a person, and the API’s role, cannot sign an anchor')
    ok(as_role('noema_worker', "select count(*) from inst.audit_unanchored(10)") is not None, 'S1-09: the worker lists the heads to anchor')

    # ── phase-2 review, round 2 (031_platform_r2.sql) ──
    # R2-S1-08: an older file run again alone gives the API's role a worker's function back; 090 (always last) takes it away
    psql(sql('006_retention.sql'))
    ok(as_role('noema_app', "select inst.retention_sweep(1)") is not None, 'R2-S1-08: (re-running 006 alone grants it to the API’s role again)')
    psql(sql('090_policies.sql'))
    ok(as_role('noema_app', "select inst.retention_sweep(1)", True) and as_role('noema_app', "select inst.retention_sweep_batch(1, 10, null)", True)
       and as_role('noema_worker', "select inst.retention_sweep_batch(1, 10, null) is not null") == ['t'], 'R2-S1-08: 090 always takes the worker’s functions back from the API’s role')
    ok(as_role('noema_app', "select count(*) from inst.lti_score_claim(1, 1, 1, null)", True) and as_role('noema_worker', "select count(*) from inst.lti_score_claim(1, 1, 1, null)") == ['0'],
       'U1-LTI: the worker alone claims the scores due for learning platforms')
    # R2-S1-01: the platform's service founds a school for the person it names, and is never its member
    psql("insert into inst.tenants (id, kind, name, country, max_members, structure, created_by) values ('tn_svc001', 'school', 'S', 'GR', 3000, 'units', 'service:proj')", 'service:proj')
    ok(psql("select inst.found_tenant_owner('tn_svc001', 'service:other', 1)", 'service:proj') == ['f'], 'R2-S1-01: the service names a person, never a service')
    ok(psql("select inst.found_tenant_owner('tn_svc001', 'head', 1)", 'mallory') == ['f'], 'R2-S1-01: only the service that created it')
    ok(psql("select inst.found_tenant_owner('tn_svc001', 'head', 1)", 'service:proj') == ['t'], 'R2-S1-01: the service founds it for its head')
    ok(psql("select inst.found_tenant_owner('tn_svc001', 'head2', 1)", 'service:proj') == ['f'], 'R2-S1-01: only the first membership')
    ok(psql("select person_id || ':' || array_to_string(roles, ',') from inst.memberships where tenant_id = 'tn_svc001'") == ['head:owner,admin'], 'R2-S1-01: the person is its only owner')
    psql("select count(*) from inst.audit_append('tn_svc001', 'org.create_tenant', 'tn_svc001', 'ok', '{}', null, 5)", 'service:proj')
    ok(psql("select actor_id || ':' || actor_kind from inst.audit_log where tenant_id = 'tn_svc001'") == ['service:proj:service'], 'R2-S1-12: the service’s act is recorded as a service’s')
    # R2-S1-02: two owners who demote each other at the same time: the second waits for the first and is refused
    psql("insert into inst.tenants (id, kind, name, country, max_members, structure, created_by) values ('tn_race01', 'tutor', 'R', 'GR', 30, 'single', 'o1')")
    psql("insert into inst.memberships (tenant_id, person_id, roles) values ('tn_race01', 'o1', '{owner,admin}'), ('tn_race01', 'o2', '{owner,admin}')")
    def session(me, other, pause):
        q = (f"set role noema_app;\nbegin;\nselect set_config('noema.person', '{me}', true) \\g /dev/null\n"
             f"update inst.memberships set roles = '{{admin}}' where tenant_id = 'tn_race01' and person_id = '{other}';\n"
             f"select pg_sleep({pause}) \\g /dev/null\ncommit;\n")
        return subprocess.Popen(['psql', '-h', '/tmp', '-p', PORT, '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-At', '-q'],
                                stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True), q
    import time
    p1, q1 = session('o1', 'o2', 1.5); p1.stdin.write(q1); p1.stdin.flush()
    time.sleep(0.5)
    p2, q2 = session('o2', 'o1', 0); p2.stdin.write(q2); p2.stdin.flush()
    out1 = p1.communicate(); out2 = p2.communicate()
    owners = psql("select count(*) from inst.memberships where tenant_id = 'tn_race01' and status = 'active' and 'owner' = any (roles)")
    ok(owners == ['1'] and p1.returncode == 0 and p2.returncode != 0 and 'last owner' in out2[1], 'R2-S1-02: the race leaves one owner (the second demotion is refused: last_owner)' + ('' if owners == ['1'] else f' {owners} {out1} {out2}'))
    ok(psql("update inst.memberships set status = 'ended' where tenant_id = 'tn_race01' and person_id = 'o1'", expect_error=True), 'R2-S1-02: the last owner is never ended either')
    # R2-S1-03: removing a member ends their enrolments and share contracts with the membership
    psql("insert into inst.memberships (tenant_id, person_id, roles) values ('tn_race01', 'lx', '{learner}')")
    psql("insert into inst.invitations (id, tenant_id, code, role, max_uses, created_by, created_at) values ('iv_race001', 'tn_race01', 'RACEXE23', 'learner', 5, 'o1', 1)")
    psql("insert into inst.enrolments (id, tenant_id, person_id, invitation_id, role, class_id, from_ms) values ('en_race001', 'tn_race01', 'lx', 'iv_race001', 'learner', null, 1)")
    ok(psql("select inst.end_membership('tn_race01', 'lx', 50)", 'lx') == ['f'], 'R2-S1-03: only a manager ends a membership')
    ok(psql("select inst.end_membership('tn_race01', 'lx', 50)", 'o1') == ['t'], 'R2-S1-03: a manager ends it')
    ok(psql("select status from inst.memberships where tenant_id = 'tn_race01' and person_id = 'lx'") == ['ended'] and psql("select until_ms from inst.enrolments where id = 'en_race001'") == ['50'], 'R2-S1-03: and the enrolment ends with it')
    # R2-S1-04: an anchor is never changed or removed while its tenant exists
    psql("insert into inst.audit_anchors (tenant_id, seq, hash, at_ms, mac) values ('tn_race01', 1, repeat('a', 64), 1, repeat('b', 64))")
    ok(psql("delete from inst.audit_anchors where tenant_id = 'tn_race01'", expect_error=True) and psql("update inst.audit_anchors set mac = repeat('c', 64)", expect_error=True), 'R2-S1-04: not even the database’s owner deletes or changes an anchor (short of dropping the trigger)')
    ok(psql("select seq from inst.audit_heads where tenant_id = 'tn_svc001'") == ['1'], 'R2-S1-14: the chain’s head is kept as it grows')
    # R2-S1-05: the sweep's bound is the same for every row, so the index drives it
    plan = '\n'.join(psql("set enable_seqscan = off; explain select x.ctid from inst.notifications x where x.created_at < inst.retention_floor(9999999999999, 'notifications', 180)"))
    ok('Index' in plan and 'Seq Scan' not in plan, 'R2-S1-05: the notifications’ old rows are found through their index')
    psql("insert into inst.security_events (tenant_id, actor_id, action, hour_ms) values ('tn_race01', 'x', 'a', 0)")
    swept = json.loads(''.join(as_role('noema_worker', "select inst.retention_sweep_batch(9999999999999, 1000, array['security_events'])")))
    ok(swept.get('security_events', 0) >= 1 and psql("select count(*) from inst.security_events where tenant_id = 'tn_race01'") == ['0'], f'R2-S1-06: the outsiders’ refusals are swept after 90 days {swept}')
    # phase-4 review S1-08: phase 4's personal data has its periods; an announcement sent long ago goes, a scheduled one stays
    an = "insert into inst.announcements (id, tenant_id, scope, audience, title, body, status, send_at, published_at, created_by, created_at, updated_by, updated_at) values ('{id}', 'tn_race01', 'school', array['staff'], 'T', 'B', '{st}', 1, {pub}, 'x', 1, 'x', 1)"
    psql(an.format(id='an_swept01', st='published', pub='1')); psql(an.format(id='an_kept001', st='scheduled', pub='null'))
    # S1-R2-08: a conversation whose last message is past the period goes with its reads; a live one stays
    cv = "insert into inst.conversations (id, tenant_id, party_a, party_b, created_by, created_at, last_message_at) values ('{id}', 'tn_race01', 'pa', 'pb', 'pa', 1, {at})"
    psql(cv.format(id='cn_swept001', at='1')); psql(cv.format(id='cn_kept0001', at='(extract(epoch from now()) * 1000)::bigint').replace("'pa', 'pb'", "'pa', 'pc'"))
    psql("insert into inst.conversation_reads (conversation_id, tenant_id, person_id, read_at) values ('cn_swept001', 'tn_race01', 'pa', 1)")
    new_cats = ['applications', 'roster_runs', 'messages', 'attendance', 'live_answers', 'office_bookings', 'ended_cards', 'sign_in_clients', 'roster_suppressions']
    swept = json.loads(''.join(as_role('noema_worker', "select inst.retention_sweep_batch(9999999999999, 1000, array[" + ', '.join(f"'{c}'" for c in new_cats) + "])")))
    ok(sorted(swept) == sorted(new_cats) and swept['messages'] >= 1 and psql("select string_agg(id, ',') from inst.announcements where tenant_id = 'tn_race01'") == ['an_kept001'],
       f'S1-08: each of phase 4\u2019s categories is swept, by its own key; what still waits stays {swept}')
    ok(psql("select string_agg(id, ',') from inst.conversations where tenant_id = 'tn_race01'") == ['cn_kept0001'] and psql("select count(*) from inst.conversation_reads where tenant_id = 'tn_race01'") == ['0'],
       'S1-R2-08: a conversation goes once its last message is past the period, with its reads; a live one stays')
    psql("delete from inst.conversations where tenant_id = 'tn_race01'")
    for q in ("inst.attendance_records x where x.lesson_at < 5", "inst.absence_excuses x where x.to_at < 5", "inst.live_answers x where x.answered_at < 5",
              "inst.office_bookings x where x.ends_at < 5", "inst.conversation_messages x where x.created_at < 5", "inst.conversations x where x.last_message_at < 5",
              "inst.announcements x where x.status in ('published', 'cancelled', 'failed') and x.updated_at < 5", "inst.roster_runs x where x.created_at < 5",
              "inst.external_ids x where x.state = 'removed' and x.updated_at < 5",
              "inst.applications x where x.status in ('declined', 'lapsed') and coalesce(x.decided_at, x.updated_at) < 5"):
        plan = '\n'.join(psql(f"set enable_seqscan = off; explain select x.ctid from {q}"))
        ok('Index' in plan and 'Seq Scan' not in plan, f'S1-R2-08: the sweep finds its rows through an index: {q}')
    legacy = json.loads(''.join(psql("select inst.retention_sweep(1, 10)")))
    ok(all(c in legacy for c in new_cats), 'S1-08: … and by 006\u2019s sweep as well')
    psql("delete from inst.announcements where tenant_id = 'tn_race01'")
    # phase-4 review S1-19: one client's counts of wrong tries are the sign-in function's alone, never the API's to read
    ok(psql("select count(*) from inst.child_sign_in_clients", 'b', expect_error=True) and psql("select has_table_privilege('noema_app', 'inst.child_sign_in_clients', 'select') or has_table_privilege('noema_app', 'inst.child_sign_in_clients', 'delete')") == ['f'],
       'S1-19: the API role neither reads nor deletes the clients\u2019 counts of a child\u2019s sign-in')
    # comm.get_push_state: whether a device's endpoint pushes, and for whom
    psql("insert into inst.push_subscriptions (endpoint, person_id, p256dh, auth, created_at) values ('https://push.example/1', 'pa', 'B' || repeat('A', 86), repeat('a', 22), 1)")
    ok(psql("select subscribed || ':' || mine from inst.push_state('https://push.example/1')", 'pa') == ['true:true'] and psql("select subscribed || ':' || mine from inst.push_state('https://push.example/1')", 'pb') == ['true:false'], 'comm.get_push_state: the device pushes, for its own account only')

    # ── the upgrades: from the newest release, and from main as it is now (phase-3 review S1R3-01; phase-5 review 2 S1-R2-01;
    # docs/adr/014 §Migrations) ──
    # The migrate Job runs every file on every deploy (docs/adr/014 §Migrations), and production runs the newest release while
    # staging runs main: a database built from either one's files, holding rows, then every one of today's files in their
    # order and 090 last, must have exactly the schema of a fresh build from today's files. Main's files catch a change made
    # in place to a file main already ran (a column added inside a `create table if not exists`), which a release older
    # than that file cannot. Main is: a pull request's base branch on GitHub (its checkout is the merge into it); else the
    # merge base with origin/main; on main itself the commit before (its first parent, what staging had). A shallow CI
    # checkout has neither: what is needed is fetched (depth 1). On a CI runner both checks must run; elsewhere one skips
    # itself when its commit cannot be had.
    SQLDIR = 'cloud/sql/institutions'
    ok(sorted(dict.fromkeys(('001_platform.sql',) + FILES)) == sorted(f for f in os.listdir(os.path.join(ROOT, SQLDIR)) if f.endswith('.sql')), 'every file of cloud/sql/institutions is in the fresh build')
    def git(*a):
        r = subprocess.run(['git', '-C', ROOT, *a], capture_output=True, text=True, timeout=120)
        return r.stdout.strip() if r.returncode == 0 else None
    def have(rev):
        return git('cat-file', '-e', f'{rev}^{{commit}}') is not None
    def version(tag): return tuple(int(x) for x in re.findall(r'\d+', tag))
    tags = [t for t in (git('tag', '--list', 'v*') or '').split() if re.fullmatch(r'v\d+\.\d+\.\d+', t)]
    remote = git('ls-remote', '--tags', '--refs', 'origin', 'v*') or ''
    tags += [m for m in re.findall(r'refs/tags/(v\d+\.\d+\.\d+)$', remote, re.M) if m not in tags]
    release = max(tags, key=version) if tags else None
    if release and not have(release):
        git('fetch', '--depth=1', '--no-tags', 'origin', f'refs/tags/{release}:refs/tags/{release}')
    def main_base():
        base = os.environ.get('GITHUB_BASE_REF')
        if base:
            git('fetch', '--depth=1', '--no-tags', 'origin', f'refs/heads/{base}:refs/remotes/origin/{base}')
            return git('rev-parse', '--verify', '-q', f'origin/{base}^{{commit}}')
        head = git('rev-parse', 'HEAD')
        if git('rev-parse', '--verify', '-q', 'origin/main^{commit}') is None:
            git('fetch', '--depth=1', '--no-tags', 'origin', 'refs/heads/main:refs/remotes/origin/main')
        mb = git('merge-base', 'HEAD', 'origin/main')
        if mb and mb != head: return mb
        parent = re.search(r'^parent ([0-9a-f]{40})$', git('cat-file', '-p', 'HEAD') or '', re.M)
        if not parent: return None
        if not have(parent.group(1)): git('fetch', '--depth=1', '--no-tags', 'origin', parent.group(1))
        return parent.group(1) if have(parent.group(1)) else None
    main = main_base()
    bases = []
    for label, rev in ((f'the newest release {release or "(none found)"}', release), (f'main ({(main or "not found")[:12]})', main)):
        files = sorted((git('ls-tree', '--name-only', f'{rev}:{SQLDIR}') or '').split()) if rev else []
        if files: bases.append((label, rev, files))
        else: ok(os.environ.get('CI') != 'true', f'S1R3-01, S1-R2-01: the upgrade check from {label} needs its commit; skipped')
    def build(db, files, read):
        psql(f'create database {db}')
        platform = re.sub(r'(?m)^create extension if not exists pgmq;$', '-- (pgmq: not needed for these tables)', read('001_platform.sql'))
        psql(platform, db=db)
        psql("grant usage on schema inst to noema_app; grant select, insert, update on inst.outbox to noema_app; grant usage on sequence inst.outbox_seq_seq to noema_app;", db=db)
        for f in files: psql(read(f), db=db)
    rest = lambda names: [f for f in sorted(names) if f not in ('001_platform.sql', '090_policies.sql')] + ['090_policies.sql']
    if bases: build('noema_fresh', rest(('001_platform.sql',) + FILES), sql)
    # the schema of inst: every function's definition and rights, trigger, relation (kind, row-level security, rights),
    # column (type, null, default, rights), index, constraint and policy
    schema = """
      with ns as (select 'inst'::regnamespace as oid),
           rel as (select c.* from pg_class c, ns where c.relnamespace = ns.oid),
           acl as (select a.x, string_agg(a.i::text, ',' order by a.i::text) as s from (select c.oid as x, unnest(c.relacl) as i from rel c) a group by a.x)
      select 'function ' || p.oid::regprocedure::text || ' ' || md5(pg_get_functiondef(p.oid)) || ' '
             || coalesce((select string_agg(i::text, ',' order by i::text) from unnest(p.proacl) i), '-')
        from pg_proc p, ns where p.pronamespace = ns.oid and p.prokind in ('f', 'p')
      union all select 'trigger ' || t.tgrelid::regclass::text || ' ' || t.tgname || ' ' || pg_get_triggerdef(t.oid)
        from pg_trigger t join rel c on c.oid = t.tgrelid where not t.tgisinternal
      union all select 'relation ' || c.relname || ' ' || c.relkind::text || ' rls=' || c.relrowsecurity::text || '/' || c.relforcerowsecurity::text
             || ' ' || coalesce((select s from acl where acl.x = c.oid), '-') from rel c where c.relkind in ('r', 'p', 'v', 'm', 'S')
      union all select 'column ' || c.relname || '.' || a.attname || ' ' || format_type(a.atttypid, a.atttypmod) || ' ' || a.attnotnull::text
             || ' ' || coalesce(pg_get_expr(d.adbin, d.adrelid), '-') || ' ' || coalesce((select string_agg(i::text, ',' order by i::text) from unnest(a.attacl) i), '-')
        from rel c join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
        left join pg_attrdef d on d.adrelid = c.oid and d.adnum = a.attnum where c.relkind in ('r', 'p', 'v')
      union all select 'index ' || pg_get_indexdef(i.indexrelid) from pg_index i join rel c on c.oid = i.indrelid
      union all select 'constraint ' || o.conrelid::regclass::text || ' ' || o.conname || ' ' || pg_get_constraintdef(o.oid) || ' ' || o.convalidated::text
        from pg_constraint o, ns where o.connamespace = ns.oid
      union all select 'policy ' || tablename || ' ' || policyname || ' ' || permissive::text || ' ' || roles::text || ' ' || cmd::text || ' '
             || coalesce(qual, '-') || ' ' || coalesce(with_check, '-') from pg_policies where schemaname = 'inst'
      union all select 'schema ' || coalesce((select string_agg(i::text, ',' order by i::text) from unnest(n.nspacl) i), '-') from pg_namespace n, ns where n.oid = ns.oid
      order by 1"""
    fresh = psql(schema, db='noema_fresh') if bases else []
    for k, (label, rev, files) in enumerate(bases):
        db = f'noema_upgraded{k}'
        build(db, rest(files), lambda f, rev=rev: git('show', f'{rev}:{SQLDIR}/{f}'))
        U = lambda q, who=None, err=False, db=db: psql(q, who, err, db=db)
        # rows the old files' tables already hold, as a deployed database has: two transcripts issued before they had
        # places in the status list (S1-R2-01: the upgrade gives each a place of its own)
        # (only where the old files have transcripts without their places: a base that has them already, such as main, has
        # nothing of the kind to upgrade)
        seeded = U("select to_regclass('inst.transcripts') is not null and not exists (select 1 from information_schema.columns "
                   "where table_schema = 'inst' and table_name = 'transcripts' and column_name = 'status_list')") == ['t']
        if seeded:
            U("insert into inst.tenants (id, kind, name, country, max_members, structure, created_by) values ('tn_old', 'university', 'O', 'GR', 100, 'single', 'ob')")
            U("insert into inst.programmes (id, tenant_id, code, name, ects, max_term_ects, updated_by, updated_at) values ('pg_old001', 'tn_old', 'P', 'P', 240, 30, 'ob', 1)")
            for i in (1, 2):
                U(f"insert into inst.transcripts (id, tenant_id, person_id, programme_id, snapshot, digest, sig_alg, sig_kid, sig_value, pdf_digest, issued_by, issued_at) "
                  f"values ('tr_old00{i}', 'tn_old', 'ol{i}', 'pg_old001', '{{}}', repeat('a', 64), 'EdDSA', 'k1', 'sig', repeat('b', 64), 'ob', {i})")
        newer = rest(FILES)
        failed = None
        for f in newer:
            try: U(sql(f))
            except RuntimeError as x: failed = f'{f}: ' + next((l for l in str(x).splitlines() if 'ERROR' in l), str(x)[-300:])[:300]; break
        ok(failed is None, f'S1-R2-01: today’s files run on a database built from {label}' + (f'\n      {failed}' if failed else ''))
        if failed: continue
        upgraded = psql(schema, db=db)
        only_fresh = [l for l in fresh if l not in set(upgraded)]; only_up = [l for l in upgraded if l not in set(fresh)]
        ok(len(fresh) > 1000 and not only_fresh and not only_up,
           f'S1R3-01, S1-R2-01: a database built from {label} ({len(files)} files), then all {len(newer)} of today’s files in order, has the schema of a fresh build ({len(fresh)} functions, triggers, relations, columns, indexes, constraints, policies, rights)'
           + ''.join(f'\n      only fresh:    {l[:220]}' for l in only_fresh[:30]) + ''.join(f'\n      only upgraded: {l[:220]}' for l in only_up[:30]))
        if seeded:
            places = U("select count(distinct (status_list, status_index)) || ':' || count(*) filter (where status_list = 1 and status_index between 0 and 131071 and revoked_at is null and revoke_note = '') from inst.transcripts where tenant_id = 'tn_old'")
            ok(places == ['2:2'], f'S1-R2-01: the transcripts issued before the upgrade each have a place of their own in the status list, and are not revoked {places}')
        # and an erasure runs to its end on it (S1R3-01: v2.0.0's erase_step wrote to inst.tdev_switches, which 039 drops)
        U("insert into inst.tenants (id, kind, name, country, max_members, structure, created_by) values ('tn_up', 'school', 'U', 'GR', 3000, 'units', 'ub')", 'ub')
        U("insert into inst.memberships (tenant_id, person_id, roles) values ('tn_up', 'ub', '{owner,admin}')", 'ub')
        U("insert into inst.memberships (tenant_id, person_id, roles) values ('tn_up', 'ut', '{teacher}')", 'ub')
        U("insert into inst.feature_switches (tenant_id, feature, enabled, set_by, set_at) values ('tn_up', 'plan', true, 'ub', 1)", 'ub')
        U("insert into inst.erasure_requests (id, tenant_id, subject_id, requested_by, created_at) values ('er_up', 'tn_up', 'ut', 'ut', 1)", 'ut')
        try: receipts = {c: U(f"select inst.erase_step('er_up', '{c}', 5)", 'ut') for c in ('identity', 'consent', 'oversight', 'platform', 'audit', 'enrolment')}
        except RuntimeError as x: receipts = {'enrolment': [], 'error': [str(x)]}
        ok(receipts.get('enrolment') and all(v and v[0] for v in receipts.values()) and U("select inst.erasure_finish('er_up', 6)", 'ut') == ['t']
           and U("select status from inst.erasure_requests where id = 'er_up'", 'ub') == ['done'] and 'feature_switches_set_by' in receipts['enrolment'][0],
           f'S1R3-01: on the database upgraded from {label} a person’s erasure runs every step and finishes {receipts.get("error") or receipts.get("enrolment")}')
finally:
    subprocess.run(as_pg + [f'{BIN}/pg_ctl', '-D', data, 'stop', '-m', 'fast'], capture_output=True)
    shutil.rmtree(data, ignore_errors=True)
print('ALL PASSED' if not fails else f'{fails} FAILED'); sys.exit(1 if fails else 0)
