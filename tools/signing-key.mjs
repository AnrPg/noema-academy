#!/usr/bin/env node
/* noema-academy — a new key that signs transcripts (docs/adr/099), as NOEMA_SIGNING_KEYS takes it: `scope:kid:base64` of a
   PKCS #8 Ed25519 key; scope `*` (every institution) or a tenant's id (its own key, which signs before `*`).
   Usage: node tools/signing-key.mjs [scope] [kid] — prints the entry on stdout (put it in the secret, never in the repo).
   Rotation: add the new entry before the old one (the first of a scope signs); keep the old one while transcripts it
   signed are checked (every key in the ring verifies). */
import { generateKeyPairSync, randomBytes } from 'node:crypto';

const scope = process.argv[2] ?? '*';
const kid = process.argv[3] ?? `sig-${new Date().toISOString().slice(0, 10)}-${randomBytes(3).toString('hex')}`;
if (!/^(\*|tn_[A-Za-z0-9_-]{6,64})$/.test(scope) || !/^[A-Za-z0-9_-]{1,64}$/.test(kid)) {
  process.stderr.write('a scope is * or a tenant id (tn_…); a kid is 1–64 letters, digits, - or _\n');
  process.exit(2);
}
const { privateKey } = generateKeyPairSync('ed25519');
process.stdout.write(`${scope}:${kid}:${privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64')}\n`);
