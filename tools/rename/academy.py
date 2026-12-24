#!/usr/bin/env python3
"""The rename noema-lite → Noema Academy (noema-academy, noema-academy.com), in ONE pass, right before the production
release (ADR 032 kept the identifiers; docs/rename/NOEMA_ACADEMY.md is the whole plan, the cluster and the accounts too).

    python3 tools/rename/academy.py plan      what would change: counts per rule and per area, nothing written
    python3 tools/rename/academy.py apply     rewrite every tracked text file, patch the legacy readers, regenerate
                                              (contracts, e-mails, the directives register), then verify
    python3 tools/rename/academy.py verify    no old name left outside the allow-list, and the repository's checks pass
    python3 tools/rename/academy.py verify --quick   the leftover scan only

apply refuses a dirty working tree and the default branch: run it on the release branch, read `git diff --stat`, commit.
The rules are ordered, most specific first; each is a plain string replacement (no regular expressions), so the plan's
counts are exact. What stays on purpose (the data already on learners' devices, the history of the decision) is in KEEP.
"""
import json, os, subprocess, sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SELF = 'tools/rename/'
ADR_SLUG = '-identifiers-noema-academy.md'   # docs/adr/NNN-…: the next free number when apply runs

# ── the addresses (docs/rename/NOEMA_ACADEMY.md §2) ─────────────────────────────────────────────────────────────────
HOSTS = [
    ('api.noema-staging.anr.4kq.net', 'api-staging.noema-academy.com'),   # institutions API, staging
    ('noema-staging.anr.4kq.net', 'staging.noema-academy.com'),           # app + connector, staging
    ('api.noema.anr.4kq.net', 'api.noema-academy.com'),                   # institutions API, production
    ('noema.anr.4kq.net', 'noema-academy.com'),                           # app + connector, production
    ('noema-api.4kq.net', 'auth.noema-academy.com'),                      # the Supabase gateway (auth, rest, storage)
    ('noema-lite.netlify.app', 'noema-academy.com'),                      # the old site: schema $ids, xAPI IRIs, problem types
    ('api.noema-lite.app', 'api.noema-academy.com'),                      # the generated OpenAPI's server
    ('noema-lite.example.com', 'noema-academy.example.com'),
]

# ── what people read: the name, not the identifier (ADR 032) ────────────────────────────────────────────────────────
# (file prefix, old, new) — applied before the identifier rules, only in these files
PROSE = [
    ('legal/', 'noema-lite', 'Noema Academy'),
    ('tools/i18n/emails.js', '#7b8794;">noema-lite</p>', '#7b8794;">Noema Academy</p>'),
    ('cloud/email/', '#7b8794;">noema-lite</p>', '#7b8794;">Noema Academy</p>'),
    ('tools/plugins.py', "'displayName': 'noema-lite'", "'displayName': 'Noema Academy'"),
    ('README.md', '# noema-lite\n', '# Noema Academy\n'),
]

# ── the identifiers ────────────────────────────────────────────────────────────────────────────────────────────────
IDS = [
    ('HttpsNoemaLiteNetlifyApp', 'HttpsNoemaAcademyCom'),   # type names generated from the schema $ids
    ('NoemaLite', 'NoemaAcademy'),
    ('noema-lite', 'noema-academy'),                         # repo, npm package, connector + plugin ids, Weblate, formats…
]

# ── kept on purpose ────────────────────────────────────────────────────────────────────────────────────────────────
# Tokens protected everywhere: the browser databases already on learners' devices (renaming them = copying every
# device's data at release, for no reader) and the backup format of files people already keep (read as an old format).
PROTECT = ["'noema-lite-search'", '`noema-lite-search`', 'noema-lite-search)', '"noema-lite-search"',
           "APP_DB = Object.freeze({\n  name: 'noema-lite',", 'IndexedDB ("noema-lite"', 'IndexedDB "noema-lite"', 'IndexedDB `noema-lite`', '("noema-lite", src/adapters', '(default: the app\'s own, "noema-lite"']
