#!/usr/bin/env python3
"""The register of every rule and directive in the docs an agent reads (docs/audits/directives.json), built by script so
nobody retypes a sentence: the text stays in its doc and the register holds where it is, a hash, its first words and its
labels (topic, rule ids, the pipeline steps that name its doc). The token audit (docs/audits/token-usage-2026-12.md) and,
later, the loss test use it: every directive of the register must still exist, by hash, in the docs.

    python3 tools/doc_directives.py                write docs/audits/directives.json, toc.md and risky.md
    python3 tools/doc_directives.py --check        exit 1 if a directive of the committed register is gone from every doc
    python3 tools/doc_directives.py --stats        counts only

Every sentence (and list item, table row and code line) of every doc in scope is split out and kept, directive or not, so the
coverage is total by construction: the script proves that the units of each doc put back together give the doc's text.
Corrections from the review go in docs/audits/directives_review.json (ids to add or drop as directives, topic labels)."""
import glob, hashlib, json, os, re, subprocess, sys, zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'docs', 'audits')
REVIEW = os.path.join(OUT, 'directives_review.json')

# who loads each doc, and when (docs/audits/token-usage-2026-12.md §1)
ALWAYS = 'always (every turn of a connector session)'
SKILL = 'once, when the skill triggers'
READ = 'when the agent reads it (skill references/, connector guide)'
NOT_SHIPPED = 'not shipped to agents (repository docs)'

def scope():
    """(path, loaded) of every doc in scope: the skills, what the skill zips ship as references, the contract, the docs."""
    files = []
    for f in sorted(glob.glob(os.path.join(ROOT, 'skill', '*', 'SKILL.md'))): files.append((f, SKILL))
    for f in sorted(glob.glob(os.path.join(ROOT, 'skill', '*', 'references', '**', '*.md'), recursive=True)): files.append((f, 'per pipeline step (the step names it)'))
    shipped = set()
    for z in ('noema-pack-builder', 'noema-language-builder', 'noema-tutor'):
        p = os.path.join(ROOT, 'dist', z + '.zip')
        if os.path.exists(p):
            for n in zipfile.ZipFile(p).namelist():
                if n.endswith('.md') or n.endswith('.txt') and '/briefs/' in n: shipped.add(os.path.basename(n))
    rest = [os.path.join(ROOT, 'skill', 'noema-pack-builder', 'LANGUAGES.md'), os.path.join(ROOT, 'tools', 'CONTENT_SPEC.md'),
            os.path.join(ROOT, 'tools', 'lang_sources', 'AGENT_BRIEF.md')] + sorted(glob.glob(os.path.join(ROOT, 'tools', 'lang_sources', 'briefs', '*.txt')))
    for f in rest: files.append((f, READ))
    for f in sorted(glob.glob(os.path.join(ROOT, 'docs', '*.md'))):
        files.append((f, READ if os.path.basename(f) in shipped or not shipped else NOT_SHIPPED))
    for f in sorted(glob.glob(os.path.join(ROOT, 'docs', 'library', '*.md'))): files.append((f, READ))   # LIBRARY_ENGINES.md in the skill
    return [(os.path.relpath(f, ROOT).replace(os.sep, '/'), w) for f, w in files if os.path.exists(f)]

TRIGGER = re.compile(r"\b(never|always|must|only|first|before|refuse[sd]?|not|no|don['’]t|do not|cannot|mandatory|required|"
                     r"forbidden|binding|exactly|at least|at most|stop|every|each|should|needs?|has to|have to|instead|errors?|warnings?|unique|enforced|checked|keeps?|gets?|is shown|are shown|once|then)\b|[≥≤]|>=|<=|\bhard rule\b", re.I)
