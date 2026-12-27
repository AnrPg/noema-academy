#!/usr/bin/env node
// Gate of plan C1-CRED (docs/adr/104, docs/adr/105): certificates, Open Badges 3.0 verifiable credentials, micro-
// credentials, wallet offers over OID4VCI 1.0, revocation with a Bitstring Status List and the public check — over the
// operation bus and the public endpoints, in memory. Every credential is checked by an INDEPENDENT verifier written in
// this file from the specifications only — W3C VC Data Model 2.0, VC Data Integrity EdDSA Cryptosuites v1.0
// (eddsa-jcs-2022, RFC 8785 JCS), Bitstring Status List v1.0, RFC 7515/7519 (JWS, JWT), OID4VCI 1.0 — with node:crypto
// and node:zlib, importing none of the issuing code: a tampered credential, a wrong key, a revoked one (its status bit)
// and an expired one are refused; the pre-authorized code flow runs end to end (offer → token → nonce and proof of
// possession → credential); the public check shows the answer first and no personal data beyond initials; a revocation
// shows within five minutes (the list's validity, its ttl and its Cache-Control). Who may do what, the switch
// `credentials`, every command's event, and every refusal's words in five languages.
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');
const ROOT = path.resolve(__dirname, '..');
const src = f => import(path.join(ROOT, 'src', f));

let fails = 0,
  passes = 0;
const ok = (cond, what) => {
  if (cond) passes++;
  else {
    fails++;
    console.log('  ❌ ' + what);
  }
};

/* ── the independent verifier (from the specifications; nothing of src/) ───────────────────────────────────────── */

