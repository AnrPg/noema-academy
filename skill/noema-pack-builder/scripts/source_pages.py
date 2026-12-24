#!/usr/bin/env python3
"""The text of one source, page by page, for the noema-academy index of sources (docs/RAG.md §3: noema_source_index).

  python3 source_pages.py FILE [--out pages.json] [--ocr] [--lang ell+eng]

Writes `noema.source-pages/v1` JSON: the file's sha256, its pages (a PDF's pages; for EPUB / DOCX / HTML / TXT / MD, pages of
~3 000 characters) and for each page its text, how many pictures and tables it has, and whether OCR read it. Running headers
and footers repeated on many pages are dropped. Prints the sha256, the page count and what may be lost (pages without a
text layer, tables, figures) — tell the learner that BEFORE indexing (the server repeats it as the extraction report).

PDF text: pdftotext (poppler) → PyMuPDF → pypdf, whichever is installed. --ocr: pages without text are read with Tesseract
(PyMuPDF + pytesseract, or the pdftoppm + tesseract commands); --lang takes Tesseract's language codes (ell = Greek).
"""
import sys, os, re, json, hashlib, subprocess, zipfile, html, collections, tempfile, shutil, urllib.parse

for _s in (sys.stdout, sys.stderr):
    try: _s.reconfigure(encoding='utf-8', errors='replace')
    except Exception: pass

CHARS_PER_PAGE = 3000
LOW_TEXT = 40


def sha256_of(path):
    h = hashlib.sha256()
    with open(path, 'rb') as f:
        for b in iter(lambda: f.read(1 << 20), b''): h.update(b)
    return h.hexdigest()


def _pymupdf():
    try: import pymupdf as m
    except ImportError: import fitz as m
    return m


def table_like(text):
    """pdftotext -layout keeps columns: 3+ consecutive lines with 2+ gaps of 2+ spaces look like a table."""
    run = best = 0
    for l in text.splitlines():
        if len(re.findall(r'\S {2,}\S', l)) >= 2: run += 1; best = max(best, run)
        else: run = 0
    return 1 if best >= 3 else 0


def pdf_pages(path):
    """[(text, images, tables)] per page, and the method."""
    n_pages, images, tables = None, None, None
    try:   # pictures and tables per page (PyMuPDF), when installed
        fitz = _pymupdf(); doc = fitz.open(path); n_pages = len(doc)
        images = [len(p.get_images(full=True)) for p in doc]
        tables = []
        for p in doc:
            try: tables.append(len(p.find_tables().tables))
            except Exception: tables.append(None)
    except Exception: doc = None
    texts, method = None, ''
    try:
        out = subprocess.run(['pdftotext', '-enc', 'UTF-8', '-layout', path, '-'], capture_output=True, text=True, check=True).stdout
        texts = out.split('\f'); method = 'pdftotext'
        if texts and not texts[-1].strip(): texts = texts[:-1]
    except Exception: pass
    if texts is None and doc is not None:
        texts = [p.get_text() for p in doc]; method = 'pymupdf'
    if texts is None:
        from pypdf import PdfReader
        r = PdfReader(path); texts = [p.extract_text() or '' for p in r.pages]; method = 'pypdf'
        if images is None:
            images = []
            for p in r.pages:
                try: images.append(len(p.images))
                except Exception: images.append(0)
    if images is None:   # pictures per page from the page's resources (pypdf), without decoding them
        try:
            from pypdf import PdfReader
            images = []
            for p in PdfReader(path).pages:
                try:
                    xo = (p.get('/Resources') or {}).get('/XObject') or {}
                    xo = xo.get_object() if hasattr(xo, 'get_object') else xo
                    images.append(sum(1 for k in xo if (xo[k].get_object() or {}).get('/Subtype') == '/Image'))
                except Exception: images.append(0)
        except Exception: images = None
    if n_pages and len(texts) < n_pages: texts += [''] * (n_pages - len(texts))
    out = []
    for i, t in enumerate(texts):
        tb = tables[i] if tables and i < len(tables) and tables[i] is not None else table_like(t)
        out.append([t, (images[i] if images and i < len(images) else 0), tb])
    return out, method