IMPERATIVE = re.compile(r"^[*_`>\s]*(?:\d+[.)]\s*|[-*+]\s+)?[*_]*(?:write|use|read|put|give|call|run|add|keep|make|check|pick|ask|list|save|upload|plan|mark|show|tell|choose|start|fix|include|record|name|split|translate|search|look|find|open|set|pass|avoid|prefer|follow|explain|place|cite|solve|draw|build|zip|copy|move|leave|state|say|test|hand|link|stop|wait|repeat|research|treat|turn|replace|label|count|reach|aim|let|go|do|be|get|take|send|map|merge|drop|skip|register|embed|note|apply|prepare|review|agree|decide|cover|mention|attach|quote|answer|teach|cut|fetch|download|ship|rebuild|re-run|rerun|retry|show)\b", re.I)
RULE = re.compile(r"\b(Q1[0-2][a-z]?|Q[0-9][a-z]?|D[12]?[0-9](?:[–-]D?[0-9]+)?|R[1-3]|A[1-9])\b|`?\b((?:pack|theory|concept|glossary|map|exercise|lang|sim|section)\.[a-zA-Z_*]+)\b")
DATE = re.compile(r"\b20[2-3][0-9]-[01][0-9]-[0-3][0-9]\b")
TOPICS = [   # (label, pattern on the sentence and its headings) — the first that matches wins
    ('gradual introduction (Q0)', r'\bQ0\b|gradual|before it is taught|introduc|concept ladder|map\.concepts|map\.known|one focus'),
    ('glossary & ontology (Q11)', r'glossar|ontolog|acronym|\bcards?\b|Q11'),
    ('translations', r'translat|\btr\.|locale|i18n'),
    ('language bridges (文A)', r'bridge|文A'),
    ('language courses (D/R rules)', r'\bD[12]?[0-9]\b|\bR[1-3]\b|facade|phenomen|typolog|native language|polyglot|language course|lang_'),
    ('interactive activities & engines (Q9, Q10)', r'interactive|minigame|activity|activities|engine|sim-spec|html-app|h5p|py-module|wasm|Q9|Q10|game'),
    ('pictures (VISUAL)', r'picture|image|figure|diagram|img_|region|licen[cs]e'),
    ('media & animations', r'video|animation|audio|media'),
    ('exercises & quality rules (Q1–Q8, Q12)', r'exercise|question|answer|option|distractor|difficulty|recall|\bQ[1-8]\b|Q12|leak|blind|review'),
    ('knowledge map', r'knowledge map|map/ch|\bmap\b'),
    ('sources & RAG', r'source|pdf|chunk|ledger|index|rag\b|page'),
    ('roadmaps & curricula', r'roadmap|curricul|step|level'),
    ('pipeline & model handoff', r'pipeline|handoff|segment|opus|sonnet|subagent|flow'),
    ('upload & saving', r'upload|curl|finish_upload|save|zip'),
    ('tutor mode', r'tutor'),
    ('validation & checks', r'validat|check|make_pack|refus|audit'),
    ('pack format & schema', r'json|schema|field|chapter|section|block'),
]
TOPICS = [(l, re.compile(p, re.I)) for l, p in TOPICS]

def norm(s):
    """the text of a unit for its hash: whitespace collapsed (re-wrapping a paragraph or moving it does not change it)"""
    return re.sub(r'\s+', ' ', s).strip()

def h(s): return hashlib.sha256(norm(s).encode('utf-8')).hexdigest()[:16]

SENT = re.compile(r'(?<=[.!?…])["”’)]*\s+(?=[A-Z0-9*`"“«(\[_>✓✗❌⚠🌍文Α-ΩА-Я])')

def sentences(block):
    """a block of text → its sentences (a cut only after . ! ? … followed by a space and a capital, a digit or a marker)"""
    out, last = [], 0
    for m in SENT.finditer(block):
        cut = m.start() + len(m.group(0)) - len(m.group(0).lstrip()) if False else m.end()
        piece = block[last:m.start()] + block[m.start():m.end()].rstrip()
        # keep abbreviations together (e.g., i.e., §4.1, v1.2)
        if re.search(r'\b(e\.g|i\.e|cf|vs|etc|no|Fig|fig|approx|incl|resp|St|Dr|Mr|Ms)\.["”’)]*$', piece.strip()): continue
        if re.fullmatch(r'[-*+>\s]*[*_]*(?:\d+[a-z]?|[a-zA-Z]|[ivx]+)\.', block[last:m.start() + 1].strip()): continue   # a list number ("1.", "**3b.") is not a sentence
        out.append(piece.strip()); last = m.end()
    tail = block[last:].strip()
    if tail: out.append(tail)
    return [s for s in out if s]

def covered_text(text):
    """the doc's lines as md_units reads them: fence lines, table separator rows and rules dropped, heading marks and
    blockquote marks taken off (the heading's text stays, it is a unit)"""
    fence = False
    for l in text.split('\n'):
        l = l.rstrip()
        if re.match(r'^\s*(```|~~~)', l): fence = not fence; continue
        if fence: yield l; continue
        if re.match(r'^\s*\|?[\s:|-]+\|[\s:|-]*$', l) and not re.match(r'^\s*#', l): continue
        m = re.match(r'^(#{1,6})\s+(.*)', l)
        if m: yield m.group(2).strip(); continue
        body = re.sub(r'^\s*(?:>\s?)+', '', l)
        if re.match(r'^\s*(-{3,}|\*{3,})\s*$', body): continue
        yield body

