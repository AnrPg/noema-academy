/// <reference types="node" />
/**
 * The SsoStore and RosterStore contracts (plan S1-SSO, docs/adr/079): every adapter passes them, with the same answers as
 * cloud/sql/institutions/045_sso_roster.sql and the generated policies. A tenant's managers keep its connections, tokens
 * and roster; a verified domain is one connection's of all tenants; the questions of callers who are nobody yet (a
 * domain's route, a SCIM bearer, a class's page, a child's sign-in) are answered while the switch `sso` is on; a child's
 * card locks after wrong codes and a class's page pauses after many. `make()` gives a fresh, empty unit of work.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { Role } from '../../contracts/tenancy.ts';
import { CHILD_LIMITS, cardRef, type ChildCredential, type ScimToken, type SsoConnection } from '../../contracts/sso.ts';
import { ROSTER_LIMITS, type ExternalIdEntry, type PlannedChange, type RosterRun, type RosterSource } from '../../contracts/roster.ts';
import { sampleTenant, type TenancyFactory } from './tenancy.contract.ts';

const T0 = Date.UTC(2026, 11, 26, 9);
const TN = 'tn_sso0001';
const TX = 'tn_sso0002';
const H64 = (c: string): string => c.repeat(64).slice(0, 64);

const conn = (
  id: string,
  tenantId: string,
  domains: { domain: string; verified: boolean }[],
  over: Partial<SsoConnection> = {},
): SsoConnection => ({
  id,
  tenantId,
  kind: 'microsoft',
  name: 'Microsoft 365',
  status: 'active',
  domains: domains.map(d => ({ domain: d.domain, token: 'tok', verifiedAt: d.verified ? T0 : null })),
  settings: { kind: 'microsoft', tenant: null },
  defaultRole: 'learner',
  lastTest: null,
  createdAt: T0,
  updatedBy: 'o',
  updatedAt: T0,
  revision: 1,
  ...over,
});
const scim = (id: string, hash: string, by = 'o'): ScimToken => ({
  id,
  tenantId: TN,
  connectionId: 'sso_ms00001',
  hash,
  prefix: 'nscim_abcd',
  createdBy: by,
  createdAt: T0,
  lastUsedAt: null,
  revokedAt: null,
});
const card = (personId: string, over: Partial<ChildCredential> = {}): ChildCredential => ({
  tenantId: TN,
  classId: 'cl_sso0001',
  personId,
  cardName: `${personId.toUpperCase()} K.`,
  pictures: [1, 2, 3, 4],
  qrSecret: personId.padEnd(22, 'q'),
  version: 1,
  status: 'active',
  issuedBy: 't',
  issuedAt: T0,
  failures: 0,
  lockedUntil: null,
  lastSignInAt: null,
  ...over,
});
const source = (id: string, over: Partial<RosterSource> = {}): RosterSource => ({
  id,
  tenantId: TN,
  kind: 'csv',
  name: 'Office CSV',
  settings: { kind: 'csv' },
  secretSealed: null,
  parentUnitId: null,
  everyHours: null,
  autoApply: false,
  status: 'active',
  connectedBy: 'o',
  createdAt: T0,
  updatedAt: T0,
  lastSyncAt: null,
  lastRunId: null,
  lastError: null,
  revision: 1,
  failures: 0,
  lastTriedAt: null,
  pausedBy: null,
  ...over,
});
const counts = { add: 1, update: 0, remove: 0, restore: 0, held: 0, unchanged: 0, problems: 0 };
const run = (id: string, at: number, over: Partial<RosterRun> = {}): RosterRun => ({
  id,
  tenantId: TN,
  sourceId: 'rsrc_csv0001',
  trigger: 'upload',
  status: 'previewed',
  roster: { people: [], classes: [], enrolments: [], guardians: [], problems: [] },
  digest: H64('a'),
  counts,
  problems: [],
  heldFor: null,
  createdBy: 'o',
  createdAt: at,
  appliedBy: null,
  appliedAt: null,
  ...over,
});
const entry = (
  kind: ExternalIdEntry['kind'],
  externalId: string,
  internalId: string,
  over: Partial<ExternalIdEntry> = {},
): ExternalIdEntry => ({
  tenantId: TN,
  sourceId: 'rsrc_csv0001',
  kind,
  externalId,
  internalId,
  personId: kind === 'class' ? null : internalId,
  values: { role: 'learner' },
  state: 'active',
  created: true,
  label: externalId,
  updatedAt: T0,
  ...over,
});

export function ssoContract(name: string, make: TenancyFactory): void {
  describe(`SsoStore and RosterStore contract: ${name}`, () => {
    // o owns TN (a school); t teaches cl_sso0001 where l and k learn; u teaches nothing; p owns TX
    async function school() {
      const run_ = await make();
      const s = sampleTenant(TN, 'o', { kind: 'school', maxMembers: 3000 });
      await run_('o', tx => tx.tenancy.createTenant(s.tenant, s.owner));
      const x = sampleTenant(TX, 'p', { kind: 'school' });
      await run_('p', tx => tx.tenancy.createTenant(x.tenant, x.owner));
      const members: [string, Role][] = [
        ['t', 'teacher'],
        ['u', 'teacher'],
        ['l', 'learner'],
        ['k', 'learner'],
      ];
      for (const [personId, role] of members)
        await run_('o', tx =>
          tx.tenancy.addMembership({ tenantId: TN, personId, roles: [role], status: 'active', createdAt: T0, updatedAt: T0 }),
        );
      await run_('t', tx =>
        tx.classroom.createSpace({ id: 'cl_sso0001', tenantId: TN, title: '1A', unitId: null, createdBy: 't', createdAt: T0 }),
      );
      return run_;
    }

    test('connections: a manager keeps them at a revision; a teacher sees none; a verified domain is one connection’s of all tenants', async () => {
      const run_ = await school();
      assert.equal(
        await run_('o', tx => tx.sso.saveConnection(conn('sso_ms00001', TN, [{ domain: 'lyceum.edu.gr', verified: true }]), 0)),
        true,
      );
      assert.equal(await run_('o', tx => tx.sso.saveConnection(conn('sso_ms00001', TN, []), 0)), false, 'a new one exists already');
      assert.equal((await run_('o', tx => tx.sso.connection(TN, 'sso_ms00001')))?.domains[0]?.domain, 'lyceum.edu.gr');
      assert.deepEqual(await run_('t', tx => tx.sso.connections(TN)), [], 'a teacher sees no connection');
      await assert.rejects(
        run_('t', tx => tx.sso.saveConnection(conn('sso_ms00002', TN, [], { updatedBy: 't' }), 0)),
        'a teacher keeps none',
      );
      assert.equal(
        await run_('o', tx =>
          tx.sso.saveConnection(conn('sso_ms00001', TN, [{ domain: 'lyceum.edu.gr', verified: true }], { name: 'MS', revision: 2 }), 5),
        ),
        false,
        'a stale revision',
      );
      await assert.rejects(
        run_('p', tx =>
          tx.sso.saveConnection(conn('sso_other01', TX, [{ domain: 'lyceum.edu.gr', verified: true }], { updatedBy: 'p' }), 0),
        ),
        (e: Error & { params?: Record<string, unknown> }) => e.params?.['rule'] === 'domain_taken',
        'another tenant cannot route the same domain',
      );
      assert.equal(
        await run_('p', tx =>
          tx.sso.saveConnection(conn('sso_other01', TX, [{ domain: 'lyceum.edu.gr', verified: false }], { updatedBy: 'p' }), 0),
        ),
        true,
        'an unverified claim routes nothing and takes nothing',
      );
    });

    test('a domain’s route: anyone asks; only an active connection, a verified domain, the switch on', async () => {
      const run_ = await school();
      await run_('o', tx =>
        tx.sso.saveConnection(
          conn('sso_ms00001', TN, [
            { domain: 'lyceum.edu.gr', verified: true },
            { domain: 'pending.gr', verified: false },
          ]),
          0,
        ),
      );
      const r = await run_('anonymous', tx => tx.sso.routeDomain('lyceum.edu.gr'));
      assert.deepEqual(r, { tenantId: TN, connectionId: 'sso_ms00001', kind: 'microsoft', providerId: null });
      assert.equal(await run_('anonymous', tx => tx.sso.routeDomain('pending.gr')), null, 'not verified');
      assert.equal(await run_('anonymous', tx => tx.sso.routeDomain('nowhere.gr')), null);
      await run_('o', tx => tx.features.setSwitch({ tenantId: TN, feature: 'sso', enabled: false, setBy: 'o', setAt: T0 }));
      assert.equal(await run_('anonymous', tx => tx.sso.routeDomain('lyceum.edu.gr')), null, 'the switch off');
      await run_('o', tx => tx.features.setSwitch({ tenantId: TN, feature: 'sso', enabled: true, setBy: 'o', setAt: T0 }));
      const c = await run_('o', tx => tx.sso.connection(TN, 'sso_ms00001'));
      assert.ok(c);
      await run_('o', tx => tx.sso.saveConnection({ ...c, status: 'disabled', revision: 2 }, 1));
      assert.equal(await run_('anonymous', tx => tx.sso.routeDomain('lyceum.edu.gr')), null, 'a disabled connection routes nothing');
    });

    test('SCIM tokens: a manager adds and revokes; a bearer is found by its hash and marked used', async () => {
      const run_ = await school();
      await run_('o', tx => tx.sso.saveConnection(conn('sso_ms00001', TN, []), 0));
      await run_('o', tx => tx.sso.addScimToken(scim('scim_tok0001', H64('b'))));
      await assert.rejects(
        run_('t', tx => tx.sso.addScimToken(scim('scim_tok0002', H64('c'), 't'))),
        'a teacher adds none',
      );
      const used = await run_('anonymous', tx => tx.sso.scimToken(H64('b'), T0 + 5));
      assert.equal(used?.id, 'scim_tok0001');
      assert.equal(used.lastUsedAt, T0 + 5);
      assert.equal((await run_('o', tx => tx.sso.scimTokens(TN, 'sso_ms00001')))[0]?.lastUsedAt, T0 + 5);
      assert.deepEqual(await run_('t', tx => tx.sso.scimTokens(TN, 'sso_ms00001')), []);
      assert.equal(await run_('o', tx => tx.sso.revokeScimTokens(TN, 'sso_ms00001', T0 + 9)), 1);
      assert.equal(await run_('anonymous', tx => tx.sso.scimToken(H64('b'), T0 + 10)), null, 'revoked');
      assert.equal(await run_('anonymous', tx => tx.sso.scimToken(H64('d'), T0 + 10)), null, 'unknown');
    });

    test('children’s cards: the class’s teacher keeps them; the page lists them; a sign-in checks, locks and pauses', async () => {
      const run_ = await school();
      const page = {
        tenantId: TN,
        classId: 'cl_sso0001',
        code: 'K7M4Q2XH',
        createdBy: 't',
        createdAt: T0,
        failures: 0,
        windowStart: T0,
        pausedUntil: null,
      };
      await assert.rejects(
        run_('u', tx => tx.sso.createClassSignIn({ ...page, createdBy: 'u' })),
        'a teacher of another class makes no page',
      );
      assert.equal(await run_('t', tx => tx.sso.createClassSignIn(page)), true);
      assert.equal(await run_('t', tx => tx.sso.createClassSignIn({ ...page, code: 'ABCDEFGH' })), false, 'one page per class');
      // the class's page (phase-4 review S1-15): its teacher and a manager read it; a teacher of another class, an outsider
      // and another tenant's id find nothing
      assert.equal((await run_('t', tx => tx.sso.classSignIn(TN, 'cl_sso0001')))?.code, 'K7M4Q2XH');
      assert.equal((await run_('o', tx => tx.sso.classSignIn(TN, 'cl_sso0001')))?.code, 'K7M4Q2XH');
      assert.equal(await run_('u', tx => tx.sso.classSignIn(TN, 'cl_sso0001')), null, 'a teacher of another class');
      assert.equal(await run_('x', tx => tx.sso.classSignIn(TN, 'cl_sso0001')), null, 'an outsider');
      assert.equal(await run_('o', tx => tx.sso.classSignIn('tn_other01', 'cl_sso0001')), null, 'another tenant');
      await run_('t', tx => tx.sso.saveChildCredential(card('l')));
      await run_('t', tx => tx.sso.saveChildCredential(card('k', { pictures: [5, 5, 6, 7] })));
      await assert.rejects(
        run_('u', tx => tx.sso.saveChildCredential(card('l', { issuedBy: 'u' }))),
        'not their class',
      );
      assert.equal((await run_('t', tx => tx.sso.childCredentials(TN, 'cl_sso0001'))).length, 2);
      assert.deepEqual(await run_('u', tx => tx.sso.childCredentials(TN, 'cl_sso0001')), []);
      assert.equal((await run_('o', tx => tx.sso.childCredentials(TN, 'cl_sso0001'))).length, 2, 'a manager reads them');

      const shown = await run_('anonymous', tx => tx.sso.signInPage('K7M4Q2XH', T0));
      assert.equal(shown?.classTitle, '1A');
      assert.deepEqual(
        shown.cards.map(c => c.cardName),
        ['K K.', 'L K.'],
      );
      assert.equal(shown.cards[1]?.card, cardRef('l', 1), 'a card’s reference, not the person');
      assert.equal(await run_('anonymous', tx => tx.sso.signInPage('ZZZZZZZZ', T0)), null);

      // each client's tries are counted on their own too (phase-4 review S1-19): the client is the hash of an address
      const client = (x: string): string => x.repeat(32);
      const [A, B, C, D, E, F, G] = [client('a'), client('b'), client('c'), client('d'), client('e'), client('f'), client('0')];
      const K = 'K7M4Q2XH';
      const pic = (pictures: number[], client: string, who = 'l', version = 1) => ({
        code: K,
        card: cardRef(who, version),
        pictures,
        client,
      });
      const qrOf = (qrSecret: string, client: string) => ({ code: K, qrSecret, client });
      const ok = await run_('anonymous', tx => tx.sso.childSignIn(pic([1, 2, 3, 4], A), T0 + 1));
      assert.deepEqual(ok, { status: 'ok', tenantId: TN, classId: 'cl_sso0001', personId: 'l' });
      const qr = await run_('anonymous', tx => tx.sso.childSignIn(qrOf(card('k').qrSecret, A), T0 + 2));
      assert.equal(qr.status, 'ok');
      // one client's wrong codes on a card stop short of its lock: past its own budget that client alone waits
      let last = await run_('anonymous', tx => tx.sso.childSignIn(pic([0, 0, 0, 0], A), T0 + 3));
      for (let i = 1; i < CHILD_LIMITS.clientCardFailures; i++)
        last = await run_('anonymous', tx => tx.sso.childSignIn(pic([0, 0, 0, 0], A), T0 + 3 + i));
      assert.deepEqual(last, { status: 'wrong', lockedUntil: T0 + 6 + CHILD_LIMITS.classPauseMs });
      assert.deepEqual(await run_('anonymous', tx => tx.sso.childSignIn(pic([1, 2, 3, 4], A), T0 + 7)), {
        status: 'locked',
        lockedUntil: T0 + 6 + CHILD_LIMITS.classPauseMs,
      });
      assert.equal((await run_('anonymous', tx => tx.sso.signInPage(K, T0 + 7)))?.cards[1]?.locked, false, 'the card itself is not locked');
      // a second client's wrong code does not lock it either; a third different client's does, for everyone (S1-R2-03)
      assert.deepEqual(await run_('anonymous', tx => tx.sso.childSignIn(pic([0, 0, 0, 0], B), T0 + 8)), {
        status: 'wrong',
        lockedUntil: null,
      });
      assert.deepEqual(await run_('anonymous', tx => tx.sso.childSignIn(pic([0, 0, 0, 0], C), T0 + 9)), {
        status: 'wrong',
        lockedUntil: T0 + 9 + CHILD_LIMITS.lockMs,
      });
      assert.equal((await run_('anonymous', tx => tx.sso.childSignIn(pic([1, 2, 3, 4], D), T0 + 10))).status, 'locked');
      assert.equal((await run_('anonymous', tx => tx.sso.signInPage(K, T0 + 10)))?.cards[1]?.locked, true);
      // the class's teacher is told (S1-R2-03)
      const told = async (event: string): Promise<number> =>
        (await run_('t', tx => tx.notify.mine(null, 100, false))).filter(n => n.kind === 'sso.sign_in_held' && n.params['event'] === event)
          .length;
      assert.equal(await told('card_locked'), 1, 'the teacher is told the card locked');
      // the teacher lifts it in one action: the card and every client's wait on it
      await assert.rejects(
        run_('u', tx => tx.sso.unlockChildCredential(TN, 'cl_sso0001', 'l', T0 + 11)),
        'a teacher of another class',
      );
      assert.equal(await run_('t', tx => tx.sso.unlockChildCredential(TN, 'cl_sso0001', 'zz', T0 + 11)), false, 'no such card');
      assert.equal(await run_('t', tx => tx.sso.unlockChildCredential(TN, 'cl_sso0001', 'l', T0 + 11)), true);
      assert.equal((await run_('anonymous', tx => tx.sso.childSignIn(pic([1, 2, 3, 4], A), T0 + 12))).status, 'ok', 'unlocked');
      // one client, however patient (one wrong code each time its own wait ends), never locks the card (S1-R2-03 reproduced)
      let at = T0 + 13;
      for (let round = 0; round < 3; round++) {
        for (let i = 0; i < CHILD_LIMITS.clientCardFailures; i++)
          await run_('anonymous', tx => tx.sso.childSignIn(pic([0, 0, 0, 0], E), at + i));
        at += CHILD_LIMITS.classPauseMs + 10;
      }
      assert.equal((await run_('anonymous', tx => tx.sso.signInPage(K, at)))?.cards[1]?.locked, false, 'one client locks nothing');
      assert.equal((await run_('anonymous', tx => tx.sso.childSignIn(pic([1, 2, 3, 4], F), at))).status, 'ok', 'the child signs in');
      // a lock ends by itself, and the next lock in a row lasts twice as long
      const lockBy = async (t0: number): Promise<unknown> => {
        await run_('anonymous', tx => tx.sso.childSignIn(pic([0, 0, 0, 0], B), t0));
        await run_('anonymous', tx => tx.sso.childSignIn(pic([0, 0, 0, 0], C), t0 + 1));
        return run_('anonymous', tx => tx.sso.childSignIn(pic([0, 0, 0, 0], D), t0 + 2));
      };
      const T1 = at + CHILD_LIMITS.classWindowMs;
      assert.deepEqual(await lockBy(T1), { status: 'wrong', lockedUntil: T1 + 2 + CHILD_LIMITS.lockMs });
      assert.equal((await run_('anonymous', tx => tx.sso.childSignIn(pic([1, 2, 3, 4], G), T1 + 3))).status, 'locked');
      const T1b = T1 + 2 + CHILD_LIMITS.lockMs;
      assert.deepEqual(await lockBy(T1b), { status: 'wrong', lockedUntil: T1b + 2 + 2 * CHILD_LIMITS.lockMs }, 'twice as long');
      const T1c = T1b + 2 + 2 * CHILD_LIMITS.lockMs;
      assert.equal((await run_('anonymous', tx => tx.sso.childSignIn(pic([1, 2, 3, 4], G), T1c))).status, 'ok', 'the lock ends');
      // a reset card: the old reference no longer signs in
      await run_('t', tx => tx.sso.saveChildCredential(card('l', { version: 2, pictures: [9, 9, 9, 9] })));
      assert.equal((await run_('anonymous', tx => tx.sso.childSignIn(pic([1, 2, 3, 4], G), T1c + 1))).status, 'wrong');
      // one client's wrong tries stop short of the page's pause: that client alone waits
      const T2 = T1c + 3600_000;
      for (let i = 0; i < CHILD_LIMITS.clientFailures; i++)
        await run_('anonymous', tx => tx.sso.childSignIn(qrOf('x'.repeat(22), E), T2 + i));
      assert.equal((await run_('anonymous', tx => tx.sso.childSignIn(qrOf(card('k').qrSecret, E), T2 + 40))).status, 'paused');
      assert.equal(
        (await run_('anonymous', tx => tx.sso.childSignIn(qrOf(card('k').qrSecret, F), T2 + 41))).status,
        'ok',
        'the page did not pause',
      );
      // past the page's count, one more client's try does not pause it either: it needs several clients (S1-R2-03)
      await run_('anonymous', tx => tx.sso.childSignIn(qrOf('x'.repeat(22), F), T2 + 42));
      assert.equal((await run_('anonymous', tx => tx.sso.childSignIn(qrOf(card('k').qrSecret, G), T2 + 43))).status, 'ok');
      // many clients' wrong tries pause the whole page, the teachers are told, and the teacher resumes it
      for (const [i, who] of [B, C, D].entries()) await run_('anonymous', tx => tx.sso.childSignIn(qrOf('x'.repeat(22), who), T2 + 44 + i));
      assert.equal((await run_('anonymous', tx => tx.sso.childSignIn(qrOf(card('k').qrSecret, G), T2 + 48))).status, 'paused');
      assert.equal(await told('page_paused'), 1, 'the teacher is told the page paused');
      assert.equal(await run_('o', tx => tx.sso.unlockChildCredential(TN, 'cl_sso0001', 'k', T2 + 49)), true, 'a manager');
      assert.equal(
        (await run_('anonymous', tx => tx.sso.childSignIn(qrOf(card('k').qrSecret, G), T2 + 50))).status,
        'ok',
        'the page resumed',
      );
      assert.equal(
        (await run_('anonymous', tx => tx.sso.childSignIn(qrOf(card('k').qrSecret, E), T2 + 51))).status,
        'ok',
        'for every client',
      );
      // the clients' counts are swept once their windows and waits are over (S1-19)
      const swept = await run_('service:retention', tx => tx.retention.sweep(T2 + 3600_000));
      assert.ok((swept['sign_in_clients'] ?? 0) >= 2, JSON.stringify(swept));
      assert.equal((await run_('service:retention', tx => tx.retention.sweep(T2 + 3600_000)))['sign_in_clients'], 0);
      // the switch off: the page is not there
      await run_('o', tx => tx.features.setSwitch({ tenantId: TN, feature: 'sso', enabled: false, setBy: 'o', setAt: T0 }));
      assert.equal(await run_('anonymous', tx => tx.sso.signInPage('K7M4Q2XH', T0)), null);
      assert.equal(
        (
          await run_('anonymous', tx =>
            tx.sso.childSignIn({ code: 'K7M4Q2XH', qrSecret: card('k').qrSecret, client: 'a'.repeat(32) }, T2 + 50),
          )
        ).status,
        'not_found',
      );
    });

    test('roster: sources at a revision, runs with their changes in order, the map by its key — a manager’s alone', async () => {
      const run_ = await school();
      assert.equal(await run_('o', tx => tx.roster.saveSource(source('rsrc_csv0001'), 0)), true);
      assert.equal(await run_('o', tx => tx.roster.saveSource(source('rsrc_csv0001', { name: 'B', revision: 2 }), 7)), false);
      assert.equal(await run_('o', tx => tx.roster.saveSource(source('rsrc_csv0001', { name: 'B', revision: 2 }), 1)), true);
      assert.equal((await run_('o', tx => tx.roster.source(TN, 'rsrc_csv0001')))?.name, 'B');
      assert.deepEqual(await run_('t', tx => tx.roster.sources(TN)), []);
      await assert.rejects(run_('t', tx => tx.roster.saveSource(source('rsrc_csv0002', { connectedBy: 't' }), 0)));

      const changes: PlannedChange[] = [
        { kind: 'class', action: 'add', externalId: 'c1', internalId: null, label: '1A' },
        {
          kind: 'person',
          action: 'update',
          externalId: 's1',
          internalId: 'l',
          label: 'Lena K',
          fields: { familyName: { from: 'K', to: 'Ka' } },
        },
        { kind: 'enrolment', action: 'remove', externalId: 'c1|s1', internalId: 'en_1', label: 'Lena K · 1A' },
      ];
      await run_('o', tx => tx.roster.saveRun(run('rrun_run0001', T0), changes));
      await run_('o', tx => tx.roster.saveRun(run('rrun_run0002', T0 + 1)));
      assert.deepEqual(
        (await run_('o', tx => tx.roster.runs(TN, 'rsrc_csv0001', 10))).map(r => r.id),
        ['rrun_run0002', 'rrun_run0001'],
      );
      assert.deepEqual(await run_('o', tx => tx.roster.changes(TN, 'rrun_run0001', 0, 10)), changes);
      assert.deepEqual(await run_('o', tx => tx.roster.changes(TN, 'rrun_run0001', 1, 1)), [changes[1]]);
      await run_('o', tx =>
        tx.roster.saveRun(run('rrun_run0001', T0, { status: 'applied', roster: null, appliedBy: 'o', appliedAt: T0 + 2 })),
      );
      const applied = await run_('o', tx => tx.roster.run(TN, 'rrun_run0001'));
      assert.equal(applied?.status, 'applied');
      assert.equal(applied.roster, null);
      assert.equal((await run_('o', tx => tx.roster.changes(TN, 'rrun_run0001', 0, 10))).length, 3, 'the changes stay');
      assert.equal(await run_('t', tx => tx.roster.run(TN, 'rrun_run0001')), null);

      await run_('o', tx => tx.roster.saveEntries([entry('person', 's1', 'l'), entry('class', 'c1', 'cl_sso0001')]));
      await run_('o', tx =>
        tx.roster.saveEntries([entry('person', 's1', 'l', { state: 'removed', values: { role: 'learner', grade: '5' } })]),
      );
      const map = await run_('o', tx => tx.roster.map(TN, 'rsrc_csv0001'));
      assert.equal(map.length, 2);
      assert.equal(map.find(e => e.kind === 'person')?.state, 'removed');
      assert.equal(map.find(e => e.kind === 'person')?.values['grade'], '5');
      assert.deepEqual(await run_('t', tx => tx.roster.map(TN, 'rsrc_csv0001')), []);
      await assert.rejects(run_('t', tx => tx.roster.saveEntries([entry('person', 's2', 'k')])));
    });

    test('roster: the part of a map one SCIM change touches, closed, and the map’s size (phase-4 reviews S1-09, S1-R2-12)', async () => {
      const run_ = await school();
      await run_('o', tx => tx.roster.saveSource(source('rsrc_csv0001'), 0));
      const mail = (m: string) => ({ values: { role: 'learner', email: m } });
      await run_('o', tx =>
        tx.roster.saveEntries([
          entry('person', 'a', 'pa', mail('a@x.org')),
          entry('person', 'b', 'pb', mail('b@x.org')),
          entry('person', 'g', 'pg', { values: { role: 'guardian', email: 'g@x.org' } }),
          entry('person', 'z', 'pz', { ...mail('z@x.org'), state: 'removed' }),
          entry('person', 'far', 'pf'),
          entry('class', 'c1', 'cl_1'),
          entry('class', 'c2', 'cl_2'),
          entry('class', 'c3', 'cl_3'),
          entry('enrolment', 'c1|a', 'en_1a'),
          entry('enrolment', 'c2|a', 'en_2a'),
          entry('enrolment', 'c2|b', 'en_2b'),
          entry('enrolment', 'c3|far', 'en_3f'),
          entry('guardian', 'g|a', 'pg|pa'),
        ]),
      );
      const keys = (m: readonly ExternalIdEntry[]) => m.map(e => `${e.kind}:${e.externalId}`).sort();
      const slice = (want: { people?: string[]; emails?: string[]; classes?: string[] }, as = 'o') =>
        run_(as, tx => tx.roster.mapSlice(TN, 'rsrc_csv0001', { people: [], emails: [], classes: [], ...want }));
      // a person: their enrolments and links, and the entries of the classes and people those name (not those classes’ others)
      assert.deepEqual(keys(await slice({ people: ['a'] })), [
        'class:c1',
        'class:c2',
        'enrolment:c1|a',
        'enrolment:c2|a',
        'guardian:g|a',
        'person:a',
        'person:g',
      ]);
      // by the address their entry keeps, removed ones too
      assert.deepEqual(keys(await slice({ emails: ['b@x.org', 'z@x.org'] })), ['class:c2', 'enrolment:c2|b', 'person:b', 'person:z']);
      // a class: every enrolment of it and its people (not their other enrolments)
      assert.deepEqual(keys(await slice({ classes: ['c2'] })), ['class:c2', 'enrolment:c2|a', 'enrolment:c2|b', 'person:a', 'person:b']);
      // ids nobody has: nothing
      assert.deepEqual(await slice({ people: ['nobody'], classes: ['c9'] }), []);
      assert.deepEqual(await slice({ people: ['a'] }, 't'), [], 'a teacher reads none');
      assert.deepEqual(await run_('o', tx => tx.roster.mapSize(TN, 'rsrc_csv0001')), { people: 4, classes: 3, enrolments: 4 });
      assert.deepEqual(await run_('t', tx => tx.roster.mapSize(TN, 'rsrc_csv0001')), { people: 0, classes: 0, enrolments: 0 });
    });

    test('roster: a person ended by hand goes on the tenant’s suppression list; every source holds them; a manager readmits them (phase-4 reviews S1-06, S1-R2-06)', async () => {
      const run_ = await school();
      const D = 86_400_000;
      await run_('o', tx => tx.roster.saveSource(source('rsrc_csv0001'), 0));
      await run_('o', tx =>
        tx.roster.saveEntries([
          entry('person', 's9', 'k', {
            values: { role: 'learner', givenName: 'Kora', familyName: 'Lin', email: 'kora@school.example.org' },
          }),
          entry('enrolment', 'c1|s9', 'en_x', { personId: 'k' }),
          // k as a guardian of l: the link's entry is about l, its internal id names k
          entry('guardian', 's9|s7', 'k|l', { personId: 'l' }),
          entry('person', 's7', 'l'),
        ]),
      );
      const ask = (who: string, src: string, people: { externalId: string; email: string | null }[], at: number) =>
        run_(who, tx => tx.roster.held(TN, src, people, at)).then(x => [...x].sort());
      assert.deepEqual(await ask('o', 'rsrc_csv0001', [{ externalId: 's9', email: null }], T0), [], 'nobody is on the list yet');
      assert.equal(await run_('o', tx => tx.roster.suppress(TN, 'k', T0 + 1)), 0, 'not while the membership is active');
      await run_('o', tx => tx.tenancy.endMembership(TN, 'k', T0 + 1));
      assert.equal(await run_('t', tx => tx.roster.suppress(TN, 'k', T0 + 1)), 0, 'a teacher suppresses nobody');
      assert.equal(await run_('o', tx => tx.roster.suppress(TN, 'k', T0 + 2)), 3);
      assert.deepEqual(
        (await run_('o', tx => tx.roster.map(TN, 'rsrc_csv0001'))).map(e => e.externalId),
        ['s7'],
        'the source keeps nothing of them',
      );
      const both = [
        { externalId: 's9', email: null },
        { externalId: 's7', email: null },
      ];
      assert.deepEqual(await ask('o', 'rsrc_csv0001', both, T0 + 3), ['s9'], 'the source that listed them holds them by its id');
      assert.deepEqual(await ask('t', 'rsrc_csv0001', both, T0 + 3), [], 'a teacher asks nothing');
      // a source connected later, with its own ids: it holds them by their address (any case, spaces round it)
      await run_('o', tx => tx.roster.saveSource(source('rsrc_one0001', { name: 'OneRoster' }), 0));
      assert.deepEqual(
        await ask(
          'o',
          'rsrc_one0001',
          [
            { externalId: 'x-77', email: ' Kora@School.example.org' },
            { externalId: 'x-78', email: 'l@school.example.org' },
          ],
          T0 + 4,
        ),
        ['x-77'],
      );
      assert.equal(await run_('t', tx => tx.roster.readmit(TN, 'rsrc_one0001', 'x-77')), false, 'a teacher readmits nobody');
      assert.equal(await run_('o', tx => tx.roster.readmit(TN, 'rsrc_csv0001', 's7')), false, 'no one held by that id');
      assert.equal(await run_('o', tx => tx.roster.readmit(TN, 'rsrc_one0001', 'x-77')), true, 'by the new source’s id, once it held them');
      assert.deepEqual(await ask('o', 'rsrc_csv0001', both, T0 + 5), [], 'readmitted: no source holds them');
      assert.equal(await run_('o', tx => tx.roster.readmit(TN, 'rsrc_csv0001', 's9')), false);
      // a key no source met for its lifetime goes with the sweep, and holds nobody meanwhile
      await run_('o', tx => tx.tenancy.endMembership(TN, 'l', T0 + 6));
      // (taken out long ago: the database's sweep never runs ahead of its own clock)
      const long = T0 - (ROSTER_LIMITS.suppressionDays + 20) * D;
      assert.equal(await run_('o', tx => tx.roster.suppress(TN, 'l', long)), 1);
      assert.deepEqual(await ask('o', 'rsrc_csv0001', both, long + 1), ['s7']);
      assert.deepEqual(await ask('o', 'rsrc_csv0001', both, T0 + 7), [], 'past its lifetime');
      assert.equal((await run_('service:retention', tx => tx.retention.sweep(T0 + 8)))['roster_suppressions'], 1);
    });

    test('roster: the sweep discards a preview past its week, and drops old runs and removed entries (phase-4 review S1-08)', async () => {
      const run_ = await school();
      await run_('o', tx => tx.roster.saveSource(source('rsrc_csv0001'), 0));
      const D = 86_400_000;
      const one: PlannedChange[] = [{ kind: 'person', action: 'add', externalId: 's1', internalId: null, label: 'S' }];
      await run_('o', tx => tx.roster.saveRun(run('rrun_swp0001', T0 - 10 * D), one));
      await run_('o', tx =>
        tx.roster.saveRun(
          run('rrun_swp0002', T0 - 100 * D, { status: 'applied', roster: null, appliedBy: 'o', appliedAt: T0 - 100 * D }),
          one,
        ),
      );
      await run_('o', tx =>
        tx.roster.saveRun(
          run('rrun_swp0003', T0 - 10 * D, { status: 'applied', roster: null, appliedBy: 'o', appliedAt: T0 - 10 * D }),
          one,
        ),
      );
      await run_('o', tx =>
        tx.roster.saveEntries([
          entry('person', 'sr', 'k', { state: 'removed', updatedAt: T0 - 100 * D }),
          entry('person', 'sn', 'l', { state: 'removed', updatedAt: T0 - 10 * D }),
          entry('person', 'sa', 't', { updatedAt: T0 - 100 * D }),
        ]),
      );
      const swept = await run_('service:retention', tx => tx.retention.sweep(T0));
      assert.equal(swept['roster_runs'], 3, JSON.stringify(swept));
      const left = await run_('o', tx => tx.roster.runs(TN, 'rsrc_csv0001', 10));
      assert.deepEqual(
        left.map(r => [r.id, r.status, r.roster === null]).sort(),
        [
          ['rrun_swp0001', 'discarded', true],
          ['rrun_swp0003', 'applied', true],
        ],
        'a preview past its week keeps no roster; an applied run past the period goes',
      );
      assert.deepEqual(await run_('o', tx => tx.roster.changes(TN, 'rrun_swp0002', 0, 10)), [], 'with its changes');
      assert.deepEqual(
        (await run_('o', tx => tx.roster.map(TN, 'rsrc_csv0001'))).map(e => e.externalId).sort(),
        ['sa', 'sn'].sort(),
        'a removed entry past the period goes; the active ones stay',
      );
    });

    test('roster: a unit of work holding a source makes another that holds it wait until it ends (phase-4 review S1-05)', async () => {
      const run_ = await school();
      await run_('o', tx => tx.roster.saveSource(source('rsrc_csv0001'), 0));
      const order: string[] = [];
      let release = (): void => undefined;
      const gate = new Promise<void>(r => (release = r));
      let held = (): void => undefined;
      const holding = new Promise<void>(r => (held = r));
      const a = run_('o', async tx => {
        await tx.roster.lockSource(TN, 'rsrc_csv0001');
        held();
        await gate;
        order.push('a');
      });
      await holding;
      const b = run_('o', async tx => {
        await tx.roster.lockSource(TN, 'rsrc_csv0001');
        order.push('b');
      });
      await new Promise(r => setTimeout(r, 50));
      release();
      await Promise.all([a, b]);
      assert.deepEqual(order, ['a', 'b']);
    });

    test('roster: a manager enrols with no invitation and ends it; brings back an ended membership', async () => {
      const run_ = await school();
      const e = {
        id: 'en_roster01',
        tenantId: TN,
        personId: 'k',
        invitationId: null,
        role: 'learner' as const,
        classId: 'cl_sso0001',
        from: T0,
        until: null,
        state: 'active' as const,
        unitId: null,
        applicationId: null,
        previousId: null,
        suspendedUntil: null,
        revision: 1,
        updatedAt: T0,
      };
      await assert.rejects(
        run_('t', tx => tx.roster.enrol({ ...e, id: 'en_roster02' })),
        'a teacher enrols nobody this way',
      );
      await run_('o', tx => tx.roster.enrol(e));
      assert.ok((await run_('t', tx => tx.classroom.members('cl_sso0001'))).some(x => x.id === 'en_roster01'));
      // the names on the learners' cards: the class's teacher and a manager, nobody else; the newest entry's
      await run_('o', tx => tx.roster.saveSource(source('rsrc_csv0001'), 0));
      await run_('o', tx =>
        tx.roster.saveEntries([
          entry('person', 's9', 'k', { values: { role: 'learner', givenName: 'Kora', familyName: 'Lin' }, updatedAt: T0 + 1 }),
          entry('person', 's8', 'k', { values: { role: 'learner', givenName: 'Old', familyName: 'Name' }, updatedAt: T0 }),
          entry('person', 's7', 'l', { values: { role: 'learner', givenName: 'Not', familyName: 'Enrolled' } }),
        ]),
      );
      assert.deepEqual(
        [...(await run_('t', tx => tx.roster.cardNames(TN, 'cl_sso0001')))],
        [['k', { givenName: 'Kora', familyName: 'Lin' }]],
      );
      assert.equal((await run_('o', tx => tx.roster.cardNames(TN, 'cl_sso0001'))).size, 1);
      assert.equal((await run_('u', tx => tx.roster.cardNames(TN, 'cl_sso0001'))).size, 0, 'a teacher of another class reads none');
      assert.equal((await run_('k', tx => tx.roster.cardNames(TN, 'cl_sso0001'))).size, 0, 'a learner reads none');
      const ended = (id: string, by: string) => ({ changeId: id, reasonSealed: 'fe1.k1.sealed-reason', changedBy: by });
      assert.equal(await run_('t', tx => tx.roster.endEnrolment(TN, 'en_roster01', T0 + 1, ended('ec_roster01', 't'))), false);
      assert.equal(await run_('o', tx => tx.roster.endEnrolment(TN, 'en_roster01', T0 + 1, ended('ec_roster02', 'o'))), true);
      assert.equal(
        await run_('o', tx => tx.roster.endEnrolment(TN, 'en_roster01', T0 + 2, ended('ec_roster03', 'o'))),
        false,
        'ended already',
      );
      // S1-ENR: the end keeps its line of history (withdraw, from the state it was in, the sealed reason), once
      const history = await run_('o', tx => tx.enrolment.changes(TN, 'k'));
      assert.deepEqual(
        history.map(c => [c.id, c.enrolmentId, c.action, c.fromState, c.toState, c.fromClassId, c.reasonSealed, c.changedBy, c.changedAt]),
        [['ec_roster02', 'en_roster01', 'withdraw', 'active', 'withdrawn', 'cl_sso0001', 'fe1.k1.sealed-reason', 'o', T0 + 1]],
      );
      assert.ok(!(await run_('o', tx => tx.classroom.members('cl_sso0001'))).some(x => x.id === 'en_roster01'), 'no longer in the class');
      assert.equal(await run_('o', tx => tx.roster.activateMembership(TN, 'k', ['learner'], T0 + 3)), false, 'not ended');
      await run_('o', tx => tx.tenancy.endMembership(TN, 'k', T0 + 4));
      assert.equal(await run_('t', tx => tx.roster.activateMembership(TN, 'k', ['learner'], T0 + 5)), false);
      assert.equal(await run_('o', tx => tx.roster.activateMembership(TN, 'k', ['learner'], T0 + 5)), true);
      assert.equal((await run_('o', tx => tx.tenancy.member(TN, 'k')))?.status, 'active');
    });
  });
}
