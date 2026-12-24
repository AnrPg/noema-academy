/**
 * A pack made in the browser for one Roadmap step (engine/packgen.js before): the chapter's diagrams turned into pack media,
 * the quantity rules for the AI's repair, the step's material per chapter, the assembled pack and its version. Pure: the
 * caller passes the time.
 */
import { textOf } from '../../../kernel/text.ts';
import { toBase64, utf8Bytes } from '../../../kernel/bytes.ts';
import type { Result } from '../../../kernel/result.ts';
import { ok } from '../../../kernel/result.ts';
import { render, type DiagramSpec, type Region } from './diagram.ts';

/** The content contract the chapter prompt carries (NoemaCore.authoring.spec(): the lazy piece build/authoring.js). */
export interface AuthoringSpec {
  readonly content?: string;
  readonly visual?: string;
}

/** A chapter the planner put into the step (curriculum node chapters). */
export interface ChapterPlan {
  readonly title: string;
  readonly goals?: readonly string[];
  readonly coverage?: readonly string[];
  readonly material?: string;
}

/** The pages read from one file of the step's material. */
export interface MaterialFile {
  readonly srcId: string;
  readonly name: string;
  readonly pdf: boolean;
  readonly pages: readonly string[];
  readonly first: number;
  readonly range: readonly [number, number] | null;
  readonly pageCount: number | null;
}

export interface MaterialText {
  readonly text: string;
  readonly refs: readonly { readonly id: string; readonly pages?: string }[];
}

type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => x !== null && typeof x === 'object' && !Array.isArray(x);
const list = (x: unknown): Obj[] => (Array.isArray(x) ? x.filter(isObj) : []);
const str = (x: unknown): string => (typeof x === 'string' ? x : x === undefined || x === null ? '' : textOf(x));

export interface PackMedia {
  readonly alt: string;
  readonly caption: string;
  readonly credit: string;
  readonly license: 'own';
  readonly origin: 'drawn';
  readonly mime: 'image/svg+xml';
  readonly w: number;
  readonly h: number;
  readonly regions: Region[];
  readonly data: string;
}

/** Renders the chapter's diagrams into pack media (global ids) and points the chapter's references at them. */
export function materialize(ch: Obj, prefix: string): Result<{ chapter: Obj; media: Record<string, PackMedia> }> {
  const media: Record<string, PackMedia> = {};
  const map = new Map<string, string>();
  for (const d of list(ch['diagrams'])) {
    const spec = d as unknown as DiagramSpec;
    const r = render(spec);
    if (!r.ok) return r;
    const gid = `${prefix}-${str(ch['id'])}-${spec.id}`
      .toLowerCase()
      .replace(/[^a-z0-9-]/g, '-')
      .slice(0, 60);
    map.set(spec.id, gid);
    media[gid] = {
      alt: spec.alt || spec.title || '',
      caption: spec.caption || '',
      credit: 'Drawn by noema-academy (diagram kit)', // i18n-ignore (pack content, kept as every pack has it)
      license: 'own',
      origin: 'drawn',
      mime: 'image/svg+xml',
      w: r.value.w,
      h: r.value.h,
      regions: r.value.regions,
      data: 'data:image/svg+xml;base64,' + toBase64(utf8Bytes(r.value.svg)),
    };
  }
  const out = JSON.parse(JSON.stringify(ch)) as Obj;
  delete out['diagrams'];
  for (const s of list(out['sections']))
    for (const b of list(s['blocks'])) {
      const to = map.get(str(b['media']));
      if (b['t'] === 'figure' && to) b['media'] = to;
    }
  for (const e of list(out['exercises'])) {
    const to = map.get(str(e['media']));
    if (to) e['media'] = to;
  }
  return ok({ chapter: out, media });
}