LIST = re.compile(r'^\s*(?:[-*+]|\d+[.)])\s+')
def md_units(path, text):
    """a Markdown (or plain text) doc → units (lines a–b, heading path, kind, text). Paragraphs and list items are split into
    sentences; table rows and code lines are units of their own; headings are units too."""
    units, heads, block, start, fence = [], [], [], 0, False
    lines = text.split('\n')
    def flush(end):
        nonlocal block
        if block:
            txt = ' '.join(l.strip() for l in block)
            for s in sentences(txt): units.append((start, end, list(heads), 'text', s))
        block = []
    for i, raw in enumerate(lines, 1):
        line = raw.rstrip()
        if line.lstrip().startswith('```') or line.lstrip().startswith('~~~'):
            flush(i - 1); fence = not fence; continue
        if fence:
            if line.strip(): units.append((i, i, list(heads), 'code', line.strip()))
            continue
        m = re.match(r'^(#{1,6})\s+(.*)', line)
        if m:
            flush(i - 1); lvl = len(m.group(1)); heads[:] = heads[:lvl - 1] + [m.group(2).strip()]
            units.append((i, i, list(heads), 'heading', m.group(2).strip())); continue
        body = re.sub(r'^\s*(?:>\s?)+', '', line)   # blockquote markers are not part of the sentence
        if not body.strip() or re.match(r'^\s*\|?[\s:|-]+\|[\s:|-]*$', body) or re.match(r'^\s*(-{3,}|\*{3,})\s*$', body):
            flush(i - 1); continue
        if body.lstrip().startswith('|'):
            flush(i - 1)
            for s in sentences(body.strip()): units.append((i, i, list(heads), 'table', s))
            continue
        if LIST.match(body): flush(i - 1)
        if not block: start = i
        block.append(body)
    flush(len(lines))
    return units

def ts_pieces():
    """the connector's texts (tools/doc_directives_ts.ts): instructions, tool descriptions, schema descriptions, prompts"""
    r = subprocess.run(['node', '--experimental-strip-types', '--no-warnings', os.path.join(ROOT, 'tools', 'doc_directives_ts.ts')],
                       cwd=ROOT, capture_output=True, text=True, encoding='utf-8', timeout=120)
    if r.returncode: sys.exit('doc_directives_ts.ts failed:\n' + r.stderr[-2000:])
    return json.loads(r.stdout)

def probes(s):
    """short pieces of a sentence to find it in source code: windows of plain words (a ${…} of a template, an escaped quote or a
    line break of the source can sit anywhere, so several windows are tried)"""
    words = s.split(' ')
    for n in (6, 4, 3):
        for k in range(0, max(1, len(words) - n + 1)):
            w = ' '.join(words[k:k + n])
            if len(w) >= 14: yield w
    if len(s) < 14 and s.strip(): yield s.strip()

def locate(src_files, first, s, read):
    """(file, line) of the source that holds s: the tool's own file first, then the others; None when nowhere"""
    order = [first] + [f for f in src_files if f != first]
    for w in probes(s):
        for v in {w, w.replace("'", "\\'"), w.replace('"', '\\"')}:
            for f in order:
                for i, l in enumerate(read(f), 1):
                    if v in l: return f, i
    return None

FILE_TOPIC = [(re.compile(r'docs/library/|INTERACTIVE'), 'interactive activities & engines (Q9, Q10)'),
              (re.compile(r'LANGUAGE|language-packs|lang_sources|noema-language-builder|LANGUAGES\.md|WORD_PARAMETERS|NEW_FRAME|SHELF_AND'), 'language courses (D/R rules)'),
              (re.compile(r'TUTOR|noema-tutor|TUTORING'), 'tutor mode'), (re.compile(r'BRIDGE'), 'language bridges (文A)'),
              (re.compile(r'GLOSSARY'), 'glossary & ontology (Q11)'), (re.compile(r'VISUAL'), 'pictures (VISUAL)'),
              (re.compile(r'MULTIMEDIA|media-scout'), 'media & animations'), (re.compile(r'RAG\.md|noema-sources|SOURCES\.md|source_'), 'sources & RAG'),
              (re.compile(r'CURRICULUM|FROM_SOURCES|roadmap|curricul'), 'roadmaps & curricula')]
