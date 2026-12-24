/* The Roadmap screens' views of the services' values (src/features/roadmaps/ui/data.ts) and back (review L2-4): the screens
   read a narrow view of a row, an item or a proposal, and hand the item and the proposal back to the services (From your
   sources), and the maps the import dialog reads. What goes out is mapped field by field; what comes back is checked field by field — a value the screens did not
   get from here is refused with invariant.failed, never cast. */
import { NoemaError } from '../kernel/errors.ts';
import { asText } from '../kernel/text.ts';
import type { SourceItem as OwnItem, SourcePlanResult, PlanStep } from '../features/roadmaps/domain/source-plan.ts';
import type { MaterialFile } from '../features/roadmaps/application/source-plan.ts';
import type { MemberRow, SharedRow } from '../features/roadmaps/application/share-rows.ts';
import type { ImportChapter, ParsedMap, ParsedStep } from '../features/roadmaps/domain/import.ts';
import type { PlannedChapter, Step } from '../features/roadmaps/domain/model.ts';
import type { Invite, Member, ParsedMap as ParsedMapView, SourceItem, SourcePlan } from '../features/roadmaps/ui/index.ts';

type Rec = Readonly<Record<string, unknown>>;
const isRec = (x: unknown): x is Rec => !!x && typeof x === 'object' && !Array.isArray(x);
const bad = (what: string): NoemaError => new NoemaError('invariant.failed', `the Roadmap screens handed back ${what} they were not given`);
const text = (r: Rec, k: string, what: string): string => {
  const v = r[k];
  if (typeof v !== 'string') throw bad(what);
  return v;
};
const texts = (x: unknown, what: string): string[] => {
  if (!Array.isArray(x) || !x.every((s): s is string => typeof s === 'string')) throw bad(what);
  return [...x];
};

/** 👥 An invitation as the Knowledge screen lists it (its step count from the shared map's counts). */
export function inviteView(i: Rec): Invite {
  const counts = isRec(i['meta']) && isRec(i['meta']['counts']) ? i['meta']['counts'] : {};
  const steps = counts['steps'];
  const opt = (k: 'owner_name' | 'language' | 'message'): Partial<Invite> => (typeof i[k] === 'string' ? { [k]: i[k] } : {});
  return {
    curriculum: asText(i['curriculum']),
    title: asText(i['title']),
    ...opt('owner_name'),
    ...opt('language'),
    ...opt('message'),
    ...(typeof steps === 'number' && steps ? { steps } : {}),
  };
}

/** A person a Roadmap is shared with. */
export const memberView = (m: MemberRow): Member => ({
  email: m.email ?? '',
  status: m.status ?? '',
  ...(typeof m['name'] === 'string' ? { name: m['name'] } : {}),
});

/** 🌍 A public Roadmap's row, before what this device knows of it (have, own). */
export function publicView(x: SharedRow): {
  id: string;
  title: string;
  description?: string;
  owner?: string;
  owner_name?: string;
  language?: string;
  updated_at?: string;
  steps: number;
  prepared: number;
} | null {
  if (!x.id) return null;
  const steps = x.meta?.['counts'] && isRec(x.meta['counts']) ? x.meta['counts']['steps'] : 0;
  return {
    id: x.id,
    title: x.title ?? '',
    ...(x.description ? { description: x.description } : {}),
    ...(x.owner ? { owner: x.owner } : {}),
    ...(x.owner_name ? { owner_name: x.owner_name } : {}),
    ...(x.language ? { language: x.language } : {}),
    ...(x.updated_at ? { updated_at: x.updated_at } : {}),
    steps: typeof steps === 'number' ? steps : 0,
    prepared: x.prepared ?? 0,
  };
}

/** 📚 An item of the inventory, as the screens get it (every field: the screens hand it back). */
export const itemView = (it: OwnItem<MaterialFile>): SourceItem => ({ ...it });

