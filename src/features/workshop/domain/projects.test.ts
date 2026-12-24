/* The code workshop's projects (projects.ts): files, the activity's own project, snapshots, what storage gives back, who sees the tab. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SERVER_LANGUAGES_READY } from '../../../contracts/code-runner.ts';
import { EXAMPLES, examplesOf, isSqlSetup } from './examples.ts';
import {
  BROWSER_LANGUAGES,
  FILES_MAX,
  LANGUAGES,
  NO_HISTORY,
  SERVER_LANGUAGES,
  STARTER,
  isServerLanguage,
  PROJECT_CHARS_MAX,
  SNAPSHOTS_MAX,
  addFile,
  addSnapshot,
  cleanFileName,
  deleteFile,
  duplicateFile,
  duplicateProject,
  fitHistory,
  freeName,
  fromActivity,
  languageOf,
  isCodeField,
  newProject,
  parseHistory,
  parseMet,
  parseProject,
  projectOfActivity,
  renameFile,
  renameProject,
  restoreFile,
  restoreSnapshot,
  runsIn,
  safeBack,
  sameProject,
  setEntry,
  setFile,
  setLanguage,
  withBack,
  workshopEligible,
} from './projects.ts';

const P0 = newProject({ id: 'p1', name: '  My   first ', language: 'python', now: 1 });

test('a new project: one starter file of its language, the name cleaned', () => {
  assert.equal(P0.name, 'My first');
  assert.deepEqual(Object.keys(P0.files), ['main.py']);
  assert.equal(P0.entry, 'main.py');
  for (const l of LANGUAGES)
    assert.equal(languageOf(Object.keys(newProject({ id: 'x', name: 'x', language: l, now: 0 }).files)[0] ?? ''), l, l);
});

test('file names: cleaned, free names, languages', () => {
  assert.equal(cleanFileName(' ../a/b.py '), '', 'no folders, no hidden names');
  assert.equal(cleanFileName(' my file.py '), 'my file.py');
  assert.equal(cleanFileName('da\u0000ta.csv'), 'data.csv');
  assert.equal(cleanFileName('.hidden'), '');
  assert.equal(cleanFileName('x'.repeat(100)).length, 60);
  assert.equal(freeName('main.py', ['main.py', 'main 2.py']), 'main 3.py');
  assert.equal(freeName('Sorting', ['Sorting']), 'Sorting 2');
  assert.equal(languageOf('a.TS'), 'typescript');
  assert.equal(languageOf('a.csv'), null);
  assert.ok(runsIn('lib.js', 'typescript') && runsIn('d.csv', 'python') && !runsIn('a.py', 'sql'));
});

test('files: add, rename (keeps the place and the entry), duplicate, delete and undo', () => {
  const a = addFile(P0, 'helpers.py', 2);
  assert.ok(a);
  assert.deepEqual(Object.keys(a.project.files), ['main.py', 'helpers.py']);
  const r = renameFile(a.project, 'main.py', 'app.py', 3);
  assert.ok(r);
  assert.deepEqual(Object.keys(r.files), ['app.py', 'helpers.py']);
  assert.equal(r.entry, 'app.py');
  assert.equal(renameFile(r, 'app.py', 'helpers.py', 4), null, 'a taken name is refused');
  assert.equal(renameFile(r, 'app.py', '   ', 4), null, 'an empty name is refused');
  const d = duplicateFile(r, 'app.py', 5);
  assert.ok(d);
  assert.equal(d.name, 'app 2.py');
  assert.deepEqual(Object.keys(d.project.files), ['app.py', 'app 2.py', 'helpers.py']);
  const del = deleteFile(d.project, 'app.py', 6);
  assert.ok(del);
  assert.equal(del.project.entry, 'app 2.py', 'the entry moves to another code file');
  const back = restoreFile(del.project, del.undo, 7);
  assert.deepEqual(Object.keys(back.files), ['app.py', 'app 2.py', 'helpers.py'], 'Undo puts it back at its place');
  assert.equal(deleteFile(P0, 'main.py', 2), null, 'the last file stays');
});

test('bounds: too many files or too much text is refused', () => {
  let p = P0;
  for (let i = 0; i < FILES_MAX - 1; i++) {
    const a = addFile(p, `f${String(i)}.py`, i);
    assert.ok(a);
    p = a.project;
  }
  assert.equal(addFile(p, 'one-more.py', 99), null);
  assert.equal(setFile(P0, 'main.py', 'x'.repeat(PROJECT_CHARS_MAX + 1), 2), null);
  assert.equal(setFile(P0, 'nope.py', 'x', 2), null);
  assert.equal(setFile(P0, 'main.py', P0.files['main.py'] ?? '', 2), P0, 'no change: the same project');
});

test('the language: converting finds or makes a code file; untouched starters of the old language go', () => {
  const s = setLanguage(P0, 'sql', 2);
  assert.ok(s);
  assert.equal(s.language, 'sql');
  assert.equal(s.entry, 'main.sql');
  assert.deepEqual(Object.keys(s.files), ['main.sql'], 'the untouched Python starter went');
  const back = setLanguage(s, 'python', 3);
  assert.equal(back?.entry, 'main.py');
  assert.ok(back);
  assert.deepEqual(Object.keys(back.files), ['main.py'], 'back and forth leaves no stray starter');
  const mine = setFile(P0, 'main.py', 'print(42)\n', 4);
  assert.ok(mine);
  const js = setLanguage(mine, 'javascript', 5);
  assert.deepEqual(Object.keys(js?.files ?? {}), ['main.py', 'main.js'], 'the learner’s own code stays');
  const two = addFile(P0, 'b.py', 6)?.project;
  assert.ok(two);
  const m = setFile(two, 'b.py', 'x = 1\n', 6);
  assert.ok(m);
  assert.equal(setEntry(m, 'b.py', 7).entry, 'b.py');
  const sq = setLanguage(P0, 'sql', 8);
  assert.ok(sq);
  const withPy = addFile(sq, 'x.py', 9)?.project;
  assert.ok(withPy);
  assert.equal(setEntry(withPy, 'x.py', 10), withPy, 'a file of another language is not the entry');
});

test('snapshots: one per changed run, at most 20, restore keeps the current files first', () => {
  let p = P0;
  let h = addSnapshot(NO_HISTORY, p.files, 10);
  assert.equal(addSnapshot(h, p.files, 11), h, 'an unchanged run adds none');
  for (let i = 0; i < 30; i++) {
    p = setFile(p, 'main.py', `print(${String(i)})\n`, 20 + i) ?? p;
    h = addSnapshot(h, p.files, 20 + i);
  }
  assert.equal(h.snapshots.length, SNAPSHOTS_MAX);
  assert.equal(h.snapshots[0]?.files['main.py'], 'print(10)\n', 'the oldest went first');
  const first = h.snapshots[0];
  assert.ok(first);
  const changed = setFile(p, 'main.py', 'print("unsaved")\n', 99);
  assert.ok(changed);
  const r = restoreSnapshot(changed, h, first.at, 100);
  assert.ok(r);
  assert.equal(r.project.files['main.py'], 'print(10)\n');
  assert.equal(r.history.snapshots.length, SNAPSHOTS_MAX, 'still at most 20');
  assert.equal(r.history.snapshots.at(-1)?.files['main.py'], 'print("unsaved")\n', 'the files of now were kept first');
  assert.equal(r.history.snapshots.at(-1)?.label, 'restore');
  assert.equal(restoreSnapshot(p, h, 12345, 100), null);
});

test('from an activity: its files (SQL setup as setup.sql), the way back, the same project next time', () => {
  const a = {
    activityId: 'code-join',
    subjectId: 'db',
    back: '#/ch/c1/s/3',
    language: 'sql',
    files: { 'query.sql': 'SELECT 1;' },
    entry: 'query.sql',
    sqlSetup: 'CREATE TABLE t(a);',
  };
  const p = fromActivity(a, { id: 'a1', name: 'Joins', now: 5 });
  assert.ok(p);
  assert.deepEqual(Object.keys(p.files), ['setup.sql', 'query.sql']);
  assert.equal(p.entry, 'query.sql');
  assert.deepEqual(p.from, { activityId: 'code-join', subjectId: 'db', back: '#/ch/c1/s/3' });
  assert.equal(projectOfActivity([P0, p], 'code-join', 'db'), p);
  assert.equal(projectOfActivity([P0, p], 'code-join', 'other'), null);
  assert.equal(withBack(p, '#/run').from?.back, '#/run');
  const py = fromActivity(
    {
      activityId: 'np',
      back: '#/',
      language: 'python',
      files: { 'main.py': 'print(helper())' },
      entry: 'main.py',
      setup: 'def helper():\n    return 1\n',
      packages: ['numpy', 'pandas', 'bad name', 7] as unknown as string[],
    },
    { id: 'np1', name: 'NP', now: 1 },
  );
  assert.ok(py);
  assert.equal(py.setup, 'def helper():\n    return 1\n', 'the hidden setup comes along');
  assert.deepEqual(py.packages, ['numpy', 'pandas'], 'and the packages (names only)');
  assert.deepEqual(parseProject(JSON.parse(JSON.stringify(py))), py, 'and are kept');
  assert.equal(fromActivity({ ...a, language: 'cobol' }, { id: 'x', name: 'x', now: 1 }), null);
  assert.equal(safeBack('javascript:alert(1)'), '#/');
  assert.equal(safeBack('#/ch/1'), '#/ch/1');
});

test('projects: rename, duplicate (a free copy without history)', () => {
  assert.equal(renameProject(P0, '  ', 2), null);
  assert.equal(renameProject(P0, 'Sorting', 2)?.name, 'Sorting');
  const p = fromActivity(
    { activityId: 'a', back: '#/', language: 'python', files: { 'main.py': 'x=1' }, entry: 'main.py', packages: ['numpy'] },
    { id: 'q', name: 'Q', now: 1 },
  );
  assert.ok(p);
  const d = duplicateProject(p, { id: 'q2', name: 'Q 2', now: 9 });
  assert.equal(d.from, undefined);
  assert.deepEqual(d.packages, ['numpy'], 'a copy still runs: its packages stay');
});

test('what storage gives back is checked', () => {
  assert.equal(parseProject(null), null);
  assert.equal(parseProject({ id: 'bad id!', language: 'python', files: { 'a.py': '' } }), null);
  assert.equal(parseProject({ id: 'p', language: 'cobol', files: { 'a.py': '' } }), null);
  assert.equal(parseProject({ id: 'p', language: 'python', files: {} }), null);
  const p = parseProject({
    id: 'p',
    name: 7,
    language: 'python',
    files: { 'a.py': 'x', '../evil': 'y', 'n.py': 5 },
    entry: 'zzz',
    snapshots: [{ at: 1, files: { 'a.py': '' } }, 'junk'],
    from: { activityId: 'x', back: 'http://evil' },
  });
  assert.ok(p);
  assert.deepEqual(Object.keys(p.files), ['a.py']);
  assert.equal(p.entry, 'a.py');
  assert.equal(p.name, 'p');
  assert.equal(p.from?.back, '#/');
  assert.equal(parseHistory({ snapshots: [{ at: 1, files: { 'a.py': '' } }, 'junk'] }).snapshots.length, 1, 'a history is checked too');
  assert.deepEqual(parseHistory('junk'), NO_HISTORY);
  const h = parseHistory({
    activity: { language: 'sql', files: { 'q.sql': 'SELECT 1;' }, entry: 'q.sql', sqlSetup: 'CREATE TABLE t(a);' },
  });
  assert.equal(h.activity?.sqlSetup, 'CREATE TABLE t(a);', 'the activity’s files as handed over are kept');
  assert.deepEqual(parseProject(JSON.parse(JSON.stringify(P0))), P0, 'a project round-trips');
});

test('another copy of a project: the same unless what the learner sees or runs differs; the other version as a snapshot', () => {
  const a = newProject({ id: 'p', name: 'A', language: 'python', now: 1 });
  assert.ok(sameProject(a, { ...a, updatedAt: 99 }), 'the times aside');
  assert.ok(!sameProject(a, { ...a, files: { 'main.py': 'x' } }));
  assert.ok(!sameProject(a, { ...a, files: { ...a.files, 'b.txt': '' } }));
  assert.ok(!sameProject(a, { ...a, stdin: '5' }));
  assert.ok(!sameProject(a, { ...a, name: 'B' }));
  const h = addSnapshot(NO_HISTORY, { 'main.py': 'theirs' }, 3, 'other');
  assert.equal(parseHistory(JSON.parse(JSON.stringify(h))).snapshots[0]?.label, 'other', 'kept as “from another device or tab”');
});

test('a history within a number of characters: the oldest snapshots go, the activity stays', () => {
  let h = { snapshots: [], activity: { language: 'python', files: { 'main.py': 'a' }, entry: 'main.py' } } as Parameters<
    typeof fitHistory
  >[0];
  for (let i = 0; i < 10; i++) h = addSnapshot(h, { 'main.py': 'y'.repeat(1000) + String(i) }, i);
  const all = JSON.stringify({ v: 1, ...h }).length;
  assert.deepEqual(fitHistory(h, all), { history: h, dropped: 0 }, 'exactly its size: nothing goes');
  const f = fitHistory(h, all - 1);
  assert.equal(f.dropped, 1);
  assert.equal(f.history.snapshots[0]?.at, 1, 'the oldest went');
  assert.ok(JSON.stringify({ v: 1, ...f.history }).length <= all - 1);
  const none = fitHistory(h, 10);
  assert.equal(none.history.snapshots.length, 0);
  assert.ok(none.history.activity, 'the activity’s files stay');
});

test('who sees the Workshop tab', () => {
  const none = { override: undefined, met: {}, current: () => true, projects: 0 };
  assert.equal(workshopEligible(none), null);
  assert.equal(workshopEligible({ ...none, override: 'on' }), 'on');
  assert.equal(workshopEligible({ ...none, override: 'off', met: { x: 'activity' }, projects: 3 }), null);
  assert.equal(workshopEligible({ ...none, met: { x: 'activity', y: 'field' } }), 'activity');
  assert.equal(workshopEligible({ ...none, met: { db: 'field' } }), 'field');
  assert.equal(
    workshopEligible({ ...none, met: { db: 'field' }, current: () => false }),
    null,
    'a hidden or removed subject no longer counts',
  );
  assert.equal(
    workshopEligible({ ...none, met: { x: 'activity', db: 'field' }, current: id => id === 'db' }),
    'field',
    'only the subjects still studied',
  );
  assert.equal(workshopEligible({ ...none, projects: 1 }), 'projects');
  assert.ok(
    isCodeField({ group: 'data-cloud' }) && isCodeField({ code: true }) && !isCodeField({ group: 'life-sciences' }) && !isCodeField(null),
  );
  assert.deepEqual(parseMet(['a', 3]), { a: 'activity' }, 'the older list of subjects with a code@1 activity');
  assert.deepEqual(parseMet({ a: 'field', b: 'x', __proto__: 'activity' }), { a: 'field' });
});

test('examples: two or three per language of the browser, each runs its entry', () => {
  for (const l of BROWSER_LANGUAGES) {
    const ex = examplesOf(l);
    assert.ok(ex.length >= 2 && ex.length <= 3, l);
  }
  for (const e of EXAMPLES) assert.ok(e.files[e.entry] !== undefined && languageOf(e.entry) === e.language, e.id);
  assert.ok(isSqlSetup('setup.sql') && isSqlSetup('Schema.sql') && !isSqlSetup('query.sql'));
});

test('the languages our server runs: the ready ones of the table, their first file, their other code files', () => {
  assert.deepEqual([...SERVER_LANGUAGES], [...SERVER_LANGUAGES_READY]);
  assert.ok(isServerLanguage('go') && !isServerLanguage('python'));
  const java = newProject({ id: 'j', name: 'J', language: 'java', now: 1 });
  assert.deepEqual(Object.keys(java.files), ['Main.java'], 'Java starts from Main.java, the image’s entry');
  assert.equal(java.entry, 'Main.java');
  assert.equal(newProject({ id: 'r', name: 'R', language: 'r', now: 1 }).entry, 'main.R');
  assert.equal(languageOf('main.R'), 'r');
  assert.ok(runsIn('util.h', 'c') && runsIn('util.hpp', 'cpp') && runsIn('go.mod', 'go') && runsIn('data.csv', 'rust'));
  assert.ok(!runsIn('util.h', 'python') && !runsIn('main.py', 'go'));
  const conv = setLanguage(newProject({ id: 'p', name: 'P', language: 'python', now: 1 }), 'go', 2);
  assert.deepEqual(conv && Object.keys(conv.files), ['main.go'], 'the untouched Python starter goes');
  assert.equal(conv?.files['main.go'], STARTER.go);
});
