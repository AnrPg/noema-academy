/* The library's rules (from engine/app/library.js, TD-13 A/B): the subjects an account sees, the learner's own names, the
   Shelf, a subject's step, the packs in several languages, translation files, the device's copies, imports and the tree of
   My subjects. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { contentTagOf, langKey, localizedSubject, packLocale, translatedChapters } from './locale.ts';
import type { Pack, SubjectEntry } from './model.ts';
import {
  ADOPTED,
  budgetOf,
  bytesOf,
  cacheKey,
  entriesOf,
  entryOf,
  evictionOrder,
  fullDeviceCount,
  isQuota,
  partIsStored,
  partKey,
  partName,
  PACK_BUDGET,
  trKey,
  type CacheIndex,
} from './pack-cache.ts';
import { importable, ownId, packCard } from './import.ts';
import { packInfo } from './pack-info.ts';
import {
  countPack,
  editedWords,
  groupSubjects,
  isLanguage,
  isOwn,
  listSubjects,
  matches,
  nextHidden,
  nextOverride,
  ownWords,
  shelfOf,
  solvedShare,
  stepOf,
  type RoadmapView,
  type SubjectSources,
} from './subjects.ts';
import { fileRef, isTranslationFile, isTranslationOf, otherVersion, packNaming, translationFile, withFile } from './translation.ts';
import { chapterRows, subjectTree, type TreeRoadmap, type TreeRoadmaps } from './tree.ts';

const EL = { ui: 'el', chain: ['el', 'en'] };
const EN = { ui: 'en', chain: ['en'] };

const pack = (over: Partial<Pack> = {}): Pack => ({
  format: 'noema-pack',
  subject: { id: 'p1', title: 'Physics', language: 'en' },
  chapters: [
    { id: 'ch01', num: 1, title: 'One', sections: [{ id: 's1' }, { id: 's2' }], exercises: [{ id: 'e1', type: 'mcq' }] },
    { id: 'ch02', num: 2, title: 'Two', sections: [{ id: 's3' }], exercises: [{ id: 'e2', type: 'img_hotspot' }, { id: 'e3' }] },
  ],
  ...over,
});

test('langKey: the primary subtag, lower case; Chinese keeps its script; nothing is English', () => {
  assert.equal(langKey('es-ES'), 'es');
  assert.equal(langKey('zh-Hant'), 'zh-hant');
  assert.equal(langKey(undefined), 'en');
});

test("packLocale: the learner's locale when the pack has it, never English for someone else, null for the pack's own", () => {
  assert.equal(packLocale(['el', 'de'], 'en', EL), 'el');
  assert.equal(packLocale(['en'], 'de', EL), null); // English is no fallback for a Greek reader
  assert.equal(packLocale(['en'], 'de', EN), 'en');
  assert.equal(packLocale(['el'], 'el', EL), null); // the pack is Greek already
  assert.equal(packLocale([], 'en', EL), null);
  assert.equal(packLocale(['EL'], 'en', EL), 'EL');
});

test('localizedSubject: words and parts in the learner language, the content language, the metadata locale', () => {
  const s = {
    id: 'p',
    title: 'Physics',
    language: 'en',
    contentLocales: ['el'],
    hero: { a: 1, b: 2 },
    i18n: { el: { title: 'Φυσική', description: '  ', hero: { b: 3 } } },
  };
  const L = localizedSubject(s, EL);
  assert.equal(L.title, 'Φυσική');
  assert.equal(L.contentLang, 'el');
  assert.equal(L.metaLocale, 'el');
  assert.deepEqual(L['hero'], { a: 1, b: 3 });
  assert.equal(L['description'], undefined); // a blank word keeps the own one (none here)
  const E = localizedSubject(s, EN);
  assert.equal(E.title, 'Physics');
  assert.equal(E.contentLang, 'en');
  assert.equal(E.metaLocale, undefined);
});

test('translatedChapters: same ids, a chapter whose sections differ stays, missing items kept, videos shared', () => {
  const p = pack({
    chapters: [
      { id: 'ch01', sections: [{ id: 's1' }], exercises: [{ id: 'e1', attach: 'v' }, { id: 'e2' }], flashcards: [{ id: 'f1' }], map: 'M' },
      { id: 'ch02', title: 'Two', sections: [{ id: 's2' }] },
    ],
    translations: {
      el: {
        chapters: [
          { id: 'ch01', title: 'Ένα', sections: [{ id: 's1' }], exercises: [{ id: 'e1' }] },
          { id: 'ch02', title: 'Δύο', sections: [{ id: 'other' }] },
        ],
      },
    },
  });
  const [a, b] = translatedChapters(p, 'el');
  assert.equal(a?.title, 'Ένα');
  assert.deepEqual(
    a?.exercises?.map(e => [e.id, e.attach]),
    [
      ['e1', 'v'],
      ['e2', undefined],
    ],
  );
  assert.deepEqual(a?.flashcards, [{ id: 'f1' }]);
  assert.equal(a?.map, 'M');
  assert.deepEqual(a?.pitfalls, []);
  assert.equal(b?.title, 'Two');
  assert.equal(translatedChapters(p, 'de')[0], p.chapters[0]);
});

test('contentTagOf: the tag only when the content is in another language, never for a language course', () => {
  assert.equal(contentTagOf({ id: 'p', contentLang: 'de' }, 'el'), 'de');
  assert.equal(contentTagOf({ id: 'p', language: 'el-GR' }, 'el'), null);
  assert.equal(contentTagOf({ id: 'lang:x', language: 'de' }, 'el'), null);
  assert.equal(contentTagOf({ id: 'x', kind: 'language', language: 'de' }, 'el'), null);
  assert.equal(contentTagOf(null, 'el'), null);
});

const sources = (over: Partial<SubjectSources> = {}): SubjectSources => ({
  account: 'me',
  registry: [{ id: 'lib' }, { id: 'priv', owner: 'me' }, { id: 'theirs', owner: 'you' }, { id: 'sys', system: true }],
  allow: null,
  hidden: new Set(),
  system: false,
  imported: [],
  card: () => null,
  cards: [],
  override: () => null,
  locale: EN,
  ...over,
});

test("listSubjects: the registry's (no one else's, no system ones), private, imported and synced cards", () => {
  const list = listSubjects(sources({ imported: [pack()], cards: [{ id: 'other-device', title: 'X' }, { id: 'p1' }] }));
  assert.deepEqual(
    list.map(s => [s.id, s.origin]),
    [
      ['lib', 'library'],
      ['priv', 'private'],
      ['p1', 'imported'],
      ['other-device', 'imported'],
    ],
  );
  const p1 = list.find(s => s.id === 'p1');
  assert.deepEqual(p1?.counts, { chapters: 2, sections: 3, exercises: 3 });
  assert.deepEqual(p1?.chapters, [
    { id: 'ch01', num: 1, sections: 2 },
    { id: 'ch02', num: 2, sections: 1 },
  ]);
  assert.equal(p1?.updateAvailable, undefined);
  assert.ok(listSubjects(sources({ system: true })).some(s => s.id === 'sys'));
  assert.deepEqual(
    listSubjects(sources({ allow: new Set(['lib']) })).map(s => s.id),
    ['lib', 'priv'],
  );
});

test('listSubjects: a newer synced card (another version, a new translation) marks the copy out of date', () => {
  const v = listSubjects(sources({ imported: [pack({ version: '1' })], card: () => ({ id: 'p1', version: '2', title: 'New' }) }));
  const p = v.find(s => s.id === 'p1');
  assert.equal(p?.updateAvailable, true);
  assert.equal(p?.version, '2');
  assert.equal(p?.title, 'New');
  const t = listSubjects(sources({ imported: [pack()], card: () => ({ id: 'p1', contentLocales: ['el'] }) }));
  assert.equal(t.find(s => s.id === 'p1')?.updateAvailable, true);
});

test("listSubjects: the learner's own words, hidden ones marked, the translated words kept (saving them unchanged keeps no override)", () => {
  const list = listSubjects(
    sources({
      registry: [{ id: 'lib', title: 'Physics', description: 'd', i18n: { el: { title: 'Φυσική' } } }],
      hidden: new Set(['lib']),
      override: id => (id === 'lib' ? { emoji: '🧪' } : null),
      locale: EL,
    }),
  );
  const s = list[0];
  assert.equal(s?.title, 'Φυσική');
  assert.equal(s?._origTitle, 'Φυσική');
  assert.equal(s?._origDesc, 'd');
  assert.equal(s?.emoji, '🧪');
  assert.equal(s?.hidden, true);
});

test('overrides: own words, the next override, edited words, hiding', () => {
  assert.deepEqual(ownWords({ title: 'A', description: '', emoji: '' }), { title: 'A', description: '' });
  assert.deepEqual(ownWords(null), {});
  assert.deepEqual(nextOverride({ title: 'A' }, { title: '', emoji: '🙂' }), { emoji: '🙂' });
  assert.equal(nextOverride({ title: 'A' }, { title: null }), null);
  assert.deepEqual(editedWords({ _origTitle: 'T', _origDesc: 'D' }, ' T ', 'D'), { title: '', description: '' });
  assert.deepEqual(editedWords({}, 'New', 'Desc'), { title: 'New', description: 'Desc' });
  assert.deepEqual(nextHidden(['a'], 'b', true), ['a', 'b']);
  assert.deepEqual(nextHidden(['a', 'b'], 'a', false), ['b']);
  assert.deepEqual(nextHidden(undefined, 'a', true), ['a']);
});

test('isOwn / isLanguage / countPack / solvedShare / matches', () => {
  assert.equal(isOwn({ origin: 'imported' }), true);
  assert.equal(isOwn({ origin: 'library' }), false);
  assert.equal(isOwn({ origin: 'private' }), false);
  assert.equal(isLanguage({ id: 'lang:x' }), true);
  assert.equal(isLanguage({ id: 'x', kind: 'language' }), true);
  assert.equal(isLanguage({ id: 'x' }), false);
  assert.deepEqual(countPack(pack()), { chapters: 2, sections: 3, exercises: 3 });
  assert.equal(solvedShare(4, { a: { ok: 1 }, b: { ok: 0 }, c: {} }), 0.25);
  assert.equal(solvedShare(1, { a: { ok: 1 }, b: { ok: 2 } }), 1);
  assert.equal(solvedShare(0, {}), 0);
  assert.equal(matches({ title: 'Quantum', description: 'waves' }, ' WAVE '), true);
  assert.equal(matches({ title: 'Quantum' }, 'xyz'), false);
});

const roadmap = (id: string, nodes: RoadmapView['nodes']): RoadmapView => ({ id, nodes });

test('shelfOf: not on a step, not made for a step on its way, not hidden, no language course', () => {
  const R = [roadmap('c1', { n1: { pack: { id: 'onmap' } }, n2: { pack: null } })];
  const roads = { list: () => R, get: (id: string) => R.find(r => r.id === id) ?? null };
  const subs: SubjectEntry[] = [
    { id: 'free' },
    { id: 'onmap' },
    { id: 'coming', curriculum: 'c1', node: 'n2' },
    { id: 'gone', curriculum: 'c9', node: 'n1' },
    { id: 'hid', hidden: true },
    { id: 'lang:de' },
  ];
  assert.deepEqual(
    shelfOf(subs, roads).map(s => s.id),
    ['free', 'gone'],
  );
  assert.equal(shelfOf(subs, null).length, 4);
});

test('stepOf: the step it was opened from, the one it was made for, the first it teaches, one on its way', () => {
  const c1 = roadmap('c1', { a: { pack: { id: 's' } }, b: { pack: { id: 's' } }, w: { pack: null } });
  const R = (on: string[]) => ({
    list: () => [c1],
    get: (id: string) => (id === 'c1' ? c1 : null),
    stepsOf: () => on.map(nid => ({ c: c1, nid })),
  });
  const meta = { id: 's', curriculum: 'c1', node: 'b' };
  assert.deepEqual(stepOf('me', meta, null, null, null), { id: 'c1', node: 'b' });
  assert.deepEqual(stepOf('me', meta, null, R(['a', 'b']), { acc: 'me', sid: 's', id: 'c1', node: 'a' }), { id: 'c1', node: 'a' });
  assert.deepEqual(stepOf('me', meta, null, R(['a', 'b']), { acc: 'you', sid: 's', id: 'c1', node: 'a' }), { id: 'c1', node: 'b' });
  assert.deepEqual(stepOf('me', { id: 's' }, null, R(['a']), null), { id: 'c1', node: 'a' });
  assert.deepEqual(stepOf('me', { id: 's', curriculum: 'c1', node: 'w' }, null, R([]), null), { id: 'c1', node: 'w' });
  assert.equal(stepOf('me', { id: 's', curriculum: 'c1', node: 'a' }, null, R([]), null), null);
  assert.deepEqual(stepOf('me', { id: 's' }, { curriculum: { id: 'c9', node: 'x' } }, R([]), null), { id: 'c9', node: 'x' });
});

test('groupSubjects: the groups in order, then other; empty ones left out; the search term', () => {
  const g = groupSubjects(
    [{ id: 'sci', title: 'Science' }, { id: 'arts' }],
    [{ id: 'a', group: 'sci', title: 'Atoms' }, { id: 'b', group: 'unknown', title: 'Bees' }, { id: 'c' }],
    '',
  );
  assert.deepEqual(
    g.map(x => [x.group.id, x.items.map(s => s.id)]),
    [
      ['sci', ['a']],
      ['other', ['b', 'c']],
    ],
  );
  assert.deepEqual(
    groupSubjects(
      [],
      [
        { id: 'a', title: 'Atoms' },
        { id: 'b', title: 'Bees' },
      ],
      'bee',
    ).map(x => x.items.map(s => s.id)),
    [['b']],
  );
});

test('the device copies: keys, budget, entries, eviction order, stored parts', () => {
  assert.equal(cacheKey('a'), 'cache|a');
  assert.equal(partKey('a', 'p', 'pack'), 'a|p');
  assert.equal(partKey('a', 'p', 'el'), trKey('a', 'p', 'el'));
  assert.equal(partName('p', 'pack'), 'p.json');
  assert.equal(partName('p', 'el'), 'p.tr.el.json');
  assert.equal(budgetOf(0), PACK_BUDGET);
  assert.equal(budgetOf(400), 100);
  assert.equal(isQuota({ name: 'QuotaExceededError' }), true);
  assert.equal(isQuota({ code: 22 }), true);
  assert.equal(isQuota(new Error('x')), false);
  assert.equal(isQuota(null), false);
  const ix: CacheIndex = { [ADOPTED]: 1, old: { at: 1, b: { pack: 10, el: 5 } }, new: { at: 9, b: { pack: 1 }, ok: { pack: true } } };
  assert.deepEqual(
    entriesOf(ix).map(([id]) => id),
    ['old', 'new'],
  );
  assert.equal(bytesOf(entriesOf(ix)[0]?.[1]), 15);
  assert.equal(bytesOf(undefined), 0);
  assert.deepEqual(
    evictionOrder(ix, null).map(([id]) => id),
    ['old', 'new'],
  );
  assert.deepEqual(
    evictionOrder(ix, 'old').map(([id]) => id),
    ['new'],
  );
  const made = entryOf(ix, 'fresh', 5);
  assert.deepEqual(made, { at: 5, b: {}, ok: {} });
  assert.equal(ix['fresh'], made);
  assert.deepEqual(entryOf(ix, 'old').ok, {}); // an index from before "ok" gets it
  const e = { at: 0, b: { pack: 10 }, ok: { el: false } };
  assert.equal(partIsStored(e, 'pack', null), false);
  assert.equal(partIsStored(e, 'pack', 10), true);
  assert.equal(partIsStored(e, 'pack', 11), false);
  assert.equal(partIsStored(e, 'el', 99), false);
  assert.equal(partIsStored({ at: 0, b: {}, ok: { pack: true } }, 'pack', 3), true);
  assert.equal(fullDeviceCount(0), 1);
  assert.equal(fullDeviceCount(5), 3);
});

test('translation files: what they are, the file of an inline translation, its reference, attaching one', () => {
  const f = { format: 'noema-translation', pack: 'p1', locale: 'el', chapters: [] };
  assert.equal(isTranslationOf(f, 'p1'), true);
  assert.equal(isTranslationOf(f, 'p2'), false);
  assert.equal(isTranslationFile(f), true);
  assert.equal(isTranslationFile({ ...f, locale: 1 }), false);
  const p = pack({ version: '3', translations: { de: { chapters: [{ id: 'ch01' }], glossary: { g: 1 } } } });
  const file = translationFile(p, 'de', { chapters: [{ id: 'ch01' }], glossary: { g: 1 } });
  assert.deepEqual(file, {
    format: 'noema-translation',
    v: 1,
    pack: 'p1',
    locale: 'de',
    source: 'en',
    version: '3',
    chapters: [{ id: 'ch01' }],
    glossary: { g: 1 },
  });
  assert.deepEqual(fileRef({ chapters: [{ id: 'a' }, { id: 'b' }] }), { file: true, chapters: 2 });
  assert.deepEqual(withFile({ file: true, chapters: 1 }, file).chapters, [{ id: 'ch01' }]);
  const named = packNaming(p, {
    format: 'noema-translation',
    pack: 'p1',
    locale: 'el',
    chapters: [{ id: 'ch01' }],
    subject: { title: 'Φ' },
  });
  assert.deepEqual(named.translations, { de: { file: true, chapters: 1 }, el: { file: true, chapters: 1 } });
  assert.equal(named.subject.i18n?.['el']?.title, 'Φ');
  assert.equal(otherVersion({ version: '1' }, { version: '2' }), true);
  assert.equal(otherVersion({ version: '1' }, { version: null }), false);
});

test('importable: a pack, an old format renamed in place, anything else refused', () => {
  const old = { format: 'old-pack', subject: { id: 'x' }, chapters: [] };
  const r = importable(old, ['old-pack']);
  assert.ok(r.ok);
  assert.equal(old.format, 'noema-pack');
  const bad = importable({ format: 'zip' }, []);
  assert.equal(bad.ok, false);
  if (!bad.ok) assert.equal(bad.error.code, 'input.invalid');
  assert.equal(importable({ subject: { id: 'x' }, chapters: [] }, []).ok, false); // no format: not a pack
});

test('packCard / ownId', () => {
  const card = packCard(
    pack({ version: '2', translations: { el: { file: true } } }),
    { chapters: 2, sections: 3, exercises: 3 },
    { sharedBy: 'u' },
  );
  assert.equal(card['id'], 'p1');
  assert.equal(card['version'], '2');
  assert.deepEqual(card['contentLocales'], ['el']);
  assert.equal(card['sharedBy'], 'u');
  assert.equal(
    ownId('p', () => true, 'ann'),
    'p-ann',
  );
  assert.equal(
    ownId('p', () => false, 'ann'),
    'p',
  );
});

test('packInfo: counts, chapters, sources with web links only, restricted media, features', () => {
  const p = pack({
    version: '7',
    media: { a: { restricted: true }, b: {} },
    multimedia: { v: { restricted: 1 } },
    sources: { sources: [{ title: 'Book', url: 'javascript:x', file: 'https://x' }] },
    subject: { id: 'p1', language: 'el', features: { math: true } },
  });
  const i = packInfo(p, 'Ann');
  assert.deepEqual(i.counts, { chapters: 2, sections: 3, exercises: 3, visual: 1, flashcards: 0, playbooks: 0, pictures: 2 });
  assert.equal(i.restricted, 2);
  assert.deepEqual(i.sources, [{ title: 'Book', subtitle: '', pages: '', url: 'https://x' }]);
  assert.equal(i.math, true);
  assert.equal(i.code, false);
  assert.equal(i.language, 'el');
  assert.equal(i.version, '7');
  assert.equal(i.ownerName, 'Ann');
  assert.equal(i.chapters[1]?.exercises, 2);
});

test('subjectTree: Roadmaps by station in map order, then the Shelf, then the language courses', () => {
  const c: TreeRoadmap = { id: 'c1', nodes: { n2: { pack: { id: 'b' } }, n1: { pack: { id: 'a' } }, n3: { pack: { id: 'gone' } } } };
  const R: TreeRoadmaps = {
    list: () => [c],
    order: () => ['n1', 'n2'],
    title: () => 'Road',
    node: (_c, id) => (id === 'n1' ? { title: 'Step one', chapters: [{ title: 'p' }] } : null),
  };
  const subs: SubjectEntry[] = [{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }, { id: 'free' }, { id: 'lang:de', title: 'German' }];
  const g = subjectTree(subs, R);
  assert.deepEqual(
    g.map(x => [x.kind, x.stations.map(s => [s.key, s.title])]),
    [
      [
        'roadmap',
        [
          ['c:c1/n1', 'Step one'],
          ['c:c1/n2', 'B'],
        ],
      ],
      ['shelf', [['s:free', 'free']]],
      ['lang', [['s:lang:de', 'German']]],
    ],
  );
  assert.deepEqual(
    subjectTree([{ id: 'x' }], null).map(x => x.kind),
    ['shelf'],
  );
});

test("chapterRows: the subject's chapters (or the step's plan), read through when every section was read", () => {
  const s: SubjectEntry = {
    id: 's',
    chapters: [
      { id: 'ch01', num: 1, title: 'One', sections: 2 },
      { num: 2, sections: [1] },
    ],
  };
  assert.deepEqual(chapterRows(s, [], ['ch01-s1', 'ch01-s2', 'ch02-s1']), [
    { id: 'ch01', num: 1, title: 'One', done: true },
    { id: 'ch02', num: 2, title: 'ch02', done: true },
  ]);
  assert.deepEqual(chapterRows({ id: 's' }, [{ title: 'Planned' }], []), [{ id: 'ch01', num: 1, title: 'Planned', done: false }]);
});
