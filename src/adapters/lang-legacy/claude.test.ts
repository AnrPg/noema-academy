/* ✨ The models of the queue page, the refill card and the added languages over a small fake of the older course runtime
   and of the course jobs: what an account course still needs among the languages studied (D21), the queue buttons, a
   refill card (none for a language a package added), a removed language forgotten, an added one activated once, the ⋮
   actions merged with the frame's, and the older views wrapped to show the refill card and the added languages. */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { CourseJobs, LangCourseData, LangRecord, LangTask } from '../../ports/lang-courses.ts';
import type { CourseRoute, ViewAct } from '../../ports/lang-screens/views.ts';
import { coworkBrief, legacyClaude, legacyNewCourse, type ClaudePage, type LegacyView } from './claude.ts';
import type { LegacyLangRuntime } from './runtime.ts';

const task = (id: string, kind: string, o: Partial<LangTask> = {}): LangTask => ({ id, kind, status: 'queued', ...o });

function fake(o: { added?: Record<string, { name?: string; built?: string }>; nodes?: unknown[]; confirm?: boolean } = {}) {
  const log: string[] = [];
  const record: LangRecord = {
    id: 'mine',
    format: 'noema.langjobs/v1',
    origin: 'account',
    tasks: [task('n1', 'lang.node', { night: true }), task('old', 'lang.core', { status: 'done' })],
    log: [{ t: 1, k: 'lang.claude.logged' }],
  };
  const data = {
    course: { id: 'mine', account: true, ...(o.added ? { added: o.added } : {}) },
    nodes: o.nodes ?? ['x'],
    compare: { 'fn.def': { rows: [{ aspect: 'article', cells: { de: 'der', fr: 'le' } }] } },
  };
  const C = {
    languages: ['de', 'fr'],
    lang: {
      de: { grammar: { 'fn.def': {} }, language: { dir: 'ltr' } },
      fr: { grammar: { 'fn.def': {} }, language: {} },
    },
    nodes: { n7: { title: 'Articles' } },
    functions: { 'fn.def': { title: 'The definite', category: 'reference' }, 'fn.ov': { title: 'Overview', category: 'overview' } },
    data,
  };
  const UI = {
    acc: 'u_1',
    id: 'mine',
    C,
    L: { settings: { languages: ['de', 'fr'] } },
    lang: 'de',
    view: 'claude',
    prefs: {} as Record<string, unknown>,
  };
  const VIEWS: Record<string, LegacyView> = {
    fn: v => {
      v.append('the page');
    },
    settings: v => {
      v.append('settings');
    },
  };
  const study: string[][] = [];
  const rt = {
    UI,
    FR: {
      on: true,
      base: '#/lang/mine',
      viewActs: [
        { label: 'Frame', icon: 'x', run: () => undefined },
        { label: 'Same', icon: 'y', run: () => undefined },
      ],
    },
    VIEWS,
    N: {
      langNeeds: () => ({
        core: false,
        nodes: [
          { lang: 'de', node: 'n2' },
          { lang: 'de', node: 'n3' },
          { lang: 'fr', node: 'n4' },
          { lang: 'it', node: 'n5' }, // not studied (D21)
        ],
        functions: [{ lang: 'it', fn: 'fn.def' }],
        compare: ['fn.def', 'fn.only.de'],
      }),
      langWork: (r: LangRecord) => ({ queued: (r.tasks ?? []).filter(t => t.status === 'queued'), claimed: [], done: 1, refused: 0 }),
      langQueue: (r: LangRecord, kind: string, req: Record<string, unknown>) => {
        const t = task(`${kind}:${String(req['node'] ?? req['fn'])}`, kind, req);
        (r.tasks ??= []).push(t);
        return t;
      },
      langQueueNight: () => 4,
      langOpenTasks: (r: LangRecord) => (r.tasks ?? []).filter(t => t.status === 'queued'),
      LANGJOBS: {
        KIND: { core: 'lang.core', node: 'lang.node', function: 'lang.function', compare: 'lang.compare', refill: 'lang.refill' },
      },
      feasibility: () => ({ state: 'locked', sentences: 2, unlockBy: ['n7', 'n8', 'n9'] }),
      addProfiles: () => undefined,
      toKV: () => ({}),
      fromKV: () => ({ settings: {} }),
    },
    info: (c: string) => ({ flag: 'F' + c, label: 'L' + c, name: 'N' + c }),
    LT: (k: string, p?: Record<string, unknown>) => k + (p ? JSON.stringify(p) : ''),
    render: () => log.push('render'),
    save: () => log.push('save'),
    go: (h: string) => log.push('go ' + h),
    frameMenu: (acts: readonly ViewAct[]) => log.push('menu ' + acts.map(a => a.label).join()),
    courseTitle: () => 'My course',
    studyAnswer: () => ['de', 'fr'],
    putStudy: (c: readonly string[]) => study.push([...c]),
    wordsIn: (_c: string, t: string) => [t],
    buildCourse: (d: unknown) => ({ ...C, data: d }),
    facadeProfMap: (p: unknown) => p,
  };
  let merged: ((a: string, cid: string, d: LangCourseData) => void) | null = null;
  const jobs = {
    getRec: () => record,
    putRec: () => log.push('putRec'),
    hasKey: () => false,
    signedIn: () => true,
    message: (_r: LangRecord, n?: number) => `message ${String(n)}`,
    queueRefill: (_a: string, _c: unknown, _l: unknown, code: string, fn: string) => task(`refill:${code}:${fn}`, 'lang.refill'),
    removePackage: async (_a: string, _c: string, code: string, before?: () => void) => {
      log.push('remove ' + code);
      before?.();
      await Promise.resolve();
    },
    onMerged: (f: typeof merged) => {
      merged = f;
    },
    withLoadedPackages: (_a: string, _c: string, d: LangCourseData) => d,
  } as unknown as CourseJobs;
  const page: ClaudePage = {
    jobs: () => jobs,
    toast: m => log.push('toast ' + m),
    errText: e => String(e),
    confirm: () => o.confirm ?? true,
    reload: () => log.push('reload'),
    onRemote: () => undefined,
    inSession: () => false,
  };
  const port = legacyClaude(rt as unknown as LegacyLangRuntime, page);
  return { port, rt, UI, record, log, study, merged: () => merged };
}

