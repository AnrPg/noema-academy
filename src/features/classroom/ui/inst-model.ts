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
