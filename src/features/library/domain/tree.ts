/**
 * My subjects (#/subjects): every subject grouped by Roadmap › station (the step it teaches) › chapter, then the Shelf, then
 * the language courses; and a subject's chapters with what the learner has read of each.
 */
import { isLanguage } from './subjects.ts';
import type { ChapterInfo, SubjectEntry } from './model.ts';

export interface TreeRoadmap {
  readonly id: string;
  readonly nodes: Readonly<Record<string, { readonly pack?: { readonly id?: string } | null } | undefined>>;
}
/** R: the Roadmaps as the source lists them (the app's own records); the tree hands each back as it got it. */
export interface TreeRoadmaps<R extends TreeRoadmap = TreeRoadmap> {
  list(): readonly R[];
  /** the steps in the map's order */
  order(c: R): readonly string[];
  title(c: R): string;
  /** a step as the learner reads it: its title and the chapters planned for it */
  node(c: R, id: string): { readonly title?: string; readonly chapters?: readonly { readonly title?: string }[] } | null;
}
/** A station: the subject a step is taught by (or a subject of the Shelf), under the step's title. */
export interface Station {
  readonly key: string;
  readonly subject: SubjectEntry;
  readonly title: string;
  readonly planned: readonly { readonly title?: string }[];
}
export type TreeGroup =
  | { readonly kind: 'roadmap'; readonly key: string; readonly title: string; readonly stations: readonly Station[] }
  | { readonly kind: 'shelf' | 'lang'; readonly key: string; readonly stations: readonly Station[] };

export function subjectTree(subjects: readonly SubjectEntry[], R: TreeRoadmaps | null): TreeGroup[] {
  const byId = new Map(subjects.map(s => [s.id, s] as const)),
    placed = new Set<string>(),
    groups: TreeGroup[] = [];
  if (R)
    for (const c of R.list()) {
      const packOf = (id: string): string | undefined => c.nodes[id]?.pack?.id;
      const ids = [...new Set([...R.order(c), ...Object.keys(c.nodes)])].filter(id => {
        const p = packOf(id);
        return !!p && byId.has(p);
      });
      if (!ids.length) continue;
      const stations = ids.map(id => {
        const s = byId.get(packOf(id) ?? '') as SubjectEntry,
          n = R.node(c, id);
        placed.add(s.id);
        return { key: 'c:' + c.id + '/' + id, subject: s, title: n?.title ?? s.title ?? s.id, planned: n?.chapters ?? [] };
      });
      groups.push({ kind: 'roadmap', key: 'c:' + c.id, title: R.title(c), stations });
    }
  const rest = subjects.filter(s => !placed.has(s.id)),
    one = (s: SubjectEntry): Station => ({ key: 's:' + s.id, subject: s, title: s.title ?? s.id, planned: [] });
  const shelf = rest.filter(s => !isLanguage(s)),
    langs = rest.filter(s => isLanguage(s));
  if (shelf.length) groups.push({ kind: 'shelf', key: 'shelf', stations: shelf.map(one) });
  if (langs.length) groups.push({ kind: 'lang', key: 'lang', stations: langs.map(one) });
  return groups;
}

/** A chapter of a station as the list shows it. */
export interface ChapterRow {
  readonly id: string;
  readonly num: number;
  readonly title: string;
  /** every section read */
  readonly done: boolean;
}
/** A subject's chapters (its own, else the chapters planned for its step) and which are read through: `read` the ids of
    the sections read (ch01-s2 …). */
export function chapterRows(s: SubjectEntry, planned: readonly { readonly title?: string }[], read: readonly string[]): ChapterRow[] {
  const per: Record<string, number> = {};
  for (const id of read) {
    const ch = id.split('-s')[0] ?? '';
    per[ch] = (per[ch] ?? 0) + 1;
  }
  const own = s.chapters ?? (s['meta'] as { chapters?: readonly ChapterInfo[] } | undefined)?.chapters ?? [];
  const chs: readonly ChapterInfo[] = own.length
    ? own
    : planned.map((p, i) => ({ num: i + 1, ...(p.title === undefined ? {} : { title: p.title }) }));
  return chs.map((c, i) => {
    const num = c.num ?? i + 1,
      id = c.id ?? 'ch' + String(num).padStart(2, '0'),
      n = typeof c.sections === 'number' ? c.sections : (c.sections ?? []).length;
    return { id, num, title: c.title || id, done: n > 0 && (per[id] ?? 0) >= n };
  });
}
