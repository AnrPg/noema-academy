/// <reference types="node" />
/**
 * JSON parameters reach PostgreSQL once encoded. The `postgres` driver encodes a parameter that PostgreSQL types as jsonb
 * with JSON.stringify again, so JSON text bound to `$n` or `$n::jsonb` is stored as one JSON string (the outbox's events
 * were, and the dispatcher rolled back every second: 071_json_params.sql). The adapters cast it through text,
 * `($n::text)::jsonb`. The first test reads every adapter; the second runs on a real PostgreSQL when
 * NOEMA_TEST_DATABASE_URL is set (tests/rls_isolation.py starts one and runs this file).
 */
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { pgClient } from './client.ts';
import { pgOutbox } from './dispatch.ts';
import type { CloudEvent } from '../../contracts/events/cloudevents.ts';

const dir = new URL('.', import.meta.url);

test('no adapter binds a parameter straight to jsonb (the text step is needed)', () => {
  const bare: string[] = [];
  for (const f of readdirSync(dir).filter(n => n.endsWith('.ts') && !n.endsWith('.test.ts'))) {
    const lines = readFileSync(new URL(f, dir), 'utf-8').split('\n');
    lines.forEach((l, i) => {
      if (/(?<!\()\$\d+::jsonb/.test(l)) bare.push(`${f}:${String(i + 1)}`);
    });
  }
  assert.deepEqual(bare, []);
});

test('the outbox insert casts its event through text', () => {
  const src = readFileSync(new URL('dispatch.ts', dir), 'utf-8');
  assert.match(src, /insert into inst\.outbox \([^)]*\) values \(\$1, \$2, \$3, \$4, \(\$5::text\)::jsonb\)/);
});

test('pgmq.send names its delay as an integer (pgmq 1.5 also has send(text, jsonb, timestamptz) and send(text, jsonb, jsonb))', () => {
  const src = readFileSync(new URL('dispatch.ts', dir), 'utf-8');
  assert.match(src, /pgmq\.send\(\$1, \(\$2::text\)::jsonb, \$3::integer\)/);
});

const url = process.env['NOEMA_TEST_DATABASE_URL'];
if (!url) {
  test('the outbox keeps an event as an object: postgres (skipped: no NOEMA_TEST_DATABASE_URL)', { skip: true }, () => undefined);
} else {
  const db = pgClient(url, { application: 'noema-test' });
  after(() => db.end());
  test('the outbox keeps an event as an object and reads it back as one: postgres', async () => {
    const id = `ev_json_params_${String(Date.now())}`;
    const e = {
      specversion: '1.0',
      id,
      source: '/noema/test',
      type: 'noema.test.JsonParamsChecked.v1',
      time: new Date().toISOString(),
      datacontenttype: 'application/json',
      data: { ok: true },
    } as unknown as CloudEvent;
    await pgOutbox(db).append([e]);
    const kind = await db.query<{ k: string }>('select jsonb_typeof(event) as k from inst.outbox where event_id = $1', [id]);
    assert.equal(kind[0]?.k, 'object');
    const row = (await pgOutbox(db).pending(1000)).find(r => (r.event as { id?: string }).id === id);
    assert.equal(row?.event.type, 'noema.test.JsonParamsChecked.v1');
  });
}
