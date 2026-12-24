import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ClaudeJob, JobPack } from '../domain/claude-guide.ts';
import {
  answerConsent,
  attachJobFiles,
  consentPlan,
  startJob,
  type ClaudeApi,
  type CloudAuth,
  type NewJob,
  type SourceFiles,
} from './claude-guide.ts';

const blob = (s: string): Blob => new Blob([s]);
const file = (name: string): File => new File(['x'], name);

function fakeClaude(over: Partial<ClaudeApi> = {}): ClaudeApi & { saved: ClaudeJob[]; created: NewJob[] } {
  const saved: ClaudeJob[] = [],
    created: NewJob[] = [];
  return {
    saved,
    created,
    Key: { get: () => '', set: () => undefined, remembered: () => false, looksValid: () => true },
    models: () => Promise.resolve([]),
    defaultModel: () => '',
    cost: () => 0,
    jobs: () => Promise.resolve([]),
    create: j => {
      created.push(j);
      return Promise.resolve({ id: 'cj_1', title: j.title, created: 0, status: 'running', usage: {}, model: j.model, budget: j.budget });
    },
    run: () => Promise.resolve(),
    answer: () => Promise.resolve(),
    saveJob: j => {
      saved.push(j);
      return Promise.resolve();
    },
    deleteJob: () => Promise.resolve(),
    ...over,
  };
}

const PACK: JobPack = {
  subject: { id: 'heart' },
  sources: {
    sources: [
      { id: 's1', name: 'heart.pdf' },
      { id: 's2', name: 'valve.png' },
      { id: 's3', name: 'notes.md' },
    ],
  },
};

function fakeFiles(o: { failPut?: string; failActivities?: boolean } = {}): SourceFiles & { put: SourceFiles['put']; puts: string[] } {
  const puts: string[] = [];
  return {
    puts,
    attachPackaged: (_a, _p, fileOf) =>
      Promise.resolve({ attached: fileOf('sources/s1.pdf') ? ['s1'] : [], missing: fileOf('sources/s9.pdf') ? [] : ['s9.pdf'], bad: [] }),
    attachActivityFiles: () => (o.failActivities ? Promise.reject(new Error('h5p')) : Promise.resolve({ missing: ['quiz.h5p'] })),
    index: () => ({ s3: { have: true } }),
    packaged: () => [{ id: 's1' }],
    match: (sources, files) =>
      sources.flatMap(s => files.filter(f => f.name === (s as { name?: string }).name).map(f => [s, f] as [typeof s, File])),
    put: (_a, _s, src) => {
      if (src === o.failPut) return Promise.reject(new Error('quota'));
      puts.push(src);
      return Promise.resolve();
    },
  };
}

const job = (over: Partial<ClaudeJob> = {}): ClaudeJob => ({
  id: 'cj_1',
  title: 'Heart',
  created: 0,
  status: 'done',
  usage: {},
  model: 'm',
  budget: 5,
  pack: PACK,
  ...over,
});

test('attachJobFiles: the packaged files first, then the learner’s uploads for the sources left; the bundle is dropped', async () => {
  const claude = fakeClaude(),
    files = fakeFiles(),
    reports: string[] = [];
  const j = job({ bundleFiles: { 'sources/s1.pdf': blob('pdf') }, sourceBlobs: [file('heart.pdf'), file('valve.png'), file('notes.md')] });
  const r = await attachJobFiles({ files, claude, report: (_e, w) => reports.push(w) }, 'acc', j);
  assert.deepEqual(files.puts, ['s2'], 's1 is packaged, s3 has its file already: only s2 from the uploads');
  assert.equal(r.attached, 2);
  assert.deepEqual(r.bad, ['s9.pdf', 'quiz.h5p']);
  assert.equal(j.bundleFiles, null);
  assert.equal(claude.saved.length, 1, 'the job is saved without its bundle');
  assert.deepEqual(reports, []);
});

test('attachJobFiles: a failed upload or activity file is reported, the rest still attached; no pack, nothing', async () => {
  const claude = fakeClaude(),
    files = fakeFiles({ failPut: 's2', failActivities: true }),
    reports: string[] = [];
  const r = await attachJobFiles(
    { files, claude, report: (_e, w) => reports.push(w) },
    'acc',
    job({ bundleFiles: { 'sources/s1.pdf': blob('pdf') }, sourceBlobs: [file('valve.png')] }),
  );
  assert.equal(r.attached, 1);
  assert.deepEqual(reports, ['loader.claude.activityFiles', 'loader.claude.sourceFile']);
  const none = await attachJobFiles({ files, claude, report: () => undefined }, 'acc', {
    id: 'cj_2',
    title: 'x',
    created: 0,
    status: 'done',
    usage: {},
    model: 'm',
    budget: 1,
  });
  assert.deepEqual(none, { attached: 0, bad: [] });
});

