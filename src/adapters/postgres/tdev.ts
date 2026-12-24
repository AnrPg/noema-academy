/**
 * TrainingStore over cloud/sql/institutions/034_teacher_dev.sql and 037_teacher_dev_plans.sql (plans TD0-BASE and LX-TDX, docs/adr/062, 063), in the
 * tenancy transaction (row-level security names the person: their own rehearsals and runs only; the trigger keeps a run
 * growing forward). Statements are parameterised.
 */
import type { EngineId, Rehearsal, Simulation, SimulationResult, TdevSwitch } from '../../contracts/tdev.ts';
import type { TrainingStore } from '../../ports/tdev.ts';
import type { SqlClient } from '../../ports/sql.ts';

interface SwitchRow {
  tenant_id: string;
  enabled: boolean;
  set_by: string;
  set_at: number | string;
}
interface RehearsalRow {
  id: string;
  tenant_id: string;
  person_id: string;
  title: string;
  plan_id: string | null;
  terms: string[];
  scenarios: string[];
  seed: number | string;
  created_at: number | string;
}
interface SimulationRow {
  id: string;
  tenant_id: string;
  person_id: string;
  rehearsal_id: string | null;
  scenario_id: string;
  scenario_version: string;
  engine: string;
  seed: number | string;
  actions: string[];
  status: 'running' | 'completed';
  result: SimulationResult | null;
  started_at: number | string;
  updated_at: number | string;
  completed_at: number | string | null;
  revision: number;
}

const REHEARSAL = 'id, tenant_id, person_id, title, plan_id, terms, scenarios, seed, created_at';
const SIMULATION =
  'id, tenant_id, person_id, rehearsal_id, scenario_id, scenario_version, engine, seed, actions, status, result, started_at, updated_at, completed_at, revision';

const switchOf = (r: SwitchRow): TdevSwitch => ({ tenantId: r.tenant_id, enabled: r.enabled, setBy: r.set_by, setAt: Number(r.set_at) });
const rehearsalOf = (r: RehearsalRow): Rehearsal => ({
  id: r.id,
  tenantId: r.tenant_id,
  personId: r.person_id,
  title: r.title,
  planId: r.plan_id,
  terms: r.terms,
  scenarios: r.scenarios,
  seed: Number(r.seed),
  createdAt: Number(r.created_at),
});
const simulationOf = (r: SimulationRow): Simulation => ({
  id: r.id,
  tenantId: r.tenant_id,
  personId: r.person_id,
  rehearsalId: r.rehearsal_id,
  scenarioId: r.scenario_id,
  scenarioVersion: r.scenario_version,
  engine: r.engine as EngineId,
  seed: Number(r.seed),
  actions: r.actions,
  status: r.status,
  result: r.result,
  startedAt: Number(r.started_at),
  updatedAt: Number(r.updated_at),
  completedAt: r.completed_at === null ? null : Number(r.completed_at),
  revision: r.revision,
});

export function pgTrainingStore(tx: SqlClient): TrainingStore {
  return {
    async switchOf(tenantId) {
      const rows = await tx.query<SwitchRow>('select tenant_id, enabled, set_by, set_at from inst.tdev_switches where tenant_id = $1', [
        tenantId,
      ]);
      return rows[0] ? switchOf(rows[0]) : null;
    },
    async setSwitch(s) {
      await tx.query(
        `insert into inst.tdev_switches (tenant_id, enabled, set_by, set_at) values ($1, $2, $3, $4)
         on conflict (tenant_id) do update set enabled = excluded.enabled, set_by = excluded.set_by, set_at = excluded.set_at`,
        [s.tenantId, s.enabled, s.setBy, s.setAt],
      );
    },
    async addRehearsal(r) {
      await tx.query(`insert into inst.tdev_rehearsals (${REHEARSAL}) values ($1, $2, $3, $4, $5, $6::text[], $7::text[], $8, $9)`, [
        r.id,
        r.tenantId,
        r.personId,
        r.title,
        r.planId,
        r.terms,
        r.scenarios,
        r.seed,
        r.createdAt,
      ]);
    },
    async rehearsal(id) {
      const rows = await tx.query<RehearsalRow>(`select ${REHEARSAL} from inst.tdev_rehearsals where id = $1`, [id]);
      return rows[0] ? rehearsalOf(rows[0]) : null;
    },
    async rehearsals(tenantId, limit) {
      const rows = await tx.query<RehearsalRow>(
        `select ${REHEARSAL} from inst.tdev_rehearsals where tenant_id = $1 order by created_at desc, id desc limit $2`,
        [tenantId, limit],
      );
      return rows.map(rehearsalOf);
    },
    async addSimulation(s) {
      await tx.query(
        `insert into inst.tdev_simulations (${SIMULATION})
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9::text[], $10, ($11::text)::jsonb, $12, $13, $14, $15)`,
        [
          s.id,
          s.tenantId,
          s.personId,
          s.rehearsalId,
          s.scenarioId,
          s.scenarioVersion,
          s.engine,
          s.seed,
          s.actions,
          s.status,
          s.result === null ? null : JSON.stringify(s.result),
          s.startedAt,
          s.updatedAt,
          s.completedAt,
          s.revision,
        ],
      );
    },
    async simulation(id) {
      const rows = await tx.query<SimulationRow>(`select ${SIMULATION} from inst.tdev_simulations where id = $1`, [id]);
      return rows[0] ? simulationOf(rows[0]) : null;
    },
    async saveSimulation(s, expected) {
      // every column is written, so the trigger (034) refuses a run that would change its teacher, scenario or seed
      const rows = await tx.query<{ id: string }>(
        `update inst.tdev_simulations
            set actions = $2::text[], status = $3, result = ($4::text)::jsonb, updated_at = $5, completed_at = $6, revision = $7,
                person_id = $9, rehearsal_id = $10, scenario_id = $11, scenario_version = $12, engine = $13, seed = $14,
                started_at = $15
          where id = $1 and revision = $8 returning id`,
        [
          s.id,
          s.actions,
          s.status,
          s.result === null ? null : JSON.stringify(s.result),
          s.updatedAt,
          s.completedAt,
          s.revision,
          expected,
          s.personId,
          s.rehearsalId,
          s.scenarioId,
          s.scenarioVersion,
          s.engine,
          s.seed,
          s.startedAt,
        ],
      );
      return rows.length === 1;
    },
    async simulations(tenantId, q) {
      const rows = await tx.query<SimulationRow>(
        `select * from (
           select ${SIMULATION} from inst.tdev_simulations
            where tenant_id = $1 and ($2::text is null or rehearsal_id = $2)
            order by started_at desc, id desc limit $3
         ) x order by started_at, id`,
        [tenantId, q.rehearsalId ?? null, q.limit],
      );
      return rows.map(simulationOf);
    },
  };
}
