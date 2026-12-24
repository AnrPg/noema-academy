/**
 * The view-model of the class area's screens (docs/adr/018, 047, 054): pure helpers the screens share, tested on their own
 * (src/composition/inst-class.test.ts). Nothing here calls the server or reads the page.
 *
 *  · shares in basis points as the locale's percentages, with their 95 % range;
 *  · a person's share contracts grouped by what they ask of the learner now;
 *  · the invitations this device made, per tenant and class (the server lists none: each is read again by its id);
 *  · the learners who need help in a fixed order that is no ranking (by id).
 */
import type { I18n } from '../../../ports/i18n.ts';

/** a share in basis points (0–10 000) as the locale's percentage, e.g. "72 %" */
export const pct = (i18n: I18n, bp: number): string =>
  i18n.format.percent(Math.max(0, Math.min(10_000, bp)) / 10_000, { maximumFractionDigits: 0 });

/** "72 %" with its range "(58–83 %)" in the catalog's words */
export const pctRange = (i18n: I18n, bp: number, range: readonly number[]): string =>
  i18n.t('inst.class.pic.share', { share: pct(i18n, bp), low: pct(i18n, range[0] ?? 0), high: pct(i18n, range[1] ?? 10_000) });

export type ContractState = 'proposed' | 'active' | 'paused' | 'declined' | 'ended';

/** contracts by what they ask of the learner: an answer, sharing now (or paused), over */
export function groupContracts<C extends { readonly state: ContractState; readonly proposedAt: string }>(
  list: readonly C[],
): { readonly waiting: C[]; readonly sharing: C[]; readonly over: C[] } {
  const by = (a: C, b: C): number => (a.proposedAt < b.proposedAt ? 1 : a.proposedAt > b.proposedAt ? -1 : 0);
  const s = [...list].sort(by);
  return {
    waiting: s.filter(c => c.state === 'proposed'),
    sharing: s.filter(c => c.state === 'active' || c.state === 'paused'),
    over: s.filter(c => c.state === 'declined' || c.state === 'ended'),
  };
}

/** who needs help, by id: a list, never a ranking (ADR 047) */
export const unranked = <H extends { readonly learnerId: string }>(list: readonly H[]): H[] =>
  [...list].sort((a, b) => (a.learnerId < b.learnerId ? -1 : a.learnerId > b.learnerId ? 1 : 0));

