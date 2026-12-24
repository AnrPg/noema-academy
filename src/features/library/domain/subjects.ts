/**
 * The subjects an account sees (the registry's, its private ones, the packs it imported and the cards synced from its other
 * devices), the learner's own names for them, hiding, the Shelf (docs/CURRICULUM.md §9: subjects that teach no step of any
 * Roadmap) and the Roadmap step a subject teaches.
 */
import { localizedSubject, type LocaleView } from './locale.ts';
import type { ChapterInfo, Pack, PackCounts, SubjectEntry, SubjectOverride } from './model.ts';

/** How many chapters, sections and exercises a pack has. */
export function countPack(p: Pick<Pack, 'chapters'>): PackCounts {
  const ch = p.chapters;
  return {
    chapters: ch.length,
    sections: ch.reduce((a, c) => a + (c.sections ?? []).length, 0),
    exercises: ch.reduce((a, c) => a + (c.exercises ?? []).length, 0),
  };
}

/** What the list of an account's subjects is made of. */
export interface SubjectSources {
  readonly account: string;
  /** the library's registry (library/registry.js) */
  readonly registry: readonly SubjectEntry[];
  /** the subjects the profile may see (a profile's list), null: all */
  readonly allow: ReadonlySet<string> | null;
  /** the subjects the learner hid (a:settings.hiddenSubjects) */
  readonly hidden: ReadonlySet<string>;
  /** also the library's own subjects the app opens itself (Today's micro-lessons), which no list shows */
  readonly system: boolean;
  /** the packs kept on this device */
  readonly imported: readonly Pack[];
  /** a pack's synced card (a:packmeta:<id>) */
  card(id: string): SubjectEntry | null;
  /** every synced card of the account (packs imported on another device) */
  readonly cards: readonly SubjectEntry[];
  /** the learner's own name for a subject */
  override(id: string): SubjectOverride | null;
  readonly locale: LocaleView;
}

const chaptersOf = (p: Pack): ChapterInfo[] =>
  p.chapters.map(c => ({ id: c.id, ...(c.num === undefined ? {} : { num: c.num }), sections: (c.sections ?? []).length }));

/** Every subject the account sees, in the learner's language, with its own names and whether it is hidden. */
export function listSubjects(src: SubjectSources): SubjectEntry[] {
  const acc = src.account;
  const list: SubjectEntry[] = src.registry
    .filter(s =>
      s.system ? src.system && !s.owner : (!s.owner || s.owner === acc) && (!src.allow || src.allow.has(s.id) || s.owner === acc),
    )
    .map(s => ({ ...s, origin: s.owner ? 'private' : 'library' }));
  for (const p of src.imported) {
    const m = p.subject,
      extra: Partial<SubjectEntry> = src.card(m.id) ?? {};
    if (list.some(s => s.id === m.id)) continue;
    // The synced card (written by the connector when Claude saves a new version, or by another device) wins over the copy
    // kept on this device: a different version there means the copy is out of date → getPack downloads it. A translation
    // saved since (noema_save_translation keeps the version and names the language on the card) counts too.
    const newer =
      !!(extra.version && extra.version !== (p.version ?? null)) || (extra.contentLocales ?? []).some(l => !p.translations?.[l]);
    list.push(
      newer
        ? {
            ...m,
            ...extra,
            id: m.id,
            origin: 'imported',
            counts: extra.counts ?? p.counts ?? countPack(p),
            version: extra.version ?? null,
            updateAvailable: true,
          }
        : {
            ...extra,
            ...m,
            origin: 'imported',
            counts: p.counts ?? countPack(p),
            version: p.version ?? null,
            ...opt('sharedBy', extra.sharedBy),
            ...opt('publicFrom', extra.publicFrom),
            ...opt('publicOwner', extra.publicOwner),
            contentLocales: Object.keys(p.translations ?? {}),
            chapters: chaptersOf(p),
          },
    );
  }
  // imported packs known from synced cards (imported on another device, kept in the account's storage)
  for (const m of src.cards) if (!list.some(s => s.id === m.id)) list.push({ ...m, origin: 'imported' });
  return list.map(s => {
    const L = localizedSubject(s, src.locale),
      mine = L.metaLocale ? { _origTitle: L.title ?? '', _origDesc: L.description ?? '' } : {};
    return { ...L, ...mine, ...ownWords(src.override(s.id)), hidden: src.hidden.has(s.id) };
  });
}
const opt = <K extends string, V>(k: K, v: V | undefined): Partial<Record<K, V>> => (v === undefined ? {} : ({ [k]: v } as Record<K, V>));

/** The words of an override a list shows (title, description, emoji). */
export function ownWords(o: SubjectOverride | null): SubjectOverride {
  if (!o) return {};
  return {
    ...(o.title ? { title: o.title } : {}),
    ...(o.description != null ? { description: o.description } : {}),
    ...(o.emoji ? { emoji: o.emoji } : {}),
  };
}
/** The override after a change: '' or null removes a word; null when nothing is left (the key goes). */
export function nextOverride(
  cur: SubjectOverride | null,
  change: Readonly<Record<string, string | null | undefined>>,
): SubjectOverride | null {
  const next: Record<string, unknown> = { ...(cur ?? {}), ...change };
  for (const k of Object.keys(next)) if (next[k] === '' || next[k] == null) Reflect.deleteProperty(next, k);
  return Object.keys(next).length ? next : null;
}
/** The words to keep when the learner saves the edit form: what equals the pack's own words is no override. */
export function editedWords(
  s: Pick<SubjectEntry, '_origTitle' | '_origDesc'>,
  title: string,
  description: string,
): { title: string; description: string } {
  const t = title.trim(),
    d = description.trim();
  return { title: t === (s._origTitle ?? '') ? '' : t, description: s._origDesc != null && d === s._origDesc ? '' : d };
}
/** The hidden subjects after hiding or showing one. */
export function nextHidden(hidden: readonly string[] | undefined, id: string, hide: boolean): string[] {
  const h = new Set(hidden ?? []);
  if (hide) h.add(id);
  else h.delete(id);
  return [...h];
}

