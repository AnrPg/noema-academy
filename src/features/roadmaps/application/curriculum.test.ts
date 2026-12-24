/* The Roadmap builder, its step generator and its map editor (window.NoemaCurriculum, .Gen, .Edit) over fakes of their
   ports: the four agents build a map stage by stage (repairs, usage, the log), a stop and a failure are recorded, the
   Claude app's mode waits; the editor keeps the graph acyclic, bridges a removed step, attaches and detaches subjects and
   stores the learner's files once; the generator queues steps for the Claude app, stores a prepared subject and writes a
   placement test from the step's own pack. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { TimerHandle } from '../../../ports/clock.ts';
import { domainOf } from '../domain/curriculum.ts';
import { packTest, possibleChildren, possibleParents, slug } from '../domain/editing.ts';
import type { Roadmap } from '../domain/model.ts';
import { createCurriculum, errInfo } from './curriculum.ts';
import { detachedCurriculumDeps } from './curriculum-detached.ts';
import type { ClaudeJob, CurriculumDeps, LlmJsonRequest, SubjectMeta } from './curriculum-ports.ts';

const ACC = 'u_1';
const T0 = Date.UTC(2026, 11, 23, 12);

/* ---------- the agents' scripted answers (goal: Bayesian inference) ---------- */
const TITLES: Record<string, string> = {
  prob: 'Probability',
  calc: 'Calculus',
  cond: 'Conditional probability',
  goal: 'Bayesian inference',
  med: 'Medical testing',
};
const dag = () => ({
  goalRef: 'goal',
  applicationRefs: ['med'],
  nodes: Object.entries(TITLES).map(([ref, title]) => ({
    ref,
    title,
    summary: 'About ' + title,
    role: ref === 'goal' ? 'goal' : ref === 'med' ? 'application' : 'foundation',
    knowledgeDomains: ['Mathematics'],
  })),
  edges: [
    { fromRef: 'prob', toRef: 'cond', rationale: 'first' },
    { fromRef: 'calc', toRef: 'cond', rationale: 'also' },
    { fromRef: 'cond', toRef: 'goal', rationale: 'then' },
    { fromRef: 'goal', toRef: 'med', rationale: 'applied' },
  ],
  bottlenecks: [{ nodeRef: 'cond', explanation: 'conditioning' }],
  minimalLearningPath: ['prob', 'cond', 'goal'],
  deepLearningPath: ['prob', 'cond', 'goal', 'med'],
  mastery: Object.keys(TITLES).map(r => ({ nodeRef: r, knowledgeDomain: 'information', processingLevels: ['retrieval'] })),
});
const audit = () => ({
  added: [{ ref: 'sets', title: 'Sets and events', summary: 'Sets', knowledgeDomains: ['Mathematics'], why: 'axioms' }],
  edges: [{ fromRef: 'sets', toRef: 'prob' }],
  notes: ['checked'],
});
const expand = () => ({
  goalId: 'goal',
  expectedGoalTitle: 'Bayesian inference',
  introductionTitle: 'Introduction to Bayesian inference',
  aspects: [
    { ref: 'g_priors', title: 'Priors', coverage: 'Priors.', atomic: false },
    { ref: 'g_post', title: 'Posteriors', coverage: 'Posteriors.', atomic: false },
  ],
  subtopics: ['g_priors', 'g_post'].flatMap(a =>
    [1, 2, 3, 4].map(i => ({ ref: `${a}_${String(i)}`, title: `${a} part ${String(i)}`, coverage: 'Part.', aspectRef: a })),
  ),
  relatedTopics: [{ ref: 'g_freq', title: 'Frequentist contrasts', parentRef: 'introduction' }],
  internalEdges: [],
  synthesisTitle: 'Synthesis',
  coveragePlan: ['All of it.'],
});
const plans = (ids: readonly string[]) => ({
  plans: ids.map(id => ({
    nodeId: id,
    learningGoals: ['Explain ' + id],
    chapters: [1, 2].map(i => ({
      ref: 'c' + String(i),
      title: `Chapter ${String(i)} of ${id}`,
      teachingGoals: ['g'],
      requiredCoverage: ['r'],
    })),
  })),
});
const idsIn = (prompt: string): string[] => (/node IDs: ([^\n]+)\./.exec(prompt)?.[1] ?? '').split(', ');

