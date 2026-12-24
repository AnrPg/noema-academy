/* The ways to the lanes on the course's home in a DOM (happy-dom), over fake ports: each part drawn at once as it joins the
   page (the older home code arranges it right after), its classes and buttons as the frame and the suites name them, and
   what a press does; the tutor's row of a lesson. The whole home in a real browser: tests/lang_walkthrough.js, lang_poly.js,
   lang_prod.js, lang_script.js, lang_speech.js. The lang.* words show as their key's last part here. */
import './dom.ts';
import assert from 'node:assert/strict';
import { afterEach, describe, test } from 'node:test';
import type { CourseLang, CoursePort } from '../../ports/lang-screens/course.ts';
import type { PolyHome, PolyProdPort, TutorCtx } from '../../ports/lang-screens/polyprod.ts';
import type { ScriptPort } from '../../ports/lang-screens/script.ts';
import { defineUi } from '../index.ts';
import { defineArea5 } from '../screens/languages-activities.ts';
import { mount } from './services.ts';

defineUi();
defineArea5();
afterEach(() => {
  document.body.replaceChildren();
});

const lang = (code: string, flag: string, label: string): CourseLang => ({ code, flag, label, name: label, known: 0, total: 1 });
const LANGS = [lang('de', '🇩🇪', 'German'), lang('he', '🇮🇱', 'Hebrew')];

function fakes(home: PolyHome = { today: null, drills: null }) {
  const log: string[] = [];
  const course = {
    strip: () => ({ langs: LANGS, current: null, explainName: 'English' }),
    go: (h: string) => log.push('go ' + h),
  } as unknown as CoursePort;
  const poly = {
    polyHome: () => home,
    toggleToday: (c: string) => log.push('today ' + c),
    openTutor: (ctx: TutorCtx) => log.push(`tutor ${ctx.lang ?? ''} ${ctx.intent ?? ''} ${ctx.node ?? ''}`),
    onTutor: () => () => undefined,
    tutor: () => null,
  } as unknown as PolyProdPort;
  const script = { about: (c: string) => (c === 'he' ? 'letters' : 'spelling') } as unknown as ScriptPort;
  return { log, course, poly, script };
}

/** A part as the older home makes it: its properties first, then on the page (it must be drawn by then). */
function part(host: HTMLElement, tag: string, props: Record<string, unknown>): HTMLElement {
  const e = document.createElement(tag);
  Object.assign(e, props);
  host.append(e);
  return e;
}
const click = (root: Element, sel: string): void => {
  const b = root.querySelector<HTMLElement>(sel);
  assert.ok(b, 'no ' + sel);
  b.click();
};

