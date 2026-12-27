/**
 * EnrolmentStore over cloud/sql/institutions/007_enrolment.sql (plan E1-INV) and 043_enrolment_life.sql (S1-ENR). It runs in the tenancy transaction, which
 * names the person; row-level security decides what that person reads and writes, and acceptance runs in
 * inst.accept_invitation. Statements are parameterised.
 */
import type {
  Application,
  Enrolment,
  EnrolmentChange,
  GuardianLink,
  Intake,
  Invitation,
  RecordPart,
  SealedPart,
  SealedPlan,
} from '../../contracts/enrolment.ts';
import type { AcceptResult, EnrolmentStore, InvitationPreview } from '../../ports/enrolment.ts';
import type { SqlClient } from '../../ports/sql.ts';

interface InvitationRow {
  id: string;
  tenant_id: string;
  code: string;
  role: Invitation['role'];
  class_id: string | null;
  max_uses: number;
  uses: number;
  expires_at: number | string | null;
  status: Invitation['status'];
  created_by: string;
  created_at: number | string;
  revoked_by: string | null;
  revoked_at: number | string | null;
}
const num = (v: number | string | null): number | null => (v === null ? null : Number(v));
const invitationOf = (r: InvitationRow): Invitation => ({
  id: r.id,
  tenantId: r.tenant_id,
  code: r.code,
  role: r.role,
  classId: r.class_id,
  maxUses: r.max_uses,
  uses: r.uses,
  expiresAt: num(r.expires_at),
  status: r.status,
  createdBy: r.created_by,
  createdAt: Number(r.created_at),
  revokedBy: r.revoked_by,
  revokedAt: num(r.revoked_at),
});
const COLUMNS = 'id, tenant_id, code, role, class_id, max_uses, uses, expires_at, status, created_by, created_at, revoked_by, revoked_at';

export interface EnrolmentRow {
  id: string;
  tenant_id: string;
  person_id: string;
  invitation_id: string | null;
  role: Enrolment['role'];
  class_id: string | null;
  from_ms: number | string;
  until_ms: number | string | null;
  state: Enrolment['state'];
  unit_id: string | null;
  application_id: string | null;
  previous_id: string | null;
  suspended_until: number | string | null;
  revision: number;
  updated_at: number | string | null;
}
export const ENROLMENT_COLUMNS =
  'id, tenant_id, person_id, invitation_id, role, class_id, from_ms, until_ms, state, unit_id, application_id, previous_id, suspended_until, revision, updated_at';
export const enrolmentOf = (r: EnrolmentRow): Enrolment => ({
  id: r.id,
  tenantId: r.tenant_id,
  personId: r.person_id,
  invitationId: r.invitation_id,
  role: r.role,
  classId: r.class_id,
  from: Number(r.from_ms),
  until: num(r.until_ms),
  state: r.state,
  unitId: r.unit_id,
  applicationId: r.application_id,
  previousId: r.previous_id,
  suspendedUntil: num(r.suspended_until),
  revision: r.revision,
  updatedAt: Number(r.updated_at ?? r.from_ms),
});

interface IntakeRow {
  id: string;
  tenant_id: string;
  name: string;
  unit_id: string | null;
  class_id: string | null;
  places: number;
  open: boolean;
  offer_days: number;
  updated_by: string;
  updated_at: number | string;
  revision: number;
}
const INTAKE_COLUMNS = 'id, tenant_id, name, unit_id, class_id, places, open, offer_days, updated_by, updated_at, revision';
const intakeOf = (r: IntakeRow): Intake => ({
  id: r.id,
  tenantId: r.tenant_id,
  name: r.name,
  unitId: r.unit_id,
  classId: r.class_id,
  places: r.places,
  open: r.open,
  offerDays: r.offer_days,
  updatedBy: r.updated_by,
  updatedAt: Number(r.updated_at),
  revision: r.revision,
});

interface ApplicationRow {
  id: string;
  tenant_id: string;
  intake_id: string;
  kind: Application['kind'];
  applicant_id: string;
  unit_id: string | null;
  class_id: string | null;
  status: Application['status'];
  details_sealed: string;
  submitted_at: number | string;
  waitlisted_at: number | string | null;
  decided_by: string | null;
  decided_at: number | string | null;
  decision_sealed: string | null;
  invitation_id: string | null;
  offer_code: string | null;
  offer_expires_at: number | string | null;
  learner_id: string | null;
  enrolment_id: string | null;
  updated_by: string;
  updated_at: number | string;
  revision: number;
}
const APPLICATION_COLUMNS =
  'id, tenant_id, intake_id, kind, applicant_id, unit_id, class_id, status, details_sealed, submitted_at, waitlisted_at, decided_by, decided_at, decision_sealed, invitation_id, offer_code, offer_expires_at, learner_id, enrolment_id, updated_by, updated_at, revision';