/* ---------- fakes ---------- */
interface Fakes {
  deps: CurriculumDeps;
  store: Map<string, string>;
  device: Map<string, string>;
  calls: string[];
  now: { t: number };
  timers: (() => void)[];
  notices: string[];
  imported: { pack: unknown; meta: Record<string, unknown> }[];
  pushes: number;
}
function fakes(
  o: {
    answer?: (req: LlmJsonRequest<unknown>) => unknown;
    provider?: string | null;
    subjects?: SubjectMeta[];
    packs?: Record<string, unknown>;
  } = {},
): Fakes {
  const store = new Map<string, string>(),
    device = new Map<string, string>();
  const now = { t: T0 };
  const calls: string[] = [];
  const timers: (() => void)[] = [];
  const notices: string[] = [];
  const imported: Fakes['imported'] = [];
  let seq = 0;
  const base = detachedCurriculumDeps({ now: () => now.t, random: () => (seq = (seq + 0.137) % 1) });
  const f: Fakes = { deps: base, store, device, calls, now, timers, notices, imported, pushes: 0 };
  const answer =
    o.answer ??
    ((req: LlmJsonRequest<unknown>) =>
      req.name === 'submit_curriculum_dag'
        ? dag()
        : req.name === 'submit_prerequisite_audit'
          ? audit()
          : req.name === 'submit_goal_expansion'
            ? expand()
            : plans(idsIn(req.prompt)));
  f.deps = {
    ...base,
    kv: {
      accountKey: (acc, name) => `noema1:${acc}:a:${name}`,
      get: k => store.get(k) ?? null,
      set: (k, v) => {
        store.set(k, v);
      },
      delete: k => {
        store.delete(k);
      },
      keys: p => [...store.keys()].filter(k => k.startsWith(p)),
    },
    device: {
      get: k => device.get(k) ?? null,
      set: (k, v) => {
        device.set(k, v);
      },
    },
    words: { t: (k, p) => (p ? `${k} ${JSON.stringify(p)}` : k), err: e => (e instanceof Error ? e.message : String(e)) },
    clock: {
      ...base.clock,
      setTimeout: (fn: () => void) => {
        timers.push(fn);
        return timers.length as unknown as TimerHandle;
      },
      setInterval: () => 0 as unknown as TimerHandle,
    },
    llm: {
      pick: () => (o.provider === undefined ? 'gemini' : o.provider),
      json: <T>(req: LlmJsonRequest<T>) => {
        calls.push(req.name);
        const data = answer(req as LlmJsonRequest<unknown>) as T;
        const errs = req.validate?.(data) ?? [];
        if (errs.length) return Promise.reject(new Error('invalid answer: ' + errs.join('; ')));
        return Promise.resolve({ data, usage: { input: 10, output: 5 } });
      },
      replyLang: () => null,
      sameLang: (a, b) => a === b,
    },
    library: {
      ...base.library,
      available: () => true,
      subjectsFor: () => Promise.resolve(o.subjects ?? []),
      loadSubject: (_a, id) => Promise.resolve(o.packs?.[id] ?? null),
      importPack: (_a, pack, meta) => {
        imported.push({ pack, meta });
        return Promise.resolve(null);
      },
      notice: t => {
        notices.push(t);
      },
    },
    cloud: {
      push: () => {
        f.pushes++;
      },
    },
  };
  return f;
}
const built = async (f: Fakes) => {
  const C = createCurriculum(f.deps);
  const c = await C.build(ACC, { goal: '  Bayesian inference ', language: 'en', apps: [1, 3], depth: 'standard' });
  return { C, c };
};
const def = <T>(x: T | null | undefined): T => {
  assert.ok(x !== undefined && x !== null);
  return x;
};