# Files never rewritten: the decision's own history (updated by hand in the release PR) and this tool.
SKIP_FILES = {'docs/adr/032-name-noema-academy.md'}
SKIP_PREFIX = (SELF, 'docs/rename/', 'docs/audits/directives.json', 'docs/audits/toc.md', 'docs/audits/risky.md')
# Where an old name may still be written after the rename (verify's allow-list): path prefix → why
KEEP = {
    'docs/adr/032-name-noema-academy.md': 'the decision as it was taken (its See line points to the new ADR)',
    ADR_SLUG: 'the new ADR names the old identifiers it replaces',
    'docs/rename/': 'the rename plan',
    SELF: 'this tool',
    'docs/audits/directives_review.json': 'the "merged" reasons name the rename',
}
# Tokens that may stay anywhere (verify removes them from a line before it looks for an old name): the protected device
# data above, and the legacy readers patched below.
LEGACY = PROTECT + ["'noema-lite-backup'", "then noema-lite (renamed Noema Academy", "the earlier name `noema-lite`"]
# (file, line) pairs kept whole: a protected token above that spans two lines
KEEP_LINES = {('src/adapters/browser/storage.ts', "  name: 'noema-lite',")}
OLD = ['noema-lite', 'NoemaLite', '4kq.net']

# ── the legacy readers: after the rename, the old backup format is an old format like learning-quest's ────────────
PATCHES = [
    ('src/composition/shell/migrate.ts',
     "/** the app's names before it was renamed noema-academy (learning-quest) */",
     "/** the app's earlier names: learning-quest, then noema-lite (renamed Noema Academy, ADR {ADR}) */"),
    ('src/composition/shell/migrate.ts',
     "backupFormats: Object.freeze(['learning-quest-backup']),",
     "backupFormats: Object.freeze(['learning-quest-backup', 'noema-lite-backup']),"),
    ('tools/db_sync.py',
     "LEGACY_BACKUP_FORMATS = ('learning-quest-backup',)   # files written before the app was renamed noema-academy",
     "LEGACY_BACKUP_FORMATS = ('learning-quest-backup', 'noema-lite-backup')   # files of the app's earlier names (ADR {ADR})"),
]

PATCHES += [
    ('config.js', '(the identifiers stay noema-academy: docs/adr/032)', '(the identifiers: docs/adr/{ADR})'),
    ('README.md', "browser storage (`noema1:…` keys, IndexedDB `noema-lite`),",
     "browser storage (`noema1:…` keys; the IndexedDB keeps the earlier name `noema-lite`, ADR {ADR}),"),
]

MERGED_REASON = ("renamed noema-lite → noema-academy / Noema Academy and the hosts → noema-academy.com (ADR {ADR}, the owner's "
                 "full rename asked 2026-12-22 20:28 UTC); the sentence is otherwise word for word")


def sh(*cmd, check=True, capture=False):
    r = subprocess.run(cmd, cwd=ROOT, text=True, capture_output=capture)
    if check and r.returncode: sys.exit(f'✗ {" ".join(cmd)} exited {r.returncode}\n{(r.stdout or "")[-3000:]}{(r.stderr or "")[-3000:]}')
    return r


def files():
    out = sh('git', 'ls-files', '-z', capture=True).stdout.split('\0')
    for f in out:
        if not f or f in SKIP_FILES or f.startswith(SKIP_PREFIX): continue
        p = os.path.join(ROOT, f)
        if os.path.islink(p) or not os.path.isfile(p): continue
        try:
            with open(p, encoding='utf-8', newline='') as fh: yield f, fh.read()
        except (UnicodeDecodeError, OSError):
            continue   # binary


def rewrite(path, text):
    """→ (new text, {rule: count})"""
    counts = {}
    def rep(t, old, new, key):
        n = t.count(old)
        if n: counts[key] = counts.get(key, 0) + n
        return t.replace(old, new) if n else t
    guards = {}
    for i, tok in enumerate(PROTECT):
        if tok in text:
            g = f'\0KEEP{i}\0'
            guards[g] = tok
            text = text.replace(tok, g)
    for pre, old, new in PROSE:
        if path.startswith(pre): text = rep(text, old, new, f'prose {old!r} → {new!r}')
    for old, new in HOSTS:
        text = rep(text, old.replace('.', '\\.'), new.replace('.', '\\.'), f'host (in a regular expression) {old} → {new}')
        text = rep(text, old, new, f'host {old} → {new}')
    for old, new in IDS: text = rep(text, old, new, f'id {old} → {new}')
    for g, tok in guards.items(): text = text.replace(g, tok)
    if guards: counts['kept (device data / format)'] = sum(text.count(t) for t in guards.values())
    return text, counts


def area(f):
    return f.split('/')[0] if '/' in f else '(root)'