def classify(s, heads, path=''):
    trig = sorted({m.group(0).lower() for m in TRIGGER.finditer(s)} | ({'(imperative)'} if IMPERATIVE.match(s) else set()))
    rules = sorted({m.group(1) or m.group(2) for m in RULE.finditer(s)})
    dates = DATE.findall(s)
    ctx = s + ' ' + ' '.join(heads[-2:])
    topic = next((l for p, l in FILE_TOPIC if p.search(path)), None) or next((l for l, p in TOPICS if p.search(ctx)), 'other')
    return trig, rules, dates, topic

FILE_CODE = {}
def code_of(path):
    if path not in FILE_CODE:
        b = os.path.splitext(os.path.basename(path))[0]
        d = os.path.basename(os.path.dirname(path))
        c = (d + '/' + b) if b in ('SKILL', 'index') or d in ('library', 'briefs', 'tools') and b not in ('CONTENT_SPEC', 'AGENT_BRIEF') else b
        FILE_CODE[path] = c
    return FILE_CODE[path]

SPECIAL_DOCS = {'SKILL.md': 'skill/noema-pack-builder/SKILL.md', 'MEDIA_SCOUT.md': 'skill/noema-media-scout/SKILL.md'}   # inside the pack-builder skill
def names_doc(name, path):
    """does a step's doc name (as the skill sees it: SKILL.md, MEDIA_SCOUT.md, references/steps/map.md, references/CONTENT_SPEC.md)
    mean this file of the repository? By the whole path in the skill (skill_path), so references/steps/map.md is never
    docs/library/map.md; a bare name without a folder (an older doc line) still matches by basename"""
    if name in SPECIAL_DOCS: return path == SPECIAL_DOCS[name]
    if '/' in name: return skill_path(path).split(' §')[0] == name and not path.startswith('docs/library/')
    return os.path.basename(path) == name and not path.endswith('/SKILL.md')

def item_rule(lines, a):
    """the rule a line belongs to: the id that opens its list item ("- **D24** …"), so a step that names D24 gets every sentence of it"""
    i = a - 1
    while i > 0 and lines[i].strip() and not re.match(r'\s*(?:[-*]|\d+\.)\s', lines[i]): i -= 1
    m = re.match(r'\s*(?:[-*]|\d+\.)\s+\*\*([A-Z]\d+)\b', lines[i]) if 0 <= i < len(lines) else None
    return m.group(1) if m else None

def step_docs():
    """step id → [(the doc as the skill names it, anchor or None)] from tools/pipelines/steps.json (a range of rules expanded)"""
    S = json.load(open(os.path.join(ROOT, 'tools', 'pipelines', 'steps.json'), encoding='utf-8'))['steps']
    out = {}
    for sid, x in S.items():
        refs, cur = [], None
        for part in re.split(r',\s*', x.get('doc') or ''):
            m = re.match(r'(\S+\.md)\s*(.*)', part.strip())
            if m: cur = m.group(1); refs += [(cur, a) for a in (expand_anchor(m.group(2).strip('" ')) if m.group(2).strip('" ') else [None])]
            elif part.strip() and cur: refs += [(cur, a) for a in expand_anchor(part.strip('" '))]   # "LANGUAGE_RULES.md D14, D16", "D22–D24" → D22, D23, D24
        out[sid] = refs
    return S, out