/* ---------- the builder ---------- */
test('the four agents build a Roadmap: graph, audit, expansion, every step planned, saved, usage counted', async () => {
  const f = fakes();
  const { C, c } = await built(f);
  assert.equal(c.status, 'ready', String(c.error));
  assert.equal(c.stage, 'done');
  assert.equal(c.title, 'Bayesian inference', 'the goal title, not the introduction');
  assert.equal(c.goal, 'Bayesian inference');
  assert.match(c.id, /^c[a-z0-9]+$/);
  assert.deepEqual(f.calls.slice(0, 3), ['submit_curriculum_dag', 'submit_prerequisite_audit', 'submit_goal_expansion']);
  assert.ok(f.calls.slice(3).every(n => n === 'submit_chapter_plans'));
  const n = c.nodes;
  assert.equal(n.goal?.role, 'intro');
  assert.equal(n.goal.title, 'Introduction to Bayesian inference');
  assert.equal(n.sets?.role, 'foundation');
  assert.equal(n.goal_synthesis?.role, 'synthesis');
  assert.ok(
    c.edges.some(e => e.from === 'goal_synthesis' && e.to === 'med'),
    'the synthesis leads to the applications',
  );
  assert.ok(
    c.edges.some(e => e.from === 'goal' && e.to === 'g_freq'),
    'a related topic of the introduction',
  );
  assert.ok(
    Object.values(n).every(s => s.chapters?.length === 2),
    'every step has its chapters',
  );
  const minimal = c.paths?.minimal ?? [];
  assert.deepEqual(minimal.slice(0, 3), ['prob', 'cond', 'goal'], 'the goal becomes introduction → expansion → synthesis');
  assert.equal(minimal.at(-1), 'goal_synthesis');
  assert.ok(minimal.includes('g_priors_1') && !minimal.includes('g_freq'), 'the minimal path leaves the related topics out');
  assert.ok(c.paths?.deep?.includes('g_freq'), 'the deep path has them');
  assert.ok(c.usage && c.usage.input > 0 && c.usage.output > 0);
  assert.ok(c.log?.some(l => l.m.startsWith('✅ roadmap.build.ready')));
  const stored = def(C.get(ACC, c.id));
  assert.equal(stored.status, 'ready');
  assert.deepEqual(
    C.list(ACC).map(x => x.id),
    [c.id],
  );
  // mastery: only the foundations without prerequisites are open at first
  const st = C.statuses(ACC, stored);
  assert.equal(st.sets?.open, true);
  assert.equal(st.prob?.open, false);
  C.setMastered(ACC, stored, 'sets', 'test', { score: 0.9 });
  assert.equal(C.statuses(ACC, stored).prob?.open, true);
  assert.deepEqual(C.nextUp(ACC, stored).slice(0, 1), ['prob']);
});

test('a graph the checks refuse fails the build, a stop pauses it where it was, a failure keeps its code', async () => {
  let n = 0;
  const f = fakes({
    answer: req => {
      if (req.name === 'submit_curriculum_dag' && n++ === 0) {
        const d = dag();
        return { ...d, edges: [...d.edges, { fromRef: 'cond', toRef: 'prob' }] }; // a cycle: refused by the check
      }
      if (req.name === 'submit_prerequisite_audit') throw Object.assign(new Error('Stopped'), { kind: 'aborted' });
      return dag();
    },
  });
  const C = createCurriculum(f.deps);
  const c = await C.build(ACC, { goal: 'Bayes', apps: [1, 3] });
  assert.equal(c.status, 'failed', 'the first answer was not repaired by this fake: the build fails');
  assert.ok(c.error);
  const again = await C.build(ACC, c);
  assert.equal(again.status, 'paused', 'a stop is not a failure');
  assert.equal(again.stage, 'audit', 'it continues where it stopped');
  const g = fakes({ answer: () => Promise.reject(new Error('x')) });
  const failed = await createCurriculum({
    ...g.deps,
    llm: {
      ...g.deps.llm,
      json: () => Promise.reject(Object.assign(new Error('rate limited'), { code: 'ai.rate_limit', params: { s: 3 } })),
    },
  }).build(ACC, { goal: 'Bayes' });
  assert.equal(failed.status, 'failed');
  assert.deepEqual(failed.errorInfo, { code: 'ai.rate_limit', params: { s: 3 }, message: 'rate limited' });
});

test('without an AI the build refuses; with the Claude app it waits; an imported finished map is ready at once', async () => {
  const none = fakes({ provider: null });
  await assert.rejects(createCurriculum(none.deps).build(ACC, { goal: 'X' }), /roadmap\.build\.needKey/);
  const app = fakes();
  const C = createCurriculum(app.deps);
  const c = await C.build(ACC, { goal: 'X', provider: 'claudeapp' });
  assert.equal(c.status, 'waiting');
  assert.equal(app.calls.length, 0, 'nothing runs here');
  const done = await C.build(ACC, { ...C.blank({ goal: 'Y' }), stage: 'done' });
  assert.equal(done.status, 'ready');
});

