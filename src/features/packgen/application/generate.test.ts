/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPackGenerator, type Roadmap } from './generate.ts';
import type { JsonRequest, PackGenDeps } from './ports.ts';
import type { Run } from '../domain/pack.ts';

const chapter = (id: string): Record<string, unknown> => ({
  id,
  sections: [{ id: id + '-s01', blocks: [] }],
  exercises: [],
  flashcards: [],
});

function deps(over: Partial<PackGenDeps> = {}) {
  const runs = new Map<string, Run>();
  const calls: JsonRequest[] = [];
  const d: PackGenDeps = {
    ai: {
      research: () => Promise.resolve({ text: 'brief', sources: [{ title: 'S', url: 'https://s' }] }),
      json: o => {
        calls.push(o);
        if (o.name === 'translation') return Promise.resolve({ data: { id: 'ch01', sections: [], exercises: [] } });
        if (o.schema['required'] && (o.schema['required'] as string[]).includes('tutor'))
          return Promise.resolve({ data: { emoji: '🧭', description: 'd', tutor: {} } });
        const data = chapter('ch01');
        const problems = o.validate?.(data) ?? [];
        assert.ok(
          problems.some(e => /at least 4 per section/.test(e)),
          'the quantity rules go back to the AI',
        );
        assert.deepEqual(o.validate?.({ ...data, id: 'ch09' }), ['"id" must be "ch01"']);
        return Promise.resolve({ data, usage: { input: 1, output: 2 } });
      },
      stopped: () => Object.assign(new Error('Stopped.'), { kind: 'aborted' }),
    },
    checks: {
      checkPack: () => ({ errors: [], counts: { chapters: 1, sections: 1, exercises: 0, visual: 0, media: 0 } }),
      checkTranslation: () => ({ errors: [] }),
      translations: () => ['el'],
      loadEnginesOf: () => Promise.resolve(),
    },
    steps: {
      brief: () => 'the step',
      languageName: c => (c === 'en' ? 'English' : c),
      localeName: c => c,
      roadmapLanguages: () => undefined,
      materialFile: () => Promise.resolve(null),
      extract: () => Promise.resolve(null),
    },
    runs: {
      get: id => Promise.resolve(runs.get(id) ?? null),
      put: r => {
        runs.set(r.id, structuredClone(r));
        return Promise.resolve();
      },
      remove: id => {
        runs.delete(id);
        return Promise.resolve();
      },
    },
    spec: () => Promise.resolve({ content: '', visual: '' }),
    now: () => Date.UTC(2026, 11, 23),
    t: k => k,
    report: () => undefined,
    ...over,
  };
  return { d, runs, calls };
}

const roadmap: Roadmap = { id: 'c1', language: 'en', nodes: { n1: { title: 'Step one', chapters: [{ title: 'Intro' }] } }, edges: [] };

test('generate: research, identity, each chapter, its translations → a checked pack; the kept run is forgotten', async () => {
  const { d, runs, calls } = deps();
  const lines: string[] = [];
  const r = await createPackGenerator(d).generate({
    acc: 'u_1',
    curriculum: roadmap,
    nodeId: 'n1',
    packId: 'pk1',
    onLog: l => lines.push(l),
  });
  assert.ok(r.ok);
  assert.equal(r.value['format'], 'noema-pack');
  assert.deepEqual(Object.keys(r.value['translations'] as object), ['el']);
  assert.match(String(r.value['version']), /^g[0-9a-f]+$/);
  assert.equal(calls.length, 3);
  assert.ok(lines.some(l => l.includes('roadmap.gen.researching')));
  assert.equal(runs.size, 0);
});

test('generate: a material file that fails to load is reported with its cause, and the learner reads that it is unavailable', async () => {
  const reported: string[] = [];
  const { d } = deps({
    report: (e, where) => reported.push(`${where}: ${(e as Error).message}`),
  });
  const lines: string[] = [];
  await createPackGenerator({ ...d, steps: { ...d.steps, materialFile: () => Promise.reject(new Error('IndexedDB closed')) } }).generate({
    acc: 'u_1',
    curriculum: { ...roadmap, nodes: { n1: { title: 'S', material: { files: [{ srcId: 's', name: 'a.pdf' }] } } } },
    nodeId: 'n1',
    packId: 'pk4',
    onLog: l => lines.push(l),
  });
  assert.deepEqual(reported, ['packgen.material: IndexedDB closed']);
  assert.ok(lines.some(l => l.includes('roadmap.gen.fileUnavailable')));
});

test('generate: a stop is the AI\'s own "aborted" error (the step pauses), and the run so far is kept to resume', async () => {
  const ctl = new AbortController();
  const { d, runs } = deps();
  const json = d.ai.json.bind(d.ai);
  const ai = {
    ...d.ai,
    json: (o: JsonRequest) =>
      json(o).finally(() => {
        ctl.abort();
      }),
  };
  const r = await createPackGenerator({ ...d, ai }).generate({
    acc: 'u_1',
    curriculum: { ...roadmap, nodes: { n1: { title: 'S', chapters: [{ title: 'A' }, { title: 'B' }] } } },
    nodeId: 'n1',
    packId: 'pk2',
    signal: ctl.signal,
  });
  assert.ok(!r.ok);
  assert.equal(r.error.code, 'ai.aborted');
  assert.equal((r.error.cause as { kind?: string }).kind, 'aborted');
  assert.ok(runs.get('pk2')?.meta, 'the identity is kept for the next try');
});

test('generate: a step whose files cannot be read fails with its own code, packgen.no_file_read (English message)', async () => {
  const { d } = deps();
  const r = await createPackGenerator(d).generate({
    acc: 'u_1',
    curriculum: { ...roadmap, nodes: { n1: { title: 'S', material: { files: [{ srcId: 's', name: 'a.pdf' }] } } } },
    nodeId: 'n1',
    packId: 'pk3',
  });
  assert.ok(!r.ok);
  assert.equal(r.error.code, 'packgen.no_file_read');
  assert.equal(r.error.message, 'None of the files of this step could be read on this device.');
});

test('generate: a pack that fails the checks fails with packgen.invalid, the first three problems in params.list', async () => {
  const { d, runs } = deps();
  const checks = { ...d.checks, checkPack: () => ({ errors: ['a', 'b', 'c', 'd'], counts: {} }) };
  const r = await createPackGenerator({ ...d, checks }).generate({ acc: 'u_1', curriculum: roadmap, nodeId: 'n1', packId: 'pk4' });
  assert.ok(!r.ok);
  assert.equal(r.error.code, 'packgen.invalid');
  assert.deepEqual(r.error.params, { list: 'a; b; c' });
  assert.equal(r.error.message, 'The generated pack is not valid: a; b; c');
  assert.ok(runs.get('pk4'), 'the run is kept for the next try');
});