def build():
    review = json.load(open(REVIEW, encoding='utf-8')) if os.path.exists(REVIEW) else {}
    add, drop, relabel = set(review.get('add', [])), set(review.get('drop', [])), review.get('topics', {})
    hash8 = lambda i: i.rsplit(':', 1)[-1].split('.')[0]
    add_h, drop_h = {hash8(i) for i in add}, {hash8(i) for i in drop}
    relabel_h = {hash8(i): t for i, t in relabel.items()}
    S, sdocs = step_docs()
    files, entries, seen = [], [], {}
    def push(path, a, b, heads, kind, s, block_len, owner=None):
        trig, rules, dates, topic = classify(s, heads, path)
        hs = h(s); base = code_of(path) + ':' + hs[:8]
        n = seen.get(base, 0); seen[base] = n + 1
        eid = base if not n else f'{base}.{n}'
        directive = kind != 'heading' and bool(trig or rules or dates)
        # the review's corrections follow the text, not the file: a sentence moved word for word keeps its hash (its id names the new file)
        if eid in add or hs[:8] in add_h: directive = True
        if eid in drop or hs[:8] in drop_h: directive = False
        steps = [sid for sid, refs in sdocs.items() for f, anchor in refs
                 if names_doc(f, path) and (anchor is None or anchor in ' '.join(heads) or anchor in rules or anchor == owner or anchor.strip('§') in ' '.join(heads))]
        entries.append({'id': eid, 'file': path, 'lines': [a, b], 'hash': hs, 'start': ' '.join(norm(s).split(' ')[:12]), 'text': norm(s),
                        'chars': len(norm(s)), 'block': block_len, 'kind': kind, 'directive': directive, 'triggers': trig,
                        'rules': rules, 'dates': dates, 'topic': relabel.get(eid, relabel_h.get(hs[:8], topic)), 'heading': ' › '.join(heads[-2:]),
                        'steps': sorted(set(steps))})
    for path, loaded in scope():
        text = open(os.path.join(ROOT, path), encoding='utf-8').read()
        units = md_units(path, text)
        # the proof of total coverage: every non-space character of the doc (minus Markdown markers) is in some unit
        got = re.sub(r'\s+', '', ''.join(u[4] for u in units))
        want = re.sub(r'\s+', '', ''.join(covered_text(text)))
        if got != want:   # the units, put back together, are the doc's text (Markdown markers aside): fail rather than miss a sentence
            i = next((k for k in range(min(len(got), len(want))) if got[k] != want[k]), min(len(got), len(want)))
            sys.exit(f'✗ {path}: the units do not cover the doc (first difference at character {i}: doc «{want[max(0, i - 40):i + 40]}» vs units «{got[max(0, i - 40):i + 40]}»)')
        lost = 0
        # block sizes: how long the paragraph or line a unit sits in is (a short rule inside a long block is the risky kind)
        lines = text.split('\n')
        for a, b, heads, kind, s in units:
            blk = sum(len(lines[i - 1]) for i in range(a, b + 1))
            push(path, a, b, heads, kind, s, blk, item_rule(lines, a))
        files.append({'file': path, 'chars': len(text), 'tokens': len(text) // 4, 'loaded': loaded, 'units': len(units),
                      'uncovered_chars': max(lost, 0), 'sha': hashlib.sha256(text.encode()).hexdigest()[:16]})
    # the connector's texts and the pipeline steps
    src_cache = {}
    def src_lines(p):
        if p not in src_cache: src_cache[p] = open(os.path.join(ROOT, p), encoding='utf-8').read().split('\n') if os.path.exists(os.path.join(ROOT, p)) else []
        return src_cache[p]
    ts_files = sorted(os.path.relpath(f, ROOT).replace(os.sep, '/') for d in ('src/connector', 'src/features') for f in glob.glob(os.path.join(ROOT, d, '**', '*.ts'), recursive=True) if not f.endswith('.test.ts'))
    pieces = ts_pieces()
    for x in pieces:
        x['loaded'] = 'when the learner picks the prompt' if x['key'].endswith('.text') else 'with each answer of the tool' if x['key'].endswith('.after') else ALWAYS
    for sid, st in S.items():
        for k in ('title', 'what'):
            if st.get(k): pieces.append({'source': 'tools/pipelines/steps.json', 'key': f'{sid}.{k}', 'text': st[k], 'loaded': 'per pipeline step', 'step': sid})
        for k, v in (st.get('check') or {}).items():
            if isinstance(v, str) and len(v.split()) > 3: pieces.append({'source': 'tools/pipelines/steps.json', 'key': f'{sid}.check.{k}', 'text': v, 'loaded': 'per pipeline step', 'step': sid})
    by_src = {}
    for x in pieces:   # one row per file and way of loading: a tool's after comes with its answers, not on every turn
        lo = x['loaded'] if x['source'] != 'src/connector/prompts.ts' else 'when the learner picks the prompt'
        by_src.setdefault((x['source'], lo), []).append(x)
    for (src, lo), xs in by_src.items():
        total = sum(len(x['text']) for x in xs)
        n = 0
        for x in xs:
            for s in sentences(x['text']):
                at = locate(ts_files, src, s, src_lines) or locate(ts_files, src, sentences(x['text'])[0], src_lines) \
                    or locate([src], src, "'" + x['key'].split('.')[0] + "'", src_lines)   # a short piece: where its text starts, else its declaration (name: '…')
                if not at: sys.exit(f"✗ {x['key']}: cannot find this text in the source ({s[:80]} …)")
                path, ln = at if src.endswith('.ts') else (src, at[1])
                push(path, ln, ln, [x['key']], 'text', s, len(x['text']))
                if x.get('step'): entries[-1]['steps'] = sorted(set(entries[-1]['steps'] + [x['step']]))
                entries[-1]['key'] = x['key']; entries[-1]['loaded'] = lo
                n += 1
        files.append({'file': src, 'chars': total, 'tokens': total // 4, 'loaded': lo,
                      'units': n, 'uncovered_chars': 0, 'sha': None, 'pieces': len(xs)})
    return files, entries, S