test('the surface keeps every name of the old global', () => {
  const C = createCurriculum(fakes().deps);
  for (const k of [
    'DOMAINS',
    'domainOf',
    'packageText',
    'outlineOf',
    'planLocked',
    'PLAN_KEYS',
    'planOf',
    'setPlan',
    'stepsOf',
    'holding',
    'materialCoverage',
    'materialPages',
    'applyDag',
    'applyAudit',
    'applyPlans',
    'mergePlans',
    'stampAfter',
    'validatePlans',
    'auditBase',
    'expandLine',
    'curStore',
    'materialFile',
    'build',
    'blank',
    'list',
    'get',
    'save',
    'remove',
    'onChange',
    'statuses',
    'nodeStatus',
    'setMastered',
    'summary',
    'nextUp',
    'layout',
    'order',
    'packId',
    'nodeBrief',
    'packMastery',
    'topo',
    'validateDag',
    'validateAudit',
    'validateExpand',
    'applyExpansion',
    'trLocale',
    'shownTitle',
    'shownNode',
    'checkI18n',
    'setI18n',
    'i18nTodo',
    'dropI18n',
    'schemas',
    'prompts',
    'ctx',
    'LANG',
    'PASS',
    'kvGet',
    'kvSet',
    'snapshot',
    'PART',
    'rt',
    'errW',
    'errInfo',
    'Gen',
    'Edit',
  ])
    assert.ok(k in C, k);
  for (const k of [
    'finish',
    'toApp',
    'fromApp',
    'queueMany',
    'patchNode',
    'acc',
    'start',
    'request',
    'stop',
    'setPaused',
    'paused',
    'live',
    'busy',
    'onChange',
    'placementTest',
    'passTest',
    'kick',
    'TAB',
  ])
    assert.ok(k in C.Gen, 'Gen.' + k);
  for (const k of [
    'update',
    'add',
    'remove',
    'plan',
    'replanAll',
    'possibleParents',
    'possibleChildren',
    'generated',
    'planLocked',
    'assign',
    'detach',
    'refreshAssigned',
    'cannotAssign',
    'assignBlock',
    'toShelf',
    'ROLES',
    'addMaterial',
    'removeMaterial',
    'setMaterialRange',
    'storeFile',
  ])
    assert.ok(k in C.Edit, 'Edit.' + k);
  assert.equal(
    C.topo(
      ['a', 'b'],
      [
        { from: 'a', to: 'b' },
        { from: 'b', to: 'a' },
      ],
    ),
    null,
  );
  assert.deepEqual([...C.topo.cycle].sort(), ['a', 'b']);
});

/* ---------- the editor ---------- */
test('editing: links stay acyclic, texts change and drop their translations, a removed step is bridged', async () => {
  const f = fakes();
  const { C, c } = await built(f);
  const E = C.Edit;
  assert.deepEqual(E.update(ACC, c.id, 'prob', { parents: ['cond'] }), { error: 'roadmap.edit.loop' });
  assert.deepEqual(E.update(ACC, c.id, 'prob', { title: '  ' }), { error: 'roadmap.edit.needName' });
  const cur = def(C.get(ACC, c.id));
  C.setI18n(cur, 'el', { nodes: { prob: { title: 'Πιθανότητες', summary: 'Περίληψη' } } });
  C.save(ACC, cur);
  assert.deepEqual(E.update(ACC, c.id, 'prob', { title: 'Probability theory' }), { ok: true });
  const after = def(C.get(ACC, c.id));
  assert.equal(after.nodes.prob?.title, 'Probability theory');
  assert.equal(after.i18n?.el?.nodes?.prob?.title, undefined, 'the title’s translation no longer fits');
  assert.equal(after.i18n?.el?.nodes?.prob?.summary, 'Περίληψη', 'the summary’s still does');
  const added = E.add(ACC, c.id, { title: 'Ünïcode — Step!', parents: ['prob'], children: ['cond'] });
  assert.deepEqual(added, { ok: true, id: 'unicode_step' });
  assert.deepEqual(await E.remove(ACC, c.id, 'unicode_step'), { ok: true });
  const r = def(C.get(ACC, c.id));
  assert.ok(!r.nodes.unicode_step);
  assert.ok(r.edges.some(e => e.from === 'prob' && e.to === 'cond'));
  assert.ok(possibleParents(r, 'cond').includes('sets') && !possibleParents(r, 'cond').includes('goal'));
  assert.ok(possibleChildren(r, 'cond').includes('med') && !possibleChildren(r, 'cond').includes('prob'));
});

