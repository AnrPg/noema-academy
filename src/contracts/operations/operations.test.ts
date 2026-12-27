import assert from 'node:assert/strict';
import { test } from 'node:test';
import Ajv2020 from 'ajv/dist/2020.js';
import { EVENT_NAMES, eventEntry } from '../events/cloudevents.ts';
import { OPERATIONS, checkDescriptor, checkValue, createOperationRegistry, defaultRegistry, unknownKeywords } from './index.ts';
import type { OperationDescriptor } from './descriptor.ts';

test('every descriptor is valid: unique name, schemas in the subset and real JSON Schema 2020-12 (ajv strict)', () => {
  const ajv = new Ajv2020({ strict: true, allErrors: true });
  const seen = new Set<string>();
  for (const d of OPERATIONS) {
    assert.ok(!seen.has(d.name), 'duplicate ' + d.name);
    seen.add(d.name);
    assert.deepEqual(checkDescriptor(d, EVENT_NAMES), [], d.name);
    for (const s of [d.input, d.output]) {
      assert.deepEqual(unknownKeywords(s), [], d.name);
      assert.doesNotThrow(() => ajv.compile(s), d.name);
    }
    for (const ex of d.examples) {
      const issues = checkValue(d.input, ex.input);
      if (ex.error === 'input.invalid') assert.ok(issues.length, d.name + ': an invalid example must fail');
      else assert.deepEqual(issues, [], `${d.name}: example "${ex.title}"`);
      if (ex.output !== undefined) assert.ok(ajv.validate(d.output, ex.output), `${d.name}: example output`);
    }
  }
  assert.ok(OPERATIONS.length >= 10);
});

test('CQS: a command or a job emits ≥ 1 event, a query none; the event names exist and name the operation', () => {
  for (const d of OPERATIONS) {
    if (d.kind === 'query') assert.equal(d.emits.length, 0, d.name);
    else assert.ok(d.emits.length >= 1, d.name);
    for (const e of d.emits) {
      const entry = eventEntry(e);
      assert.ok(entry, `${d.name}: unknown event ${e}`);
      assert.ok(entry.from.includes(d.name) || entry.process || entry.from.length === 0, `${d.name}: ${e} does not list it`);
    }
  }
});

test('the registry refuses broken descriptors', () => {
  const r = createOperationRegistry({ events: EVENT_NAMES });
  const good = OPERATIONS.find(d => d.name === 'jobs.cancel') as OperationDescriptor;
  assert.ok(r.register(good).ok);
  assert.equal(r.register(good).ok, false, 'twice');
  const bad = (patch: Partial<OperationDescriptor>): string => {
    const x = createOperationRegistry({ events: EVENT_NAMES }).register({ ...good, ...patch });
    return x.ok ? '' : x.error.code;
  };
  assert.equal(bad({ emits: [] }), 'ops.invalid_descriptor');
  assert.equal(bad({ kind: 'query' }), 'ops.invalid_descriptor');
  assert.equal(bad({ name: 'Bad Name' }), 'ops.invalid_descriptor');
  assert.equal(bad({ emits: ['NoSuchEvent'] }), 'ops.invalid_descriptor');
  assert.equal(bad({ input: { type: 'object', oneOf: [] } }), 'ops.invalid_descriptor');
});

test('describe, search and list are deterministic', () => {
  const r = defaultRegistry();
  assert.equal(r.describe('ops.describe').ok, true);
  const miss = r.describe('ops.nope');
  assert.equal(miss.ok ? '' : miss.error.code, 'ops.unknown');
  const names = r.list().map(d => d.name);
  assert.deepEqual(names, [...names].sort());
  const s = r.search({ q: 'setting' });
  assert.equal(s.operations[0]?.name.includes('setting'), true);
  assert.deepEqual(r.search({ q: 'setting' }), s);
  assert.ok(r.search({ kind: 'command' }).operations.every(o => o.kind === 'command'));
  assert.equal(r.search({ q: 'zzzz' }).total, 0);
});

test('the input checker: types, required, enum, ranges, patterns, no extra properties', () => {
  const s = {
    type: 'object',
    properties: {
      a: { type: 'integer', minimum: 1, maximum: 3 },
      b: { enum: ['x', 'y'] },
      c: { type: 'string', pattern: '^z' },
      d: { type: 'array', items: { type: 'string' }, maxItems: 1 },
    },
    required: ['a'],
    additionalProperties: false,
  };
  assert.deepEqual(checkValue(s, { a: 2, b: 'x', c: 'zz', d: ['q'] }), []);
  const rules = checkValue(s, { a: 4, b: 'q', c: 'y', d: ['q', 1], e: 1 }).map(i => i.rule + i.path);
  assert.deepEqual(rules.sort(), ['additionalProperties/e', 'enum/b', 'maxItems/d', 'maximum/a', 'pattern/c', 'type/d/1'].sort());
  assert.deepEqual(
    checkValue(s, {}).map(i => i.rule),
    ['required'],
  );
  assert.deepEqual(
    checkValue(s, 3).map(i => i.rule),
    ['type'],
  );
  assert.deepEqual(checkValue({ type: 'number' }, 2), [], 'an integer is a number');
});

test('an operation that takes expectedRevision or revision declares its concurrency, so If-Match and the SDK apply (phase-3 review S1-19, round 2 S1R2-10)', () => {
  const missing = OPERATIONS.filter(d => {
    const props = (d.input as { properties?: Record<string, unknown> }).properties ?? {};
    return ('expectedRevision' in props || 'revision' in props) && d.concurrency?.expectedRevision !== true;
  }).map(d => d.name);
  assert.deepEqual(missing, []);
});

test('the learning loop’s registry holds the learner’s and the helpers’ operations alone (phase-3 review S1-14)', async () => {
  const { learnerRegistry } = await import('./learner-registry.ts');
  const names = learnerRegistry()
    .list()
    .map(d => d.name);
  assert.ok(names.length > 20);
  assert.deepEqual(
    names.filter(n => !/^(learn|agents)\./.test(n) && n !== 'library.tag_distractor'),
    [],
  );
  const all = new Set(
    defaultRegistry()
      .list()
      .map(d => d.name),
  );
  assert.ok(
    names.every(n => all.has(n)),
    'each is in the full registry too',
  );
});

test('no wellbeing operation an agent may call queues an item for the managers, who may not see wellbeing data (phase-4 review S1-14)', () => {
  const byAgents = OPERATIONS.filter(d => d.context === 'C16' && /wellbeing/.test(d.name) && d.audiences.includes('agent'));
  assert.ok(byAgents.some(d => d.name === 'agents.scan_wellbeing'));
  for (const d of byAgents) assert.notEqual(d.risk?.humanOversight, 'review', d.name);
});
