/// <reference types="node" />
/**
 * The GraduationStore contract (plan U1-GRAD, docs/adr/101, 102): every adapter passes it, with the same answers as
 * cloud/sql/institutions/064_graduation.sql and the generated policies. `make()` gives a fresh, empty unit of work.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { GradRule, RuleVersion, Scenario, Transcript } from '../../contracts/graduation.ts';
import type { Programme } from '../../contracts/programmes.ts';
import type { Role } from '../../contracts/tenancy.ts';
import { sampleTenant, type TenancyFactory } from './tenancy.contract.ts';

const T0 = Date.UTC(2026, 11, 26, 10);
const TN = 'tn_grad01';
const TREE = { kind: 'min_ects', id: 'total', min: 180 } as const;

const programme = (id: string, code: string): Programme => ({
  id,
  tenantId: TN,
  code,
  name: code,
  unitId: null,
  ects: 180,
  maxTermEcts: 30,
  courses: [],
  groups: [],
  status: 'active',
  updatedBy: 's',
  updatedAt: T0,
  revision: 1,
});
const rule = (over: Partial<GradRule> = {}): GradRule => ({
  id: 'rl_000001',
  tenantId: TN,
  programmeId: 'pg_000001',
  unitId: null,
  name: 'BSc Physics',
  draft: TREE,
  updatedBy: 's',
  updatedAt: T0,
  revision: 1,
  ...over,
});
const version = (v: number, year: number, over: Partial<RuleVersion> = {}): RuleVersion => ({
  tenantId: TN,
  ruleId: 'rl_000001',
  unitId: null,
  version: v,
  intakeYear: year,
  evaluator: 1,
  tree: TREE,
  digest: 'd'.repeat(64),
  note: '',
  publishedBy: 's',
  publishedAt: T0,
  ...over,
});
const scenario = (over: Partial<Scenario> = {}): Scenario => ({
  id: 'ws_000001',
  tenantId: TN,
  personId: 'l',
  name: 'Security',
  changes: { addProgrammes: ['pg_000002'] },
  updatedBy: 'l',
  updatedAt: T0,
  revision: 1,
  ...over,
});
const transcript = (id: string, person: string, over: Partial<Transcript> = {}): Transcript => ({
  id,
  tenantId: TN,
  personId: person,
  programmeId: 'pg_000001',
  unitId: null,
  snapshot: {
    format: 1,
    personId: person,
    institution: 'School',
    learnerName: 'Lena Ivanova',
    programme: { name: 'Physics' },
    words: { title: 'Transcript' },
  } as unknown as Transcript['snapshot'],
  digest: 'a'.repeat(64),
  signature: { alg: 'EdDSA', kid: 'k1', value: 'sig' },
  pdfDigest: 'b'.repeat(64),
  issuedBy: 's',
  issuedAt: T0,
  status: { list: 1, index: Number(id.slice(-3)) },
  revoked: null,
  supersededBy: null,
  ...over,
});

export function graduationContract(name: string, make: TenancyFactory): void {
  describe(`GraduationStore contract: ${name}`, () => {
    // o owns the tenant, s is the office (staff), t a teacher, l and m learners, g l's guardian; p is outside
    async function school() {
      const run = await make();
      const s = sampleTenant(TN, 'o', { kind: 'university' });
      await run('o', tx => tx.tenancy.createTenant(s.tenant, s.owner));
      for (const [personId, role] of [
        ['s', 'staff'],
        ['t', 'teacher'],
        ['l', 'learner'],
        ['m', 'learner'],
        ['g', 'guardian'],
      ] as [string, Role][])
        await run('o', tx =>
          tx.tenancy.addMembership({ tenantId: TN, personId, roles: [role], status: 'active', createdAt: T0, updatedAt: T0 }),
        );
      await run('o', tx =>
        tx.consent.signDpa({
          tenantId: TN,
          textVersion: 'dpa@2026-12-26',
          signedBy: 'o',
          signerName: 'O',
          signerRole: 'Owner',
          signedAt: T0,
        }),
      );
      await run('o', tx =>
        tx.access.addRelation({ tenantId: TN, subjectId: 'g', relation: 'guardian_of', objectId: 'l', createdBy: 'o', createdAt: T0 }),
      );
      await run('s', tx => tx.programmes.saveProgramme(programme('pg_000001', 'BSC-PHY'), 0));
      await run('s', tx => tx.programmes.saveProgramme(programme('pg_000002', 'BSC-SEC'), 0));
      return run;
    }

    test('a rule: one per programme, the revision read, the office writes it, every member reads it', async () => {
      const run = await school();
      assert.equal(await run('s', tx => tx.graduation.saveRule(rule(), 0)), 'ok');
      assert.equal(await run('s', tx => tx.graduation.saveRule(rule({ id: 'rl_000002' }), 0)), 'programme_taken');
      assert.equal(await run('s', tx => tx.graduation.saveRule(rule(), 0)), 'stale', 'a new one once');
      await assert.rejects(run('t', tx => tx.graduation.saveRule(rule({ id: 'rl_000003', programmeId: 'pg_000002', updatedBy: 't' }), 0)));
      await assert.rejects(run('s', tx => tx.graduation.saveRule(rule({ id: 'rl_000003', programmeId: 'pg_000002', updatedBy: 'o' }), 0)));
      const v2 = rule({ name: 'BSc Physics 2', revision: 2 });
      assert.equal(await run('s', tx => tx.graduation.saveRule(v2, 2)), 'stale');
      assert.equal(await run('s', tx => tx.graduation.saveRule(v2, 1)), 'ok');
      assert.equal((await run('l', tx => tx.graduation.rules(TN)))[0]?.name, 'BSc Physics 2');
      assert.deepEqual(
        (await run('l', tx => tx.graduation.rules(TN, { programmeIds: ['pg_000001'] }))).map(r => r.id),
        ['rl_000001'],
      );
      assert.deepEqual(await run('l', tx => tx.graduation.rules(TN, { programmeIds: ['pg_000002'] })), []);
      assert.deepEqual(await run('p', tx => tx.graduation.rules(TN)), []);
      assert.deepEqual((await run('l', tx => tx.graduation.rules(TN)))[0]?.draft, TREE);
    });

    test('versions: frozen, a number and an intake year once each, read by every member', async () => {
      const run = await school();
      await run('s', tx => tx.graduation.saveRule(rule(), 0));
      assert.equal(await run('s', tx => tx.graduation.publish(version(1, 2025))), 'ok');
      assert.equal(await run('s', tx => tx.graduation.publish(version(1, 2026))), 'taken');
      assert.equal(await run('s', tx => tx.graduation.publish(version(2, 2025))), 'taken');
      assert.equal(
        await run('s', tx => tx.graduation.publish(version(2, 2027, { tree: { kind: 'min_ects', id: 'total', min: 240 } }))),
        'ok',
      );
      await assert.rejects(run('t', tx => tx.graduation.publish(version(3, 2028, { publishedBy: 't' }))));
      const vs = await run('l', tx => tx.graduation.versions(TN, ['rl_000001']));
      assert.deepEqual(
        vs.map(v => [v.version, v.intakeYear, v.evaluator]),
        [
          [1, 2025, 1],
          [2, 2027, 1],
        ],
      );
      assert.deepEqual(vs[1]?.tree, { kind: 'min_ects', id: 'total', min: 240 });
      assert.deepEqual(await run('p', tx => tx.graduation.versions(TN, ['rl_000001'])), []);
    });

    test('scenarios: the learner and whoever may see them keep them; another learner sees none', async () => {
      const run = await school();
      assert.equal(await run('l', tx => tx.graduation.saveScenario(scenario(), 0)), true);
      assert.equal(await run('l', tx => tx.graduation.saveScenario(scenario(), 0)), false, 'a new one once');
      await assert.rejects(run('m', tx => tx.graduation.saveScenario(scenario({ id: 'ws_000002', updatedBy: 'm' }), 0)));
      assert.equal(
        await run('s', tx => tx.graduation.saveScenario(scenario({ id: 'ws_000002', name: 'Adviser', updatedBy: 's' }), 0)),
        true,
      );
      assert.equal(await run('l', tx => tx.graduation.saveScenario(scenario({ name: 'Sec', revision: 2 }), 1)), true);
      assert.equal(await run('l', tx => tx.graduation.saveScenario(scenario({ name: 'Sec', revision: 3 }), 1)), false);
      assert.deepEqual((await run('l', tx => tx.graduation.scenarios(TN, 'l'))).map(s => s.name).sort(), ['Adviser', 'Sec']);
      assert.equal((await run('g', tx => tx.graduation.scenarios(TN, 'l'))).length, 2);
      assert.deepEqual(await run('m', tx => tx.graduation.scenarios(TN, 'l')), []);
      assert.deepEqual((await run('l', tx => tx.graduation.scenarios(TN, 'l'))).find(s => s.id === 'ws_000001')?.changes, {
        addProgrammes: ['pg_000002'],
      });
      assert.equal(await run('m', tx => tx.graduation.deleteScenario(TN, 'ws_000001', 2)), false);
      assert.equal(await run('l', tx => tx.graduation.deleteScenario(TN, 'ws_000001', 1)), false, 'the revision read');
      assert.equal(await run('l', tx => tx.graduation.deleteScenario(TN, 'ws_000001', 2)), true);
      assert.deepEqual(
        (await run('l', tx => tx.graduation.scenarios(TN, 'l'))).map(s => s.id),
        ['ws_000002'],
      );
    });

    test('transcripts: the office issues them; the learner and their guardian read theirs, another learner none', async () => {
      const run = await school();
      await run('s', tx => tx.graduation.issue(transcript('tr_000001', 'l')));
      await run('s', tx => tx.graduation.issue(transcript('tr_000002', 'l', { issuedAt: T0 + 1 })));
      await run('s', tx => tx.graduation.issue(transcript('tr_000003', 'm')));
      await assert.rejects(run('l', tx => tx.graduation.issue(transcript('tr_000004', 'l', { issuedBy: 'l' }))));
      await assert.rejects(run('t', tx => tx.graduation.issue(transcript('tr_000004', 'l', { issuedBy: 't' }))));
      assert.deepEqual(
        (await run('l', tx => tx.graduation.transcripts(TN, { personId: 'l' }))).map(t => t.id),
        ['tr_000002', 'tr_000001'],
      );
      assert.equal((await run('g', tx => tx.graduation.transcripts(TN, { personId: 'l' }))).length, 2);
      assert.deepEqual(await run('m', tx => tx.graduation.transcripts(TN, { personId: 'l' })), []);
      assert.deepEqual(await run('m', tx => tx.graduation.transcripts(TN, { ids: ['tr_000001'] })), []);
      assert.equal((await run('s', tx => tx.graduation.transcripts(TN, { programmeId: 'pg_000001' }))).length, 3);
      // a person's own, for life (docs/adr/102): theirs alone, whoever else may read them
      assert.deepEqual(
        (await run('l', tx => tx.graduation.mineTranscripts())).map(t => t.id),
        ['tr_000002', 'tr_000001'],
      );
      assert.deepEqual(
        (await run('m', tx => tx.graduation.mineTranscripts())).map(t => t.id),
        ['tr_000003'],
      );
      assert.deepEqual(await run('s', tx => tx.graduation.mineTranscripts()), []);
      assert.deepEqual(await run('g', tx => tx.graduation.mineTranscripts()), []);
      const t = (await run('l', tx => tx.graduation.transcripts(TN, { ids: ['tr_000001'] })))[0];
      assert.deepEqual(
        [t?.signature, t?.snapshot.personId, t?.pdfDigest, t?.status, t?.revoked, t?.supersededBy],
        [{ alg: 'EdDSA', kid: 'k1', value: 'sig' }, 'l', 'b'.repeat(64), { list: 1, index: 1 }, null, null],
      );
    });

    test('transcripts: a place in the status list once, shared with the credentials; revoked once by the office (S1-09)', async () => {
      const run = await school();
      await run('s', tx => tx.graduation.issue(transcript('tr_000001', 'l')));
      await assert.rejects(run('s', tx => tx.graduation.issue(transcript('tr_000002', 'l', { status: { list: 1, index: 1 } }))));
      await run('s', tx => tx.graduation.issue(transcript('tr_000002', 'l', { issuedAt: T0 + 1 })));
      // the credentials take places from the same list
      for (let i = 0; i < 10; i++) assert.ok(![1, 2].includes((await run('s', tx => tx.credentials.takePlace(TN))).index));
      const r = { at: T0 + 5, by: 's', reason: 'replaced' as const, note: 'grade corrected' };
      assert.equal(await run('l', tx => tx.graduation.revokeTranscript(TN, 'tr_000001', { ...r, by: 'l' }, null)), false);
      assert.equal(await run('t', tx => tx.graduation.revokeTranscript(TN, 'tr_000001', { ...r, by: 't' }, null)), false);
      await assert.rejects(
        run('s', tx => tx.graduation.revokeTranscript(TN, 'tr_000001', { ...r, by: 'o' }, null)),
        'in its own name',
      );
      assert.equal(await run('s', tx => tx.graduation.revokeTranscript(TN, 'tr_000001', r, 'tr_000002')), true);
      assert.equal(await run('s', tx => tx.graduation.revokeTranscript(TN, 'tr_000001', r, null)), false, 'once');
      assert.equal(await run('s', tx => tx.graduation.revokeTranscript(TN, 'tr_zzzzzz', r, null)), false);
      const t = (await run('l', tx => tx.graduation.transcripts(TN, { ids: ['tr_000001'] })))[0];
      assert.deepEqual([t?.revoked, t?.supersededBy], [r, 'tr_000002']);
      const f = await run('p', tx => tx.credentials.publicFacts('tr_000001'));
      assert.deepEqual(
        [f?.kind, f?.title, f?.holderName, f?.revokedAt, f?.revokeReason, f?.supersededBy],
        ['transcript', 'Transcript · Physics', 'Lena Ivanova', T0 + 5, 'replaced', 'tr_000002'],
      );
      assert.deepEqual(await run('p', tx => tx.credentials.revokedIndexes(TN, 1)), [1]);
      assert.deepEqual(await run('p', tx => tx.credentials.issuer(TN)), { name: `Tenant ${TN}`, timeZone: null, country: 'GR' });
    });

    test('the erasure of a learner revokes and empties their transcripts, keeping the places (S1-09)', async () => {
      const run = await school();
      await run('s', tx => tx.graduation.issue(transcript('tr_000001', 'l')));
      await run('s', tx => tx.graduation.issue(transcript('tr_000002', 'l', { issuedAt: T0 + 1 })));
      const r = { at: T0 + 2, by: 's', reason: 'replaced' as const, note: 'a note' };
      assert.equal(await run('s', tx => tx.graduation.revokeTranscript(TN, 'tr_000001', r, 'tr_000002')), true);
      const ask = {
        id: 'er_000001',
        tenantId: TN,
        subjectId: 'l',
        requestedBy: 'l',
        status: 'requested' as const,
        createdAt: T0,
        finishedAt: null,
      };
      assert.equal(await run('l', tx => tx.retention.requestErasure(ask)), true);
      const step = await run('l', tx => tx.retention.eraseStep('er_000001', 'enrolment', T0 + 9));
      assert.equal(step?.anonymised['transcripts_holder'], 2);
      assert.ok(!Object.keys(step.erased).includes('transcripts'), 'nothing is deleted');
      assert.deepEqual(
        await run('s', tx => tx.graduation.transcripts(TN, { programmeId: 'pg_000001' })),
        [],
        'no one reads what is emptied',
      );
      const a = await run('p', tx => tx.credentials.publicFacts('tr_000001'));
      const b = await run('p', tx => tx.credentials.publicFacts('tr_000002'));
      assert.deepEqual(
        [a?.revokedAt, a?.revokeReason, a?.supersededBy, a?.holderName, a?.title],
        [T0 + 2, 'replaced', 'tr_000002', '', ''],
        'a revocation made before stays',
      );
      assert.deepEqual([b?.revokedAt, b?.revokeReason, b?.holderName, b?.issuer], [T0 + 9, 'withdrawn', '', `Tenant ${TN}`]);
      assert.deepEqual(await run('p', tx => tx.credentials.revokedIndexes(TN, 1)), [1, 2]);
    });
  });
}
