/* The courses through Claude over fakes of their ports (docs/LANGUAGES.md §7.4, §10.1, §10.2): the records, where an
   account course's content lives (the device, the newer cloud copy), the packages laid over a course, the three ways a
   task is answered (the key, the Claude app's inbox, a paste) and what each one stores. The model and the inbox are asked
   through the real in-lesson Claude (claude.ts) over fakes of its ports. The course rules are a small fake: the real ones
   are the language runtime (src/features/languages/domain), checked by tests/lang_claude.js. */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { ok } from '../../../kernel/result.ts';
import type { Clock, TimerHandle } from '../../../ports/clock.ts';
import type { CourseAi, LangCourseData, LangJobsCore, LangRecord, LangTask } from '../../../ports/lang-courses.ts';
import type { KeyValueStore } from '../../../ports/storage.ts';
import { claudeService, type ClaudeCore } from './claude.ts';
import { courseJobs, type CourseJobsDeps } from './course-jobs.ts';

/** A row of the connector's inbox as the cloud lists it. */
interface InboxRow {
  readonly key: string;
  readonly value: string;
  readonly updated_at?: string;
}

const ACC = 'u_1';

function mapKv(m: Map<string, string>): KeyValueStore {
  return {
    get: k => ok(m.get(k) ?? null),
    set: (k, v) => {
      m.set(k, v);
      return ok(undefined);
    },
    delete: k => {
      m.delete(k);
      return ok(undefined);
    },
    keys: (p = '') => ok([...m.keys()].filter(k => k.startsWith(p))),
  };
}

/** timers that run when the test says */
function clock(): Clock & { run(): void } {
  const due: (() => void)[] = [];
  return {
    now: () => Date.UTC(2026, 11, 23),
    today: () => '2026-12-23' as never,
    timeZone: () => 'UTC',
    setTimeout: f => {
      due.push(f);
      return due.length as unknown as TimerHandle;
    },
    clearTimeout: () => undefined,
    setInterval: () => 0 as unknown as TimerHandle,
    clearInterval: () => undefined,
    sleep: () => Promise.resolve(),
    onDayChange: () => () => undefined,
    run() {
      for (const f of due.splice(0)) f();
    },
  };
}

/** the course rules, as far as the service calls them: an answer { add: n } adds n nodes; { bad: true } is refused */
function core(): LangJobsCore {
  const byId = (r: LangRecord, id: string): LangTask | null => r.tasks?.find(t => t.id === id && t.status === 'queued') ?? null;
  return {
    LANGJOBS: {
      KIND: { core: 'lang.core', node: 'lang.node', function: 'lang.function', compare: 'lang.compare', refill: 'lang.refill' },
      FORMAT: 'noema.langjobs/v1',
      IN: 'a:langin:',
    },
    langEmptyPatch: c => ({ course: c, rev: 0, add: 0 }),
    langApplyPatch: (d, p) => ({
      ...d,
      nodes: [...(d['nodes'] as unknown[]), ...Array.from({ length: Number(p['add'] ?? 0) }, () => 'p')],
    }),
    langPackPath: (c, code) => `langs/${c}.lang-${code}.json`,
    langApplyPackage: (d, p) => {
      if (p.code === 'xx') throw new Error('a broken package');
      return { ...d, course: { ...d.course, added: { ...(d.course['added'] as object), [p.code]: { name: p['name'] } } } };
    },
    applyLangAnswer(rec, data, task, ans, o) {
      const n = (ans as { add: number }).add;
      task.status = 'done';
      if (o?.patch) (o.patch as Record<string, unknown>)['add'] = Number(o.patch['add'] ?? 0) + n;
      else (data['nodes'] as unknown[]).push(...Array.from({ length: n }, () => 'n'));
      data.rev = (data.rev ?? 1) + 1;
      return `${task.id}: ${n} nodes`;
    },
    langTaskById: byId,
    langTaskSpec: (_r, _d, t) => ({ title: t.id, system: 's', prompt: 'p', schema: {} }),
    checkLangAnswer: (_r, _d, _t, ans) => ((ans as { bad?: boolean } | null)?.bad ? ['refused: bad'] : []),
    langNext: r => r.tasks?.find(t => t.status === 'queued') ?? null,
    langTaskText: (_r, _d, t, o) => `task ${t.id} (${o.mode})`,
    langWork: r => ({
      queued: (r.tasks ?? []).filter(t => t.status === 'queued'),
      claimed: [],
      done: (r.tasks ?? []).filter(t => t.status === 'done').length,
      refused: 0,
    }),
    langNewCourse: o => ({
      record: {
        id: 'u-mine',
        format: 'noema.langjobs/v1',
        origin: 'account',
        title: o.title,
        languages: o.languages,
        rev: 1,
        tasks: [{ id: 'core', kind: 'lang.core', status: 'queued' }],
      },
      data: { rev: 1, course: { id: 'u-mine', account: true }, nodes: [] },
    }),
    langQueue: (r, kind, req) => {
      const t = { id: `${kind}:${(r.tasks ?? []).length}`, kind, status: 'queued', ...(req as object) };
      (r.tasks ??= []).push(t);
      return t;
    },
    langLibraryRecord: c => ({ id: (c as { id: string }).id, format: 'noema.langjobs/v1', origin: 'library', tasks: [] }),
    langRefillRequest: (_c, _l, code, fn) => ({ lang: code, fn }),
    langMessage: (r, o) => `message ${r.id} ${o?.count ?? 0}`,
  };
}