def write(files, entries, S):
    os.makedirs(OUT, exist_ok=True)
    d = [e for e in entries if e['directive']]
    reg = {'format': 'noema.directives/v1', 'note': 'GENERATED by tools/doc_directives.py — do not edit; corrections go in directives_review.json',
           'files': files, 'counts': stats(files, entries)}
    slim = lambda e: {k: v for k, v in e.items() if v not in ([], None, '') and k not in ('directive', 'block', 'text')}
    rest = [[e['id'], e['hash'], e['file'], e['lines'][0]] for e in entries if not e['directive']]   # the other units, by id and hash: the review can promote one by id
    with open(os.path.join(OUT, 'directives.json'), 'w', encoding='utf-8') as f:
        f.write('{\n' + ',\n'.join(f'"{k}": ' + json.dumps(v, ensure_ascii=False) for k, v in reg.items()))
        f.write(',\n"entries": [\n' + ',\n'.join(json.dumps(slim(e), ensure_ascii=False) for e in d) + '\n],\n')
        f.write('"other_units": [\n' + ',\n'.join(json.dumps(r, ensure_ascii=False) for r in rest) + '\n]\n}\n')
    # the table of contents
    steps_of = {}
    for sid, refs in step_docs()[1].items():
        for fn, anchor in refs: steps_of.setdefault(fn, []).append(sid + (f' ({anchor})' if anchor else ''))
    rows = ['| File | Chars | ≈ Tokens | Loaded | Units | Directives | Steps that name it |', '|---|---:|---:|---|---:|---:|---|']
    nd = {}
    lo = {x['file']: x['loaded'] for x in files}
    for e in d: k = (e['file'], e.get('loaded') or lo[e['file']]); nd[k] = nd.get(k, 0) + 1
    order = ['always', 'once', 'per', 'with each answer', 'when the agent', 'when the learner', 'not']
    for x in sorted(files, key=lambda x: (order.index(next(k for k in order if x['loaded'].startswith(k))), -x['chars'])):
        bn = os.path.basename(x['file'])
        st = ', '.join(v for fn, vs in steps_of.items() if names_doc(fn, x['file']) for v in vs)
        rows.append(f"| `{x['file']}` | {x['chars']:,} | {x['tokens']:,} | {x['loaded']} | {x['units']:,} | {nd.get((x['file'], x['loaded']), 0):,} | {st} |")
    open(os.path.join(OUT, 'toc.md'), 'w', encoding='utf-8').write(
        '# Table of contents of the docs agents read (GENERATED by tools/doc_directives.py)\n\n'
        'Tokens ≈ characters / 4. "Units": sentences, list items, table rows, code lines and headings. '
        '"Directives": units with a directive word, a rule id or a date of a user rule (docs/audits/directives.json).\n\n' + '\n'.join(rows) + '\n')
    # the riskiest directives: short, strong rules inside long blocks, in docs read on demand
    strong = re.compile(r'\b(never|must|refuse[sd]?|always|mandatory|only|first)\b', re.I)
    shipped = {x['file'] for x in files if not x['loaded'].startswith('not')}
    cand = [e for e in d if e['kind'] == 'text' and e['file'] in shipped and 25 <= e['chars'] <= 260 and strong.search(' '.join(e['triggers'])) and e['block'] >= 1200]
    cand.sort(key=lambda e: -(e['block'] / max(e['chars'], 40)))
    pick, per, seen_h = [], {}, set()
    for e in cand:   # spread over the docs: at most 3 from one file, each rule once
        if per.get(e['file'], 0) >= 3 or e['hash'] in seen_h: continue
        seen_h.add(e['hash'])
        per[e['file']] = per.get(e['file'], 0) + 1; pick.append(e)
        if len(pick) == 30: break
    out = ['# The riskiest directives (GENERATED by tools/doc_directives.py)', '',
           'Short rules with a strong word (never, must, refuse, always, only, first) inside a long paragraph or line: the easiest to miss today and to lose in a rewrite. '
           'Each row gives the place and the first words; the sentence itself is in the doc.', '',
           '| # | Id | Where | Block chars | Rule | First words |', '|---:|---|---|---:|---|---|']
    for i, e in enumerate(pick, 1):
        out.append(f"| {i} | `{e['id']}` | `{e['file']}:{e['lines'][0]}` | {e['block']:,} | {', '.join(e['rules']) or '—'} | {e['start'].replace('|', '/')} … |")
    open(os.path.join(OUT, 'risky.md'), 'w', encoding='utf-8').write('\n'.join(out) + '\n')