/** the part of the Storage API the invitations' memory needs */
export interface Remember {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const invKey = (tenantId: string, classId: string): string => `noema-inst:invitations:${tenantId}:${classId}`;
const ID = /^[A-Za-z0-9_-]{1,80}$/;

/** the invitations this device made for a class (ids only, newest first) */
export function rememberedInvitations(store: Remember | null, tenantId: string, classId: string): string[] {
  try {
    const raw: unknown = JSON.parse(store?.getItem(invKey(tenantId, classId)) ?? '[]');
    return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string' && ID.test(x)).slice(0, 50) : [];
  } catch {
    return [];
  }
}

/** keeps (or, with `keep` false, forgets) an invitation of a class on this device */
export function rememberInvitation(store: Remember | null, tenantId: string, classId: string, id: string, keep = true): void {
  if (!store || !ID.test(id)) return;
  const now = rememberedInvitations(store, tenantId, classId).filter(x => x !== id);
  try {
    store.setItem(invKey(tenantId, classId), JSON.stringify(keep ? [id, ...now].slice(0, 50) : now));
  } catch {
    // a full or blocked storage: the invitation still works, it is only not listed here again
    return;
  }
}

/** the page's address of a screen, to share (the invitation link): origin and path of this page, then the hash */
export const absoluteLink = (loc: { readonly origin: string; readonly pathname: string } | null, hash: string): string =>
  loc ? `${loc.origin}${loc.pathname}${hash}` : hash;

/** A code as people type it: letters and digits only, upper case (the server takes it the same way). */
export const cleanCode = (s: string): string => s.replace(/[^A-Za-z0-9]/g, '').toUpperCase();

/** a wrong option of an exercise as the picture's table shows it (the server's counts, its `label` when it gives one) */
export interface PicWrong {
  readonly choice: string;
  readonly learners: number;
  readonly label?: unknown;
  readonly misconception?: string;
  readonly failure?: string;
}

/** one exercise of the class picture's table (docs/adr/047): only the server's numbers, none computed here */
export interface PicRow {
  readonly subject: string;
  readonly item: string;
  readonly title?: unknown;
  /** 'stuck' (at most 60 % right), 'knows' (at least 80 %), '' (the server names no share) */
  readonly band: 'stuck' | 'knows' | '';
  readonly learners: number;
  readonly right?: number;
  readonly range?: readonly number[];
  /** the answers counted on the misconception map, when it lists the exercise */
  readonly answers?: number;
  /** the wrong options, the most given first (the map's, else the insight's most common one) */
  readonly wrong: readonly PicWrong[];
  /** the group still giving one wrong option (what to teach again) */
  readonly again?: { readonly choice: string; readonly learners: readonly string[] };
}

interface Place {
  readonly subject: string;
  readonly item: string;
  readonly title?: unknown;
}

/**
 * The class picture as one table of exercises: every exercise the insight (knows, stuck, reteach) or the misconception
 * map names, once; where it gets stuck first (lowest share first), then those with no share, then what the class knows.
 */
export function pictureRows(
  insight: {
    readonly knows: {
      readonly items: readonly (Place & { readonly learners: number; readonly right: number; readonly range: readonly number[] })[];
    };
    readonly stuck: readonly (Place & {
      readonly learners: number;
      readonly right: number;
      readonly range: readonly number[];
      readonly commonWrong?: { readonly choice: string; readonly learners: number };
    })[];
    readonly reteach: readonly (Place & { readonly choice: string; readonly learners: readonly string[] })[];
  },
  map: {
    readonly items: readonly (Place & { readonly learners: number; readonly answers: number; readonly wrong: readonly PicWrong[] })[];
  },
): PicRow[] {
  const rows = new Map<string, PicRow>();
  const key = (p: Place): string => `${p.subject}\u0000${p.item}`;
  const put = (p: Place, patch: Partial<PicRow>): void => {
    const was = rows.get(key(p));
    const title = was?.title ?? p.title;
    rows.set(key(p), {
      subject: p.subject,
      item: p.item,
      band: '',
      learners: 0,
      wrong: [],
      ...was,
      ...patch,
      ...(title === undefined ? {} : { title }),
    });
  };
  for (const s of insight.stuck)
    put(s, {
      band: 'stuck',
      learners: s.learners,
      right: s.right,
      range: s.range,
      ...(s.commonWrong ? { wrong: [{ choice: s.commonWrong.choice, learners: s.commonWrong.learners }] } : {}),
    });
  for (const s of insight.knows.items) put(s, { band: 'knows', learners: s.learners, right: s.right, range: s.range });
  for (const m of map.items) {
    const was = rows.get(key(m));
    put(m, {
      answers: m.answers,
      learners: was?.learners || m.learners,
      ...(m.wrong.length ? { wrong: [...m.wrong].sort((a, b) => b.learners - a.learners) } : {}),
    });
  }
  for (const r of insight.reteach) {
    const was = rows.get(key(r));
    if (!was?.again || was.again.learners.length < r.learners.length) put(r, { again: { choice: r.choice, learners: r.learners } });
  }
  const rank = (r: PicRow): number => (r.band === 'stuck' ? 0 : r.band === 'knows' ? 2 : 1);
  return [...rows.values()].sort(
    (a, b) =>
      rank(a) - rank(b) ||
      (a.band === 'stuck' ? (a.right ?? 0) - (b.right ?? 0) : a.band === 'knows' ? (b.right ?? 0) - (a.right ?? 0) : 0) ||
      (a.subject + a.item < b.subject + b.item ? -1 : a.subject + a.item > b.subject + b.item ? 1 : 0),
  );
}
