import assert from 'node:assert/strict';
import { test } from 'node:test';
import { asideKey, forgetAside, keepLive, openKept, type KeptStore } from './kept-phases.ts';

type Ph = { title: string; minutes: number };
const KEY = 'noema.inst.plan.edit:p:t:plan1';

function store(): KeptStore & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: k => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
    removeItem: k => void map.delete(k),
  };
}
const ph = (title: string, minutes = 5): Ph => ({ title, minutes });

test('live edits of the revision read come back as unsaved phases', () => {
  const s = store();
  keepLive(s, KEY, 4, [ph('mine')]);
  const o = openKept<Ph>(s, KEY, { revision: 4, draft: true });
  assert.deepEqual(o.restored, [ph('mine')]);
  assert.equal(o.aside, null);
  assert.ok(s.map.has(KEY));
});

test('live edits of an older revision move aside and are offered, never restored', () => {
  const s = store();
  keepLive(s, KEY, 4, [ph('mine')]);
  const o = openKept<Ph>(s, KEY, { revision: 5, draft: true });
  assert.equal(o.restored, null);
  assert.deepEqual(o.aside, { revision: 4, phases: [ph('mine')] });
  assert.ok(!s.map.has(KEY));
  assert.ok(s.map.has(asideKey(KEY)));
});

test('edits of a plan that is no longer a draft are set aside even at its revision', () => {
  const s = store();
  keepLive(s, KEY, 5, [ph('mine')]);
  const o = openKept<Ph>(s, KEY, { revision: 5, draft: false });
  assert.equal(o.restored, null);
  assert.equal(o.aside?.revision, 5);
});

test('R4-02: aside pending, then edit and Save: the saved edits are gone, the aside phases stay until answered', () => {
  const s = store();
  keepLive(s, KEY, 4, [ph('old mine')]);
  openKept<Ph>(s, KEY, { revision: 5, draft: true });
  // the person edits the saved phases instead of answering: live edits, the aside record untouched
  keepLive(s, KEY, 5, [ph('EDIT B')]);
  assert.match(s.map.get(asideKey(KEY)) ?? '', /old mine/);
  // Save succeeds (revision 6): the live record is cleared
  keepLive(s, KEY, 6, null);
  assert.ok(!s.map.has(KEY));
  const o = openKept<Ph>(s, KEY, { revision: 6, draft: true });
  assert.equal(o.restored, null, 'the saved edits never come back as unsaved');
  assert.deepEqual(o.aside?.phases, [ph('old mine')], 'the question is about the phases set aside, not the saved ones');
});

test('R4-02: aside pending, then edit and Discard: the discarded edits never come back', () => {
  const s = store();
  keepLive(s, KEY, 4, [ph('old mine')]);
  openKept<Ph>(s, KEY, { revision: 5, draft: true });
  keepLive(s, KEY, 5, [ph('EDIT C')]);
  keepLive(s, KEY, 5, null);
  const o = openKept<Ph>(s, KEY, { revision: 5, draft: true });
  assert.equal(o.restored, null);
  assert.doesNotMatch(JSON.stringify(o.aside), /EDIT C/);
});

test('the question is asked once: after Keep mine, Copy or Take the saved ones, the aside record is gone', () => {
  const s = store();
  keepLive(s, KEY, 4, [ph('old mine')]);
  openKept<Ph>(s, KEY, { revision: 5, draft: true });
  forgetAside(s, KEY);
  assert.deepEqual(openKept<Ph>(s, KEY, { revision: 5, draft: true }), { restored: null, aside: null });
});

test('Keep mine: the aside phases become live edits of the revision now and come back as unsaved', () => {
  const s = store();
  keepLive(s, KEY, 4, [ph('old mine')]);
  const o = openKept<Ph>(s, KEY, { revision: 5, draft: true });
  forgetAside(s, KEY);
  keepLive(s, KEY, 5, o.aside?.phases ?? null);
  assert.deepEqual(openKept<Ph>(s, KEY, { revision: 5, draft: true }), { restored: [ph('old mine')], aside: null });
});

test('newer live edits of an old revision replace an older aside record', () => {
  const s = store();
  keepLive(s, KEY, 3, [ph('oldest')]);
  openKept<Ph>(s, KEY, { revision: 4, draft: true });
  keepLive(s, KEY, 4, [ph('newer')]);
  const o = openKept<Ph>(s, KEY, { revision: 6, draft: true });
  assert.deepEqual(o.aside, { revision: 4, phases: [ph('newer')] });
});

test('minutes still being typed come back as NaN; a record that cannot be read is removed', () => {
  const s = store();
  keepLive(s, KEY, 2, [ph('typing', NaN)]);
  const o = openKept<Ph>(s, KEY, { revision: 2, draft: true });
  assert.ok(Number.isNaN(o.restored?.[0]?.minutes));
  s.map.set(KEY, '{not json');
  s.map.set(asideKey(KEY), JSON.stringify({ phases: [] }));
  assert.deepEqual(openKept<Ph>(s, KEY, { revision: 2, draft: true }), { restored: null, aside: null });
  assert.equal(s.map.size, 0);
});
