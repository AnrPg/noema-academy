/* ✨ The Claude screens in a DOM (happy-dom), over a fake Claude API, source files and cloud: ❓ Set up Claude (three ways,
   one open), ✨ Create with Claude (the three ways, way A's key check and form, a job's progress and question, the jobs to
   resume), the connector's OAuth consent and the cloud's sign-in, and the classic overlay's bar. In a real browser:
   tests/claude_api.js, tests/curriculum_app.js, tests/connector.js, tests/sources.js. */
import '../../../../ui/test/dom.ts';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { manualClock } from '../../../../adapters/memory/clock.ts';
import { catalogI18n } from '../../../../adapters/memory/i18n.ts';
import { arb } from '../../../../ui/test/services.ts';
import type { ClaudeApi, CloudAuth, NewJob } from '../../application/claude-guide.ts';
import type { ClaudeJob } from '../../domain/claude-guide.ts';
import {
  defineRoadmapsUi,
  NoemaClaudeGuide,
  NoemaClaudeSetup,
  NoemaCloudForm,
  NoemaOauthConsent,
  NoemaRoadmapOverlayBar,
  type ClaudeGuidePort,
  type GuideOptions,
} from '../index.ts';

defineRoadmapsUi();
afterEach(() => {
  document.body.replaceChildren();
});

const ROOT = new URL('../../../../../i18n/', import.meta.url).pathname;
const i18n = catalogI18n({ en: { ...arb(ROOT + 'loader/en.arb'), ...arb(ROOT + 'roadmaps-map/en.arb') } });
const flush = async (): Promise<void> => {
  for (let i = 0; i < 4; i++) await new Promise(r => setTimeout(r, 0));
};
const all = (root: ParentNode, sel: string): HTMLElement[] => [...root.querySelectorAll<HTMLElement>(sel)];
const one = (root: ParentNode, sel: string): HTMLElement => {
  const e = root.querySelector<HTMLElement>(sel);
  assert.ok(e, 'no ' + sel);
  return e;
};
const lastText = (root: ParentNode, sel: string): string =>
  all(root, sel)
    .map(e => e.textContent)
    .pop() ?? '';
const button = (root: ParentNode, text: string): HTMLButtonElement => {
  const b = all(root, 'button').find(x => x.textContent.includes(text));
  assert.ok(b, 'no button ' + text);
  return b as HTMLButtonElement;
};
const fill = (e: HTMLElement, value: string): void => {
  (e as HTMLInputElement).value = value;
  e.dispatchEvent(new Event('input'));
};
const KEY = 'sk-ant-api03-' + 'x'.repeat(40);

interface Fakes {
  port: ClaudeGuidePort;
  claude: ClaudeApi & {
    keys: Record<string, [string, boolean]>;
    created: NewJob[];
    answers: string[];
    deleted: string[];
    jobsList: ClaudeJob[];
  };
  calls: string[];
}
function fakes(o: { mcp?: string; confirm?: boolean; session?: boolean } = {}): Fakes {
  const calls: string[] = [];
  const keys: Record<string, [string, boolean]> = {};
  const claude: Fakes['claude'] = {
    keys,
    created: [],
    answers: [],
    deleted: [],
    jobsList: [],
    Key: {
      get: acc => keys[acc]?.[0] ?? '',
      set: (acc, k, remember) => {
        keys[acc] = [k, remember];
      },
      remembered: acc => !!keys[acc]?.[1],
      looksValid: k => /^sk-ant-[A-Za-z0-9_-]{20,}$/.test(k.trim()),
    },
    models: () =>
      Promise.resolve([
        { id: 'claude-opus-9', name: 'Opus 9' },
        { id: 'claude-sonnet-9', name: 'Sonnet 9' },
      ]),
    defaultModel: list => list.find(m => /sonnet/.test(m.id))?.id ?? '',
    cost: () => 0.5,
    jobs: () => Promise.resolve(claude.jobsList),
    create: j => {
      claude.created.push(j);
      j.onLog('uploading');
      return Promise.resolve({
        id: 'cj_1',
        title: j.title,
        created: 0,
        status: 'question',
        question: 'Which order?',
        usage: {},
        model: j.model,
        budget: j.budget,
      });
    },
    run: () => Promise.resolve(),
    answer: (_j, _k, text) => {
      claude.answers.push(text);
      return Promise.resolve();
    },
    saveJob: () => Promise.resolve(),
    deleteJob: id => {
      claude.deleted.push(id);
      return Promise.resolve();
    },
  };
  const cloud: CloudAuth = {
    session: () => ((o.session ?? true) ? { user: { email: 'ana@example.org' } } : null),
    signIn: (e: string) => {
      calls.push('signIn ' + e);
      return Promise.resolve();
    },
    signUp: () => Promise.resolve({}),
    recover: () => Promise.resolve(),
    signOut: () => Promise.resolve(),
    oauthDetails: () => Promise.resolve(null),
    oauthConsent: (_id, action) => Promise.resolve(action === 'approve' ? { redirect_url: 'https://claude.ai/cb?code=1' } : null),
  };
  const port: ClaudeGuidePort = {
    i18n,
    clock: manualClock(),
    claude: () => claude,
    files: () => null,
    cloud: () => cloud,
    mcpUrl: () => o.mcp ?? 'https://noema.test/mcp',
    skillUrl: () => '/downloads/noema-pack-builder.zip',
    prefs: { budget: () => 15, setBudget: () => undefined, model: () => null, setModel: () => undefined },
    subjectTaken: () => false,
    importPack: () => Promise.resolve({ id: 'heart', title: 'Heart' }),
    toast: t => calls.push('toast ' + t),
    confirm: () => o.confirm ?? true,
    copy: () => Promise.resolve(true),
    openRoadmaps: () => calls.push('roadmaps'),
    openGuide: (_a, g: GuideOptions) => calls.push('guide ' + (g.way ?? '')),
    navigate: url => calls.push('go ' + url),
    appHref: () => '/',
    wakeLock: () => Promise.resolve(null),
    report: (_e, w) => calls.push('report ' + w),
  };
  return { port, claude, calls };
}
function guide(f: Fakes, o: { way?: 'A' | 'B' | 'C' } = {}): NoemaClaudeGuide {
  const g = new NoemaClaudeGuide(f.port, {
    acc: 'acc',
    close: () => f.calls.push('close'),
    finish: s => f.calls.push('finish ' + s.id),
    ...o,
  });
  document.body.append(g);
  return g;
}

