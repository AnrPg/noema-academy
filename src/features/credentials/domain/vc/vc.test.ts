import assert from 'node:assert/strict';
import { test } from 'node:test';
import { webcrypto } from 'node:crypto';
import { base58btc, base64url, ed25519Multikey, fromBase58btc, fromBase64url, fromEd25519Multikey, jcs, utf8 } from './encoding.ts';
import { hashData, initials, jwtParts, openBadge, proofConfig, sameName, statusBits, urnUuid, withProof } from './credential.ts';
import { qrEncode } from './qr.ts';
import { DEVELOPING_BP, verdict, weigh } from './criteria.ts';
import { certificateDocument, credentialIdInPdf } from './certificate.ts';
import { CERTIFICATE_WORDS, type Achievement } from '../../../../contracts/credentials.ts';

const hex = (b: Uint8Array): string => Buffer.from(b).toString('hex');

test('JCS (RFC 8785): sorted keys, no white space, ECMAScript numbers and strings', () => {
  assert.equal(
    jcs({ b: 1, a: [true, null, 'x\u0001"'], c: { z: 1e21, y: 0.000001 } }),
    '{"a":[true,null,"x\\u0001\\""],"b":1,"c":{"y":0.000001,"z":1e+21}}',
  );
  assert.equal(jcs({ '\u20ac': 1, '\r': 2, '1': 3 }), '{"\\r":2,"1":3,"€":1}');
  assert.throws(() => jcs(Number.NaN));
});

test('base58-btc, base64url and Multikey round trips', () => {
  for (const b of [new Uint8Array([0, 0, 1, 2, 255]), new Uint8Array(0), utf8('hello world')]) {
    assert.deepEqual(fromBase58btc(base58btc(b)), b);
    assert.deepEqual(fromBase64url(base64url(b)), b);
    assert.equal(base64url(b), Buffer.from(b).toString('base64url'));
  }
  assert.equal(base58btc(utf8('hello world')), 'StV1DL6CwTryKyV');
  const raw = new Uint8Array(32).fill(7);
  assert.ok(ed25519Multikey(raw).startsWith('z6Mk'));
  assert.deepEqual(fromEd25519Multikey(ed25519Multikey(raw)), raw);
  assert.equal(fromEd25519Multikey('zabc'), null);
});

test('eddsa-jcs-2022: the test vector of Data Integrity EdDSA Cryptosuites v1.0 §B.3, signature byte for byte', async () => {
  const doc = {
    '@context': ['https://www.w3.org/ns/credentials/v2', 'https://www.w3.org/ns/credentials/examples/v2'],
    id: 'urn:uuid:58172aac-d8ba-11ed-83dd-0b3aef56cc33',
    type: ['VerifiableCredential', 'AlumniCredential'],
    name: 'Alumni Credential',
    description: 'A minimum viable example of an Alumni Credential.',
    issuer: 'https://vc.example/issuers/5678',
    validFrom: '2023-01-01T00:00:00Z',
    credentialSubject: { id: 'did:example:abcdefgh', alumniOf: 'The School of Examples' },
  };
  const vm = 'did:key:z6MkrJVnaZkeFzdQyMZu1cgjg7k1pZZ6pvBQ7XJPt4swbTQ2#z6MkrJVnaZkeFzdQyMZu1cgjg7k1pZZ6pvBQ7XJPt4swbTQ2';
  const config = proofConfig(doc, { verificationMethod: vm, created: Date.parse('2023-02-24T23:36:38Z') });
  const data = hashData(doc, config);
  assert.equal(
    hex(data),
    '66ab154f5c2890a140cb8388a22a160454f80575f6eae09e5a097cabe539a1db59b7cb6251b8991add1ce0bc83107e3db9dbbab5bd2c28f687db1a03abc92f19',
  );
  const secret = fromBase58btc('3u2en7t5LR2WtQH5PfFqMqwVHBeXouLzo6haApm8XHqvjxq');
  assert.ok(secret && secret[0] === 0x80 && secret[1] === 0x26);
  const pkcs8 = new Uint8Array([...Buffer.from('302e020100300506032b657004220420', 'hex'), ...secret.slice(2)]);
  const key = await webcrypto.subtle.importKey('pkcs8', pkcs8, { name: 'Ed25519' }, false, ['sign']);
  const sig = new Uint8Array(await webcrypto.subtle.sign({ name: 'Ed25519' }, key, data));
  const signed = withProof(doc, config, sig) as { proof: { proofValue: string } };
  assert.equal(signed.proof.proofValue, 'z2HnFSSPPBzR36zdDgK8PbEHeXbR56YF24jwMpt3R1eHXQzJDMWS93FCzpvJpwTWd3GAVFuUfjoJdcnTMuVor51aX');
});

