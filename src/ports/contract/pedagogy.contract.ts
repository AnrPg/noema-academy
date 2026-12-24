/// <reference types="node" />
/**
 * The PedagogyCatalogStore contract (plan PD1-CAT, docs/adr/055): every adapter passes it, with the same answers as
 * cloud/sql/institutions/027_pedagogy.sql. `make()` gives a fresh, empty unit of work.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { AXIS_IDS, RELEASE_FORMAT, type Correction, type PedagogyRelease, type ReleaseInfo } from '../../contracts/pedagogy.ts';
import type { PedagogyUnitOfWork } from '../pedagogy.ts';

export type PedagogyFactory = () => Promise<PedagogyUnitOfWork>;

const T0 = Date.UTC(2026, 11, 23, 9);
const en = (s: string) => ({ en: s });

/** A small sound release (20 axes, the objective taxonomy, one term on it). */
export function sampleRelease(version = '1.0.0', name = 'Revised Bloom'): PedagogyRelease {
  return {
    format: RELEASE_FORMAT,
    version,
    source: 'contract test',
    fields: [{ id: 'general', name: en('General') }],
    axes: AXIS_IDS.map((id, i) => ({
      id,
      number: i + 1,
      family: i < 5 ? 'foundations' : i < 12 ? 'design' : i < 15 ? 'teacher' : 'learner',
      selection: id === 'myth' ? 'never' : 'required',
      name: en(id),
      question: en(`What about ${id}?`),
      subAxes: id === 'planning-model' ? [{ id: 'objective-taxonomy', name: en('Objective taxonomy') }] : [],
    })),
    dimensions: [
      {
        id: 'bloom-process',
        name: en('Bloom process'),
        ordered: true,
        values: [
          { id: 'remember', name: en('Remember') },
          { id: 'create', name: en('Create') },
        ],
      },
    ],
    terms: [
      {
        id: 'revised-bloom',
        axis: 'planning-model',
        subAxis: 'objective-taxonomy',
        name: en(name),
        aliases: ['Anderson'],
        field: 'general',
        itemDimensions: [{ dimension: 'bloom-process', required: true, coverage: { rule: 'every_item' } }],
      },
    ],
    templates: [],
    bindings: [],
  };
}

const info = (version: string, hash: string): ReleaseInfo => ({
  version,
  hash,
  importedAt: T0,
  importedBy: 'svc',
  counts: { axes: 20, terms: 1, templates: 0, dimensions: 1 },
});
const correction = (id: string, by: string, at: number, release = '1.0.0'): Correction => ({
  id,
  release,
  target: 'term',
  targetId: 'revised-bloom',
  field: 'name',
  proposed: 'Bloom’s revised taxonomy',
  reason: 'its usual name',
  lang: 'en',
  proposedBy: by,
  proposedAt: at,
  status: 'proposed',
});

export function pedagogyContract(name: string, make: PedagogyFactory): void {
  describe(`PedagogyCatalogStore contract: ${name}`, () => {
    test('a release is kept once; the same content again changes nothing; other content under its version is refused', async () => {
      const run = await make();
      const r = sampleRelease();
      assert.equal(await run(tx => tx.catalog.put(r, info('1.0.0', 'a'.repeat(64)))), 'created');
      assert.equal(await run(tx => tx.catalog.put(r, info('1.0.0', 'a'.repeat(64)))), 'unchanged');
      assert.equal(await run(tx => tx.catalog.put(sampleRelease('1.0.0', 'Other'), info('1.0.0', 'b'.repeat(64)))), 'conflict');
      assert.deepEqual(await run(tx => tx.catalog.release('1.0.0')), r);
      assert.equal(await run(tx => tx.catalog.release('9.9.9')), null);
    });

    test('releases come in version order, not import order', async () => {
      const run = await make();
      await run(tx => tx.catalog.put(sampleRelease('1.10.0'), info('1.10.0', 'c'.repeat(64))));
      await run(tx => tx.catalog.put(sampleRelease('1.2.0'), info('1.2.0', 'd'.repeat(64))));
      const list = await run(tx => tx.catalog.releases());
      assert.deepEqual(
        list.map(i => i.version),
        ['1.2.0', '1.10.0'],
      );
      assert.deepEqual(list[0]?.counts, { axes: 20, terms: 1, templates: 0, dimensions: 1 });
      assert.equal(list[0].importedBy, 'svc');
    });

    test('proposals: kept as proposed, newest first, per person or all', async () => {
      const run = await make();
      await run(tx => tx.catalog.put(sampleRelease(), info('1.0.0', 'a'.repeat(64))));
      await run(tx => tx.catalog.propose(correction('pc_aaaaaa1', 'p', T0)));
      await run(tx => tx.catalog.propose(correction('pc_aaaaaa2', 'q', T0 + 1)));
      await run(tx => tx.catalog.propose(correction('pc_aaaaaa3', 'p', T0 + 2)));
      const mine = await run(tx => tx.catalog.corrections({ by: 'p', limit: 10 }));
      assert.deepEqual(
        mine.map(c => c.id),
        ['pc_aaaaaa3', 'pc_aaaaaa1'],
      );
      assert.deepEqual(mine[1], correction('pc_aaaaaa1', 'p', T0));
      assert.equal((await run(tx => tx.catalog.corrections({ status: 'proposed', limit: 2 }))).length, 2);
      assert.equal((await run(tx => tx.catalog.corrections({ status: 'approved', limit: 10 }))).length, 0);
      await assert.rejects(
        run(tx => tx.catalog.propose(correction('pc_aaaaaa1', 'p', T0))),
        'an id is used once',
      );
    });

    test('decisions: a proposal moves once, to approved or rejected, with who and when (S2-26)', async () => {
      const run = await make();
      await run(tx => tx.catalog.put(sampleRelease(), info('1.0.0', 'a'.repeat(64))));
      await run(tx => tx.catalog.propose(correction('pc_bbbbbb1', 'p', T0)));
      await run(tx => tx.catalog.propose(correction('pc_bbbbbb2', 'p', T0 + 1)));
      const moved = await run(tx =>
        tx.catalog.decide(
          [
            { id: 'pc_bbbbbb1', status: 'approved' },
            { id: 'pc_bbbbbb2', status: 'rejected' },
            { id: 'pc_nothing1', status: 'approved' },
          ],
          T0 + 10,
          'svc',
        ),
      );
      assert.equal(moved, 2, 'two moved; an unknown id moves nothing');
      const mine = await run(tx => tx.catalog.corrections({ by: 'p', limit: 10 }));
      assert.deepEqual(
        mine.map(c => [c.id, c.status, c.decidedBy, c.decidedAt]),
        [
          ['pc_bbbbbb2', 'rejected', 'svc', T0 + 10],
          ['pc_bbbbbb1', 'approved', 'svc', T0 + 10],
        ],
      );
      assert.equal(await run(tx => tx.catalog.decide([{ id: 'pc_bbbbbb1', status: 'rejected' }], T0 + 20, 'svc')), 0, 'a decision stands');
      assert.equal(await run(tx => tx.catalog.decide([], T0 + 20, 'svc')), 0);
    });
  });
}
