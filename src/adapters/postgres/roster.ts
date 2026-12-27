/**
 * RosterStore over cloud/sql/institutions/045_sso_roster.sql (plan S1-SSO, docs/adr/079), in the tenancy transaction
 * (row-level security: a tenant's managers), and RosterDue over inst.roster_due (the worker's, outside any person's unit
 * of work). The ExternalIdMap is upserted by its key; a run's changes are replaced as a whole, in plan order.
 */
import type { Enrolment } from '../../contracts/enrolment.ts';
import { ROSTER_LIMITS } from '../../contracts/roster.ts';
import type {
  ExternalIdEntry,
  MapKind,
  PlanCounts,
  PlannedChange,
  Roster,
  RosterKind,
  RosterProblem,
  RosterRun,
  RosterSource,
  RunStatus,
  RunTrigger,
  SourceSettings,
} from '../../contracts/roster.ts';
import type { RosterDue, RosterStore } from '../../ports/roster.ts';
import type { SqlClient } from '../../ports/sql.ts';

type Num = number | string;
const num = (v: Num | null): number | null => (v === null ? null : Number(v));

interface SourceRow {
  id: string;
  tenant_id: string;
  kind: RosterKind;
  name: string;
  settings: SourceSettings;
  secret_sealed: string | null;
  parent_unit_id: string | null;
  every_hours: Num | null;
  auto_apply: boolean;
  status: 'active' | 'paused';
  connected_by: string;
  created_at: Num;
  updated_at: Num;
  last_sync_at: Num | null;
  last_run_id: string | null;
  last_error: string | null;
  revision: Num;
  failures: Num;
  last_tried_at: Num | null;
  paused_by: 'manager' | 'failures' | null;
}
const SOURCE =
  'id, tenant_id, kind, name, settings, secret_sealed, parent_unit_id, every_hours, auto_apply, status, connected_by, created_at, updated_at, last_sync_at, last_run_id, last_error, revision, failures, last_tried_at, paused_by';
const sourceOf = (r: SourceRow): RosterSource =>
  Object.freeze({
    id: r.id,
    tenantId: r.tenant_id,
    kind: r.kind,
    name: r.name,
    settings: r.settings,
    secretSealed: r.secret_sealed,
    parentUnitId: r.parent_unit_id,
    everyHours: num(r.every_hours),
    autoApply: r.auto_apply,
    status: r.status,
    connectedBy: r.connected_by,
    createdAt: Number(r.created_at),
    updatedAt: Number(r.updated_at),
    lastSyncAt: num(r.last_sync_at),
    lastRunId: r.last_run_id,
    lastError: r.last_error,
    revision: Number(r.revision),
    failures: Number(r.failures),
    lastTriedAt: num(r.last_tried_at),
    pausedBy: r.paused_by,
  });

interface RunRow {
  id: string;
  tenant_id: string;
  source_id: string;
  trigger: RunTrigger;
  status: RunStatus;
  roster: Roster | null;
  digest: string;
  counts: PlanCounts;
  problems: RosterProblem[];
  held_for: string | null;
  created_by: string;
  created_at: Num;
  applied_by: string | null;
  applied_at: Num | null;
}
const RUN =
  'id, tenant_id, source_id, trigger, status, roster, digest, counts, problems, held_for, created_by, created_at, applied_by, applied_at';
const runOf = (r: RunRow): RosterRun =>
  Object.freeze({
    id: r.id,
    tenantId: r.tenant_id,
    sourceId: r.source_id,
    trigger: r.trigger,
    status: r.status,
    roster: r.roster,
    digest: r.digest,
    counts: r.counts,
    problems: r.problems,
    heldFor: r.held_for,
    createdBy: r.created_by,
    createdAt: Number(r.created_at),
    appliedBy: r.applied_by,
    appliedAt: num(r.applied_at),
  });

interface EntryRow {
  tenant_id: string;
  source_id: string;
  kind: MapKind;
  external_id: string;
  internal_id: string;
  person_id: string | null;
  values: Record<string, string | null>;
  state: 'active' | 'removed';
  created: boolean;
  label: string;
  updated_at: Num;
}
const ENTRY = 'tenant_id, source_id, kind, external_id, internal_id, person_id, "values", state, created, label, updated_at';
const entryOf = (r: EntryRow): ExternalIdEntry =>
  Object.freeze({
    tenantId: r.tenant_id,
    sourceId: r.source_id,
    kind: r.kind,
    externalId: r.external_id,
    internalId: r.internal_id,
    personId: r.person_id,
    values: r.values,
    state: r.state,
    created: r.created,
    label: r.label,
    updatedAt: Number(r.updated_at),
  });

