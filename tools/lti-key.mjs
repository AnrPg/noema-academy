#!/usr/bin/env node
/* noema-academy — a new key of the LTI tool (docs/adr/092), as NOEMA_LTI_KEYS takes it: `kid:base64` of a PKCS #8 RSA key
   of 2048 bits. Usage: node tools/lti-key.mjs [kid] — prints the entry on stdout (put it in the secret, never in the repo).
   Rotation: add the new entry second (it is published at /lti/v1/jwks), wait until the platforms have read the JWKS again
   (they keep it at most a day), then move it first (it signs) and drop the old one later. */
import { generateKeyPairSync, randomBytes } from 'node:crypto';

const kid = process.argv[2] ?? `lti-${new Date().toISOString().slice(0, 10)}-${randomBytes(3).toString('hex')}`;
if (!/^[A-Za-z0-9_-]{1,64}$/.test(kid)) {
  process.stderr.write('a kid is 1–64 letters, digits, - or _\n');
  process.exit(2);
}
const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048, publicExponent: 0x10001 });
process.stdout.write(`${kid}:${privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64')}\n`);