describe('✨ through Claude over the older runtime', () => {
  test('the queue page: the work, what is still needed among the languages studied (D21), the open and past tasks', () => {
    const { port } = fake();
    const q = port.queue();
    assert.equal(q.courseId, 'mine');
    assert.deepEqual(q.work, { queued: 1, claimed: 0, done: 1, refused: 0 });
    assert.deepEqual(q.needs, { nodes: 3, functions: 0, compare: 1 }, 'not Italian; a comparison needs two languages with the page');
    assert.equal(q.coreMissing, false);
    assert.deepEqual(q.open, [{ id: 'n1', kind: 'node', night: true, claimed: false }]);
    assert.deepEqual(q.past, [{ id: 'old', status: 'done', error: null, errorInfo: null }]);
    assert.equal(q.log.length, 1);
    assert.equal(port.waitsForCore(), false);
    assert.equal(fake({ nodes: [] }).port.waitsForCore(), true);
  });

  test('the queue buttons: the next lesson of each language studied, the night, the comparisons — saved and drawn again', () => {
    const { port, record, log } = fake();
    port.queueNext();
    assert.deepEqual(
      record.tasks?.slice(2).map(t => t.id),
      ['lang.node:n2', 'lang.node:n4'],
    );
    assert.equal(port.queueNight(), 4);
    port.queueCompare();
    assert.equal(record.tasks.at(-1)?.id, 'lang.compare:fn.def');
    assert.deepEqual(log, ['putRec', 'render', 'putRec', 'render', 'putRec', 'render']);
    assert.equal(port.message(), 'message 4');
    assert.equal(port.courseFile().name, 'course-mine.json');
  });

  test('the refill card: its state and the lessons that unlock it, the comparison; none for an overview or an added language', () => {
    const { port } = fake();
    const m = port.refill('fn.def', null);
    assert.deepEqual(m?.card, { state: 'locked', sentences: 2, lockedBy: ['Articles', 'n8'], queued: null });
    assert.deepEqual(
      m.compare?.langs.map(l => [l.code, l.dir]),
      [
        ['de', 'ltr'],
        ['fr', 'ltr'],
      ],
    );
    assert.equal(port.refill('fn.ov', 'de'), null);
    assert.equal(port.refill('fn.none', 'de'), null);
    assert.equal(fake({ added: { de: { name: 'Deutsch' } } }).port.refill('fn.def', 'de'), null);
    assert.equal(port.askMore('fn.def', 'zz'), 'refill:de:fn.def', 'a language the course lacks: the one being studied');
  });

  test('a language a package added: listed, activated once (D21), removed only when the learner agrees', async () => {
    const f = fake({ added: { it: { name: 'Italiano', built: '2026-12-01T10:00:00Z' } } });
    assert.deepEqual(f.port.added(), [{ code: 'it', flag: 'Fit', label: 'Lit', name: 'Italiano', built: '2026-12-01' }]);
    f.port.activateAdded();
    f.port.activateAdded();
    assert.deepEqual(f.UI.L.settings.languages, ['de', 'fr', 'it']);
    assert.deepEqual(f.study, [['de', 'fr', 'it']], 'once');
    f.UI.prefs['lang'] = 'it';
    await f.port.removeAdded('it');
    assert.deepEqual(f.UI.L.settings.languages, ['de', 'fr']);
    assert.deepEqual(f.UI.prefs['addedSeen'], []);
    assert.equal(f.UI.prefs['lang'], undefined);
    assert.deepEqual(f.log.slice(-3), ['save', 'toast lang.claude.removed{"lang":"Italiano"}', 'reload']);
    const no = fake({ added: { it: {} }, confirm: false });
    await no.port.removeAdded('it');
    assert.ok(!no.log.some(l => l.startsWith('remove')));
  });

  test('⋮ the actions of the page join the frame’s (one of the same name is the page’s)', () => {
    const { port, log } = fake();
    port.menu([{ label: 'Same', icon: 'spark', run: () => undefined }]);
    assert.equal(log.at(-1), 'menu Frame,Same');
  });

  test('a merge into the open course builds it again and draws it', () => {
    const f = fake();
    f.merged()?.('u_1', 'mine', { course: { id: 'mine' }, nodes: ['a', 'b'] });
    assert.deepEqual((f.UI.C.data as { nodes: string[] }).nodes, ['a', 'b']);
    assert.equal(f.log.at(-1), 'render');
    f.merged()?.('u_1', 'other', { course: { id: 'other' }, nodes: [] });
    assert.deepEqual((f.UI.C.data as { nodes: string[] }).nodes, ['a', 'b'], 'another course: untouched');
  });

  test('the older grammar view gets the refill card', () => {
    const { rt } = fake();
    const made: { tag: string; fn?: unknown; code?: unknown }[] = [];
    const v = {
      ownerDocument: { createElement: (tag: string) => ({ tag }) },
      append: (x: unknown) => {
        if (typeof x === 'object') made.push(x as { tag: string });
      },
    } as unknown as HTMLElement;
    rt.VIEWS['fn']?.(v, { name: 'fn', arg: 'fn.def', arg2: 'de' } satisfies CourseRoute);
    assert.deepEqual(
      made.map(m => [m.tag, m.fn, m.code]),
      [['noema-lang-refill', 'fn.def', 'de']],
    );
  });
});