const applicationOf = (r: ApplicationRow): Application => ({
  id: r.id,
  tenantId: r.tenant_id,
  intakeId: r.intake_id,
  kind: r.kind,
  applicantId: r.applicant_id,
  unitId: r.unit_id,
  classId: r.class_id,
  status: r.status,
  detailsSealed: r.details_sealed,
  submittedAt: Number(r.submitted_at),
  waitlistedAt: num(r.waitlisted_at),
  decidedBy: r.decided_by,
  decidedAt: num(r.decided_at),
  decisionSealed: r.decision_sealed,
  invitationId: r.invitation_id,
  offerCode: r.offer_code,
  offerExpiresAt: num(r.offer_expires_at),
  learnerId: r.learner_id,
  enrolmentId: r.enrolment_id,
  updatedBy: r.updated_by,
  updatedAt: Number(r.updated_at),
  revision: r.revision,
});

interface ChangeRow {
  id: string;
  tenant_id: string;
  enrolment_id: string;
  person_id: string;
  action: EnrolmentChange['action'];
  from_state: EnrolmentChange['fromState'];
  to_state: EnrolmentChange['toState'];
  from_class_id: string | null;
  to_class_id: string | null;
  next_enrolment_id: string | null;
  unit_id: string | null;
  destination: string | null;
  reason_sealed: string;
  changed_by: string;
  changed_at: number | string;
}
const changeOf = (r: ChangeRow): EnrolmentChange => ({
  id: r.id,
  tenantId: r.tenant_id,
  enrolmentId: r.enrolment_id,
  personId: r.person_id,
  action: r.action,
  fromState: r.from_state,
  toState: r.to_state,
  fromClassId: r.from_class_id,
  toClassId: r.to_class_id,
  nextEnrolmentId: r.next_enrolment_id,
  unitId: r.unit_id,
  destination: r.destination,
  reasonSealed: r.reason_sealed,
  changedBy: r.changed_by,
  changedAt: Number(r.changed_at),
});

interface LinkRow {
  id: string;
  tenant_id: string;
  learner_id: string;
  guardian_id: string | null;
  relationship: GuardianLink['relationship'];
  responsibility: boolean;
  receives_reports: boolean;
  emergency: boolean;
  priority: number;
  contact_sealed: string;
  linked_by: string;
  linked_at: number | string;
  revision: number;
}
const LINK_COLUMNS =
  'id, tenant_id, learner_id, guardian_id, relationship, responsibility, receives_reports, emergency, priority, contact_sealed, linked_by, linked_at, revision';
const linkOf = (r: LinkRow): GuardianLink => ({
  id: r.id,
  tenantId: r.tenant_id,
  learnerId: r.learner_id,
  guardianId: r.guardian_id,
  relationship: r.relationship,
  responsibility: r.responsibility,
  receivesReports: r.receives_reports,
  emergency: r.emergency,
  priority: r.priority,
  contactSealed: r.contact_sealed,
  linkedBy: r.linked_by,
  linkedAt: Number(r.linked_at),
  revision: r.revision,
});

/** the record's parts: their tables and sealed columns */
const PARTS: Readonly<Record<RecordPart, { table: string; column: string }>> = {
  details: { table: 'inst.student_records', column: 'details_sealed' },
  accommodations: { table: 'inst.accommodations', column: 'sealed' },
  plan: { table: 'inst.individual_plans', column: 'sealed' },
};
interface PartRow {
  tenant_id: string;
  person_id: string;
  sealed: string;
  audience?: SealedPlan['audience'];
  updated_by: string;
  updated_at: number | string;
  revision: number;
}

