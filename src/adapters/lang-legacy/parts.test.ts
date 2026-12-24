/* The pieces the adapter's models hand the screens (in a DOM: happy-dom), over fake ports: foreign runs in prose (a word of
   the course, else a span with its font and direction, all inline), the notes only when there are any, the tutor's
   intents as the frame's ⋮ actions, the answer field, the depth widgets and the toast. */
import { GlobalRegistrator } from '@happy-dom/global-registrator';
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { LangScreenPorts } from '../../ports/lang-screens/views.ts';
import { contrastL, contrastView, mdView, registerDeepWidgets, scriptInput, toast, tutorActs, wordsIn, type ItemWidgets } from './parts.ts';
import type { LegacyCourse } from './runtime.ts';

if (!GlobalRegistrator.isRegistered) GlobalRegistrator.register({ url: 'http://localhost/' });

function fake(notes = 0) {
  const log: string[] = [];
  const m = { yours: Array.from({ length: notes }, () => ({})), learning: [], others: [] };
  const P = {
    words: {
      notes: (n: readonly unknown[], page: string | null) => (log.push(`notes ${String(n.length)} ${String(page)}`), m),
      contrast: () => (log.push('contrast'), m),
    },
    course: { id: 'course' },
    script: { id: 'script' },
    polyprod: { openTutor: (ctx: { lang?: string; intent?: string }) => log.push(`tutor ${ctx.lang ?? ''} ${ctx.intent ?? ''}`) },
  } as unknown as LangScreenPorts;
  return { P, log };
}

describe('legacy adapter · parts', () => {
  test('prose with runs of another script: a word of the course, else a span in its direction; every run inline', () => {
    const rt = {
      UI: { C: { lang: { he: {} } } as unknown as LegacyCourse },
      word: (code: string, text: string, o?: { sub?: boolean }) => {
        const e = document.createElement('noema-lang-word');
        e.textContent = `${code}:${text}:${String(o?.sub)}`;
        return e;
      },
    };
    const out = wordsIn(rt, document, 'Say שלום, not سلام.');
    assert.equal(out[0], 'Say ');
    const he = out[1] as HTMLElement,
      ar = out[3] as HTMLElement;
    assert.equal(he.textContent, 'he:שלום:false');
    assert.equal(he.dataset['inline'], '1');
    assert.deepEqual([ar.localName, ar.lang, ar.dir, ar.textContent, ar.dataset['inline']], ['span', 'ar', 'rtl', 'سلام', '1']);
    assert.equal(out[4], '.');
    assert.deepEqual(wordsIn(rt, document, null), []);
  });

  test('the notes of a place: none drawn when there are none; the sections with the ports when there are', () => {
    const none = fake(0);
    assert.deepEqual(contrastView(document, none.P, contrastL(['a'], 'de')), []);
    assert.deepEqual(none.log, ['notes 1 de']);
    const some = fake(1),
      [el] = contrastView(document, some.P, { sorted: true }, { compact: true });
    assert.deepEqual(some.log, ['contrast']);
    assert.equal(el?.localName, 'noema-lang-notes');
    assert.equal((el as unknown as { compact: boolean }).compact, true);
    const tail = document.createElement('button');
    assert.equal(contrastView(document, none.P, contrastL([], null), { tail }).length, 1, 'the ✨ button alone is drawn');
    const md = mdView(document, some.P, 42, { forLang: 'de', inline: true }) as HTMLElement & Record<string, unknown>;
    assert.deepEqual(
      [md.localName, md['text'], md['forLang'], md['inline'], md['words'], md['port']],
      ['noema-lang-md', '42', 'de', true, some.P.words, some.P.course],
    );
  });

  test('the tutor’s intents as the frame’s ⋮: its words without the sign; each opens the drawer with its intent', () => {
    const { P, log } = fake();
    const acts = tutorActs({ LT: k => (k === 'lang.tutor.intent.compare' ? 'Compare' : k) }, () => P, { lang: 'de', fn: 'fn.x' }, [
      'compare',
      'quiz',
    ]);
    assert.deepEqual(
      acts.map(a => [a.label, a.icon, a.sub]),
      [
        ['Compare', 'chat', 'lang.frame.tutor'],
        ['lang.tutor.intent.quiz', 'chat', 'lang.frame.tutor'],
      ],
    );
    acts[1]?.run();
    assert.deepEqual(log, ['tutor de quiz']);
    assert.ok(document.querySelector('noema-lang-tutor'));
  });

  test('the answer field of a language: the script port, its options', () => {
    const { P } = fake(),
      enter = (): void => undefined;
    const { el } = scriptInput(document, P, 'zh', { placeholder: 'type', onEnter: enter, cls: 'lx-typein' });
    const e = el as HTMLElement & Record<string, unknown>;
    assert.deepEqual(
      [e.localName, e['port'], e['code'], e['placeholder'], e['onEnter'], e['cls'], e['autofocus']],
      ['noema-lang-typein', P.script, 'zh', 'type', enter, 'lx-typein', false],
    );
  });

  test('the depth items: their element, and a sorting item keeps each word’s result for the record', () => {
    const { P } = fake(),
      W: ItemWidgets = {};
    registerDeepWidgets(W, document, () => P);
    assert.deepEqual(Object.keys(W), ['vpick', 'vsort', 'vorder', 'vsteps']);
    const it = { type: 'vsort', lang: 'de' } as { type: string; lang: string; perLex?: unknown },
      got: boolean[] = [];
    const el = W['vsort']?.(it, ok => got.push(ok)) as HTMLElement & {
      code: string;
      done: (ok: boolean, perLex?: Record<string, boolean>) => void;
    };
    assert.equal(el.localName, 'noema-lang-deep-item');
    assert.equal(el.code, 'de');
    el.done(false, { a: true, b: false });
    assert.deepEqual(got, [false]);
    assert.deepEqual(it.perLex, { a: true, b: false });
  });

  test('a toast: one at a time, as a status', () => {
    toast(document, 'one');
    toast(document, 'two');
    const ts = document.querySelectorAll('.lx-toast');
    assert.equal(ts.length, 1);
    assert.equal(ts[0]?.textContent, 'two');
    assert.equal(ts[0]?.getAttribute('role'), 'status');
    ts[0]?.remove();
  });
});