/** The item back: every field the services read, checked. */
export function itemBack(v: SourceItem): OwnItem<MaterialFile> {
  const r: Rec = { ...v },
    what = 'an item of the inventory';
  const num = (k: string): number => {
    const x = r[k];
    if (typeof x !== 'number') throw bad(what);
    return x;
  };
  const outline = r['outline'];
  if (!Array.isArray(outline) || typeof r['paged'] !== 'boolean') throw bad(what);
  const file = r['file'];
  return {
    path: text(r, 'path', what),
    name: text(r, 'name', what),
    size: num('size'),
    type: text(r, 'type', what),
    kind: text(r, 'kind', what),
    pages: num('pages'),
    paged: r['paged'],
    outline: outline.map((o: unknown) => {
      if (!isRec(o)) throw bad(what);
      const page = o['page'];
      return {
        title: asText(o['title']),
        depth: typeof o['depth'] === 'number' ? o['depth'] : 0,
        page: typeof page === 'number' ? page : null,
      };
    }),
    excerpt: text(r, 'excerpt', what),
    ...(file instanceof File ? { file } : {}),
  };
}
export const itemsBack = (inv: readonly SourceItem[]): OwnItem<MaterialFile>[] => inv.map(itemBack);

/** A proposal back (the screens may rename it: { ...plan, title }): every field the services read, checked. */
export function planBack(p: SourcePlan): SourcePlanResult {
  const r: Rec = { ...p },
    what = 'a proposal';
  const via = r['via'],
    recommend = r['recommend'];
  if (via !== 'estimate' && via !== 'ai' && via !== 'app') throw bad(what);
  if (recommend !== 'course' && recommend !== 'roadmap') throw bad(what);
  const course = r['course'],
    roadmap = r['roadmap'];
  if (!isRec(course) || !Array.isArray(course['chapters']) || !isRec(roadmap) || !Array.isArray(roadmap['steps'])) throw bad(what);
  const chapters = course['chapters'].map((x: unknown) => {
    if (!isRec(x)) throw bad(what);
    return { title: text(x, 'title', what), summary: asText(x['summary']), files: texts(x['files'], what) };
  });
  const steps = roadmap['steps'].map((x: unknown): PlanStep => {
    if (!isRec(x)) throw bad(what);
    return {
      ref: text(x, 'ref', what),
      title: text(x, 'title', what),
      summary: asText(x['summary']),
      role: text(x, 'role', what),
      prerequisites: texts(x['prerequisites'], what),
      files: texts(x['files'], what),
    };
  });
  return {
    via,
    recommend,
    reasons: texts(r['reasons'], what),
    title: text(r, 'title', what),
    summary: asText(r['summary']),
    course: { chapters },
    roadmap: { steps },
  };
}

/* ---------- 📥 a map read by the import dialog ---------- */
const parsedBacks = new WeakMap<ParsedMapView, ParsedMap>();
const chapterView = (ch: ImportChapter | PlannedChapter): PlannedChapter => ({
  ...ch,
  goals: (ch.goals ?? []).filter((g): g is string => typeof g === 'string'),
  coverage: (ch.coverage ?? []).filter((g): g is string => typeof g === 'string'),
});
function stepView(n: ParsedStep): Step {
  const { part, chapters, ...rest } = n;
  return { ...rest, ...(part === undefined ? {} : { part }), chapters: chapters.map(chapterView) };
}
/** 📥 A map the import service read, as the import dialog shows it; parsedBack gives the service's own map back. */
export function parsedView(p: ParsedMap): ParsedMapView {
  const v: ParsedMapView = {
    format: p.format,
    title: p.title,
    ...(typeof p.language === 'string' ? { language: p.language } : {}),
    nodes: Object.fromEntries(Object.entries(p.nodes).map(([id, n]) => [id, stepView(n)])),
    edges: p.edges,
    order: p.order,
    warnings: p.warnings,
    stats: p.stats,
  };
  parsedBacks.set(v, p);
  return v;
}
export function parsedBack(v: ParsedMapView): ParsedMap {
  const p = parsedBacks.get(v);
  if (!p) throw bad('a map');
  return p;
}