def plan(write=False):
    per_rule, per_area, changed = {}, {}, []
    for f, text in files():
        new, counts = rewrite(f, text)
        if new == text: continue
        changed.append(f)
        for k, n in counts.items(): per_rule[k] = per_rule.get(k, 0) + n
        per_area[area(f)] = per_area.get(area(f), 0) + 1
        if write:
            with open(os.path.join(ROOT, f), 'w', encoding='utf-8', newline='') as fh: fh.write(new)
    print(f'{len(changed)} files change')
    for k, n in sorted(per_rule.items(), key=lambda x: -x[1]): print(f'  {n:6}  {k}')
    print('by area: ' + ', '.join(f'{a} {n}' for a, n in sorted(per_area.items(), key=lambda x: -x[1])))
    return changed


OLD_032_TITLE = 'The app is called Noema Academy (the identifiers stay noema-lite)'
NEW_032_TITLE = 'The app is called Noema Academy (the identifiers followed in ADR {ADR})'


def adr_number():
    d = os.path.join(ROOT, 'docs', 'adr')
    mine = [f for f in os.listdir(d) if f.endswith(ADR_SLUG)]
    if mine: return mine[0][:3]
    return f"{max(int(f[:3]) for f in os.listdir(d) if f[:3].isdigit()) + 1:03d}"


def adr(n):
    """docs/rename/ADR_DRAFT.md → docs/adr/NNN-identifiers-noema-academy.md, its index row, ADR 032's See line"""
    import datetime
    d = os.path.join(ROOT, 'docs', 'adr')
    text = open(os.path.join(ROOT, 'docs', 'rename', 'ADR_DRAFT.md'), encoding='utf-8').read()
    text = text.replace('NNN', n).replace('RELEASE_DATE', datetime.date.today().isoformat())
    open(os.path.join(d, n + ADR_SLUG), 'w', encoding='utf-8').write(text)
    title = text.split('\n', 1)[0].split(' · ', 1)[1]
    idx = os.path.join(d, 'README.md')
    rows = open(idx, encoding='utf-8').read().rstrip('\n') + f'\n| [{n}]({n}{ADR_SLUG}) | {title} | accepted |\n'
    open(idx, 'w', encoding='utf-8').write(rows)
    p = os.path.join(d, '032-name-noema-academy.md')
    t = open(p, encoding='utf-8').read()
    old = '* **See:** docs/i18n.md'
    if t.count(old) != 1: sys.exit('✗ ADR 032: See line not found')
    t = t.replace(old, f'* **See:** ADR {n} (replaces the second point: the identifiers are renamed too), docs/i18n.md')
    t = t.replace(OLD_032_TITLE, NEW_032_TITLE.replace('{ADR}', n), 1)
    open(p, 'w', encoding='utf-8').write(t)
    rows = open(idx, encoding='utf-8').read()
    row = OLD_032_TITLE.replace('noema-lite', 'noema-academy')   # the index went through the identifier rule
    if rows.count(row) != 1: sys.exit('✗ ADR index: the row of ADR 032 not found')
    open(idx, 'w', encoding='utf-8').write(rows.replace(row, NEW_032_TITLE.replace('{ADR}', n)))
    print(f'  ADR {n} written, ADR 032 points to it')


def patch(n):
    for f, old, new in PATCHES:
        old, new = old.replace('{ADR}', n), new.replace('{ADR}', n)
        p = os.path.join(ROOT, f)
        t = open(p, encoding='utf-8').read()
        if t.count(old) != 1: sys.exit(f'✗ patch {f}: expected the line once\n  {old}')
        open(p, 'w', encoding='utf-8').write(t.replace(old, new))
        print(f'  patched {f}')


def directives(gone_before, n):
    """the agent docs' sentences that only changed by the name are listed as merged (CLAUDE.md), then the register refreshed"""
    sys.path.insert(0, os.path.join(ROOT, 'tools'))
    import doc_directives as dd   # noqa: E402
    reg = json.load(open(os.path.join(dd.OUT, 'directives.json'), encoding='utf-8'))
    _, now, _ = dd.build()
    have = {e['hash'] for e in now}
    gone = [e['id'] for e in reg['entries'] if e['hash'] not in have]
    gone += [i for i, hs, f, ln in reg.get('other_units', []) if hs not in have]
    gone = [i for i in gone if i not in gone_before]
    rev = json.load(open(dd.REVIEW, encoding='utf-8'))
    for i in gone: rev.setdefault('merged', {})[i] = MERGED_REASON.replace('{ADR}', n)
    with open(dd.REVIEW, 'w', encoding='utf-8') as fh: fh.write(json.dumps(rev, ensure_ascii=False, indent=1) + '\n')
    print(f'  {len(gone)} register units changed only by the name → merged')
    sh(sys.executable, 'tools/doc_directives.py')


