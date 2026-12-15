#!/usr/bin/env python3
"""The text of one source, page by page, for the noema-lite index of sources (docs/RAG.md §3: noema_source_index).

  python3 source_pages.py FILE [--out pages.json] [--ocr] [--lang ell+eng]

Writes `noema.source-pages/v1` JSON: the file's sha256, its pages (a PDF's pages; for EPUB / DOCX / HTML / TXT / MD, pages of
~3 000 characters) and for each page its text, how many pictures and tables it has, and whether OCR read it. Running headers
and footers repeated on many pages are dropped. Prints the sha256, the page count and what may be lost (pages without a
text layer, tables, figures) — tell the learner that BEFORE indexing (the server repeats it as the extraction report).

PDF text: pdftotext (poppler) → PyMuPDF → pypdf, whichever is installed. --ocr: pages without text are read with Tesseract
(PyMuPDF + pytesseract, or the pdftoppm + tesseract commands); --lang takes Tesseract's language codes (ell = Greek).
"""
import sys, os, re, json, hashlib, subprocess, zipfile, html, collections, tempfile, shutil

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


def strip_running(pages):
    """Lines repeated on many pages (running headers, footers) are dropped."""
    n = len(pages)
    if n < 4: return
    count = collections.Counter(l.strip() for p in pages for l in set(p[0].splitlines()) if l.strip())
    noise = {l for l, c in count.items() if c > max(5, n * 0.3) and len(l) < 120}
    for p in pages:
        p[0] = '\n'.join(l for l in p[0].splitlines() if l.strip() not in noise)


def paginate(text):
    """A text without pages → pages of ~3 000 characters, cut at paragraph ends."""
    paras, pages, cur = re.split(r'\n\s*\n', text), [], ''
    for para in paras:
        if cur and len(cur) + len(para) > CHARS_PER_PAGE: pages.append(cur); cur = ''
        cur = (cur + '\n\n' + para) if cur else para
        while len(cur) > CHARS_PER_PAGE * 2: pages.append(cur[:CHARS_PER_PAGE]); cur = cur[CHARS_PER_PAGE:]
    if cur.strip() or not pages: pages.append(cur)
    return [[p, 0, 0] for p in pages]


def html_text(s):
    s = re.sub(r'(?is)<(script|style)\b.*?</\1>', ' ', s)
    s = re.sub(r'(?i)<\s*(br|/p|/div|/h[1-6]|/li|/tr)\s*/?>', '\n\n', s)
    s = re.sub(r'(?i)<h([1-6])[^>]*>', '\n\n', s)
    return html.unescape(re.sub(r'<[^>]+>', ' ', s))


def other_pages(path):
    ext = os.path.splitext(path)[1].lower()
    if ext == '.epub':
        with zipfile.ZipFile(path) as z:
            names = sorted(n for n in z.namelist() if re.search(r'\.x?html?$', n, re.I))
            text = '\n\n'.join(html_text(z.read(n).decode('utf-8', 'replace')) for n in names)
        return paginate(text), 'epub'
    if ext == '.docx':
        with zipfile.ZipFile(path) as z: x = z.read('word/document.xml').decode('utf-8', 'replace')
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