test('attaching a subject re-plans only that step; a new version follows; detaching plans it again', async () => {
  const pack = {
    version: '1',
    subject: { title: 'My probability' },
    chapters: [{ title: 'One', sections: [{ id: 's1' }], exercises: [{}, {}] }],
  };
  const f = fakes({
    subjects: [
      { id: 'mine', title: 'My probability' },
      { id: 'lang:el', kind: 'language' },
    ],
    packs: { mine: pack },
  });
  const { C, c } = await built(f);
  const E = C.Edit;
  assert.deepEqual(await E.assign(ACC, c.id, 'prob', 'lang:el'), { error: 'roadmap.assign.language', code: 'language' });
  assert.deepEqual(await E.assign(ACC, c.id, 'prob', 'nope'), { error: 'roadmap.assign.notInLibrary', code: 'notInLibrary' });
  assert.deepEqual(await E.assign(ACC, c.id, 'prob', 'mine'), { ok: true, replan: true });
  let cur = def(C.get(ACC, c.id));
  const n = def(cur.nodes.prob);
  assert.equal(n.pack?.id, 'mine');
  assert.equal(n.pack.exercises, 2);
  assert.equal(n.replan, true);
  assert.equal(cur.stage, 'plan');
  assert.deepEqual(
    C.stepsOf(ACC, 'mine').map(x => x.nid),
    ['prob'],
  );
  assert.ok(f.pushes > 0, 'the cloud gets it (the connector reads it there)');
  assert.equal(E.refreshAssigned(ACC, 'mine', pack), 0, 'the same pack: nothing to do');
  assert.equal(E.refreshAssigned(ACC, 'mine', { ...pack, chapters: [...pack.chapters, { title: 'Two', sections: [{ id: 's2' }] }] }), 1);
  assert.deepEqual(E.detach(ACC, c.id, 'prob'), { ok: true, group: false });
  cur = def(C.get(ACC, c.id));
  assert.equal(cur.nodes.prob?.pack, null);
  assert.deepEqual(E.detach(ACC, c.id, 'prob'), { error: 'roadmap.detach.none' });
  assert.equal(E.cannotAssign(cur, undefined), 'Step not found.');
});

test('re-planning steps with an instruction: the planner gets it, the plan replaces the old one', async () => {
  const f = fakes();
  const { c } = await built(f);
  let prompt = '';
  const C2 = createCurriculum({
    ...f.deps,
    llm: {
      ...f.deps.llm,
      json: req => {
        prompt = req.prompt;
        return f.deps.llm.json(req);
      },
    },
  });
  const r = await C2.Edit.plan(ACC, c.id, ['prob'], { instruction: 'more pictures' });
  assert.deepEqual(r, { ok: true, stale: [] });
  assert.match(prompt, /more pictures/);
  const all = await C2.Edit.replanAll(ACC, c.id);
  assert.equal(all.count, Object.keys(c.nodes).length);
});

/* ---------- the generator ---------- */
test('the Claude app’s queue: steps in study order, those without a plan or a review left out; one taken back', async () => {
  const f = fakes();
  const { C, c } = await built(f);
  const G = C.Gen;
  G.start(ACC);
  const q = G.queueMany(c, 2);
  assert.deepEqual(q, { queued: 0, needPlan: 0, needReview: Object.keys(c.nodes).length }, 'none reviewed yet');
  const q2 = G.queueMany(c, 2, { review: false });
  assert.equal(q2.queued, 2);
  let cur = def(C.get(ACC, c.id));
  const queued = Object.entries(cur.nodes).filter(([, n]) => n.pack?.status === 'app');
  assert.equal(queued.length, 2);
  const nid = def(queued[0])[0];
  G.fromApp(cur, nid);
  cur = def(C.get(ACC, c.id));
  assert.equal(cur.nodes[nid]?.pack?.status, null);
  G.toApp(cur, nid);
  assert.equal(def(C.get(ACC, c.id)).nodes[nid]?.pack?.status, 'app');
});

test('a prepared subject is stored and the step is ready; a placement test comes from its own pack', async () => {
  const ex = (i: number) => ({
    type: i % 2 ? 'tf' : 'mcq',
    q: 'Q' + String(i),
    options: ['a', 'b'],
    answer: i % 2 ? true : 0,
    section: 's' + String(i % 3),
  });
  const pack = {
    subject: {},
    chapters: [{ sections: [{ id: 's0' }, { id: 's1' }], exercises: Array.from({ length: 12 }, (_, i) => ex(i)) }],
  };
  const f = fakes({ packs: { [`cur-x`]: pack } });
  const { C, c } = await built(f);
  C.Gen.start(ACC); // the generator works for the account it was started for
  await C.Gen.finish(c, 'sets', structuredClone(pack));
  const cur = def(C.get(ACC, c.id));
  const n = def(cur.nodes.sets);
  assert.equal(n.pack?.status, 'ready');
  assert.deepEqual(n.pack.sections, ['s0', 's1']);
  assert.equal(n.pack.exercises, 12);
  const imp = def(f.imported[0]);
  assert.deepEqual(imp.meta, { curriculum: c.id, node: 'sets', curTitle: c.title });
  assert.deepEqual((imp.pack as { curriculum?: unknown }).curriculum, { id: c.id, node: 'sets' });
  const C2 = createCurriculum({ ...f.deps, library: { ...f.deps.library, loadSubject: () => Promise.resolve(pack) } });
  C2.Gen.start(ACC);
  const qs = await C2.Gen.placementTest(cur, 'sets');
  assert.equal(qs.length, 10);
  assert.ok(qs.every(q => q.answer < q.options.length));
  assert.equal(C2.Gen.passTest(cur, 'sets', 0.7), false);
  assert.equal(C2.Gen.passTest(cur, 'sets', 0.9), true);
  assert.equal(C2.statuses(ACC, cur).sets?.mastered, true);
});