function setup(
  o: {
    signedIn?: boolean;
    rows?: InboxRow[];
    cloud?: Record<string, unknown>;
    device?: Record<string, unknown>;
    library?: LangCourseData[];
  } = {},
) {
  const m = new Map<string, string>(),
    device = new Map<string, unknown>(Object.entries(o.device ?? {})),
    files = new Map<string, unknown>(Object.entries(o.cloud ?? {})),
    log: string[] = [],
    rows = [...(o.rows ?? [])],
    merged: string[] = [],
    clk = clock(),
    llm: unknown[] = [];
  const deps: CourseJobsDeps = {
    kv: mapKv(m),
    synced: {
      set: (k, v) => {
        m.set(k, v);
        log.push('set ' + k.split(':').slice(2).join(':'));
      },
      delete: k => {
        m.delete(k);
        log.push('delete ' + k.split(':').slice(2).join(':'));
      },
    },
    device: {
      get: k => Promise.resolve(device.get(k)),
      put: (k, v) => {
        device.set(k, v);
        return Promise.resolve();
      },
    },
    cloud: {
      signedIn: a => !!o.signedIn && a === ACC,
      get: p => Promise.resolve(files.get(p) ?? null),
      put: (p, v) => {
        files.set(p, v);
        return Promise.resolve();
      },
      remove: ps => {
        for (const p of ps) files.delete(p);
        log.push('remove ' + ps.join());
        return Promise.resolve();
      },
      push: () => {
        log.push('push');
        return Promise.resolve();
      },
    },
    llm: { hasKey: () => true },
    ai: claudeService({
      llm: {
        provider: () => 'claude',
        json: x => {
          const a = llm.shift();
          if (a instanceof Error) return Promise.reject(a);
          if (x.validate?.(a as never).length) x.onRepair?.(['x']);
          return Promise.resolve({ data: a as never, provider: 'claude' });
        },
        parseJSON: t => JSON.parse(t) as unknown,
      },
      inbox: {
        signedIn: a => !!o.signedIn && a === ACC,
        rows: prefix =>
          Promise.resolve(
            rows.filter(r => r.key.startsWith(prefix)).map(r => ({ key: r.key, value: r.value, updatedAt: r.updated_at ?? '' })),
          ),
        remove: k => {
          rows.splice(
            rows.findIndex(r => r.key === k),
            1,
          );
          log.push('drop ' + k);
          return Promise.resolve();
        },
        pull: () => Promise.resolve(),
        push: () => {
          log.push('push');
          return Promise.resolve();
        },
      },
      clock: clk,
      core: () => core() as unknown as ClaudeCore,
      report: (where, e) => log.push('report ' + where + ': ' + (e instanceof Error ? e.message : String(e))),
    }) as unknown as CourseAi, // the same records, read through the course jobs' narrower shapes
    library: () => Promise.resolve(o.library ?? []),
    core,
    clock: clk,
    visible: () => true,
    t: (k, p) => k + (p ? ' ' + JSON.stringify(p) : ''),
    errText: e => (e instanceof Error ? e.message : String(e)),
    toast: x => log.push('toast ' + x),
    report: (e, where) => log.push('report ' + where + ': ' + (e instanceof Error ? e.message : String(e))),
  };
  const J = courseJobs(deps);
  J.onMerged((_a, cid) => merged.push(cid));
  return { J, m, device, files, log, rows, merged, clk, llm };
}