test('❓ Set up Claude: three ways, the one asked for open, drawn before it is on the page', () => {
  const f = fakes();
  const v = new NoemaClaudeSetup(f.port, 'acc', 'C').redraw();
  assert.equal(v.isConnected, false);
  const ways = all(v, '.cg-way');
  assert.equal(ways.length, 3);
  assert.deepEqual(
    ways.map(w => (w as HTMLDetailsElement).open),
    [false, false, true],
  );
  assert.match(one(v, '.cg-way-c').textContent, /recommended for Roadmaps/);
  assert.equal(all(ways[0] as HTMLElement, '.cg-steps > .cg-step').length, 4, 'way A: the four steps of the key');
  assert.equal(all(ways[1] as HTMLElement, '.cg-steps > .cg-step').length, 6, 'way B: account, code, connector, skill, ask, study');
  assert.equal(all(ways[2] as HTMLElement, '.cg-steps > .cg-step').length, 7, 'way C: the four, choose, paste, back');
  document.body.append(v);
  assert.ok(v.classList.contains('cg-setup'));
  button(v, '✨').click();
  button(v, '🧭').click();
  assert.deepEqual(f.calls, ['guide A', 'roadmaps']);
});

test('✨ the guide: three ways; way B shows the connector’s address, and without one no connector step', async () => {
  const f = fakes();
  const g = guide(f);
  await flush();
  assert.equal(all(g, '.cg-choice').length, 3);
  assert.match(one(g, '.cg-choice-c').textContent, /⭐/);
  button(g, 'In the Claude app').click();
  await flush();
  assert.equal(all(g, '.cg-steps > .cg-step').length, 6);
  assert.equal(one(g, '.cg-url').textContent, 'https://noema.test/mcp');
  assert.ok(one(g, '.cg-step a[href^="https://claude.ai/"]'));
  one(g, '.cg-back').click();
  await flush();
  assert.equal(all(g, '.cg-choice').length, 3, 'back to the three ways');
  const none = guide(fakes({ mcp: '' }), { way: 'B' });
  await flush();
  assert.equal(all(none, '.cg-steps > .cg-step').length, 5);
  assert.equal(none.querySelector('.cg-url'), null);
});

test('✨ way A: the key is checked, the newest Sonnet preselected; Start says what is missing, then makes the job', async () => {
  const f = fakes();
  const g = guide(f, { way: 'A' });
  await flush();
  assert.equal(all(g, '.cg-steps > .cg-step').length, 7);
  button(g, 'Start').click();
  await flush();
  assert.match(lastText(g, '.cg-kstat.bad'), /key/);
  fill(one(g, 'input[type=password]'), 'hello');
  button(g, '✔️').click();
  await flush();
  assert.match(one(g, '.cg-kstat').textContent, /does not look like/);
  fill(one(g, 'input[type=password]'), KEY);
  button(g, '✔️').click();
  await flush();
  assert.match(one(g, '.cg-kstat').textContent, /✅/);
  assert.equal((one(g, '.cg-model select') as HTMLSelectElement).value, 'claude-sonnet-9');
  assert.deepEqual(f.claude.keys['acc'], [KEY, true], 'remembered on this device (the box was ticked: no key before)');
  button(g, 'Start').click();
  await flush();
  assert.match(lastText(g, '.cg-kstat.bad'), /file or link/);
  fill(one(g, 'textarea'), 'https://example.org/pumps.html');
  button(g, 'Start').click();
  await flush();
  assert.match(lastText(g, '.cg-kstat.bad'), /👆/);
  fill(one(g, 'input.noema-input:not([type])'), 'Pumps');
  button(g, 'Start').click();
  await flush();
  assert.equal(f.claude.created.length, 1);
  const [made] = f.claude.created;
  assert.ok(made);
  assert.equal(made.subjectId, 'pumps');
  assert.deepEqual(made.links, ['https://example.org/pumps.html']);
  assert.equal(made.model, 'claude-sonnet-9');
  assert.ok(one(g, '.cg-status.question'), 'the job runs: Claude asks');
  assert.equal(one(g, '.cg-claudesays').textContent, 'Which order?');
  button(g, 'Send').click();
  await flush();
  assert.deepEqual(f.claude.answers, ['Continue and finish the pack.'], 'an empty answer: the default message to Claude');
});

