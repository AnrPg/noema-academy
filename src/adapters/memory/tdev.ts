/**
 * TrainingStore in memory, as cloud/sql/institutions/034_teacher_dev.sql: the generated row rules (policyOf: a person's
 * rehearsals and runs are theirs alone; every member reads the switch, a manager sets it) and the trigger (a run keeps
 * its teacher, scenario and seed, only grows, ends once, and moves its revision on by one). Its tables live in the
 * memory tenancy's (src/adapters/memory/tenancy.ts), so a unit of work's rollback undoes them.
 */
import { policyOf, rowAllowed, type RowFacts } from '../../contracts/authz.ts';
import { REHEARSAL_ID_PATTERN, SIMULATION_ID_PATTERN, type Rehearsal, type Simulation, type TdevSwitch } from '../../contracts/tdev.ts';
import type { TrainingStore } from '../../ports/tdev.ts';

export interface TrainingTables {
  tdevSwitches: Map<string, TdevSwitch>;
  tdevRehearsals: Rehearsal[];
  tdevSimulations: Simulation[];
}

const refused = (what: string): Promise<never> => Promise.reject(new Error(`row-level security refuses ${what}`));
const fails = (what: string): Promise<never> => Promise.reject(new Error(what));

export function trainingFor(db: { t: TrainingTables }, f: RowFacts): TrainingStore {
  const pw = policyOf('tdev_switches');
  const pr = policyOf('tdev_rehearsals');
  const ps = policyOf('tdev_simulations');
  const wrow = (s: TdevSwitch) => ({ tenant_id: s.tenantId, set_by: s.setBy });
  const own = (x: { tenantId: string; personId: string }) => ({ tenant_id: x.tenantId, person_id: x.personId });
  const frozen = (s: Simulation): Simulation =>
    Object.freeze({ ...s, actions: Object.freeze([...s.actions]), result: s.result ? structuredClone(s.result) : null });
  return {
    switchOf(tenantId) {
      const s = db.t.tdevSwitches.get(tenantId);
      return Promise.resolve(s && rowAllowed(pw.select, wrow(s), f) ? s : null);
    },
    setSwitch(s) {
      const was = db.t.tdevSwitches.get(s.tenantId);
      const allowed = was
        ? !!pw.update && rowAllowed(pw.update, wrow(was), f) && rowAllowed(pw.updateCheck ?? pw.update, wrow(s), f)
        : rowAllowed(pw.insert, wrow(s), f);
      if (!allowed) return refused('this switch');
      db.t.tdevSwitches.set(s.tenantId, Object.freeze({ ...s }));
      return Promise.resolve();
    },
    addRehearsal(r) {
      if (!new RegExp(REHEARSAL_ID_PATTERN).test(r.id)) return fails(`bad rehearsal id ${r.id}`);
      if (!rowAllowed(pr.insert, own(r), f)) return refused('this rehearsal');
      if (db.t.tdevRehearsals.some(x => x.id === r.id)) return fails(`rehearsal ${r.id} exists`);
      db.t.tdevRehearsals = [...db.t.tdevRehearsals, Object.freeze({ ...r, terms: [...r.terms], scenarios: [...r.scenarios] })];
      return Promise.resolve();
    },
    rehearsal(id) {
      const r = db.t.tdevRehearsals.find(x => x.id === id);
      return Promise.resolve(r && rowAllowed(pr.select, own(r), f) ? r : null);
    },
    rehearsals(tenantId, limit) {
      return Promise.resolve(
        db.t.tdevRehearsals
          .filter(r => r.tenantId === tenantId && rowAllowed(pr.select, own(r), f))
          .sort((a, b) => b.createdAt - a.createdAt || (a.id < b.id ? 1 : -1))
          .slice(0, limit),
      );
    },
    addSimulation(s) {
      if (!new RegExp(SIMULATION_ID_PATTERN).test(s.id)) return fails(`bad simulation id ${s.id}`);
      if (!rowAllowed(ps.insert, own(s), f)) return refused('this simulation');
      if (db.t.tdevSimulations.some(x => x.id === s.id)) return fails(`simulation ${s.id} exists`);
      if (s.revision !== 1) return fails('a run starts at revision 1');
      if (s.rehearsalId !== null && !db.t.tdevRehearsals.some(r => r.id === s.rehearsalId && r.tenantId === s.tenantId))
        return fails('no such rehearsal');
      // a run starts running with no result, and is of its teacher's own rehearsal (038, phase-3 review S1-09)
      if (s.status !== 'running' || s.result !== null || s.completedAt !== null) return fails('a run starts running');
      if (s.rehearsalId !== null && !db.t.tdevRehearsals.some(r => r.id === s.rehearsalId && r.personId === s.personId))
        return fails("a run of a rehearsal is of its teacher's own rehearsal");
      db.t.tdevSimulations = [...db.t.tdevSimulations, frozen(s)];
      return Promise.resolve();
    },
    simulation(id) {
      const s = db.t.tdevSimulations.find(x => x.id === id);
      return Promise.resolve(s && rowAllowed(ps.select, own(s), f) ? s : null);
    },
    saveSimulation(s, expected) {
      const i = db.t.tdevSimulations.findIndex(x => x.id === s.id);
      const was = db.t.tdevSimulations[i];
      // an update sees only the rows it may change: another's run looks absent
      if (!was || !ps.update || !rowAllowed(ps.update, own(was), f) || was.revision !== expected) return Promise.resolve(false);
      if (
        s.personId !== was.personId ||
        s.tenantId !== was.tenantId ||
        s.scenarioId !== was.scenarioId ||
        s.scenarioVersion !== was.scenarioVersion ||
        s.engine !== was.engine ||
        s.seed !== was.seed ||
        s.rehearsalId !== was.rehearsalId ||
        s.startedAt !== was.startedAt
      )
        return fails('a run keeps its teacher, scenario and seed');
      if (was.status === 'completed') return fails('a finished run does not change');
      if (s.actions.length < was.actions.length || was.actions.some((a, k) => s.actions[k] !== a)) return fails('a run only grows');
      if (s.revision !== expected + 1) return fails('a save moves the revision on by one');
      if ((s.status === 'completed') !== (s.result !== null && s.completedAt !== null)) return fails('a finished run has its result');
      const next = [...db.t.tdevSimulations];
      next[i] = frozen(s);
      db.t.tdevSimulations = next;
      return Promise.resolve(true);
    },
    simulations(tenantId, q) {
      return Promise.resolve(
        db.t.tdevSimulations
          .filter(
            s =>
              s.tenantId === tenantId &&
              (q.rehearsalId === undefined || s.rehearsalId === q.rehearsalId) &&
              rowAllowed(ps.select, own(s), f),
          )
          .sort((a, b) => a.startedAt - b.startedAt || (a.id < b.id ? -1 : 1))
          .slice(-q.limit),
      );
    },
  };
}