export function pgEnrolmentStore(tx: SqlClient): EnrolmentStore {
  return {
    async createInvitation(i) {
      const rows = await tx.query<{ id: string }>(
        `insert into inst.invitations (id, tenant_id, code, role, class_id, max_uses, expires_at, status, created_by, created_at)
         values ($1, $2, $3, $4, $5, $6, $7, 'active', $8, $9) on conflict (code) do nothing returning id`,
        [i.id, i.tenantId, i.code, i.role, i.classId, i.maxUses, i.expiresAt, i.createdBy, i.createdAt],
      );
      return rows.length === 1;
    },
    async invitation(id) {
      const rows = await tx.query<InvitationRow>(`select ${COLUMNS} from inst.invitations where id = $1`, [id]);
      return rows[0] ? invitationOf(rows[0]) : null;
    },
    async invitations(tenantId) {
      const rows = await tx.query<InvitationRow>(
        `select ${COLUMNS} from inst.invitations where tenant_id = $1 order by created_at desc, id desc limit 500`,
        [tenantId],
      );
      return rows.map(invitationOf);
    },
    async revoke(id, at) {
      const rows = await tx.query<{ id: string }>(
        `update inst.invitations set status = 'revoked', revoked_by = inst.current_person(), revoked_at = $2
          where id = $1 and status = 'active' returning id`,
        [id, at],
      );
      return rows.length === 1;
    },
    async preview(code, now) {
      const rows = await tx.query<{ p: unknown }>('select inst.invitation_preview($1, $2) as p', [code, now]);
      const p = rows[0]?.p as (Omit<InvitationPreview, 'expiresAt'> & { expiresAt: number | string | null }) | null | undefined;
      return p ? { ...p, expiresAt: num(p.expiresAt) } : null;
    },
    async accept(code, enrolmentId, at) {
      const rows = await tx.query<{ r: unknown }>('select inst.accept_invitation($1, $2, $3) as r', [code, enrolmentId, at]);
      return (rows[0]?.r ?? { status: 'not_found' }) as AcceptResult;
    },
    async enrolment(id) {
      const rows = await tx.query<EnrolmentRow>(`select ${ENROLMENT_COLUMNS} from inst.enrolments where id = $1`, [id]);
      return rows[0] ? enrolmentOf(rows[0]) : null;
    },
    async myEnrolments(tenantId) {
      const rows = await tx.query<EnrolmentRow>(
        `select ${ENROLMENT_COLUMNS} from inst.enrolments
          where tenant_id = $1 and person_id = inst.current_person() order by from_ms, id`,
        [tenantId],
      );
      return rows.map(enrolmentOf);
    },

    /* ── the lifecycle (S1-ENR, 043_enrolment_life.sql) ── */
    async enrolmentsOf(tenantId, personId) {
      const rows = await tx.query<EnrolmentRow>(
        `select ${ENROLMENT_COLUMNS} from inst.enrolments where tenant_id = $1 and person_id = $2 order by from_ms, id`,
        [tenantId, personId],
      );
      return rows.map(enrolmentOf);
    },
    async learnerPlaces(tenantId, personId) {
      const rows = await tx.query<{ p: { classIds: string[]; unitIds: string[] } }>('select inst.learner_places($1, $2) as p', [
        tenantId,
        personId,
      ]);
      return rows[0]?.p ?? { classIds: [], unitIds: [] };
    },
    async startEnrolment(e) {
      await tx.query(
        `insert into inst.enrolments (${ENROLMENT_COLUMNS}) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)`,
        [
          e.id,
          e.tenantId,
          e.personId,
          e.invitationId,
          e.role,
          e.classId,
          e.from,
          e.until,
          e.state,
          e.unitId,
          e.applicationId,
          e.previousId,
          e.suspendedUntil,
          e.revision,
          e.updatedAt,
        ],
      );
    },
    async saveEnrolment(e, expected) {
      const rows = await tx.query(
        `update inst.enrolments set state = $3, until_ms = $4, suspended_until = $5, revision = $6, updated_at = $7
          where id = $1 and tenant_id = $2 and revision = $8 returning 1`,
        [e.id, e.tenantId, e.state, e.until, e.suspendedUntil, e.revision, e.updatedAt, expected],
      );
      return rows.length === 1;
    },
    async addChange(c) {
      await tx.query(
        `insert into inst.enrolment_changes (id, tenant_id, enrolment_id, person_id, action, from_state, to_state, from_class_id,
           to_class_id, next_enrolment_id, unit_id, destination, reason_sealed, changed_by, changed_at)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)`,
        [
          c.id,
          c.tenantId,
          c.enrolmentId,
          c.personId,
          c.action,
          c.fromState,
          c.toState,
          c.fromClassId,
          c.toClassId,
          c.nextEnrolmentId,
          c.unitId,
          c.destination,
          c.reasonSealed,
          c.changedBy,
          c.changedAt,
        ],
      );
    },
    async changes(tenantId, personId) {
      const rows = await tx.query<ChangeRow>(
        `select id, tenant_id, enrolment_id, person_id, action, from_state, to_state, from_class_id, to_class_id, next_enrolment_id,
                unit_id, destination, reason_sealed, changed_by, changed_at
           from inst.enrolment_changes where tenant_id = $1 and person_id = $2 order by changed_at, id`,
        [tenantId, personId],
      );
      return rows.map(changeOf);
    },

    async saveIntake(i, expected) {
      if (expected === 0) {
        const rows = await tx.query(
          `insert into inst.intakes (${INTAKE_COLUMNS}) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
           on conflict (id) do nothing returning 1`,
          [i.id, i.tenantId, i.name, i.unitId, i.classId, i.places, i.open, i.offerDays, i.updatedBy, i.updatedAt, i.revision],
        );
        return rows.length === 1;
      }
      const rows = await tx.query(
        `update inst.intakes set name = $3, unit_id = $4, class_id = $5, places = $6, open = $7, offer_days = $8, updated_by = $9,
                updated_at = $10, revision = $11
          where id = $1 and tenant_id = $2 and revision = $12 returning 1`,
        [i.id, i.tenantId, i.name, i.unitId, i.classId, i.places, i.open, i.offerDays, i.updatedBy, i.updatedAt, i.revision, expected],
      );
      return rows.length === 1;
    },
    async intake(tenantId, id) {
      const rows = await tx.query<IntakeRow>(`select ${INTAKE_COLUMNS} from inst.intakes where tenant_id = $1 and id = $2`, [tenantId, id]);
      return rows[0] ? intakeOf(rows[0]) : null;
    },
    async intakes(tenantId, ids) {
      const rows = await tx.query<IntakeRow>(
        `select ${INTAKE_COLUMNS} from inst.intakes where tenant_id = $1 and ($2::text[] is null or id = any ($2))
          order by name, id limit ${ids ? 'all' : '500'}`,
        [tenantId, ids ? [...ids] : null],
      );
      return rows.map(intakeOf);
    },
    async lockIntakes(tenantId, intakeIds) {
      // each intake's lock, held to the end of the transaction (S2-06): whoever counts the places to offer one counts after
      // the last offer made of them has committed, so two offers never share an intake's last place; in the ids' order
      // (S2-R2-07), so two transactions that lock several never deadlock
      for (const id of [...new Set(intakeIds)].sort())
        await tx.query("select pg_advisory_xact_lock(hashtextextended('inst.intake:' || $1 || ':' || $2, 0))", [tenantId, id]);
    },
    async intakeSeats(tenantId, intakeIds, now) {
      if (!intakeIds.length) return [];
      const rows = await tx.query<{ id: string; n: number | string; w: number | string }>(
        `select id, inst.intake_taken($1, id, $3) as n, inst.intake_waiting($1, id) as w
           from (select distinct id from unnest($2::text[]) as u(id)) u order by id`,
        [tenantId, [...intakeIds], now],
      );
      return rows.map(r => ({ intakeId: r.id, taken: Number(r.n), waiting: Number(r.w) }));
    },
    async intakeTaken(tenantId, intakeId, now) {
      const rows = await tx.query<{ n: number | string }>('select inst.intake_taken($1, $2, $3) as n', [tenantId, intakeId, now]);
      return Number(rows[0]?.n ?? 0);
    },
    async submitApplication(a) {
      const rows = await tx.query<{ r: 'ok' | 'closed' }>('select inst.submit_application($1, $2, $3, $4, $5) as r', [
        a.id,
        a.tenantId,
        a.intakeId,
        a.detailsSealed,
        a.submittedAt,
      ]);
      return rows[0]?.r ?? 'closed';
    },
    async application(tenantId, id) {
      const rows = await tx.query<ApplicationRow>(`select ${APPLICATION_COLUMNS} from inst.applications where tenant_id = $1 and id = $2`, [
        tenantId,
        id,
      ]);
      return rows[0] ? applicationOf(rows[0]) : null;
    },
    async applications(tenantId, filter) {
      const rows = await tx.query<ApplicationRow>(
        `select ${APPLICATION_COLUMNS} from inst.applications
          where tenant_id = $1 and ($2::text is null or intake_id = $2) and ($3::text is null or status = $3)
            and (not $4 or applicant_id = inst.current_person()) and ($5::text[] is null or intake_id = any ($5))
          order by submitted_at, id limit ${filter.intakeIds ? 'all' : '2000'}`,
        [tenantId, filter.intakeId ?? null, filter.status ?? null, filter.mine === true, filter.intakeIds ? [...filter.intakeIds] : null],
      );
      return rows.map(applicationOf);
    },
    async saveApplication(a, expected) {
      const rows = await tx.query(
        `update inst.applications set status = $3, waitlisted_at = $4, decided_by = $5, decided_at = $6, decision_sealed = $7,
                invitation_id = $8, offer_code = $9, offer_expires_at = $10, updated_by = $11, updated_at = $12, revision = $13
          where id = $1 and tenant_id = $2 and revision = $14 returning 1`,
        [
          a.id,
          a.tenantId,
          a.status,
          a.waitlistedAt,
          a.decidedBy,
          a.decidedAt,
          a.decisionSealed,
          a.invitationId,
          a.offerCode,
          a.offerExpiresAt,
          a.updatedBy,
          a.updatedAt,
          a.revision,
          expected,
        ],
      );
      return rows.length === 1;
    },

    async recordPart(tenantId, personId, part) {
      const { table, column } = PARTS[part];
      const rows = await tx.query<PartRow>(
        `select tenant_id, person_id, ${column} as sealed${part === 'plan' ? ', audience' : ''}, updated_by, updated_at, revision
           from ${table} where tenant_id = $1 and person_id = $2`,
        [tenantId, personId],
      );
      const r = rows[0];
      if (!r) return null;
      const out: SealedPart = {
        tenantId: r.tenant_id,
        personId: r.person_id,
        sealed: r.sealed,
        updatedBy: r.updated_by,
        updatedAt: Number(r.updated_at),
        revision: r.revision,
      };
      return part === 'plan' ? { ...out, audience: r.audience ?? 'support' } : out;
    },
    async saveRecordPart(part, p, expected) {
      const { table, column } = PARTS[part];
      const plan = part === 'plan';
      const audience = 'audience' in p ? p.audience : 'support';
      if (expected === 0) {
        const rows = await tx.query(
          `insert into ${table} (tenant_id, person_id, ${column}, updated_by, updated_at, revision${plan ? ', audience' : ''})
           values ($1, $2, $3, $4, $5, $6${plan ? ', $7' : ''}) on conflict do nothing returning 1`,
          [p.tenantId, p.personId, p.sealed, p.updatedBy, p.updatedAt, p.revision, ...(plan ? [audience] : [])],
        );
        return rows.length === 1;
      }
      const rows = await tx.query(
        `update ${table} set ${column} = $3, updated_by = $4, updated_at = $5, revision = $6${plan ? ', audience = $8' : ''}
          where tenant_id = $1 and person_id = $2 and revision = $7 returning 1`,
        [p.tenantId, p.personId, p.sealed, p.updatedBy, p.updatedAt, p.revision, expected, ...(plan ? [audience] : [])],
      );
      return rows.length === 1;
    },
    async guardianLinks(tenantId, learnerId) {
      const rows = await tx.query<LinkRow>(
        `select ${LINK_COLUMNS} from inst.guardian_links where tenant_id = $1 and learner_id = $2 order by priority, linked_at, id`,
        [tenantId, learnerId],
      );
      return rows.map(linkOf);
    },
    async saveGuardianLink(l, expected) {
      if (expected === 0) {
        const rows = await tx.query(
          `insert into inst.guardian_links (${LINK_COLUMNS}) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
           on conflict do nothing returning 1`,
          [
            l.id,
            l.tenantId,
            l.learnerId,
            l.guardianId,
            l.relationship,
            l.responsibility,
            l.receivesReports,
            l.emergency,
            l.priority,
            l.contactSealed,
            l.linkedBy,
            l.linkedAt,
            l.revision,
          ],
        );
        return rows.length === 1;
      }
      const rows = await tx.query(
        `update inst.guardian_links set guardian_id = $4, relationship = $5, responsibility = $6, receives_reports = $7, emergency = $8,
                priority = $9, contact_sealed = $10, linked_by = $11, linked_at = $12, revision = $13
          where id = $1 and tenant_id = $2 and learner_id = $3 and revision = $14 returning 1`,
        [
          l.id,
          l.tenantId,
          l.learnerId,
          l.guardianId,
          l.relationship,
          l.responsibility,
          l.receivesReports,
          l.emergency,
          l.priority,
          l.contactSealed,
          l.linkedBy,
          l.linkedAt,
          l.revision,
          expected,
        ],
      );
      return rows.length === 1;
    },
  };
}
