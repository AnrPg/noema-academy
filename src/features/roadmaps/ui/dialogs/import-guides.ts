/**
 * ⓘ The guides of 📥 Import a map: how to write a map (step 1) and how to give its steps their files (step 3). Every example
 * is read by the real parser (engine curimport) and has ▶ Try it, which puts it in the map's text.
 */
import { html, type TemplateResult } from 'lit';
import type { MessageParams } from '../../../../ports/i18n.ts';

type Kid = TemplateResult | string;

/** → [the map's guide, the files' guide] */
export function importGuides(
  t: (key: string, p?: MessageParams) => string,
  tryIt: (code: string) => void,
): [TemplateResult, TemplateResult] {
  const bold = (key: string): Kid[] =>
    t(key)
      .split('**')
      .map((x, i) => (i % 2 ? html`<b>${x}</b>` : x))
      .filter(x => x !== '');
  const guide = (...k: Kid[]): TemplateResult => html`<div class="cm-guide">${k}</div>`;
  const p = (...k: Kid[]): TemplateResult => html`<p>${k}</p>`;
  const tiny = (...k: Kid[]): TemplateResult => html`<p class="tiny">${k}</p>`;
  const tree = (s: string): TemplateResult => html`<pre class="cm-tree">${s}</pre>`;
  const sec = (h: string, ...k: Kid[]): TemplateResult =>
    html`<section class="cm-gsec">
      <h4>${h}</h4>
      ${k}
    </section>`;
  const rules = (rows: [string, string][]): TemplateResult =>
    html`<table class="cm-rules">
      <tbody>
        ${rows.map(
          ([c, m]) =>
            html`<tr>
              <td><code>${c}</code></td>
              <td>${m}</td>
            </tr>`,
        )}
      </tbody>
    </table>`;
  const ex = (code: string, reads?: string): TemplateResult =>
    html`<div class="cm-ex">
      <pre>${code}</pre>
      ${
        reads
          ? html`<div class="cm-reads">
              <b>${t('roadmap.map.guide.readAs') + ' '}</b>
              <pre>${reads}</pre>
            </div>`
          : ''
      }
      <button
        class="btn small ghost cm-try"
        @click=${(e: Event) => {
          e.preventDefault();
          tryIt(code);
        }}
      >
        ${'▶ ' + t('roadmap.map.guide.try')}
      </button>
    </div>`;
  /* i18n-ignore-start — the guides' syntax column and examples are input for the parser (curimport), written as it reads them; their prose is t() */
  const mapGuide = guide(
    p(...bold('roadmap.map.guide.intro')),
    sec(
      t('roadmap.map.guide.s1'),
      rules([
        ['├── └── │   - * •   1.  2.3  a)   # ##   indentation', t('roadmap.map.guide.t1a')],
        [t('roadmap.map.guide.c.sub'), t('roadmap.map.guide.t1b')],
        [t('roadmap.map.guide.c.same'), t('roadmap.map.guide.t1c')],
        ['1. 2. 3.   2.1 2.2', t('roadmap.map.guide.t1d')],
        ['Topic (any order)', t('roadmap.map.guide.t1e')],
        ['Topic (in order)', t('roadmap.map.guide.t1f')],
        ['Topic (after: A, 2.1)   Topic ← A', t('roadmap.map.guide.t1g')],
        ['Topic — one line', t('roadmap.map.guide.t1h')],
        [t('roadmap.map.guide.c.top'), t('roadmap.map.guide.t1i')],
        ['Prerequisites / Applications', t('roadmap.map.guide.t1j')],
        ['Topic 📎 file.pdf pp. 3–9', t('roadmap.map.guide.t1k')],
      ]),
      ex(
        'Molecular biology\n├── Chemistry basics\n├── DNA (any order)\n│   ├── Structure\n│   └── Replication — how cells copy DNA\n├── Transcription\n└── Applications',
        '1 Chemistry basics   (start)\n2 DNA                ⟵ Chemistry basics\n2.1 Structure        ⟵ DNA\n2.2 Replication      ⟵ DNA      (independent of 2.1)\n3 Transcription      ⟵ Structure, Replication   (a join)\n4 Applications       ⟵ Transcription',
      ),
      ex(
        'Course (any order)\n- Algebra\n- Geometry\n- Calculus (after: Algebra, Geometry)',
        'Algebra    (start)\nGeometry   (start)\nCalculus   ⟵ Algebra, Geometry',
      ),
    ),
    sec(
      t('roadmap.map.guide.s2'),
      rules([
        ['A → B     (also -> => ⇒)', t('roadmap.map.guide.t2a')],
        ['A → B → C', t('roadmap.map.guide.t2b')],
        ['A, B → C', t('roadmap.map.guide.t2c')],
        ['A → B, C', t('roadmap.map.guide.t2d')],
        [t('roadmap.map.guide.c.chain'), t('roadmap.map.guide.t2e')],
        [t('roadmap.map.guide.c.rev'), t('roadmap.map.guide.t2f')],
        ['A — one line   A 📎 a.pdf', t('roadmap.map.guide.t2g')],
      ]),
      ex(
        'Algebra → Calculus → Probability\nCalculus → Linear algebra\nProbability, Linear algebra → Bayesian inference',
        'Algebra             (start)\nCalculus            ⟵ Algebra\nProbability         ⟵ Calculus\nLinear algebra      ⟵ Calculus          (a branch from Calculus)\nBayesian inference  ⟵ Probability, Linear algebra   (a join)',
      ),
    ),
    sec(
      t('roadmap.map.guide.s3'),
      rules([
        ['flowchart LR   graph TD', t('roadmap.map.guide.t3a')],
        ['A[Algebra]   A(Algebra)   A{Algebra}', t('roadmap.map.guide.t3b')],
        ['A --> B    A ==> B    A -.-> B    A -- text --> B', t('roadmap.map.guide.t3c')],
        ['B & C --> D', t('roadmap.map.guide.t3d')],
        ['subgraph Prerequisites … end', t('roadmap.map.guide.t3e')],
        ['%% 📎 Files   then   %% D: proofs/', t('roadmap.map.guide.t3f')],
      ]),
      ex(
        'flowchart LR\n  A[Algebra] --> B[Calculus]\n  A --> C[Logic]\n  B & C --> D[Proofs]',
        'Algebra    (start)\nCalculus   ⟵ Algebra\nLogic      ⟵ Algebra\nProofs     ⟵ Calculus, Logic',
      ),
    ),
    sec(
      t('roadmap.map.guide.s4'),
      rules([
        ['"nodes": [{ "id", "title", "after": [ids] }]', t('roadmap.map.guide.t4a')],
        ['"edges": [{ "from": "a", "to": "b" }]   or   ["a → b"]', t('roadmap.map.guide.t4b')],
        ['"children": [ … ]   "order": "any"', t('roadmap.map.guide.t4c')],
        [
          '"summary"   "files"   "folder"',
          t('roadmap.map.guide.t4d', {
            a: '"files": ["book.pdf pp. 1-40"]',
            b: '[{ "path": "book.pdf", "pages": "1-40" }]',
            c: '"folder": "bayes/"',
          }),
        ],
        ['"files": { "<id or title>": ["path", …] }', t('roadmap.map.guide.t4e')],
        [t('roadmap.map.guide.c.exported'), t('roadmap.map.guide.t4f')],
      ]),
      ex(
        '{ "title": "Bayes",\n  "nodes": [\n    { "id": "prob", "title": "Probability" },\n    { "id": "lin", "title": "Linear algebra" },\n    { "id": "bayes", "title": "Bayesian inference", "after": ["prob", "lin"] } ] }',
        'Probability          (start)\nLinear algebra       (start)\nBayesian inference   ⟵ Probability, Linear algebra',
      ),
    ),
    sec(t('roadmap.map.guide.s5'), p(t('roadmap.map.guide.s5text'))),
    tiny(t('roadmap.map.guide.implied')),
  );
  const filesGuide = guide(
    p(t('roadmap.map.guide.filesIntro')),
    sec(
      t('roadmap.map.guide.f1'),
      rules([
        ['Topic 📎 book.pdf pp. 40–62, notes/dna/', t('roadmap.map.guide.f1a')],
        ['Topic (files: lab/)', t('roadmap.map.guide.f1b')],
        ['📎 Files   — ' + t('roadmap.map.guide.c.ownLine'), t('roadmap.map.guide.f1c')],
        ['DNA replication: …   2.1: …   D: …', t('roadmap.map.guide.f1d')],
        ['%% 📎 Files   %% D: proofs/', t('roadmap.map.guide.f1e')],
        ['"files" / "folder"', t('roadmap.map.guide.f1f')],
      ]),
      ex(
        '1. Cell biology\n2. DNA replication 📎 dna/*.pdf, notes/dna.md\n3. Transcription\n\n📎 Files\nCell biology: cells/\n3: book.pdf pp. 40–62',
        'Cell biology      📎 every file in cells/\nDNA replication   📎 the PDFs in dna/ + notes/dna.md\nTranscription     📎 pages 40–62 of book.pdf',
      ),
    ),
    sec(
      t('roadmap.map.guide.f2'),
      rules([
        ['book.pdf', t('roadmap.map.guide.f2a')],
        ['dna/   (or dna)', t('roadmap.map.guide.f2b')],
        ['notes/*.md   lab?/x.pdf   dna/**', t('roadmap.map.guide.f2c')],
        ['book.pdf pp. 40–62   p. 40   #40-62   σσ. 40–62', t('roadmap.map.guide.f2d')],
        [t('roadmap.map.guide.c.sameBook'), t('roadmap.map.guide.f2e')],
      ]),
    ),
    sec(
      t('roadmap.map.guide.f3'),
      rules([
        ['DNA replication/   03 DNA replication/   2.1/', t('roadmap.map.guide.f3a')],
        ['2.1 Structure.pdf   03-transcription.pdf', t('roadmap.map.guide.f3b')],
        ['transcription-notes.pdf', t('roadmap.map.guide.f3c')],
        ['⚠️', t('roadmap.map.guide.f3d')],
        ['—', t('roadmap.map.guide.f3e')],
      ]),
      p(t('roadmap.map.guide.f3f')),
      tree(
        'Biology/\n├── 01 Cell biology/        → step 1 (every file)\n├── 02 DNA replication/\n│   ├── lecture.pdf\n│   └── notes.md\n└── book.pdf               → named in the Roadmap with pages per step',
      ),
    ),
    sec(t('roadmap.map.guide.f4'), p(t('roadmap.map.guide.f4a'))),
  );
  /* i18n-ignore-end */
  return [mapGuide, filesGuide];
}
