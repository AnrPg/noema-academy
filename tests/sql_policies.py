#!/usr/bin/env python3
"""Runs cloud/supabase.sql on a throw-away PostgreSQL with Supabase-like stubs (roles anon/authenticated,
auth.uid(), auth.jwt(), storage.objects) and checks every row-level-security rule as different users.
Needs a local PostgreSQL (server binaries). Usage: python3 tests/sql_policies.py"""
import os, sys, subprocess, tempfile, shutil, glob, uuid, json, time
for _s in (sys.stdout, sys.stderr):
    try: _s.reconfigure(encoding='utf-8', errors='replace')
    except Exception: pass
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
BIN = sorted(glob.glob('/usr/lib/postgresql/*/bin'))[-1] if glob.glob('/usr/lib/postgresql/*/bin') else os.path.dirname(shutil.which('pg_ctl') or '')
if not BIN or not os.path.exists(os.path.join(BIN, 'initdb')): print('SKIPPED: no PostgreSQL server binaries'); sys.exit(0)
as_pg = ['runuser', '-u', 'postgres', '--'] if os.geteuid() == 0 else []
data = tempfile.mkdtemp(prefix='noema-pg-'); shutil.chown(data, 'postgres') if as_pg else None
PORT = '54399'
subprocess.run(as_pg + [f'{BIN}/initdb', '-D', data, '-A', 'trust', '-U', 'postgres'], check=True, capture_output=True)
subprocess.run(as_pg + [f'{BIN}/pg_ctl', '-D', data, '-o', f'-p {PORT} -k /tmp -c listen_addresses=', '-l', os.path.join(data, 'log'), 'start', '-w'], check=True, capture_output=True)
fails = 0
def ok(c, m):
    global fails; print(('  ✅ ' if c else '  ❌ ') + m); fails += not c
def psql(sql, user=None, email=None, role='authenticated', expect_error=False):
    pre = ''
    if user or role == 'anon':
        claims = json.dumps({'sub': user, 'email': email, 'role': role}) if user else json.dumps({'role': 'anon'})
        pre = f"select set_config('request.jwt.claim.sub', '{user or ''}', false) \\g /dev/null\nselect set_config('request.jwt.claims', '{claims}', false) \\g /dev/null\nset role {role};\n"
    r = subprocess.run(['psql', '-h', '/tmp', '-p', PORT, '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-At', '-q'], input=pre + sql, capture_output=True, text=True)
    if expect_error: return r.returncode != 0
    if r.returncode != 0: raise RuntimeError(r.stderr.strip())
    return [l for l in r.stdout.strip().splitlines() if l != '']