// RFC 8785 JSON Canonicalization Scheme: keys sorted by UTF-16 code units, ECMAScript number and string forms
const jcs = v => {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(jcs).join(',')}]`;
  return `{${Object.keys(v)
    .filter(k => v[k] !== undefined)
    .sort()
    .map(k => `${JSON.stringify(k)}:${jcs(v[k])}`)
    .join(',')}}`;
};
const sha256 = b => crypto.createHash('sha256').update(b).digest();
const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const b58decode = s => {
  let n = 0n;
  for (const c of s) {
    const i = B58.indexOf(c);
    if (i < 0) return null;
    n = n * 58n + BigInt(i);
  }
  const bytes = [];
  while (n > 0n) {
    bytes.unshift(Number(n % 256n));
    n /= 256n;
  }
  for (const c of s) {
    if (c !== '1') break;
    bytes.unshift(0);
  }
  return Buffer.from(bytes);
};
const edKey = x => crypto.createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x }, format: 'jwk' });
const b64u = b => Buffer.from(b).toString('base64url');
// a Multikey (z + base58btc of 0xed 0x01 and the 32 bytes of an Ed25519 public key) as a JWK x
const multikeyX = mk => {
  if (typeof mk !== 'string' || !mk.startsWith('z')) return null;
  const raw = b58decode(mk.slice(1));
  return raw && raw.length === 34 && raw[0] === 0xed && raw[1] === 0x01 ? b64u(raw.subarray(2)) : null;
};

/** VC Data Integrity EdDSA v1.0 §3.3 (eddsa-jcs-2022): verify a secured document against a controller document. */
function verifyDataIntegrity(doc, controller) {
  const proof = doc?.proof;
  if (!proof || proof.type !== 'DataIntegrityProof' || proof.cryptosuite !== 'eddsa-jcs-2022') return false;
  if (proof.proofPurpose !== 'assertionMethod' || typeof proof.proofValue !== 'string' || !proof.proofValue.startsWith('z')) return false;
  const vm = controller.verificationMethod?.find(m => m.id === proof.verificationMethod);
  if (!vm || vm.type !== 'Multikey' || !controller.assertionMethod?.includes(vm.id) || vm.controller !== controller.id) return false;
  const issuerId = typeof doc.issuer === 'string' ? doc.issuer : doc.issuer?.id;
  if (issuerId !== controller.id) return false;
  const { proof: _p, ...unsecured } = doc;
  const { proofValue, ...config } = proof;
  // §3.3.2: the proof options' @context must be the document's
  if (jcs(config['@context']) !== jcs(unsecured['@context'])) return false;
  const hashData = Buffer.concat([sha256(jcs(config)), sha256(jcs(unsecured))]);
  const sig = b58decode(proofValue.slice(1));
  const x = multikeyX(vm.publicKeyMultibase);
  if (!sig || sig.length !== 64 || !x) return false;
  return crypto.verify(null, hashData, edKey(x), sig);
}
/** RFC 7515 compact JWS with EdDSA (RFC 8037): verify by a JsonWebKey method of the controller document. */
function verifyJwt(compact, controller) {
  const [h, p, s] = String(compact).split('.');
  if (!h || !p || !s) return null;
  const header = JSON.parse(Buffer.from(h, 'base64url').toString('utf8'));
  if (header.alg !== 'EdDSA') return null;
  const vm = controller.verificationMethod?.find(m => m.id === header.kid);
  if (!vm || vm.type !== 'JsonWebKey' || !controller.assertionMethod?.includes(vm.id)) return null;
  const okSig = crypto.verify(null, Buffer.from(`${h}.${p}`), edKey(vm.publicKeyJwk.x), Buffer.from(s, 'base64url'));
  return okSig ? JSON.parse(Buffer.from(p, 'base64url').toString('utf8')) : null;
}
/** Bitstring Status List v1.0 §3.2: the bit of an index (0 is the left-most bit), from a verified list credential. */
function statusBit(listVc, index) {
  const enc = listVc?.credentialSubject?.encodedList;
  if (typeof enc !== 'string' || !enc.startsWith('u')) return null;
  const bits = zlib.gunzipSync(Buffer.from(enc.slice(1), 'base64url'));
  if (bits.length < 16384) return null; // at least 131,072 entries
  return (bits[index >> 3] >> (7 - (index % 8))) & 1;
}
const isoMs = s => (typeof s === 'string' ? Date.parse(s) : NaN);

// a promise that never settles would end the process quietly with 0: that is a failure
let finished = false;
process.on('exit', () => {
  if (!finished) {
    console.log('  ❌ vc_verify ended before its last check');
    process.exitCode = 1;
  }
});

(async () => {
  const { defaultRegistry } = await src('contracts/operations/index.ts');
  const { createOperationBus } = await src('features/platform/application/operation-bus.ts');
  const { handleTenancyOperations } = await src('features/org/application/tenancy.ts');
  const { handleDpaOperations } = await src('features/compliance/application/dpa.ts');
  const { handleEnrolmentLifeOperations } = await src('features/enrolment/application/life.ts');
  const { handleProgrammeOperations } = await src('features/enrolment/application/programmes.ts');
  const { handleClassroomOperations } = await src('features/classroom/application/spaces.ts');
  const { handleFeatureSwitchOperations } = await src('features/org/application/features.ts');
  const { handleSchoolOperations } = await src('features/org/application/school.ts');
  const { handleUnitRoleOperations } = await src('features/identity/application/unit-roles.ts');
  const { handleGraduationOperations } = await src('features/credentials/application/rules/rules.ts');
  const { handleCredentialOperations } = await src('features/credentials/application/vc/credentials.ts');
  const { credentialEndpoints } = await src('features/credentials/application/vc/endpoints.ts');
  const { fixedDns } = await src('adapters/dns/fixed-dns.ts');
  const { ephemeralCipher } = await src('adapters/crypto/aes-gcm-cipher.ts');
  const { memoryOutbox } = await src('adapters/memory/dispatch.ts');
  const { memoryTenancy } = await src('adapters/memory/tenancy.ts');
  const { ringSigner, ephemeralSigningKeys } = await src('adapters/signer/ed25519.ts');
  const { pdfPrinter } = await src('adapters/pdf/pdf.ts');
  const { nodeVcCrypto } = await src('adapters/vc/node-vc.ts');
  const { memoryMicroSweepDue } = await src('adapters/memory/credentials.ts');
  const { sweepDueMicros, microSweepConsumer, CRED_SWEEP_SUBSCRIBER } = await src('features/credentials/application/vc/sweep.ts');
  const { PERSON_SCOPES } = await src('contracts/scopes.ts');
  const { CRED_RULES, CERTIFICATE_WORDS } = await src('contracts/credentials.ts');
  const { FEATURE_OPERATIONS } = await src('contracts/features.ts');

  // Tuesday 2 February 2027, 09:00 UTC
  let now = Date.UTC(2027, 1, 2, 9);
  let n = 0;
  const clock = () => now;
  const newId = () => `id${String(++n).padStart(6, '0')}`;
  const outbox = memoryOutbox(clock);
  const store = memoryTenancy(outbox);
  const deps = { transact: store.transact, now: clock, newId };
  // S1-24: the first draw of a transaction code's six bytes is all 255 (the top of a byte, which biases `b % 10`)
  let biased = false;
  const random = k => {
    if (k === 6 && biased) {
      biased = false;
      return new Uint8Array(6).fill(255);
    }
    return new Uint8Array(crypto.randomBytes(k));
  };
  const cipher = ephemeralCipher();
  const registry = defaultRegistry();
  const bus = createOperationBus({ registry, clock: { now: clock }, newId: () => `op${++n}` });
  handleTenancyOperations(bus, deps);
  handleDpaOperations(bus, deps);
  handleEnrolmentLifeOperations(bus, { ...deps, random, cipher });
  handleProgrammeOperations(bus, { ...deps, cipher });
  handleClassroomOperations(bus, deps);
  handleFeatureSwitchOperations(bus, deps);
  handleSchoolOperations(bus, { ...deps, random, dns: fixedDns() });
  handleUnitRoleOperations(bus, deps);
  const signer = ringSigner(await ephemeralSigningKeys());
  const words = {};
  for (const loc of ['en', 'el', 'ru', 'de', 'fr'])
    words[loc] = JSON.parse(fs.readFileSync(path.join(ROOT, 'i18n/inst-cred', loc === 'en' ? 'en.arb' : `drafts/${loc}.arb`), 'utf8'));
  const apiBase = 'https://api.noema.test';
  const checkBase = 'https://noema.test/#/check/';
  const vc = nodeVcCrypto();
  const printer = pdfPrinter();
  handleGraduationOperations(bus, { ...deps, signer, printer, words, checkBase, apiBase });
  handleCredentialOperations(bus, { ...deps, random, signer, printer, vc, words, apiBase, checkBase });
  const endpoints = credentialEndpoints({ transact: store.transact, now: clock, random, signer, vc, apiBase });
  const http = async (method, url, { body, headers } = {}) => {
    const res = await endpoints(new Request(url, { method, headers, body }));
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {}
    return { status: res.status, headers: res.headers, json, text };
  };

  const ANON = { id: 'anonymous', kind: 'learner', scopes: [] };
  const who = id => ({
    principal: id === 'anonymous' ? ANON : { id, kind: 'person', scopes: PERSON_SCOPES },
    correlationId: `c-${id}-${++n}`,
  });
  const call = (op, input, asker) => bus.call(op, input, who(asker));
  const code = r => (r.ok ? 'ok' : r.error.code);
  const why = r => (r.ok ? 'ok' : (r.error.params?.rule ?? r.error.params?.reason ?? r.error.code));
  const commands = new Set(
    registry
      .list()
      .filter(d => d.kind === 'command')
      .map(d => d.name),
  );
  const emitted = new Map();
  const run = async (op, input, asker) => {
    const r = await call(op, input, asker);
    if (r.ok && commands.has(op) && r.value.receipt.events.length) emitted.set(op, (emitted.get(op) ?? 0) + r.value.receipt.events.length);
    return r;
  };
  const data = r => (r.ok ? r.value.data : null);

  /* a college: owner o; s in the office; t teaches; l and m study; g is l's guardian; p is a stranger */
  const tenantId = 'tn_cred0001';
  await store.transact('o', tx =>
    tx.tenancy.createTenant(
      {
        id: tenantId,
        kind: 'university',
        name: 'Aegean College',
        country: 'GR',
        status: 'active',
        enabled: true,
        maxMembers: 3000,
        structure: 'units',
        createdBy: 'o',
        createdAt: now,
        updatedAt: now,
        revision: 1,
      },
      { tenantId, personId: 'o', roles: ['owner', 'admin'], status: 'active', createdAt: now, updatedAt: now },
    ),
  );
  for (const [p, role, name] of [
    ['s', 'staff', 'Sofia Office'],
    ['t', 'teacher', 'Takis Teacher'],
    ['l', 'learner', 'Lena Ivanova'],
    ['m', 'learner', 'Marios Petrou'],
    ['g', 'guardian', 'Galina Ivanova'],
  ]) {
    await store.transact('o', tx =>
      tx.tenancy.addMembership({ tenantId, personId: p, roles: [role], status: 'active', createdAt: now, updatedAt: now }),
    );
    await store.transact(p, tx => tx.tenancy.setDisplayName(tenantId, name, now));
  }
  await store.transact('o', tx =>
    tx.access.addRelation({ tenantId, subjectId: 'g', relation: 'guardian_of', objectId: 'l', createdBy: 'o', createdAt: now }),
  );
  await call('audit.sign_dpa', { tenantId, textVersion: 'dpa@2026-12-26', signerName: 'O', signerRole: 'Owner' }, 'o');
  const nameOf = async p => (await store.transact('o', tx => tx.tenancy.people(tenantId, [p])))[0]?.displayName ?? p;
  const lName = await nameOf('l');

  // two learning outcomes, a course with a class whose gradebook tags them; l completes the course, m does not
  for (const [id, codeText, text] of [
    ['lo_stats01', 'ST1', 'Describe a data set with summary statistics'],
    ['lo_py00002', 'PY2', 'Write a Python script that cleans a data set'],
  ])
    await store.transact('o', tx =>
      tx.plans.addOutcome({
        id,
        tenantId,
        frameworkId: null,
        code: codeText,
        text,
        lang: 'en',
        subject: 'DA101',
        taxonomy: null,
        levels: [],
        release: null,
        madeBy: 'o',
        madeAt: now,
      }),
    );
  const course = data(await run('enrol.define_course', { tenantId, code: 'DA101', title: 'Data analysis', ects: 5 }, 's'));
  const classId = data(await call('class.create_space', { tenantId, title: 'DA101' }, 't'))?.id;
  const root = data(await call('org.create_unit', { tenantId, kind: 'school', name: 'Aegean College' }, 'o'))?.id;
  await call('org.create_unit', { tenantId, parentId: root, kind: 'class', name: 'DA101', classId }, 'o');
  ok(code(await run('enrol.offer_section', { tenantId, classId, courseId: course?.id, places: 20 }, 's')) === 'ok', 'setup: DA101 offered');
  await run(
    'enrol.set_registration_setting',
    { tenantId, key: 'enrolment.window', level: 'tenant', value: { opens: '2027-01-01', closes: '2027-12-31' } },
    's',
  );
  await store.transact('t', tx =>
    tx.gradebook.setBook({
      tenantId,
      classId,
      categories: [{ key: 'exam', name: 'Exam', weight: 100 }],
      scale: 'gr10',
      mastery: 6000,
      lockedUntil: null,
      setBy: 't',
      setAt: now,
    }),
  );
  for (const [p, score] of [
    ['l', 8500],
    ['m', 4000],
  ]) {
    ok(code(await run('enrol.enrol_in_section', { tenantId, classId }, p)) === 'ok', `setup: ${p} registers in DA101`);
    await store.transact('t', tx =>
      tx.gradebook.record({
        id: `ge_${p}0001`,
        tenantId,
        classId,
        learnerId: p,
        category: 'exam',
        score,
        raw: String(score / 1000),
        outcomes: ['lo_stats01', 'lo_py00002'],
        assignmentId: null,
        takenAt: now,
        replaces: null,
        reason: '',
        recordedBy: 't',
        recordedAt: now,
      }),
    );
  }
  const rec = data(await run('enrol.get_programme_progress', { tenantId, personId: 'l' }, 's'))?.courses?.find(
    c => c.courseId === course?.id,
  );
  ok(
    code(await run('enrol.graduate', { tenantId, enrolmentId: rec?.enrolmentId, revision: 1, reason: 'Passed' }, 's')) === 'ok',
    'setup: l completes DA101',
  );

  /* 1 · the switch */
  ok(
    FEATURE_OPERATIONS.credentials.includes('cred.issue_certificate') && !FEATURE_OPERATIONS.credentials.includes('cred.public_verify'),
    'the switch credentials names its operations, never the public check',
  );
  await run('org.set_feature', { tenantId, feature: 'credentials', enabled: false }, 'o');
  ok(why(await run('cred.list_micro', { tenantId }, 's')) === 'switched_off', 'off: refused (switched_off)');
  await run('org.set_feature', { tenantId, feature: 'credentials', enabled: true }, 'o');

  /* 2 · a micro-credential from outcomes and a module */
  const microIn = {
    tenantId,
    name: 'Data analysis basics',
    description: 'Summary statistics and data cleaning in Python.',
    source: { kind: 'course', courseId: course?.id },
    criteria: [
      { kind: 'outcome', outcomeId: 'lo_stats01', min: 'mastered' },
      { kind: 'outcome', outcomeId: 'lo_py00002', min: 'developing' },
      { kind: 'course', courseId: course?.id },
    ],
    awardMode: 'review',
    ects: 2,
    eqfLevel: 6,
    language: 'en',
    formats: ['ob3', 'pdf', 'edc'],
  };
  ok(code(await run('cred.define_micro', microIn, 't')) === 'auth.forbidden', 'a teacher defines no micro-credential');
  ok(
    why(await run('cred.define_micro', { ...microIn, criteria: [{ kind: 'outcome', outcomeId: 'lo_nothing1', min: 'mastered' }] }, 's')) ===
      'outcome_unknown',
    'an outcome must be the institution’s',
  );
  ok(why(await run('cred.define_micro', { ...microIn, criteria: [] }, 's')) === 'criteria_empty', 'a micro-credential needs a criterion');
  const micro = data(await run('cred.define_micro', microIn, 's'));
  ok(
    micro?.id && micro.outcomes.length === 2 && micro.formats.includes('ob3'),
    'the office defines it; its outcomes come with their words',
  );
  const sugg = data(await run('cred.list_micro', { tenantId, suggest: { kind: 'course', courseId: course?.id } }, 's'))?.suggestion;
  ok(sugg?.criteria?.[0]?.kind === 'course' && sugg.outcomes.length === 2, 'criteria suggested from a module: the course and its outcomes');
  ok(data(await run('cred.list_micro', { tenantId }, 'l'))?.micros?.length === 1, 'every member reads the definitions');

  /* 3 · who meets the criteria; one learner's evidence; automatic with review (o: a manager reads every grade, docs/adr/045) */
  const candR = await run('cred.list_micro', { tenantId, microId: micro?.id, candidates: true }, 'o');
  const cands = data(candR)?.candidates ?? [];
  const cl = cands.find(c => c.personId === 'l');
  const cm = cands.find(c => c.personId === 'm');
  ok(
    cl?.met && !cm?.met && cl.results.every(r => r.evidence.length),
    'candidates: l meets every criterion, m does not, each with its evidence',
  );
  ok(
    cl?.results[0]?.evidence?.[0]?.source === 'gradebook' && cl.results[2]?.evidence?.[0]?.completed === true,
    'evidence: the tagged gradebook entries, the completed course',
  );
  ok(
    code(await run('cred.list_micro', { tenantId, microId: micro?.id, candidates: true }, 'l')) === 'auth.forbidden',
    'a learner lists no candidates',
  );
  ok(
    data(await run('cred.list_micro', { tenantId, microId: micro?.id, personId: 'l' }, 'l'))?.evidence?.met === true,
    'a learner reads their own evidence',
  );
  ok(
    code(await run('cred.list_micro', { tenantId, microId: micro?.id, personId: 'l' }, 'm')) === 'auth.forbidden',
    'another learner does not',
  );
  const swept = data(await run('cred.award_micro', { tenantId, microId: micro?.id, action: 'sweep' }, 'o'));
  ok(
    swept?.awards?.length === 1 && swept.awards[0].state === 'held' && swept.credentials.length === 0,
    'review mode: who meets them is held for a person',
  );
  ok(
    data(await run('cred.award_micro', { tenantId, microId: micro?.id, action: 'award', personIds: ['m'] }, 'o'))?.skipped?.[0]?.rule ===
      'criteria_not_met',
    'm is not awarded: criteria not met',
  );
  const confirmed = data(
    await run('cred.award_micro', { tenantId, microId: micro?.id, action: 'confirm', awardIds: [swept?.awards?.[0]?.id] }, 'o'),
  );
  const microCred = confirmed?.credentials?.[0];
  ok(confirmed?.awards?.[0]?.state === 'issued' && microCred?.id, 'a person confirms: the micro-credential is issued');
  ok(
    why(await run('cred.award_micro', { tenantId, microId: micro?.id, action: 'confirm', awardIds: [swept?.awards?.[0]?.id] }, 'o')) ===
      'award_decided' ||
      data(await run('cred.award_micro', { tenantId, microId: micro?.id, action: 'confirm', awardIds: [swept?.awards?.[0]?.id] }, 'o'))
        ?.skipped?.[0]?.rule === 'award_decided',
    'an award is decided once',
  );
  ok(
    data(await run('cred.award_micro', { tenantId, microId: micro?.id, action: 'award', personIds: ['l'] }, 'o'))?.skipped?.[0]?.rule ===
      'already_awarded' ||
      why(await run('cred.award_micro', { tenantId, microId: micro?.id, action: 'award', personIds: ['l'] }, 'o')) === 'already_awarded',
    'once per learner',
  );

  /* 4 · a certificate: the PDF and the digital credential together; a batch skips who does not qualify */
  const draft = data(
    await run('cred.verify_certificate', { tenantId, draft: { personId: 'l', courseId: course?.id, language: 'el' } }, 's'),
  );
  ok(
    draft?.preview?.pdf && Buffer.from(draft.preview.pdf, 'base64').toString('latin1').includes('NoemaPreview'),
    'a draft previews a PDF marked as a preview',
  );
  const batch = data(await run('cred.issue_certificate', { tenantId, personIds: ['l', 'm'], courseId: course?.id, language: 'en' }, 's'));
  ok(
    batch?.credentials?.length === 1 && batch.skipped?.[0]?.personId === 'm' && batch.skipped[0].rule === 'criteria_not_met',
    'a batch: l gets it, m is skipped with the reason',
  );
  ok(
    code(await run('cred.issue_certificate', { tenantId, personIds: ['l'], courseId: course?.id, language: 'en' }, 't')) ===
      'auth.forbidden',
    'a teacher issues none',
  );
  ok(
    why(await run('cred.issue_certificate', { tenantId, personIds: ['l'], language: 'en' }, 's')) === 'achievement_needed',
    'a certificate says what it is for',
  );
  const one = data(
    await run('cred.issue_certificate', { tenantId, personIds: ['l'], courseId: course?.id, language: 'el', formats: ['edc'] }, 's'),
  )?.credentials?.[0];
  const pdf = one?.pdf ? Buffer.from(one.pdf, 'base64') : Buffer.alloc(0);
  ok(
    pdf.subarray(0, 5).toString() === '%PDF-' && pdf.toString('latin1').includes('/NoemaCredential'),
    'one learner: the PDF names its code',
  );
  ok(
    one?.checkUrl === `${checkBase}${one?.id}` && one.edc?.type?.includes('EuropeanDigitalCredential'),
    'its check address (the QR) and its EDC mapping',
  );

  /* 5 · the independent verifier: the issuer, the proof, the JWT */
  const issuerUrl = `${apiBase}/cred/v1/issuers/${tenantId}`;
  const controllerRes = await http('GET', issuerUrl);
  const controller = controllerRes.json;
  ok(
    controllerRes.status === 200 &&
      controller?.id === issuerUrl &&
      controller.type?.includes('Profile') &&
      controller.name === 'Aegean College',
    'the issuer’s profile is public',
  );
  const cred = one?.vc;
  ok(
    cred?.['@context']?.[0] === 'https://www.w3.org/ns/credentials/v2' &&
      cred['@context'][1]?.startsWith('https://purl.imsglobal.org/spec/ob/v3p0/context-3.0'),
    'VC 2.0 and OB 3.0 contexts',
  );
  ok(
    cred?.type?.includes('OpenBadgeCredential') &&
      cred.credentialSubject?.type?.includes('AchievementSubject') &&
      cred.credentialSubject.achievement?.name,
    'an OpenBadgeCredential with its AchievementSubject and Achievement',
  );
  ok(verifyDataIntegrity(cred, controller), 'its eddsa-jcs-2022 proof verifies against the published key');
  const tampered = JSON.parse(JSON.stringify(cred));
  tampered.credentialSubject.achievement.name = 'PhD in everything';
  ok(!verifyDataIntegrity(tampered, controller), 'a tampered credential does not verify');
  const other = crypto.generateKeyPairSync('ed25519');
  const otherX = other.publicKey.export({ format: 'jwk' }).x;
  const forgedController = JSON.parse(JSON.stringify(controller));
  for (const m of forgedController.verificationMethod)
    if (m.type === 'Multikey')
      m.publicKeyMultibase = `z${(() => {
        const raw = Buffer.concat([Buffer.from([0xed, 0x01]), Buffer.from(otherX, 'base64url')]);
        let x = BigInt('0x' + raw.toString('hex'));
        let s = '';
        while (x > 0n) {
          s = B58[Number(x % 58n)] + s;
          x /= 58n;
        }
        return s;
      })()}`;
  ok(!verifyDataIntegrity(cred, forgedController), 'a wrong key does not verify');
  const resigned = JSON.parse(JSON.stringify(cred));
  {
    const { proof, ...doc } = resigned;
    const { proofValue: _v, ...config } = proof;
    const sig = crypto.sign(null, Buffer.concat([sha256(jcs(config)), sha256(jcs(doc))]), other.privateKey);
    let x = BigInt('0x' + sig.toString('hex'));
    let s = '';
    while (x > 0n) {
      s = B58[Number(x % 58n)] + s;
      x /= 58n;
    }
    resigned.proof.proofValue = `z${s}`;
  }
  ok(!verifyDataIntegrity(resigned, controller), 'signed by another key: refused');
  const claims = verifyJwt(one?.jwt, controller);
  ok(
    claims?.iss === issuerUrl && claims.jti === cred?.id && claims.sub === cred?.credentialSubject?.id && typeof claims.nbf === 'number',
    'the VC-JWT verifies (EdDSA), its iss, jti, sub and nbf as OB 3.0 §8.2',
  );
  const [h, p, s] = String(one?.jwt).split('.');
  ok(
    !verifyJwt(`${h}.${b64u(Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(p, 'base64url')), name: 'x' })))}.${s}`, controller),
    'a tampered VC-JWT does not verify',
  );
  const jwks = await http('GET', `${issuerUrl}/jwks`);
  ok(
    jwks.status === 200 && jwks.json?.keys?.[0]?.kty === 'OKP' && jwks.headers.get('access-control-allow-origin') === '*',
    'the issuer’s JWKS is public',
  );

  /* 6 · the status list: not revoked, then revoked, within five minutes */
  const entry = cred?.credentialStatus;
  ok(
    entry?.type === 'BitstringStatusListEntry' && entry.statusPurpose === 'revocation' && /^\d+$/.test(entry.statusListIndex),
    'a BitstringStatusListEntry for revocation',
  );
  const fetchList = async () => {
    const r = await http('GET', entry.statusListCredential);
    return r;
  };
  let list = await fetchList();
  ok(
    list.status === 200 && verifyDataIntegrity(list.json, controller) && list.json.type?.includes('BitstringStatusListCredential'),
    'the status list is a signed BitstringStatusListCredential',
  );
  ok(statusBit(list.json, Number(entry.statusListIndex)) === 0, 'not revoked: its bit is 0');
  const maxAge = Number(/max-age=(\d+)/.exec(list.headers.get('cache-control') ?? '')?.[1] ?? 'NaN');
  const life = isoMs(list.json.validUntil) - isoMs(list.json.validFrom);
  ok(
    maxAge > 0 && maxAge <= 300 && life <= 300_000 && list.json.credentialSubject.ttl <= 300_000,
    `cached at most five minutes (max-age ${maxAge}, valid ${life / 1000} s, ttl ${list.json.credentialSubject?.ttl} ms)`,
  );
  ok(
    ['auth.forbidden', 'state.not_found'].includes(
      code(await run('cred.revoke', { tenantId, credentialId: one?.id, reason: 'issued_in_error', note: 'wrong course' }, 't')),
    ),
    'a teacher revokes nothing (does not even see it)',
  );
  const rv = data(await run('cred.revoke', { tenantId, credentialId: one?.id, reason: 'issued_in_error', note: 'wrong course' }, 's'));
  ok(rv && isoMs(rv.visibleBy) - isoMs(rv.revokedAt) === 300_000, 'revoked, visible everywhere by five minutes after');
  ok(
    why(await run('cred.revoke', { tenantId, credentialId: one?.id, reason: 'other' }, 's')) === 'already_revoked',
    'a revocation is final',
  );
  now += 61_000;
  list = await fetchList();
  ok(
    verifyDataIntegrity(list.json, controller) && statusBit(list.json, Number(entry.statusListIndex)) === 1,
    'a minute later the list says revoked: its bit is 1',
  );
  ok(
    statusBit(list.json, Number(microCred?.vc?.credentialStatus?.statusListIndex ?? -1)) === 0 ||
      microCred?.vc?.credentialStatus?.statusListCredential !== entry.statusListCredential,
    'another credential’s bit is untouched',
  );
  const notified = await store.transact('l', tx => tx.notify.mine(null, 20, false));
  ok(
    notified.some(x => x.kind === 'cred.revoked') && notified.some(x => x.kind === 'cred.issued'),
    'the holder is told of issue and revocation',
  );

  /* 7 · the public check: the answer first, initials only */
  const pubRev = data(await call('cred.public_verify', { code: one?.id }, 'anonymous'));
  ok(
    pubRev?.status === 'revoked' && pubRev.revokeReason === 'issued_in_error' && pubRev.issuer === 'Aegean College',
    'by its code: revoked, why, by whom',
  );
  const pubOk = data(await call('cred.public_verify', { code: microCred?.id, name: lName }, 'anonymous'));
  ok(
    pubOk?.status === 'valid' && pubOk.signatureValid === true && pubOk.nameMatches === true,
    'a valid one: valid, its signature checked again, a name given matches',
  );
  const shown = JSON.stringify(pubOk ?? {});
  ok(
    pubOk?.holderInitials && !shown.includes(lName) && !shown.includes('"personId"') && !shown.includes('Ivanova'),
    `only the holder’s initials (${pubOk?.holderInitials}), no name, no id`,
  );
  ok(
    data(await call('cred.public_verify', { code: microCred?.id, name: 'Someone Else' }, 'anonymous'))?.nameMatches === false,
    'another name does not match',
  );
  ok(
    data(await call('cred.public_verify', { code: 'cr_nothingnothingnothing' }, 'anonymous'))?.status === 'not_found',
    'an unknown code: not found',
  );
  ok(
    data(await call('cred.public_verify', { pdf: one?.pdf }, 'anonymous'))?.status === 'revoked',
    'by its PDF: the code read from the file',
  );
  ok(
    data(
      await call(
        'cred.public_verify',
        {
          credential: JSON.stringify(
            microCred?.vc ?? data(await run('cred.verify_certificate', { tenantId, credentialId: microCred?.id }, 'l'))?.credential?.vc,
          ),
        },
        'anonymous',
      ),
    )?.status === 'valid',
    'by its JSON file: valid',
  );
  const microFull = data(await run('cred.verify_certificate', { tenantId, credentialId: microCred?.id, pdf: true }, 'l'))?.credential;
  ok(
    microFull?.reproduced === true && microFull.signatureValid === true,
    'the holder reads it in full: its PDF made again byte for byte, its signature valid',
  );
  ok(data(await call('cred.public_verify', { credential: microFull?.jwt }, 'anonymous'))?.status === 'valid', 'by its VC-JWT: valid');
  const forged = JSON.parse(JSON.stringify(microFull?.vc ?? {}));
  if (forged.credentialSubject) forged.credentialSubject.achievement.name = 'Forged';
  ok(
    data(await call('cred.public_verify', { credential: JSON.stringify(forged) }, 'anonymous'))?.status === 'invalid',
    'a forged file: not genuine',
  );
  await run('org.set_feature', { tenantId, feature: 'credentials', enabled: false }, 'o');
  ok(
    data(await call('cred.public_verify', { code: microCred?.id }, 'anonymous'))?.status === 'valid' &&
      (await http('GET', issuerUrl)).status === 200,
    'the switch off: what was issued stays checkable',
  );
  await run('org.set_feature', { tenantId, feature: 'credentials', enabled: true }, 'o');

  /* 8 · expired */
  const exp = data(
    await run(
      'cred.issue_vc',
      {
        tenantId,
        personIds: ['l'],
        name: 'Lab safety',
        criteria: 'Attended the lab safety workshop.',
        language: 'en',
        validUntil: new Date(now + 86_400_000).toISOString(),
      },
      's',
    ),
  )?.credentials?.[0];
  ok(exp?.vc && verifyDataIntegrity(exp.vc, controller) && !exp.pdf, 'issue_vc: the digital credential only');
  now += 2 * 86_400_000;
  ok(isoMs(exp?.vc?.validUntil) < now, 'the verifier sees its validUntil passed: expired');
  ok(data(await call('cred.public_verify', { code: exp?.id }, 'anonymous'))?.status === 'expired', 'the public check says expired');
  ok(
    why(await run('cred.offer_to_wallet', { tenantId, credentialId: exp?.id }, 'l')) === 'expired',
    'an expired credential goes to no wallet',
  );
  ok(why(await run('cred.offer_to_wallet', { tenantId, credentialId: one?.id }, 'l')) === 'revoked', 'nor a revoked one');

  /* 9 · OID4VCI 1.0: the pre-authorized code flow, end to end */
  ok(
    code(await run('cred.offer_to_wallet', { tenantId, credentialId: microCred?.id }, 'm')) === 'state.not_found',
    'another learner offers nothing of l’s',
  );
  {
    // review 1 S1-23: five wrong transaction codes lock the offer — the right code after them is refused too
    const locked = data(await run('cred.offer_to_wallet', { tenantId, credentialId: microCred?.id }, 'l'));
    const lockedUrl = decodeURIComponent(locked?.offerUri?.split('credential_offer_uri=')[1] ?? '');
    const lockedCode = (await http('GET', lockedUrl)).json?.grants?.['urn:ietf:params:oauth:grant-type:pre-authorized_code']?.[
      'pre-authorized_code'
    ];
    const tokenAt = (await http('GET', `${apiBase}/.well-known/oauth-authorization-server/cred/v1/issuers/${tenantId}`)).json
      ?.token_endpoint;
    const tryTx = tx =>
      http('POST', tokenAt, {
        body: new URLSearchParams({
          grant_type: 'urn:ietf:params:oauth:grant-type:pre-authorized_code',
          'pre-authorized_code': lockedCode,
          tx_code: tx,
        }).toString(),
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
      });
    const wrong = locked?.txCode === '000000' ? '111111' : '000000';
    const answers = [];
    for (let i = 0; i < 5; i++) answers.push((await tryTx(wrong)).json?.error);
    ok(lockedCode && answers.every(e => e === 'invalid_grant'), 'S1-23: five wrong transaction codes, each invalid_grant');
    const after = await tryTx(locked?.txCode);
    ok(after.status === 400 && after.json?.error === 'invalid_grant', 'S1-23: after five wrong codes the right one is refused');
  }
  biased = true;
  const offer = data(await run('cred.offer_to_wallet', { tenantId, credentialId: microCred?.id }, 'l'));
  ok(!biased && offer?.txCode !== '555555', 'S1-24: a byte of 250 or more is drawn again (each digit uniform)');
  ok(
    offer?.offerUri?.startsWith('openid-credential-offer://?credential_offer_uri=') && /^\d{6}$/.test(offer.txCode ?? ''),
    'an offer by reference and a six-digit transaction code',
  );
  const offerUrl = decodeURIComponent(offer?.offerUri?.split('credential_offer_uri=')[1] ?? '');
  const byRef = await http('GET', offerUrl);
  const grant = byRef.json?.grants?.['urn:ietf:params:oauth:grant-type:pre-authorized_code'];
  ok(
    byRef.status === 200 &&
      byRef.json.credential_issuer === issuerUrl &&
      grant?.['pre-authorized_code'] &&
      grant.tx_code?.length === 6 &&
      grant.tx_code.input_mode === 'numeric',
    'the wallet fetches the Credential Offer',
  );
  const meta = (await http('GET', `${apiBase}/.well-known/openid-credential-issuer/cred/v1/issuers/${tenantId}`)).json;
  ok(
    meta?.credential_issuer === issuerUrl &&
      meta.credential_endpoint &&
      meta.nonce_endpoint &&
      meta.credential_configurations_supported?.OpenBadgeCredential_ldp_vc?.format === 'ldp_vc',
    'the issuer metadata (§12.2)',
  );
  const as = (await http('GET', `${apiBase}/.well-known/oauth-authorization-server/cred/v1/issuers/${tenantId}`)).json;
  ok(as?.token_endpoint && as['pre-authorized_grant_anonymous_access_supported'] === true, 'the authorisation server metadata');
  const form = o => ({ body: new URLSearchParams(o).toString(), headers: { 'content-type': 'application/x-www-form-urlencoded' } });
  const preAuth = grant?.['pre-authorized_code'];
  const wrongTx = await http(
    'POST',
    as.token_endpoint,
    form({
      grant_type: 'urn:ietf:params:oauth:grant-type:pre-authorized_code',
      'pre-authorized_code': preAuth,
      tx_code: '000000' === offer?.txCode ? '111111' : '000000',
    }),
  );
  ok(wrongTx.status === 400 && wrongTx.json?.error === 'invalid_grant', 'a wrong transaction code: invalid_grant');
  const tok = await http(
    'POST',
    as.token_endpoint,
    form({ grant_type: 'urn:ietf:params:oauth:grant-type:pre-authorized_code', 'pre-authorized_code': preAuth, tx_code: offer?.txCode }),
  );
  ok(
    tok.status === 200 && tok.json?.token_type === 'Bearer' && tok.json.access_token && tok.headers.get('cache-control') === 'no-store',
    'the token endpoint gives an access token',
  );
  ok(
    (
      await http(
        'POST',
        as.token_endpoint,
        form({
          grant_type: 'urn:ietf:params:oauth:grant-type:pre-authorized_code',
          'pre-authorized_code': preAuth,
          tx_code: offer?.txCode,
        }),
      )
    ).json?.error === 'invalid_grant',
    'the code is used once',
  );
  const nonceRes = await http('POST', meta.nonce_endpoint);
  ok(
    nonceRes.status === 200 && typeof nonceRes.json?.c_nonce === 'string' && nonceRes.headers.get('cache-control') === 'no-store',
    'the nonce endpoint gives a c_nonce',
  );
  const holder = crypto.generateKeyPairSync('ed25519');
  const holderJwk = holder.publicKey.export({ format: 'jwk' });
  const proofJwt = (claimsIn, header = {}) => {
    const hd = b64u(
      Buffer.from(
        JSON.stringify({ alg: 'EdDSA', typ: 'openid4vci-proof+jwt', jwk: { kty: 'OKP', crv: 'Ed25519', x: holderJwk.x }, ...header }),
      ),
    );
    const pl = b64u(Buffer.from(JSON.stringify(claimsIn)));
    return `${hd}.${pl}.${b64u(crypto.sign(null, Buffer.from(`${hd}.${pl}`), holder.privateKey))}`;
  };
  const credReq = (proof, config = 'OpenBadgeCredential_ldp_vc', bearer = tok.json?.access_token) =>
    http('POST', meta.credential_endpoint, {
      body: JSON.stringify({ credential_configuration_id: config, proofs: { jwt: [proof] } }),
      headers: { 'content-type': 'application/json', authorization: `Bearer ${bearer}` },
    });
  const iat = Math.floor(now / 1000);
  ok(
    (await credReq(proofJwt({ aud: issuerUrl, iat, nonce: 'not-a-nonce' }))).json?.error === 'invalid_nonce',
    'a proof without a fresh c_nonce: invalid_nonce',
  );
  const badSig = proofJwt({ aud: issuerUrl, iat, nonce: nonceRes.json?.c_nonce });
  ok(
    (await credReq(badSig.slice(0, -4) + (badSig.endsWith('AAAA') ? 'BBBB' : 'AAAA'))).json?.error === 'invalid_proof',
    'a proof not signed by its key: invalid_proof',
  );
  ok(
    (await credReq(proofJwt({ aud: 'https://elsewhere.test', iat, nonce: nonceRes.json?.c_nonce }))).json?.error === 'invalid_proof',
    'a proof for another issuer: invalid_proof',
  );
  ok(
    (await credReq(proofJwt({ aud: issuerUrl, iat, nonce: nonceRes.json?.c_nonce }), 'OpenBadgeCredential_ldp_vc', 'forged.token.x'))
      .status === 401,
    'without the access token: 401',
  );
  // S1-25: the c_nonce names its issuer; one signed with the same key for another issuer is refused
  const noncePayload = JSON.parse(Buffer.from(String(nonceRes.json?.c_nonce).split('.')[1] ?? '', 'base64url').toString('utf8'));
  ok(noncePayload.aud === issuerUrl, 'S1-25: a c_nonce names its issuer (aud)');
  const { selfToken } = await src('features/credentials/application/vc/issue.ts');
  const strayNonce = await selfToken(signer, tenantId, 'noema-c-nonce+jwt', {
    aud: `${apiBase}/cred/v1/issuers/tn_another1`,
    n: 'x',
    exp: Math.floor(now / 1000) + 60,
  });
  ok(
    (await credReq(proofJwt({ aud: issuerUrl, iat, nonce: strayNonce }))).json?.error === 'invalid_nonce',
    'S1-25: a c_nonce of another issuer under the same key: invalid_nonce',
  );
  const got = await credReq(proofJwt({ aud: issuerUrl, iat, nonce: nonceRes.json?.c_nonce }));
  const walletVc = got.json?.credentials?.[0]?.credential;
  const didJwk = `did:jwk:${b64u(Buffer.from(JSON.stringify({ kty: 'OKP', crv: 'Ed25519', x: holderJwk.x })))}`;
  ok(got.status === 200 && verifyDataIntegrity(walletVc, controller), 'the wallet receives an ldp_vc that verifies');
  ok(
    walletVc?.credentialSubject?.id === didJwk &&
      walletVc.id !== microFull?.vc?.id &&
      walletVc.credentialStatus?.statusListIndex === microFull?.vc?.credentialStatus?.statusListIndex,
    'bound to the holder’s key (did:jwk), its own id, the same status entry',
  );
  ok((await credReq(proofJwt({ aud: issuerUrl, iat, nonce: nonceRes.json?.c_nonce }))).status === 401, 'the offer is redeemed once');
  const st = data(await run('cred.get_credential_offer', { tenantId, offerId: offer?.offerId }, 'l'))?.offers?.[0];
  ok(st?.state === 'issued' && st.holder === didJwk, 'the holder sees the offer issued to their wallet');
  // the same flow for a VC-JWT, without a transaction code
  const offer2 = data(
    await run(
      'cred.offer_to_wallet',
      { tenantId, credentialId: microCred?.id, configurations: ['OpenBadgeCredential_jwt_vc_json'], txCode: false },
      'l',
    ),
  );
  const code2 = new URL(decodeURIComponent(offer2?.offerUri?.split('credential_offer_uri=')[1] ?? 'https://x/')).pathname.split('/').pop();
  const tok2 = await http(
    'POST',
    as.token_endpoint,
    form({ grant_type: 'urn:ietf:params:oauth:grant-type:pre-authorized_code', 'pre-authorized_code': code2 }),
  );
  const nonce2 = (await http('POST', meta.nonce_endpoint)).json?.c_nonce;
  const got2 = await credReq(proofJwt({ aud: issuerUrl, iat, nonce: nonce2 }), 'OpenBadgeCredential_jwt_vc_json', tok2.json?.access_token);
  const jwtClaims = verifyJwt(got2.json?.credentials?.[0]?.credential, controller);
  ok(jwtClaims?.sub === didJwk && jwtClaims.iss === issuerUrl, 'a jwt_vc_json credential that verifies, its sub the holder’s key');
  // an offer runs out
  const offer3 = data(await run('cred.offer_to_wallet', { tenantId, credentialId: microCred?.id }, 'l'));
  now += 10 * 60_000 + 1;
  ok(
    (await http('GET', decodeURIComponent(offer3?.offerUri?.split('credential_offer_uri=')[1] ?? ''))).status === 404,
    'an offer runs out after ten minutes',
  );

  /* 10 · the learner's credentials, for life */
  const mine = data(await run('cred.verify_certificate', { mine: true }, 'l'))?.credentials ?? [];
  ok(
    mine.length >= 3 && mine.some(c => c.status === 'revoked') && mine.every(c => c.institution === 'Aegean College'),
    'My learning: every credential, its institution, its status',
  );
  ok(
    (data(await run('cred.verify_certificate', { tenantId, personId: 'l' }, 'g'))?.credentials ?? []).length === mine.length,
    'a guardian reads their child’s',
  );
  ok(code(await run('cred.verify_certificate', { tenantId, personId: 'l' }, 'm')) === 'auth.forbidden', 'another learner reads none');

  /* 12 · review 1 (phase 5, slice S1) */
  for (const u of [entry.statusListCredential, issuerUrl, `${issuerUrl}/jwks`]) {
    const head = await http('HEAD', u);
    ok(
      head.status === 200 && head.text === '' && head.headers.get('content-type'),
      `S1-26: HEAD ${u.slice(apiBase.length)}: headers, no body`,
    );
  }

  // S1-07: the award is claimed before its credential is issued; a lost race (another officer's award, or decision,
  // committed in between: the store's answer false) issues nothing
  let lose = () => false;
  const racing = (person, work) =>
    store.transact(person, tx =>
      work(
        new Proxy(tx, {
          get: (t, k) =>
            k === 'credentials'
              ? { ...t.credentials, saveAward: (a, e) => (lose(a, e) ? Promise.resolve(false) : t.credentials.saveAward(a, e)) }
              : t[k],
        }),
      ),
    );
  const busRace = createOperationBus({ registry, clock: { now: clock }, newId: () => `op${++n}` });
  handleCredentialOperations(busRace, { ...deps, transact: racing, random, signer, printer, vc, words, apiBase, checkBase });
  const race = (op, input) => busRace.call(op, input, who('o'));
  const heldBy = async p => (await store.transact(p, tx => tx.credentials.mine())).length;
  const raceMicro = data(
    await run(
      'cred.define_micro',
      { ...microIn, name: 'Course done', criteria: [{ kind: 'course', courseId: course?.id }], awardMode: 'manual' },
      's',
    ),
  );
  const before = await heldBy('l');
  lose = (a, e) => e === 0;
  const lost = data(await race('cred.award_micro', { tenantId, microId: raceMicro?.id, action: 'award', personIds: ['l'] }));
  ok(
    lost?.skipped?.[0]?.rule === 'already_awarded' && (await heldBy('l')) === before,
    'S1-07: an award lost to another officer issues no credential',
  );
  lose = () => false;
  const reviewMicro = data(
    await run(
      'cred.define_micro',
      { ...microIn, name: 'Course done, reviewed', criteria: [{ kind: 'course', courseId: course?.id }] },
      's',
    ),
  );
  const held = data(await run('cred.award_micro', { tenantId, microId: reviewMicro?.id, action: 'sweep' }, 'o'))?.awards?.[0];
  lose = (a, e) => e === held?.revision;
  const decided = data(await race('cred.award_micro', { tenantId, microId: reviewMicro?.id, action: 'confirm', awardIds: [held?.id] }));
  ok(
    held?.state === 'held' && decided?.skipped?.[0]?.rule === 'award_decided' && (await heldBy('l')) === before,
    'S1-07: a confirmation lost to another decision is a skip, and issues nothing',
  );
  lose = () => false;
  const won = data(await race('cred.award_micro', { tenantId, microId: raceMicro?.id, action: 'award', personIds: ['l'] }));
  ok(
    won?.awards?.[0]?.state === 'issued' && won.awards[0].credentialId === won.credentials?.[0]?.id && (await heldBy('l')) === before + 1,
    'S1-07: otherwise the award is kept with its credential',
  );

  // S1-15: an officer of one unit moves no micro-credential out of another's
  const deptX = data(await call('org.create_unit', { tenantId, parentId: root, kind: 'department', name: 'Statistics' }, 'o'))?.id;
  const deptY = data(await call('org.create_unit', { tenantId, parentId: root, kind: 'department', name: 'Computing' }, 'o'))?.id;
  ok(
    code(await call('iam.assign_role', { tenantId, unitId: deptX, personId: 't', role: 'admin' }, 'o')) === 'ok',
    'S1-15 setup: t runs Statistics',
  );
  const ofX = data(await run('cred.define_micro', { ...microIn, name: 'Statistics badge', unitId: deptX }, 't'));
  const ofY = data(await run('cred.define_micro', { ...microIn, name: 'Computing badge', unitId: deptY }, 's'));
  ok(ofX?.id && ofY?.id, 'S1-15: the office of a unit defines its own micro-credentials');
  const moved = await run(
    'cred.define_micro',
    { ...microIn, name: 'Mine now', microId: ofY?.id, revision: ofY?.revision, unitId: deptX },
    't',
  );
  ok(code(moved) === 'auth.forbidden', 'S1-15: moving another unit’s micro-credential into one’s own is refused (not stale)');

  // S1-11: the staff manage enrolments but read no grade of a class they do not teach: not weighed, not "not met"
  const sCands = data(await run('cred.list_micro', { tenantId, microId: micro?.id, candidates: true }, 's'))?.candidates ?? [];
  ok(
    sCands.find(c => c.personId === 'l')?.rule === 'grades_unreadable' && !sCands.some(c => c.met),
    'S1-11: candidates the office cannot weigh say so (grades_unreadable)',
  );
  const sAward = data(await run('cred.award_micro', { tenantId, microId: raceMicro?.id, action: 'award', personIds: ['m'] }, 's'));
  ok(sAward?.skipped?.[0]?.rule === 'criteria_not_met', 'S1-11: a criterion of a completed course without a minimum grade reads no grade');
  const gradeMicro = data(
    await run(
      'cred.define_micro',
      {
        ...microIn,
        name: 'Course with a grade',
        awardMode: 'manual',
        criteria: [{ kind: 'outcome', outcomeId: 'lo_stats01', min: 'mastered' }],
      },
      's',
    ),
  );
  ok(
    data(await run('cred.award_micro', { tenantId, microId: gradeMicro?.id, action: 'award', personIds: ['l'] }, 's'))?.skipped?.[0]
      ?.rule === 'grades_unreadable',
    'S1-11: an award the office cannot weigh is skipped as grades_unreadable',
  );
  ok(
    data(await run('cred.award_micro', { tenantId, microId: gradeMicro?.id, action: 'award', personIds: ['l'] }, 'o'))?.awards?.[0]
      ?.state === 'issued',
    'S1-11: a manager weighs it and awards',
  );

  // S1-05: "Automatic, with review" — the worker sweeps every automatic micro-credential once a day and at once for the
  // learners a grade, an exam's diagnosis or a completed course names, as the person who defined it; a page at a time
  const sweepDeps = {
    due: memoryMicroSweepDue(store.db),
    now: clock,
    awardAs: (personId, input) => bus.call('cred.award_micro', input, who(personId)),
  };
  const autoMicro = data(
    await run(
      'cred.define_micro',
      { ...microIn, name: 'Course done, automatic', criteria: [{ kind: 'course', courseId: course?.id }], awardMode: 'auto' },
      'o',
    ),
  );
  const autoOf = async (micro, person) =>
    (await store.transact('o', tx => tx.credentials.awards(tenantId, { microId: micro, personId: person })))[0]?.state ?? null;
  ok(
    CRED_SWEEP_SUBSCRIBER.events.includes('GradeRecorded') && CRED_SWEEP_SUBSCRIBER.events.includes('StudentGraduated'),
    'S1-05: the worker listens for grades, approved diagnoses and completed courses',
  );
  await microSweepConsumer(sweepDeps)({
    specversion: '1.0',
    id: 'ev_grade1',
    source: 'noema-api/grade',
    type: 'noema.grade.GradeRecorded.v1',
    time: new Date(now).toISOString(),
    tenantid: tenantId,
    data: { tenantId, classId: 'x', learnerId: 'l', entryId: 'e1' },
  });
  ok(
    (await autoOf(autoMicro?.id, 'l')) === 'issued' && (await autoOf(autoMicro?.id, 'm')) === null,
    'S1-05: a grade recorded for l awards l at once (issued: automatic), and nobody else',
  );
  const dailyMicro = data(
    await run(
      'cred.define_micro',
      { ...microIn, name: 'Course done, daily', criteria: [{ kind: 'course', courseId: course?.id }], awardMode: 'auto' },
      'o',
    ),
  );
  const daily = await sweepDueMicros(sweepDeps, 50);
  ok(
    daily.swept >= 2 && (await autoOf(dailyMicro?.id, 'l')) === 'issued' && (await autoOf(dailyMicro?.id, 'm')) === null,
    'S1-05: the daily sweep awards whoever meets the criteria',
  );
  ok((await sweepDueMicros(sweepDeps, 50)).swept === 0, 'S1-05: once a day: a micro-credential swept is not due again the same day');
  const byS = await store.transact('o', tx => tx.credentials.awards(tenantId, { microId: dailyMicro?.id }));
  ok(
    byS.every(a => a.by === 'auto' && a.createdBy === 'o'),
    'S1-05: its awards say automatic, made as the person who defined it',
  );
  // S1-10: candidates and the manual sweep go a page at a time (the cursor is the next learner's place)
  const page = data(await run('cred.list_micro', { tenantId, microId: autoMicro?.id, candidates: true }, 'o'));
  ok(page?.candidates?.length > 0 && page.next === undefined, 'S1-10: one page holds a small school, with no next');
  const past = data(await run('cred.list_micro', { tenantId, microId: autoMicro?.id, candidates: true, after: '9999999999999~zz' }, 'o'));
  ok(past?.candidates?.length === 0, 'S1-10: a page after the last learner is empty');
  ok(
    code(await run('cred.award_micro', { tenantId, microId: autoMicro?.id, action: 'sweep', after: 'not a cursor' }, 'o')) ===
      'input.invalid',
    'S1-10: a cursor that is not one is refused',
  );

  // S1-06: for life — a holder who has left, under a switch turned off, still takes their PDF, their signed credential and
  // a wallet offer; the office does nothing for them then
  await run('org.set_feature', { tenantId, feature: 'credentials', enabled: false }, 'o');
  ok(await store.transact('o', tx => tx.tenancy.endMembership(tenantId, 'l', now)), 'S1-06 setup: l leaves, the switch is off');
  const lifeCred = data(await run('cred.verify_certificate', { mine: true, credentialId: microCred?.id, pdf: true }, 'l'))?.credential;
  ok(
    lifeCred?.vc && lifeCred.jwt && lifeCred.signatureValid === true && lifeCred.pdf && lifeCred.reproduced === true,
    'S1-06: after leaving, the holder takes their credential in full and its PDF (the same bytes as issued)',
  );
  const lifeOffer = data(await run('cred.offer_to_wallet', { tenantId, credentialId: microCred?.id }, 'l'));
  ok(lifeOffer?.offerUri && /^\d{6}$/.test(lifeOffer.txCode ?? ''), 'S1-06: and offers it to a wallet');
  ok(
    data(await run('cred.get_credential_offer', { tenantId, offerId: lifeOffer?.offerId }, 'l'))?.offers?.[0]?.state === 'offered',
    'S1-06: and sees where the offer stands',
  );
  ok(
    code(await run('cred.verify_certificate', { mine: true, credentialId: microCred?.id }, 'm')) === 'state.not_found',
    'S1-06: nobody else reads it so',
  );
  ok(code(await run('cred.offer_to_wallet', { tenantId, credentialId: microCred?.id }, 'm')) !== 'ok', 'S1-06: nor offers it');
  ok(
    why(await run('cred.offer_to_wallet', { tenantId, credentialId: microCred?.id }, 's')) === 'switched_off',
    'S1-06: the office stays behind the switch',
  );
  await run('org.set_feature', { tenantId, feature: 'credentials', enabled: true }, 'o');

  /* 11 · events and words */
  for (const op of [
    'cred.define_micro',
    'cred.award_micro',
    'cred.issue_certificate',
    'cred.issue_vc',
    'cred.offer_to_wallet',
    'cred.revoke',
  ])
    ok((emitted.get(op) ?? 0) > 0, `${op} emitted its events`);
  const types = new Set(outbox.rows().map(r => r.event.type));
  for (const t of [
    'MicroCredentialDefined',
    'MicroCredentialAwarded',
    'CredentialIssued',
    'CredentialOfferedToWallet',
    'CredentialRevoked',
  ])
    ok(types.has(`noema.cred.${t}.v1`), `the outbox has ${t}`);
  for (const loc of ['en', 'el', 'ru', 'de', 'fr']) {
    const missing = [...CRED_RULES.map(r => `inst.cred.problem.${r}`), ...CERTIFICATE_WORDS.map(w => `inst.cred.certificate.${w}`)].filter(
      k => !words[loc][k],
    );
    ok(!missing.length, `${loc}: every refusal and certificate word (${missing.join(', ')})`);
  }

  finished = true;
  // every event the gate's commands wrote is a catalogue type in a valid CloudEvents envelope, so its consumers and
  // webhooks match it (phase-5 review 2 S1-R2-07)
  {
    const { EVENT_CATALOG, checkEnvelope } = await src('contracts/events/cloudevents.ts');
    const known = new Set(EVENT_CATALOG.map(e => e.type));
    const events = outbox.rows().map(r => r.event);
    const bad = events.filter(e => !known.has(e.type) || checkEnvelope(e).length);
    ok(
      events.length > 0 && !bad.length,
      `S1-R2-07: every event in the outbox (${events.length}) is a catalogue type in a valid envelope` +
        (bad.length ? `: ${[...new Set(bad.map(e => `${e.type} ${e.source} [${checkEnvelope(e).join(',')}]`))].join('; ')}` : ''),
    );
  }

  console.log(`vc_verify: ${passes} passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})().catch(e => {
  console.error(e);
  process.exit(1);
});
