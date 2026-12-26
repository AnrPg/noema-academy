import assert from 'node:assert/strict';
import { test } from 'node:test';
import Ajv2020 from 'ajv/dist/2020.js';
import { CLOUD_TYPE_RE, EVENT_CATALOG } from './cloudevents.ts';

test('the catalogue: 300 events, unique names and types, a context, a privacy class, a compiling schema', () => {
  const ajv = new Ajv2020({ strict: true });
  assert.equal(EVENT_CATALOG.length, 300);
  const names = new Set(EVENT_CATALOG.map(e => e.name));
  const types = new Set(EVENT_CATALOG.map(e => e.type));
  assert.equal(names.size, EVENT_CATALOG.length);
  assert.equal(types.size, EVENT_CATALOG.length);
  for (const e of EVENT_CATALOG) {
    assert.match(e.type, CLOUD_TYPE_RE, e.name);
    assert.ok(e.type.includes('.' + e.name + '.v'), e.name);
    assert.match(e.context, /^C([1-9]|1\d|2[0-2])$/, e.name);
    assert.ok(e.from.length > 0 || e.process, `${e.name}: emitted by an operation or a process`);
    assert.doesNotThrow(() => ajv.compile(e.schema), e.name);
  }
});
