/** The learning record's files (src/features/study/application/learning-record.ts) over the xAPI adapter, a fake archive and a manual clock. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { manualClock } from '../adapters/memory/clock.ts';
import { subjectCmi5, subjectRecord, xapiRecordFormat } from '../adapters/xapi/subject.ts';
import { learningRecordExport } from '../features/study/application/learning-record.ts';
import type { XapiInput } from '../features/study/domain/events/xapi.ts';
import { NoemaError } from '../kernel/errors.ts';
import { err, ok } from '../kernel/result.ts';
import type { ArchiveWriter } from '../ports/learning-record.ts';

const answers = [{ id: 'evt-1', exercise: 'ch01-e1', ok: true, t: 1000 }];
const zipped: Record<string, string>[] = [];
const archive: ArchiveWriter = {
  zip: files => {
    zipped.push({ ...files });
    return Promise.resolve(ok(new Uint8Array([80, 75])));
  },
};
const make = (input: XapiInput, a: ArchiveWriter = archive) =>
  learningRecordExport({
    log: { xapi: () => Promise.resolve(ok(input)) },
    format: xapiRecordFormat(),
    archive: a,
    clock: manualClock(5000),
  });
const subject = {
  id: 'demo',
  pack: { title: 'Demo', language: 'en' },
  chapters: [{ id: 'ch01', title: 'One' }],
  accountId: 'u1',
  site: 'https://x.org/',
};

test('record: the log’s attempts and answers as <id>.xapi.json, at the clock’s time; null when nothing is recorded', async () => {
  const r = await make({ attempts: [], answers }).record(subject);
  assert.ok(r.ok && r.value);
  const want = subjectRecord({
    answers,
    pack: { title: 'Demo', language: 'en', id: 'demo' },
    chapters: subject.chapters,
    accountId: 'u1',
    site: 'https://x.org/',
    now: 5000,
  });
  assert.ok(want.ok && want.value);
  assert.equal(r.value.name, 'demo.xapi.json');
  assert.equal(r.value.type, 'application/json');
  assert.equal(new TextDecoder().decode(r.value.bytes), JSON.stringify(want.value.file, null, 1));
  const none = await make({ attempts: [], answers: [] }).record(subject);
  assert.ok(none.ok && none.value === null);
});

test('course: cmi5.xml zipped by the archive writer as <id>.cmi5.zip; a missing writer is files.no_writer', async () => {
  const r = await make({ attempts: [], answers: [] }).course(subject);
  assert.ok(r.ok);
  assert.equal(r.value.name, 'demo.cmi5.zip');
  assert.equal(r.value.type, 'application/zip');
  assert.deepEqual(
    zipped.at(-1),
    subjectCmi5({ pack: { title: 'Demo', language: 'en', id: 'demo' }, chapters: subject.chapters, site: 'https://x.org/' }).files,
  );
  const none = await make(
    { attempts: [], answers: [] },
    { zip: () => Promise.resolve(err(new NoemaError('files.no_writer', 'no'))) },
  ).course(subject);
  assert.ok(!none.ok && none.error.code === 'files.no_writer');
});