describe('the courses through Claude', () => {
  test('a new account course: its record (synced), its content on the device and in the cloud, at its revision', async () => {
    const s = setup({ signedIn: true });
    const { record } = await s.J.create(ACC, {
      title: 'Mine',
      languages: ['de'],
      explainLang: 'en',
      depth: { de: 3 },
      knownLanguages: [],
      provider: 'claudeapp',
    });
    assert.equal(record.id, 'u-mine');
    assert.deepEqual(
      s.J.records(ACC).map(r => r.id),
      ['u-mine'],
    );
    assert.equal(s.J.getRec(ACC, 'u-mine')?.rev, 1);
    assert.ok(s.device.get('langcourse|u_1|u-mine'), 'the device copy (never "<acc>|…": those are subject packs)');
    assert.ok(s.files.get('langs/u-mine.json'));
    assert.ok(s.log.includes('push'));
  });

  test('the content: the device copy, or the newer cloud copy when the record says the device is behind', async () => {
    const rec = { id: 'c', format: 'noema.langjobs/v1', origin: 'account', rev: 3 };
    const s = setup({
      signedIn: true,
      device: { 'langcourse|u_1|c': { rev: 2, course: { id: 'c' }, nodes: [] } },
      cloud: { 'langs/c.json': { rev: 3, course: { id: 'c' }, nodes: [1] } },
    });
    s.J.putRec(ACC, rec);
    const d = await s.J.loadContent(ACC, 'c');
    assert.equal(d.rev, 3);
    assert.equal((s.device.get('langcourse|u_1|c') as { rev: number }).rev, 3, 'the newer copy is kept on the device');
    const off = setup();
    await assert.rejects(() => off.J.loadContent('local', 'c'), /lang\.claude\.notHereSignIn/);
  });

  test('packages: laid over the course (a broken one is left out and reported), cached by the record time, again after a merge', async () => {
    const s = setup({
      signedIn: true,
      cloud: { 'langs/lib.lang-de.json': { code: 'de', name: 'German' }, 'langs/lib.lang-xx.json': { code: 'xx' } },
    });
    s.m.set('noema1:u_1:a:langpack:lib:de', JSON.stringify({ code: 'de', at: 't1' }));
    s.m.set('noema1:u_1:a:langpack:lib:xx', JSON.stringify({ code: 'xx', at: 't1' }));
    const base: LangCourseData = { course: { id: 'lib' }, nodes: [] };
    const d = await s.J.withPackages(ACC, 'lib', base);
    assert.deepEqual(Object.keys(d.course['added'] as object), ['de']);
    assert.equal(base.course['added'], undefined, 'the course it was given is unchanged');
    assert.ok(s.log.some(l => l.startsWith('report lang.jobs.package')));
    assert.deepEqual((s.device.get('langpack|u_1|lib:de') as { at: string }).at, 't1');
    assert.deepEqual(Object.keys(s.J.withLoadedPackages(ACC, 'lib', base).course['added'] as object), ['de']);
  });

  test('removing a package: the record (synced), the device copy, then the open course forgets it, then the push and the file', async () => {
    const s = setup({ signedIn: true });
    s.m.set('noema1:u_1:a:langpack:lib:de', JSON.stringify({ code: 'de' }));
    await s.J.removePackage(ACC, 'lib', 'de', () => s.log.push('forget'));
    assert.deepEqual(s.log, ['delete a:langpack:lib:de', 'forget', 'push', 'remove langs/lib.lang-de.json']);
    assert.equal(s.device.get('langpack|u_1|lib:de'), null);
  });

  test('📥 a paste: not JSON, refused with its problems, or merged (the open course is told)', async () => {
    const s = setup();
    s.J.putRec('local', {
      id: 'c',
      format: 'noema.langjobs/v1',
      origin: 'account',
      tasks: [{ id: 'core', kind: 'lang.core', status: 'queued' }],
    });
    s.device.set('langcourse|local|c', { rev: 1, course: { id: 'c' }, nodes: [] });
    assert.deepEqual(await s.J.paste('local', 'c', 'core', 'no json'), { errors: ['lang.claude.notJSON'] });
    assert.deepEqual(await s.J.paste('local', 'c', 'core', '{"bad":true}'), { errors: ['refused: bad'] });
    assert.deepEqual(await s.J.paste('local', 'c', 'core', '{"add":2}'), { ok: true, line: 'core: 2 nodes' });
    assert.deepEqual(s.merged, ['c']);
    assert.equal(s.J.getRec('local', 'c')?.rev, 2);
    assert.deepEqual(await s.J.paste('local', 'c', 'core', '{"add":2}'), { errors: ['lang.claude.taskClosedCopy'] });
  });

  test('📋 the task to copy works on a library course with the learner patch', async () => {
    const s = setup({ library: [{ course: { id: 'lib' }, nodes: [] }] });
    const t = s.J.queueRefill('local', { id: 'lib' }, {}, 'de', 'fn.x');
    assert.equal(s.J.getRec('local', 'lib')?.origin, 'library');
    assert.equal(await s.J.copyTask('local', 'lib', t.id), `task ${t.id} (paste)`);
    assert.deepEqual(await s.J.paste('local', 'lib', t.id, '{"add":1}'), { ok: true, line: `${t.id}: 1 nodes` });
    assert.equal((s.device.get('langpatch|local|lib') as { add: number }).add, 1, 'into the private patch, not the library course');
    const d = await s.J.withPatch('local', 'lib', { course: { id: 'lib' }, nodes: [] });
    assert.equal((d['nodes'] as unknown[]).length, 1);
  });

  test('▶ the queue with the key: a failed task is refused with its words, a missing key stops the run', async () => {
    const s = setup();
    s.J.putRec('local', {
      id: 'c',
      format: 'noema.langjobs/v1',
      origin: 'account',
      tasks: ['a', 'b', 'c'].map(id => ({ id, kind: 'lang.node', status: 'queued' })),
    });
    s.device.set('langcourse|local|c', { rev: 1, course: { id: 'c' }, nodes: [] });
    const coded = Object.assign(new Error('model overloaded'), { code: 'ai.overloaded', params: {} });
    s.llm.push({ add: 1 }, coded, new Error('no key'));
    const lines: string[] = [];
    assert.equal(await s.J.runQueue('local', 'c', { onLog: l => lines.push(l) }), 2);
    const tasks = s.J.getRec('local', 'c')?.tasks ?? [];
    assert.deepEqual(
      tasks.map(t => t.status),
      ['done', 'refused', 'refused'],
    );
    assert.deepEqual(tasks[1]?.errorInfo, { code: 'ai.overloaded', params: {} });
    assert.ok(lines.includes('✓ a: 1 nodes') && lines.some(l => l.startsWith('⚠️ c: no key')));
  });

  test('💬 the inbox: each answer checked again and merged, a refused one marked, stale rows dropped, the records pushed first', async () => {
    const rows: InboxRow[] = [
      { key: 'a:langin:c:002', value: JSON.stringify({ task: 'n2', data: { bad: true } }) },
      { key: 'a:langin:c:001', value: JSON.stringify({ task: 'n1', data: { add: 3 } }) },
      { key: 'a:langin:c:003', value: JSON.stringify({ task: 'gone', data: {} }) },
      { key: 'a:langin:zz:001', value: 'not json', updated_at: '2026-01-01T00:00:00Z' },
    ];
    const s = setup({ signedIn: true, rows });
    s.J.putRec(ACC, {
      id: 'c',
      format: 'noema.langjobs/v1',
      origin: 'account',
      rev: 1,
      tasks: ['n1', 'n2'].map(id => ({ id, kind: 'lang.node', status: 'queued' })),
    });
    s.device.set('langcourse|u_1|c', { rev: 1, course: { id: 'c' }, nodes: [] });
    assert.equal(await s.J.poll(ACC), 1);
    const r = s.J.getRec(ACC, 'c');
    assert.deepEqual(
      r?.tasks?.map(t => t.status),
      ['done', 'refused'],
    );
    assert.equal(r.tasks[1]?.error, 'refused: bad');
    assert.deepEqual(s.rows, [], 'every row leaves the inbox');
    const i = s.log.indexOf('push');
    assert.ok(i >= 0 && i < s.log.findIndex(l => l.startsWith('drop')), 'the records reach the cloud before the inbox is emptied');
    assert.ok(s.log.includes('toast ✨ lang.claude.merged {"n":1}'));
    assert.equal(await setup().J.poll('local'), 0, 'a profile that is not signed in has no inbox');
  });

  test('polling: only while work waits', async () => {
    const s = setup({ signedIn: true, rows: [{ key: 'a:langin:c:001', value: JSON.stringify({ task: 'n1', data: { add: 1 } }) }] });
    s.J.startPolling(ACC);
    s.clk.run();
    await wait(10);
    assert.equal(s.rows.length, 1, 'no record waits: nothing is fetched');
    s.J.putRec(ACC, {
      id: 'c',
      format: 'noema.langjobs/v1',
      origin: 'account',
      tasks: [{ id: 'n1', kind: 'lang.node', status: 'queued' }],
    });
    s.device.set('langcourse|u_1|c', { rev: 1, course: { id: 'c' }, nodes: [] });
    s.clk.run();
    await wait(10);
    assert.equal(s.rows.length, 0);
  });
});
