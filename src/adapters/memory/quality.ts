/**
 * Content quality from mistakes in memory (plan LX-QUAL, docs/adr/048), as cloud/sql/institutions/025_quality.sql: the
 * statistics read by the generated row rules (policyOf), and the worker's functions (due scopes, their shared answers,
 * replacing an analysis). Its tables live in the memory tenancy's (src/adapters/memory/tenancy.ts), so a unit of work's
 * rollback undoes them.
 */
import { policyOf, rowAllowed, type RowFacts } from '../../contracts/authz.ts';
import { sharedAnswer, type ItemStat, type ItemStatsScope, type SharedAnswer } from '../../contracts/quality.ts';
import type { SharedEvent } from '../../contracts/share.ts';
import type { CloudEvent } from '../../contracts/events/cloudevents.ts';
import type { ItemStatsStore, ItemStatsWork, StatsScopeRef } from '../../ports/quality.ts';

/** an exercise's statistics as the table keeps them */
export interface StoredItemStat extends ItemStat {
  readonly tenantId: string;
  readonly classId: string | null;
  readonly subject: string;
  readonly computedAt: number;
}

export interface QualityTables {
  itemStatsScopes: ItemStatsScope[];
  itemStats: StoredItemStat[];
  sharedEvents: SharedEvent[];
}

const same = (a: StatsScopeRef, b: StatsScopeRef): boolean =>
  a.tenantId === b.tenantId && (a.classId ?? '') === (b.classId ?? '') && a.subject === b.subject;
const byItem = (a: { item: string }, b: { item: string }): number => (a.item < b.item ? -1 : a.item > b.item ? 1 : 0);
const plain = (s: StoredItemStat): ItemStat => ({
  item: s.item,
  n: s.n,
  p: s.p,
  d: s.d,
  medianMs: s.medianMs,
  helped: s.helped,
  options: s.options,
  flags: s.flags,
  voided: s.voided,
});
const counted = (e: SharedEvent): boolean => e.type === 'answer.given' && e.detail === 'raw' && e.subject !== null && e.item !== null;

export function itemStatsFor(db: { t: QualityTables }, f: RowFacts): ItemStatsStore {
  const ps = policyOf('item_stats_scopes');
  const pi = policyOf('item_stats');
  const row = (x: { tenantId: string; classId: string | null }) => ({ tenant_id: x.tenantId, class_id: x.classId });
  return {
    scope(ref) {
      const s = db.t.itemStatsScopes.find(x => same(x, ref));
      return Promise.resolve(s && rowAllowed(ps.select, row(s), f) ? s : null);
    },
    items(ref) {
      return Promise.resolve(
        db.t.itemStats
          .filter(x => same(x, ref) && rowAllowed(pi.select, row(x), f))
          .map(plain)
          .sort(byItem),
      );
    },
    scopes(tenantId, classId) {
      return Promise.resolve(
        db.t.itemStatsScopes
          .filter(x => x.tenantId === tenantId && (x.classId ?? '') === (classId ?? '') && rowAllowed(ps.select, row(x), f))
          .sort((a, b) => (a.subject < b.subject ? -1 : a.subject > b.subject ? 1 : 0)),
      );
    },
    voided(tenantId, classId, subject) {
      const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
      return Promise.resolve(
        db.t.itemStats
          .filter(
            x =>
              x.voided &&
              x.tenantId === tenantId &&
              (x.classId ?? '') === (classId ?? '') &&
              (subject === null || x.subject === subject) &&
              rowAllowed(pi.select, row(x), f),
          )
          .map(x => ({ subject: x.subject, item: x.item }))
          .sort((a, b) => cmp(a.subject, b.subject) || cmp(a.item, b.item)),
      );
    },
  };
}

/** The worker's side, over the tables; `append` puts the events in the outbox (in the save's unit of work). */
export function itemStatsWorkOver(
  db: { t: QualityTables },
  inUnit: (work: (append: (e: readonly CloudEvent[]) => Promise<void>) => Promise<void>) => Promise<void>,
): ItemStatsWork {
  return {
    due(limit) {
      const last = new Map<string, { ref: StatsScopeRef; at: number }>();
      const key = (r: StatsScopeRef) => `${r.tenantId}\u0000${r.classId ?? ''}\u0000${r.subject}`;
      const see = (ref: StatsScopeRef, at: number) => {
        const k = key(ref);
        const had = last.get(k);
        if (!had || at > had.at) last.set(k, { ref, at });
      };
      for (const e of db.t.sharedEvents) {
        if (!counted(e)) continue;
        const subject = e.subject ?? '';
        if (e.classId !== null) see({ tenantId: e.tenantId, classId: e.classId, subject }, e.receivedAt);
        see({ tenantId: e.tenantId, classId: null, subject }, e.receivedAt);
      }
      const due = new Map<string, { ref: StatsScopeRef; at: number }>();
      for (const [k, x] of last) {
        const s = db.t.itemStatsScopes.find(c => same(c, x.ref));
        if (!s || x.at > s.through) due.set(k, x);
      }
      for (const s of db.t.itemStatsScopes)
        if (s.through < 0) {
          const ref = { tenantId: s.tenantId, classId: s.classId, subject: s.subject };
          const had = due.get(key(ref));
          due.set(key(ref), { ref, at: Math.min(had?.at ?? -1, -1) });
        }
      return Promise.resolve(
        [...due.values()]
          .sort((a, b) => a.at - b.at || (a.ref.tenantId < b.ref.tenantId ? -1 : 1) || (a.ref.subject < b.ref.subject ? -1 : 1))
          .slice(0, Math.max(1, limit))
          .map(x => x.ref),
      );
    },
    answers(ref) {
      const rows = db.t.sharedEvents
        .filter(
          e =>
            counted(e) && e.tenantId === ref.tenantId && (ref.classId === null || e.classId === ref.classId) && e.subject === ref.subject,
        )
        .sort((a, b) => (a.hlc < b.hlc ? -1 : a.hlc > b.hlc ? 1 : a.eventId < b.eventId ? -1 : 1));
      const answers: SharedAnswer[] = [];
      let through = -1;
      for (const e of rows) {
        through = Math.max(through, e.receivedAt);
        const a = sharedAnswer(e.personId, e.item, e.hlc, e.data);
        if (a) answers.push(a);
      }
      return Promise.resolve({ answers, through });
    },
    current(ref) {
      // as inst.item_stats_current (032): a scope marked to be worked out again hands back nothing voided (R2-S2-17)
      const recount = db.t.itemStatsScopes.some(c => same(c, ref) && c.through < 0);
      return Promise.resolve(
        db.t.itemStats
          .filter(x => same(x, ref))
          .map(plain)
          .map(x => (recount ? { ...x, voided: false } : x))
          .sort(byItem),
      );
    },
    save(scope, items, events) {
      return inUnit(async append => {
        db.t.itemStats = [
          ...db.t.itemStats.filter(x => !same(x, scope)),
          ...items.map(i => ({
            ...i,
            tenantId: scope.tenantId,
            classId: scope.classId,
            subject: scope.subject,
            computedAt: scope.computedAt,
          })),
        ];
        db.t.itemStatsScopes = [...db.t.itemStatsScopes.filter(x => !same(x, scope)), scope];
        if (events.length) await append(events);
      });
    },
  };
}
