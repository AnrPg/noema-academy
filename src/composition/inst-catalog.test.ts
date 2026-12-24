/**
 * The pedagogy catalogue's screens (src/features/pedagogy/ui/inst*.ts) over noema-api in memory with release 1.0.0
 * imported (inst-pedagogy-seed.ts): the home's four families and 20 axes, an axis's cards and chips, a term's tabs and
 * its correction form with the person's proposals, search with suggestions, Enter, and filters alone.
 */
import '../ui/test/dom.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fakeInstitutions, seedDemoSchool, DEMO } from './inst-fake.ts';
import { seedPedagogyCatalog } from './inst-pedagogy-seed.ts';
import { instServices, mountInstScreen, until } from './inst-test-kit.ts';
import { pickText } from '../features/pedagogy/ui/inst-base.ts';

const fake = fakeInstitutions(),
  demo = await seedDemoSchool(fake);
await seedPedagogyCatalog(fake);
await seedPedagogyCatalog(fake); // idempotent

const ctxOf = (params: Record<string, string> = {}, query: Record<string, string> = {}) =>
  fake.context(DEMO.teacher, demo.school.id, { params, query });

test('a text in the person’s language, else English, else any', () => {
  assert.deepEqual(pickText({ en: 'Myth', el: 'Μύθος' }, ['el']), { text: 'Μύθος', lang: 'el' });
  assert.deepEqual(pickText({ en: 'Myth', el: 'Μύθος' }, ['de-AT', 'de']), { text: 'Myth', lang: 'en' });
  assert.deepEqual(pickText({ ru: 'Миф' }, ['fr']), { text: 'Миф', lang: 'ru' });
  assert.equal(pickText(undefined, ['en']), null);
});

test('the home: four families, the 20 axes with their counts, each opening its axis', async () => {
  const el = await mountInstScreen('catalog.home', await ctxOf(), instServices('el'));
  const rows = await until(() => (el.querySelectorAll('.pc-axis').length === 20 ? el.querySelectorAll('.pc-axis') : null));
  assert.equal(el.querySelectorAll('.pc-family').length, 4);
  assert.equal(el.querySelector('.pc-family h2')?.textContent.trim(), 'Θεμέλια');
  const planning = [...rows].find(r => r.getAttribute('data-axis') === 'planning-model');
  assert.ok(planning?.textContent.includes('Μοντέλο σχεδιασμού'), 'the axis in Greek');
  assert.match(planning?.getAttribute('href') ?? '', /#\/inst\/teaching\/catalog\/axis\/planning-model$/);
  assert.match(el.querySelector('.pc-release')?.textContent ?? '', /1\.0\.0/);
  el.remove();
});

test('one axis: cards with a line, chips for the sub-axis and for terms that need item data', async () => {
  const el = await mountInstScreen('catalog.axis', await ctxOf({ axis: 'planning-model' }));
  await until(() => el.querySelector('.pc-term'));
  const all = el.querySelectorAll('.pc-term').length;
  assert.ok(all >= 5);
  assert.ok(el.querySelector('.pc-line')?.textContent.trim(), 'a card shows the first sentence of its summary');
  const sub = el.querySelector<HTMLButtonElement>('.pc-chip[data-sub="objective-taxonomy"]');
  assert.ok(sub);
  sub.click();
  await until(() => el.querySelectorAll('.pc-term').length === 5);
  assert.equal(sub.getAttribute('aria-pressed'), 'true');
  el.querySelector<HTMLButtonElement>('.pc-chip[data-sub="needs"]')?.click();
  await until(() => el.querySelectorAll('.pc-term').length < all);
  assert.ok(el.querySelector('.pc-term[data-term="revised-bloom-taxonomy"]'), 'Bloom needs item data');
  el.remove();
});

test('one term: tabs, and a correction proposed under it appears in my proposals', async () => {
  const el = await mountInstScreen('catalog.term', await ctxOf({ term: 'revised-bloom-taxonomy' }, { fix: '1' }));
  await until(() => el.querySelector('noema-tabs'));
  assert.match(el.querySelector('h1')?.textContent ?? '', /Bloom/);
  assert.ok(el.querySelector('.pc-tab-needs .pc-dim'), 'Needs lists the dimensions');
  assert.ok(el.querySelector('.pc-tab-names')?.textContent.includes('HOTS'), 'Names lists the aliases');
  assert.equal(el.querySelector<HTMLDetailsElement>('.pc-fix')?.open, true, '?fix=1 opens the form');
  const form = el.querySelector<HTMLFormElement>('.pc-form');
  assert.ok(form);
  // the text as it is: refused on the device, nothing sent
  form.querySelector<HTMLButtonElement>('.pc-send')?.click();
  await until(() => el.querySelector('.pc-form .ia-err'));
  const text = form.querySelector<HTMLTextAreaElement>('[name="proposed"]');
  const why = form.querySelector<HTMLTextAreaElement>('[name="reason"]');
  assert.ok(text && why);
  assert.match(text.value, /shared vocabulary/, 'the summary starts from the term’s text');
  text.value = 'A shared vocabulary for objectives (Anderson & Krathwohl, 2001).';
  why.value = 'Name the source.';
  form.querySelector<HTMLButtonElement>('.pc-send')?.click();
  await until(() => el.querySelector('.pc-prop[data-status="proposed"]'));
  const mine = await fake.client(DEMO.teacher).pedagogyListMyCorrections({});
  assert.equal(mine.items.length, 1);
  assert.deepEqual(
    mine.items.map(p => [p.field, p.lang]),
    [['summary', 'en']],
  );
  el.remove();
});

test('search: suggestions as you type, Enter lists every match by axis, filters alone list terms', async () => {
  const el = await mountInstScreen('catalog.search', await ctxOf());
  const box = await until(() => el.querySelector<HTMLInputElement>('.pc-q'));
  box.value = 'POE';
  box.dispatchEvent(new Event('input'));
  await until(() => el.querySelector('.pc-sug-opt'), 4000);
  assert.equal(box.getAttribute('aria-expanded'), 'true');
  box.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
  await until(() => box.getAttribute('aria-activedescendant') === 'pc-sug-0');
  box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  box.value = 'retrieval';
  box.dispatchEvent(new Event('input'));
  box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
  await until(() => el.querySelector('.pc-hit'));
  assert.ok(el.querySelectorAll('.pc-group').length >= 2, 'grouped by axis');
  // filters alone
  box.value = '';
  box.dispatchEvent(new Event('input'));
  const ev = el.querySelector<HTMLSelectElement>('.pc-f-evidence');
  assert.ok(ev);
  ev.value = 'refuted';
  ev.dispatchEvent(new Event('change'));
  await until(() => el.querySelector('.pc-count')?.textContent.includes('2'));
  el.remove();
});