/** Quantity rules for browser-made chapters (scaled-down CONTENT_SPEC). The problems go back to the AI: English. */
/* i18n-ignore-start */
export function quality(ch: Obj): string[] {
  const E: string[] = [];
  const ex = list(ch['exercises']);
  const secs = list(ch['sections']);
  const types = new Set(ex.map(e => str(e['type'])));
  const vis = ex.filter(e => str(e['type']).startsWith('img_'));
  if (ex.length < secs.length * 4) E.push(`only ${ex.length} exercises for ${secs.length} sections — at least 4 per section`);
  for (const s of secs) if (ex.filter(e => e['section'] === s['id']).length < 3) E.push(`section ${str(s['id'])} needs ≥ 3 exercises`);
  if (types.size < 7)
    E.push(
      `use more exercise types (only ${[...types].join(', ')}): mcq, tf, cloze, order, match, bucket, odd, scenario, free, flaw, case, predict, tree, inquiry, debate, calc/spotbug/write where they fit, and the picture types`,
    );
  const diagrams = list(ch['diagrams']);
  const pics = diagrams.length > 0; // pictures only where they teach (docs/VISUAL.md §5): a chapter may have none
  if (pics && vis.length < 3) E.push('≥ 3 picture exercises (img_*) on your diagrams are required');
  const used = new Map<string, number>();
  for (const e of vis) used.set(str(e['media']), (used.get(str(e['media'])) ?? 0) + 1);
  for (const d of diagrams) if ((used.get(str(d['id'])) ?? 0) < 2) E.push(`diagram "${str(d['id'])}" needs ≥ 2 picture exercises`);
  if (pics && !secs.some(s => list(s['blocks']).some(b => b['t'] === 'figure'))) E.push('add a {"t":"figure"} block showing your diagram');
  const tagged = ex.filter(e =>
    (Array.isArray(e['tags']) ? (e['tags'] as unknown[]) : []).some(t => t === 'pitfall' || t === 'debug' || t === 'exam'),
  ).length;
  if (tagged < ex.length * 0.25) E.push('≥ 25 % of the exercises must be tagged pitfall, debug or exam');
  const idOk = new RegExp(`^${str(ch['id'])}-e\\d{3}$`);
  for (const e of ex)
    if (!idOk.test(str(e['id']))) {
      E.push(`exercise id "${str(e['id'])}" must look like ${str(ch['id'])}-e001`);
      break;
    }
  for (const f of list(ch['flashcards']))
    if (!secs.some(s => s['id'] === f['section'])) {
      E.push(`flashcard section "${str(f['section'])}" does not exist`);
      break;
    }
  return E;
}
/* i18n-ignore-end */

const MATERIAL_CHARS = 160000;

/** The part of the material a chapter comes from ("file.pdf pp. 12–30" from the planner), else all of it (capped). */
export function materialFor(material: readonly MaterialFile[] | undefined, ch: ChapterPlan): MaterialText | null {
  const M = material ?? [];
  if (!M.length) return null;
  const want = ch.material ?? '';
  const nm = (x: string): string => x.toLowerCase().replace(/\.[a-z0-9]+$/, '');
  const file = M.find(m => want.toLowerCase().includes(nm(m.name))) ?? (M.length === 1 ? M[0] : undefined);
  const r = /(\d{1,5})\s*[–-]\s*(\d{1,5})/.exec(want) ?? /p{1,2}\.\s*(\d{1,5})/.exec(want);
  if (file && r && file.pdf) {
    const a = Number(r[1]),
      b = Number(r[2] ?? r[1]);
    const txt = file.pages
      .slice(Math.max(0, a - file.first), Math.max(0, b - file.first + 1))
      .map((t, i) => `[${file.name} p. ${Math.max(a, file.first) + i}]\n${t}`)
      .join('\n\n');
    // i18n-ignore (pack content: a chapter's source pages)
    if (txt.trim()) return { text: txt.slice(0, MATERIAL_CHARS), refs: [{ id: file.srcId, pages: `σ. ${a}–${b}` }] };
  }
  const files = file ? [file] : M;
  const all = files
    // i18n-ignore (page markers in the prompt)
    .map(m => m.pages.map((t, i) => `[${m.name} ${m.pdf ? 'p. ' + String(m.first + i) : 'part ' + String(i + 1)}]\n${t}`).join('\n\n'))
    .join('\n\n');
  return { text: all.slice(0, MATERIAL_CHARS), refs: files.map(m => ({ id: m.srcId })) };
}