/** A subject the learner made, imported or was given (they may delete or share it); the library's and private ones are not. */
export const isOwn = (s: Pick<SubjectEntry, 'origin'>): boolean => s.origin !== 'library' && s.origin !== 'private';
/** A language course (never on the Shelf, its own pages). */
export const isLanguage = (s: Pick<SubjectEntry, 'id' | 'kind'>): boolean => s.kind === 'language' || s.id.startsWith('lang:');

/** What the Shelf and a subject's step need of a Roadmap. */
export interface RoadmapView {
  readonly id: string;
  readonly nodes: Readonly<
    Record<
      string,
      | { readonly pack?: { readonly id?: string; readonly assigned?: boolean | { readonly from?: string; readonly at?: string } } | null }
      | undefined
    >
  >;
}
export interface RoadmapsView {
  list(): readonly RoadmapView[];
  get(id: string): RoadmapView | null;
}

/** The subjects on the Shelf: studyable, but the Roadmap map is the way to study — not on a step of any Roadmap, not made
    for a step that has not picked it up yet, not hidden, never a language course. */
export function shelfOf(subjects: readonly SubjectEntry[], roadmaps: RoadmapsView | null): SubjectEntry[] {
  const on = new Set<string>();
  for (const c of roadmaps?.list() ?? []) for (const n of Object.values(c.nodes)) if (n?.pack?.id) on.add(n.pack.id);
  const onItsWay = (s: SubjectEntry): boolean => {
    const c = s.curriculum ? roadmaps?.get(s.curriculum) : null,
      n = c && s.node ? c.nodes[s.node] : undefined;
    return !!n && !n.pack;
  };
  return subjects.filter(s => !s.hidden && !on.has(s.id) && !onItsWay(s) && !isLanguage(s));
}

/** A Roadmap step a subject is attached to (NoemaCurriculum.stepsOf). */
export interface StepOn {
  readonly c: RoadmapView;
  readonly nid: string;
}
export interface StepRef {
  readonly id: string;
  readonly node: string;
}
/** The step this tab came from on the map (one subject may teach several steps). */
export interface ViaStep extends StepRef {
  readonly acc: string;
  readonly sid: string;
}
/** The Roadmap step a subject teaches → { id, node } | null: the step it was opened from on the map, else the step it was
    made for while that step still uses it, else the first step it is attached to — or the step it was made for that has
    not picked it up yet. Without Roadmaps: the step the pack names. */
export function stepOf(
  acc: string,
  meta: Pick<SubjectEntry, 'id' | 'curriculum' | 'node'>,
  pack: Pick<Pack, 'curriculum'> | null | undefined,
  roadmaps: (RoadmapsView & { stepsOf(subject: string): readonly StepOn[] }) | null,
  via: ViaStep | null,
): StepRef | null {
  const ref: StepRef | null = pack?.curriculum ?? (meta.curriculum ? { id: meta.curriculum, node: meta.node ?? '' } : null);
  if (!roadmaps) return ref;
  const on = roadmaps.stepsOf(meta.id),
    uses = (r: StepRef | null): boolean => !!r && on.some(x => x.c.id === r.id && x.nid === r.node);
  if (via?.acc === acc && via.sid === meta.id && uses(via)) return { id: via.id, node: via.node };
  if (uses(ref)) return ref;
  const first = on[0];
  if (first) return { id: first.c.id, node: first.nid };
  const c = ref ? roadmaps.get(ref.id) : null;
  return ref && (!c || !c.nodes[ref.node]?.pack?.id) ? ref : null;
}

/** How much of a subject the learner solved: the exercises answered right at least once, of all (0…1). */
export function solvedShare(
  exercises: number | undefined,
  answers: Readonly<Record<string, { readonly ok?: number } | undefined>> | null | undefined,
): number {
  if (!exercises || !answers) return 0;
  return Math.min(1, Object.values(answers).filter(r => (r?.ok ?? 0) > 0).length / exercises);
}

/** A library group (library/groups.json). */
export interface Group {
  readonly id: string;
  readonly title?: string;
  readonly emoji?: string;
}
/** The Shelf's chips by group: the library's groups in their order, then "other" (a subject of no known group); only the
    subjects whose title or description has the search term. */
export function groupSubjects(
  groups: readonly Group[],
  subjects: readonly SubjectEntry[],
  term: string,
): { group: Group; items: SubjectEntry[] }[] {
  const all = groups.some(g => g.id === 'other') ? [...groups] : [...groups, { id: 'other', emoji: '✨' }];
  const q = term.trim().toLowerCase();
  const known = new Set(all.map(g => g.id));
  return all
    .map(g => ({
      group: g,
      items: subjects.filter(s => (s.group && known.has(s.group) ? s.group : 'other') === g.id && (!q || matches(s, q))),
    }))
    .filter(x => x.items.length > 0);
}
/** The search of the lists: the term (lower case) in the title or the description. */
export const matches = (s: Pick<SubjectEntry, 'title' | 'description'>, q: string): boolean =>
  `${s.title ?? ''} ${s.description ?? ''}`.toLowerCase().includes(q.trim().toLowerCase());
