/* noema-academy — 📥 import a curriculum map you already have (docs/CURRICULUM.md §6b): the reading of a map is the domain
   (domain/import.ts); here the AI's reading (✨ Let the AI read it), a .zip of material, and the record it becomes. Published
   as NoemaCore.roadmaps.import (window.NoemaCurImport keeps the older callers' API: errors are thrown, with readable text). */
import {
  IMPORT_EN,
  IMPORT_SYSTEM,
  S_IMPORT,
  answerToMap,
  checkImportAnswer,
  detect,
  fixCaps,
  importPrompt,
  matchFiles,
  parseArrows,
  parseJSON,
  parseMap,
  parseMermaid,
  parseOutline,
  parseRef,
  refMatches,
  splitFileSection,
  treeToGraph,
  type ImportAnswer,
  type MaterialLike,
  type ParseOptions,
  type ParsedMap,
} from '../domain/import.ts';
import { order } from '../domain/graph.ts';
import type { Roadmap, Step } from '../domain/model.ts';
import { textsOr, without, type Translate } from '../domain/texts.ts';
import type { MaterialItem } from './curriculum-api.ts';
import { NoemaError } from '../../../kernel/errors.ts';
import { failure, must, refusal, type ServiceDeps } from './services.ts';

export interface RecordOptions {
  title?: string;
  language?: string;
  learner?: string;
  provider?: string;
  prefetch?: number;
  nodeBudget?: number;
  source?: string;
}
export interface Assignment {
  /** the learner's file (a File) */
  file: Blob & { name?: string };
  targets?: { id: string; range?: [number, number] | null }[];
}
export interface AiReadOptions {
  provider?: string;
  signal?: AbortSignal;
  onLog?: (m: string) => void;
}
const MIME: Readonly<Record<string, string>> = {
  pdf: 'application/pdf',
  md: 'text/markdown',
  txt: 'text/plain',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
};