describe('the ways to the lanes on the course’s home', () => {
  test('✍️ 📖 🎓 a row per language, drawn as it joins the page; each button opens its lane or the tutor', () => {
    const f = fakes(),
      host = mount(),
      e = part(host, 'noema-lang-prodlanes', { port: f.poly, course: f.course });
    assert.ok(e.classList.contains('lx-prodlanes'));
    assert.deepEqual(
      [...e.querySelectorAll<HTMLElement>('.lx-lanerow')].map(r => r.dataset['lang']),
      ['de', 'he'],
    );
    const row = e.querySelector('.lx-lanerow[data-lang="he"]');
    assert.ok(row);
    assert.equal(row.querySelector('.lx-flag')?.textContent, '🇮🇱');
    assert.equal(row.querySelectorAll('button').length, 3);
    click(row, '.lx-towrite');
    click(row, '.lx-toread');
    click(row, '.lx-totutor');
    assert.deepEqual(f.log, ['go #/write/he', 'go #/read/he', 'tutor he chat ']);
    assert.ok(document.querySelector('noema-lang-tutor'), 'the tutor’s drawer is on the page');
  });

  test('drawn once: the older home code may move its buttons', async () => {
    const f = fakes(),
      host = mount(),
      e = part(host, 'noema-lang-prodlanes', { port: f.poly, course: f.course });
    const hold = document.createElement('div');
    for (const b of e.querySelectorAll('button')) hold.append(b);
    (e as HTMLElement & { requestUpdate(): void }).requestUpdate();
    await (e as HTMLElement & { updateComplete: Promise<boolean> }).updateComplete;
    assert.equal(e.querySelectorAll('button').length, 0, 'not drawn again');
    assert.equal(hold.querySelectorAll('button').length, 6);
  });

  test('🎧 a row per language', () => {
    const f = fakes(),
      e = part(mount(), 'noema-lang-speechlanes', { course: f.course });
    assert.ok(e.classList.contains('lx-speechlanes'));
    assert.equal(e.querySelectorAll('.lx-lanerow .lx-tolisten').length, 2);
    click(e, '.lx-lanerow[data-lang="de"] .lx-tolisten');
    assert.deepEqual(f.log, ['go #/listen/de']);
  });

  test('🔤 a button per language among the drills, named by what its lane is about', () => {
    const f = fakes(),
      e = part(mount(), 'noema-lang-scriptbtns', { port: f.script, course: f.course });
    assert.equal(e.style.display, 'contents');
    const bs = [...e.querySelectorAll<HTMLElement>('.lx-scriptbtn')];
    assert.deepEqual(
      bs.map(b => [b.dataset['lang'], b.textContent.replace(/\s+/g, ' ').trim()]),
      [
        ['de', '🔤 🇩🇪 spell'],
        ['he', '🔤 🇮🇱 letters'],
      ],
    );
    bs[1]?.click();
    assert.deepEqual(f.log, ['go #/script/he']);
  });

  test('today’s languages and the polyglot drills; one language studied: nothing', () => {
    const f = fakes({
        today: {
          langs: [
            { code: 'de', flag: '🇩🇪', label: 'German', name: 'German', on: true },
            { code: 'he', flag: '🇮🇱', label: 'Hebrew', name: 'Hebrew', on: false },
          ],
          partial: true,
        },
        drills: [{ type: 'parallel_translate', sign: '🔀', label: 'Translate', icon: 'edit' }],
      }),
      e = part(mount(), 'noema-lang-polyhome', { port: f.poly, course: f.course });
    assert.ok(e.classList.contains('lx-polyhome'));
    const chips = [...e.querySelectorAll<HTMLElement>('.lx-today .lx-todaychip')];
    assert.deepEqual(
      chips.map(c => [c.dataset['lang'], c.getAttribute('aria-pressed'), c.classList.contains('on')]),
      [
        ['de', 'true', true],
        ['he', 'false', false],
      ],
    );
    assert.ok(e.querySelector('.lx-today')?.textContent.includes('tomorrowAll'), 'some left out: tomorrow all again');
    chips[1]?.click();
    click(e, '.lx-polydrills [data-icon="globe"]');
    click(e, '.lx-polydrills [data-type="parallel_translate"]');
    assert.equal(e.querySelector('[data-type="parallel_translate"]')?.getAttribute('data-icon'), 'edit');
    assert.deepEqual(f.log, ['today he', 'go #/cmp', 'go #/poly/parallel_translate']);
    const one = part(mount(), 'noema-lang-polyhome', { port: fakes().poly, course: f.course });
    assert.equal(one.children.length, 0);
  });

  test('the tutor’s row of a lesson: its intents, each opens the tutor on this page', () => {
    const f = fakes(),
      e = part(mount(), 'noema-lang-tutorrow', {
        port: f.poly,
        course: f.course,
        ctx: { lang: 'de', node: 'n1' },
        intents: ['quiz', 'chat'],
      });
    return (e as HTMLElement & { updateComplete: Promise<boolean> }).updateComplete.then(() => {
      const bs = [...e.querySelectorAll<HTMLElement>('.lx-tutorrow button')];
      assert.deepEqual(
        bs.map(b => b.dataset['intent']),
        ['quiz', 'chat'],
      );
      bs[0]?.click();
      assert.deepEqual(f.log, ['tutor de quiz n1']);
    });
  });
});
