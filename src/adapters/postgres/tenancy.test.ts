/// <reference types="node" />
/**
 * The TenancyStore contract on a real PostgreSQL, as the API's own role (noema_app), so row-level security applies.
 * Runs when NOEMA_TEST_DATABASE_URL names a database that has cloud/sql/institutions/002_tenancy.sql (tests/rls_isolation.py
 * starts one and runs this file); skipped otherwise.
 */
import { after, test } from 'node:test';
import { pgClient } from './client.ts';
import { pgTenancyTx } from './tenancy.ts';
import { tenancyContract } from '../../ports/contract/tenancy.contract.ts';

const url = process.env['NOEMA_TEST_DATABASE_URL'];
if (!url) {
  test('TenancyStore contract: postgres (skipped: no NOEMA_TEST_DATABASE_URL)', { skip: true }, () => undefined);
} else {
  const db = pgClient(url, { application: 'noema-test' });
  after(() => db.end());
  // each test starts from empty tables (emptied by the database's owner: the API's role may not)
  tenancyContract('postgres', async () => {
    const admin = pgClient(process.env['NOEMA_TEST_ADMIN_URL'] ?? url, { application: 'noema-test-admin' });
    await admin.query('truncate inst.person_state, inst.memberships, inst.tenants, inst.outbox');
    await admin.end();
    return pgTenancyTx(db);
  });
}
