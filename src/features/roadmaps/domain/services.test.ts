/* The rules of the Roadmaps' services (jobs.ts, share.ts, import.ts, source-plan.ts, texts.ts): reading a map in every
   format, files matched to steps, the tasks for the Claude app and their checks, a shared map's changes and claims, and
   the plan From your sources — pure, without a curriculum module or a browser. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Roadmap } from './model.ts';
import { checkImportAnswer, detect, fixCaps, matchFiles, norm, parseMap, parseRef, refMatches, type ParsedMap } from './import.ts';
import { attachTo, byId, checkAnswer, message, next, spec, stepSpec, taskLabel } from './jobs.ts';
import { changes, hash, isMember, merge, remoteOf, strip, take, taken, type MapRecord } from './share.ts';
import { checkPlan, courseBrief, estimate, fromAnswer, linkFromClaude, roadmapImport, type SourceItem } from './source-plan.ts';
import { asText, fallbackText, without } from './texts.ts';

const parsed = (text: string, o = {}): ParsedMap => {
  const r = parseMap(text, o);
  if (!r.ok) throw new Error(r.error.message);
  return r.value;
};
const titleOf = (g: ParsedMap, id: string): string => g.nodes[id]?.title ?? '';
const pre = (g: ParsedMap, id: string): string[] => g.edges.filter(e => e.to === id).map(e => titleOf(g, e.from));
const idOf = (g: ParsedMap, title: string): string => g.order.find(i => titleOf(g, i) === title) ?? '';

test('texts: the English fallback fills numbers and plurals; asText and without', () => {
  const t = fallbackText({ a: '{n, plural, one {# file} other {# files}} in {where}', b: 'Part {n, number}' });
  assert.equal(t('a', { n: 1, where: 'x' }), '1 file in x');
  assert.equal(t('a', { n: 3, where: 'x' }), '3 files in x');
  assert.equal(t('b', { n: 2 }), 'Part 2');
  assert.equal(t('missing.key'), 'missing.key');
  assert.deepEqual([asText(null), asText(3), asText('s'), asText({ a: 1 })], ['', '3', 's', '{"a":1}']);
  assert.deepEqual(without({ a: 1, b: 2, c: 3 }, 'b'), { a: 1, c: 3 });
});

test('import: arrows, Mermaid, an outline and JSON become a map; a loop is refused in plain words', () => {
  const ar = parsed('Linear algebra → Bayesian inference\nProbability → Bayesian inference\nBayesian inference → Spam filters');
  assert.equal(ar.format, 'arrows');
  assert.deepEqual(pre(ar, idOf(ar, 'Bayesian inference')).sort(), ['Linear algebra', 'Probability']);
  assert.equal(ar.stats.joins, 1);
  const mm = parsed('graph TD\nA[Calculus] --> B[Algebra]', { reverse: true });
  assert.equal(mm.format, 'mermaid');
  assert.equal(mm.edges[0]?.from, 'algebra');
  const ol = parsed('Biology\n1. Cells\n2. Genetics\n3. Evolution');
  assert.equal(ol.order.length >= 3, true);
  const js = parsed(
    JSON.stringify({
      title: 'T',
      nodes: [
        { id: 'dna', title: 'DNA', files: ['dna.pdf'] },
        { id: 'x', title: 'Expression', prerequisites: ['dna'] },
      ],
    }),
  );
  assert.equal(js.format, 'json');
  assert.deepEqual(pre(js, idOf(js, 'Expression')), ['DNA']);
  assert.equal(js.nodes['dna']?.fileRefs[0]?.path, 'dna.pdf');
  const loop = parseMap('A → B\nB → C\nC → A');
  assert.equal(loop.ok, false);
  assert.match(loop.error.message, /Branches and joins are fine/);
  assert.equal(detect('{"a":1}').kind, 'json');
  assert.equal(detect('not { json').kind === 'json', false);
});

test('import: capitals, names and file references', () => {
  assert.equal(fixCaps('DNA REPLICATION'), 'DNA replication');
  assert.equal(norm('Θερμοδυναμικής'), norm('θερμοδυναμικησ'));
  const r = parseRef('ml.pdf pp. 10–20');
  assert.equal(r.path, 'ml.pdf');
  assert.equal(String(r.range), '10,20');
  assert.ok(refMatches(parseRef('dna/*.pdf'), 'material/dna/a.pdf'));
  assert.ok(!refMatches(parseRef('dna/*.pdf'), 'material/dna/a.md'));
  assert.ok(refMatches(parseRef('lab/'), 'x/lab/sub/b.pdf'));
  const g = parsed('DNA replication → Transcription');
  const files = [{ name: 'DNA replication.pdf' }, { name: 'transcription.md' }, { name: 'other.txt' }];
  const m = matchFiles(g, files);
  assert.equal(titleOf(g, m[0]?.targets[0]?.id ?? ''), 'DNA replication');
  assert.equal(titleOf(g, m[1]?.targets[0]?.id ?? ''), 'Transcription');
  assert.equal(m[2]?.targets.length, 0);
});

test('import: an AI reading may not invent topics', () => {
  const ok = checkImportAnswer('first genetics, then DNA', {
    title: 'G',
    nodes: [
      { ref: 'g', title: 'Genetics', role: 'foundation', prerequisites: [] },
      { ref: 'd', title: 'DNA', role: 'aspect', prerequisites: ['g'] },
    ],
  });
  assert.deepEqual(ok, []);
  const bad = checkImportAnswer('first genetics, then DNA', {
    title: 'G',
    nodes: [{ ref: 'g', title: 'Quantum gravity', role: 'aspect', prerequisites: ['x'] }],
  });
  assert.ok(bad.some(e => /unknown prerequisite "x"/.test(e)));
  assert.ok(bad.length >= 2, bad.join(' | '));
});

const cur = (): Roadmap => ({
  id: 'c1',
  title: 'Patterns',
  goal: 'Patterns',
  language: 'en',
  stage: 'plan',
  provider: 'claudeapp',
  nodes: {
    a: { id: 'a', title: 'Queues', chapters: [] },
    b: { id: 'b', title: 'Principles', chapters: [] },
  },
  edges: [{ from: 'a', to: 'b', why: '' }],
});

test('jobs: the next task is a plan batch; its id finds it again; the checks start with the shape', () => {
  const c = cur();
  const t = next(c, { want: 'any' });
  assert.ok(t && !('error' in t));
  assert.equal(t.kind, 'plan');
  const again = byId(c, t.id);
  assert.equal(again?.id, t.id);
  assert.deepEqual(
    checkAnswer(c, spec(c, 'plan', ['a']), [], () => []),
    ['the answer must be ONE JSON object (not a list, not text)'],
  );
  assert.deepEqual(
    checkAnswer(c, spec(c, 'plan', ['a']), {}, () => ['schema says no']),
    ['schema says no'],
  );
  assert.equal(taskLabel(c, spec(c, 'plan', ['a', 'b'])), 'roadmap.jobs.task.plan');
  assert.match(message(c), /noema_curriculum_task with curriculum_id "c1"/);
  assert.match(message(c, {}, { code: 'el', name: 'Greek' }), /Write your messages to me in Greek/);
  const s = stepSpec(c, 'b');
  assert.equal(s?.kind, 'step');
  assert.equal(stepSpec(c, 'nope'), null);
});

test('jobs: an attached subject teaches its step and asks for a new plan', () => {
  const c = cur();
  c.stage = 'done';
  const n = c.nodes['a'];
  assert.ok(n);
  n.chapters = [{ ref: 'c1', title: 'One' }];
  attachTo(c, n, { packId: 'p1', title: 'My queues', at: '2026-01-01T00:00:00.000Z' }, 0);
  assert.equal(n.pack?.id, 'p1');
  assert.deepEqual(n.pack.assigned, { from: 'claude', at: '2026-01-01T00:00:00.000Z' });
  assert.equal(n['replan'], true);
  assert.equal(c.stage, 'plan');
});

test('share: the map without what is the learner’s own, its changes for a member, taken back once', () => {
  const owner = {
    id: 'c1',
    title: 'Map v2',
    nodes: { a: { title: 'A', pack: { id: 'p' } }, b: { title: 'B new' } },
    edges: [],
  } as unknown as MapRecord;
  const s = strip(owner);
  assert.equal(((s['nodes'] as Record<string, Record<string, unknown>>)['a'] ?? {})['pack'], undefined);
  assert.equal(hash(s), hash(strip(owner)));
  const mine = { id: 'c1', title: 'Map', nodes: { a: { title: 'A', pack: { id: 'mine' } } }, edges: [] } as unknown as MapRecord;
  const list = changes(mine, s);
  assert.ok(list.length >= 2);
  const { c: after, declined } = take(
    mine,
    s,
    list.map(x => x.key),
    list,
    1000,
  );
  assert.equal(after['title'], 'Map v2');
  assert.deepEqual(declined, {});
  assert.equal(((after['nodes'] as Record<string, Record<string, unknown>>)['a'] ?? {})['pack'] !== undefined, true);
  const left = take(mine, s, [], list, 1000);
  assert.equal(left.c['title'], 'Map');
  assert.equal(Object.keys(left.declined).length, list.length);
  assert.equal(changes(mine, s, left.declined).length, 0);
  const m = merge(mine, s);
  assert.equal(typeof m, 'object');
});

test('share: the other participants’ steps, reserved or prepared', () => {
  const now = Date.parse('2026-06-01T12:00:00Z');
  const rows = [
    { node_id: 'a', author: 'u2', author_name: 'Anna', status: 'preparing', claimed_until: '2026-06-01T13:00:00Z' },
    { node_id: 'b', author: 'u3', author_name: 'Carl', status: 'ready', pack_id: 'p' },
    { node_id: 'c', author: 'me', status: 'preparing', claimed_until: '2026-06-01T13:00:00Z' },
  ];
  const r = remoteOf(rows, 'me', now);
  assert.ok(r['a']);
  assert.ok(r['b']);
  const c = { shared: { role: 'member' }, remote: r } as unknown as Roadmap;
  assert.equal(isMember(c), true);
  assert.equal(taken(c, 'a'), true);
});

const doc = (p: string, pages: number, outline: SourceItem['outline'] = []): SourceItem<{ name: string; hint: string }> => ({
  path: p,
  name: p.split('/').pop() ?? p,
  size: pages * 40000,
  type: 'application/pdf',
  kind: 'pdf',
  paged: true,
  pages,
  outline,
  excerpt: '',
  file: { name: p.split('/').pop() ?? p, hint: p },
});

test('From your sources: small material is one subject, a big book a Roadmap by its outline', () => {
  const small = [doc('notes/1 Replication.pdf', 40), doc('notes/2 Transcription.pdf', 30), doc('notes/10 Translation.pdf', 20)];
  const e1 = estimate(small);
  assert.ok(!('error' in e1));
  if ('error' in e1) return;
  assert.equal(e1.recommend, 'course');
  assert.deepEqual(
    e1.course.chapters.map(c => c.title),
    ['Replication', 'Transcription', 'Translation'],
  );
  const outline = [
    ['Cells', 1],
    ['Genetics', 180],
    ['Evolution', 400],
    ['Ecology', 650],
  ].map(([t, p]) => ({ title: String(t), depth: 0, page: Number(p) }));
  const e2 = estimate([doc('Campbell Biology.pdf', 900, outline)]);
  assert.ok(!('error' in e2) && e2.recommend === 'roadmap' && e2.roadmap.steps[1]?.files[0] === 'Campbell Biology.pdf pp. 180–399');
  assert.ok('error' in estimate([]));
});

test('From your sources: an answer is checked, read from prose, and becomes an import with every file on its step', () => {
  const small = [doc('notes/1 Replication.pdf', 40), doc('notes/2 Transcription.pdf', 30)];
  const good = {
    recommend: 'course',
    reasons: ['Small'],
    title: 'Molecular biology',
    course: {
      chapters: [
        { title: 'Replication', files: ['notes/1 Replication.pdf'] },
        { title: 'Transcription', files: ['notes/2 Transcription.pdf'] },
      ],
    },
    roadmap: {
      steps: [
        { ref: 'rep', title: 'Replication', role: 'foundation', prerequisites: [], files: ['notes/1 Replication.pdf'] },
        { ref: 'tr', title: 'Transcription', role: 'aspect', prerequisites: ['rep'], files: ['notes/2 Transcription.pdf pp. 1–10'] },
      ],
    },
  };
  assert.deepEqual(checkPlan(good as never, small), []);
  const bad = { ...good, course: { chapters: [{ title: 'X', files: ['other.pdf'] }] } };
  assert.ok(checkPlan(bad, small).some(e => /"other\.pdf" is not one of the learner's files/.test(e)));
  const r = fromAnswer('Sure:\n```json\n' + JSON.stringify(good) + '\n```', small);
  assert.ok('plan' in r);
  if (!('plan' in r)) return;
  assert.equal(r.plan.via, 'app');
  assert.match(courseBrief(r.plan), /Molecular biology/);
  const imp = roadmapImport(r.plan, small);
  assert.ok(!('error' in imp));
  if ('error' in imp) return;
  assert.deepEqual(imp.parsed.order, ['replication', 'transcription']);
  assert.equal(imp.assignments.length, 2);
  const notJson = fromAnswer('I cannot', small);
  assert.ok('errors' in notJson && /not the JSON answer/.test(notJson.errors[0] ?? ''));
});

test('From your sources: links between steps already on the map; one that is there is named, not added twice', () => {
  const c = cur();
  const r = linkFromClaude(c, { links: [{ from: '@a', to: '@b' }] }, { now: 1e12, unique: 'u1' });
  assert.ok(!('errors' in r));
  if ('errors' in r) return;
  assert.equal(r.entry, null);
  assert.equal(r.already.length, 1);
  const c2 = cur();
  c2.edges = [];
  const r2 = linkFromClaude(c2, { links: [{ from: '@a', to: '@b', why: 'w' }] }, { now: 1e12, unique: 'u1' });
  assert.ok(!('errors' in r2) && r2.entry?.links.length === 1);
});
