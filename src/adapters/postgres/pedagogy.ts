/**
 * The pedagogy catalogue's store over cloud/sql/institutions/027_pedagogy.sql (plan PD1-CAT, docs/adr/055). Statements are
 * parameterised; a release travels as JSON and is written once (`on conflict do nothing`, then compared by hash).
 */
import type {
  Correction,
  CorrectionField,
  CorrectionStatus,
  CorrectionTarget,
  PedagogyLang,
  PedagogyRelease,
  ReleaseCounts,
  ReleaseInfo,
} from '../../contracts/pedagogy.ts';
import type { PedagogyCatalogStore, PedagogyUnitOfWork } from '../../ports/pedagogy.ts';
import type { SqlClient } from '../../ports/sql.ts';
import { pgOutbox } from './dispatch.ts';

interface ReleaseRow {
  version: string;
  hash: string;
  counts: ReleaseCounts;
  imported_at: number | string;
  imported_by: string;
}
const infoOf = (r: ReleaseRow): ReleaseInfo => ({
  version: r.version,
  hash: r.hash,
  importedAt: Number(r.imported_at),
  importedBy: r.imported_by,
  counts: r.counts,
});

interface CorrectionRow {
  id: string;
  release: string;
  target: CorrectionTarget;
  target_id: string;
  field: CorrectionField;
  proposed: string;
  reason: string;
  lang: PedagogyLang | null;
  proposed_by: string;
  proposed_at: number | string;
  status: CorrectionStatus;
  decided_by: string | null;
  decided_at: number | string | null;
}
const correctionOf = (r: CorrectionRow): Correction => ({
  id: r.id,
  release: r.release,
  target: r.target,
  targetId: r.target_id,
  field: r.field,
  proposed: r.proposed,
  reason: r.reason,
  ...(r.lang !== null ? { lang: r.lang } : {}),
  proposedBy: r.proposed_by,
  proposedAt: Number(r.proposed_at),
  status: r.status,
  ...(r.decided_by !== null ? { decidedBy: r.decided_by } : {}),
  ...(r.decided_at !== null ? { decidedAt: Number(r.decided_at) } : {}),
});

const semverOrder = (a: ReleaseInfo, b: ReleaseInfo): number => {
  const pa = a.version.split('.').map(Number);
  const pb = b.version.split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) - (pb[i] ?? 0);
  return 0;
};

export function pgPedagogyCatalog(sql: SqlClient): PedagogyCatalogStore {
  return {
    async put(release, info) {
      const made = await sql.query(
        `insert into inst.pedagogy_releases (version, hash, body, counts, imported_at, imported_by)
         values ($1, $2, ($3::text)::jsonb, ($4::text)::jsonb, $5, $6) on conflict (version) do nothing returning version`,
        [info.version, info.hash, JSON.stringify(release), JSON.stringify(info.counts), info.importedAt, info.importedBy],
      );
      if (made.length === 1) return 'created';
      const had = await sql.query<{ hash: string }>('select hash from inst.pedagogy_releases where version = $1', [info.version]);
      return had[0]?.hash === info.hash ? 'unchanged' : 'conflict';
    },
    async releases() {
      const rows = await sql.query<ReleaseRow>('select version, hash, counts, imported_at, imported_by from inst.pedagogy_releases');
      return rows.map(infoOf).sort(semverOrder);
    },
    async release(version) {
      const rows = await sql.query<{ body: PedagogyRelease }>('select body from inst.pedagogy_releases where version = $1', [version]);
      return rows[0]?.body ?? null;
    },
    async propose(c) {
      await sql.query(
        `insert into inst.pedagogy_corrections (id, release, target, target_id, field, proposed, reason, lang, proposed_by, proposed_at, status)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
        [c.id, c.release, c.target, c.targetId, c.field, c.proposed, c.reason, c.lang ?? null, c.proposedBy, c.proposedAt, c.status],
      );
    },
    async corrections({ by, status, limit }) {
      const rows = await sql.query<CorrectionRow>(
        `select * from inst.pedagogy_corrections
          where ($1::text is null or proposed_by = $1) and ($2::text is null or status = $2)
          order by proposed_at desc, id desc limit $3`,
        [by ?? null, status ?? null, limit],
      );
      return rows.map(correctionOf);
    },
    async decide(decisions, at, by) {
      if (!decisions.length) return 0;
      const rows = await sql.query<{ id: string }>(
        `update inst.pedagogy_corrections c set status = d.status, decided_by = $2, decided_at = $3
           from jsonb_to_recordset(($1::text)::jsonb) as d(id text, status text)
          where c.id = d.id and c.status = 'proposed'
          returning c.id`,
        [JSON.stringify(decisions.map(d => ({ id: d.id, status: d.status }))), by, at],
      );
      return rows.length;
    },
  };
}

/** The unit of work over one Postgres transaction: the catalogue and the outbox together. */
export const pgPedagogyTx =
  (sql: SqlClient): PedagogyUnitOfWork =>
  work =>
    sql.transaction(tx => work({ catalog: pgPedagogyCatalog(tx), outbox: pgOutbox(tx) }));
