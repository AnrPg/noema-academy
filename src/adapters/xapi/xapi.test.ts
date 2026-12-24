/**
 * The xAPI 1.0.3 / cmi5 adapter (ADR 021, docs/INTERACTIVE_XAPI.md):
 *  • golden: every output equals, byte for byte, what the old engine/src/43_xapi.js wrote for the same input
 *    (testdata/golden.json, captured from it before it was deleted: statements in both profiles and granularities, the export
 *    file, cmi5.xml, the validator's problems, durations, UUID v5, SHA-1, the subject's record and package, the errors);
 *  • the rules: the export validates against noema.xapi-export.v1, never carries an email, is deterministic, keeps the cmi5 rules,
 *    and cmi5.xml has the course structure the spec asks for (the checks of the old tests/xapi.js).
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check } from '../../contracts/index.ts';
import { cmi5Package } from './cmi5.ts';
import { CMI5_CAT, CMI5_SESSION, duration, EXT_BASE, MOVEON_CAT, VERBS, VERSION } from './common.ts';
import G from './testdata/golden.json' with { type: 'json' };
import { exportFile, statements, type Statement, type XapiOptions } from './statements.ts';
import { subjectCmi5, subjectRecord, xapiRecordFormat } from './subject.ts';
import { hex, sha1, uuid5 } from './uuid.ts';
import { validate, validateAll } from './validate.ts';

const F = G.fixtures as unknown as {
  input: Record<string, unknown> & { answers: unknown[]; attempts: unknown[]; chapters: unknown[] };
  opts: XapiOptions & { activityBase: string; actor: { account: { homePage: string; name: string } } };
  course: unknown;
  att: unknown[];
  res: unknown[];
  chapters: unknown[];
  T: number;
};
const { input, opts, course, att, res, chapters, T } = F;
const same = (a: unknown, b: unknown, m: string): void => {
  assert.equal(JSON.stringify(a), JSON.stringify(b), m);
};
const value = <T>(r: { ok: true; value: T } | { ok: false; error: Error }): T => {
  if (!r.ok) throw r.error;
  return r.value;
};
const S = value(statements(input, opts));
const C = value(statements(input, { ...opts, profile: 'cmi5' }));
const verbOf = (s: Statement): string => s.verb.display['en-US'] ?? '';
const X = (k: string): string => EXT_BASE + k;

test('golden: the statements equal the old engine’s, in both profiles and granularities', () => {
  same(S, G.statements.xapi, 'xapi');
  same(C, G.statements.cmi5Chapter, 'cmi5 chapter');
  same(value(statements(input, { ...opts, profile: 'cmi5', granularity: 'activity' })), G.statements.cmi5Activity, 'cmi5 activity');
  same(
    value(
      statements(
        { attempts: att.slice(0, 2), answers: res.slice(0, 2) },
        {
          actor: { name: 'a@b.c', account: { homePage: 'https://x.org/', name: 'u' } },
          registration: '0F8FAD5B-D9CB-469F-A165-70867728950E',
        },
      ),
    ),
    G.statements.defaults,
    'defaults',
  );
  same(
    value(
      statements(
        { pack: { id: 'ελ πακέτο', title: 'Ελληνικά', language: 'el' }, chapters, attempts: att.slice(0, 1), answers: res.slice(0, 1) },
        {
          actor: { account: { homePage: 'https://x.org', name: 'u' } },
          activityBase: 'https://x.org/xapi/el',
          extBase: 'https://x.org/ext/',
        },
      ),
    ),
    G.statements.greek,
    'another language, base and extension IRI',
  );
});

test('golden: the export file, cmi5.xml, the subject’s record and package', () => {
  same(value(exportFile(input, { ...opts, now: T + 1e6 })), { ...G.exportFile.xapi, statements: G.statements.xapi }, 'export xapi');
  same(
    value(exportFile(input, { ...opts, profile: 'cmi5' })),
    { ...G.exportFile.cmi5, statements: G.statements.cmi5Chapter },
    'export cmi5',
  );
  same(cmi5Package(course, { activityBase: opts.activityBase }), G.cmi5Package.chapter, 'cmi5 chapter');
  same(
    cmi5Package(course, {
      activityBase: opts.activityBase,
      granularity: 'activity',
      masteryScore: 0.8,
      moveOn: 'Passed',
      locale: 'de-DE',
      launchBase: 'https://x.org/app?x=1',
    }),
    G.cmi5Package.activity,
    'cmi5 activity',
  );
  same(
    cmi5Package({ title: 'Built "pack"', chapters: [{ id: 'c\u0001 1', title: "it's" }] }, { moveOn: 'nope', masteryScore: 2 }),
    G.cmi5Package.bare,
    'cmi5 bare',
  );
  same(cmi5Package(null, undefined), G.cmi5Package.empty, 'cmi5 empty');
  const pack = { id: 'demo', title: 'Demo', language: 'en', description: 'About' },
    chs = [
      { id: 'ch01', title: 'One' },
      { id: 'ch02', title: 'Two' },
    ];
  same(value(subjectRecord({ attempts: [], answers: [], pack, accountId: 'u1' })), G.subjectRecord.none, 'record: none');
  same(value(subjectRecord()), G.subjectRecord.empty, 'record: empty');
  same(
    value(
      subjectRecord({
        answers: [{ id: 'evt-1', exercise: 'ch01-e1', ok: true, t: 1000 }],
        pack,
        chapters: chs,
        accountId: 'u1',
        site: 'https://x.org/',
        now: 5000,
      }),
    ),
    G.subjectRecord.one,
    'record: one',
  );
  same(
    value(subjectRecord({ attempts: att, answers: res, pack: input['pack'], chapters, accountId: 42 } as never)),
    G.subjectRecord.full,
    'record: full',
  );
  same(subjectCmi5({ pack, chapters: chs, site: 'https://x.org' }), G.subjectCmi5.one, 'cmi5: one');
  same(
    subjectCmi5({ pack: { ...(input['pack'] as object), description: 'D' }, chapters, site: 'https://x.org///' } as never),
    G.subjectCmi5.full,
    'cmi5: full',
  );
  same(subjectCmi5(), G.subjectCmi5.empty, 'cmi5: empty');
  const f = xapiRecordFormat();
  same(f.course({ pack, chapters: chs, site: 'https://x.org' }), G.subjectCmi5.one, 'the port: course');
  same(
    value(f.record({ attempts: att, answers: res, pack: input['pack'], chapters, accountId: 42 } as never)),
    G.subjectRecord.full,
    'the port: record',
  );
});

test('golden: the validator’s problems, durations, UUID v5, SHA-1, constants and errors', () => {
  const P = S.find(s => verbOf(s) === 'passed') as Statement;
  const c = (v: string): Statement => C.find(s => verbOf(s) === v) as Statement;
  const bads: unknown[] = [
    null,
    5,
    {},
    { ...S[0], actor: { objectType: 'Group', mbox: 'mailto:x@y.z', name: 'x@y', account: { homePage: 'nope', name: '', extra: 1 } } },
    {
      ...P,
      result: {
        ...P.result,
        duration: '65 s',
        score: { scaled: 2, min: 1, max: 0, raw: 5 },
        success: 'y',
        completion: 1,
        extensions: { bad: 1 },
      },
    },
    { ...P, verb: { id: 'nope' } },
    { ...P, verb: { id: 'http://x.org/v', display: {} } },
    { ...P, object: { id: 'x' } },
    { ...P, object: { objectType: 'Agent', id: 'http://x.org/a' } },
    {
      ...P,
      object: {
        id: 'http://x.org/a',
        definition: { type: 'bad', name: { 'not a tag!': 'x' }, interactionType: 'choice', extensions: { k: 1 } },
      },
    },
    {
      ...P,
      context: {
        registration: 'r',
        language: '??',
        extensions: { k: 1 },
        contextActivities: { foo: [], parent: [{ id: 'x' }], grouping: 'no' },
      },
      timestamp: 'yesterday',
      version: '2.0',
    },
    ...C.slice(0, 12),
    { ...c('passed'), result: { completion: true } },
    {
      ...P,
      verb: { id: 'http://adlnet.gov/expapi/verbs/answered', display: { en: 'answered' } },
      context: { contextActivities: { category: [{ id: CMI5_CAT }, { id: MOVEON_CAT }] } },
    },
    { ...P, context: { contextActivities: { category: [{ id: MOVEON_CAT }] } } },
    { ...c('failed'), result: { success: true } },
    { ...c('completed'), result: {}, context: { ...C[0]?.context, contextActivities: { category: [{ id: CMI5_CAT }] } } },
  ];
  same(
    bads.map(b => validate(b)),
    G.validate,
    'validate',
  );
  same(
    [
      validateAll('x'),
      validateAll(S),
      validateAll(C),
      validateAll(G.statements.cmi5Activity),
      validateAll([...C, ...C]),
      validateAll([...C, ...C.map(s => ({ ...s, id: uuid5(s.id) }))]),
    ],
    G.validateAll.map(x => x.problems),
    'validateAll',
  );
  for (const [ms, d] of Object.entries(G.duration)) assert.equal(duration(ms === 'NaN' ? NaN : Number(ms)), d, 'duration ' + ms);
  for (const [k, u] of Object.entries(G.uuid5)) {
    const i = k.lastIndexOf('|'),
      ns = k.slice(i + 1);
    assert.equal(ns ? uuid5(k.slice(0, i), ns) : uuid5(k.slice(0, i)), u, 'uuid5 ' + k.slice(0, 40));
  }
  for (const [s, h] of Object.entries(G.sha1))
    assert.equal(hex(sha1(new TextEncoder().encode(s))), h, 'sha1 of ' + String(s.length) + ' bytes');
  same({ VERSION, VERBS, CMI5_CAT, MOVEON_CAT, CMI5_SESSION, EXT_BASE }, G.constants, 'constants');
  const e = (r: { ok: boolean; error?: Error }): string | null => (r.ok ? null : (r.error?.message ?? null));
  same(
    {
      noAccount: e(statements(input, { actor: { mbox: 'mailto:a@b.c' } } as XapiOptions)),
      noOpts: e(statements(input, undefined)),
      badBase: e(statements(input, { ...opts, activityBase: 'not an iri' })),
    },
    G.errors,
    'errors',
  );
});

test('the export: valid against noema.xapi-export.v1, deterministic, the order of the input does not matter', () => {
  const verbs = S.map(verbOf);
  assert.equal(verbs.filter(v => v === 'answered').length, 4, 'each valid answer → one "answered"');
  for (const prof of ['xapi', 'cmi5'] as const)
    for (const gran of ['chapter', 'activity'] as const) {
      const f = value(exportFile(input, { ...opts, profile: prof, granularity: gran }));
      const r = check('noema.xapi-export.v1', f);
      assert.ok(r.ok, `${prof}/${gran}: ` + JSON.stringify(r.issues.slice(0, 3)));
      assert.deepEqual(validateAll(f.statements), [], `${prof}/${gran}: no problem`);
    }
  same(value(statements({ ...input, attempts: [...att].reverse(), answers: [...res].reverse() }, opts)), S, 'order');
  assert.equal(new Set(S.map(s => s.id)).size, S.length, 'unique ids');
  const S2 = value(statements(input, { ...opts, registrationSeed: 'another' }));
  assert.ok(
    S2[0]?.context.registration !== S[0]?.context.registration && S2[0]?.id !== S[0]?.id,
    'another seed → another registration and ids',
  );
  assert.equal(
    uuid5('www.example.com', '6ba7b810-9dad-11d1-80b4-00c04fd430c8'),
    '2ed6657d-e927-568b-95e1-2665a8aea6a2',
    'the RFC 4122 example',
  );
});

test('the actor: an account, never an email', () => {
  const withMail = value(
    statements(input, {
      ...opts,
      actor: { name: 'ann@example.org', mbox: 'mailto:ann@example.org', account: opts.actor.account } as XapiOptions['actor'],
    }),
  );
  assert.ok(withMail.every(s => !('mbox' in s.actor) && !('name' in s.actor) && s.actor.account.name === 'acc-7f3a'));
  assert.ok(!JSON.stringify(withMail).includes('example.org'));
  const r = statements(input, { actor: { mbox: 'mailto:ann@example.org' } } as XapiOptions);
  assert.ok(!r.ok && r.error.code === 'input.invalid' && /account/.test(r.error.message), 'no account → refused, no fallback to the email');
  assert.ok(validate({ ...S[0], actor: { objectType: 'Agent', mbox: 'mailto:x@y.z' } }).some(p => /mbox/.test(p)));
});

test('durations, results, events and the cmi5 rules', () => {
  const passed = S.find(s => verbOf(s) === 'passed' && s.object.id.endsWith('ch01-e010')) as Statement,
    failed = S.find(s => verbOf(s) === 'failed' && s.object.id.endsWith('ch01-e011')) as Statement;
  assert.equal(passed.result?.['duration'], 'PT1M5.43S');
  assert.equal(failed.result?.['duration'], 'PT1H2M5.04S');
  for (const [ms, d] of [
    [0, 'PT0S'],
    [10, 'PT0.01S'],
    [1500, 'PT1.5S'],
    [60000, 'PT1M'],
    [3600000, 'PT1H'],
    [86400000, 'PT24H'],
  ] as const)
    assert.equal(duration(ms), d);
  const ext = passed.result['extensions'] as Record<string, unknown>;
  assert.ok(ext[X('hints-used')] === 2 && ext[X('detail')] === 'R=10k');
  assert.equal((failed.result['extensions'] as Record<string, { ok: boolean }[]>)[X('checks')]?.[1]?.ok, false);
  assert.equal(passed.context.contextActivities.parent?.[0]?.id, opts.activityBase + 'chapter/ch01');
  assert.equal(passed.object.definition?.type, 'http://adlnet.gov/expapi/activities/simulation');
  for (const gran of ['chapter', 'activity'] as const) {
    const CC = value(statements(input, { ...opts, profile: 'cmi5', granularity: gran }));
    const defined = CC.filter(s => (s.context.contextActivities.category ?? []).some(x => x.id === CMI5_CAT));
    assert.ok(
      defined.every(
        s => ['initialized', 'passed', 'failed', 'completed', 'terminated'].includes(verbOf(s)) && s.object.id.includes('/au/'),
      ),
    );
    assert.ok(CC.every(s => s.context.extensions?.[CMI5_SESSION]));
    assert.deepEqual(validateAll(CC), []);
  }
  assert.ok(
    validateAll([...C, ...C.map(s => ({ ...s, id: uuid5(s.id) }))]).some(p => /second passed/.test(p)),
    'a second passed for an AU is a problem',
  );
});

test('cmi5.xml: the course structure, escaped text, AUs that launch the app at their chapter', () => {
  const P1 = cmi5Package(course, { activityBase: opts.activityBase }),
    P2 = cmi5Package(course, { activityBase: opts.activityBase, granularity: 'activity', masteryScore: 0.8 });
  const x1 = P1.files['cmi5.xml'],
    x2 = P2.files['cmi5.xml'];
  assert.ok(
    x1.startsWith(
      '<?xml version="1.0" encoding="utf-8"?>\n<courseStructure xmlns="https://w3id.org/xapi/profiles/cmi5/v1/CourseStructure.xsd">',
    ),
  );
  assert.equal(P1.aus.length, 3, 'one AU per chapter with an id');
  assert.equal(P2.aus.length, 7, 'per activity: one per sim (4) + one for the rest of each chapter (3)');
  assert.ok(x1.includes('Demo circuits &amp; &lt;friends&gt;'), 'text is escaped');
  assert.ok(x1.includes('<url>https://noema-academy.com/?subject=demo-circuits#/ch/ch01</url>'));
  assert.ok(!x1.includes('masteryScore') && x2.includes('masteryScore="0.8"'), 'masteryScore only when asked');
  assert.equal((x2.match(/<block /g) ?? []).length, 3);
  const S5 = C.filter(s => verbOf(s) === 'passed');
  assert.ok(
    S5.every(s => P1.aus.some(a => a.id === s.object.id)),
    'the AU ids of the statements are the AUs of cmi5.xml',
  );
});