def ocr_pages(path, pages, lang):
    """Read the pages without a text layer with Tesseract → the numbers of the pages it read."""
    todo = [i for i, p in enumerate(pages) if len(p[0].strip()) < LOW_TEXT]
    if not todo: return []
    done = []
    try:
        import pytesseract
        from PIL import Image
        fitz = _pymupdf(); doc = fitz.open(path)
        for i in todo:
            pix = doc[i].get_pixmap(dpi=300)
            img = Image.frombytes('RGB', [pix.width, pix.height], pix.samples)
            pages[i][0] = pytesseract.image_to_string(img, lang=lang); done.append(i + 1)
        return done
    except Exception: pass
    if not (shutil.which('pdftoppm') and shutil.which('tesseract')):
        print('⚠ --ocr: neither pytesseract + PyMuPDF nor pdftoppm + tesseract are installed; scanned pages stay empty', file=sys.stderr)
        return []
    with tempfile.TemporaryDirectory() as d:
        for i in todo:
            base = os.path.join(d, f'p{i}')
            subprocess.run(['pdftoppm', '-r', '300', '-f', str(i + 1), '-l', str(i + 1), '-png', '-singlefile', path, base], check=True)
            r = subprocess.run(['tesseract', base + '.png', '-', '-l', lang], capture_output=True, text=True)
            if r.returncode == 0: pages[i][0] = r.stdout; done.append(i + 1)
    return done


EDGE = 2   # running headers / footers: the first and last 2 non-empty lines of a page


def _edge_key(line):
    return line.strip()   # exact: "Chapter 3" at the top of many pages is not one running line (page numbers: the chunker)


def strip_running(pages):
    """Running headers and footers are dropped: a line at the top or bottom of a page (its first / last EDGE non-empty lines)
    that repeats at the top or bottom of many pages. A line repeated in the BODY (table column labels, an instruction) stays."""
    n = len(pages)
    if n < 4: return
    def edges(t):
        idx = [i for i, l in enumerate(t.splitlines()) if l.strip()]
        return set(idx[:EDGE] + idx[-EDGE:])
    count = collections.Counter()
    for p in pages:
        lines = p[0].splitlines()
        count.update({_edge_key(lines[i]) for i in edges(p[0])})
    noise = {k for k, c in count.items() if c > max(5, n * 0.3) and len(k) < 120}
    for p in pages:
        lines, at = p[0].splitlines(), edges(p[0])
        p[0] = '\n'.join(l for i, l in enumerate(lines) if not (i in at and _edge_key(l) in noise))


IMG, TBL = '\ue000IMG\ue000', '\ue000TBL\ue000'   # where a picture / table was in the markup: counted per page, then removed


def paginate(text):
    """A text without pages → pages of ~3 000 characters, cut at paragraph ends; the IMG / TBL marks → pictures and tables per page."""
    paras, pages, cur = re.split(r'\n\s*\n', text), [], ''
    for para in paras:
        if cur and len(cur) + len(para) > CHARS_PER_PAGE: pages.append(cur); cur = ''
        cur = (cur + '\n\n' + para) if cur else para
        while len(cur) > CHARS_PER_PAGE * 2: pages.append(cur[:CHARS_PER_PAGE]); cur = cur[CHARS_PER_PAGE:]
    if cur.strip() or not pages: pages.append(cur)
    return [[p.replace(IMG, ' ').replace(TBL, ' '), p.count(IMG), p.count(TBL)] for p in pages]


def html_text(s):
    s = re.sub(r'(?is)<(script|style)\b.*?</\1>', ' ', s)
    s = re.sub(r'(?i)<(img|svg|figure)\b', lambda m: ' ' + IMG + ' <' + m.group(1), s)
    s = re.sub(r'(?i)<table\b', ' ' + TBL + ' <table', s)
    s = re.sub(r'(?i)<\s*(br|/p|/div|/h[1-6]|/li|/tr)\s*/?>', '\n\n', s)
    s = re.sub(r'(?i)<h([1-6])[^>]*>', '\n\n', s)
    return html.unescape(re.sub(r'<[^>]+>', ' ', s))


def epub_spine(z):
    """The EPUB's documents in reading order: the spine of the package (META-INF/container.xml → the .opf); without one, the
    (X)HTML files in natural order (chapter2 before chapter10)."""
    import posixpath
    from xml.etree import ElementTree as ET
    names = set(z.namelist())
    try:
        c = ET.fromstring(z.read('META-INF/container.xml'))
        opf = next(e.get('full-path') for e in c.iter() if e.tag.endswith('rootfile') and e.get('full-path'))
        root, base = ET.fromstring(z.read(opf)), posixpath.dirname(opf)
        manifest = {e.get('id'): e.get('href') for e in root.iter() if e.tag.endswith('}item') or e.tag == 'item'}
        out = []
        for e in root.iter():
            if e.tag.endswith('itemref') and e.get('linear', 'yes') != 'no':
                href = manifest.get(e.get('idref'))
                if not href: continue
                n = posixpath.normpath(posixpath.join(base, urllib.parse.unquote(href.split('#')[0])))
                if n in names and n not in out: out.append(n)
        if out: return out
    except Exception: pass
    natural = lambda n: [int(t) if t.isdigit() else t.lower() for t in re.split(r'(\d+)', n)]
    return sorted((n for n in names if re.search(r'\.x?html?$', n, re.I)), key=natural)


