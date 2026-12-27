/**
 * GraduationStore in memory, as cloud/sql/institutions/064_graduation.sql: the generated row rules (policyOf), one rule
 * per programme, a version's number and intake year once each per rule, versions never changed, a transcript changed
 * only by its revocation (once) at a place in the status list no credential or transcript holds, the programme's unit on
 * each row. Its tables live in the memory tenancy's (src/adapters/memory/tenancy.ts), so a unit of
 * work's rollback undoes them.
 */
import { policyOf, rowAllowed, type RowFacts } from '../../contracts/authz.ts';
import type { Credential } from '../../contracts/credentials.ts';
import type { GradRule, RuleVersion, Scenario, Transcript } from '../../contracts/graduation.ts';
import type { Programme } from '../../contracts/programmes.ts';
import type { GraduationStore } from '../../ports/graduation.ts';

export interface GraduationTables {
  gradRules: Map<string, GradRule>;
  gradVersions: RuleVersion[];
  whatIfScenarios: Map<string, Scenario>;
  transcripts: Map<string, Transcript>;
}

export const emptyGraduationTables = (): GraduationTables => ({
  gradRules: new Map(),
  gradVersions: [],
  whatIfScenarios: new Map(),
  transcripts: new Map(),
});

export const copyGraduationTables = (t: GraduationTables): GraduationTables => ({
  gradRules: new Map(t.gradRules),
  gradVersions: [...t.gradVersions],
  whatIfScenarios: new Map(t.whatIfScenarios),
  transcripts: new Map(t.transcripts),
});

interface Db {
  t: GraduationTables & { programmes: Map<string, Programme>; credentials: Map<string, Credential> };
}

const refused = (what: string): Promise<never> => Promise.reject(new Error(`row-level security refuses ${what}`));
/** a copy as the database gives it back (jsonb) */
const json = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

/**
 * inst.erase_step for these tables: the person's scenarios go; a transcript of theirs keeps its place in the status list,
 * revoked (withdrawn) and emptied (phase-5 review S1-09); their name on the rest is anonymised.
 */
export function eraseGraduation(
  db: Db,
  t: string,
  who: string,
  anon: string,
  at: number,
): { erased: Record<string, number>; anonymised: Record<string, number> } {
  const erased = { what_if_scenarios: 0 };
  const a = {
    transcripts_holder: 0,
    transcripts_revoked_by: 0,
    what_if_scenarios_updated_by: 0,
    transcripts_issued_by: 0,
    grad_rules_updated_by: 0,
    grad_rule_versions_published_by: 0,
  };
  for (const [id, s] of db.t.whatIfScenarios)
    if (s.tenantId === t && s.personId === who) {
      db.t.whatIfScenarios.delete(id);
      erased.what_if_scenarios++;
    }
  for (const [id, x] of db.t.transcripts)
    if (x.tenantId === t && x.personId === who) {
      a.transcripts_holder++;
      db.t.transcripts.set(id, {
        ...x,
        personId: anon,
        snapshot: {} as Transcript['snapshot'],
        revoked: x.revoked ? { ...x.revoked, note: '' } : { at, by: anon, reason: 'withdrawn', note: '' },
      });
    }
  for (const [id, x] of db.t.transcripts)
    if (x.tenantId === t && x.revoked?.by === who) {
      a.transcripts_revoked_by++;
      db.t.transcripts.set(id, { ...x, revoked: { ...x.revoked, by: anon } });
    }
  for (const [id, s] of db.t.whatIfScenarios)
    if (s.tenantId === t && s.updatedBy === who) {
      a.what_if_scenarios_updated_by++;
      db.t.whatIfScenarios.set(id, { ...s, updatedBy: anon });
    }
  for (const [id, x] of db.t.transcripts)
    if (x.tenantId === t && x.issuedBy === who) {
      a.transcripts_issued_by++;
      db.t.transcripts.set(id, { ...x, issuedBy: anon });
    }
  for (const [id, r] of db.t.gradRules)
    if (r.tenantId === t && r.updatedBy === who) {
      a.grad_rules_updated_by++;
      db.t.gradRules.set(id, { ...r, updatedBy: anon });
    }
  db.t.gradVersions = db.t.gradVersions.map(v =>
    v.tenantId === t && v.publishedBy === who ? (a.grad_rule_versions_published_by++, { ...v, publishedBy: anon }) : v,
  );
  return { erased, anonymised: a };
}

