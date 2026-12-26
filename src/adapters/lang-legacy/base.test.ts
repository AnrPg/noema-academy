/* The course runtime of the page (base.ts, formerly engine/lang/00_base.js and the bridge 99zz_rt.js) over a happy-dom page
   and a small fake of langcore: every name the adapter reads of the runtime — a member of LegacyLangRuntime (runtime.ts and
   the groups' augmentations), of a group's narrower runtime interface (…Runtime extends it), or a plain `rt.<name>` in a
   module — is there (a group that reads a name the runtime does not build fails here, not in a browser); the frame's
   addresses; the learner stored and read under the same keys as before; the languages of today; the words; the page's
   public surface (window.NoemaLangUI). */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { Window as HappyWindow } from 'happy-dom';
import ts from 'typescript';
import { sameWord } from './base-words.ts';
import { courseRuntime, innerHashIn, langUiGlobal, shuffle, toHashIn, uniq, type BaseWin, type RuntimeDoors } from './base.ts';
import type { LegacyShell } from './shell.ts';

const ADAPTER = import.meta.dirname;

/** What the adapter reads of the runtime: name → the modules that read it. */
function read(): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  const add = (name: string, f: string): void => {
    let s = out.get(name);
    if (!s) out.set(name, (s = new Set()));
    s.add(f);
  };
  for (const f of readdirSync(ADAPTER).filter(x => x.endsWith('.ts') && !x.endsWith('.test.ts') && !x.startsWith('base'))) {
    const file = join(ADAPTER, f),
      src = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    const visit = (n: ts.Node): void => {
      if (ts.isInterfaceDeclaration(n) && /^(LegacyLangRuntime|\w+Runtime)$/.test(n.name.text))
        for (const m of n.members) if (m.name) add(m.name.getText(src), f);
      if (ts.isPropertyAccessExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === 'rt') add(n.name.text, f);
      ts.forEachChild(n, visit);
    };
    visit(src);
  }
  return out;
}

/** A page with a KV, the i18n runtime's absence and a fake langcore. */
function page(o: { log?: boolean } = {}) {
  const hw = new HappyWindow({ url: 'https://example.test/' });
  const kv = new Map<string, string>(),
    reported: string[] = [],
    events: string[] = [];
  const N = {
    dayNumber: () => 100,
    fromKV: (_C: unknown, rec: Record<string, unknown>) => ({
      settings: { ...((rec['settings'] as object | undefined) ?? {}) },
      langs: (rec['langs'] as object | undefined) ?? {},
      course: 'c1',
    }),
    toKV: (_C: unknown, L: { settings: unknown; langs: unknown }) => ({ settings: L.settings, langs: L.langs }),
    nfc: (s: string) => s.normalize('NFC'),
    stripMarks: (_c: string, s: string) => s.replace(/\p{M}/gu, ''),
    studyLangs: (all: readonly string[], answer: readonly string[] | null) => {
      const langs = answer ? all.filter(c => answer.includes(c)) : [...all];
      return { langs, chosen: !!answer, none: !langs.length };
    },
    scriptSession: () => [{ item: { type: 'glyph_form' } }],
  };
  const progress = {
    isOpen: () => !!o.log,
    records: () => ({}),
    saveSettings: (course: string, settings: unknown, prefs: unknown) => {
      events.push(`settings ${course} ${JSON.stringify(settings)} ${JSON.stringify(prefs)}`);
    },
    offlineSave: () => {
      events.push('offline');
    },
    live: () => {
      events.push('live');
    },
    onChange: () => {
      events.push('onChange');
    },
  };
  Object.assign(hw, {
    NoemaLang: N,
    NoemaCore: {
      errors: {
        report: (_e: unknown, r: { where: string }) => {
          reported.push(r.where);
        },
      },
      storage: {
        kv: {
          get: (k: string) => kv.get(k) ?? null,
          set: (k: string, v: string) => {
            kv.set(k, v);
          },
          keys: (p: string) => [...kv.keys()].filter(k => k.startsWith(p)),
        },
      },
      languages: {
        progress,
        translit: { shown: (_C: unknown, _L: unknown, _p: unknown, _c: string, t: string) => t, needs: () => false },
        offered: () => [{ code: 'de' }, { code: 'he' }, { code: 'fr' }],
        setStudy: (_acc: string, codes: readonly string[]) => {
          events.push('study ' + codes.join());
        },
      },
    },
  });
  const win = hw as unknown as BaseWin;
  const C = {
    languages: ['de', 'he'],
    lang: { de: { language: { script: 'Latn' }, lex: {} }, he: { language: { script: 'Hebr', dir: 'rtl' }, lex: {} } },
    concepts: {},
    functions: { 'fn.past': { title: 'Past', category: 'morphology' } },
    data: { course: { title: 'German · Hebrew', languages: ['de', 'he'] }, fields: [] },
    explainLang: 'en',
    nodes: {},
    order: [],
  };
  return { win, kv, reported, events, C, N };
}

