/* The whole page's home (shell: false) as 99_qa.js arranged it, in a DOM (happy-dom): a new learner's big button starts the
   lesson, today's languages join the session, each language's lane row gathers its doors, the drills and the grammar lane go
   under the lanes, the map's chips compact with a legend and the far part folded; the wrap is installed once. */
import { GlobalRegistrator } from '@happy-dom/global-registrator';
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { FrameHomeModel, HomePort } from '../../ports/lang-screens/home.ts';
import { arrangeClassicHome, arrangeClassicHomes } from './classic-home.ts';
import type { LegacyLangRuntime } from './runtime.ts';

if (!GlobalRegistrator.isRegistered) GlobalRegistrator.register({ url: 'http://localhost/' });

const STATE_LABEL: Record<string, string> = { passed: '✓ passed', open: '○ open', locked: '🔒 locked' };

function fake(kind: 'start' | 'session') {
  const went: string[] = [];
  const rt = {
    LT: (k: string, p?: object) => k + (p ? JSON.stringify(p) : ''),
    STATE_LABEL,
    info: (c: string) => ({ flag: c === 'de' ? '🇩🇪' : '🇮🇱', label: c === 'de' ? 'German' : 'Hebrew', name: c }),
    go: (x: string) => went.push(x),
    VIEWS: {} as LegacyLangRuntime['VIEWS'],
  } as unknown as LegacyLangRuntime;
  const home = {
    home: () => ({ card: { kind, title: 'S00 Hello', flags: null, node: kind === 'start' ? 'l0' : null } }) as unknown as FrameHomeModel,
    start: () => went.push('start'),
  } as unknown as HomePort;
  return { rt, home, went };
}

const chip = (flag: string, s: string): string =>
  `<span class="lx-ns ns-${s}" title="x: ${STATE_LABEL[s] ?? s}">${flag} ${STATE_LABEL[s] ?? s}</span>`;
function classic(disabled: boolean): HTMLElement {
  const v = document.createElement('div');
  const nodes = Array.from(
    { length: 9 },
    (_, i) => `<button class="lx-node">${chip('🇩🇪', i < 2 ? 'passed' : i < 3 ? 'open' : 'locked')}</button>`,
  ).join('');
  v.innerHTML =
    `<div class="lx-hero"><h1>T</h1><div class="row"><button class="btn primary lx-go"${disabled ? ' disabled' : ''}>✅ nothing</button></div></div>` +
    `<div class="lx-polyhome"><div class="lx-today">today</div><div class="row lx-polydrills">poly</div></div>` +
    `<div class="lx-lessons"><div class="lx-card lx-lessonbtn" data-node="l0">S00</div></div>` +
    `<div class="lx-prodlanes"><h2>lanes</h2><div class="lx-lanerow" data-lang="de"><button class="lx-towrite">w</button><button class="lx-totutor">t</button></div></div>` +
    `<div class="row lx-drills"><button class="lx-scriptbtn ghost" data-lang="de">🇩🇪 Script</button><button>🧩 Veg</button><button>🧩 Fruit</button></div>` +
    `<div class="row lx-libraries"><button>🇩🇪 German</button></div>` +
    `<div class="lx-glane">grammar</div>` +
    `<div class="row lx-maphead"><h2>map</h2></div><div class="lx-nodes">${nodes}</div>`;
  return v;
}

describe('legacy adapter · the whole page’s home', () => {
  test('a new learner: the big button starts the next lesson', () => {
    const f = fake('start'),
      v = classic(true);
    arrangeClassicHome(f.rt, f.home, v);
    const go = v.querySelector<HTMLButtonElement>('.lx-go');
    assert.ok(go && !go.disabled);
    assert.equal(go.dataset['go'], 'start');
    assert.equal(go.textContent, '▶ lang.qa.start{"lesson":"S00 Hello"}');
    go.click();
    assert.deepEqual(f.went, ['start']);
  });

  test('something due: the session button stays', () => {
    const f = fake('session'),
      v = classic(false);
    arrangeClassicHome(f.rt, f.home, v);
    assert.equal(v.querySelector('.lx-go')?.textContent, '✅ nothing');
  });

  test('the order: session (with today’s languages) · next lesson · lanes (doors, drills) · grammar · map', () => {
    const f = fake('session'),
      v = classic(false);
    arrangeClassicHome(f.rt, f.home, v);
    assert.ok(v.querySelector('.lx-hero .lx-today'));
    assert.deepEqual(
      [...v.children].map(e => [...e.classList].find(c => c.startsWith('lx-')) ?? ''),
      ['lx-hero', 'lx-lessons', 'lx-prodlanes', 'lx-glane', 'lx-maphead', 'lx-maplegend', 'lx-nodes', 'lx-mapmore'],
    );
    const row = v.querySelector('.lx-lanerow[data-lang=de] .lx-laneacts');
    assert.deepEqual(
      [...(row?.children ?? [])].map(b => b.className),
      ['btn small lx-togrammar', 'lx-towrite', 'lx-scriptbtn', 'lx-topec', 'lx-totutor'],
    );
    assert.equal(v.querySelector('.lx-scriptbtn')?.textContent, 'Script');
    assert.equal(v.querySelector('.lx-prodlanes h2')?.textContent, '🧭 lang.qa.yourLanes');
    assert.ok(v.querySelector('.lx-prodlanes .lx-polydrills') && v.querySelector('.lx-prodlanes .lx-drills .lx-sortfold'));
    assert.equal(v.querySelector('.lx-sortfold summary')?.textContent, '🧩 lang.qa.sortFold{"n":2}');
    v.querySelector<HTMLButtonElement>('.lx-togrammar')?.click();
    assert.deepEqual(f.went, ['#/grammar/de']);
  });

  test('the map: flag and sign per chip, the legend, the far part folded until “whole map”', () => {
    const f = fake('session'),
      v = classic(false);
    arrangeClassicHome(f.rt, f.home, v);
    assert.equal(v.querySelector('.lx-maplegend')?.textContent, '✓ passed · ○ open · 🔒 locked');
    const ns = v.querySelector('.lx-ns');
    assert.equal(ns?.textContent, '🇩🇪 ✓');
    assert.equal(ns.getAttribute('aria-label'), 'x: ✓ passed');
    const nodes = [...v.querySelectorAll<HTMLElement>('.lx-node')];
    assert.equal(nodes.filter(n => n.hidden).length, 3, 'near: up to three steps after the last open one');
    assert.equal(v.querySelector('.lx-mapmore')?.textContent, '🗺️ lang.qa.wholeMap{"n":3}');
    v.querySelector<HTMLButtonElement>('.lx-mapmore')?.click();
    assert.ok(nodes.every(n => !n.hidden) && !v.querySelector('.lx-mapmore'));
  });

  test('installed once: the older home draws, then this arranges it; an account course’s ✨ page is left alone', () => {
    const f = fake('session');
    let drawn = 0;
    f.rt.VIEWS['home'] = v => {
      drawn++;
      v.append(classic(false));
    };
    arrangeClassicHomes(f.rt, f.home);
    arrangeClassicHomes(f.rt, f.home);
    const v = document.createElement('div');
    f.rt.VIEWS['home'](v, { name: 'home', arg: null, arg2: null });
    assert.equal(drawn, 1);
    assert.ok(v.querySelector('.lx-maplegend'));
    const bare = document.createElement('div');
    bare.innerHTML = '<p>✨</p>';
    arrangeClassicHome(f.rt, f.home, bare);
    assert.equal(bare.innerHTML, '<p>✨</p>');
  });
});
