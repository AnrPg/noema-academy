/**
 * WellbeingStore over cloud/sql/institutions/060_lrs_wellbeing.sql (plan S1-LRS, docs/adr/097), in the tenancy transaction:
 * row-level security names the person and lets only a counsellor or a wellbeing alert reviewer whose role reaches the
 * learner read or write an alert and its history; the learners within reach, their facts, the counsellors and the people
 * to invite are answered by the security-definer functions inst.wellbeing_learners, wellbeing_facts, wellbeing_counsellors
 * and wellbeing_contacts. Changes are compare-and-swaps on the revision. Statements are parameterised; JSON travels as text
 * cast to jsonb.
 */
import type {
  AlertAction,
  AlertOrigin,
  AlertReview,
  AlertStatus,
  RouteTarget,
  WellbeingAlert,
  WellbeingFacts,
  WellbeingRules,
  WellbeingSignal,
  WellbeingThresholds,
} from '../../contracts/wellbeing.ts';
import type { WellbeingStore } from '../../ports/wellbeing.ts';
import type { SqlClient } from '../../ports/sql.ts';

type Num = number | string;

interface RulesRow {
  tenant_id: string;
  unit_id: string | null;
  thresholds: WellbeingThresholds;
  set_by: string;
  set_at: Num;
  revision: Num;
}
const rulesOf = (r: RulesRow): WellbeingRules =>
  Object.freeze({
    tenantId: r.tenant_id,
    unitId: r.unit_id,
    thresholds: r.thresholds,
    setBy: r.set_by,
    setAt: Number(r.set_at),
    revision: Number(r.revision),
  });

interface AlertRow {
  id: string;
  tenant_id: string;
  learner_id: string;
  signals: WellbeingSignal[];
  origin: AlertOrigin;
  raised_by: string;
  raised_at: Num;
  status: AlertStatus;
  updated_by: string;
  updated_at: Num;
  revision: Num;
}
const ALERT = 'id, tenant_id, learner_id, signals, origin, raised_by, raised_at, status, updated_by, updated_at, revision';
const alertOf = (r: AlertRow): WellbeingAlert =>
  Object.freeze({
    id: r.id,
    tenantId: r.tenant_id,
    learnerId: r.learner_id,
    signals: r.signals,
    origin: r.origin,
    raisedBy: r.raised_by,
    raisedAt: Number(r.raised_at),
    status: r.status,
    updatedBy: r.updated_by,
    updatedAt: Number(r.updated_at),
    revision: Number(r.revision),
  });

interface ReviewRow {
  id: string;
  tenant_id: string;
  alert_id: string;
  learner_id: string;
  action: AlertAction;
  routed_to: RouteTarget | null;
  recipients: Num;
  note: string;
  reviewed_by: string;
  reviewed_at: Num;
}
const REVIEW = 'id, tenant_id, alert_id, learner_id, action, routed_to, recipients, note, reviewed_by, reviewed_at';
const reviewOf = (r: ReviewRow): AlertReview =>
  Object.freeze({
    id: r.id,
    tenantId: r.tenant_id,
    alertId: r.alert_id,
    learnerId: r.learner_id,
    action: r.action,
    routedTo: r.routed_to,
    recipients: Number(r.recipients),
    note: r.note,
    reviewedBy: r.reviewed_by,
    reviewedAt: Number(r.reviewed_at),
  });