/** The export parts of these tables: the person's scenarios and transcripts. */
export const exportGraduation = (
  db: Db,
  tenantId: string,
  s: string,
): Record<'what_if_scenarios' | 'transcripts', Record<string, unknown>[]> => ({
  what_if_scenarios: [...db.t.whatIfScenarios.values()]
    .filter(x => x.tenantId === tenantId && x.personId === s)
    .map(x => ({
      id: x.id,
      tenant_id: x.tenantId,
      person_id: x.personId,
      name: x.name,
      changes: x.changes,
      updated_by: x.updatedBy,
      updated_at: x.updatedAt,
      revision: x.revision,
    })),
  transcripts: [...db.t.transcripts.values()]
    .filter(x => x.tenantId === tenantId && x.personId === s)
    .map(x => ({
      id: x.id,
      tenant_id: x.tenantId,
      person_id: x.personId,
      programme_id: x.programmeId,
      snapshot: x.snapshot,
      digest: x.digest,
      sig_kid: x.signature.kid,
      sig_value: x.signature.value,
      pdf_digest: x.pdfDigest,
      issued_by: x.issuedBy,
      issued_at: x.issuedAt,
      status_list: x.status.list,
      status_index: x.status.index,
      revoked_at: x.revoked?.at ?? null,
      revoked_by: x.revoked?.by ?? null,
      revoke_reason: x.revoked?.reason ?? null,
      revoke_note: x.revoked?.note ?? '',
      superseded_by: x.supersededBy,
    })),
});

