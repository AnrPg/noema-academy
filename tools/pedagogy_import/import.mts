/**
 * The pedagogy catalogue's importer (plan PD1-CAT, docs/adr/055, docs/PEDAGOGY.md): Little Kenling's ontology → through
 * the ACL (acl.mts) → library/pedagogy/<version>.json, a release noema-api imports with pedagogy.import_release.
 * Deterministic: the same source, additions (noema.json), id table (idmap.json) and approved corrections (corrections.json)
 * give the same bytes. A release never changes: a version already written with other content is refused.
 *
 *   node --experimental-strip-types --no-warnings tools/pedagogy_import/import.mts --source ../lil_greekling --version 1.0.0
 *     [--out <file>] [--check]   (--check: only compare with the file already written)
 *   node --experimental-strip-types --no-warnings tools/pedagogy_import/import.mts --decisions
 *     prints the decisions pedagogy.import_release carries with the release: the proposals its corrections came from
 *     (approved) and those listed under "rejected" in corrections.json.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { policyFor, type Binding } from '../../src/features/agents/domain/policy.ts';
import { releaseHash, releaseProblems } from '../../src/features/pedagogy/domain/catalog.ts';
import { aclRelease, type ApprovedCorrection, type IdMap, type NoemaAdditions } from './acl.mts';
import { readSource } from './read_source.mts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const arg = (name: string): string | undefined => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const readJson = <T,>(f: string): T => JSON.parse(fs.readFileSync(f, 'utf8')) as T;

export const SOURCE_NAME = 'Little Kenling pedagogy ontology (its ADRs 0017, 0019, 0020), through the noema-academy ACL';

/** The release text as written: canonical order of the object as built, two-space JSON, a final newline. */
export const releaseText = (r: object): string => `${JSON.stringify(r, null, 1)}\n`;

/** every term the run-time policy can bind: the defaults and the tutor questionnaire's answers (docs/adr/027) */
const POLICY: readonly Binding[] = [
  ...new Map(
    [...policyFor({ style: 'socratic', order: 'depth' }).bindings, ...policyFor({ style: 'direct', order: 'breadth' }).bindings].map(b => [
      b.term,
      b,
    ]),
  ).values(),
];

/** The decisions an import carries (S2-26): each correction's proposal approved, each listed rejection rejected. */
export const decisionsOf = (file: {
  readonly corrections: readonly ApprovedCorrection[];
  readonly rejected?: readonly string[];
}): { id: string; status: 'approved' | 'rejected' }[] => [
  ...[...new Set(file.corrections.flatMap(c => (c.proposal !== undefined ? [c.proposal] : [])))].map(id => ({ id, status: 'approved' as const })),
  ...[...new Set(file.rejected ?? [])].map(id => ({ id, status: 'rejected' as const })),
];

const main = async (): Promise<void> => {
  if (process.argv.includes('--decisions')) {
    const file = readJson<{ corrections: ApprovedCorrection[]; rejected?: string[] }>(path.join(HERE, 'corrections.json'));
    console.log(JSON.stringify({ decisions: decisionsOf(file) }, null, 1));
    return;
  }
  const sourceRoot = path.resolve(arg('source') ?? path.join(ROOT, '..', 'lil_greekling'));
  const version = arg('version') ?? '1.0.0';
  const out = path.resolve(arg('out') ?? path.join(ROOT, 'library/pedagogy', `${version}.json`));
  const idmapFile = path.join(HERE, 'idmap.json');
  const { snapshot, revision } = await readSource(sourceRoot);
  const additions = readJson<NoemaAdditions>(path.join(HERE, 'noema.json'));
  const corrections = readJson<{ corrections: ApprovedCorrection[] }>(path.join(HERE, 'corrections.json')).corrections;
  const idmap = fs.existsSync(idmapFile) ? readJson<IdMap>(idmapFile) : undefined;
  const {
    release,
    idmap: ids,
    notes,
  } = aclRelease(snapshot, {
    version,
    source: SOURCE_NAME,
    additions,
    policy: POLICY,
    ...(idmap ? { idmap } : {}),
    corrections,
  });
  const problems = releaseProblems(release);
  if (problems.length) throw new Error(`the release is not sound:\n  ${problems.join('\n  ')}`);
  const text = releaseText(release);
  const hash = releaseHash(release);
  const had = fs.existsSync(out) ? fs.readFileSync(out, 'utf8') : null;
  if (process.argv.includes('--check')) {
    if (had !== text) throw new Error(`${path.relative(ROOT, out)} differs from a fresh import of ${sourceRoot} (${revision})`);
    console.log(`pedagogy_import: ${path.relative(ROOT, out)} is what the source gives (${hash})`);
    return;
  }
  if (had !== null && had !== text)
    throw new Error(`${path.relative(ROOT, out)} exists with other content: a release never changes; write a new --version`);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, text);
  fs.writeFileSync(idmapFile, `${JSON.stringify(ids, null, 1)}\n`);
  for (const n of notes) console.log(`  note: ${n}`);
  console.log(
    `pedagogy_import: ${path.relative(ROOT, out)} — ${String(release.axes.length)} axes, ${String(release.terms.length)} terms, ` +
      `${String(release.templates.length)} templates, ${String(release.dimensions.length)} dimensions, ${String(release.bindings.length)} bindings; ` +
      `${String(Buffer.byteLength(text))} bytes; sha256 ${hash}; source revision ${revision}`,
  );
};

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  main().catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