def gone_now():
    sys.path.insert(0, os.path.join(ROOT, 'tools'))
    import doc_directives as dd   # noqa: E402
    reg = json.load(open(os.path.join(dd.OUT, 'directives.json'), encoding='utf-8'))
    _, now, _ = dd.build()
    have = {e['hash'] for e in now}
    return {e['id'] for e in reg['entries'] if e['hash'] not in have} | {i for i, hs, f, ln in reg.get('other_units', []) if hs not in have}


def leftovers():
    bad = []
    r = sh('git', 'grep', '-n', '-I', '-F', *sum((['-e', o] for o in OLD), []), check=False, capture=True)
    for line in r.stdout.splitlines():
        f = line.split(':', 1)[0]
        if any(f.startswith(k) or f.endswith(k) for k in KEEP): continue
        if f.startswith(('docs/audits/directives.json', 'docs/audits/toc.md', 'docs/audits/risky.md')): continue   # generated from the docs
        rest = line.split(':', 2)[2]
        if (f, rest) in KEEP_LINES: continue
        for tok in LEGACY: rest = rest.replace(tok, '')
        if any(o in rest for o in OLD): bad.append(line[:220])
    return bad


def verify(quick=False):
    bad = leftovers()
    for b in bad[:80]: print('✗ left: ' + b)
    print(f'{len(bad)} old name(s) left outside the allow-list')
    if bad: return 1
    if quick: return 0
    steps = [
        ['npm', 'run', 'typecheck'], ['npm', 'run', 'lint'], ['npm', 'run', 'format:check'], ['npm', 'run', 'test:unit'],
        ['npm', 'run', 'test:gen'], ['npm', 'run', 'build'],
        [sys.executable, 'tools/build.py', 'site', 'bundle', 'skill', 'plugins'],
        [sys.executable, 'tools/doc_directives.py', '--check'], [sys.executable, 'tests/plan_institutions.py'],
        [sys.executable, 'tests/adr_index.py'], [sys.executable, 'tests/compliance_file.py'],
        ['node', 'tools/i18n/check.js'], ['node', 'tests/i18n.js'], [sys.executable, 'tests/weblate_tools.py'],
    ]
    failed = []
    for s in steps:
        r = sh(*s, check=False, capture=True)
        print(('✓ ' if r.returncode == 0 else '✗ ') + ' '.join(s))
        if r.returncode: failed.append(s); print((r.stdout + r.stderr)[-2500:])
    print('then: bash tests/run_e2e.sh (the browser suites) before merging')
    return 1 if failed else 0


def apply():
    if sh('git', 'status', '--porcelain', capture=True).stdout.strip(): sys.exit('✗ the working tree is not clean')
    if sh('git', 'rev-parse', '--abbrev-ref', 'HEAD', capture=True).stdout.strip() in ('main', 'master'): sys.exit('✗ run it on a release branch, not main')
    sh('npm', 'run', 'contracts', '--silent')   # the generated contracts the register's TypeScript half imports
    before = gone_now()   # units already gone before the rename are not the rename's to approve
    n = adr_number()
    plan(write=True)
    patch(n)
    adr(n)
    sh('npx', 'prettier', '--write', '--log-level', 'warn', 'src')   # longer names can re-wrap a line
    print('regenerating …')
    sh('npm', 'run', 'contracts', '--silent')    # schema $ids → src/contracts/generated
    sh('npm', 'run', 'gen', '--silent')          # the OpenAPI and the SDK
    sh('node', 'tools/i18n/build.js')            # e-mails from the catalogs
    directives(before, n)
    return verify()


if __name__ == '__main__':
    cmd = sys.argv[1] if len(sys.argv) > 1 else 'plan'
    if cmd == 'plan': plan(); print('\nleft after the rename (allow-list):'); [print(f'  {k}: {v}') for k, v in KEEP.items()]
    elif cmd == 'apply': sys.exit(apply())
    elif cmd == 'verify': sys.exit(verify(quick='--quick' in sys.argv))
    else: sys.exit(__doc__)