/* ---------- the step generator: what it prepares next, locks, back-off, sharing, Claude's jobs (review L-3) ---------- */
const PACK_OK = { subject: {}, chapters: [{ sections: [{ id: 's0' }], exercises: [] }] };
/** Fire the generator's waiting timers, a few rounds, letting each tick's work finish. */
async function drain(f: Fakes, rounds = 4): Promise<void> {
  for (let i = 0; i < rounds; i++) {
    for (const t of f.timers.splice(0)) t();
    await new Promise(r => setImmediate(r));
    await new Promise(r => setImmediate(r));
  }
}
interface GenWorld {
  made: string[];
  share: { claims: string[]; released: string[]; contributed: string[]; claimOk: boolean; taken: Set<string> };
}
/** A built Roadmap (every step planned, autoApprove off) and a generator over packGen/share fakes. */
async function genSetup(
  o: {
    generate?: (nid: string, signal: AbortSignal) => Promise<unknown>;
    shared?: boolean;
    provider?: string;
    claude?: Partial<CurriculumDeps['claude']>;
  } = {},
) {
  const f = fakes();
  const w: GenWorld = { made: [], share: { claims: [], released: [], contributed: [], claimOk: true, taken: new Set() } };
  f.deps = {
    ...f.deps,
    ...(o.provider ? { llm: { ...f.deps.llm, pick: () => o.provider ?? null } } : {}),
    packGen: {
      generate: ({ nodeId, signal }) => {
        w.made.push(nodeId);
        return o.generate ? o.generate(nodeId, signal) : Promise.resolve(structuredClone(PACK_OK));
      },
    },
    ...(o.claude ? { claude: { ...f.deps.claude, ...o.claude } } : {}),
    share: {
      available: () => !!o.shared,
      taken: (_c, nid) => w.share.taken.has(nid),
      isMember: () => false,
      claim: (_a, _c, nid) => {
        w.share.claims.push(nid);
        return Promise.resolve(w.share.claimOk);
      },
      ensureNodeFiles: () => Promise.resolve(),
      renew: () => undefined,
      release: (_a, _c, nid) => {
        w.share.released.push(nid);
      },
      contribute: (_a, _cid, nid) => {
        w.share.contributed.push(nid);
        return Promise.resolve({ ok: true });
      },
      start: () => undefined,
    },
  };
  const { C, c } = await built(f);
  const cur = def(C.get(ACC, c.id));
  if (o.shared) cur.shared = { role: 'owner' };
  C.save(ACC, cur);
  const first = def(C.nextUp(ACC, cur)[0]);
  return { f, w, C, c: cur, first };
}

test('Gen: the review gate holds a step back; the learner’s request goes first; ⏸ stops the prefetch, not a request', async () => {
  const { f, w, C, c, first } = await genSetup();
  C.Gen.start(ACC);
  await drain(f);
  assert.deepEqual(w.made, [], 'no step was reviewed: nothing is prepared ahead');
  C.Gen.setPaused(true);
  assert.equal(f.device.get('noema-device:curgen:paused'), '1', 'this device only');
  assert.ok(![...f.store.keys()].some(k => k.includes('curgen:paused')), 'never in the synced store');
  C.Gen.request(c, first);
  await drain(f);
  assert.deepEqual(w.made, [first], 'a request is prepared even while ⏸');
  assert.equal(def(C.get(ACC, c.id)).nodes[first]?.pack?.status, 'ready');
  const cur = def(C.get(ACC, c.id));
  cur.autoApprove = true;
  C.save(ACC, cur);
  await drain(f);
  assert.deepEqual(w.made, [first], '⏸: nothing more ahead');
  C.Gen.setPaused(false);
  await drain(f);
  assert.ok(w.made.length > 1, 'prepared ahead again');
});

