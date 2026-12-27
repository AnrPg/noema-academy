/**
 * TenancyStore over cloud/sql/institutions/002_tenancy.sql (plan I1-TEN). Every unit of work is one transaction that
 * first names the person (`noema.person`, local to the transaction); row-level security then shows that person only their
 * tenants and memberships, whatever the query asks. Statements are parameterised.
 */
import { pgConsentStore } from './consent.ts';
import { pgRetentionStore } from './retention.ts';
import { pgEnrolmentStore } from './enrolment.ts';
import { pgClassroomStore } from './classroom.ts';
import { pgAssignmentStore } from './assignments.ts';
import { pgSubmissionStore } from './submissions.ts';
import { pgFeedbackStore } from './feedback.ts';
import { pgPeerStore } from './peer.ts';
import { pgTutoringStore } from './tutoring.ts';
import { pgOrgStore } from './org.ts';
import { pgSchoolStore } from './school.ts';
import { pgSchoolLibraryStore } from './school-library.ts';
import { pgSsoStore } from './sso.ts';
import { pgRosterStore } from './roster.ts';
import { pgScheduleStore } from './schedule.ts';
import { pgCalendarFeedStore } from './calendar.ts';
import { pgExamStore } from './exams.ts';
import { pgMarkingStore } from './marking.ts';
import { pgExamDiagnosisStore } from './exam-diagnosis.ts';
import { pgProgrammeLearningStore } from './programme.ts';
import { pgLessonStore } from './lessons.ts';
import { pgMessagingStore } from './messaging.ts';
import { pgWorkloadStore } from './workload.ts';
import { pgOfficeStore } from './office.ts';
import { pgGradesStore, pgPortfolioStore } from './grades.ts';
import { pgLtiStore } from './lti.ts';
import { pgGraduationStore } from './graduation.ts';
import { pgCredentialStore } from './credentials.ts';
import { pgCaseLinkStore, pgProgrammeStore } from './programmes.ts';
import { pgSchoolReportsStore } from './school-reports.ts';
import { pgLrsStore } from './lrs.ts';
import { pgWellbeingStore } from './wellbeing.ts';
import { pgPolicyStore, pgPredictionStore } from './pedagogy-runtime.ts';
import { pgLedgerStore } from './ledger.ts';
import { pgGradebookStore } from './gradebook.ts';
import { pgPendingStore } from './pending.ts';
import { pgInsightStore } from './insight.ts';
import { pgPlanningStore } from './planning.ts';
import { pgTrainingStore } from './tdev.ts';
import { pgReflectionStore } from './tdev-reflection.ts';
import { pgCommunityStore } from './tdev-community.ts';
import { pgFeatureSwitchStore } from './features.ts';
import { pgItemStatsStore } from './quality.ts';
import { pgShareStore } from './share.ts';
import { pgNotifyStore } from './notify.ts';
import { pgWebhookStore } from './webhooks.ts';
import { NoemaError } from '../../kernel/errors.ts';
import type { Membership, Role, Tenant } from '../../contracts/tenancy.ts';
import type { SqlClient } from '../../ports/sql.ts';
import type { TenancyStore, TenancyUnitOfWork } from '../../ports/tenancy.ts';
import { pgAccessStore } from './access.ts';
import { pgAuditStore, pgOversightStore } from './audit.ts';
import { pgOutbox } from './dispatch.ts';

const ms = (t: unknown): number => (t instanceof Date ? t.getTime() : typeof t === 'string' ? Date.parse(t) : Number(t));
const iso = (t: number): string => new Date(t).toISOString();

interface TenantRow {
  id: string;
  kind: Tenant['kind'];
  name: string;
  country: string;
  status: Tenant['status'];
  enabled: boolean;
  max_members: number | string;
  structure: Tenant['structure'];
  created_by: string;
  created_at: unknown;
  updated_at: unknown;
  revision: number | string;
}
interface MemberRow {
  tenant_id: string;
  person_id: string;
  roles: Role[];
  status: Membership['status'];
  created_at: unknown;
  updated_at: unknown;
}
const tenantOf = (r: TenantRow): Tenant => ({
  id: r.id,
  kind: r.kind,
  name: r.name,
  country: r.country,
  status: r.status,
  enabled: r.enabled,
  maxMembers: Number(r.max_members),
  structure: r.structure,
  createdBy: r.created_by,
  createdAt: ms(r.created_at),
  updatedAt: ms(r.updated_at),
  revision: Number(r.revision),
});
const memberOf = (r: MemberRow): Membership => ({
  tenantId: r.tenant_id,
  personId: r.person_id,
  roles: r.roles,
  status: r.status,
  createdAt: ms(r.created_at),
  updatedAt: ms(r.updated_at),
});
const COLS = 'id, kind, name, country, status, enabled, max_members, structure, created_by, created_at, updated_at, revision';