export function createImport(deps: ServiceDeps) {
  const C = () => deps.curriculum(),
    W = deps.world;
  const rt: Translate = (k, p) => textsOr(deps.texts?.()?.t, IMPORT_EN)(k, p);
  const refuse = refusal(rt);
  const unwrap = <T>(r: { ok: true; value: T } | { ok: false; error: Error }): T => {
    if (!r.ok) throw NoemaError.from(r.error, 'input.invalid'); // the domain's words for a map it cannot read
    return r.value;
  };
  /** text → { format, title, nodes: { id: {...} }, edges: [{ from, to }], order, warnings, stats } — throws with a readable message. */
  const parse = (text: unknown, o: ParseOptions = {}): ParsedMap => unwrap(parseMap(text, o, rt));
  /** ✨ The AI reads any map (prose too) — only the map's own topics. */
  async function aiRead(
    acc: string,
    text: string,
    { provider = 'auto', signal, onLog = () => undefined }: AiReadOptions = {},
  ): Promise<ParsedMap> {
    const L = W.llm();
    if (!L.pick(acc, provider)) throw refuse('dependency.unavailable', 'roadmap.import.needKey');
    onLog('✨ ' + rt('roadmap.import.aiReading'));
    const { data } = must(
      await L.json<ImportAnswer>({
        acc,
        provider: L.pick(acc, provider),
        signal,
        name: 'submit_imported_map',
        schema: S_IMPORT,
        maxTokens: 16000,
        system: IMPORT_SYSTEM,
        prompt: importPrompt(text),
        validate: d => checkImportAnswer(text, d),
        onRepair: e => {
          onLog('   ↻ ' + rt('roadmap.fixing', { n: e.length }));
        },
      }),
    );
    return unwrap(answerToMap(data, rt));
  }
  /** A .zip of material (a folder per step, or files named after the steps) → its files, each with its path as a hint. */
  async function unzipMaterial(file: Blob): Promise<(Blob & { name: string })[]> {
    const V = W.viewer();
    if (!V) throw failure('dependency.unavailable', 'the file viewer is not available'); // i18n-ignore (never here in the app: the viewer is part of it)
    const entries = must(await V.readZip(await file.arrayBuffer())),
      out: (Blob & { name: string })[] = [];
    const page = W.page();
    for (const e of entries) {
      if (e.dir || /(^|\/)(__MACOSX|\.DS_Store|Thumbs\.db)/.test(e.name) || /(^|\/)\./.test(e.name)) continue;
      const base = e.name.split('/').pop() ?? e.name,
        ext = /\.([a-z0-9]+)$/i.exec(base)?.[1]?.toLowerCase() ?? '';
      out.push(page.file(must(await e.blob()), base, MIME[ext] ?? '', e.name));
    }
    return out;
  }
  /** The curriculum record of a parsed map, not saved (create saves it; the connector stores it in the account). */
  function record(
    parsed: ParsedMap,
    { title, language = 'en', learner = '', provider = 'auto', prefetch = 3, nodeBudget = 8, source = '' }: RecordOptions = {},
  ): Roadmap {
    const c = C().blank({
      goal: title || parsed.title || rt('roadmap.import.defaultTitle'),
      language,
      learner,
      provider,
      prefetch,
      nodeBudget,
      depth: 'imported',
    });
    c.title = c.goal;
    c['imported'] = { format: parsed.format, ai: parsed.ai, at: new Date(deps.clock.now()).toISOString(), text: source.slice(0, 20000) };
    for (const n of Object.values(parsed.nodes)) {
      const rest = without(n, 'fileRefs', 'key');
      const step: Step = {
        ...(rest as Omit<typeof rest, 'part'>),
        ...(rest.part !== undefined ? { part: rest.part } : {}),
        chapters: n.chapters.map((ch, i) => ({
          ref: typeof ch.ref === 'string' && ch.ref ? ch.ref : 'c' + String(i + 1),
          title: ch.title,
          goals: (ch.goals ?? []) as string[],
          coverage: (ch.coverage ?? []) as string[],
        })),
        learningGoals: n.learningGoals,
      };
      c.nodes[n.id] = step;
    }
    c.edges = parsed.edges.map(e => ({ ...e }));
    c.paths = { minimal: [], deep: order(c) };
    const needPlan = Object.values(c.nodes).some(n => !n.chapters?.length);
    c.stage = needPlan ? 'plan' : 'done';
    c.status = needPlan ? 'building' : 'ready';
    c.log = [
      {
        t: deps.clock.now(),
        m:
          '📥 ' +
          rt('roadmap.import.log', { how: parsed.ai ? 'ai' : parsed.format, n: Object.keys(c.nodes).length, links: c.edges.length }),
      },
    ];
    return c;
  }
  /** The parsed map → a saved curriculum (no DAG agents). assignments: [{ file, targets: [{ id, range }] }] —
      every file is stored ONCE for the curriculum and linked to each of its steps (with pages when given). */
  async function create(
    acc: string,
    parsed: ParsedMap,
    {
      assignments = [],
      onLog = () => undefined,
      ...o
    }: RecordOptions & { assignments?: readonly Assignment[]; onLog?: (m: string) => void } = {},
  ): Promise<Roadmap | null> {
    const c = record(parsed, o);
    C().save(acc, c);
    const items: Record<string, MaterialItem[]> = {}; // step → [{ file, range }]
    for (const a of assignments)
      for (const t of a.targets ?? []) if (c.nodes[t.id]) (items[t.id] ??= []).push({ file: a.file, range: t.range ?? null });
    const total = Object.values(items).reduce((x, v) => x + v.length, 0);
    let k = 0;
    for (const [nid, list] of Object.entries(items))
      await C().Edit.addMaterial(acc, c.id, nid, list, {
        onLog: m => {
          onLog(`(${Math.min(total, ++k)}/${total}) ${m}`);
        },
      });
    return C().get(acc, c.id);
  }

  return Object.freeze({
    parse,
    aiRead,
    matchFiles: <F extends MaterialLike>(parsed: Pick<ParsedMap, 'nodes'>, files: readonly F[]) => matchFiles(parsed, files),
    unzipMaterial,
    create,
    detect,
    fixCaps,
    parseOutline,
    treeToGraph,
    parseMermaid,
    parseArrows,
    parseJSON: (obj: unknown) => parseJSON(obj, rt),
    parseRef,
    refMatches,
    splitFileSection,
    record,
    S_IMPORT,
  });
}
export type ImportService = ReturnType<typeof createImport>;