/** The page shell and the ports are not part of these tests: asking for them is an error. */
const doors: RuntimeDoors = {
  shell: () => {
    throw new Error('no page shell in this test');
  },
  ports: () => {
    throw new Error('no ports in this test');
  },
  parts: () => {
    throw new Error('no screens in this test');
  },
  wordCard: () => {
    throw new Error('no screens in this test');
  },
  prodRun: () => {
    throw new Error('no screens in this test');
  },
};

describe('the course runtime of the page', () => {
  test('every name the adapter reads of the runtime is built (base.ts)', () => {
    const { win } = page(),
      rt = courseRuntime(win, doors) as unknown as Record<string, unknown>;
    const names = read();
    assert.ok(names.size > 50, 'the adapter is read');
    const missing = [...names].filter(([n]) => !(n in rt)).map(([n, fs]) => `${n} (${[...fs].join(', ')})`);
    assert.deepEqual(missing, [], 'read by the adapter (rt.<name>, or a member of a runtime interface) but not built by base.ts');
  });

  test('a course address inside the frame and back', () => {
    const FR = { base: '#/lang/c1' };
    assert.equal(toHashIn(FR, '#/c/apple'), '#/lang/c1/c/apple');
    assert.equal(toHashIn(FR, '#/'), '#/lang/c1');
    assert.equal(toHashIn(FR, ''), '#/lang/c1');
    assert.equal(innerHashIn(FR, '#/lang/c1/fn/past/de'), '#/fn/past/de');
    assert.equal(innerHashIn(FR, '#/lang/c1/'), '#/');
    assert.equal(innerHashIn(FR, '#/library'), null, 'the frame shows another page');
    assert.equal(innerHashIn({ base: '' }, '#/c/x'), null, 'no course open');
  });

  test('the small helpers', () => {
    assert.deepEqual(uniq(['a', 'b', 'a']), ['a', 'b']);
    const a = [1, 2, 3, 4, 5];
    assert.deepEqual([...shuffle(a)].sort(), a, 'a shuffled copy has the same items');
    assert.deepEqual(a, [1, 2, 3, 4, 5], 'the list itself is left as it is');
    const strip = (t: string) => t.replace(/\p{M}/gu, ''),
      nfc = (t: string) => t.normalize('NFC');
    assert.ok(sameWord(strip, nfc, 'كِتَاب', 'كِتَابٌ'), 'the case ending aside');
    assert.ok(!sameWord(strip, nfc, 'كَتَبَ', 'كُتُب'), 'other vowels');
    assert.ok(!sameWord(strip, nfc, 'abc', 'abd'));
  });

  test('the learner: stored and read under the same keys, the settings at once on the learning log', () => {
    const { win, kv, C, events } = page(),
      rt = courseRuntime(win, doors);
    assert.deepEqual(events, ['live', 'onChange'], 'the runtime listens to the log once');
    Object.assign(rt.UI, { acc: 'anr', id: 'c1', C, data: C.data });
    kv.set('noema1:anr:s:lang:c1:prefs', JSON.stringify({ lang: 'he' }));
    kv.set('noema1:anr:s:lang:c1:langs', JSON.stringify({ de: { items: { w1: { seen: 99 } } } }));
    kv.set('noema1:anr:s:lang:c1:broken', '{');
    const L = rt.loadLearner();
    rt.UI.L = L;
    const prefs = (): Record<string, unknown> => rt.UI.prefs;
    assert.deepEqual(prefs(), { lang: 'he' });
    assert.deepEqual(L.settings['languages'], ['de', 'he'], 'D21: the course says what it teaches now');
    prefs()['x'] = 1;
    rt.save(true);
    assert.deepEqual(JSON.parse(kv.get('noema1:anr:s:lang:c1:prefs') ?? ''), { lang: 'he', x: 1 });
    assert.deepEqual(JSON.parse(kv.get('noema1:anr:s:lang:c1:settings') ?? ''), { languages: ['de', 'he'] });
    assert.equal(rt.today(), 100);
    assert.deepEqual(rt.activeLangs(), ['de', 'he']);
    assert.equal(rt.courseTitle(), 'German · Hebrew', 'a title of language names: the languages studied');
    assert.equal(rt.scriptSessionSteps().length, 1, 'German met the day before: its script items');
    prefs()['today'] = { day: 100, langs: ['he'] };
    assert.deepEqual(rt.todayLangs(), ['he'], "today's languages");
    prefs()['today'] = { day: 99, langs: ['he'] };
    assert.deepEqual(rt.todayLangs(), ['de', 'he'], 'another day: all of them');
    rt.UI.scope = 'de';
    assert.deepEqual(rt.todayLangs(), ['de'], 'a page of one language');
  });

  test('on the learning log the settings are recorded at once', () => {
    const { win, C, events } = page({ log: true }),
      rt = courseRuntime(win, doors);
    Object.assign(rt.UI, { acc: 'anr', id: 'c1', C, data: C.data });
    rt.UI.L = rt.loadLearner();
    rt.save();
    assert.ok(events.some(e => e.startsWith('settings c1 {"languages":["de","he"]}')));
  });

  test('the languages to study: the answer of the whole app', () => {
    const { win, kv, C, events } = page(),
      rt = courseRuntime(win, doors);
    Object.assign(rt.UI, { acc: 'anr', id: 'c1', C, data: C.data });
    assert.equal(rt.studyAnswer(), null);
    assert.deepEqual(rt.offeredLangs(), ['de', 'he', 'fr']);
    kv.set('noema1:anr:a:settings', JSON.stringify({ studyLangs: ['he', 'fr'] }));
    assert.deepEqual(rt.studyAnswer(), ['he', 'fr']);
    assert.deepEqual(rt.studyChoice().langs, ['he']);
    rt.putStudy(['fr', 'de']);
    assert.ok(events.includes('study de,fr'), 'in the order the app offers them');
    rt.putAccSettings({ native: 'ru' });
    assert.deepEqual(JSON.parse(kv.get('noema1:anr:a:settings') ?? ''), { studyLangs: ['he', 'fr'], native: 'ru' });
  });

  test('the languages and the words', () => {
    const { win, C } = page(),
      rt = courseRuntime(win, doors);
    Object.assign(rt.UI, { acc: 'anr', id: 'c1', C, data: C.data });
    assert.equal(rt.info('de').flag, '🇩🇪');
    assert.equal(rt.info('xx').flag, '🏳️');
    assert.equal(rt.LT('lang.x'), 'lang.x', 'without the i18n runtime: the key');
    assert.equal(rt.STATE_LABEL['na'], '—');
    assert.equal(rt.STATE_LABEL['known_p'], '● lang.state.known_p');
    assert.equal(rt.aspectOf('fn.past'), 'grammar');
    assert.equal(rt.langName('type:fusional'), 'lang.base.langGroup');
    const e = rt.h('a', { href: '#/c/x', class: 'k', hidden: false }, 'go', null, [' ', 'on']);
    assert.equal(e.getAttribute('href'), '#/c/x');
    assert.equal(e.textContent, 'go on');
    rt.FR.base = '#/lang/c1';
    assert.equal(rt.h('a', { href: '#/c/x' }).getAttribute('href'), '#/lang/c1/c/x', 'links inside the course keep working in the frame');
    rt.noteNew('de', ['w1']);
    assert.equal(rt.metNew.size, 1);
  });

  test("the page's public surface: window.NoemaLangUI, set once", () => {
    const { win } = page();
    const rt = courseRuntime(win, doors),
      shell = {} as LegacyShell;
    const g = langUiGlobal(win, rt, shell, () => doors.ports());
    assert.equal((win as unknown as { NoemaLangUI: unknown }).NoemaLangUI, g);
    assert.equal(
      langUiGlobal(win, rt, shell, () => doors.ports()),
      g,
    );
    for (const k of [
      'titleOf',
      'start',
      'render',
      'go',
      'toHash',
      'innerHash',
      'FR',
      'UI',
      'addProfiles',
      'save',
      'foldRemote',
      'poly',
      'prod',
    ])
      assert.ok(k in g, k);
    assert.equal(g.UI, rt.UI, 'the same state the adapter reads');
    assert.equal(g.titleOf('c1'), null, 'no course open');
    assert.deepEqual(Object.keys(g.poly).sort(), ['cmpLangs', 'runSession', 'todayLangs']);
    assert.deepEqual(Object.keys(g.prod).sort(), ['closeLangTutor', 'openLangTutor', 'runProd', 'sendTutor']);
  });
});