try:
    psql(r"""
create extension if not exists pgcrypto;
create role anon nologin; create role authenticated nologin;
create schema auth; create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
create schema storage;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner uuid default auth.uid(), metadata jsonb);
alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[] language sql immutable as $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
grant usage on schema public, auth, storage to anon, authenticated;
grant execute on all functions in schema auth, storage to anon, authenticated;
grant select, insert, update, delete on storage.objects to anon, authenticated;
alter default privileges in schema public grant all on tables to anon, authenticated;
""")
    sql = open(os.path.join(ROOT, 'cloud', 'supabase.sql'), encoding='utf-8').read()
    psql(sql); psql(sql)
    seed = open(os.path.join(ROOT, 'cloud', 'vault_fields_seed.sql'), encoding='utf-8').read()
    psql(seed); psql(seed)
    ok(True, 'cloud/supabase.sql runs, and runs again (idempotent); so does the seed of the vault fields')
    tables = psql("select tablename from pg_tables where schemaname='public' and tablename like 'noema_%' and rowsecurity order by 1")
    ok(tables == ['noema_admins', 'noema_blocks', 'noema_bookmarks', 'noema_bridges', 'noema_buddies', 'noema_chat_files', 'noema_conversations', 'noema_curricula_shared', 'noema_curriculum_members', 'noema_curriculum_steps', 'noema_engine_requests', 'noema_error_reports', 'noema_events', 'noema_glossary', 'noema_glossary_aliases', 'noema_glossary_uses', 'noema_kv',
                  'noema_message_reports', 'noema_messages', 'noema_people', 'noema_profiles', 'noema_public_packs', 'noema_public_profiles', 'noema_rag_chunks', 'noema_rag_job_items', 'noema_rag_jobs', 'noema_rag_sources', 'noema_room_members', 'noema_room_roadmaps',
                  'noema_rooms', 'noema_sagas', 'noema_settings', 'noema_shares', 'noema_snapshots', 'noema_source_files', 'noema_user_media', 'noema_vault_fields', 'noema_vault_files', 'noema_vault_hits', 'noema_vault_ratings', 'noema_vault_reports'], 'the 41 noema_ tables, all with row-level security: ' + ', '.join(tables))
    A, B, C = (str(uuid.uuid4()) for _ in range(3)); EA, EB, EC = 'anna@example.com', 'bob@example.com', 'carl@example.com'
    psql(f"insert into auth.users values ('{A}','{EA}'),('{B}','{EB}'),('{C}','{EC}')")
    # own data
    psql(f"insert into noema_kv (user_id, key, value) values ('{A}', 's:x:state', '{{}}')", A, EA)
    ok(psql("select count(*) from noema_kv", B, EB) == ['0'] and psql("select count(*) from noema_kv", A, EA) == ['1'], 'key/value rows: only the owner sees them')
    ok(psql(f"insert into noema_kv (user_id, key, value) values ('{A}', 'k', 'v')", B, EB, expect_error=True), 'nobody can write rows for another user')
    # entry tables (§17): owner only, the server's stamp strictly later, keys fixed; the move of the old kv maps (§17b)
    psql(f"insert into noema_source_files (user_id, subject_id, source_id, meta) values ('{A}', 'heart', 's1', '{{\"name\":\"a.pdf\",\"size\":3}}')", A, EA)
    ok(psql("select count(*) from noema_source_files", B, EB) == ['0'] and psql("select count(*) from noema_source_files", A, EA) == ['1'], 'source files: only the owner sees their rows')
    ok(psql(f"insert into noema_source_files (user_id, subject_id, source_id, meta) values ('{A}', 'heart', 's2', '{{}}')", B, EB, expect_error=True), 'nobody writes source files for another user')
    t0 = psql("select updated_at from noema_source_files where source_id = 's1'", A, EA)[0]
    psql(f"update noema_source_files set meta = '{{\"name\":\"b.pdf\"}}', updated_at = '2000-01-01', source_id = 'moved' where source_id = 's1'", A, EA)
    ok(psql(f"select source_id, updated_at > '{t0}'::timestamptz, meta->>'name' from noema_source_files", A, EA) == ['s1|t|b.pdf'], 'the server stamps every change later than the version it replaces; the key never moves')
    ok(psql(f"insert into noema_bridges (user_id, pack_id, pair, meta) values ('{A}', 'heart', 'not a pair', '{{}}')", A, EA, expect_error=True), 'a bridge pair is a language code (or source.native)')
    psql(f"insert into noema_bridges (user_id, pack_id, pair, meta) values ('{A}', 'heart', 'en.ru', '{{\"v\":\"x\"}}')", A, EA)
    ok(psql("select count(*) from noema_bridges", B, EB) == ['0'] and psql("select pair from noema_bridges", A, EA) == ['en.ru'], 'bridges: one row per pack × pair, only the owner sees them')
    # the app's glossary (§21): one entry per meaning, written and read only through its two functions
    def row(card, sense, kind='acronym', term='ORC', exp='origin recognition complex', i18n=None, h='abcdef12', keys=None, qid=None, frm=None, field='Q420', lang='en'):
        r = {'card_id': card, 'sense': sense, 'kind': kind, 'term': term, 'expansion': exp, 'field': field, 'lang': lang,
             'keys': keys or ['x:ORC'], 'card': {'id': card, 'term': term}, 'i18n': i18n or {}, 'onto': {}, 'hash': h}
        if qid: r['qid'] = qid
        if frm: r['from'] = frm
        return r
    def contribute(user, email, pack, rows):
        q = json.dumps(rows).replace("'", "''")
        return psql(f"select card_id || '|' || status from noema_glossary_contribute('{pack}', '{q}'::jsonb)", user, email)
    ok(contribute(A, EA, 'p2', [row('orc', 'a:ORC|origin recognition complex'), row('Bad Id', 't:x|Q420'), row('nofield', 't:x|', field=''), row('odd', 't:x|Q1', field='Q999999999')])
       == ['orc|new', 'Bad Id|invalid: card_id', 'nofield|invalid: field: the pack names no field of noema_vault_fields', 'odd|invalid: field: Q999999999 is no field of noema_vault_fields'],
       'glossary: the first card of a meaning makes its entry; a bad row (its id, no field, a field the vault lacks) is refused alone')
    ok(contribute(B, EB, 'q1', [row('orc', 'a:ORC|optimal reactive control', exp='Optimal Reactive Control', h='ffffff01')]) == ['orc|new'],
       'glossary: the same acronym with another expansion is another entry (one entry per meaning)')
    ok(contribute(B, EB, 'q2', [row('orc-c', 'a:ORC|origin recognition complex', h='99999999', i18n={'el': {'term': 'ORC'}})]) == ['orc-c|known'],
       'glossary: a second card of a known meaning keeps the entry (the first card wins)')
    ok(psql("select hash || '|' || (i18n ? 'el')::text || '|' || provisional from noema_glossary_find(array['x:ORC']) where expansion = 'origin recognition complex'", C, EC) == ['abcdef12|true|true'],
       'glossary: anyone signed in finds every meaning by its keys; a new locale\'s words joined the entry; without a Wikidata item it is provisional')
    ok(psql("select string_agg(sense || '=' || uses, ',' order by uses desc, sense) from noema_glossary_find(array['x:ORC'])", C, EC) == ['a:ORC|origin recognition complex=2,a:ORC|optimal reactive control=1'],
       'glossary: a lookup ranks the meanings by the packs that use them')
    ok(contribute(A, EA, 'p2', [row('orc', 'a:ORC|origin recognition complex', h='abcdef99')]) == ['orc|known'],
       'glossary: its author cannot rewrite an entry other packs use')
    ok(contribute(B, EB, 'q1', [row('orc', 'a:ORC|optimal reactive control', exp='Optimal Reactive Control', h='ffffff02')]) == ['orc|refreshed'],
       'glossary: its author refreshes an entry only they use')
    ok(contribute(B, EB, 'q1', [row('orc', 'a:ORC|optimal reactive control', exp='Optimal Reactive Control', h='ffffff03', term='ORC', lang='el')]) == ['orc|refreshed']
       and psql("select lang || '|' || hash from noema_glossary_find(array['x:ORC']) where sense = 'a:ORC|optimal reactive control'", C, EC) == ['el|ffffff03'],
       'glossary: a refresh brings the card\'s language (and term and kind) with its words')
    old_id = psql("select id from noema_glossary_find(array['x:ORC']) where expansion = 'origin recognition complex'", C, EC)[0]
    # the Wikidata item: a provisional entry takes it, and keeps its id; the item is then THE key
    ok(contribute(C, EC, 'r1', [row('orc', 'a:ORC|origin recognition complex', qid='Q7102374', keys=['x:ORC', 'q:Q7102374'])]) == ['orc|linked']
       and psql("select id || '|' || sense || '|' || provisional from noema_glossary_find(array['q:Q7102374'])", C, EC) == [f'{old_id}|q:Q7102374|false'],
       'glossary: a card with the Wikidata item of a provisional entry gives it the item (linked); the entry keeps its id')
    ok(contribute(A, EA, 'p3', [row('orc', 'a:ORC|origin recognition complex', h='abcdef77')]) == ['orc|known']
       and psql(f"select entry_id from noema_glossary_uses where pack_id = 'p3'", A, EA) == [old_id],
       'glossary: its old text sense still finds it (an alias): a card without the item joins the same entry')
    # a second provisional entry of the same item (another field) joins the entry of the item, with its uses and its id
    ok(contribute(A, EA, 'p4', [row('cell', 't:cell|Q413', kind='term', term='cell', exp=None, keys=['w:cell'], field='Q413')]) == ['cell|new'], 'glossary: a term of another field: its own provisional entry')
    prov = psql("select id from noema_glossary_find(array['w:cell'])", A, EA)[0]
    ok(contribute(B, EB, 'q3', [row('cell', 't:cell|Q420', kind='term', term='cell', exp=None, keys=['w:cell', 'q:Q7868'], qid='Q7868', field='Q420')]) == ['cell|new'], 'glossary: a term with its item: a new entry')
    ok(contribute(A, EA, 'p5', [row('cell', 't:cell|Q413', kind='term', term='cell', exp=None, keys=['w:cell', 'q:Q7868'], qid='Q7868', frm=prov, field='Q413')]) == ['cell|linked']
       and psql("select count(*) || '|' || min(uses) from noema_glossary_find(array['w:cell'])", A, EA) == ['1|3']
       and contribute(C, EC, 'r2', [row('cell', 't:cell|Q413', kind='term', term='cell', exp=None, keys=['w:cell'], frm=prov, field='Q413')]) == ['cell|known']
       and psql("select entry_id::text = (select id::text from noema_glossary_find(array['q:Q7868'])) from noema_glossary_uses where pack_id = 'r2'", C, EC) == ['t'],
       'glossary: the item names one entry: the provisional one joins it (its uses move); a pack linked to its old id still finds the entry')
    psql("select * from noema_glossary_contribute('p2', '[]'::jsonb)", A, EA)
    ok(psql("select count(*) from noema_glossary_uses where pack_id = 'p2'", A, EA) == ['0'] and psql("select count(*) from noema_glossary_uses", B, EB) == ['3'],
       'glossary: a save makes the pack\'s uses exactly its cards; each learner sees only their own uses')
    ok(all(psql(f"select count(*) from {t}", A, EA, expect_error=True) for t in ('noema_glossary', 'noema_glossary_aliases'))
       and psql(f"insert into noema_glossary_uses (user_id, pack_id, card_id, entry_id) select '{A}', 'p', 'x', id from noema_glossary_find(array['x:ORC']) limit 1", A, EA, expect_error=True)
       and psql("select noema_glossary_resolve('a', null)", A, EA, expect_error=True),
       'glossary: nobody reads or writes the tables directly, nor calls the helpers')
    psql("update noema_vault_fields set aliases = array['Life Science'] where id = 'Q420'")
    ok(psql("select string_agg(id, ',') from noema_glossary_field_named('life science')", C, EC) == ['Q420']
       and psql("select string_agg(id, ',') from noema_glossary_field_named('BIOLOGY')", C, EC) == ['Q420']
       and psql("select count(*) from noema_glossary_field_named('Biology')", role='anon', expect_error=True),
       'glossary: a field by its name in any locale or an alias, case aside; signed in only')
    ok(psql("select count(*) from noema_glossary_find(array['x:ORC'])", role='anon', expect_error=True)
       and psql("select * from noema_glossary_contribute('p', '[]'::jsonb)", role='anon', expect_error=True), 'glossary: anonymous callers get nothing')
    # bookmarks and the media a learner adds (§17c): one row per entry, owner only, the later change of an entry wins
    psql(f"insert into noema_bookmarks (user_id, bookmark_id, meta) values ('{A}', 'b1', '{{\"id\":\"b1\",\"note\":\"new\",\"upd\":\"2026-12-16T10:00:00.000Z\"}}')", A, EA)
    ok(psql("select count(*) from noema_bookmarks", B, EB) == ['0'] and psql("select bookmark_id from noema_bookmarks", A, EA) == ['b1'], 'bookmarks: one row per bookmark, only the owner sees them')
    ok(psql(f"insert into noema_bookmarks (user_id, bookmark_id, meta) values ('{A}', 'b2', '{{}}')", B, EB, expect_error=True), 'nobody writes bookmarks for another user')
    up = lambda note, upd: psql(f"insert into noema_bookmarks (user_id, bookmark_id, meta) values ('{A}', 'b1', '{{\"id\":\"b1\",\"note\":\"{note}\",\"upd\":\"{upd}\"}}') on conflict (user_id, bookmark_id) do update set meta = excluded.meta", A, EA)
    up('stale', '2026-12-15T09:00:00.000Z')
    ok(psql("select meta->>'note' from noema_bookmarks", A, EA) == ['new'], 'bookmarks: a change older than the stored one (meta.upd) leaves the row as it is')
    up('later', '2026-12-16T11:00:00.000Z'); psql("update noema_bookmarks set bookmark_id = 'moved'", A, EA)
    ok(psql("select bookmark_id || ':' || (meta->>'note') from noema_bookmarks", A, EA) == ['b1:later'], 'bookmarks: a later change wins; the key never moves')
    psql(f"insert into noema_user_media (user_id, subject_id, media_id, meta) values ('{A}', 'heart', 'm1', '{{\"id\":\"m1\",\"kind\":\"youtube\",\"upd\":\"2026-12-16T10:00:00.000Z\"}}')", A, EA)
    ok(psql("select count(*) from noema_user_media", B, EB) == ['0'] and psql("select subject_id || '/' || media_id from noema_user_media", A, EA) == ['heart/m1'], 'media a learner adds: one row per subject × item, only the owner sees them')
    psql(f"insert into noema_sagas (user_id, key, kind) values ('{A}', 'pack:heart:1', 'pack')", A, EA)
    ok(psql("select count(*) from noema_sagas", B, EB) == ['0'] and psql("select status from noema_sagas", A, EA) == ['running'], 'sagas: owner only, running when they start')
    # sync (§19): the events append-only and once per id, the settings per field with the later stamp, the cursors
    now_ms = int(time.time() * 1000); H = lambda ms, n='devA', c=0: f'{ms:015d}-{c:05d}-{n}'
    ev = lambda u, i, ms: f"('{u}', '{i}', 'answer.given', '{H(ms)}', 'devA', '{{\"id\":\"{i}\"}}')"
    psql(f"insert into noema_events (user_id, id, type, hlc, device, body) values {ev(A, 'e1', now_ms)}, {ev(A, 'e2', now_ms + 1)} on conflict (user_id, id) do nothing", A, EA)
    psql(f"insert into noema_events (user_id, id, type, hlc, device, body) values {ev(A, 'e2', now_ms + 1)}, {ev(A, 'e3', now_ms + 2)} on conflict (user_id, id) do nothing", A, EA)
    ok(psql("select string_agg(id, ',' order by tx, seq) from noema_events", A, EA) == ['e1,e2,e3'] and psql("select count(*) from noema_events", B, EB) == ['0'], 'events: a repeated id is ignored; only the owner sees them')
    ok(psql(f"insert into noema_events (user_id, id, type, hlc, device, body) values {ev(B, 'x', now_ms)}", A, EA, expect_error=True), 'nobody adds events for another user')
    psql("update noema_events set type = 'changed'", A, EA); psql("delete from noema_events", A, EA)
    ok(psql("select count(*) from noema_events where type = 'answer.given'", A, EA) == ['3'], 'events are never changed or deleted (no policy lets anyone)')
    ok(psql(f"insert into noema_events (user_id, id, type, hlc, device, body) values ('{A}', 'bad', 't', 'yesterday', 'devA', '{{}}')", A, EA, expect_error=True), 'an event needs a clock stamp')
    p1 = psql("select id || '|' || cursor from noema_events_since(null, 2)", A, EA)
    c1 = p1[-1].split('|')[1]
    p2 = psql(f"select id from noema_events_since('{c1}', 1000)", A, EA)
    ok([x.split('|')[0] for x in p1] == ['e1', 'e2'] and p2 == ['e3'] and psql(f"select count(*) from noema_events_since('{c1}', 1000)", B, EB) == ['0'], "noema_events_since: pages in order from a cursor, only the owner's")
    put = lambda key, val, ms, n='devA': psql(f"insert into noema_settings (user_id, key, value, hlc, device) values ('{A}', '{key}', {val}, '{H(ms, n)}', '{n}') on conflict (user_id, key) do update set value = excluded.value, hlc = excluded.hlc, device = excluded.device returning value::text", A, EA)
    put('settings.goal', "'150'", now_ms)
    ok(put('settings.goal', "'90'", now_ms - 5000, 'devB') == [] and psql("select value::text from noema_settings where key = 'settings.goal'", A, EA) == ['150'], 'settings: an earlier stamp leaves the stored value (and is not returned)')
    ok(put('settings.goal', "'200'", now_ms + 1000, 'devB') == ['200'], 'settings: a later stamp wins')
    put('settings.sound', 'null', now_ms + 2000)
    ok(psql("select coalesce(value::text, 'null') from noema_settings where key = 'settings.sound'", A, EA) == ['null'], 'settings: a removal is a null value')
    put('settings.lang', "'\"el\"'", now_ms + 365 * 86400000, 'devF')
    far = psql("select substr(hlc, 1, 15)::bigint from noema_settings where key = 'settings.lang'", A, EA)
    ok(int(far[0]) < now_ms + 600000 and put('settings.lang', "'\"fr\"'", now_ms + 4000) == ['"fr"'], "settings: a stamp far in the future is stored as the server's time, so a later write still wins")
    s1 = psql("select key || '|' || cursor from noema_settings_since(null, 1000)", A, EA)
    put('settings.goal', "'250'", now_ms + 5000)
    s2 = psql(f"select key || '=' || value::text from noema_settings_since('{s1[-1].split('|')[1]}', 1000)", A, EA)
    ok(sorted(x.split('|')[0] for x in s1) == ['settings.goal', 'settings.lang', 'settings.sound'] and s2 == ['settings.goal=250'] and psql("select count(*) from noema_settings_since(null, 1000)", B, EB) == ['0'], "noema_settings_since: a changed field comes again after the cursor; only the owner's")
    psql(f"insert into noema_kv (user_id, key, value) values ('{B}', 'a:srcfiles:lungs', '{{\"s1\":{{\"name\":\"l.pdf\",\"size\":9}},\"s2\":{{\"name\":\"m.pdf\"}}}}'), ('{B}', 'a:bridges', '{{\"lungs\":{{\"ru\":{{\"v\":\"a\"}},\"en.el\":{{\"v\":\"b\"}}}}}}'), ('{B}', 'a:srcfiles:broken', 'not json')")
    psql(sql); psql(sql)
    ok(psql("select subject_id || '/' || source_id || ':' || (meta->>'name') from noema_source_files order by 1", B, EB) == ['lungs/s1:l.pdf', 'lungs/s2:m.pdf']
       and psql("select pack_id || '/' || pair || ':' || (meta->>'v') from noema_bridges order by 1", B, EB) == ['lungs/en.el:b', 'lungs/ru:a'], 'the old kv maps become rows (the script run twice: moved once)')
    psql(f"insert into noema_kv (user_id, key, value) values ('{C}', 'a:bookmarks', '{{\"x1\":{{\"id\":\"x1\",\"upd\":\"u\"}},\"x2\":{{\"id\":\"x2\",\"del\":true,\"upd\":\"u\"}}}}'), ('{C}', 'a:usermedia:lungs', '{{\"m9\":{{\"id\":\"m9\",\"upd\":\"u\"}}}}')")
    psql(sql)
    ok(psql("select bookmark_id from noema_bookmarks order by 1", C, EC) == ['x1', 'x2'] and psql("select subject_id || '/' || media_id from noema_user_media", C, EC) == ['lungs/m9']
       and psql("select count(*) from noema_kv", C, EC) == ['0'], 'the kv lists a:bookmarks and a:usermedia:<subject> become rows (tombstones too), and their kv rows go')
    ok(psql("select key from noema_kv order by 1", B, EB) == ['a:srcfiles:broken'], 'a moved kv map is deleted; one that is not JSON stays (nothing is lost)')
    # conversations: synced_at set by the server
    psql(f"insert into noema_conversations (user_id, id, kind, created_at, updated_at, record) values ('{A}', 'cv_1', 'tutor', '2020-01-01', '2020-01-01', '{{}}')", A, EA)
    sa = psql("select synced_at > now() - interval '1 minute' from noema_conversations where id='cv_1'", A, EA)
    ok(sa == ['t'], 'conversations get a server-side synced_at (a late push from an offline device is never missed)')
    # public packs
    psql(f"insert into noema_public_packs (subject_id, title, owner_name, meta) values ('heart-anatomy', 'Heart anatomy', 'Anna', '{{\"counts\":{{\"chapters\":3}}}}')", A, EA)
    ok(psql("select title from noema_public_packs", role='anon') == ['Heart anatomy'], 'public packs are listed for everybody, even signed-out visitors')
    ok(psql("update noema_public_packs set title='hacked' where subject_id='heart-anatomy' returning 1", B, EB) == [] and psql("select title from noema_public_packs", A, EA) == ['Heart anatomy'], 'only the owner can change a public pack')
    ok(psql(f"insert into noema_public_packs (owner, subject_id, title) values ('{A}', 'fake', 'x')", B, EB, expect_error=True), 'nobody can publish in someone else’s name')
    # the page others see (§11): private until published, written only by its owner, a picture only as data:image/…
    psql("insert into noema_public_profiles (display_name, bio, show, card) values ('Anna', 'Hearts.', '{\"progress\":true}', '{\"progress\":{\"level\":2}}')", A, EA)
    ok(psql("select bio from noema_public_profiles", A, EA) == ['Hearts.'] and psql("select bio from noema_public_profiles", B, EB) == [] and psql("select bio from noema_public_profiles", role='anon') == [], 'a page is private until published: only its owner reads it')
    psql("update noema_public_profiles set published = true", A, EA)
    ok(psql("select display_name from noema_public_profiles", role='anon') == ['Anna'] and psql("select card->'progress'->>'level' from noema_public_profiles", B, EB) == ['2'], 'published: everybody reads it, signed-out visitors too')
    ok(psql("update noema_public_profiles set bio='hacked' returning 1", B, EB) == [] and psql(f"insert into noema_public_profiles (owner, bio) values ('{A}', 'x')", B, EB, expect_error=True), 'nobody else can change it or write one in its owner’s name')
    ok(psql("update noema_public_profiles set avatar = 'data:text/html;base64,PHNjcmlwdD4='", A, EA, expect_error=True) and not psql("update noema_public_profiles set avatar = 'data:image/jpeg;base64,/9j/4AAQ' returning 1", A, EA) == [], 'the picture is only ever an image (data:image/jpeg|png|webp)')
    ok(psql(f"insert into storage.objects (bucket_id, name) values ('noema-public', '{A}/heart-anatomy.json') returning 1", A, EA) == ['1'], 'owner uploads the public pack file into their folder')
    ok(psql(f"insert into storage.objects (bucket_id, name) values ('noema-public', '{A}/evil.json')", B, EB, expect_error=True), 'others cannot upload into that folder')
    # shares
    sid = psql(f"insert into noema_shares (to_email, subject_id, title, from_name) values ('{EB}', 'heart-anatomy', 'Heart anatomy', 'Anna') returning id", A, EA)[0]
    ok(psql("select count(*) from noema_shares", B, EB) == ['1'] and psql("select count(*) from noema_shares", C, EC) == ['0'], 'a share is visible to sender and recipient only')
    ok(psql(f"insert into noema_shares (from_user, to_email, subject_id, title) values ('{A}', '{EC}', 'x', 'x')", B, EB, expect_error=True), 'nobody can send a share in someone else’s name')
    ok(psql(f"insert into noema_shares (to_email, subject_id, title, status) values ('{EC}', 'x', 'x', 'accepted')", A, EA, expect_error=True), 'a new share always starts as pending')
    ok(psql(f"insert into noema_shares (to_email, subject_id, title) values ('Bob@Example.com', 'x', 'x')", A, EA, expect_error=True), 'recipient e-mails are stored in lower case')
    ok(psql(f"insert into storage.objects (bucket_id, name) values ('noema-shared', '{sid}.json') returning 1", A, EA) == ['1'], 'sender uploads the shared pack file')
    ok(psql(f"insert into storage.objects (bucket_id, name) values ('noema-shared', '{sid}.json')", C, EC, expect_error=True), 'a third person cannot upload to a share')
    ok(psql(f"select count(*) from storage.objects where bucket_id='noema-shared'", B, EB) == ['1'] and psql(f"select count(*) from storage.objects where bucket_id='noema-shared'", C, EC) == ['0'], 'only sender and recipient can download the shared file')
    ok(psql(f"update noema_shares set status='accepted', responded_at=now() where id='{sid}' returning status", C, EC) == [], 'a third person cannot accept')
    ok(psql(f"update noema_shares set status='pending' where id='{sid}'", B, EB, expect_error=True), 'the recipient can only answer accepted / rejected')
    ok(psql(f"update noema_shares set status='accepted', responded_at=now() where id='{sid}' returning status", B, EB) == ['accepted'], 'the recipient accepts')
    ok(psql(f"update noema_shares set status='revoked' where id='{sid}' returning status", A, EA) == ['revoked'], 'the sender can revoke')
    ok(psql(f"select count(*) from storage.objects where bucket_id='noema-private'", B, EB) == ['0'], 'private storage stays private')

    # shared curricula (docs/CURRICULUM.md §8): own progress, common steps, a prepared step is never overwritten by others
    print('— shared curricula')
    D = str(uuid.uuid4()); ED = 'dora@example.com'; psql(f"insert into auth.users values ('{D}','{ED}')")
    rec = json.dumps({'nodes': {'n1': {'title': 'One'}, 'n2': {'title': 'Two'}, 'n3': {'title': 'Three'}, 'n4': {'title': 'Four'}}})
    psql(f"insert into noema_curricula_shared (id, title, owner_name, record) values ('cabc12', 'Cells', 'Anna', '{rec}')", A, EA)
    ok(psql(f"insert into noema_curricula_shared (id, owner, title, record) values ('cfake1', '{A}', 'x', '{{}}')", B, EB, expect_error=True), 'nobody shares a curriculum in someone else’s name')
    ok(psql("select count(*) from noema_curricula_shared", role='anon') == ['0'] and psql("select count(*) from noema_curricula_shared", C, EC) == ['0'], 'a curriculum shared with people is invisible to others (and signed-out visitors)')
    psql(f"insert into noema_curriculum_members (curriculum, email, name) values ('cabc12', '{EB}', 'Bob')", A, EA)
    ok(psql(f"insert into noema_curriculum_members (curriculum, email) values ('cabc12', '{EC}')", B, EB, expect_error=True), 'only the owner invites')
    ok(psql(f"insert into noema_curriculum_members (curriculum, email, user_id, status) values ('cabc12', '{EC}', '{C}', 'joined')", C, EC, expect_error=True), 'nobody joins a curriculum that is not public without an invitation')
    ok(psql("select title from noema_curricula_shared", B, EB) == ['Cells'], 'the invited person sees the curriculum (to decide)')
    ok(psql(f"insert into noema_curriculum_steps (curriculum, node_id, status, author) values ('cabc12', 'n1', 'preparing', '{B}')", B, EB, expect_error=True), 'an invitation alone does not let you prepare steps')
    ok(psql(f"update noema_curriculum_members set status='joined', user_id='{B}', responded_at=now() where curriculum='cabc12' and email='{EB}' returning status", B, EB) == ['joined'], 'the invited person joins')
    ok(psql(f"update noema_curriculum_members set status='joined', user_id='{C}' where curriculum='cabc12' and email='{EB}' returning 1", C, EC) == [], 'nobody answers someone else’s invitation')
    # steps: first come, first served
    psql(f"insert into noema_curriculum_steps (curriculum, node_id, status, author, author_name, claimed_until) values ('cabc12', 'n1', 'preparing', '{B}', 'Bob', now() + interval '4 hours')", B, EB)
    ok(psql(f"insert into noema_curriculum_steps (curriculum, node_id, status, author) values ('cabc12', 'n1', 'preparing', '{A}')", A, EA, expect_error=True), 'a step being prepared by a member cannot be claimed again — not even by the owner')
    ok(psql(f"update noema_curriculum_steps set author='{A}', status='ready' where curriculum='cabc12' and node_id='n1' returning 1", A, EA) == [], '…nor taken over while the reservation runs')
    ok(psql(f"update noema_curriculum_steps set status='ready', path='cabc12/steps/{B}/n1.json', version='v1' where curriculum='cabc12' and node_id='n1' returning status", B, EB) == ['ready'], 'its author marks it prepared')
    ok(psql(f"update noema_curriculum_steps set path='cabc12/steps/{A}/n1.json', author='{A}' where node_id='n1' returning 1", A, EA) == [], 'the owner cannot overwrite a member’s prepared step')
    psql(f"insert into noema_curriculum_steps (curriculum, node_id, status, author, author_name) values ('cabc12', 'n2', 'ready', '{A}', 'Anna')", A, EA)
    ok(psql(f"insert into noema_curriculum_steps (curriculum, node_id, status, author) values ('cabc12', 'n2', 'ready', '{B}')", B, EB, expect_error=True) and psql(f"update noema_curriculum_steps set version='evil', author='{B}' where node_id='n2' returning 1", B, EB) == [], 'a member cannot overwrite the owner’s prepared step (no new row, no update)')
    ok(psql("delete from noema_curriculum_steps where node_id='n2' returning 1", B, EB) == [] and psql("select author_name from noema_curriculum_steps where node_id='n2'", A, EA) == ['Anna'], '…nor delete it')
    ok(psql(f"update noema_curriculum_steps set version='v2' where node_id='n2' returning version", A, EA) == ['v2'], 'the author replaces their own step')
    ok(psql(f"insert into noema_curriculum_steps (curriculum, node_id, status, author) values ('cabc12', 'zz', 'ready', '{B}')", B, EB, expect_error=True), 'only steps that exist in the map')
    ok(psql(f"insert into noema_curriculum_steps (curriculum, node_id, status, author) values ('cabc12', 'n3', 'ready', '{A}')", B, EB, expect_error=True), 'nobody prepares a step in someone else’s name')
    ok(psql(f"insert into noema_curriculum_steps (curriculum, node_id, status, author) values ('cabc12', 'n3', 'ready', '{C}')", C, EC, expect_error=True), 'an outsider prepares nothing')
    ok(psql("select count(*) from noema_curriculum_steps", C, EC) == ['0'] and psql("select count(*) from noema_curriculum_steps", B, EB) == ['2'], 'steps are visible to the participants only')
    # an expired reservation can be taken over (a run that died)
    psql(f"insert into noema_curriculum_steps (curriculum, node_id, status, author, claimed_until) values ('cabc12', 'n3', 'preparing', '{B}', now() - interval '1 minute')", B, EB)
    ok(psql(f"update noema_curriculum_steps set author='{A}', author_name='Anna', claimed_until=now() + interval '4 hours' where node_id='n3' and status='preparing' returning author_name", A, EA) == ['Anna'], 'an expired reservation is taken over by another participant')
    ok(psql(f"update noema_curriculum_steps set node_id='n4' where node_id='n3' returning 1", A, EA, expect_error=True), 'a row never moves to another step')
    # files
    ok(psql(f"insert into storage.objects (bucket_id, name) values ('noema-curricula', 'cabc12/steps/{B}/n1.json') returning 1", B, EB) == ['1'], 'a member uploads their step into their own folder')
    ok(psql(f"insert into storage.objects (bucket_id, name) values ('noema-curricula', 'cabc12/steps/{B}/n2.json')", A, EA, expect_error=True) and psql(f"update storage.objects set name=name where name='cabc12/steps/{B}/n1.json' returning 1", A, EA) == [], 'nobody — not the owner — writes into a member’s step files')
    ok(psql(f"insert into storage.objects (bucket_id, name) values ('noema-curricula', 'cabc12/files/book.pdf')", B, EB, expect_error=True) and psql(f"insert into storage.objects (bucket_id, name) values ('noema-curricula', 'cabc12/files/book.pdf') returning 1", A, EA) == ['1'], 'the curriculum’s material is written by the owner only')
    ok(psql("select count(*) from storage.objects where bucket_id='noema-curricula'", B, EB) == ['2'] and psql("select count(*) from storage.objects where bucket_id='noema-curricula'", C, EC) == ['0'], 'the files are readable by the participants only')
    # public
    psql("update noema_curricula_shared set public=true where id='cabc12'", A, EA)
    ok(psql("select title from noema_curricula_shared", role='anon') == ['Cells'] and psql("select count(*) from noema_curriculum_steps", D, ED) == ['3'], 'public: listed for everybody, its steps visible')
    ok(psql(f"insert into noema_curriculum_steps (curriculum, node_id, status, author) values ('cabc12', 'n4', 'preparing', '{D}')", D, ED, expect_error=True), 'looking is not joining: no preparing before joining')
    ok(psql(f"insert into noema_curriculum_members (curriculum, email, user_id, status, name) values ('cabc12', '{ED}', '{D}', 'joined', 'Dora') returning status", D, ED) == ['joined'], 'anyone joins a public curriculum')
    ok(psql(f"insert into noema_curriculum_members (curriculum, email, user_id, status) values ('cabc12', '{EC}', '{D}', 'joined')", D, ED, expect_error=True), '…only as themselves')
    ok(psql(f"insert into noema_curriculum_steps (curriculum, node_id, status, author, claimed_until) values ('cabc12', 'n4', 'preparing', '{D}', now() + interval '4 hours') returning 1", D, ED) == ['1'], 'a member who joined prepares an empty step')
    ok(psql("select count(*) from noema_curriculum_members", D, ED) == ['1'] and psql("select count(*) from noema_curriculum_members", A, EA) == ['2'], 'members see their own membership; the owner sees all')
    # revoke / leave
    ok(psql(f"update noema_curriculum_members set status='revoked' where email='{EB}' returning status", A, EA) == ['revoked'], 'the owner removes a member')
    ok(psql(f"update noema_curriculum_members set status='joined' where email='{EB}' returning 1", B, EB) == [], 'a removed member cannot join again by themselves')
    ok(psql(f"insert into noema_curriculum_steps (curriculum, node_id, status, author) values ('cabc12', 'n9', 'ready', '{B}')", B, EB, expect_error=True), '…and prepares nothing any more')
    ok(psql("update noema_curriculum_members set status='left' returning status", D, ED) == ['left'] and psql(f"update noema_curriculum_steps set status='ready' where node_id='n4' returning 1", D, ED) == [], 'a member who left changes nothing any more')
    ok(psql("delete from noema_curriculum_steps where node_id='n1' returning 1", A, EA) == ['1'], 'the owner may remove a step (it can then be prepared again)')
    psql("delete from noema_curricula_shared where id='cabc12'", A, EA)
    ok(psql("select count(*) from noema_curriculum_steps", A, EA) == ['0'] and psql("select count(*) from noema_curriculum_members", A, EA) == ['0'], 'stopping the sharing removes its members and steps')

    # 👥 people, study buddies, conversations, study groups (§12, docs/SOCIAL.md)
    print('— people, buddies, conversations, study groups')
    P = {k: str(uuid.uuid4()) for k in 'abcde'}; PE = {k: f'{k}@social.example' for k in 'abcde'}
    psql('insert into auth.users values ' + ','.join(f"('{P[k]}','{PE[k]}')" for k in 'abcde'))
    q = lambda k, sql, **o: psql(sql, P[k], PE[k], **o)
    q('a', "insert into noema_people (display_name, search) values ('  Anna   K ', 'anna k')"); q('b', "insert into noema_people (display_name, search, dm_from) values ('Βασίλης', 'βασιλης vasilis basiles', 'everyone')")
    q('c', "insert into noema_people (display_name, findable) values ('Hidden Chris', false)"); q('d', "insert into noema_people (display_name) values ('Dora')"); q('e', "insert into noema_people (display_name) values ('Eve')")
    ok(q('a', f"insert into noema_people (user_id, display_name) values ('{P['b']}', 'fake')", expect_error=True), 'nobody writes someone else’s row')
    ok(q('a', "select display_name from noema_people order by 1") == ['Anna K', 'Dora', 'Eve', 'Βασίλης'] and q('a', "select display_name from noema_people where search ilike '%vasil%'") == ['Βασίλης'], 'findable people only (the name tidied), found in Latin letters')
    ok(q('a', f"select noema_buddy_ask('{P['c']}')", expect_error=True) and q('a', f"select noema_buddy_ask('{P['d']}')") == ['asked'] and q('a', f"select noema_buddy_ask('{P['d']}')") == ['asked'], 'one cannot ask someone hidden and unknown; a request is made once')
    ok(q('a', f"insert into noema_buddies values ('{min(P['a'], P['e'])}', '{max(P['a'], P['e'])}', '{P['a']}', 'buddies')", expect_error=True), 'nobody makes a friendship by hand')
    ok(q('d', f"select noema_buddy_answer('{P['a']}', true)") == ['buddies'], 'the other person accepts')
    ok(q('a', f"select noema_dm_open('{P['b']}') is not null") == ['t'] and q('a', f"select noema_dm_open('{P['e']}')", expect_error=True) and q('a', f"select noema_dm_open('{P['d']}') is not null") == ['t'], 'a conversation: with someone who takes messages from everyone, or a buddy; not with a stranger whose setting is buddies')
    q('a', "insert into noema_messages (room, body) select id, 'hi Vasilis' from noema_rooms where kind = 'dm' and dm_key like '%" + P['b'] + "%'")
    ok(q('a', f"insert into noema_messages (room, body, author) select id, 'hi Dora', '{P['d']}' from noema_rooms where dm_key like '%{P['d']}%' returning author") == [P['a']] and q('a', "insert into noema_messages (room, body) select id, '' from noema_rooms limit 1", expect_error=True), 'a message is always its sender’s (the author is the server’s); no empty message')
    ok(q('d', "select kind, unread, last_body from noema_inbox()") == ['dm|1|hi Dora'] and q('d', f"select display_name from noema_people where user_id = '{P['a']}'") == ['Anna K'], 'the inbox: one unread; a buddy reads the name')
    q('b', "insert into noema_messages (room, body) select id, 'hello Anna' from noema_rooms where kind = 'dm'")
    ok(q('b', "select count(*) from noema_messages") == ['2'], 'one may answer someone who wrote first (Anna takes messages only from buddies)')
    ok(q('e', "select count(*) from noema_messages") == ['0'], 'others read nothing')
    q('d', f"insert into noema_blocks (blocked) values ('{P['a']}')")
    ok(q('d', "select count(*) from noema_buddies") == ['0'] and q('a', f"insert into noema_messages (room, body) select id, 'still?' from noema_rooms where dm_key like '%{P['d']}%'", expect_error=True)
       and q('a', f"select noema_buddy_ask('{P['d']}')", expect_error=True) and q('a', f"select count(*) from noema_people where user_id = '{P['d']}'") == ['0'], 'a block ends the friendship, the messages, the requests and the search')
    g = q('a', "select noema_group_create('Genetics 2025', 'a study group', 'Univ of Crete', 'Genetics')")[0]
    ok(q('a', f"select noema_room_invite('{g}', '{P['b']}')") == ['invited'] and q('a', f"select noema_room_invite('{g}', '{P['c']}')", expect_error=True), 'invitations follow the other person’s setting')
    ok(q('a', f"insert into noema_room_members (room, user_id, status) values ('{g}', '{P['c']}', 'joined')", expect_error=True), 'nobody is added by hand')
    q('a', f"update noema_rooms set join_code = 'abcdefghijkl12', kind = 'dm' where id = '{g}'")
    ok(q('a', f"select kind, join_code from noema_rooms where id = '{g}'") == ['group|abcdefghijkl12'], 'the owner makes an invitation link; the kind of a room stays')
    ok(q('b', "select status, name from noema_inbox() where kind = 'group'") == ['invited|Genetics 2025'] and q('b', f"select count(*) from noema_messages where room = '{g}'") == ['0'], 'the invited person sees the invitation, not the messages')
    q('b', f"update noema_room_members set status = 'joined' where user_id = '{P['b']}' and room = '{g}'")
    ok(q('b', f"update noema_room_members set role = 'owner' where user_id = '{P['b']}' and room = '{g}'", expect_error=True) and q('b', f"select status, role from noema_room_members where user_id = '{P['b']}' and room = '{g}'") == ['joined|member'], 'they join, and cannot make themselves owner')
    ok(q('c', "select name, members, mine is null from noema_room_peek('abcdefghijkl12')") == ['Genetics 2025|2|t'] and q('c', "select noema_room_join('abcdefghijkl12') is not null") == ['t'] and q('c', "select noema_room_peek('nope00000000')") == [], 'the link shows the group, then joins it; a wrong code shows nothing')
    ok(q('c', f"update noema_room_members set status = 'left' where user_id = '{P['b']}' and room = '{g}'", expect_error=True) or q('b', f"select status from noema_room_members where user_id = '{P['b']}' and room = '{g}'") == ['joined'], 'a member cannot remove another')
    q('c', f"insert into noema_chat_files (path, room, name, mime, size) values ('rooms/{g}/22222222-2222-2222-2222-222222222222.pdf', '{g}', 'notes.pdf', 'application/pdf', 100)")
    ok(q('c', f"insert into noema_chat_files (path, room, name, mime, size) values ('rooms/{g}/33333333-2222-2222-2222-222222222222.exe', '{g}', 'x.exe', 'application/pdf', 100)", expect_error=True), 'a program is refused by the path check')
    ok(q('c', f"insert into noema_messages (room, body, att) values ('{g}', 'my notes', jsonb_build_object('kind', 'file', 'path', 'rooms/{g}/22222222-2222-2222-2222-222222222222.pdf'))", expect_error=True), 'a file that is not finished cannot be sent')
    q('c', f"insert into storage.objects (bucket_id, name, metadata) values ('noema-chat', 'rooms/{g}/22222222-2222-2222-2222-222222222222.pdf', '{{\"size\":100}}')")
    ok(q('c', f"select noema_chat_finish('rooms/{g}/22222222-2222-2222-2222-222222222222.pdf')") == ['ok'], 'finished once storage has it with its size')
    q('c', f"insert into noema_messages (room, body, att) values ('{g}', 'my notes', jsonb_build_object('kind', 'file', 'path', 'rooms/{g}/22222222-2222-2222-2222-222222222222.pdf', 'name', 'notes.pdf'))")
    ok(q('b', "select att->>'name' from noema_messages where att is not null") == ['notes.pdf'] and q('b', "select count(*) from storage.objects where bucket_id = 'noema-chat'") == ['1']
       and q('d', "select count(*) from storage.objects where bucket_id = 'noema-chat'") == ['0'], 'members read the file; others do not')
    q('e', "select noema_room_join('abcdefghijkl12')")
    for k in 'eab': q(k, "insert into noema_message_reports (message, reason) select id, 'spam' from noema_messages where body = 'my notes'")
    ok(q('b', "select count(*) from noema_messages where body = 'my notes'") == ['0'] and q('c', "select hidden, reports from noema_messages where body = 'my notes'") == ['t|3'], 'three reports hide a message (its author still sees it)')
    q('c', "update noema_messages set body = 'edited', hidden = false where body = 'my notes'")
    ok(q('c', "select body, hidden, edited_at is not null from noema_messages where body = 'edited'") == ['edited|t|t'], 'editing changes the text only')
    q('c', "update noema_messages set deleted = true where body = 'edited'")
    ok(q('c', "select body, att is null from noema_messages where deleted") == ['|t'], 'deleting clears the text and the attachment')
    q('a', f"update noema_room_members set status = 'left' where user_id = '{P['a']}' and room = '{g}'")
    ok(q('b', f"select role from noema_room_members where room = '{g}' and user_id = '{P['b']}'") == ['owner'], 'when the owner leaves, the oldest member becomes owner')
    q('b', "insert into noema_curricula_shared (id, title, record) values ('cbroad1', 'B road', '{}')"); q('b', f"insert into noema_room_roadmaps (room, curriculum) values ('{g}', 'cbroad1')")
    ok(q('c', "select noema_cur_access('cbroad1')") == ['public'] and q('d', "select coalesce(noema_cur_access('cbroad1'), 'none')") == ['none'], 'a Roadmap shared in a group: its members may join it, others do not see it')
    ok(q('c', f"insert into noema_curriculum_members (curriculum, email, user_id, status) values ('cbroad1', '{PE['c']}', '{P['c']}', 'joined') returning status") == ['joined'], '…and a member joins it')
    ok(q('c', f"insert into noema_room_roadmaps (room, curriculum) values ('{g}', 'cbroad1x')", expect_error=True), 'only one’s own (or a public) Roadmap is shared')
    vid = '55555555-1111-1111-1111-111111111111'
    q('c', f"insert into noema_vault_files (id, title, university, department, course, year, semester, kind, subject, language, file_name, mime, size, path, room) values ('{vid}', 'Group notes', 'Uni', 'Dept', 'Course', 2024, 1, 'notes', 'biology', 'en', 'g.pdf', 'application/pdf', 10, 'files/{vid}.pdf', '{g}')")
    q('c', f"insert into storage.objects (bucket_id, name, metadata) values ('noema-vault', 'files/{vid}.pdf', '{{\"size\": 10}}')"); q('c', f"select noema_vault_finish('{vid}')")
    ok(q('b', "select count(*) from noema_vault where room is not null") == ['1'] and q('d', "select count(*) from noema_vault where room is not null") == ['0'], 'a group’s vault folder: its members only')
    ok(q('d', f"insert into noema_vault_files (title, university, department, course, year, semester, kind, subject, language, file_name, mime, size, path, room) values ('x', 'Uni', 'Dept', 'Course', 2024, 1, 'notes', 'biology', 'en', 'g.pdf', 'application/pdf', 10, 'files/66666666-1111-1111-1111-111111111111.pdf', '{g}')", expect_error=True), '…and only they put files in it')
    ok(q('d', "insert into noema_vault_files (title, kind, subject, language, file_name, mime, size, path) values ('Glossary', 'other', 'physics', 'el,ru', 'g.pdf', 'application/pdf', 10, 'files/66666666-1111-1111-1111-111111111111.pdf') returning coalesce(university, '-') || coalesce(semester::text, '-')") == ['--'], 'a file without university, course, year or semester, in two languages')
    ok(q('d', "insert into noema_vault_files (title, kind, fields, language, file_name, mime, size, path, show_name) values ('Named', 'notes', '{Q413}', 'en', 'n.pdf', 'application/pdf', 10, 'files/12121212-1111-1111-1111-111111111111.pdf', true) returning uploader_name") == ['Dora']
       and q('d', "update noema_vault_files set show_name = false where title = 'Named' returning coalesce(uploader_name, '-')") == ['-'], '“show my name”: the name of the People page when there is no profile; off again: anonymous')
    ok(q('d', "insert into noema_vault_files (title, kind, subject, language, file_name, mime, size, path) values ('x', 'other', 'physics', 'el;ru', 'g.pdf', 'application/pdf', 10, 'files/77777777-1111-1111-1111-111111111111.pdf')", expect_error=True), 'languages are codes separated by commas')
    for n in '78': q('e', f"insert into noema_chat_files (path, room, name, mime, size) values ('rooms/{g}/{n * 8}-2222-2222-2222-222222222222.pdf', '{g}', 'a.pdf', 'application/pdf', 20971520)")
    ok(q('e', "insert into noema_vault_files (title, university, department, course, year, semester, kind, subject, language, file_name, mime, size, path) values ('big', 'Uni', 'Dept', 'Course', 2024, 1, 'notes', 'biology', 'en', 'g.pdf', 'application/pdf', 20971520, 'files/77777777-1111-1111-1111-111111111111.pdf')", expect_error=True), 'the 50 MB count the vault and the files sent in conversations together')
    # 🧭 the fields of the vault (§13b)
    ok(q('d', "select fields from noema_vault where title = 'Glossary'") == ['{Q413}'], 'an app from before the fields sends a subject: it becomes its field (physics → Q413)')
    ok(q('d', "select names->>'el' from noema_vault_fields where id = 'Q1120908'") == ['Ιατρική φυσική'] and set(q('d', "select unnest(parents) from noema_vault_fields where id = 'Q1120908'")) >= {'Q413', 'Q11190'}, 'the seed: Medical physics, in Greek too, under Physics and under Medicine')
    ok(q('d', "select noema_vault_field_propose('ιατρική φυσική', 'el')") == ['Q1120908'], 'proposing a known name (any language, any case) gives the known field')
    u = q('d', "select noema_vault_field_propose('Quantum biology of birds', 'en', array['Q7100', 'nope'])")[0]
    ok(u.startswith('u_') and q('d', f"select status, parents from noema_vault_fields where id = '{u}'") == ['proposed|{Q7100}'] and q('e', f"select count(*) from noema_vault_fields where id = '{u}'") == ['0'], 'a new field is proposed (unknown parents dropped); only its proposer sees it')
    ok(q('d', f"insert into noema_vault_files (title, kind, fields, language, file_name, mime, size, path) values ('Birds', 'notes', array['{u}', 'Q7100'], 'en', 'g.pdf', 'application/pdf', 10, 'files/88888888-1111-1111-1111-111111111111.pdf') returning cardinality(fields)") == ['2']
       and q('e', f"insert into noema_vault_files (title, kind, fields, language, file_name, mime, size, path) values ('x', 'notes', array['{u}'], 'en', 'g.pdf', 'application/pdf', 10, 'files/99999999-1111-1111-1111-111111111111.pdf')", expect_error=True)
       and q('e', "insert into noema_vault_files (title, kind, language, file_name, mime, size, path) values ('x', 'notes', 'en', 'g.pdf', 'application/pdf', 10, 'files/99999999-1111-1111-1111-111111111111.pdf')", expect_error=True), 'the proposer files under it at once; others cannot; a file needs a field')
    ok(q('d', "select noema_vault_fields_queue(array['en'])", expect_error=True) and q('d', "select noema_vault_fields_save('[]')", expect_error=True), 'only admins see the queue and change fields')
    psql(f"insert into noema_admins (user_id) values ('{P['a']}')")
    qq = json.loads(q('a', "select noema_vault_fields_queue(array['en', 'el'], 5)")[0])
    ok([x['id'] for x in qq['proposed']] == [u] and qq['proposed'][0]['titles'] == ['Birds'] and qq['counts']['untranslated'] > 0 and all('el' in x['missing'] for x in qq['untranslated']), 'the queue: the proposal with its files, and fields missing a name')
    ok(q('a', f"select noema_vault_fields_save('[{{\"id\": \"Q413\", \"parents\": [\"Q1120908\"]}}]')", expect_error=True), 'a parent below the field is refused (the graph stays a DAG)')
    q('a', f"select noema_vault_fields_save('[{{\"id\": \"{u}\", \"names\": {{\"en\": \"Quantum biology\", \"el\": \"Κβαντική βιολογία\"}}, \"add_parents\": [\"Q413\"], \"status\": \"accepted\"}}]')")
    ok(q('e', f"select names->>'el', parents from noema_vault_fields where id = '{u}'") == ['Κβαντική βιολογία|{Q413,Q7100}'], 'Claude accepts it with its names and one more parent: everybody sees it')
    nid = json.loads(q('a', "select noema_vault_fields_save('[{\"names\": {\"en\": \"Bird biology\"}, \"parents\": [\"Q420\"]}]')")[0])['saved'][0]
    q('a', f"select noema_vault_fields_save('[{{\"id\": \"{u}\", \"merge_into\": \"{nid}\"}}]')")
    ok(q('d', "select fields from noema_vault where title = 'Birds'") == ['{' + nid + ',Q7100}'] or q('d', "select fields from noema_vault where title = 'Birds'") == ['{Q7100,' + nid + '}'], 'a merge moves the files to the other field')
    ok(q('e', f"select status, merged_into from noema_vault_fields where id = '{u}'") == [] and 'Quantum biology' in q('e', f"select array_to_string(aliases, '|') from noema_vault_fields where id = '{nid}'")[0], '…and its names become the other’s aliases (search still finds it)')
    ok(psql("select count(*) from noema_vault_fields", role='anon', expect_error=True) or psql("select count(*) from noema_vault_fields", role='anon') == ['0'], 'signed-out visitors read no fields')
    ok(psql("select count(*) from noema_people", role='anon') == ['0'] and psql("select count(*) from noema_messages", role='anon') == ['0'], 'signed-out visitors see no one and nothing')
    # ⚑ problem reports (§15): the reporter sends and sees their own; the admins see, answer and delete all of them
    shot = 'data:image/jpeg;base64,' + 'QUJD' * 10
    rid = q('d', f"insert into noema_error_reports (kind, note, route, subject, item, locator, shot, app_version, status, admin_note) values ('content', 'the answer should be B', '#/s/ch01-s01', 'demo-physics', 'ex:ch01-e001', '{{\"v\":1,\"item\":{{\"exercise\":\"ch01-e001\"}}}}', '{shot}', '1.0.0', 'fixed', 'sneaky') returning id")[0]
    ok(q('d', f"select status, admin_note is null, reporter_email, subject from noema_error_reports where id = '{rid}'") == ['new|t|' + PE['d'] + '|demo-physics'], 'a report: sent as new (status and answer are not the reporter’s), with the reporter’s e-mail filled in by the server')
    ok(q('e', "select count(*) from noema_error_reports") == ['0'] and q('a', f"select count(*) from noema_error_reports where id = '{rid}'") == ['1'], 'other people never see a report; the admins see every one')
    ok(q('d', f"update noema_error_reports set status = 'fixed' where id = '{rid}' returning 1") == [] and q('d', f"delete from noema_error_reports where id = '{rid}' returning 1") == [] and q('e', f"update noema_error_reports set status = 'fixed' where id = '{rid}' returning 1") == [], 'the reporter cannot change or delete a report once sent; others not even see it')
    q('a', f"update noema_error_reports set status = 'fixed', admin_note = 'fixed the answer', fixed_in = 'abc123', note = 'changed' where id = '{rid}'")
    ok(q('d', f"select status, admin_note, fixed_in, note from noema_error_reports where id = '{rid}'") == ['fixed|fixed the answer|abc123|the answer should be B'], 'an admin answers it (status, note, fix); what the reporter wrote stays as it was')
    ok(q('d', "insert into noema_error_reports (kind, shot) values ('other', 'data:text/html;base64,PHNjcmlwdD4=')", expect_error=True) and q('d', "insert into noema_error_reports (kind) values ('nonsense')", expect_error=True), 'a screenshot is only a data:image URL; the kind one of the list')
    ok(q('d', "insert into noema_error_reports (reporter, kind) values ('" + P['e'] + "', 'other') returning reporter = auth.uid()", expect_error=True) or q('d', "insert into noema_error_reports (reporter, kind) values ('" + P['e'] + "', 'other') returning reporter = auth.uid()") == ['t'], 'nobody reports in someone else’s name')
    ok(psql("select count(*) from noema_error_reports", role='anon', expect_error=True) or psql("select count(*) from noema_error_reports", role='anon') == ['0'], 'signed-out visitors read no reports')
    q('a', f"delete from noema_error_reports where id = '{rid}'")
    ok(q('d', f"select count(*) from noema_error_reports where id = '{rid}'") == ['0'], 'an admin deletes a report')
    # 20) the index of sources (RAG): shared or mine, the jobs and their items are the reader's own, revisions
    sha = 'e' * 64
    sidr = psql(f"insert into noema_rag_sources (sha256, title, status) values ('{sha}', 'Book', 'ready') returning id", A, EA)[0]
    ok(psql(f"select count(*) from noema_rag_sources where id = '{sidr}'", B, EB) == ['1'], 'rag: a shared source is seen by every account')
    psql("insert into noema_rag_chunks (source_id, ord, page_from, page_to, content) select '" + sidr + "', g, g + 1, g + 1, 'chunk ' || g from generate_series(0, 3) g", A, EA)
    ok(psql(f"insert into noema_rag_chunks (source_id, ord, page_from, page_to, content) values ('{sidr}', 9, 1, 1, 'x')", B, EB, expect_error=True), 'rag: only the owner writes its chunks')
    job = psql("insert into noema_rag_jobs (mode) values ('range') returning id", A, EA)[0]
    ok(psql(f"select public.noema_rag_job_scope('{job}', '{sidr}', 1, 2)", A, EA) == ['2'], 'rag: a range job covers the chunks of its pages')
    ok(psql(f"insert into noema_rag_job_items (job_id, source_id, ord, page_from, page_to) values ('{job}', '{sidr}', 3, 4, 4)", B, EB, expect_error=True), 'rag: nobody adds items to another account’s job')
    psql(f"""select public.noema_rag_job_seen('{job}', '[{{"source_id":"{sidr}","ord":0,"page_from":1,"page_to":1}},{{"source_id":"{sidr}","ord":3,"page_from":4,"page_to":4}}]'::jsonb)""", A, EA)
    ok(psql(f"select ord, read_at is not null from noema_rag_job_items where job_id = '{job}' order by ord", A, EA) == ['0|t', '1|f'], 'rag: a range job stamps its own chunks only (no new items outside its pages)')
    ok(psql(f"select public.noema_rag_job_seen('{job}', '[{{\"source_id\":\"{sidr}\",\"ord\":1,\"page_from\":2,\"page_to\":2}}]'::jsonb)", B, EB) == ['0'], 'rag: nobody stamps another account’s job')
    psql(f"update noema_rag_sources set status = 'awaiting_text' where id = '{sidr}'", A, EA); psql(f"update noema_rag_sources set status = 'ready', revision = 99 where id = '{sidr}'", A, EA)
    ok(psql(f"select revision from noema_rag_sources where id = '{sidr}'", A, EA) == ['2'], 'rag: back to step 1 is a new revision (and nobody sets it by hand)')
    psql(f"update noema_rag_sources set visibility = 'private' where id = '{sidr}'", A, EA)
    ok(psql(f"select count(*) from noema_rag_sources where id = '{sidr}'", B, EB) == ['0'] and psql(f"select count(*) from noema_rag_chunks where source_id = '{sidr}'", B, EB) == ['0'], 'rag: a private source and its chunks are the owner’s only')
finally:
    subprocess.run(as_pg + [f'{BIN}/pg_ctl', '-D', data, 'stop', '-m', 'immediate'], capture_output=True)
    shutil.rmtree(data, ignore_errors=True)
print('\n' + (f'{fails} FAILED' if fails else 'ALL PASSED')); sys.exit(1 if fails else 0)