def stats(files, entries):
    d = [e for e in entries if e['directive']]
    by_topic, by_trig, by_loaded = {}, {}, {}
    lo = {x['file']: x['loaded'] for x in files}
    for e in d:
        by_topic[e['topic']] = by_topic.get(e['topic'], 0) + 1
        for t in e['triggers'] or ['(rule id or date only)']: by_trig[t] = by_trig.get(t, 0) + 1
        k = e.get('loaded') or lo[e['file']]   # a connector text's own way of loading (a tool's after: with each answer)
        by_loaded[k] = by_loaded.get(k, 0) + 1
    hashes = {}
    for e in d: hashes.setdefault(e['hash'], set()).add(e['file'])
    return {'files': len(files), 'chars': sum(x['chars'] for x in files), 'units': len(entries), 'directives': len(d),
            'with_rule_id': sum(1 for e in d if e['rules']), 'with_user_date': sum(1 for e in d if e['dates']),
            'distinct_directives': len(hashes), 'repeated_in_several_files': sum(1 for v in hashes.values() if len(v) > 1),
            'long_over_400_chars': sum(1 for e in d if e['chars'] > 400), 'in_steps': sum(1 for e in d if e['steps']),
            'uncovered_chars': sum(x['uncovered_chars'] for x in files),
            'by_topic': dict(sorted(by_topic.items(), key=lambda x: -x[1])), 'by_loaded': by_loaded,
            'by_trigger': dict(sorted(by_trig.items(), key=lambda x: -x[1]))}

def expand_anchor(anchor):
    """"D22–D24" → D22, D23, D24; "D14, D16" arrive one by one; "§4b", "Q11", "A. Process", "Packs in several languages" stay"""
    m = re.fullmatch(r'([A-Z])(\d+)\s*[–-]\s*\1?(\d+)', anchor.strip())
    return [f'{m.group(1)}{i}' for i in range(int(m.group(2)), int(m.group(3)) + 1)] if m else [anchor.strip()]

def defines(body, a):
    """does the doc define a (a heading for a section, the definition of a rule id), not only mention it?"""
    heads = [l for l in body.split('\n') if re.match(r'^#{1,6}\s', l)]
    key = a.lstrip('§').strip()
    if re.fullmatch(r'[A-Z]\d+', key):   # a rule id: defined at the start of a list item or quote, or in a heading (also inside a range there)
        if re.search(r'(?m)^\s*(?:[-*>]\s*)*\*\*' + key + r'\b', body): return True
        for l in heads + re.findall(r'(?m)^\s*>\s*\*\*[^*]+\*\*', body):
            if re.search(r'\b' + key + r'\b', l): return True
            for r0, a0, b0 in re.findall(r'\b([A-Z])(\d+)\s*[–-]\s*\1?(\d+)\b', l):
                if r0 == key[0] and int(a0) <= int(key[1:]) <= int(b0): return True
        return False
    if re.fullmatch(r'\d+(?:\.\d+)*[a-z]?', key):   # a section number: a heading that starts with it
        return any(re.match(r'^#{1,6}\s+(?:§\s*)?' + re.escape(key) + r'[.\s]', l) for l in heads)
    return any(key in l for l in heads)   # a section by its title

