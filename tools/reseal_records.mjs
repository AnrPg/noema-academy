#!/usr/bin/env node
/* noema-academy — rotation of the records' key ring (NOEMA_RECORD_KEYS; phase-4 review S1-18). Counts the values each key
   id seals (student records, accommodations, individual plans, guardians' contacts, applications and their decisions,
   reasons of enrolment changes, exam accommodations) and seals again, with the ring's first key, every value another key
   sealed. A key leaves the ring once its count is 0.

   Usage (as the database's owner: every tenant's rows):
     NOEMA_RECORD_KEYS=new:…,old:… NOEMA_RESEAL_DATABASE_URL=postgres://owner@… \
       node --experimental-strip-types tools/reseal_records.mjs            the counts per key id, and what would change
       node --experimental-strip-types tools/reseal_records.mjs --apply    seal again, then the counts
   Exit 1 when a value no key of the ring opens is left.
   The secrets' key ring (NOEMA_SECRETS_KEY; phase-4 review S1-R2-09) is rotated the same way, when it is given: roster
   sources' secrets, OIDC client secrets, LRS credentials and pseudonym keys (sealed again unchanged, so the pseudonyms
   stay). Either ring, or both, may be given:
     NOEMA_SECRETS_KEY=s2:…,v1:… NOEMA_RESEAL_DATABASE_URL=postgres://owner@… node --experimental-strip-types tools/reseal_records.mjs [--apply] */
import { pgClient } from '../src/adapters/postgres/client.ts';
import { aesGcmCipher, parseKeyRing } from '../src/adapters/crypto/aes-gcm-cipher.ts';
import { secretBoxFrom } from '../src/adapters/crypto/secret-box.ts';
import { resealRecords, resealSecrets, sealedKeyCounts, secretKeyCounts } from '../src/adapters/postgres/record-reseal.ts';

const url = process.env.NOEMA_RESEAL_DATABASE_URL;
const ring = process.env.NOEMA_RECORD_KEYS;
const secretsRing = process.env.NOEMA_SECRETS_KEY;
if (!url || (!ring && !secretsRing)) {
  process.stderr.write('NOEMA_RESEAL_DATABASE_URL (the database owner) and NOEMA_RECORD_KEYS or NOEMA_SECRETS_KEY are needed\n');
  process.exit(2);
}
const box = secretsRing ? secretBoxFrom(secretsRing) : null;
if (secretsRing && !box) {
  process.stderr.write('NOEMA_SECRETS_KEY: one key (base64 of 32 bytes) or id:base64,… is needed\n');
  process.exit(2);
}
const apply = process.argv.includes('--apply');
const sql = pgClient(url, { max: 2, application: 'noema-reseal' });
try {
  const report = { applied: apply };
  let unreadable = 0;
  if (ring) {
    const cipher = aesGcmCipher(parseKeyRing(ring));
    const before = await sealedKeyCounts(sql);
    const outcome = await resealRecords(sql, cipher, { dryRun: !apply });
    const after = apply ? await sealedKeyCounts(sql) : before;
    report.records = { sealingKey: cipher.keyId, before: before.total, outcome, after: after.total, byColumn: after.byColumn };
    unreadable += outcome.unreadable;
  }
  if (box) {
    const before = await secretKeyCounts(sql);
    const outcome = await resealSecrets(sql, box, { dryRun: !apply });
    const after = apply ? await secretKeyCounts(sql) : before;
    report.secrets = { sealingKey: box.keyId, before: before.total, outcome, after: after.total, byColumn: after.byColumn };
    unreadable += outcome.unreadable;
  }
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  process.exitCode = unreadable ? 1 : 0;
} finally {
  await sql.end();
}