test('✨ the jobs to resume, a finished job opens its subject', async () => {
  const f = fakes();
  f.claude.jobsList.push(
    { id: 'j1', title: 'Heart by Claude', created: 0, status: 'paused', usage: {}, model: 'm', budget: 5 },
    { id: 'j2', title: 'Done', created: 0, status: 'done', usage: {}, model: 'm', budget: 5, pack: { subject: { id: 'heart' } } },
  );
  const g = guide(f);
  await flush();
  assert.match(one(g, '.cg-resume').textContent, /Heart by Claude/);
  assert.doesNotMatch(one(g, '.cg-resume').textContent, /Done/);
  button(one(g, '.cg-resume'), 'Delete').click();
  await flush();
  assert.deepEqual(f.claude.deleted, ['j1']);
  f.claude.jobsList.splice(0, 1);
  const done = f.claude.jobsList[0];
  assert.ok(done);
  done.status = 'question';
  const h = guide(f);
  await flush();
  button(one(h, '.cg-resume'), 'Resume').click();
  await flush();
  assert.ok(one(h, '.cg-status.question'));
  done.status = 'done';
  h.requestUpdate();
  await flush();
  button(h, '📚').click();
  await flush();
  assert.ok(f.calls.includes('finish heart'));
  assert.ok(f.calls.some(c => c.startsWith('toast 📥')));
  assert.deepEqual(f.claude.deleted, ['j1', 'j2']);
});

test('🔗 the consent: who asks, what it may do, the site it goes back to; Allow follows the server', async () => {
  const f = fakes();
  const c = new NoemaOauthConsent(f.port, 'az1', { client: { client_name: 'Claude' }, redirect_uri: 'https://claude.ai/api/cb' });
  document.body.append(c);
  await flush();
  assert.match(c.textContent, /ana@example\.org/);
  assert.equal(all(c, '.noema-consent li').length, 4);
  assert.match(one(c, 'p.tiny').textContent, /claude\.ai/);
  button(c, 'Allow').click();
  await flush();
  assert.deepEqual(f.calls, ['go https://claude.ai/cb?code=1']);
  assert.ok(button(c, 'Deny').disabled, 'the page is leaving: no second answer');
  const d = new NoemaOauthConsent(f.port, 'az2', null);
  document.body.append(d);
  await flush();
  assert.match(d.textContent, /Claude wants/);
  button(d, 'Deny').click();
  await flush();
  assert.match(d.textContent, /cancel/i, 'nowhere to go back to: the page says so');
});

test('☁️ the cloud form: sign in, or create an account with a name', async () => {
  const f = fakes();
  let done = 0;
  const form = new NoemaCloudForm(
    f.port,
    () => done++,
    () => f.calls.push('back'),
  );
  document.body.append(form);
  await flush();
  fill(one(form, 'input[type=email]'), ' ana@example.org ');
  fill(one(form, 'input[type=password]'), 'pw');
  one(form, '.btn.primary').click();
  await flush();
  assert.deepEqual(f.calls, ['signIn ana@example.org']);
  assert.equal(done, 1);
  assert.equal(all(form, 'input').length, 2);
  one(form, '.linkish').click();
  await flush();
  assert.equal(all(form, 'input').length, 3, 'creating an account asks for a name');
  assert.equal((one(form, 'input[type=email]') as HTMLInputElement).value.trim(), 'ana@example.org', 'what was typed stays');
});

test('the classic map’s bar: a member adds no steps and shares nothing', async () => {
  const calls: string[] = [];
  const bar = (member: boolean): NoemaRoadmapOverlayBar => {
    const b = new NoemaRoadmapOverlayBar(i18n, {
      member,
      library: () => calls.push('library'),
      addStep: () => calls.push('add'),
      share: () => calls.push('share'),
      settings: () => calls.push('settings'),
      close: () => calls.push('close'),
    });
    document.body.append(b);
    return b;
  };
  const owner = bar(false),
    member = bar(true);
  await flush();
  one(owner, '.cm-addstepbtn');
  one(owner, '.cm-sharetool');
  assert.equal(member.querySelector('.cm-addstepbtn'), null);
  assert.equal(member.querySelector('.cm-sharetool'), null);
  for (const sel of ['.cm-addstepbtn', '.cm-sharetool', '.cm-settingsbtn']) one(owner, sel).click();
  assert.deepEqual(calls, ['add', 'share', 'settings']);
});
