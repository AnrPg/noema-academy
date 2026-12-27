/// <reference types="node" />
/**
 * Phase-3 review S1-01 on a real PostgreSQL: calls that read the pedagogy catalogue and a tenant's plans never hold one
 * connection of the pool while they wait for another, so more such calls at a time than the pool has connections all
 * finish (a catalogue transaction opened inside the tenancy one starved the pool and hung the API). Runs when
 * NOEMA_TEST_DATABASE_URL names a database with cloud/sql/institutions (tests/rls_isolation.py starts one and runs this
 * file); skipped otherwise.
 */
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { after, test } from 'node:test';
import { pgClient } from '../adapters/postgres/client.ts';
import { pgTenancyTx } from '../adapters/postgres/tenancy.ts';
import { pgPedagogyTx } from '../adapters/postgres/pedagogy.ts';
import { defaultRegistry } from '../contracts/operations/index.ts';
import { createOperationBus } from '../features/platform/application/operation-bus.ts';
import { handleTenancyOperations } from '../features/org/application/tenancy.ts';
import { catalogReader, handlePedagogyOperations } from '../features/pedagogy/application/catalog.ts';
import { handleLessonPlanOperations } from '../features/planning/application/lesson.ts';
import { handlePolicyOperations } from '../features/planning/application/policy/policy.ts';
import { PERSON_SCOPES } from '../contracts/scopes.ts';

const url = process.env['NOEMA_TEST_DATABASE_URL'];
if (!url) {
  test('the pool under concurrent catalogue reads: postgres (skipped: no NOEMA_TEST_DATABASE_URL)', { skip: true }, () => undefined);
} else {
  const POOL = 2;
  const db = pgClient(url, { application: 'noema-test-pool', max: POOL });
  after(() => db.end());
  const emptied = async (): Promise<void> => {
    const admin = pgClient(process.env['NOEMA_TEST_ADMIN_URL'] ?? url, { application: 'noema-test-admin' });
    await admin.query(
      'truncate inst.pedagogy_corrections, inst.pedagogy_releases, inst.pedagogy_policies, inst.pedagogy_bindings, inst.lesson_plans, inst.audit_log, inst.oversight_items, inst.memberships, inst.tenants, inst.outbox cascade',
    );
    await admin.end();
  };

  test('more catalogue-reading calls at a time than the pool has connections all finish (S1-01)', async () => {
    await emptied();
    let n = 0;
    const newId = (): string => `pool${String(++n).padStart(8, '0')}`;
    const now = Date.now;
    const transact = pgTenancyTx(db);
    const pedagogy = pgPedagogyTx(db);
    const reader = catalogReader();
    const bus = createOperationBus({ registry: defaultRegistry(), clock: { now }, newId });
    handleTenancyOperations(bus, { transact, now, newId });
    handlePedagogyOperations(bus, { transact: pedagogy, now, newId }, reader);
    handleLessonPlanOperations(bus, { transact, catalog: pedagogy, reader, now, newId });
    handlePolicyOperations(bus, { transact, catalog: pedagogy, reader, now, newId });
    const as = (id: string) => ({ principal: { id, kind: 'teacher' as const, scopes: PERSON_SCOPES } });

    const dir = new URL('../../library/pedagogy/', import.meta.url);
    const newest = readdirSync(dir)
      .filter(f => /^\d+\.\d+\.\d+\.json$/.test(f))
      .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
      .pop();
    assert.ok(newest);
    const release: unknown = JSON.parse(readFileSync(new URL(newest, dir), 'utf8'));
    const imported = await bus.call('pedagogy.import_release', { release }, { principal: { id: 'svc', kind: 'service', scopes: ['*'] } });
    assert.ok(imported.ok, JSON.stringify(imported.ok ? null : imported.error));
    const tenant = await bus.call<{ id: string }>('org.create_tenant', { kind: 'tutor', name: 'Pool', country: 'GR' }, as('o'));
    assert.ok(tenant.ok);
    const tenantId = tenant.value.data.id;
    const plan = await bus.call<{ id: string }>('plan.create_lesson_plan', { tenantId, title: 'Pool', minutes: 30 }, as('o'));
    assert.ok(plan.ok, JSON.stringify(plan.ok ? null : plan.error));
    const planId = plan.value.data.id;

    const calls = Array.from({ length: POOL * 4 }, (_, k) =>
      k % 2 === 0
        ? bus.call('plan.check_lesson_plan', { tenantId, planId }, as('o'))
        : bus.call('pedagogy.list_bindings', { tenantId }, as('o')),
    );
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stuck = new Promise<'stuck'>(resolve => {
      timer = setTimeout(() => {
        resolve('stuck');
      }, 15_000);
    });
    const done = await Promise.race([Promise.all(calls), stuck]);
    clearTimeout(timer);
    assert.notEqual(done, 'stuck', `${String(calls.length)} calls over a pool of ${String(POOL)} connections never finished`);
    if (done !== 'stuck') for (const r of done) assert.ok(r.ok, JSON.stringify(r.ok ? null : r.error));
    await emptied();
  });
}
