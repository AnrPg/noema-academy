/// <reference types="node" />
/**
 * The rotation of the records' key ring on a real PostgreSQL (phase-4 review S1-18), as the database's owner: the counts
 * per key id, a dry run that changes nothing, the values another key sealed sealed again with the first, a value no key
 * opens left and counted. Runs when NOEMA_TEST_ADMIN_URL (or NOEMA_TEST_DATABASE_URL) names a database with
 * cloud/sql/institutions (tests/rls_isolation.py starts one and runs this file); skipped otherwise.
 */
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { pgClient } from './client.ts';
import { aesGcmCipher } from '../crypto/aes-gcm-cipher.ts';
import { recordContext } from '../../contracts/enrolment.ts';
import { resealRecords, sealedKeyCounts } from './record-reseal.ts';

const url = process.env['NOEMA_TEST_ADMIN_URL'] ?? process.env['NOEMA_TEST_DATABASE_URL'];
if (!url) {
  test('the records’ key ring is rotated: postgres (skipped: no NOEMA_TEST_ADMIN_URL)', { skip: true }, () => undefined);
} else {
  const sql = pgClient(url, { application: 'noema-test-reseal' });
  after(() => sql.end());
  const key = (id: string, fill: number) => ({ id, bytes: new Uint8Array(32).fill(fill) });
  const oldRing = aesGcmCipher([key('old', 1)]);
  const lost = aesGcmCipher([key('lost', 9)]);
  const newRing = aesGcmCipher([key('new', 2), key('old', 1)]);
  const onlyNew = aesGcmCipher([key('new', 2)]);
  const TN = 'tn_reseal01';

  test('the records’ key ring is rotated: counts per key id, a dry run, sealed again with the first key (S1-18)', async () => {
    await sql.query(`delete from inst.tenants where id = $1`, [TN]);
    await sql.query(
      `insert into inst.tenants (id, kind, name, country, max_members, structure, created_by) values ($1, 'school', 'R', 'GR', 100, 'single', 'o')`,
      [TN],
    );
    const before = (await sealedKeyCounts(sql)).total;
    const record = async (table: string, person: string, part: string, cipher = oldRing) =>
      sql.query(
        `insert into inst.${table} (tenant_id, person_id, ${table === 'student_records' ? 'details_sealed' : 'sealed'}, updated_by, updated_at) values ($1, $2, $3, 'o', 1)`,
        [TN, person, await cipher.seal(JSON.stringify({ part, person }), recordContext(TN, person, part))],
      );
    await record('student_records', 'p1', 'details');
    await record('student_records', 'p2', 'details');
    await record('accommodations', 'p1', 'accommodations');
    await record('individual_plans', 'p3', 'plan', lost);
    await sql.query(
      `insert into inst.guardian_links (id, tenant_id, learner_id, relationship, contact_sealed, linked_by, linked_at) values ('gl_reseal01', $1, 'p1', 'parent', $2, 'o', 1)`,
      [TN, await oldRing.seal('{"phone":"1"}', recordContext(TN, 'gl_reseal01', 'contact'))],
    );
    const counted = (await sealedKeyCounts(sql)).total;
    assert.equal((counted['old'] ?? 0) - (before['old'] ?? 0), 4);
    assert.equal((counted['lost'] ?? 0) - (before['lost'] ?? 0), 1);

    const dry = await resealRecords(sql, newRing, { dryRun: true, batch: 2 });
    assert.ok(dry.resealed >= 4 && dry.unreadable >= 1, JSON.stringify(dry));
    assert.deepEqual((await sealedKeyCounts(sql)).total, counted, 'a dry run changes nothing');

    const done = await resealRecords(sql, newRing, { batch: 2 });
    assert.ok(done.resealed >= 4 && done.unreadable >= 1 && done.moved === 0, JSON.stringify(done));
    const now = (await sealedKeyCounts(sql)).total;
    assert.equal(now['old'] ?? 0, 0, 'nothing is sealed with the old key any more: it may leave the ring');
    assert.equal((now['new'] ?? 0) - (before['new'] ?? 0), 4);
    assert.equal((now['lost'] ?? 0) - (before['lost'] ?? 0), 1, 'a value no key opens is left as it is');
    const [p1] = await sql.query<{ v: string }>(
      `select details_sealed as v from inst.student_records where tenant_id = $1 and person_id = 'p1'`,
      [TN],
    );
    assert.deepEqual(JSON.parse(await onlyNew.open(p1?.v ?? '', recordContext(TN, 'p1', 'details'))), { part: 'details', person: 'p1' });
    const [g] = await sql.query<{ v: string }>(`select contact_sealed as v from inst.guardian_links where id = 'gl_reseal01'`);
    assert.equal(await onlyNew.open(g?.v ?? '', recordContext(TN, 'gl_reseal01', 'contact')), '{"phone":"1"}', 'each with its own context');
    await sql.query(`delete from inst.tenants where id = $1`, [TN]);
  });
}