export function pgWellbeingStore(tx: SqlClient): WellbeingStore {
  const count = async (q: string, params: unknown[]): Promise<number> => {
    const rows = await tx.query<{ n: Num }>(`with x as (${q} returning 1) select count(*) as n from x`, params);
    return Number(rows[0]?.n ?? 0);
  };
  return {
    async rules(tenantId) {
      const rows = await tx.query<RulesRow>(
        'select tenant_id, unit_id, thresholds, set_by, set_at, revision from inst.wellbeing_rules where tenant_id = $1',
        [tenantId],
      );
      return rows[0] ? rulesOf(rows[0]) : null;
    },
    async saveRules(r, expected) {
      if (expected === 0)
        return (
          (await count(
            `insert into inst.wellbeing_rules (tenant_id, unit_id, thresholds, set_by, set_at, revision)
             values ($1, $2, ($3::text)::jsonb, $4, $5, 1) on conflict (tenant_id) do nothing`,
            [r.tenantId, r.unitId, JSON.stringify(r.thresholds), r.setBy, r.setAt],
          )) === 1
        );
      return (
        (await count(
          `update inst.wellbeing_rules set unit_id = $2, thresholds = ($3::text)::jsonb, set_by = $4, set_at = $5, revision = revision + 1
            where tenant_id = $1 and revision = $6`,
          [r.tenantId, r.unitId, JSON.stringify(r.thresholds), r.setBy, r.setAt, expected],
        )) === 1
      );
    },
    async reach(tenantId) {
      const rows = await tx.query<{ id: string }>('select x as id from inst.wellbeing_learners($1) as x', [tenantId]);
      return rows.map(r => r.id);
    },
    async facts(tenantId, learnerIds, from, to) {
      if (!learnerIds.length) return [];
      const rows = await tx.query<{ f: WellbeingFacts[] }>('select inst.wellbeing_facts($1, $2::text[], $3, $4) as f', [
        tenantId,
        [...learnerIds],
        from,
        to,
      ]);
      return rows[0]?.f ?? [];
    },
    async alert(tenantId, id) {
      const rows = await tx.query<AlertRow>(`select ${ALERT} from inst.wellbeing_alerts where tenant_id = $1 and id = $2`, [tenantId, id]);
      return rows[0] ? alertOf(rows[0]) : null;
    },
    async alerts(tenantId, o) {
      const rows = await tx.query<AlertRow>(
        `select ${ALERT} from inst.wellbeing_alerts
          where tenant_id = $1 and ($2::text is null or learner_id = $2) and ($3::text[] is null or status = any ($3::text[]))
          order by updated_at desc, id limit $4`,
        [tenantId, o.learnerId ?? null, o.statuses ? [...o.statuses] : null, o.limit],
      );
      return rows.map(alertOf);
    },
    async saveAlert(a, expected) {
      if (expected === 0)
        return (
          (await count(
            `insert into inst.wellbeing_alerts (${ALERT}) values ($1, $2, $3, ($4::text)::jsonb, $5, $6, $7, $8, $9, $10, 1)
             on conflict (id) do nothing`,
            [
              a.id,
              a.tenantId,
              a.learnerId,
              JSON.stringify(a.signals),
              a.origin,
              a.raisedBy,
              a.raisedAt,
              a.status,
              a.updatedBy,
              a.updatedAt,
            ],
          )) === 1
        );
      return (
        (await count(
          `update inst.wellbeing_alerts set signals = ($3::text)::jsonb, status = $4, updated_by = $5, updated_at = $6, revision = revision + 1
            where tenant_id = $1 and id = $2 and revision = $7`,
          [a.tenantId, a.id, JSON.stringify(a.signals), a.status, a.updatedBy, a.updatedAt, expected],
        )) === 1
      );
    },
    async reviews(tenantId, alertId) {
      const rows = await tx.query<ReviewRow>(
        `select ${REVIEW} from inst.wellbeing_reviews where tenant_id = $1 and alert_id = $2 order by reviewed_at, id`,
        [tenantId, alertId],
      );
      return rows.map(reviewOf);
    },
    async addReview(r) {
      await tx.query(`insert into inst.wellbeing_reviews (${REVIEW}) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`, [
        r.id,
        r.tenantId,
        r.alertId,
        r.learnerId,
        r.action,
        r.routedTo,
        r.recipients,
        r.note,
        r.reviewedBy,
        r.reviewedAt,
      ]);
    },
    async counsellors(tenantId, learnerId) {
      const rows = await tx.query<{ id: string }>('select x as id from inst.wellbeing_counsellors($1, $2) as x', [tenantId, learnerId]);
      return rows.map(r => r.id);
    },
    async contacts(tenantId, learnerId, who) {
      const rows = await tx.query<{ id: string }>('select x as id from inst.wellbeing_contacts($1, $2, $3) as x', [
        tenantId,
        learnerId,
        who,
      ]);
      return rows.map(r => r.id);
    },
    async roleWatchers(tenantId, unitId, personId) {
      const rows = await tx.query<{ id: string }>('select x as id from inst.wellbeing_role_watchers($1, $2, $3) as x', [
        tenantId,
        unitId,
        personId,
      ]);
      return rows.map(r => r.id);
    },
  };
}
