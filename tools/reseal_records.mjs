#!/usr/bin/env node
/* noema-academy — rotation of the records' key ring (NOEMA_RECORD_KEYS; phase-4 review S1-18). Counts the values each key
   id seals (student records, accommodations, individual plans, guardians' contacts, applications and their decisions,
   reasons of enrolment changes, exam accommodations) and seals again, with the ring's first key, every value another key
   sealed. A key leaves the ring once its count is 0.

   Usage (as the database's owner: every tenant's rows):
     NOEMA_RECORD_KEYS=new:…,old:… NOEMA_RESEAL_DATABASE_URL=postgres://owner@… \
       node --experimental-strip-types tools/reseal_records.mjs            the counts per key id, and what would change
       node --experimental-strip-types tools/reseal_records.mjs --apply    seal again, then the counts
   Exit 1 when a value no key of the ring opens is left. */
import { pgClient } from '../src/adapters/postgres/client.ts';
import { aesGcmCipher, parseKeyRing } from '../src/adapters/crypto/aes-gcm-cipher.ts';
import { resealRecords, sealedKeyCounts } from '../src/adapters/postgres/record-reseal.ts';

const url = process.env.NOEMA_RESEAL_DATABASE_URL;
const ring = process.env.NOEMA_RECORD_KEYS;
if (!url || !ring) {
  process.stderr.write('NOEMA_RESEAL_DATABASE_URL (the database owner) and NOEMA_RECORD_KEYS are needed\n');
  process.exit(2);
}
const apply = process.argv.includes('--apply');
const sql = pgClient(url, { max: 2, application: 'noema-reseal' });
try {
  const cipher = aesGcmCipher(parseKeyRing(ring));
  const before = await sealedKeyCounts(sql);
  const outcome = await resealRecords(sql, cipher, { dryRun: !apply });
  const after = apply ? await sealedKeyCounts(sql) : before;
  process.stdout.write(`${JSON.stringify({ sealingKey: cipher.keyId, applied: apply, before: before.total, outcome, after: after.total, byColumn: after.byColumn }, null, 2)}\n`);
  process.exitCode = outcome.unreadable ? 1 : 0;
} finally {
  await sql.end();
}