test('startJob: the limit and model remembered, a free subject id, a failure as a Result', async () => {
  const claude = fakeClaude(),
    prefs: string[] = [];
  const form = {
    acc: 'acc',
    key: 'sk-ant-x',
    model: 'claude-sonnet',
    title: 'Καρδιά',
    language: 'el',
    goal: 'exam',
    notes: '',
    links: [],
    files: [file('a.pdf')],
    budget: 7,
    brief: '',
  };
  const deps = {
    claude,
    prefs: {
      setBudget: (_a: string, b: number) => prefs.push('budget ' + String(b)),
      setModel: (_a: string, m: string) => prefs.push('model ' + m),
    },
    taken: (id: string) => id === 'kardia',
    now: () => 0,
  };
  const r = await startJob(deps, form, () => undefined);
  assert.ok(r.ok);
  assert.equal(claude.created[0]?.subjectId, 'kardia-mine');
  assert.deepEqual(prefs, ['budget 7', 'model claude-sonnet']);
  const bad = await startJob({ ...deps, claude: fakeClaude({ create: () => Promise.reject(new Error('402')) }) }, form, () => undefined);
  assert.ok(!bad.ok && bad.error instanceof Error && bad.error.message === '402');
});

function fakeCloud(
  det: () => Promise<unknown>,
  consent: () => Promise<unknown> = () => Promise.resolve(null),
): CloudAuth & { out: number } {
  const c = {
    out: 0,
    session: () => ({ user: { email: 'a@b.c' } }),
    signIn: () => Promise.resolve(),
    signUp: () => Promise.resolve({ session: {} }),
    recover: () => Promise.resolve(),
    signOut: () => {
      c.out++;
      return Promise.resolve();
    },
    oauthDetails: det as CloudAuth['oauthDetails'],
    oauthConsent: consent as CloudAuth['oauthConsent'],
  };
  return c;
}

test('consentPlan: ask, go on when the server decided, sign in again once after an expired sign-in', async () => {
  const ask = await consentPlan(
    fakeCloud(() => Promise.resolve({ client: { client_name: 'Claude' }, redirect_uri: 'https://claude.ai/cb' })),
    'az',
    false,
  );
  assert.ok(ask.ok && ask.value.kind === 'ask');
  const go = await consentPlan(
    fakeCloud(() => Promise.resolve({ redirect_url: 'https://claude.ai/cb?code=1' })),
    'az',
    false,
  );
  assert.deepEqual(go.ok && go.value, { kind: 'redirect', url: 'https://claude.ai/cb?code=1' });
  const expired = Object.assign(new Error('expired'), { code: 'auth.session_expired' });
  const cloud = fakeCloud(() => Promise.reject(expired));
  const again = await consentPlan(cloud, 'az', false);
  assert.ok(again.ok && again.value.kind === 'signInAgain');
  assert.equal(cloud.out, 1, 'signed out here');
  const twice = await consentPlan(cloud, 'az', true);
  assert.ok(!twice.ok && twice.error.code === 'auth.session_expired' && twice.error.cause === expired, 'asked once only');
  const other = await consentPlan(
    fakeCloud(() => Promise.reject(new Error('unknown id'))),
    'nope',
    false,
  );
  assert.ok(!other.ok);
});

test('answerConsent: where the server sends the learner back, nowhere, or the failure', async () => {
  const back = await answerConsent(
    fakeCloud(Promise.resolve.bind(Promise), () => Promise.resolve({ redirect_to: 'https://claude.ai/cb' })),
    'az',
    'approve',
  );
  assert.deepEqual(back, { ok: true, value: 'https://claude.ai/cb' });
  const none = await answerConsent(fakeCloud(Promise.resolve.bind(Promise)), 'az', 'deny');
  assert.deepEqual(none, { ok: true, value: null });
  const bad = await answerConsent(
    fakeCloud(Promise.resolve.bind(Promise), () => Promise.reject(new Error('500'))),
    'az',
    'approve',
  );
  assert.ok(!bad.ok);
});
