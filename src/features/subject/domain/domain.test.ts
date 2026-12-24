/* The open subject's page, its pure parts: the indexes and back links, the tutor's defaults, the settings copy and its
   diff-save (a key changed elsewhere is never overwritten), the results inbox, the ⚑ locator and the setup guides. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Chapter } from '../../study/domain/pack.ts';
import { blockIds, trapId } from '../../catalog/domain/records.ts';
import { appTitle, indexCourse, positionalCardMoves, tutorOf } from './course.ts';
import { GUIDE_DEF, guideOf, linkify, setupItems, setupStatus } from './guides.ts';
import { capsWithInbox, readInbox, type InboxContext } from './inbox.ts';
import { locateItem } from './locate.ts';
import { followRemovals, mergeForSave, pageSettings, readSettings, seen, splitForSave, srcOnChanged } from './settings.ts';

const chapter = (id: string, num: number): Chapter => ({
  id,
  num,
  title: 'Chapter ' + id,
  objectives: [],
  sections: [
    {
      id: id + '-s1',
      title: 'S1',
      blocks: [
        { t: 'p', text: 'Hello' },
        { t: 'p', text: 'World' },
      ],
    },
  ],
  exercises: [{ id: id + '-e1', type: 'mcq', section: id + '-s1', difficulty: 1, tags: [], q: 'Q?' }],
  flashcards: [
    { id: id + '-f1', q: 'front', a: 'back', _key: id + '-f1' },
    { q: 'old', a: 'card' },
  ],
  debug: [{ id: id + '-d1', title: 'Drill', symptom: '', askYourself: [], steps: [], rootCauses: [], fix: '' }],
  pitfalls: [{ title: 'Trap', text: 'Careful' }],
});

test('the indexes: by id, with the back links the screens read', () => {
  const course = [chapter('ch01', 1), chapter('ch02', 2)];
  const ix = indexCourse(course);
  assert.equal(ix.CH['ch02']?._i, 1);
  assert.equal(ix.SEC['ch01-s1']?._ch, ix.CH['ch01']);
  assert.equal(ix.SEC['ch01-s1']?._j, 0);
  assert.equal(ix.EX['ch02-e1']?._ch.id, 'ch02');
  assert.equal(ix.PB['ch01-d1']?._ch.id, 'ch01');
  assert.deepEqual(
    ix.ALL_EX.map(e => e.id),
    ['ch01-e1', 'ch02-e1'],
  );
});

test("the tutor's defaults and the app's title", () => {
  const t = tutorOf({ title: 'Physics', tutor: { name: 'Ada' } });
  assert.equal(t.name, 'Ada');
  assert.equal(t.avatar, '🦉');
  assert.equal(t.examinerRole, 'Physics examiner');
  assert.equal(appTitle({ title: 'Physics' }), 'Physics Quest');
  assert.equal(appTitle({ title: 'Physics', appTitle: 'Phys!' }), 'Phys!');
});

test("a card's positional progress moves to its id (only a card that has one)", () => {
  const moves = positionalCardMoves([chapter('ch01', 1)], { 'ch01#0': { due: 1 }, 'ch01#1': { due: 2 } });
  assert.deepEqual(moves, [{ id: 'ch01-f1', from: 'ch01#0', state: { due: 1 } }]);
});

test('the settings: read without the API key, the page copy, and a save that writes only what changed here', () => {
  const r = readSettings('{"theme":"dark","apiKey":"secret"}');
  assert.ok(r.ok);
  assert.deepEqual(r.value, { theme: 'dark' });
  assert.equal(readSettings('{broken').ok, false);
  assert.deepEqual(readSettings(null), { ok: true, value: {} });
  const page = pageSettings({ stored: { theme: 'dark', character: 'owl' }, defaultKey: 'site', srcOn: ['a'], deviceKey: '' });
  assert.equal(page.apiKey, 'site');
  assert.equal(page.goal, 120);
  assert.deepEqual(page.srcOn, ['a']);
  assert.equal(pageSettings({ stored: {}, defaultKey: 'site', srcOn: null, deviceKey: 'mine' }).apiKey, 'mine');
  const before = seen(page);
  page.theme = 'light'; // changed on this page
  const { account, apiKey, srcOn } = splitForSave({ ...page, mt: { on: true } });
  assert.equal(apiKey, 'site');
  assert.deepEqual(srcOn, ['a']);
  assert.equal('mt' in account, false);
  // meanwhile the frame chose another character: the page's older copy never goes back over it
  const out = mergeForSave(account, before, { theme: 'dark', character: 'fox', lang: 'el', apiKey: 'x' });
  assert.equal(out.theme, 'light');
  assert.equal(out.character, 'fox');
  assert.equal(out.lang, 'el');
  assert.equal(out.goal, 120); // new there: written
  assert.equal('apiKey' in out, false);
  assert.equal(srcOnChanged(['a'], ['a']), false);
  assert.equal(srcOnChanged(undefined, null), false);
  assert.equal(srcOnChanged(['b'], null), true);
});

test('the diff-save deletes a key deleted here, and never puts back a key removed elsewhere', () => {
  const stored = { theme: 'dark', course: 'greek', voice: 'x' };
  const page = pageSettings({ stored, defaultKey: '', srcOn: null, deviceKey: '' });
  const before = seen(page);
  let known: ReadonlySet<string> = new Set(Object.keys(stored));
  // deleted on this page: deleted from the store; the other keys as stored
  Reflect.deleteProperty(page, 'voice');
  const { account } = splitForSave(page);
  const out = mergeForSave(account, before, stored, known);
  assert.equal('voice' in out, false);
  assert.equal(out.course, 'greek');
  assert.equal(out.goal, 120, 'a default the store never had is still written');
  // meanwhile another writer removed course (and theme): unchanged here, both stay removed
  const now = { voice: 'x' };
  const out2 = mergeForSave(splitForSave(page).account, before, now, known);
  assert.equal('course' in out2, false);
  assert.equal('theme' in out2, false);
  // …unless this page changed it: a change made here wins
  const changed = { ...splitForSave(page).account, course: 'latin' };
  assert.equal(mergeForSave(changed, before, now, known).course, 'latin');
  // the page's copy follows the removals: back to the default where there is one, else gone; known only grows
  known = followRemovals(page, known, now);
  assert.equal('course' in page, false);
  assert.equal(page.theme, 'auto');
  assert.deepEqual([...known].sort(), ['course', 'theme', 'voice']);
  // the page's own keys (srcOn, apiKey, mt) are never removed by either
  const own = { ...page, mt: { on: true } };
  assert.equal(mergeForSave({}, seen(own), { mt: { on: true } }, known).mt !== undefined, true);
  followRemovals(own, new Set(['mt', 'srcOn']), {});
  assert.deepEqual(own.mt, { on: true });
});

const ctx = (over: Partial<InboxContext> = {}): InboxContext => ({
  subject: 'phys',
  account: 'acc',
  hasSection: id => id === 's1',
  hasChapter: id => id === 'ch01',
  hasExercise: id => id === 'e1',
  hasCard: k => k === 'c1',
  idFor: (p, parts) => p + ':' + parts.join('|'),
  dayOf: ms => new Date(ms).toISOString().slice(0, 10) as never,
  cardRating: g => ['again', 'good', 'easy'][g],
  now: Date.UTC(2026, 11, 24, 12),
  ...over,
});

test('the results inbox: this subject’s rows become events with ids made from the row; others wait; unreadable ones go', () => {
  const row = {
    schema: 'noema.results/v1',
    app: 'meletee',
    subject: 'phys',
    at: '2026-12-20T10:00:00Z',
    items: [
      { kind: 'section', id: 's1', event: 'studied' },
      { kind: 'exercise', id: 'e1', ok: true, at: '2026-12-21T10:00:00Z' },
      { kind: 'card', id: 'c1', grade: 2 },
      { kind: 'chapter', id: 'ch01', event: 'review', rating: 'good', date: '2026-12-19T00:00' },
      { kind: 'exercise', id: 'nope', ok: true },
      { kind: 'card', id: 'c1', grade: 7 },
      'junk',
    ],
  };
  const { drafts, done } = readInbox(
    [
      { key: 'a:inbox:m:2', value: JSON.stringify(row) },
      { key: 'a:inbox:m:1', value: '{not json' },
      { key: 'a:inbox:m:3', value: JSON.stringify({ ...row, subject: 'other' }) },
      { key: 'a:inbox:m:4', value: JSON.stringify({ ...row, schema: 'noema.results/v9' }) },
    ],
    ctx(),
  );
  assert.deepEqual(done, ['a:inbox:m:1', 'a:inbox:m:2']);
  assert.deepEqual(
    drafts.map(d => [d.type, d.item, d.id, d.day]),
    [
      ['section.read', 's1', 'inbox:acc|a:inbox:m:2|0', '2026-12-20'],
      ['answer.given', 'e1', 'inbox:acc|a:inbox:m:2|1', '2026-12-21'],
      ['card.reviewed', 'c1', 'inbox:acc|a:inbox:m:2|2', '2026-12-20'],
      ['external.studied', 'ch01', 'inbox:acc|a:inbox:m:2|3', '2026-12-20'],
    ],
  );
  assert.deepEqual(drafts[2]?.data, { rating: 'easy' });
  assert.deepEqual(drafts[3]?.data, { app: 'meletee', kind: 'chapter', event: 'review', rating: 'good', date: '2026-12-19' });
  assert.deepEqual(capsWithInbox({ exerciseRoute: 1 }), { exerciseRoute: 1, resultsInbox: 1 });
  assert.equal(capsWithInbox({ resultsInbox: 1 }), null);
});

test('⚑ the locator: an exercise, a card, a block, a trap and a drill, with the pack’s own texts when a translation is shown', () => {
  const shown = [chapter('ch01', 1)],
    own = [chapter('ch01', 1)];
  const ix = indexCourse(shown);
  const c = { ...ix, fullCourse: shown, ownChapters: own, subject: { language: 'el', sourceLanguage: 'en' } };
  const ex = locateItem({ exercise: 'ch01-e1', field: 'q' }, c);
  assert.deepEqual(ex.chapter, { id: 'ch01', num: 1, title: 'Chapter ch01', index: 0 });
  assert.equal((ex.exercise as { qOwn: string }).qOwn, 'Q?');
  assert.deepEqual(ex.field, { path: 'q', shown: 'Q?', own: 'Q?' });
  assert.deepEqual((ex.section as { id: string }).id, 'ch01-s1');
  assert.deepEqual(ex.content, { packLanguage: 'en', shown: 'el', translation: 'el' });
  const card = locateItem({ card: 'ch01#1' }, c);
  assert.deepEqual(card.card, { key: 'ch01#1', index: 1, section: null, q: 'old', a: 'card', qOwn: 'old', aOwn: 'card' });
  const bid = blockIds(shown[0]?.sections[0]?.blocks)[1] ?? '';
  const blk = locateItem({ section: 'ch01-s1', block: bid }, c);
  assert.deepEqual(blk.block, { id: bid, index: 1, t: 'p', text: 'World', textOwn: 'World' });
  const trap = locateItem({ chapter: 'ch01', trap: trapId({ title: 'Trap', text: 'Careful' }) }, c);
  assert.equal((trap.trap as { title: string }).title, 'Trap');
  assert.deepEqual(locateItem({ drill: 'ch01-d1' }, c).drill, { id: 'ch01-d1', title: 'Drill', section: null });
  assert.deepEqual(locateItem({ drill: 'x' }, c).drill, { id: 'x', notFound: true });
  assert.equal((locateItem({ exercise: 'ai-1' }, c).exercise as { notInPack: boolean }).notInPack, true);
  assert.deepEqual(locateItem({ chapter: 'zz' }, c).chapter, { id: 'zz', notFound: true });
});

test('the setup guides and the first sessions’ banner', () => {
  const words: Record<string, string> = { 'engine.guide.mcpPlaceholder': '(site)/mcp' };
  const t = (k: string, p?: Readonly<Record<string, unknown>>): string => (words[k] ?? k) + (p ? ' ' + String(p.mcp) : '');
  const g = guideOf('claude', t, { site: 'https://x.app', account: 'acc' });
  assert.equal(g.icon, GUIDE_DEF.claude.icon);
  assert.equal(g.steps.length, 6);
  assert.equal(g.notes?.length, 2);
  assert.equal(g.steps[0], 'engine.guide.claude.step1 https://x.app/mcp');
  assert.equal(guideOf('restore', t, { site: '', account: 'a' }).notes, null);
  assert.equal(linkify('see https://x.app/a.'), 'see <a href="https://x.app/a." target="_blank" rel="noopener">https://x.app/a.</a>');
  const now = Date.UTC(2026, 11, 24);
  const bare = setupStatus({
    apiKey: '',
    cloud: false,
    lastFolderBackup: 0,
    lastDownloadBackup: now - 20 * 864e5,
    dismissedSetup: null,
    now,
  });
  assert.deepEqual(setupItems(bare, 2), ['gemini', 'backup']);
  assert.deepEqual(setupItems(bare, 6), []);
  assert.deepEqual(setupItems({ ...bare, dismissed: { backup: 1 } }, 1), ['gemini']);
  assert.equal(
    setupStatus({ apiKey: 'k', cloud: false, lastFolderBackup: 0, lastDownloadBackup: now - 864e5, dismissedSetup: {}, now }).protectedData,
    true,
  );
});
