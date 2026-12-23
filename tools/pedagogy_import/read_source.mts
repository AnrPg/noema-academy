/**
 * Reads Little Kenling's pedagogy ontology from a checkout of its repository (read-only) into the ACL's snapshot
 * (acl.mts SourceSnapshot): its TypeScript catalogue is bundled with esbuild and evaluated (it only builds data), its
 * learning units are read for their summaries. The only place that knows where the source keeps things.
 */
import fs from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';
import type { SourceSnapshot } from './acl.mts';

type Text = { el?: string; en?: string; ru?: string };
interface SourceModule {
  ONTOLOGY: { terms: Map<string, SourceSnapshot['terms'][number]>; templates: Map<string, SourceSnapshot['templates'][number]> };
  AXES: SourceSnapshot['axes'];
  SCOPES: SourceSnapshot['scopes'];
  ontologyProblems: () => string[];
}

const UNIT_DIRS = ['term', 'approach', 'technique', 'theory', 'type'];

export async function readSource(root: string): Promise<{ snapshot: SourceSnapshot; revision: string }> {
  const ontology = path.join(root, 'src/domain/ontology');
  if (!fs.existsSync(path.join(ontology, 'catalog.ts')))
    throw new Error(`${root}: no src/domain/ontology/catalog.ts (not a Little Kenling checkout)`);
  const out = await build({
    stdin: {
      contents:
        "export { ONTOLOGY, ontologyProblems } from './catalog.ts'; export { AXES } from './axes.ts'; export { SCOPES } from './scopes.ts';",
      resolveDir: ontology,
      loader: 'ts',
    },
    bundle: true,
    format: 'esm',
    platform: 'neutral',
    write: false,
    logLevel: 'error',
  });
  const code = out.outputFiles[0]?.text ?? '';
  const m = (await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`)) as SourceModule;
  const problems = m.ontologyProblems();
  if (problems.length) throw new Error(`the source's ontology is not sound: ${problems.slice(0, 5).join('; ')}`);
  const units: Record<string, { summary?: Text }> = {};
  for (const id of m.ONTOLOGY.terms.keys())
    for (const dir of UNIT_DIRS) {
      const f = path.join(root, 'content/learning', dir, `${id}.json`);
      if (!fs.existsSync(f)) continue;
      const u = JSON.parse(fs.readFileSync(f, 'utf8')) as { summary?: Text };
      units[id] = u.summary ? { summary: u.summary } : {};
      break;
    }
  const axisUnits: Record<string, { summary?: Text }> = {};
  for (const a of m.AXES) {
    const f = path.join(root, 'content/learning/map/units', `axis-${a.id}.json`);
    if (fs.existsSync(f)) axisUnits[a.id] = { summary: (JSON.parse(fs.readFileSync(f, 'utf8')) as { summary?: Text }).summary ?? {} };
  }
  let revision = 'unknown';
  try {
    const head = fs.readFileSync(path.join(root, '.git/HEAD'), 'utf8').trim();
    revision = head.startsWith('ref: ') ? fs.readFileSync(path.join(root, '.git', head.slice(5)), 'utf8').trim() : head;
  } catch {
    /* not a git checkout: the revision stays unknown */
  }
  return {
    snapshot: {
      axes: m.AXES,
      scopes: m.SCOPES,
      terms: [...m.ONTOLOGY.terms.values()],
      templates: [...m.ONTOLOGY.templates.values()],
      units,
      axisUnits,
    },
    revision,
  };
}