/** The store for the person the transaction was opened for (`tx` already carries `noema.person`). */
export function pgTenancyStore(tx: SqlClient): TenancyStore {
  return {
    async createTenant(t, owner) {
      await tx.query(`insert into inst.tenants (${COLS}) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`, [
        t.id,
        t.kind,
        t.name,
        t.country,
        t.status,
        t.enabled,
        t.maxMembers,
        t.structure,
        t.createdBy,
        iso(t.createdAt),
        iso(t.updatedAt),
        t.revision,
      ]);
      if (owner.personId !== t.createdBy) {
        // the platform's service founds the tenant for the person it names (R2-S1-01, 031_platform_r2.sql)
        const r = await tx.query<{ ok: boolean }>('select inst.found_tenant_owner($1, $2, $3) as ok', [
          t.id,
          owner.personId,
          owner.createdAt,
        ]);
        if (r[0]?.ok !== true)
          throw new NoemaError('auth.forbidden', 'a tenant is created by its owner', { params: { action: 'db', reason: 'refused' } });
        return;
      }
      await tx.query(
        'insert into inst.memberships (tenant_id, person_id, roles, status, created_at, updated_at) values ($1, $2, $3, $4, $5, $6)',
        [owner.tenantId, owner.personId, [...owner.roles], owner.status, iso(owner.createdAt), iso(owner.updatedAt)],
      );
    },
    async getTenant(id) {
      const rows = await tx.query<TenantRow>(`select ${COLS} from inst.tenants where id = $1`, [id]);
      return rows[0] ? tenantOf(rows[0]) : null;
    },
    async saveTenant(t, expected) {
      const rows = await tx.query(
        `update inst.tenants set name = $2, country = $3, status = $4, enabled = $5, updated_at = $6, revision = $7
          where id = $1 and revision = $8 returning id`,
        [t.id, t.name, t.country, t.status, t.enabled, iso(t.updatedAt), t.revision, expected],
      );
      return rows.length === 1;
    },
    async myMemberships() {
      // a left join: the tenant's row is readable only through an active membership, the person's own rows always are
      const rows = await tx.query<MemberRow & { tenant_name: string | null; tenant_kind: Tenant['kind'] | null }>(
        `select m.tenant_id, m.person_id, m.roles, m.status, m.created_at, m.updated_at, t.name as tenant_name, t.kind as tenant_kind
           from inst.memberships m left join inst.tenants t on t.id = m.tenant_id
          where m.person_id = inst.current_person() order by m.created_at desc, m.tenant_id`,
      );
      return rows.map(r => ({
        ...memberOf(r),
        ...(r.tenant_name !== null ? { tenantName: r.tenant_name } : {}),
        ...(r.tenant_kind !== null ? { tenantKind: r.tenant_kind } : {}),
      }));
    },
    async addMembership(m) {
      await tx.query(
        'insert into inst.memberships (tenant_id, person_id, roles, status, created_at, updated_at) values ($1, $2, $3, $4, $5, $6)',
        [m.tenantId, m.personId, [...m.roles], m.status, iso(m.createdAt), iso(m.updatedAt)],
      );
    },
    async myMembership(tenantId) {
      const rows = await tx.query<MemberRow>(
        'select tenant_id, person_id, roles, status, created_at, updated_at from inst.memberships where tenant_id = $1 and person_id = inst.current_person()',
        [tenantId],
      );
      return rows[0] ? memberOf(rows[0]) : null;
    },
    async countMembers(tenantId) {
      // a manager sees every membership of the tenant; anyone else sees only their own (and gets 0 here)
      const rows = await tx.query<{ n: string | number }>(
        `select case when inst.person_holds($1, array['owner', 'admin']) then
           (select count(*) from inst.memberships where tenant_id = $1 and status <> 'ended') else 0 end as n`,
        [tenantId],
      );
      return Number(rows[0]?.n ?? 0);
    },
    async activeTenant() {
      const rows = await tx.query<{ active_tenant: string | null }>(
        'select active_tenant from inst.person_state where person_id = inst.current_person()',
      );
      return rows[0]?.active_tenant ?? null;
    },
    async setActiveTenant(tenantId, now) {
      await tx.query(
        `insert into inst.person_state (person_id, active_tenant, updated_at) values (inst.current_person(), $1, $2)
         on conflict (person_id) do update set active_tenant = excluded.active_tenant, updated_at = excluded.updated_at`,
        [tenantId, iso(now)],
      );
    },
    async members(tenantId, o) {
      const rows = await tx.query<{
        person_id: string;
        roles: Role[];
        status: Membership['status'];
        created_ms: string | number;
        updated_ms: string | number;
        display_name: string | null;
      }>('select * from inst.member_directory($1, $2, $3, $4, $5, $6)', [
        tenantId,
        o.role ?? null,
        o.after?.at ?? null,
        o.after?.personId ?? null,
        o.limit,
        o.q?.trim() || null,
      ]);
      return rows.map(r => ({
        tenantId,
        personId: r.person_id,
        roles: r.roles,
        status: r.status,
        createdAt: Number(r.created_ms),
        updatedAt: Number(r.updated_ms),
        displayName: r.display_name,
      }));
    },
    async member(tenantId, personId) {
      // the memberships policy: a manager reads any, anyone else only their own (R2-S1-14: one keyed read)
      const rows = await tx.query<MemberRow & { display_name: string | null }>(
        `select tenant_id, person_id, roles, status, created_at, updated_at, display_name from inst.memberships
          where tenant_id = $1 and person_id = $2`,
        [tenantId, personId],
      );
      const r = rows[0];
      return r ? { ...memberOf(r), displayName: r.display_name } : null;
    },
    async ownerCount(tenantId) {
      const rows = await tx.query<{ n: string | number }>(
        `select case when inst.person_holds($1, array['owner', 'admin']) then
           (select count(*) from inst.memberships where tenant_id = $1 and status = 'active' and 'owner' = any (roles)) else 0 end as n`,
        [tenantId],
      );
      return Number(rows[0]?.n ?? 0);
    },
    async people(tenantId, ids) {
      if (!ids.length) return [];
      const rows = await tx.query<{ person_id: string; display_name: string }>('select * from inst.people_names($1, $2::text[])', [
        tenantId,
        [...new Set(ids)].slice(0, 200),
      ]);
      return rows.map(r => ({ personId: r.person_id, displayName: r.display_name }));
    },
    async setDisplayName(tenantId, name, now) {
      const rows = await tx.query<{ ok: boolean }>('select inst.set_display_name($1, $2, $3) as ok', [tenantId, name, now]);
      return rows[0]?.ok === true;
    },
    async setRoles(tenantId, personId, roles, now) {
      const rows = await tx.query(
        'update inst.memberships set roles = $3, updated_at = $4 where tenant_id = $1 and person_id = $2 returning 1',
        [tenantId, personId, [...roles], iso(now)],
      );
      return rows.length === 1;
    },
    async endMembership(tenantId, personId, now) {
      // one step (031_platform_r2.sql): the membership, its relations, its enrolments and their share contracts (R2-S1-03)
      const rows = await tx.query<{ ok: boolean }>('select inst.end_membership($1, $2, $3) as ok', [tenantId, personId, now]);
      return rows[0]?.ok === true;
    },
  };
}

