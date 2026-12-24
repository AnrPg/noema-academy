/* The code workshop's projects (projects.ts): files, the activity's own project, snapshots, what storage gives back, who sees the tab. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EXAMPLES, examplesOf, isSqlSetup } from './examples.ts';
import {
  FILES_MAX,
  LANGUAGES,
  PROJECT_CHARS_MAX,
  SNAPSHOTS_MAX,
  addFile,
  addSnapshot,
  cleanFileName,
  deleteFile,
  duplicateFile,
  duplicateProject,
  freeName,
  fromActivity,
  languageOf,
  newProject,
  parseProject,
  projectOfActivity,
  renameFile,
  renameProject,
  restoreFile,
  restoreSnapshot,
  runsIn,
  safeBack,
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
  assert.equal(P0.snapshots.length, 0);
  for (const l of LANGUAGES)
    assert.ok(
      Object.keys(newProject({ id: 'x', name: 'x', language: l, now: 0 }).files)[0]?.endsWith(
        '.' + (l === 'python' ? 'py' : l === 'javascript' ? 'js' : l === 'typescript' ? 'ts' : 'sql'),
      ),
    );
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

test('the language: switching finds or makes a code file; the entry is a code file of it', () => {
  const s = setLanguage(P0, 'sql', 2);
  assert.ok(s);
  assert.equal(s.language, 'sql');
  assert.equal(s.entry, 'main.sql');
  const back = setLanguage(s, 'python', 3);
  assert.equal(back?.entry, 'main.py');
  assert.equal(setEntry(s, 'main.py', 4), s, 'a file of another language is not the entry');
});

test('snapshots: one per changed run, at most 20, restore keeps the current files first', () => {
  let p = P0;
  p = addSnapshot(p, 10);
  assert.equal(addSnapshot(p, 11), p, 'an unchanged run adds none');
  for (let i = 0; i < 30; i++) p = addSnapshot(setFile(p, 'main.py', `print(${String(i)})\n`, 20 + i) ?? p, 20 + i);
  assert.equal(p.snapshots.length, SNAPSHOTS_MAX);
  assert.equal(p.snapshots[0]?.files['main.py'], 'print(10)\n', 'the oldest went first');
  const first = p.snapshots[0];
  assert.ok(first);
  const r = restoreSnapshot(p, first.at, 100);
  assert.ok(r);
  assert.equal(r.files['main.py'], 'print(10)\n');
  assert.equal(r.snapshots.length, SNAPSHOTS_MAX, 'still at most 20');
  assert.equal(restoreSnapshot(p, 12345, 100), null);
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
  assert.equal(fromActivity({ ...a, language: 'cobol' }, { id: 'x', name: 'x', now: 1 }), null);
  assert.equal(safeBack('javascript:alert(1)'), '#/');
  assert.equal(safeBack('#/ch/1'), '#/ch/1');
});

test('projects: rename, duplicate (a free copy without history)', () => {
  assert.equal(renameProject(P0, '  ', 2), null);
  assert.equal(renameProject(P0, 'Sorting', 2)?.name, 'Sorting');
  const withSnap = addSnapshot(P0, 3);
  const p = fromActivity(
    { activityId: 'a', back: '#/', language: 'python', files: { 'main.py': 'x=1' }, entry: 'main.py' },
    { id: 'q', name: 'Q', now: 1 },
  );
  assert.ok(p);
  const d = duplicateProject(addSnapshot(p, 4), { id: 'q2', name: 'Q 2', now: 9 });
  assert.equal(d.from, undefined);
  assert.equal(d.snapshots.length, 0);
  assert.equal(withSnap.snapshots.length, 1);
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
  assert.equal(p.snapshots.length, 1);
  assert.equal(p.from?.back, '#/');
  assert.deepEqual(parseProject(JSON.parse(JSON.stringify(P0))), P0, 'a project round-trips');
});

test('who sees the Workshop tab', () => {
  const none = { override: undefined, codeSubjects: [], studied: [], subjectInfo: () => null, projects: 0 };
  assert.equal(workshopEligible(none), null);
  assert.equal(workshopEligible({ ...none, override: 'on' }), 'on');
  assert.equal(workshopEligible({ ...none, override: 'off', codeSubjects: ['x'], projects: 3 }), null);
  assert.equal(workshopEligible({ ...none, codeSubjects: ['x'] }), 'activity');
  assert.equal(workshopEligible({ ...none, studied: ['db'], subjectInfo: id => (id === 'db' ? { group: 'data-cloud' } : null) }), 'field');
  assert.equal(workshopEligible({ ...none, studied: ['bio'], subjectInfo: () => ({ group: 'life-sciences' }) }), null);
  assert.equal(workshopEligible({ ...none, studied: ['x'], subjectInfo: () => ({ code: true }) }), 'field');
  assert.equal(workshopEligible({ ...none, projects: 1 }), 'projects');
});

test('examples: two or three per language, each runs its entry', () => {
  for (const l of LANGUAGES) {
    const ex = examplesOf(l);
    assert.ok(ex.length >= 2 && ex.length <= 3, l);
  }
  for (const e of EXAMPLES) assert.ok(e.files[e.entry] !== undefined && languageOf(e.entry) === e.language, e.id);
  assert.ok(isSqlSetup('setup.sql') && isSqlSetup('Schema.sql') && !isSqlSetup('query.sql'));
});
