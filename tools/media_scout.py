#!/usr/bin/env python3
"""media_scout.py — the helper of the skill noema-media-scout (docs/MULTIMEDIA.md §5): videos and animations in every lesson.

  python3 media_scout.py oembed <url> [<url> …]   is each video there and embeddable? its title and channel (for "credit"),
                                                  through the sites' oEmbed (YouTube, Vimeo); exit 1 if one is not
  python3 media_scout.py add <course dir> --id ID --url URL --title T --alt A [--credit C] [--license L] [--start S]
                         [--end E] [--display frame|inline] [--caption C]
                                                  writes the item into media/multimedia.json (kind from the address, credit
                                                  from oEmbed when not given, "retrieved" today)
  python3 media_scout.py audit <course dir>       every chapter: an animation block explained right after it (rule
                                                  pack.animations) and a complete map.mediaSearch (rule pack.mediaSearch);
                                                  every media/animation block and exercise attach names an item; exit 1 if not

The thresholds come from the app's own rules (noema_core.rules(), src/features/content/domain/rules.ts QUALITY) when the
content checks are here (build/noema-tools.cjs or the skill's scripts/noema-tools.cjs), else from the values below.
"""
import datetime, glob, json, os, re, sys, urllib.parse, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
FORMAT = 'noema.multimedia/v1'
YT = re.compile(r'(?:youtu\.be/|youtube(?:-nocookie)?\.com/(?:watch\?(?:[^#]*&)?v=|embed/|shorts/|live/|v/))([\w-]{11})')
VIMEO = re.compile(r'vimeo\.com/(?:video/|channels/[\w-]+/|groups/[\w-]+/videos/)?(\d{6,12})(?:[/?#]|$)')
EXPLAIN = ('p', 'list', 'callout')


def limits():
    q = {}
    try:
        import noema_core
        q = noema_core.rules().get('quality', {})
    except Exception:
        pass
    a, m = q.get('animations') or {}, q.get('mediaSearch') or {}
    return {'per': a.get('perChapter', 1), 'chars': a.get('minChars', 200), 'queries': m.get('queries', 1), 'reason': m.get('reason', 30)}


def rj(p, d=None):
    try:
        with open(p, encoding='utf-8') as f: return json.load(f)
    except (OSError, ValueError): return d


def kind_of(url):
    if YT.search(url or ''): return 'youtube'
    if url and url.startswith('https://') and VIMEO.search(url): return 'vimeo'
    ext = (re.search(r'\.([a-z0-9]{2,4})(?:[?#]|$)', (url or '').lower()) or [None, ''])[1]
    if ext in ('mp4', 'webm', 'ogv', 'mov'): return 'video'
    if ext in ('mp3', 'm4a', 'ogg', 'oga', 'wav', 'opus', 'flac'): return 'audio'
    return None


def oembed(url, timeout=15):
    """→ (ok, {title, author_name, provider_name} or the reason). A private, removed or non-embeddable video fails here."""
    k = kind_of(url)
    if k == 'youtube': api = 'https://www.youtube.com/oembed?format=json&url=' + urllib.parse.quote('https://www.youtube.com/watch?v=' + YT.search(url).group(1), safe='')
    elif k == 'vimeo': api = 'https://vimeo.com/api/oembed.json?url=' + urllib.parse.quote(url, safe='')
    else: return False, 'not a YouTube or Vimeo address (a direct file: open it and check it plays)'
    try:
        with urllib.request.urlopen(urllib.request.Request(api, headers={'User-Agent': 'noema-media-scout'}), timeout=timeout) as r:
            d = json.loads(r.read().decode('utf-8'))
        return True, {x: d.get(x, '') for x in ('title', 'author_name', 'provider_name')}
    except urllib.error.HTTPError as e:
        return False, {400: 'not a video id YouTube knows', 401: 'embedding is turned off', 403: 'private or not embeddable', 404: 'not found (removed or wrong id)'}.get(e.code, f'HTTP {e.code}')
    except Exception as e:   # no network here: say so, never pretend it was checked
        return False, f'could not reach the oEmbed service ({e.__class__.__name__}): check it by hand'