export function graduationFor(db: Db, f: RowFacts): GraduationStore {
  const P = {
    rule: policyOf('grad_rules'),
    version: policyOf('grad_rule_versions'),
    scenario: policyOf('what_if_scenarios'),
    transcript: policyOf('transcripts'),
  };
  const unitOf = (tenantId: string, programmeId: string): string | null => {
    const p = db.t.programmes.get(programmeId);
    return p && p.tenantId === tenantId ? p.unitId : null;
  };
  const ruleRow = (r: GradRule) => ({ tenant_id: r.tenantId, unit_id: unitOf(r.tenantId, r.programmeId), updated_by: r.updatedBy });
  const versionRow = (v: RuleVersion) => {
    const r = db.t.gradRules.get(v.ruleId);
    return { tenant_id: v.tenantId, unit_id: r ? unitOf(r.tenantId, r.programmeId) : null, published_by: v.publishedBy };
  };
  const scenarioRow = (s: Scenario) => ({ tenant_id: s.tenantId, person_id: s.personId, updated_by: s.updatedBy });
  const transcriptRow = (t: Transcript) => ({
    tenant_id: t.tenantId,
    person_id: t.personId,
    unit_id: unitOf(t.tenantId, t.programmeId),
    issued_by: t.issuedBy,
    revoked_by: t.revoked?.by ?? null,
  });
  /** the place is a credential's or a transcript's of the tenant already (the unique places of 064 and 066) */
  const placeTaken = (t: Transcript): boolean =>
    [...db.t.transcripts.values()].some(
      x => x.tenantId === t.tenantId && x.status.list === t.status.list && x.status.index === t.status.index,
    ) ||
    [...db.t.credentials.values()].some(
      c => c.tenantId === t.tenantId && c.statusList === t.status.list && c.statusIndex === t.status.index,
    );
  /** emptied by the erasure of its learner (006) */
  const emptied = (t: Transcript): boolean => Object.keys(t.snapshot).length === 0;

  return {
    saveRule(r, expected) {
      const p = db.t.programmes.get(r.programmeId);
      if (!p || p.tenantId !== r.tenantId) return Promise.reject(new Error('grad_rules: no programme'));
      const was = db.t.gradRules.get(r.id);
      if ([...db.t.gradRules.values()].some(o => o.tenantId === r.tenantId && o.programmeId === r.programmeId && o.id !== r.id))
        return Promise.resolve('programme_taken');
      const row = { ...json(r), unitId: p.unitId };
      if (expected === 0) {
        if (was) return Promise.resolve('stale');
        if (!rowAllowed(P.rule.insert, ruleRow(r), f)) return refused('this rule');
        db.t.gradRules.set(r.id, row);
        return Promise.resolve('ok');
      }
      if (!was || was.tenantId !== r.tenantId || was.revision !== expected) return Promise.resolve('stale');
      if (!P.rule.update || !rowAllowed(P.rule.update, ruleRow(was), f)) return Promise.resolve('stale');
      if (!rowAllowed(P.rule.updateCheck ?? P.rule.update, ruleRow(r), f)) return refused('this change of a rule');
      db.t.gradRules.set(r.id, row);
      return Promise.resolve('ok');
    },
    rules(tenantId, filter = {}) {
      return Promise.resolve(
        [...db.t.gradRules.values()]
          .filter(
            r =>
              r.tenantId === tenantId &&
              (!filter.ids || filter.ids.includes(r.id)) &&
              (!filter.programmeIds || filter.programmeIds.includes(r.programmeId)) &&
              rowAllowed(P.rule.select, ruleRow(r), f),
          )
          .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
          .map(json),
      );
    },
    publish(v) {
      const r = db.t.gradRules.get(v.ruleId);
      if (!r || r.tenantId !== v.tenantId) return Promise.reject(new Error('grad_rule_versions: no rule'));
      if (
        db.t.gradVersions.some(
          o => o.tenantId === v.tenantId && o.ruleId === v.ruleId && (o.version === v.version || o.intakeYear === v.intakeYear),
        )
      )
        return Promise.resolve('taken');
      if (!rowAllowed(P.version.insert, versionRow(v), f)) return refused('this version');
      db.t.gradVersions.push({ ...json(v), unitId: unitOf(r.tenantId, r.programmeId) });
      return Promise.resolve('ok');
    },
    versions(tenantId, ruleIds) {
      return Promise.resolve(
        db.t.gradVersions
          .filter(v => v.tenantId === tenantId && ruleIds.includes(v.ruleId) && rowAllowed(P.version.select, versionRow(v), f))
          .sort((a, b) => a.ruleId.localeCompare(b.ruleId) || a.version - b.version)
          .map(json),
      );
    },
    saveScenario(s, expected) {
      const was = db.t.whatIfScenarios.get(s.id);
      if (expected === 0) {
        if (was) return Promise.resolve(false);
        if (!rowAllowed(P.scenario.insert, scenarioRow(s), f)) return refused('this scenario');
        db.t.whatIfScenarios.set(s.id, json(s));
        return Promise.resolve(true);
      }
      if (!was || was.tenantId !== s.tenantId || was.personId !== s.personId || was.revision !== expected) return Promise.resolve(false);
      if (!P.scenario.update || !rowAllowed(P.scenario.update, scenarioRow(was), f)) return Promise.resolve(false);
      if (!rowAllowed(P.scenario.updateCheck ?? P.scenario.update, scenarioRow(s), f)) return refused('this change of a scenario');
      db.t.whatIfScenarios.set(s.id, json(s));
      return Promise.resolve(true);
    },
    deleteScenario(tenantId, id, expected) {
      const was = db.t.whatIfScenarios.get(id);
      if (!was || was.tenantId !== tenantId || was.revision !== expected) return Promise.resolve(false);
      if (!P.scenario.delete || !rowAllowed(P.scenario.delete, scenarioRow(was), f)) return Promise.resolve(false);
      db.t.whatIfScenarios.delete(id);
      return Promise.resolve(true);
    },
    scenarios(tenantId, personId) {
      return Promise.resolve(
        [...db.t.whatIfScenarios.values()]
          .filter(s => s.tenantId === tenantId && s.personId === personId && rowAllowed(P.scenario.select, scenarioRow(s), f))
          .sort((a, b) => b.updatedAt - a.updatedAt || a.id.localeCompare(b.id))
          .map(json),
      );
    },
    issue(t) {
      const p = db.t.programmes.get(t.programmeId);
      if (!p || p.tenantId !== t.tenantId) return Promise.reject(new Error('transcripts: no programme'));
      if (db.t.transcripts.has(t.id)) return Promise.reject(new Error('transcripts: the id is taken'));
      if (placeTaken(t)) return Promise.reject(new Error('transcripts: the place in the status list is taken'));
      if (t.revoked || t.supersededBy) return Promise.reject(new Error('transcripts: issued revoked'));
      if (!rowAllowed(P.transcript.insert, transcriptRow(t), f)) return refused('this transcript');
      db.t.transcripts.set(t.id, { ...json(t), unitId: p.unitId });
      return Promise.resolve();
    },
    revokeTranscript(tenantId, id, r, supersededBy) {
      const was = db.t.transcripts.get(id);
      if (!was || was.tenantId !== tenantId || was.revoked) return Promise.resolve(false);
      if (!P.transcript.update || !rowAllowed(P.transcript.update, transcriptRow(was), f)) return Promise.resolve(false);
      const next: Transcript = { ...was, revoked: { ...r }, supersededBy };
      if (!rowAllowed(P.transcript.updateCheck ?? P.transcript.update, transcriptRow(next), f)) return refused('this revocation');
      db.t.transcripts.set(id, next);
      return Promise.resolve(true);
    },
    transcripts(tenantId, filter) {
      return Promise.resolve(
        [...db.t.transcripts.values()]
          .filter(
            t =>
              t.tenantId === tenantId &&
              (filter.personId === undefined || t.personId === filter.personId) &&
              (!filter.ids || filter.ids.includes(t.id)) &&
              (filter.programmeId === undefined || t.programmeId === filter.programmeId) &&
              !emptied(t) &&
              rowAllowed(P.transcript.select, transcriptRow(t), f),
          )
          .sort((a, b) => b.issuedAt - a.issuedAt || b.id.localeCompare(a.id))
          .map(json),
      );
    },
    mineTranscripts() {
      return Promise.resolve(
        [...db.t.transcripts.values()]
          .filter(t => f.person !== null && t.personId === f.person && !emptied(t))
          .sort((a, b) => b.issuedAt - a.issuedAt || b.id.localeCompare(a.id))
          .map(json),
      );
    },
  };
}
