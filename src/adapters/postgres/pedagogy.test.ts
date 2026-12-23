/// <reference types="node" />
/**
 * The PedagogyCatalogStore contract on a real PostgreSQL, as the API's own role (noema_app). Runs when
 * NOEMA_TEST_DATABASE_URL names a database that has cloud/sql/institutions/027_pedagogy.sql (tests/rls_isolation.py
 * starts one and runs this file); skipped otherwise.
 */
import { after, test } from 'node:test';
import { pgClient } from './client.ts';
import { pgPedagogyTx } from './pedagogy.ts';
import { pedagogyContract } from '../../ports/contract/pedagogy.contract.ts';

const url = process.env['NOEMA_TEST_DATABASE_URL'];
if (!url) {
  test('PedagogyCatalogStore contract: postgres (skipped: no NOEMA_TEST_DATABASE_URL)', { skip: true }, () => undefined);
} else {
  const db = pgClient(url, { application: 'noema-test' });
  after(() => db.end());
  // releases never change, so each test starts from empty tables made by the database's owner (the trigger is bypassed
  // by truncate, which the API's role may not run)
  const fresh = async () => {
    const admin = pgClient(process.env['NOEMA_TEST_ADMIN_URL'] ?? url, { application: 'noema-test-admin' });
    await admin.query('truncate inst.pedagogy_corrections, inst.pedagogy_releases, inst.outbox cascade');
    await admin.end();
    return pgPedagogyTx(db);
  };
  pedagogyContract('postgres', fresh);
}