const ach: Achievement = {
  name: 'Databases fundamentals',
  description: 'Designs a normalised schema and writes SQL.',
  criteria: 'Mastered the four outcomes.',
  type: 'MicroCredential',
  ects: 5,
  eqfLevel: 6,
  outcomes: [{ id: 'lo_sql0001', code: 'DB1', text: 'Write and index SQL queries' }],
  microId: 'mc_db000001',
  courseId: null,
  programmeId: null,
};

interface Badge {
  '@context': string[];
  type: string[];
  id: string;
  validFrom: string;
  issuer: { id: string };
  credentialSubject: { id: string; achievement: { creditsAvailable: number } };
  credentialStatus: { statusListIndex: string; type: string };
}

test('an OpenBadgeCredential: OB 3.0 and VC 2.0 shape, the status entry, the VC-JWT claims of OB 3.0 §8.2.4', () => {
  const vc = openBadge({
    id: 'cr_abcdefghijklmnop',
    issuer: { id: 'https://api.test/cred/v1/issuers/tn_abc123', name: 'Westbay University' },
    holderId: null,
    holderName: 'Anna Papadopoulou',
    achievement: ach,
    achievementId: 'https://api.test/cred/v1/issuers/tn_abc123/achievements/mc_db000001',
    language: 'en',
    validFrom: Date.UTC(2027, 2, 1),
    validUntil: Date.UTC(2032, 2, 1),
    status: { listUrl: 'https://api.test/cred/v1/status/tn_abc123/1', index: 4242 },
  }) as unknown as Badge;
  assert.deepEqual(vc['@context'], ['https://www.w3.org/ns/credentials/v2', 'https://purl.imsglobal.org/spec/ob/v3p0/context-3.0.3.json']);
  assert.deepEqual(vc.type, ['VerifiableCredential', 'OpenBadgeCredential']);
  assert.match(vc.id, /^urn:uuid:[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.equal(vc.validFrom, '2027-03-01T00:00:00Z');
  assert.equal(vc.credentialSubject.achievement.creditsAvailable, 5);
  assert.equal(vc.credentialStatus.statusListIndex, '4242');
  assert.equal(vc.credentialStatus.type, 'BitstringStatusListEntry');
  const { header, payload, signingInput } = jwtParts(
    vc as unknown as Record<string, unknown>,
    'https://api.test/cred/v1/issuers/tn_abc123#k1-jwk',
  );
  assert.deepEqual(header, { alg: 'EdDSA', kid: 'https://api.test/cred/v1/issuers/tn_abc123#k1-jwk', typ: 'JWT' });
  assert.equal(payload['iss'], vc.issuer.id);
  assert.equal(payload['jti'], vc.id);
  assert.equal(payload['sub'], vc.credentialSubject.id);
  assert.equal(payload['nbf'], Date.UTC(2027, 2, 1) / 1000);
  assert.equal(payload['exp'], Date.UTC(2032, 2, 1) / 1000);
  assert.equal(signingInput.split('.').length, 2);
  assert.equal(urnUuid('x'), urnUuid('x'));
  assert.notEqual(urnUuid('x'), urnUuid('y'));
});

test('the status list: index 0 is the left-most bit; 16 KiB', () => {
  const b = statusBits([0, 9, 131071, 131072, -1]);
  assert.equal(b.length, 16384);
  assert.equal(b[0], 0x80);
  assert.equal(b[1], 0x40);
  assert.equal(b[16383], 0x01);
});

test('the QR code: versions grow with the text; finder patterns; the same text gives the same modules', () => {
  const a = qrEncode('https://noema-academy.com/#/check/cr_AbCdEfGhIjKlMnOpQrStUv', 'M');
  if (!a) throw new Error('no QR');
  assert.equal(a.size, a.version * 4 + 17);
  assert.equal(a.version, 4);
  const finder = [1, 1, 1, 1, 1, 1, 1].map(Boolean);
  assert.deepEqual(a.modules.at(0)?.slice(0, 7), finder);
  assert.deepEqual(a.modules.at(-1)?.slice(0, 7), finder);
  assert.deepEqual(a.modules.at(0)?.slice(a.size - 7), finder);
  assert.deepEqual(qrEncode('https://noema-academy.com/#/check/cr_AbCdEfGhIjKlMnOpQrStUv', 'M'), a);
  assert.equal(qrEncode('x'.repeat(300), 'H'), null);
  assert.equal(qrEncode('y'.repeat(200), 'L')?.version, 9);
});

test('criteria: the best evidence counts; developing from half the points; a course with a minimum grade', () => {
  const results = weigh(
    [
      { kind: 'outcome', outcomeId: 'lo_a', min: 'mastered' },
      { kind: 'outcome', outcomeId: 'lo_b', min: 'developing' },
      { kind: 'course', courseId: 'co_x', minGrade: '7', scale: 'gr10' },
      { kind: 'outcome', outcomeId: 'lo_c', min: 'developing' },
    ],
    {
      outcomes: {
        lo_a: { gradebook: [{ classId: 'c1', entries: 2, mean: 7000, mastery: 8500 }], exams: [{ examId: 'ex1', state: 'mastered' }] },
        lo_b: { gradebook: [{ classId: 'c1', entries: 1, mean: DEVELOPING_BP, mastery: 8500 }], exams: [] },
      },
      courses: { co_x: { completed: true, score: 6500, grade: '6.5', scale: 'gr10' } },
    },
    () => 7000,
  );
  assert.deepEqual(
    results.map(r => [r.met, r.state]),
    [
      [true, 'mastered'],
      [true, 'developing'],
      [false, 'developing'],
      [false, 'no_evidence'],
    ],
  );
  assert.deepEqual(verdict(results), { met: false, nearly: false, metCount: 2 });
  assert.deepEqual(verdict(results.slice(0, 3)), { met: false, nearly: true, metCount: 2 });
});

test('the certificate: one page, a QR code, the same document twice; the code read back from the PDF dictionary', () => {
  const words = Object.fromEntries(CERTIFICATE_WORDS.map(w => [w, w.toUpperCase()])) as Record<(typeof CERTIFICATE_WORDS)[number], string>;
  const facts = {
    id: 'cr_abcdefghijklmnop',
    kind: 'micro' as const,
    institution: 'Westbay University',
    holderName: 'Anna Papadopoulou',
    achievement: ach,
    language: 'en',
    issuedOn: '2027-03-01',
    validUntil: null,
    words,
    kid: 'k1',
    signature: 'x'.repeat(86),
    checkUrl: 'https://noema.test/#/check/cr_abcdefghijklmnop',
    preview: false,
  };
  const doc = certificateDocument(facts);
  assert.equal(doc.pages.length, 1);
  assert.ok((doc.pages[0] ?? []).filter(i => i.kind === 'box').length > 100);
  assert.deepEqual(certificateDocument(facts), doc);
  assert.equal(doc.meta['NoemaCredential'], 'cr_abcdefghijklmnop');
  const utf16 = Buffer.concat([Buffer.from([0xfe, 0xff]), Buffer.from('cr_abcdefghijklmnop', 'utf16le').swap16()]);
  assert.equal(credentialIdInPdf(new Uint8Array(Buffer.from(`<< /NoemaCredential <${utf16.toString('hex')}> >>`))), 'cr_abcdefghijklmnop');
  assert.equal(credentialIdInPdf(utf8('nothing')), null);
});

test('review S1-17: a PDF whose code is a huge hex string is unreadable, not a crash', () => {
  // about 600 KB: the byte-order mark, then 'A' (0041) over and over
  const huge = `<< /NoemaCredential <FEFF${'0041'.repeat(150_000)}> >>`;
  assert.equal(credentialIdInPdf(new Uint8Array(Buffer.from(huge))), null);
  // the longest code (cr_ and 64 characters) is still read
  const id = `cr_${'a'.repeat(64)}`;
  const utf16 = Buffer.concat([Buffer.from([0xfe, 0xff]), Buffer.from(id, 'utf16le').swap16()]);
  assert.equal(credentialIdInPdf(new Uint8Array(Buffer.from(`/NoemaCredential <${utf16.toString('hex')}>`))), id);
});

test('the public page: initials only; a name given is compared, accents and case aside', () => {
  assert.equal(initials('Anna  Papadopoulou'), 'A. P.');
  assert.equal(initials('Ελένη Νικολάου'), 'Ε. Ν.');
  assert.ok(sameName('Ελένη Νικολάου', 'ελενη  νικολαου'));
  assert.ok(!sameName('Anna P', 'Anna Papadopoulou'));
  assert.ok(!sameName('', ''));
});
