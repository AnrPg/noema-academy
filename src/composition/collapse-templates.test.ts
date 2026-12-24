/* The squeeze of Lit templates' white space (tools/esbuild.mjs collapseTemplates, phase-2 review S3-32): a run of
   spaces in html`` becomes one space; a quoted string of a css`` template stays as written; a template with <pre> too. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

interface Plugin {
  setup(b: { onLoad(o: { filter: RegExp }, f: (a: { path: string }) => unknown): void }): Promise<void>;
}

test('collapse: html runs squeezed, a css string kept, <pre> left as written', async () => {
  const tools = path.resolve(import.meta.dirname, '../../tools/esbuild.mjs');
  const { collapseTemplates } = (await import(tools)) as { collapseTemplates: (root: string) => Plugin };
  const root = mkdtempSync(path.join(tmpdir(), 'collapse-'));
  try {
    mkdirSync(path.join(root, 'src'));
    const file = path.join(root, 'src', 'x.ts');
    writeFileSync(
      file,
      [
        'const a = html`<p>  two   spaces  </p>`;',
        'const b = css`.x::after {  content: "a  b";  quotes: \'  \' ;  }`;',
        'const c = html`<pre>  kept  </pre>`;',
      ].join('\n'),
    );
    let load: ((a: { path: string }) => unknown) | null = null;
    await collapseTemplates(root).setup({
      onLoad: (_o, f) => {
        load = f;
      },
    });
    assert.ok(load);
    const out = (await (load as (a: { path: string }) => Promise<{ contents: string }>)({ path: file })).contents;
    assert.match(out, /<p> two spaces <\/p>/);
    assert.match(out, /content: "a {2}b"; quotes: ' {2}' ; }/, 'a quoted string of css`` keeps its spaces');
    assert.match(out, /<pre> {2}kept {2}<\/pre>/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
