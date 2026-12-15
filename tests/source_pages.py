"""skill/noema-pack-builder/scripts/source_pages.py (docs/RAG.md §3): EPUB in spine order, pictures and tables counted in
EPUB / HTML / DOCX, running headers and footers dropped only at the top and bottom of a page."""
import importlib.util, json, os, subprocess, sys, tempfile, zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
S = os.path.join(ROOT, 'skill', 'noema-pack-builder', 'scripts', 'source_pages.py')
spec = importlib.util.spec_from_file_location('source_pages', S); sp = importlib.util.module_from_spec(spec); spec.loader.exec_module(sp)
fails = 0
def ok(cond, what):
    global fails
    print(('  ✅ ' if cond else '  ❌ ') + what); fails += 0 if cond else 1
def run(path):
    return json.loads(subprocess.run([sys.executable, '-I', S, path], capture_output=True, text=True, check=True).stdout)

with tempfile.TemporaryDirectory() as d:
    epub = os.path.join(d, 'b.epub')
    with zipfile.ZipFile(epub, 'w') as z:
        z.writestr('META-INF/container.xml', '<?xml version="1.0"?><container xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/c.opf"/></rootfiles></container>')
        z.writestr('OEBPS/c.opf', '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf"><manifest><item id="a" href="text/ch2.xhtml"/><item id="b" href="text/ch10.xhtml"/><item id="n" href="nav.xhtml"/></manifest><spine><itemref idref="a"/><itemref idref="b"/></spine></package>')
        z.writestr('OEBPS/text/ch2.xhtml', '<html><body><h1>Two</h1><p>second chapter</p><img src="x.png"/><table><tr><td>a</td></tr></table></body></html>')
        z.writestr('OEBPS/text/ch10.xhtml', '<html><body><h1>Ten</h1><p>tenth chapter</p></body></html>')
        z.writestr('OEBPS/nav.xhtml', '<html><body>NAVIGATION</body></html>')
    p = run(epub)['pages'][0]
    ok(p['text'].index('second') < p['text'].index('tenth') and 'NAVIGATION' not in p['text'], 'EPUB: the spine order (ch2 before ch10), documents outside the spine left out')
    ok(p['images'] == 1 and p['tables'] == 1 and '' not in p['text'], 'EPUB / HTML: pictures and tables are counted on their page, the marks removed')
    docx = os.path.join(d, 'a.docx')
    with zipfile.ZipFile(docx, 'w') as z:
        z.writestr('word/document.xml', '<w:document><w:body><w:p><w:r><w:t>Text</w:t></w:r></w:p><w:p><w:r><w:drawing>x</w:drawing></w:r></w:p><w:tbl><w:tr><w:tc><w:p><w:r><w:t>cell</w:t></w:r></w:p></w:tc></w:tr></w:tbl></w:body></w:document>')
    p = run(docx)['pages'][0]
    ok(p['images'] == 1 and p['tables'] == 1, 'DOCX: drawings and tables are counted')

pages = [[f'Book Title\nChapter {i}\nintro {i}\nName | Value | Unit\nrow {i}\nmore {i}\nend {i}\nBook Title footer', 0, 0] for i in range(10)]
sp.strip_running(pages)
ok(pages[3][0] == 'Chapter 3\nintro 3\nName | Value | Unit\nrow 3\nmore 3\nend 3', 'running header and footer dropped; a line repeated in the body (table labels) stays')
print('\n' + (f'{fails} FAILED' if fails else 'ALL PASSED')); sys.exit(1 if fails else 0)
