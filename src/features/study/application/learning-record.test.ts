/* ⋮ › Export learning record (xAPI) and the cmi5 course package (from engine/app/study.js, TD-13 A/B): the account id as the
   actor, the pack's own chapters, nothing when there is no writer or nothing to export. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cmi5Package, xapiRecord, type RecordDeps, type XapiWriter } from './learning-record.ts';

const asked: unknown[] = [];
const writer: XapiWriter = {
  subjectRecord: o => {
    asked.push(o);
    return o.attempts ? { name: 'rec.json', file: { statements: [1] } } : null;
  },
  subjectCmi5: o => ({ name: 'course.zip', files: { pack: o.pack } }),
  zip: () => Promise.resolve(new Blob(['zip'])),
};
const deps = (w: XapiWriter | null, attempts: unknown = [{ a: 1 }]): RecordDeps => ({
  writer: () => w,
  attempts: () => Promise.resolve({ attempts, answers: {} }),
  site: 'https://x',
  now: () => 42,
});
const subject = { id: 's', pack: { subject: { id: 's' } }, chapters: [], account: 'acc-1' };

test('xapiRecord: the record as JSON, the account id as the actor, the time of the clock', async () => {
  const f = await xapiRecord(deps(writer), subject);
  assert.equal(f?.name, 'rec.json');
  assert.equal(f.blob.type, 'application/json');
  assert.deepEqual(JSON.parse(await f.blob.text()), { statements: [1] });
  assert.deepEqual(asked.at(-1), {
    attempts: [{ a: 1 }],
    answers: {},
    pack: subject.pack,
    chapters: [],
    accountId: 'acc-1',
    site: 'https://x',
    now: 42,
  });
  assert.equal(await xapiRecord(deps(writer, null), subject), null, 'nothing to export yet');
  assert.equal(await xapiRecord(deps(null), subject), null, 'no writer on the page');
});

test('cmi5Package: the course structure zipped', async () => {
  const f = await cmi5Package(deps(writer), subject);
  assert.equal(f?.name, 'course.zip');
  assert.equal(await f.blob.text(), 'zip');
  assert.equal(await cmi5Package(deps(null), subject), null);
});