/** One transaction per unit of work, run as `person`: the tenancy change and its events commit together. */
export const pgTenancyTx =
  (sql: SqlClient, options: { readonly via?: () => 'person' | 'agent' | 'service' } = {}): TenancyUnitOfWork =>
  (person, work) =>
    sql.transaction(async tx => {
      // who acts: the person themselves or an agent for them (the audit log's actor_kind, 028_iam.sql)
      await tx.query("select set_config('noema.person', $1, true), set_config('noema.via', $2, true)", [
        person,
        options.via?.() ?? 'person',
      ]);
      return work({
        tenancy: pgTenancyStore(tx),
        access: pgAccessStore(tx),
        audit: pgAuditStore(tx),
        oversight: pgOversightStore(tx),
        consent: pgConsentStore(tx),
        retention: pgRetentionStore(tx),
        enrolment: pgEnrolmentStore(tx),
        classroom: pgClassroomStore(tx),
        share: pgShareStore(tx),
        notify: pgNotifyStore(tx),
        hooks: pgWebhookStore(tx),
        assign: pgAssignmentStore(tx),
        submit: pgSubmissionStore(tx),
        feedback: pgFeedbackStore(tx),
        peer: pgPeerStore(tx),
        tutoring: pgTutoringStore(tx),
        ledger: pgLedgerStore(tx),
        gradebook: pgGradebookStore(tx),
        pending: pgPendingStore(tx),
        insight: pgInsightStore(tx),
        plans: pgPlanningStore(tx),
        quality: pgItemStatsStore(tx),
        org: pgOrgStore(tx),
        school: pgSchoolStore(tx),
        library: pgSchoolLibraryStore(tx),
        sso: pgSsoStore(tx),
        roster: pgRosterStore(tx),
        schedule: pgScheduleStore(tx),
        exams: pgExamStore(tx),
        marking: pgMarkingStore(tx),
        examDiagnosis: pgExamDiagnosisStore(tx),
        programme: pgProgrammeLearningStore(tx),
        lessons: pgLessonStore(tx),
        messaging: pgMessagingStore(tx),
        calendar: pgCalendarFeedStore(tx),
        workload: pgWorkloadStore(tx),
        office: pgOfficeStore(tx),
        grades: pgGradesStore(tx),
        portfolio: pgPortfolioStore(tx),
        lti: pgLtiStore(tx),
        programmes: pgProgrammeStore(tx),
        graduation: pgGraduationStore(tx),
        credentials: pgCredentialStore(tx),
        caseLinks: pgCaseLinkStore(tx),
        schoolReports: pgSchoolReportsStore(tx),
        lrs: pgLrsStore(tx),
        wellbeing: pgWellbeingStore(tx),
        tdev: pgTrainingStore(tx),
        reflect: pgReflectionStore(tx),
        tdevCommunity: pgCommunityStore(tx),
        features: pgFeatureSwitchStore(tx),
        policy: pgPolicyStore(tx),
        predictions: pgPredictionStore(tx),
        outbox: pgOutbox(tx),
      });
    });