def cmd_oembed(urls):
    bad = 0
    for u in urls:
        ok, d = oembed(u)
        print(('✓ ' if ok else '✗ ') + u + ' — ' + (f"{d['title']} · {d['author_name']} ({d['provider_name']})" if ok else d))
        bad += not ok
    return 1 if bad else 0


def cmd_add(a):
    import argparse
    p = argparse.ArgumentParser(prog='media_scout.py add')
    p.add_argument('course'); p.add_argument('--id', required=True); p.add_argument('--url', required=True)
    p.add_argument('--title', required=True); p.add_argument('--alt', required=True)
    p.add_argument('--credit'); p.add_argument('--license', default='YouTube Standard License')
    p.add_argument('--start'); p.add_argument('--end'); p.add_argument('--caption')
    p.add_argument('--display', choices=('frame', 'inline'), default='frame')
    o = p.parse_args(a)
    k = kind_of(o.url)
    if not k: print('✗ not a YouTube or Vimeo address, nor an https video or audio file'); return 1
    if not re.fullmatch(r'[a-z0-9][a-z0-9-]{0,60}', o.id): print('✗ the id: lower-case letters, digits and hyphens'); return 1
    if len(o.alt) < 20: print('✗ --alt: say what the video shows (>= 20 characters)'); return 1
    credit = o.credit
    if k in ('youtube', 'vimeo'):
        ok, d = oembed(o.url)
        if not ok and 'could not reach' not in str(d): print(f'✗ {o.url}: {d}'); return 1
        if not credit and ok: credit = f"{d['author_name']} ({d['provider_name']})"
    if not credit: print('✗ --credit: who made it (the channel or the author)'); return 1
    it = {'id': o.id, 'kind': k, 'url': o.url, 'title': o.title, 'alt': o.alt, 'credit': credit, 'license': o.license,
          'origin': 'web', 'retrieved': datetime.date.today().isoformat(), 'display': o.display}
    if k in ('video', 'audio'): it['stream'] = o.url
    for f in ('start', 'end', 'caption'):
        v = getattr(o, f)
        if v: it[f] = int(v) if f != 'caption' and str(v).isdigit() else v
    md = os.path.join(o.course, 'media'); os.makedirs(md, exist_ok=True)
    path = os.path.join(md, 'multimedia.json')
    reg = rj(path, None) or {'format': FORMAT, 'items': []}
    reg['format'] = FORMAT
    reg['items'] = sorted([x for x in reg.get('items', []) if x.get('id') != o.id] + [it], key=lambda x: x['id'])
    with open(path, 'w', encoding='utf-8') as f: json.dump(reg, f, ensure_ascii=False, indent=1)
    print(f'✓ {o.id} ({k}) → {os.path.relpath(path)}: now place it — {{"t": "media", "media": "{o.id}"}} in a section, or "attach": ["{o.id}"] on an exercise — and list it in map.mediaSearch.used')
    return 0


def text_of(b):
    parts = []
    def walk(x):
        if isinstance(x, str): parts.append(x)
        elif isinstance(x, list): [walk(y) for y in x]
        elif isinstance(x, dict): [walk(y) for y in x.values()]
    for k in ('title', 'text', 'items'): walk(b.get(k))
    return ' '.join(parts).strip()


def merged_chapters(course):
    """→ [(chapter id, chapter)]: the chapters as the pack will have them, base files plus patches/*.json (appendBlocks,
    appendExercises, reviseBlocks…), when the course is a whole subject; the raw chapter files otherwise."""
    if os.path.isfile(os.path.join(course, 'subject.json')):
        try:
            sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
            from noema_lib import load_subject
            return [(c.get('id'), c) for c in load_subject(course)[2]]
        except Exception as e: print(f'(patches not merged: {e})', file=sys.stderr)
    return [(os.path.basename(f)[:-5], rj(f, {}) or {}) for f in sorted(glob.glob(os.path.join(course, 'chapters', 'ch*.json')))]