def other_pages(path):
    ext = os.path.splitext(path)[1].lower()
    if ext == '.epub':
        with zipfile.ZipFile(path) as z:
            names = epub_spine(z)
            text = '\n\n'.join(html_text(z.read(n).decode('utf-8', 'replace')) for n in names)
        return paginate(text), 'epub'
    if ext == '.docx':
        with zipfile.ZipFile(path) as z: x = z.read('word/document.xml').decode('utf-8', 'replace')
        x = re.sub(r'<w:(drawing|pict)\b', ' ' + IMG + r' <w:\1', x); x = re.sub(r'<w:tbl>', ' ' + TBL + ' <w:tbl>', x)
        x = re.sub(r'</w:p>', '\n\n', x); x = re.sub(r'<w:tab/>', '\t', x)
        return paginate(html.unescape(re.sub(r'<[^>]+>', '', x))), 'docx'
    if ext in ('.html', '.htm'):
        return paginate(html_text(open(path, encoding='utf-8', errors='replace').read())), 'html'
    if ext == '.pptx':
        with zipfile.ZipFile(path) as z:
            slides = sorted((n for n in z.namelist() if re.match(r'ppt/slides/slide\d+\.xml$', n)), key=lambda n: int(re.findall(r'\d+', n)[-1]))
            out = []
            for n in slides:
                x = z.read(n).decode('utf-8', 'replace')
                out.append([html.unescape(' '.join(re.findall(r'<a:t>([^<]*)</a:t>', x))), len(re.findall(r'<p:pic>', x)), len(re.findall(r'<a:tbl>', x))])
        return out, 'pptx'
    return paginate(open(path, encoding='utf-8', errors='replace').read()), 'text'


def ranges(ns):
    ns, out, i = sorted(ns), [], 0
    while i < len(ns):
        j = i
        while j + 1 < len(ns) and ns[j + 1] == ns[j] + 1: j += 1
        out.append(str(ns[i]) if i == j else f'{ns[i]}–{ns[j]}'); i = j + 1
    return ', '.join(out[:12]) + (', …' if len(out) > 12 else '')


def main(argv):
    if not argv or argv[0] in ('-h', '--help'): print(__doc__); return 1
    path, out, ocr, lang = argv[0], None, '--ocr' in argv, 'eng'
    if '--out' in argv: out = argv[argv.index('--out') + 1]
    if '--lang' in argv: lang = argv[argv.index('--lang') + 1]
    if not os.path.isfile(path): print(f'no such file: {path}', file=sys.stderr); return 1
    is_pdf = path.lower().endswith('.pdf')
    pages, method = pdf_pages(path) if is_pdf else other_pages(path)
    read_by_ocr = ocr_pages(path, pages, lang) if (ocr and is_pdf) else []
    if read_by_ocr: method += '+tesseract'
    strip_running(pages)
    doc = {
        'format': 'noema.source-pages/v1', 'sha256': sha256_of(path), 'filename': os.path.basename(path),
        'pageCount': len(pages), 'method': method,
        'pages': [{'n': i + 1, 'text': t.strip(), 'images': int(im or 0), 'tables': int(tb or 0), **({'ocr': True} if (i + 1) in read_by_ocr else {})}
                  for i, (t, im, tb) in enumerate(pages)],
    }
    data = json.dumps(doc, ensure_ascii=False)
    if out:
        with open(out, 'w', encoding='utf-8') as f: f.write(data)
    else: sys.stdout.write(data)
    P = doc['pages']
    scanned = [p['n'] for p in P if len(p['text']) < LOW_TEXT and not p.get('ocr')]
    tables = [p['n'] for p in P if p['tables']]
    figures = [p['n'] for p in P if p['images'] and len(p['text']) >= LOW_TEXT]
    chars = sum(len(p['text']) for p in P)
    print(f"\nsha256 {doc['sha256']}\npages {doc['pageCount']} ({'PDF pages' if is_pdf else 'pages of ~3 000 characters'}) · {chars} characters · read with {method}", file=sys.stderr)
    if scanned: print(f'⚠ {len(scanned)} page(s) without a text layer (scanned / pictures): {ranges(scanned)} — their content is lost unless --ocr reads them', file=sys.stderr)
    if read_by_ocr: print(f'⚠ {len(read_by_ocr)} page(s) read by OCR: {ranges(read_by_ocr)} — recognition errors are possible', file=sys.stderr)
    if tables: print(f'⚠ tables on {len(tables)} page(s): {ranges(tables)} — cells may come out in a mixed order', file=sys.stderr)
    if figures: print(f'⚠ figures on {len(figures)} page(s): {ranges(figures)} — only captions and surrounding text are indexed', file=sys.stderr)
    if not (scanned or tables or figures): print('✓ every page has text; no tables or figures detected', file=sys.stderr)
    if out: print(f'→ {out}', file=sys.stderr)
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
