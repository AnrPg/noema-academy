/**
 * Content quality from mistakes over cloud/sql/institutions/025_quality.sql (plan LX-QUAL, docs/adr/048).
 * pgItemStatsStore reads the statistics in the tenancy transaction (row-level security names the person); pgItemStatsWork
 * is the worker's, through the functions refused to a person, and saves an analysis with its events in one transaction.
 * Statements are parameterised; rows travel as JSON.
 */
import {
  sharedAnswer,
  type ItemStat,
  type ItemStatsScope,
  type OptionStat,
  type QualityFlag,
  type SharedAnswer,
} from '../../contracts/quality.ts';
import type { ItemStatsStore, ItemStatsWork, StatsScopeRef } from '../../ports/quality.ts';
import type { SqlClient } from '../../ports/sql.ts';
import { pgOutbox } from './dispatch.ts';

interface ScopeRow {
  tenant_id: string;
  class_id: string | null;
  subject: string;
  learners: number;
  answers: number;
  hidden: number;
  rounds: number;
  through: number | string;
  computed_at: number | string;
}
const scopeOf = (r: ScopeRow): ItemStatsScope => ({
  tenantId: r.tenant_id,
  classId: r.class_id,
  subject: r.subject,
  learners: r.learners,
  answers: r.answers,
  hidden: r.hidden,
  rounds: r.rounds,
  through: Number(r.through),
  computedAt: Number(r.computed_at),
});

interface ItemRow {
  item: string;
  n: number;
  p: number;
  d: number;
  median_ms: number | null;
  helped: number;
  options: OptionStat[];
  flags: QualityFlag[];
  voided: boolean;
}
const itemOf = (r: ItemRow): ItemStat => ({
  item: r.item,
  n: r.n,
  p: r.p,
  d: r.d,
  medianMs: r.median_ms,
  helped: r.helped,
  options: r.options,
  flags: r.flags,
  voided: r.voided,
});
const ITEM = 'item, n, p, d, median_ms, helped, options, flags, voided';
const SCOPE = "tenant_id = $1 and coalesce(class_id, '') = coalesce($2::text, '') and subject = $3";

export function pgItemStatsStore(tx: SqlClient): ItemStatsStore {
  return {
    async scope(ref) {
      const rows = await tx.query<ScopeRow>(`select * from inst.item_stats_scopes where ${SCOPE}`, [
        ref.tenantId,
        ref.classId,
        ref.subject,
      ]);
      return rows[0] ? scopeOf(rows[0]) : null;
    },
    async items(ref) {
      const rows = await tx.query<ItemRow>(`select ${ITEM} from inst.item_stats where ${SCOPE} order by item`, [
        ref.tenantId,
        ref.classId,
        ref.subject,
      ]);
      return rows.map(itemOf);
    },
    async scopes(tenantId, classId) {
      const rows = await tx.query<ScopeRow>(
        `select * from inst.item_stats_scopes where tenant_id = $1 and coalesce(class_id, '') = coalesce($2::text, '') order by subject`,
        [tenantId, classId],
      );
      return rows.map(scopeOf);
    },
    async voided(tenantId, classId, subject) {
      const rows = await tx.query<{ subject: string; item: string }>(
        `select subject, item from inst.item_stats
          where tenant_id = $1 and coalesce(class_id, '') = coalesce($2::text, '') and voided
            and ($3::text is null or subject = $3)
          order by subject, item`,
        [tenantId, classId, subject],
      );
      return rows.map(r => ({ subject: r.subject, item: r.item }));
    },
  };
}

export function pgItemStatsWork(sql: SqlClient): ItemStatsWork {
  return {
    async due(limit) {
      const rows = await sql.query<{ tenant_id: string; class_id: string | null; subject: string }>(
        'select tenant_id, class_id, subject from inst.item_stats_due($1)',
        [limit],
      );
      return rows.map(r => ({ tenantId: r.tenant_id, classId: r.class_id, subject: r.subject }));
    },
    async answers(ref: StatsScopeRef) {
      const rows = await sql.query<{
        person_id: string;
        item: string;
        hlc: string;
        data: Record<string, unknown>;
        received_at: number | string;
      }>('select person_id, item, hlc, data, received_at from inst.item_stats_answers($1, $2, $3)', [
        ref.tenantId,
        ref.classId,
        ref.subject,
      ]);
      const answers: SharedAnswer[] = [];
      let through = -1;
      for (const r of rows) {
        through = Math.max(through, Number(r.received_at));
        const a = sharedAnswer(r.person_id, r.item, r.hlc, r.data);
        if (a) answers.push(a);
      }
      return { answers, through };
    },
    async current(ref) {
      const rows = await sql.query<ItemRow>(`select ${ITEM} from inst.item_stats_current($1, $2, $3) order by item`, [
        ref.tenantId,
        ref.classId,
        ref.subject,
      ]);
      return rows.map(itemOf);
    },
    async save(scope, items, events) {
      await sql.transaction(async tx => {
        await tx.query('select inst.item_stats_save($1, $2, $3, ($4::text)::jsonb, ($5::text)::jsonb)', [
          scope.tenantId,
          scope.classId,
          scope.subject,
          JSON.stringify({
            learners: scope.learners,
            answers: scope.answers,
            hidden: scope.hidden,
            rounds: scope.rounds,
            through: scope.through,
            computed_at: scope.computedAt,
          }),
          JSON.stringify(
            items.map(i => ({
              item: i.item,
              n: i.n,
              p: i.p,
              d: i.d,
              median_ms: i.medianMs,
              helped: i.helped,
              options: i.options,
              flags: i.flags,
              voided: i.voided,
            })),
          ),
        ]);
        if (events.length) await pgOutbox(tx).append(events);
      });
    },
  };
}
