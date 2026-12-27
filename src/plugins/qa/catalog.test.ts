import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkQaTemplate, QA_MEASURE_IDS, type QaTemplate } from '../../contracts/qa-exports.ts';
import { QA_TEMPLATE_PLUGINS, qaTemplateCatalog, qaTemplatePlugin } from './catalog.ts';
import { ESG_2015 } from './esg-2015.ts';
import { HAHE_PROGRAMME } from './hahe-programme.ts';

test('the first-party templates are valid plugins of kind export with words in five languages', async () => {
  assert.deepEqual(checkQaTemplate(ESG_2015), []);
  assert.deepEqual(checkQaTemplate(HAHE_PROGRAMME), []);
  for (const p of QA_TEMPLATE_PLUGINS) {
    assert.equal(p.manifest.kind, 'export');
    assert.deepEqual(p.manifest.permissions, ['read:report']);
  }
  for (const t of [ESG_2015, HAHE_PROGRAMME])
    for (const text of [t.title, ...t.sections.map(s => s.title)])
      assert.deepEqual(Object.keys(text).sort(), ['de', 'el', 'en', 'fr', 'ru']);
  const c = qaTemplateCatalog();
  assert.deepEqual(
    (await c.list()).map(t => t.id),
    ['esg-2015@1', 'hahe-programme@1'],
  );
  assert.deepEqual(await c.failures(), []);
  // the generic template places every measure
  const used = new Set(ESG_2015.fields.map(f => f.measure));
  assert.ok(
    QA_MEASURE_IDS.every(m => used.has(m)),
    'ESG places every measure',
  );
});

test('a template plugin is registered, checked when loaded, and refused when invalid or taken', async () => {
  const mine: QaTemplate = {
    ...ESG_2015,
    id: 'my-board@2',
    version: '2.1.0',
    title: { en: 'Our board' },
    sections: [{ id: 'A', title: { en: 'Numbers' } }],
    fields: [{ key: 'a.graduates', section: 'A', measure: 'graduates', required: true }],
  };
  const bad: QaTemplate = {
    ...mine,
    id: 'bad-board@1',
    version: '1.0.0',
    fields: [{ key: 'x', section: 'Z', measure: 'nope' as 'graduates', required: true }],
  };
  const c = qaTemplateCatalog([
    qaTemplatePlugin('my-board@2', '2.1.0', () => Promise.resolve(mine), ['en']),
    qaTemplatePlugin('bad-board@1', '1.0.0', () => Promise.resolve(bad), ['en']),
    qaTemplatePlugin('esg-2015@1', '1.0.0', () => Promise.resolve(ESG_2015)),
    qaTemplatePlugin('crash@1', '1.0.0', () => Promise.reject(new Error('boom')), ['en']),
  ]);
  assert.deepEqual(
    (await c.list()).map(t => t.id),
    ['esg-2015@1', 'hahe-programme@1', 'my-board@2'],
  );
  assert.equal((await c.get('my-board@2'))?.fields.length, 1);
  assert.equal(await c.get('bad-board@1'), null);
  assert.equal(await c.get('nobody@1'), null);
  const why = await c.failures();
  assert.deepEqual(
    why.map(f => [f.id, f.code]),
    [
      ['bad-board@1', 'invalid-template'],
      ['crash@1', 'load-failed'],
      ['esg-2015@1', 'duplicate'],
    ],
  );
  assert.deepEqual(why[0]?.problems.map(p => p.problem).sort(), ['measure', 'section']);
});