describe('✨ a new course', () => {
  test('the dialog’s port: the languages, an account course made and its core written with the key', async () => {
    const lines: string[] = [];
    const jobs = {
      hasKey: () => true,
      create: () => Promise.resolve({ record: { id: 'u-x', format: 'f', origin: 'account', title: 'X', languages: ['de'] } }),
      runTask: () => Promise.reject(new Error('no credit')),
      message: () => 'msg',
    } as unknown as CourseJobs;
    const rt = {
      info: (c: string) => ({ flag: 'F', label: 'L' + c, name: 'N' + c }),
      LT: (k: string) => k,
    } as unknown as LegacyLangRuntime;
    const p = legacyNewCourse(rt, 'u_1', { jobs: () => jobs, errText: e => (e as Error).message });
    assert.equal(p.langs().length, 20);
    assert.equal(p.langName('de'), 'Nde');
    const o = { title: 'X', languages: ['de'], explainLang: 'en', depth: { de: 2 }, knownLanguages: [], provider: 'claude' } as const;
    assert.deepEqual(await p.create(o, l => lines.push(l)), { id: 'u-x', title: 'X', languages: ['de'], message: 'msg' });
    assert.deepEqual(lines, ['✨ lang.claude.writingCore', '⚠️ lang.claude.staysQueued'], 'the core stays queued');
    assert.match(coworkBrief(o), /“X” — languages de, explanations in en, depth de 2, known languages —/);
  });
});
