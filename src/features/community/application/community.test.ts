/* Sharing, the 🔔 and 🌍 Explore (from engine/app/community.js, TD-13 A/B): the updates of subjects taken from Explore, the
   bell's list and its answers, and how a public subject is studied. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { publicCardOf, publicCards, rowIds, subjectUpdates, type PublicCard, type PublicRow } from '../domain/updates.ts';
import { createExplore, type ExploreDeps, type KnownSubject } from './explore.ts';
import { createNotes, createSubjectUpdates } from './notes.ts';
import type { CommunityDeps, Note, PublicListRow, SharedRoadmaps } from './ports.ts';

const card = (over: Partial<PublicCard> = {}): PublicCard => ({ id: 's', publicFrom: 'owner', publicId: 's', ...over });
const row = (over: Partial<PublicRow> = {}): PublicRow => ({ owner: 'owner', subject_id: 's', updated_at: '2026-02-01', ...over });

test('publicCards / rowIds: only subjects taken from Explore, each row asked once', () => {
  const cs = publicCards([card(), null, { id: 'mine' }, card({ id: 'x', publicId: 's' })]);
  assert.deepEqual(
    cs.map(c => c.id),
    ['s', 'x'],
  );
  assert.deepEqual(rowIds(cs), ['s']);
});

test('subjectUpdates: a new version (or, without versions, a later time) waits unless kept over', () => {
  const steps = (): number => 2;
  const u = subjectUpdates([card({ version: '1', title: 'T' })], [row({ meta: { version: '2' }, owner_name: 'Ann' })], steps);
  assert.deepEqual(u, [
    {
      id: 'subup:s',
      kind: 'subjupdate',
      subject: 's',
      title: 'T',
      from_name: 'Ann',
      owner: 'owner',
      publicId: 's',
      mark: '2',
      at: '2026-02-01',
      steps: 2,
    },
  ]);
  assert.equal(subjectUpdates([card({ version: '2' })], [row({ meta: { version: '2' } })], steps).length, 0);
  assert.equal(subjectUpdates([card({ version: '1', publicSkip: '2' })], [row({ meta: { version: '2' } })], steps).length, 0);
  assert.equal(subjectUpdates([card({ publicAt: '2026-01-01' })], [row()], steps).length, 1);
  assert.equal(subjectUpdates([card({ publicAt: '2026-03-01' })], [row()], steps).length, 0);
  assert.equal(subjectUpdates([card()], [row({ owner: 'other' })], steps).length, 0);
});

interface Fake {
  readonly d: CommunityDeps;
  readonly toasts: string[];
  readonly imported: { pack: { subject: { id: string } }; extra: Readonly<Record<string, unknown>> }[];
  readonly answered: [string, boolean][];
  readonly kept: string[];
  readonly reports: string[];
  timers: number;
  visible: (() => void) | null;
  shares: Note[];
  cards: PublicCard[];
  rows: PublicRow[];
  cloud: boolean;
}
function fake(over: Partial<CommunityDeps> = {}, R: SharedRoadmaps | null = null): Fake {
  const f: Fake = {
    toasts: [],
    imported: [],
    answered: [],
    kept: [],
    reports: [],
    timers: 0,
    visible: null,
    shares: [],
    cards: [],
    rows: [],
    cloud: true,
    d: undefined as unknown as CommunityDeps,
  };
  (f as { d: CommunityDeps }).d = {
    cloud: {
      isAccount: () => f.cloud,
      available: () => f.cloud,
      incomingShares: () => Promise.resolve(f.shares),
      downloadShared: () => Promise.resolve({ subject: { id: 'lib' } }),
      answerShare: (id, yes) => {
        f.answered.push([id, yes]);
        return Promise.resolve();
      },
      listPublic: () => Promise.resolve([]),
      publicRows: () => Promise.resolve(f.rows),
      publicPack: (_o, id) => Promise.resolve({ subject: { id, title: 'Public' } }),
    },
    sharedRoadmaps: () => R,
    lessonUpdates: () => ({ bell: () => [{ id: 'lu1', kind: 'lessonupdate' }], review: () => undefined, decline: () => Promise.resolve() }),
    news: () => [{ id: 'n1', kind: 'news' }],
    library: {
      importPack: (_acc, pack, extra) => {
        const p = pack as { subject: { id: string } };
        f.imported.push({ pack: p, extra });
        return Promise.resolve({ id: p.subject.id });
      },
      attachSharedFiles: () => Promise.resolve(['a.pdf']),
      publicCards: () => f.cards,
      keepMine: (_acc, subject, mark) => {
        f.kept.push(subject + '@' + mark);
      },
      takenId: id => id === 'lib',
    },
    t: k => k,
    slug: s => s.toLowerCase(),
    toast: text => {
      f.toasts.push(text);
    },
    report: (_e, where) => {
      f.reports.push(where);
    },
    now: () => '2026-12-23T00:00:00Z',
    every: () => {
      f.timers++;
      return () => {
        f.timers--;
      };
    },
    onVisible: g => {
      f.visible = g;
    },
    ...over,
  };
  return f;
}

test('notes: the bell lists shares, invitations, updates, lesson updates and news; a local profile sees its news at once', async () => {
  const invites: Note[] = [{ id: 'x', curriculum: 'c1', owner_name: 'Bo', meta: { goal: 'g' } }];
  const R = {
    invites: () => Promise.resolve(invites),
    updates: () => [{ id: 'cu', kind: 'curupdate' }],
    onChange: () => undefined,
    assignedSteps: () => 0,
  } as unknown as SharedRoadmaps;
  const f = fake({}, R);
  f.shares = [{ id: 'sh1', kind: 'share' }];
  f.cards = [card({ version: '1' })];
  f.rows = [row({ meta: { version: '2' } })];
  const N = createNotes(f.d, createSubjectUpdates(f.d));
  const seen: number[] = [];
  N.on(l => seen.push(l.length));
  N.start('me');
  await N.refresh();
  assert.deepEqual(
    N.pending.map(n => n.id),
    ['sh1', 'cur:c1', 'cu', 'subup:s', 'lu1', 'n1'],
  );
  const cur = N.pending[1];
  assert.equal(cur?.kind, 'curriculum');
  assert.equal(cur['from_name'], 'Bo');
  assert.deepEqual(cur['meta'], { goal: 'g', counts: {} });
  assert.equal(f.timers, 1, 'asked again every two minutes');
  assert.ok(f.visible, 'and when the page is shown again');
  assert.ok(seen.length >= 2);
  const local = fake();
  local.cloud = false;
  const NL = createNotes(local.d, createSubjectUpdates(local.d));
  NL.start('guest');
  assert.deepEqual(
    NL.pending.map(n => n.id),
    ['lu1', 'n1'],
  );
  assert.equal(local.timers, 0);
});

test('notes: accepting a share imports it (its own id when the library has it), brings its files and answers the cloud', async () => {
  const f = fake();
  const N = createNotes(f.d, createSubjectUpdates(f.d));
  N.acc = 'me';
  N.remote = [{ id: 'sh1', kind: 'share', from_name: 'Ann' }];
  N.local();
  const added = await N.accept({ id: 'sh1', kind: 'share', from_name: 'Ann' });
  assert.equal(added['id'], 'lib-ann');
  assert.deepEqual(f.imported[0]?.extra, { sharedBy: 'Ann', sharedAt: '2026-12-23T00:00:00Z' });
  assert.ok(f.toasts.some(t => t.includes('loader.files.failed')));
  assert.deepEqual(f.answered, [['sh1', true]]);
  assert.equal(
    N.pending.some(n => n.id === 'sh1'),
    false,
  );
  await N.reject({ id: 'sh2', kind: 'share' });
  assert.deepEqual(f.answered.at(-1), ['sh2', false]);
});

test('notes: an update from Explore taken (same id: progress stays) or kept over', async () => {
  const f = fake();
  f.cards = [card({ version: '1' })];
  f.rows = [row({ meta: { version: '2' }, owner_name: 'Ann' })];
  const U = createSubjectUpdates(f.d);
  const N = createNotes(f.d, U);
  N.acc = 'me';
  await U.check('me');
  const u = U.list[0];
  assert.ok(u);
  await N.update(u, true);
  assert.equal(f.imported[0]?.pack.subject.id, 's');
  assert.deepEqual(f.imported[0].extra, { publicFrom: 'owner', publicOwner: 'Ann', publicId: 's', publicAt: '2026-02-01' });
  assert.equal(U.list.length, 0);
  await U.check('me');
  const again = U.list[0];
  assert.ok(again);
  await N.update(again, false);
  assert.deepEqual(f.kept, ['s@2']);
});

test('notes: a listener that throws is reported, the others still hear', () => {
  const f = fake();
  const N = createNotes(f.d, createSubjectUpdates(f.d));
  let heard = 0,
    calls = 0;
  N.on(() => {
    if (calls++) throw new Error('x'); // (the first call, on joining, is the caller's own)
  });
  N.on(() => {
    heard++;
  });
  N.local();
  assert.ok(heard >= 2);
  assert.ok(f.reports.includes('loader.notes.listener'));
});

const explore = (
  f: Fake,
  pub: readonly PublicListRow[] | (() => Promise<readonly PublicListRow[] | null>),
  mine: readonly KnownSubject[] = [],
): ReturnType<typeof createExplore> => {
  const d: ExploreDeps = {
    ...f.d,
    cloud: { ...f.d.cloud, listPublic: typeof pub === 'function' ? pub : () => Promise.resolve(pub) },
    librarySubjects: () => [
      { id: 'lib', title: 'Library', group: 'sci' },
      { id: 'priv', owner: 'x' },
      { id: 'sys', system: true },
    ],
    subjectsOf: () => Promise.resolve(mine),
    localize: r => ({ ...(r.title ? { title: r.title + '*' } : {}), contentLang: 'en' }),
    domainOf: s => s.group ?? 'other',
    cloudWaitMs: 50,
    timeout: ms => Promise.reject(new Error('slow ' + String(ms))), // the cloud is never waited for here
  };
  return createExplore(d);
};

test('explore: the library’s subjects and the public ones, each with its field; studying one', async () => {
  const f = fake();
  const pub: PublicListRow[] = [{ subject_id: 'lib', owner: 'o', owner_name: 'Ann', title: 'Pub', meta: { version: '3', group: 'arts' } }];
  const { all, study } = await explore(f, pub).publicSubjects('me');
  assert.deepEqual(
    all.map(s => [s.kind, s.id, s.title, s.domain]),
    [
      ['library', 'lib', 'Library', 'sci'],
      ['public', 'lib', 'Pub*', 'arts'],
    ],
  );
  const lib = all[0],
    pubItem = all[1];
  assert.ok(lib && pubItem);
  assert.equal(await study(lib, s => s), lib, 'a library subject opens');
  const added = await study(pubItem, s => s);
  assert.deepEqual(added, { id: 'lib-ann' }, 'downloaded under its own id');
  assert.ok(f.toasts.some(t => t.includes('loader.explore.added')));
  // the same version taken already: it opens
  const { all: all2, study: study2 } = await explore(f, pub, [{ id: 'lib', origin: 'imported', version: '3' }]).publicSubjects('me');
  const p2 = all2[1];
  assert.ok(p2);
  assert.deepEqual(await study2(p2, s => s), { id: 'lib', origin: 'imported', version: '3' });
});

test('explore: a cloud that does not answer never holds the library back', async () => {
  const f = fake();
  const slow = explore(f, () => new Promise(() => undefined));
  const { all } = await slow.publicSubjects('me');
  assert.deepEqual(
    all.map(s => s.id),
    ['lib'],
  );
});

test('publicCardOf: a stored card as a PublicCard — its fields of the right type, nothing else', () => {
  assert.equal(publicCardOf(null), null);
  assert.equal(publicCardOf({ title: 'no id' }), null);
  assert.deepEqual(
    publicCardOf({ id: 'p1', title: 'P', publicFrom: 'u2', version: null, publicAt: 5, publicSkip: '3', curriculum: 'c1' }),
    { id: 'p1', title: 'P', publicFrom: 'u2', version: null, publicSkip: '3' },
  );
});