def audit(course):
    """→ (ok, lines) for a course folder (chapters/, map/, media/multimedia.json)."""
    L, ok, lim = [], True, limits()
    reg = {it.get('id'): it for it in (rj(os.path.join(course, 'media', 'multimedia.json'), {}) or {}).get('items', []) if isinstance(it, dict)}
    chs = merged_chapters(course)
    if not chs: return False, ['no chapters/chNN.json yet']
    for cid, c in chs:
        m = rj(os.path.join(course, 'map', cid + '.json'), None) or c.get('map') or {}
        shown, anims, bare, probs = set(), 0, [], []
        for s in c.get('sections') or []:
            bs = [b for b in (s.get('blocks') or []) if isinstance(b, dict)]
            for i, b in enumerate(bs):
                if b.get('t') not in ('media', 'animation'): continue
                mid = b.get('media'); shown.add(mid)
                if mid not in reg: probs.append(f"{s.get('id')}: {b['t']} block names {mid!r}, not in media/multimedia.json"); continue
                if b['t'] == 'animation':
                    if reg[mid].get('kind') != 'animation': probs.append(f"{s.get('id')}: {mid} is a {reg[mid].get('kind')}, not an animation"); continue
                    anims += 1
                    nx = bs[i + 1] if i + 1 < len(bs) else {}
                    if nx.get('t') not in EXPLAIN or len(text_of(nx)) < lim['chars']: bare.append(f"{s.get('id')}: {mid}")
        for e in c.get('exercises') or []:
            for a in e.get('attach') or []:
                mid = a if isinstance(a, str) else (a or {}).get('media')
                shown.add(mid)
                if mid not in reg: probs.append(f"{e.get('id')}: attach names {mid!r}, not in media/multimedia.json")
        if anims < lim['per']: probs.append(f"no animation block (at least {lim['per']}: tools/svgkit.py Anim or frames(), then a p/list/callout of >= {lim['chars']} characters explaining it)")
        probs += [f'{x}: not explained right after it (a p, list or callout of >= {lim["chars"]} characters)' for x in bare]
        ms = m.get('mediaSearch')
        if not isinstance(ms, dict): probs.append('no map.mediaSearch: record the search (queries, verdict used|none, why), even when nothing fits')
        else:
            if len([q for q in ms.get('queries') or [] if isinstance(q, str) and q.strip()]) < lim['queries']: probs.append(f"map.mediaSearch.queries: at least {lim['queries']}")
            if ms.get('verdict') not in ('used', 'none'): probs.append('map.mediaSearch.verdict: "used" or "none"')
            if len(str(ms.get('why') or '').strip()) < lim['reason']: probs.append(f"map.mediaSearch.why: >= {lim['reason']} characters")
            if ms.get('verdict') == 'used':
                used = [u for u in ms.get('used') or [] if isinstance(u, str)]
                if not used: probs.append('map.mediaSearch.used: the ids kept')
                probs += [f'map.mediaSearch.used: {u} is not shown in the chapter (a media block or an exercise attach)' for u in used if u not in shown]
        if probs: ok = False; L += [f'{cid}: {p}' for p in probs]
        else: L.append(f"{cid}: {anims} animation(s), media search: {ms.get('verdict')} ({len(ms.get('queries') or [])} queries)")
    return ok, L


def main(a):
    if len(a) >= 2 and a[0] == 'oembed': return cmd_oembed(a[1:])
    if len(a) >= 2 and a[0] == 'add': return cmd_add(a[1:])
    if len(a) == 2 and a[0] == 'audit':
        ok, L = audit(a[1])
        print('\n'.join(L)); print('✓ every chapter has its explained animation and its media search' if ok else '✗ fix the lines above (skill noema-media-scout)')
        return 0 if ok else 1
    print(__doc__); return 2


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