def step_doc_problems():
    """every doc a pipeline step names (steps.json "doc", as the skill sees it: SKILL.md, MEDIA_SCOUT.md, references/…) is in the
    skill zip, and every section or rule id it names (§4b, Q11, D14, "Packs in several languages") is in that doc"""
    zp = os.path.join(ROOT, 'dist', 'noema-pack-builder.zip')
    if not os.path.exists(zp): return ['dist/noema-pack-builder.zip is missing: run python3 tools/build.py skill first']
    z = zipfile.ZipFile(zp)
    names = {n.split('/', 1)[1]: n for n in z.namelist() if '/' in n}
    S = json.load(open(os.path.join(ROOT, 'tools', 'pipelines', 'steps.json'), encoding='utf-8'))['steps']
    out = []
    for sid, x in S.items():
        cur = None
        for part in re.split(r',\s*', x.get('doc') or ''):
            m = re.match(r'(\S+\.md)\s*(.*)', part.strip())
            if m: cur, anchor = m.group(1), m.group(2).strip('" ')
            elif part.strip() and cur: anchor = part.strip('" ')
            else: continue
            if cur not in names: out.append(f'step {sid}: names {cur}, which the skill does not ship'); continue
            if anchor:
                body = z.read(names[cur]).decode('utf-8')
                for a in expand_anchor(anchor):
                    if not defines(body, a): out.append(f'step {sid}: names {cur} {a}, which that doc does not define (no heading or rule of that name)')
    return out

def skill_path(f):
    """a repository path as the pack builder's skill sees the file (its zip layout, tools/build.py build_skill)"""
    if f.startswith('skill/noema-pack-builder/'): return f[len('skill/noema-pack-builder/'):]
    if f == 'skill/noema-media-scout/SKILL.md': return 'MEDIA_SCOUT.md'
    if f == 'skill/noema-language-builder/SKILL.md': return 'LANGUAGE_BUILDER.md'
    if f.startswith('docs/library/'): return 'references/LIBRARY_ENGINES.md §' + f[len('docs/'):]
    return 'references/' + os.path.basename(f)

STRONG = ('never', 'must', 'refuse', 'refused', 'refuses', 'always', 'mandatory', 'forbidden', 'only')
def rules_cards(entries=None):
    """step id → its rules card (Markdown): every directive with a strong word (never, must, refuse, always, mandatory, only…)
    of the docs and sections the step names, quoted from the doc with its place, in the docs' order — generated, never retyped
    (references/cards/<step>.md in the skill zip; pipeline.py next names it)"""
    if entries is None: entries = build()[1]
    cards = {}
    for e in entries:
        if not e['directive'] or e['kind'] == 'heading' or not e['file'].endswith(('.md', '.txt')) or not any(t in STRONG for t in e['triggers']): continue
        for st in e['steps']: cards.setdefault(st, []).append(e)
    out = {}
    for st, es in cards.items():
        lines = [f'# Rules card — step `{st}` (GENERATED from the docs the step names; each rule in its doc\'s own words)', '',
                 'Before `pipeline.py check` (or `done`), go through every line: does the work keep it? The rule\'s context is at the place given.', '']
        lines += [f"- {e['text']} *({skill_path(e['file'])}:{e['lines'][0]})*" for e in es]
        out[st] = '\n'.join(lines) + '\n'
    return out

def check():
    """every directive of the committed register still exists, by hash, in some doc in scope (or the review lists it as merged)"""
    reg = json.load(open(os.path.join(OUT, 'directives.json'), encoding='utf-8'))
    merged = set((json.load(open(REVIEW, encoding='utf-8')) if os.path.exists(REVIEW) else {}).get('merged', {}))
    _, now, _ = build()
    have = {e['hash'] for e in now}
    gone = [e for e in reg['entries'] if e['hash'] not in have and e['id'] not in merged]
    # every other unit is protected too (a declarative rule may carry no directive word): by id, file and line
    gone += [{'id': i, 'file': f, 'lines': [ln], 'start': '(unit without a directive word)'} for i, hs, f, ln in reg.get('other_units', []) if hs not in have and i not in merged]
    for e in gone[:50]: print(f"✗ lost: {e['id']} ({e['file']}:{e['lines'][0]}) {e['start']} …")
    bad = step_doc_problems()
    for b in bad: print('✗ ' + b)
    if gone: print('A sentence of the agent docs was removed or changed. Moving text keeps it (same words, any file in scope). '
                   'A deliberate change needs the owner\'s approval: list its id in docs/audits/directives_review.json "merged" and say so in the PR, '
                   'then run python3 tools/doc_directives.py to refresh the register.')
    print(f"{len(bad)} step doc problem(s); {len(gone)} unit(s) lost of {len(reg['entries'])} directives and {len(reg.get('other_units', []))} other units")
    return 1 if gone or bad else 0

if __name__ == '__main__':
    if '--check' in sys.argv: sys.exit(check())
    files, entries, S = build()
    if '--stats' in sys.argv: print(json.dumps(stats(files, entries), ensure_ascii=False, indent=1)); sys.exit(0)
    write(files, entries, S)
    print(json.dumps(stats(files, entries), ensure_ascii=False, indent=1))
