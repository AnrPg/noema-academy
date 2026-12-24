/* P8 — through Claude: an account course, its queue, the check of an answer built on the validator's checks, the merge, and
   the tables shared with the validator (tools/lang_golden.mjs compares every function with the golden fixtures of engine/langcore.js). */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, test } from 'node:test';
import { readCourse } from './lang-course.ts';
import {
  applyAnswer,
  checkAnswer,
  LANGJOBS,
  type LangCourseData,
  newCourse,
  next,
  packagePlan,
  queueTask,
  setLangClock,
  work,
} from './lang-claude.ts';
import { EXERCISE_TYPES, IMPLEMENTED_TYPES } from './validate-rules.ts';

const MINI = path.resolve(new URL('../../../../tests/fixtures/lang-mini', import.meta.url).pathname);
const NOW = Date.UTC(2026, 11, 24, 9, 30);
const mini = (): LangCourseData => {
  const read = (rel: string): unknown => {
    const p = path.join(MINI, rel);
    return fs.existsSync(p) ? (JSON.parse(fs.readFileSync(p, 'utf8')) as unknown) : null;
  };
  const list = (rel: string): string[] => {
    const p = path.join(MINI, rel);
    return fs.existsSync(p)
      ? fs
          .readdirSync(p)
          .filter(f => f.endsWith('.json'))
          .sort()
      : [];
  };
  return JSON.parse(JSON.stringify(readCourse(read, list))) as LangCourseData;
};

describe('lang-claude', () => {
  beforeEach(() => {
    setLangClock({ now: () => NOW, random: () => 0.5 });
  });

  test('a new account course queues its core first; nothing else is given before it', () => {
    const { record, data } = newCourse({ title: 'Mine', languages: ['DE', 'ar', 'german'], depth: { de: 2 } });
    assert.match(record.id, /^u-mine-[a-z]{4}$/);
    assert.deepEqual(data.course.languages, ['de', 'ar']);
    assert.deepEqual(data.course.defaults?.depth, { de: 2, ar: 3 });
    assert.equal(record.tasks?.[0]?.id, 'core');
    queueTask(record, LANGJOBS.KIND.node, { node: 'n1', lang: 'de' });
    assert.equal(next(record, { want: 'node' }), null);
    assert.equal((next(record) as { id: string }).id, 'core');
    assert.equal(work(record).queued.length, 2);
  });

  test('the check of a node: the validator’s forms check and the facade (D14)', () => {
    const data = mini(),
      code = data.course.languages[0] ?? '',
      nid = Object.keys(data.langs[code]?.lexicon ?? {})[0] ?? '';
    const lexicon = JSON.parse(JSON.stringify(data.langs[code]?.lexicon[nid])) as { lexemes: Record<string, unknown>[] };
    delete data.langs[code]?.lexicon[nid];
    const task = { id: `node:${nid}:${code}`, kind: LANGJOBS.KIND.node, node: nid, lang: code, status: 'queued' };
    const rec = { id: data.course.id, title: 'x', languages: data.course.languages, rev: 0, updated: '', tasks: [task], log: [] };
    assert.deepEqual(checkAnswer(rec, data, task, { lexicon }), []);
    const x = lexicon.lexemes[0] ?? {};
    x.forms = { ...(x.forms as object), 'N;QQQ': 'x' };
    const e = checkAnswer(rec, data, task, { lexicon });
    assert.ok(
      e.some(m => /cell N;QQQ: unknown tag “QQQ”/.test(m)),
      e.join('\n'),
    );
    assert.match(applyAnswer(rec, data, task, { lexicon: { lexemes: [] } }) ?? '', /0 words/);
    assert.equal(rec.tasks[0]?.status, 'done');
  });

  test('the playbook’s batches name their field', () => {
    const plan = packagePlan(mini(), 'fa', 'fusional');
    assert.ok(plan.batches.some(b => b.kind === 'field' && typeof b.field === 'string'));
  });

  test('the exercise types the runtime makes are types a grammar page may ask for', () => {
    for (const t of IMPLEMENTED_TYPES) assert.ok(EXERCISE_TYPES.has(t), t);
  });
});