/** What the generator keeps between steps (resumed after a reload). */
export interface Run {
  readonly id: string;
  readonly created: number;
  chapters: Obj[];
  media: Record<string, unknown>;
  usage: { input: number; output: number };
  material?: MaterialFile[];
  research?: string;
  sources?: { readonly title?: string; readonly url?: string }[];
  meta?: Obj;
  tr?: Record<string, Obj[]>;
}

export const newRun = (id: string, now: number): Run => ({ id, created: now, chapters: [], media: {}, usage: { input: 0, output: 0 } });

/** The Roadmap and the step the pack is made for (the parts the assembly reads). */
export interface StepOf {
  readonly id: string;
  readonly language?: string;
  readonly nodes: Readonly<Record<string, { readonly title: string } | undefined>>;
  readonly edges: readonly { readonly from: string; readonly to: string }[];
}

/** The pack of a finished run: the subject's texts are pack content (in the Roadmap's language or neutral). */
/* i18n-ignore-start */
export function assemble(run: Run, c: StepOf, nodeId: string, packId: string, nowIso: string): Obj {
  const M = run.meta ?? {};
  const day = nowIso.slice(0, 10);
  const title = c.nodes[nodeId]?.title ?? '';
  const prior = c.edges
    .filter(e => e.to === nodeId)
    .map(e => c.nodes[e.from]?.title)
    .filter(Boolean)
    .join('; ');
  const subject = {
    id: packId,
    title,
    appTitle: title,
    emoji: M['emoji'],
    group: 'curriculum',
    description: M['description'],
    language: c.language,
    features: { math: !!M['math'], code: !!M['code'] },
    authoring: { minVisualPerChapter: 3, minExercisesPerPicture: 3 },
    hero: { headline: M['headline'], mantra: M['mantra'] },
    searchExamples: M['searchExamples'],
    tutor: { ...(isObj(M['tutor']) ? M['tutor'] : {}), prior: `Already mastered: ${prior || 'nothing specific'}.` },
  };
  const sources = run.material
    ? {
        sources: run.material.map(m => ({
          id: m.srcId,
          title: m.name.replace(/\.[a-z0-9]+$/i, ''),
          fileName: m.name,
          file: 'sources/' + m.name,
          pages: m.range ? `${m.range[0]}–${m.range[1]}` : m.pageCount ? `1–${m.pageCount}` : '',
          added: day,
          emoji: '📄',
        })),
        chapters: Object.fromEntries(run.chapters.map(ch => [str(ch['id']), ch['src']])),
        patches: {},
      }
    : {
        sources: [
          {
            id: 'web',
            title: 'Web research (Gemini + Google Search)',
            subtitle: (run.sources ?? [])
              .map(s => s.title)
              .slice(0, 6)
              .join(' · '),
            added: day,
            emoji: '🔎',
          },
          ...(run.sources ?? []).map((s, i) => ({ id: 's' + String(i + 1), title: s.title, url: s.url, added: day, emoji: '🌐' })),
        ],
        chapters: Object.fromEntries(run.chapters.map(ch => [str(ch['id']), 'web'])),
        patches: {},
      };
  const pack: Obj = {
    format: 'noema-pack',
    v: 3,
    subject,
    sources,
    chapters: run.chapters,
    media: run.media,
    builtAt: nowIso,
    generatedBy: 'gemini',
    curriculum: { id: c.id, node: nodeId },
  };
  const tr = run.tr ?? {};
  if (Object.keys(tr).length) {
    pack['v'] = 2;
    // the app keeps each in its own file (loader storeTranslations)
    pack['translations'] = Object.fromEntries(Object.entries(tr).map(([loc, chs]) => [loc, { chapters: chs }]));
  }
  return pack;
}
/* i18n-ignore-end */

/** A short version stamp of the chapters' text ('g' + hash), as the old generator wrote it. */
export function versionOf(chapters: unknown): string {
  let h = 0;
  const js = JSON.stringify(chapters);
  for (let i = 0; i < js.length; i += 7) h = (h * 31 + js.charCodeAt(i)) >>> 0;
  return 'g' + h.toString(16);
}