test('Gen: a failure waits 30 minutes before the step is tried again; a stop pauses it', async () => {
  let fail = true;
  const { f, w, C, c, first } = await genSetup({
    generate: (_nid, signal) =>
      fail
        ? Promise.reject(Object.assign(new Error('HTTP 500'), { code: 500 }))
        : new Promise((_r, reject) => {
            signal.addEventListener('abort', () => {
              reject(Object.assign(new Error('Stopped'), { kind: 'aborted' }));
            });
          }),
  });
  const cur = def(C.get(ACC, c.id));
  cur.autoApprove = true;
  cur.prefetch = 1;
  C.save(ACC, cur);
  C.Gen.start(ACC);
  await drain(f);
  const p = def(C.get(ACC, c.id)).nodes[first]?.pack;
  assert.equal(p?.status, 'failed');
  assert.equal(p.errorInfo, null, 'a numeric code is not an error code (errInfo)');
  assert.equal(w.made.length, 1);
  f.now.t += 10 * 60e3;
  await drain(f);
  assert.equal(w.made.length, 1, 'within 30 minutes: not again');
  f.now.t += 25 * 60e3;
  fail = false;
  await drain(f);
  assert.equal(w.made.length, 2, 'after 30 minutes: tried again');
  assert.equal(C.Gen.busy(), `${c.id}/${first}`);
  C.Gen.stop();
  await drain(f);
  assert.equal(def(C.get(ACC, c.id)).nodes[first]?.pack?.status, 'paused');
  assert.equal(C.Gen.busy(), null);
  const locks = JSON.parse(f.store.get(`noema1:${ACC}:a:curgen:${c.id}`) ?? '{}') as Record<string, unknown>;
  assert.deepEqual(locks, {}, 'the lock is let go');
});

test('Gen: a step another tab works on is left alone until its lock is 15 minutes old', async () => {
  const { f, w, C, c, first } = await genSetup();
  f.store.set(`noema1:${ACC}:a:curgen:${c.id}`, JSON.stringify({ [first]: { by: 'other-tab', at: f.now.t } }));
  C.Gen.start(ACC);
  C.Gen.request(c, first);
  await drain(f);
  assert.deepEqual(w.made, []);
  f.now.t += 16 * 60e3;
  await drain(f);
  assert.deepEqual(w.made, [first]);
});

test('Gen: a shared Roadmap — a step somebody else reserved says who; a failure frees it; a prepared one is contributed', async () => {
  const { f, w, C, c, first } = await genSetup({ shared: true });
  w.share.claimOk = false;
  C.Gen.start(ACC);
  C.Gen.request(c, first);
  await drain(f);
  assert.deepEqual(w.share.claims, [first]);
  assert.deepEqual(w.made, [], 'not prepared: somebody else has it');
  const p = def(C.get(ACC, c.id)).nodes[first]?.pack;
  assert.ok(p?.failedAt, 'it waits before it is tried again');
  assert.match(C.Gen.live[`${c.id}/${first}`]?.msg ?? '', /roadmap\.gen\.sharedBusy/);
  w.share.claimOk = true;
  C.Gen.request(c, first);
  await drain(f);
  assert.deepEqual(w.made, [first]);
  assert.deepEqual(w.share.contributed, [first]);

  const g = await genSetup({ shared: true, generate: () => Promise.reject(new Error('boom')) });
  g.C.Gen.start(ACC);
  g.C.Gen.request(g.c, g.first);
  await drain(g.f);
  assert.deepEqual(g.w.share.released, [g.first], 'a failure frees the step for the others');
  g.w.share.taken.add(g.first);
  g.C.Gen.request(g.c, g.first);
  await drain(g.f);
  assert.equal(g.w.made.length, 1, 'taken by somebody else: out of the queue');
});

test('Gen: the Claude app’s Roadmap hands its steps over instead of preparing them', async () => {
  const { f, w, C, c, first } = await genSetup();
  const cur = def(C.get(ACC, c.id));
  cur.provider = 'claudeapp';
  C.save(ACC, cur);
  C.Gen.start(ACC);
  C.Gen.request(cur, first);
  assert.equal(def(C.get(ACC, c.id)).nodes[first]?.pack?.status, 'app');
  assert.equal(f.pushes, 1, 'the connector reads it from the cloud');
  await drain(f);
  assert.deepEqual(w.made, []);
});