interface ChangeRow {
  kind: MapKind;
  action: PlannedChange['action'];
  external_id: string;
  internal_id: string | null;
  label: string;
  fields: PlannedChange['fields'] | null;
}

/** the person a change is about, for erasure: a person's own id, an enrolment's or guardian link's person once mapped */
const personOfChange = (c: PlannedChange): string | null => (c.kind === 'person' ? c.internalId : null);

export function pgRosterStore(tx: SqlClient): RosterStore {
  return {
    async sources(tenantId) {
      return (
        await tx.query<SourceRow>(`select ${SOURCE} from inst.roster_sources where tenant_id = $1 order by created_at, id`, [tenantId])
      ).map(sourceOf);
    },
    async source(tenantId, id) {
      const rows = await tx.query<SourceRow>(`select ${SOURCE} from inst.roster_sources where tenant_id = $1 and id = $2`, [tenantId, id]);
      return rows[0] ? sourceOf(rows[0]) : null;
    },
    async saveSource(s, expected) {
      const values = [
        s.id,
        s.tenantId,
        s.kind,
        s.name,
        JSON.stringify(s.settings),
        s.secretSealed,
        s.parentUnitId,
        s.everyHours,
        s.autoApply,
        s.status,
        s.connectedBy,
        s.createdAt,
        s.updatedAt,
        s.lastSyncAt,
        s.lastRunId,
        s.lastError,
        s.revision,
        s.failures,
        s.lastTriedAt,
        s.pausedBy,
      ];
      const rows =
        expected === 0
          ? await tx.query<{ id: string }>(
              `insert into inst.roster_sources (${SOURCE})
               values ($1, $2, $3, $4, ($5::text)::jsonb, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20)
               on conflict (id) do nothing returning id`,
              values,
            )
          : await tx.query<{ id: string }>(
              `update inst.roster_sources set kind = $3, name = $4, settings = ($5::text)::jsonb, secret_sealed = $6, parent_unit_id = $7,
                      every_hours = $8, auto_apply = $9, status = $10, connected_by = $11, updated_at = $13, last_sync_at = $14,
                      last_run_id = $15, last_error = $16, revision = $17, failures = $18, last_tried_at = $19, paused_by = $20
                where id = $1 and tenant_id = $2 and revision = $12 returning id`,
              [...values.slice(0, 11), expected, ...values.slice(12)],
            );
      return rows.length === 1;
    },
    async map(tenantId, sourceId) {
      return (
        await tx.query<EntryRow>(`select ${ENTRY} from inst.external_ids where tenant_id = $1 and source_id = $2`, [tenantId, sourceId])
      ).map(entryOf);
    },
    async mapSlice(tenantId, sourceId, want) {
      // the part one SCIM change can touch (S1-R2-12), through the indexes on an enrolment's and a link's two sides
      const cols = ENTRY.split(', ')
        .map(c => `x.${c}`)
        .join(', ');
      return (
        await tx.query<EntryRow>(
          `with own as (
             select x.external_id as id from inst.external_ids x
              where x.tenant_id = $1 and x.source_id = $2 and x.kind = 'person' and x."values"->>'email' = any($4::text[])
             union select unnest($3::text[])
           ),
           links as (
             select ${cols} from inst.external_ids x
              where x.tenant_id = $1 and x.source_id = $2 and x.kind = 'enrolment'
                and (split_part(x.external_id, '|', 2) in (select id from own) or split_part(x.external_id, '|', 1) = any($5::text[]))
             union all
             select ${cols} from inst.external_ids x
              where x.tenant_id = $1 and x.source_id = $2 and x.kind = 'guardian'
                and (split_part(x.external_id, '|', 1) in (select id from own) or split_part(x.external_id, '|', 2) in (select id from own))
           ),
           people as (
             select id from own
             union select split_part(l.external_id, '|', 2) from links l
             union select split_part(l.external_id, '|', 1) from links l where l.kind = 'guardian'
           ),
           classes as (
             select unnest($5::text[]) as id
             union select split_part(l.external_id, '|', 1) from links l where l.kind = 'enrolment'
           )
           select ${cols} from inst.external_ids x
            where x.tenant_id = $1 and x.source_id = $2
              and ((x.kind = 'person' and x.external_id in (select id from people))
                or (x.kind = 'class' and x.external_id in (select id from classes)))
           union all
           select ${ENTRY} from links`,
          [tenantId, sourceId, [...want.people], [...want.emails], [...want.classes]],
        )
      ).map(entryOf);
    },
    async mapSize(tenantId, sourceId) {
      const rows = await tx.query<{ kind: string; n: number | string }>(
        `select kind, count(*) as n from inst.external_ids
          where tenant_id = $1 and source_id = $2 and state = 'active' and kind in ('person', 'class', 'enrolment') group by kind`,
        [tenantId, sourceId],
      );
      const n = (k: string): number => Number(rows.find(r => r.kind === k)?.n ?? 0);
      return { people: n('person'), classes: n('class'), enrolments: n('enrolment') };
    },
    async lockSource(tenantId, sourceId) {
      await tx.query('select pg_advisory_xact_lock(hashtextextended($1, 0))', [`roster_source:${tenantId}:${sourceId}`]);
    },
    async suppress(tenantId, personId, now) {
      const rows = await tx.query<{ n: number }>('select inst.roster_suppress($1, $2, $3) as n', [tenantId, personId, now]);
      return rows[0]?.n ?? 0;
    },
    async held(tenantId, sourceId, people, now) {
      if (!people.length) return [];
      const rows = await tx.query<{ ids: string[] }>('select to_jsonb(inst.roster_held($1, $2, ($3::text)::jsonb, $4)) as ids', [
        tenantId,
        sourceId,
        JSON.stringify(people.map(p => ({ id: p.externalId, email: p.email }))),
        now,
      ]);
      return rows[0]?.ids ?? [];
    },
    async readmit(tenantId, sourceId, externalId) {
      const rows = await tx.query<{ ok: boolean }>('select inst.roster_readmit($1, $2, $3) as ok', [tenantId, sourceId, externalId]);
      return rows[0]?.ok === true;
    },
    async saveEntries(entries) {
      if (!entries.length) return;
      await tx.query(
        `insert into inst.external_ids (${ENTRY})
         select x.tenant_id, x.source_id, x.kind, x.external_id, x.internal_id, x.person_id, x."values", x.state, x.created, x.label, x.updated_at
           from jsonb_to_recordset(($1::text)::jsonb) as x(tenant_id text, source_id text, kind text, external_id text, internal_id text,
                person_id text, "values" jsonb, state text, created boolean, label text, updated_at bigint)
         on conflict (tenant_id, source_id, kind, external_id) do update set internal_id = excluded.internal_id,
           person_id = excluded.person_id, "values" = excluded."values", state = excluded.state, created = excluded.created,
           label = excluded.label, updated_at = excluded.updated_at`,
        [
          JSON.stringify(
            entries.map(e => ({
              tenant_id: e.tenantId,
              source_id: e.sourceId,
              kind: e.kind,
              external_id: e.externalId,
              internal_id: e.internalId,
              person_id: e.personId,
              values: e.values,
              state: e.state,
              created: e.created,
              label: e.label,
              updated_at: e.updatedAt,
            })),
          ),
        ],
      );
    },
    async cardNames(tenantId, classId) {
      const rows = await tx.query<{ person_id: string; given_name: string | null; family_name: string | null }>(
        'select person_id, given_name, family_name from inst.roster_card_names($1, $2)',
        [tenantId, classId],
      );
      return new Map(rows.map(r => [r.person_id, { givenName: r.given_name ?? '', familyName: r.family_name ?? '' }]));
    },
    async saveRun(r, changes) {
      await tx.query(
        `insert into inst.roster_runs (${RUN}) values ($1, $2, $3, $4, $5, ($6::text)::jsonb, $7, ($8::text)::jsonb, ($9::text)::jsonb, $10, $11, $12, $13, $14)
         on conflict (id) do update set status = excluded.status, roster = excluded.roster, digest = excluded.digest,
           counts = excluded.counts, problems = excluded.problems, held_for = excluded.held_for, applied_by = excluded.applied_by,
           applied_at = excluded.applied_at`,
        [
          r.id,
          r.tenantId,
          r.sourceId,
          r.trigger,
          r.status,
          r.roster ? JSON.stringify(r.roster) : null,
          r.digest,
          JSON.stringify(r.counts),
          JSON.stringify(r.problems),
          r.heldFor,
          r.createdBy,
          r.createdAt,
          r.appliedBy,
          r.appliedAt,
        ],
      );
      if (changes) {
        await tx.query('delete from inst.roster_changes where tenant_id = $1 and run_id = $2', [r.tenantId, r.id]);
        if (changes.length)
          await tx.query(
            `insert into inst.roster_changes (tenant_id, run_id, seq, kind, action, external_id, internal_id, person_id, label, fields)
             select $1, $2, x.seq, x.kind, x.action, x.external_id, x.internal_id, x.person_id, x.label, x.fields
               from jsonb_to_recordset(($3::text)::jsonb) as x(seq integer, kind text, action text, external_id text, internal_id text,
                    person_id text, label text, fields jsonb)`,
            [
              r.tenantId,
              r.id,
              JSON.stringify(
                changes.map((c, seq) => ({
                  seq,
                  kind: c.kind,
                  action: c.action,
                  external_id: c.externalId,
                  internal_id: c.internalId,
                  person_id: personOfChange(c),
                  label: c.label,
                  fields: c.fields ?? null,
                })),
              ),
            ],
          );
      }
    },
    async run(tenantId, id) {
      const rows = await tx.query<RunRow>(`select ${RUN} from inst.roster_runs where tenant_id = $1 and id = $2`, [tenantId, id]);
      return rows[0] ? runOf(rows[0]) : null;
    },
    async runs(tenantId, sourceId, limit) {
      return (
        await tx.query<RunRow>(
          `select ${RUN} from inst.roster_runs where tenant_id = $1 and source_id = $2 order by created_at desc, id desc limit $3`,
          [tenantId, sourceId, limit],
        )
      ).map(runOf);
    },
    async changes(tenantId, runId, offset, limit) {
      const rows = await tx.query<ChangeRow>(
        `select kind, action, external_id, internal_id, label, fields from inst.roster_changes
          where tenant_id = $1 and run_id = $2 order by seq offset $3 limit $4`,
        [tenantId, runId, offset, limit],
      );
      return rows.map(r => ({
        kind: r.kind,
        action: r.action,
        externalId: r.external_id,
        internalId: r.internal_id,
        label: r.label,
        ...(r.fields ? { fields: r.fields } : {}),
      }));
    },
    async enrol(e: Enrolment) {
      await tx.query(
        `insert into inst.enrolments (id, tenant_id, person_id, invitation_id, role, class_id, from_ms, until_ms, state, unit_id,
                                      application_id, previous_id, suspended_until, revision, updated_at)
         values ($1, $2, $3, null, $4, $5, $6, $7, $8, $9, null, null, null, 1, $6)`,
        [e.id, e.tenantId, e.personId, e.role, e.classId, e.from, e.until, e.state, e.unitId],
      );
    },
    async endEnrolment(tenantId, id, at, history) {
      // the enrolment as it was, ended (withdrawn), and its line of history in the same statement: withdraw, from the
      // state it was in, by the run's manager, with the sealed reason (S1-ENR: every change has its row)
      const rows = await tx.query<{ id: string }>(
        `with was as (
           select id, tenant_id, person_id, state, class_id, unit_id from inst.enrolments
            where tenant_id = $1 and id = $2 and until_ms is null
         ), ended as (
           update inst.enrolments e set until_ms = $3, state = 'withdrawn', suspended_until = null, revision = e.revision + 1, updated_at = $3
             from was where e.id = was.id returning e.id
         )
         insert into inst.enrolment_changes (id, tenant_id, enrolment_id, person_id, action, from_state, to_state, from_class_id,
                                             to_class_id, next_enrolment_id, unit_id, destination, reason_sealed, changed_by, changed_at)
         select $4, was.tenant_id, was.id, was.person_id, 'withdraw', was.state, 'withdrawn', was.class_id, null, null, was.unit_id,
                null, $5, $6, $3
           from was join ended on ended.id = was.id
         returning id`,
        [tenantId, id, at, history.changeId, history.reasonSealed, history.changedBy],
      );
      return rows.length === 1;
    },
    async activateMembership(tenantId, personId, roles, now) {
      const rows = await tx.query<{ person_id: string }>(
        `update inst.memberships set status = 'active', roles = $3, updated_at = to_timestamp($4::double precision / 1000)
          where tenant_id = $1 and person_id = $2 and status = 'ended' returning person_id`,
        [tenantId, personId, [...roles], now],
      );
      return rows.length === 1;
    },
  };
}

export function pgRosterDue(sql: SqlClient): RosterDue {
  return {
    async due(now, limit) {
      const rows = await sql.query<{ tenant_id: string; source_id: string; connected_by: string }>(
        'select * from inst.roster_due($1, $2)',
        [now, limit],
      );
      return rows.map(r => ({ tenantId: r.tenant_id, sourceId: r.source_id, connectedBy: r.connected_by }));
    },
    async failed(tenantId, sourceId, now, error) {
      await sql.query('select inst.roster_failed($1, $2, $3, $4, $5)', [tenantId, sourceId, now, error, ROSTER_LIMITS.maxSyncFailures]);
    },
  };
}
