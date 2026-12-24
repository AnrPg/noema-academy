/* The activities in a DOM (happy-dom), on the real core with a fake runtime: the element's parts as the app's styles and the
   suites address them (.act > .act-skip, .act-box, .act-bar, .act-note, .act-sr, .act-after, .caption), the fallback in the box, the
   bar's buttons; the theory block; the sim exercise's hints, its checks after Check, its answer and its text for the tutor. */
import '../../../../ui/test/dom.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { defineStudyElements } from '../../../study/ui/lit/base.ts';
import { ACTIVITY_PROTOCOL } from '../../domain/protocol.ts';
import { createActivityCore, type CoreHost } from '../../application/core.ts';
import type { ActivityDeps, MountContext } from '../../application/ports.ts';
import { activitiesUi } from '../host.ts';
import type { Exercise } from '../../../study/domain/pack.ts';

defineStudyElements();

function rig() {
  let ctx: MountContext | null = null;
  const deps: ActivityDeps<CoreHost, HTMLElement> = {
    runtimes: () => null,
    engines: () => ({
      expr: { evaluate: (src, env) => env[src], compile: () => null },
      catalog: { LIBRARY: [] },
      ids: () => [],
      has: () => false,
      loaded: () => null,
      load: () => Promise.resolve(null),
      engine: () => null,
    }),
    content: () => ({ TYPES: new Set(['sim']) }),
    log: { saved: () => null, attempt: () => null, record: () => undefined },
    page: {
      activities: () => ({
        items: [
          { id: 'a', runtime: 'fake@1', fallback: { text: 'A **bold** fallback' }, strings: { en: { ok1: 'The first rule' } } },
          { id: 'gone', runtime: 'nope@1', fallback: { text: 'gone' } },
        ],
      }),
      shownIn: () => ({ language: 'en' }),
      config: () => undefined,
      setting: () => undefined,
      setSetting: () => undefined,
      asset: p => p,
      num: n => String(n),
      viewport: () => ({ width: 1200, height: 800 }),
      theme: () => ({}),
    },
    time: { now: () => 1, after: () => () => undefined, every: () => () => undefined, seed: () => 1, uid: () => 'u' },
    errors: { report: () => ({}) as never },
    t: (k, v) => k + (v ? ' ' + JSON.stringify(v) : ''),
    warn: () => undefined,
    protocol: ACTIVITY_PROTOCOL,
  };
  const core = createActivityCore<HTMLElement>(deps);
  core.registerRuntime({
    id: 'fake@1',
    version: 1,
    mount: (box, c) => {
      ctx = c;
      box.append(Object.assign(document.createElement('div'), { className: 'sim' }));
      return { send: () => undefined, close: () => undefined, values: () => ({ ok1: true, ok2: false }) };
    },
  });
  const graded: unknown[] = [];
  const ui = activitiesUi(core, {
    t: (k, v) => k + (v ? ' ' + JSON.stringify(v) : ''),
    grade: (_ex, a) => {
      graded.push(a);
      return { ok: a.ok };
    },
    figure: () => null,
    report: () => undefined,
  });
  return { core, ui, graded, ctx: () => ctx };
}

test('an explorer block: its parts, its bar, its caption, then the runtime in its box', () => {
  const { ui } = rig();
  const wrap = ui.block({ t: 'interactive', activity: 'a', caption: 'A *caption*' }, 'sec1');
  document.body.replaceChildren(wrap);
  assert.equal(wrap.className, 'act-blk');
  const act = wrap.querySelector('.act');
  assert.ok(act);
  assert.equal(act.getAttribute('data-activity'), 'a');
  assert.deepEqual(
    [...act.children].map(c => c.className),
    ['act-skip', 'act-box act-fallback', 'act-bar', 'act-note', 'act-sr', 'act-after', 'caption'],
  );
  assert.equal(act.querySelector('.act-fbtext')?.innerHTML, 'A <strong>bold</strong> fallback');
  assert.equal(act.querySelector('.caption em')?.textContent, 'caption');
  const start = act.querySelector<HTMLButtonElement>('.act-bar .btn.primary');
  assert.equal(start?.textContent, '▶ engine.act.start');
  start.click();
  assert.equal(act.querySelector('.act-box')?.className, 'act-box act-running');
  assert.ok(act.querySelector('.act-box .sim'));
  assert.deepEqual(
    [...act.querySelectorAll('.act-bar .btn')].map(b => b.className),
    ['btn ghost small'],
  );
  assert.equal(act.querySelector('.act-note')?.textContent, 'engine.act.loading');
  assert.match(ui.asText({ activity: 'a', caption: 'c' }), /^\[Interactive activity a\] A \*\*bold\*\* fallback\nCaption: c$/);
});

test('an activity that cannot run: its fallback and why, no bar', () => {
  const { ui } = rig();
  const wrap = ui.block({ activity: 'gone' }, 's');
  document.body.replaceChildren(wrap);
  assert.equal(wrap.querySelector('.act-note')?.textContent, 'engine.act.notHere');
  assert.equal(wrap.querySelectorAll('.act-bar .btn').length, 0);
});

test('a sim exercise: hints, Check by the checks grader, which checks failed, its text for the tutor', () => {
  const { ui, graded, ctx } = rig();
  let locked = false;
  const ex = {
    id: 'e1',
    type: 'sim',
    activity: 'a',
    hints: ['first hint', 'second'],
    grade: { mode: 'checks', checks: [{ expr: 'ok1', label: 'ok1' }, { expr: 'ok2' }] },
  };
  const w = ui.exercise(ex as unknown as Exercise, { locked: () => locked, check: () => undefined, done: () => undefined });
  assert.ok(w);
  document.body.replaceChildren(w.el);
  assert.ok(w.el.querySelector('.act-exwrap > .act.act-ex .act-box .sim'));
  const hint = w.el.querySelector<HTMLButtonElement>('.row .btn.ghost');
  assert.equal(hint?.textContent, '💡 engine.act.hint {"left":2}');
  hint.click();
  assert.equal(w.el.querySelector('.act-hints .fb')?.textContent, 'first hint');
  assert.equal(hint.textContent, '💡 engine.act.hint {"left":1}');
  assert.equal(w.check?.(), null, 'nothing done yet: Check waits');
  ctx()?.onMessage(ACTIVITY_PROTOCOL.out('event', { name: 'tap' }));
  assert.equal(w.check(), false);
  assert.deepEqual(graded, [{ ok: false, score: 0.425 }]);
  assert.equal(w.el.querySelector('.act-checks-sum')?.textContent, 'engine.act.sim.checks {"met":1,"total":2}');
  assert.deepEqual(
    [...w.el.querySelectorAll('.act-checks li')].map(li => [li.className, li.textContent]),
    [['ok', '✓ The first rule']],
  );
  assert.equal(w.bonus?.(), -Math.round(8 * 0.15));
  assert.match(w.given?.() ?? '', /not passed, score 0\.425/);
  locked = true;
  w.reveal?.();
  assert.equal(hint.disabled, true);
});
