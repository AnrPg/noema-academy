/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { render, wrap } from './diagram.ts';
import { assemble, materialFor, materialize, newRun, quality, versionOf, type MaterialFile } from './pack.ts';

const flow = {
  id: 'loop',
  kind: 'flow',
  title: 'Steps',
  alt: 'the steps',
  items: ['a', 'b', 'c'].map(id => ({ id, label: 'Step ' + id })),
};

test('diagram kit: a region per item, an SVG with the title; an unknown kind is refused for the AI to repair', () => {
  const r = render(flow);
  assert.ok(r.ok);
  assert.deepEqual(
    r.value.regions.map(x => x.id),
    ['a', 'b', 'c'],
  );
  assert.match(r.value.svg, /^<svg [^>]*viewBox="0 0 800 \d+"/);
  assert.match(r.value.svg, />Steps</);
  for (const kind of ['cycle', 'hub', 'layers', 'tree', 'compare']) assert.ok(render({ ...flow, kind }).ok, kind);
  const bad = render({ ...flow, kind: 'spiral' });
  assert.ok(!bad.ok);
  assert.match(bad.error.message, /unknown kind "spiral"/);
});

test('diagram kit: labels wrap into at most the lines that fit, the last one cut with …', () => {
  assert.deepEqual(wrap('one two three', 7), ['one two', 'three']);
  const w = wrap('aaaa bbbb cccc dddd', 4, 2);
  assert.equal(w.length, 2);
  assert.ok(w[1]?.endsWith('…'));
});

test('materialize: the diagrams become pack media with global ids; figures and picture exercises point at them', () => {
  const ch = {
    id: 'ch01',
    diagrams: [flow],
    sections: [{ id: 'ch01-s01', blocks: [{ t: 'figure', media: 'loop' }] }],
    exercises: [{ id: 'ch01-e001', type: 'img_hotspot', media: 'loop' }],
  };
  const m = materialize(ch, 'pk');
  assert.ok(m.ok);
  assert.deepEqual(Object.keys(m.value.media), ['pk-ch01-loop']);
  assert.equal(m.value.chapter['diagrams'], undefined);
  assert.match(String(m.value.media['pk-ch01-loop']?.data), /^data:image\/svg\+xml;base64,/);
  assert.equal(JSON.stringify(m.value.chapter).includes('"media":"pk-ch01-loop"'), true);
  assert.equal(ch.diagrams.length, 1, 'the chapter given is not changed');
});

test('quality: the counts the AI must meet come back in words it can act on', () => {
  const E = quality({
    id: 'ch01',
    sections: [{ id: 'ch01-s01', blocks: [] }],
    exercises: [{ id: 'x1', type: 'mcq', section: 'ch01-s01' }],
    diagrams: [flow],
  });
  assert.ok(E.some(e => /at least 4 per section/.test(e)));
  assert.ok(E.some(e => /must look like ch01-e001/.test(e)));
  assert.ok(E.some(e => /diagram "loop" needs/.test(e)));
});

test("materialFor: a chapter's page range of a PDF, else the whole material", () => {
  const f: MaterialFile = { srcId: 'src1', name: 'Book.pdf', pdf: true, pages: ['p1', 'p2', 'p3'], first: 1, range: null, pageCount: 3 };
  const part = materialFor([f], { title: 'x', material: 'book.pdf pp. 2–3' });
  assert.equal(part?.text, '[Book.pdf p. 2]\np2\n\n[Book.pdf p. 3]\np3');
  assert.deepEqual(part.refs, [{ id: 'src1', pages: 'σ. 2–3' }]);
  assert.match(materialFor([f], { title: 'x' })?.text ?? '', /p\. 1\]\np1/);
  assert.equal(materialFor([], { title: 'x' }), null);
});

test('assemble: the subject, its sources (web research) and translations; a stable version of the chapters', () => {
  const run = newRun('pk1', 0);
  run.meta = { emoji: '🧭', description: 'd', math: true, tutor: { name: 'T' } };
  run.chapters = [{ id: 'ch01' }];
  run.sources = [{ title: 'A', url: 'https://a' }];
  run.tr = { el: [{ id: 'ch01' }] };
  const c = { id: 'c1', language: 'en', nodes: { n1: { title: 'Step' }, n0: { title: 'Before' } }, edges: [{ from: 'n0', to: 'n1' }] };
  const p = assemble(run, c, 'n1', 'pk1', '2026-12-23T10:00:00.000Z');
  const subject = p['subject'] as Record<string, unknown>;
  assert.equal(subject['title'], 'Step');
  assert.equal((subject['tutor'] as Record<string, unknown>)['prior'], 'Already mastered: Before.');
  assert.equal(p['v'], 2);
  assert.deepEqual(p['curriculum'], { id: 'c1', node: 'n1' });
  const sources = (p['sources'] as { sources: { id: string }[] }).sources;
  assert.deepEqual(
    sources.map(s => s.id),
    ['web', 's1'],
  );
  assert.equal(versionOf([{ id: 'ch01' }]), versionOf([{ id: 'ch01' }]));
  assert.notEqual(versionOf([{ id: 'ch01', title: 'Alpha beta' }]), versionOf([{ id: 'ch01', title: 'Gamma delta' }]));
});
