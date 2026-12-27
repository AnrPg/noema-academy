import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { DEFAULT_CHANNELS, NOTIFY_KINDS } from './notify.ts';

// Every SQL file of noema-api runs on each deploy in file order, so the deliveries of a notification come from the LAST
// `create or replace function inst.notification_plan` (010, then 090, generated from DEFAULT_CHANNELS: phase-4 review
// S1-22). Its default list must be the kinds whose DEFAULT_CHANNELS send e-mail, so that a person who never chose gets
// what the memory adapter and the screens promise. A redefinition copied from an older file would silently drop kinds
// (review R1-01), so no other file defines it.

const DIR = new URL('../../cloud/sql/institutions/', import.meta.url);

const lastPlan = (): { file: string; body: string } => {
  let found: { file: string; body: string } | null = null;
  for (const file of readdirSync(DIR)
    .filter(f => f.endsWith('.sql'))
    .sort()) {
    const sql = readFileSync(new URL(file, DIR), 'utf8');
    const parts = sql.split(/create or replace function inst\.notification_plan\(\)/i);
    if (parts.length > 1) found = { file, body: (parts[parts.length - 1] ?? '').split(/\nend \$\$;/)[0] ?? '' };
  }
  assert.ok(found, 'no SQL file defines inst.notification_plan()');
  return found;
};

test('the last inst.notification_plan() in file order e-mails exactly the kinds of DEFAULT_CHANNELS', () => {
  const { file, body } = lastPlan();
  const m = /new\.kind in \(([^)]*)\) then '\["email"\]'::jsonb else '\[\]'::jsonb/.exec(body);
  assert.ok(m, `${file}: the default list of inst.notification_plan() is not in the expected form`);
  const inSql = [...(m[1] ?? '').matchAll(/'([^']+)'/g)].map(x => x[1] ?? '').sort();
  const promised = NOTIFY_KINDS.filter(k => DEFAULT_CHANNELS[k].includes('email')).sort();
  assert.deepEqual(inSql, promised, `${file}: inst.notification_plan() differs from DEFAULT_CHANNELS`);
  // the SQL default knows e-mail alone: no kind may promise push before the person chooses
  assert.deepEqual(
    NOTIFY_KINDS.filter(k => DEFAULT_CHANNELS[k].some(c => c !== 'email')),
    [],
  );
});

test('only 010 (which makes the trigger) and the generated 090 define inst.notification_plan()', () => {
  const files = readdirSync(DIR)
    .filter(f => f.endsWith('.sql'))
    .filter(f => /create or replace function inst\.notification_plan\(\)/i.test(readFileSync(new URL(f, DIR), 'utf8')));
  assert.deepEqual(files.sort(), ['010_notify.sql', '090_policies.sql']);
});

test('the kinds that the SQL files add to notifications_kind_check are NOTIFY_KINDS', () => {
  // each file adds its kinds to the check (010 has the first ones); together they must be NOTIFY_KINDS
  const all = new Set<string>();
  for (const file of readdirSync(DIR)
    .filter(f => f.endsWith('.sql'))
    .sort()) {
    const sql = readFileSync(new URL(file, DIR), 'utf8');
    for (const m of sql.matchAll(/notifications_kind_check'\)\s*\|\|\s*array\[([^\]]*)\]/g))
      for (const k of (m[1] ?? '').matchAll(/'([^']+)'/g)) all.add(k[1] ?? '');
  }
  const base = readFileSync(new URL('010_notify.sql', DIR), 'utf8');
  const first = /kind\s+text not null check \(kind in \(([^)]*)\)\)/.exec(base);
  assert.ok(first, '010_notify.sql: the first kinds are not in the expected form');
  for (const k of (first[1] ?? '').matchAll(/'([^']+)'/g)) all.add(k[1] ?? '');
  assert.deepEqual([...all].sort(), [...NOTIFY_KINDS].sort());
});
