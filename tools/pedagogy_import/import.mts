/**
 * The pedagogy catalogue's importer (plan PD1-CAT, docs/adr/055, docs/PEDAGOGY.md): Little Kenling's ontology → through
 * the ACL (acl.mts) → library/pedagogy/<version>.json, a release noema-api imports with pedagogy.import_release.
 * Deterministic: the same source, additions (noema.json), id table (idmap.json), translations (translations.json, from the
 * release it names on) and approved corrections (corrections.json) give the same bytes. A release never changes: a version already written with other content is refused.
 * Each release records the source commit it was made from (sources.json): a release is made only from a clean checkout,
 * and --check imports afresh from THAT commit (git archive of the checkout into a temporary folder), so the check holds
 * however far the source has moved on since.
 *
 *   node --experimental-strip-types --no-warnings tools/pedagogy_import/import.mts --source ../lil_greekling --version 1.0.0
 *     [--out <file>] [--check]   (--check: only compare with the file already written, imported from its recorded commit)
 *   node --experimental-strip-types --no-warnings tools/pedagogy_import/import.mts --decisions
 *     prints the decisions pedagogy.import_release carries with the release: the proposals its corrections came from
 *     (approved) and those listed under "rejected" in corrections.json.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { policyFor, type Binding } from '../../src/features/agents/domain/policy.ts';
import { compareVersions, releaseHash, releaseProblems } from '../../src/features/pedagogy/domain/catalog.ts';
import { releaseWarnings } from '../../src/features/pedagogy/domain/release-warnings.ts';
import { aclRelease, type ApprovedCorrection, type IdMap, type NoemaAdditions, type Translations } from './acl.mts';
import { readSource } from './read_source.mts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const arg = (name: string): string | undefined => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const readJson = <T,>(f: string): T => JSON.parse(fs.readFileSync(f, 'utf8')) as T;

/** what a release is read from in the source: its code (the ontology and the modules it imports) and the learning units (read_source.mts) */
export const SOURCE_PATHS = ['src', 'content/learning'] as const;
/** the source commit each release was made from: version → { commit } (sources.json) */
export type SourceCommits = Readonly<Record<string, { readonly commit: string; readonly note?: string }>>;
export const SOURCES_FILE = path.join(HERE, 'sources.json');
export const sourceCommits = (): SourceCommits => (fs.existsSync(SOURCES_FILE) ? readJson<{ releases: SourceCommits }>(SOURCES_FILE).releases : {});

const git = (root: string, ...args: string[]): string => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' }).trim();

/**
 * The checkout's commit, refused when what the importer reads has changes not committed, or when the commit is on no
 * remote branch (a release must be reproducible: `--check` elsewhere fetches the commit it records; phase-3 review S1-15).
 */
const cleanCommit = (root: string): string => {
  const commit = git(root, 'rev-parse', 'HEAD');
  if (git(root, 'status', '--porcelain', '--', ...SOURCE_PATHS))
    throw new Error(`${root}: ${SOURCE_PATHS.join(', ')} have changes not committed; a release is made from a commit`);
  if (!git(root, 'branch', '--remotes', '--contains', commit))
    throw new Error(`${root}: ${commit} is on no remote branch; push it first, so that a check elsewhere can fetch it`);
  return commit;
};

/** The source as it was at a commit: the paths the importer reads, extracted from the checkout's history (read-only). */
const sourceAt = (root: string, commit: string): string => {
  try {
    git(root, 'cat-file', '-e', `${commit}^{commit}`);
  } catch {
    throw new Error(`${root} does not have the commit ${commit} this release was made from: run git -C ${root} fetch`);
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pedagogy-source-'));
  const tar = path.join(dir, 'source.tar');
  try {
    execFileSync('git', ['-C', root, 'archive', '--format=tar', '-o', tar, commit, '--', ...SOURCE_PATHS]);
    execFileSync('tar', ['-xf', tar, '-C', dir]);
    fs.rmSync(tar);
  } catch (thrown) {
    // nothing is left behind when the archive or its extraction fails
    fs.rmSync(dir, { recursive: true, force: true });
    throw thrown;
  }
  return dir;
};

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

export const TRANSLATIONS_FILE = path.join(HERE, 'translations.json');
/** The translations a version is made with: none before the release translations.json names (older ones stay byte for byte). */
export const translationsFor = (version: string, tr: Translations | undefined): Translations | undefined =>
  tr && compareVersions(version, tr.from) >= 0 ? tr : undefined;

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
  const check = process.argv.includes('--check');
  const recorded = sourceCommits()[version]?.commit;
  if (check && !recorded) throw new Error(`no source commit is recorded for ${version} in ${path.relative(ROOT, SOURCES_FILE)}`);
  const revision = check && recorded ? recorded : cleanCommit(sourceRoot);
  const readFrom = check ? sourceAt(sourceRoot, revision) : sourceRoot;
  const { snapshot } = await readSource(readFrom).finally(() => {
    if (readFrom !== sourceRoot) fs.rmSync(readFrom, { recursive: true, force: true });
  });
  const additions = readJson<NoemaAdditions>(path.join(HERE, 'noema.json'));
  const corrections = readJson<{ corrections: ApprovedCorrection[] }>(path.join(HERE, 'corrections.json')).corrections;
  const idmap = fs.existsSync(idmapFile) ? readJson<IdMap>(idmapFile) : undefined;
  const translations = translationsFor(version, fs.existsSync(TRANSLATIONS_FILE) ? readJson<Translations>(TRANSLATIONS_FILE) : undefined);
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
    ...(translations ? { translations } : {}),
    corrections,
  });
  const problems = releaseProblems(release);
  if (problems.length) throw new Error(`the release is not sound:\n  ${problems.join('\n  ')}`);
  const text = releaseText(release);
  const hash = releaseHash(release);
  const had = fs.existsSync(out) ? fs.readFileSync(out, 'utf8') : null;
  if (check) {
    if (had !== text) throw new Error(`${path.relative(ROOT, out)} differs from a fresh import of ${sourceRoot} at ${revision}`);
    console.log(`pedagogy_import: ${path.relative(ROOT, out)} is what the source gives at ${revision} (${hash})`);
    return;
  }
  if (had !== null && had !== text)
    throw new Error(`${path.relative(ROOT, out)} exists with other content: a release never changes; write a new --version`);
  if (recorded && recorded !== revision)
    throw new Error(`${version} was made from ${recorded}, not ${revision}: a release never changes; write a new --version`);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, text);
  fs.writeFileSync(idmapFile, `${JSON.stringify(ids, null, 1)}\n`);
  const releases = { ...sourceCommits(), [version]: { commit: revision } };
  const sorted = Object.fromEntries(Object.entries(releases).sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true })));
  fs.writeFileSync(SOURCES_FILE, `${JSON.stringify({ releases: sorted }, null, 1)}\n`);
  for (const n of [...notes, ...releaseWarnings(release)]) console.log(`  note: ${n}`);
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