test('Gen via Claude: a question is answered, the pack is finished; the budget pauses the step with its cost; a raised budget', async () => {
  const jobs: ClaudeJob[] = [];
  const asked: string[] = [];
  let budget = false;
  const claude: Partial<CurriculumDeps['claude']> = {
    available: () => true,
    key: () => 'k',
    models: () => Promise.resolve([{ id: 'm' }]),
    defaultModel: () => 'm',
    jobs: () => Promise.resolve(jobs),
    create: o => {
      const j: ClaudeJob = { id: 'j1', kind: 'node', subjectId: o.subjectId, status: 'running', budget: o.budget };
      jobs.push(j);
      return Promise.resolve(j);
    },
    run: j => {
      asked.push('run');
      return Promise.resolve(budget ? { ...j, status: 'budget', error: 'over budget', usage: { input: 1 } } : { ...j, status: 'question' });
    },
    answer: j => {
      asked.push('answer');
      return Promise.resolve({ ...j, status: 'done', pack: structuredClone(PACK_OK) });
    },
    deleteJob: () => Promise.resolve(),
    cost: () => 0.42,
    saveJob: j => {
      jobs.splice(0, jobs.length, j);
    },
  };
  const { f, C, c, first } = await genSetup({ provider: 'claude', claude });
  C.Gen.start(ACC);
  C.Gen.request(c, first);
  await drain(f, 6);
  assert.deepEqual(asked, ['run', 'answer']);
  assert.equal(def(C.get(ACC, c.id)).nodes[first]?.pack?.status, 'ready');

  budget = true;
  jobs.length = 0;
  const second = def(C.nextUp(ACC, def(C.get(ACC, c.id))).find(id => id !== first));
  C.Gen.request(def(C.get(ACC, c.id)), second);
  await drain(f, 6);
  const p = def(C.get(ACC, c.id)).nodes[second]?.pack;
  assert.equal(p?.status, 'paused');
  assert.equal(p.budgetHit, true);
  assert.equal(p.cost, 0.42);
  C.Gen.request(def(C.get(ACC, c.id)), second, { raiseBudget: 20 });
  await new Promise(r => setImmediate(r));
  assert.equal(def(C.get(ACC, c.id)).nodeBudget, 20);
  assert.equal(jobs[0]?.budget, 20, 'the job waiting goes on with the new budget');
});

test('errInfo: only a text code is an error code', () => {
  assert.equal(errInfo({ code: 500, message: 'x' }), null);
  assert.equal(errInfo({ code: '', message: 'x' }), null);
  assert.deepEqual(errInfo({ code: 'ai.api', params: { n: 1 }, message: 'x' }), { code: 'ai.api', params: { n: 1 }, message: 'x' });
});

/* ---------- pure helpers ---------- */
test('domains, step ids and the placement test of a small pack', () => {
  assert.equal(domainOf('Machine learning with Python'), 'cs');
  assert.equal(domainOf({ title: 'Ανατομία', goal: 'ιατρική' }), 'health');
  assert.equal(domainOf({ domain: 'math', title: 'Python' }), 'math');
  assert.equal(domainOf(''), 'other');
  const r: Roadmap = {
    id: 'c',
    nodes: { g: { id: 'g', title: 'G', role: 'goal', kDomain: 'statistics' } },
    edges: [],
    goalId: 'g',
    title: 'Topic',
  };
  assert.equal(domainOf(r), 'math');
  assert.equal(slug('  '), 'step');
  assert.equal(slug('Électricité & magnétisme'), 'electricite_magnetisme');
  assert.equal(packTest({ chapters: [{ exercises: [{ type: 'mcq', answer: 0 }] }] }, Math.random, { yes: 'y', no: 'n' }), null);
});

test('Gen.start: another account lets go of the first one’s change listener and visibility handler (review L2-6)', async () => {
  const f = fakes();
  const visible = new Set<() => void>();
  f.deps = {
    ...f.deps,
    onVisible: h => {
      visible.add(h);
      return () => visible.delete(h);
    },
  };
  const { C, c } = await built(f);
  C.Gen.start('A');
  assert.equal(visible.size, 1);
  C.Gen.start('A');
  assert.equal(visible.size, 1, 'the same account: nothing new');
  C.Gen.start('B');
  assert.equal(visible.size, 1, "A's handler is removed, B's added");
  const before = f.timers.length;
  C.save('B', c);
  assert.equal(f.timers.length - before, 1, "one kick for a change: A's change listener is gone");
});
