/* 📇 The app's glossary on the connector's side: a saved pack's cards go in (their Wikidata items checked first), a lookup
   answers each term with its item's entry or every meaning of its word (the likely one marked) and writes a file of its own,
   a backfill goes on from a cursor, and a database without §21 only says so. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  cardHash,
  fieldIdOf,
  fieldNameOf,
  foldWord,
  lookupKeys,
  matchItems,
  shareRows,
  type ShareRow,
} from '../../features/content/domain/glossary_share.ts';
import type { Pack } from '../engine/api.ts';
import type { ToolContext } from '../tool.ts';
import { tool } from '../tools/glossary_lookup.ts';
import { backfill, contributePack, KEEP_LOOKUPS, lookup, lookupPath, pruneLookups } from './glossaryshare.ts';
import { AppGlossary, type GlossaryEntryRow } from './rows.ts';
import { SupabaseError, type Supabase } from './supabase.ts';

type Entry = GlossaryEntryRow & { created_by: string; card_id: string };

/** the two functions of §21 as far as the connector uses them (first card wins, the item links, uses per pack) */
function fakeDb(installed = true) {
  const entries: Entry[] = [];
  const uses: { pack: string; card: string; entry: string }[] = [];
  const fieldsAsked: string[] = [];
  let n = 0;
  const sb = {
    request: (path: string, o: { method?: string; body?: unknown } = {}): Promise<unknown> => {
      if (path.startsWith('/rest/v1/noema_vault_fields')) {
        fieldsAsked.push(decodeURIComponent(path));
        return Promise.resolve(
          /ilike\.Biology/.test(decodeURIComponent(path))
            ? [{ id: 'Q420', names: { en: 'Biology', el: 'Βιολογία' } }]
            : /id=in\./.test(path)
              ? [{ id: 'Q420', en: 'Biology' }]
              : [],
        );
      }
      if (!installed) return Promise.reject(new SupabaseError(404, '{"code":"PGRST202","message":"Could not find the function"}'));
      if (path === '/rest/v1/rpc/noema_glossary_field_named') {
        const name = (o.body as { p_name: string }).p_name;
        fieldsAsked.push('named:' + name);
        return Promise.resolve(
          ['biology', 'life science'].includes(name.toLowerCase())
            ? [{ id: 'Q420', names: { en: 'Biology' }, aliases: ['Life Science'] }]
            : [],
        );
      }
      if (path === '/rest/v1/rpc/noema_glossary_contribute') {
        const b = o.body as { p_pack: string; p_rows: (ShareRow & { from: string | null })[]; p_keep: string[] };
        const out = b.p_rows.map(r => {
          let e = (r.qid && entries.find(x => x.qid === r.qid)) || entries.find(x => x.id === r.from || x.sense === r.sense);
          let status = 'known';
          if (!e) {
            e = {
              ...r,
              id: `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`,
              sense: r.qid ? 'q:' + r.qid : r.sense,
              provisional: !r.qid,
              uses: 0,
              updated_at: '',
              created_by: 'u1',
            } as unknown as Entry;
            entries.push(e);
            status = 'new';
          } else if (r.qid && !e.qid) {
            Object.assign(e, { qid: r.qid, provisional: false });
            status = 'linked';
          }
          const i = uses.findIndex(u => u.pack === b.p_pack && u.card === r.card_id);
          if (i >= 0) uses.splice(i, 1);
          uses.push({ pack: b.p_pack, card: r.card_id, entry: e.id });
          return { card_id: r.card_id, id: e.id, status };
        });
        for (let i = uses.length - 1; i >= 0; i--)
          if (uses[i]?.pack === b.p_pack && !b.p_keep.includes(uses[i]?.card ?? '')) uses.splice(i, 1);
        return Promise.resolve(out);
      }
      if (path === '/rest/v1/rpc/noema_glossary_find') {
        const b = o.body as { p_keys: string[]; p_limit: number };
        return Promise.resolve(
          entries
            .filter(e => e.keys.some(k => b.p_keys.includes(k)))
            .map(e => ({ ...e, uses: uses.filter(u => u.entry === e.id).length }))
            .slice(0, b.p_limit),
        );
      }
      return Promise.reject(new SupabaseError(404, 'not found ' + path));
    },
  } as unknown as Supabase;
  return { entries, uses, sb, fieldsAsked };
}

const txt = (r: { content: readonly { type: string }[] }): string => r.content.map(c => ('text' in c ? String(c.text) : '')).join('');

/** Wikidata as far as wbgetentities answers: Q7868 = cell, Q7102374 = origin recognition complex */
const WIKIDATA: Record<string, { labels: Record<string, { value: string }>; aliases?: Record<string, { value: string }[]> }> = {
  Q7868: { labels: { en: { value: 'cell' }, el: { value: 'κύτταρο' } } },
  Q7102374: { labels: { en: { value: 'origin recognition complex' } }, aliases: { en: [{ value: 'ORC' }] } },
};

function fakeCtx(installed = true, files: Record<string, unknown> = {}, wikidata: 'up' | 'down' = 'up') {
  const db = fakeDb(installed);
  const written: Record<string, string> = {};
  const removed: string[] = [];
  const fetchFn = ((url: string) => {
    if (wikidata === 'down') return Promise.reject(new Error('offline'));
    const ids = decodeURIComponent(/ids=([^&]+)/.exec(url)?.[1] ?? '').split('|');
    const entities = Object.fromEntries(ids.map(q => [q, WIKIDATA[q] ?? { missing: '' }]));
    return Promise.resolve(new Response(JSON.stringify({ entities }), { status: 200 }));
  }) as typeof fetch;
  const ctx = {
    uid: 'u1',
    env: { fetch: fetchFn },
    sb: db.sb,
    engine: { content: { shareRows, lookupKeys, matchItems, fieldIdOf, fieldNameOf, foldWord, cardHash } },
    glossary: new AppGlossary(db.sb),
    storage: {
      json: (p: string) => Promise.resolve(files[p] ?? null),
      list: (prefix: string) =>
        Promise.resolve(
          [...Object.keys(files), ...Object.keys(written)]
            .filter(p => p.startsWith(prefix) && !removed.includes(p))
            .map(p => ({ name: p.slice(prefix.length) })),
        ),
      writeJson: (p: string, body: string) => {
        written[p] = body;
        return Promise.resolve();
      },
      remove: (ps: string[]) => {
        removed.push(...ps);
        return Promise.resolve();
      },
      downloadUrl: (p: string) => Promise.resolve('https://storage.test/sign/' + p),
    },
  } as unknown as ToolContext;
  return { ctx, db, written, removed };
}

const card = (id: string, term: string, kind = 'term', more: Record<string, unknown> = {}) => ({
  id,
  kind,
  term,
  short: `What ${term} is, in one sentence that the drills test.`,
  explain: 'x',
  ...more,
});
const pack = (id: string, entries: unknown[], more: Partial<Pack> & { field?: string } = {}): Pack => {
  const { field, ...rest } = more;
  const p: Pack = {
    subject: { id, title: id, language: 'en', ...(field ? { field } : {}) },
    glossary: { entries },
    ontology: { root: 'bio', nodes: [{ id: 'bio', label: 'Biology' }], relations: [] },
    ...rest,
  };
  return p;
};

test("a saved pack's cards go into the app's glossary: its field found by name, its translations' words, its items checked", async () => {
  const { ctx, db } = fakeCtx(true, {
    'u1/packs/p2.tr.el.json': {
      glossary: {
        entries: [
          { id: 'orc', term: 'ORC', short: 'Ελληνικά' },
          { id: 'helicase', aliases: ['ελικάση'], wikidata: 'Q7868' },
        ],
      },
    },
  });
  const p2 = pack(
    'p2',
    [
      card('orc', 'ORC', 'acronym', { expansion: 'origin recognition complex', wikidata: 'Q7102374' }),
      card('helicase', 'helicase', 'term', { wikidata: 'Q7868' }),
      card('cell', 'cell'),
    ],
    { translations: { el: { file: true } } },
  );
  const line = await contributePack(ctx, 'p2', p2);
  assert.match(line, /3 card\(s\) into the app's glossary: 3 new, 0 known\./);
  assert.match(line, /helicase \(helicase\): Q7868 is “cell” \/ “κύτταρο”/, 'an item that names another idea is refused, with its labels');
  assert.ok(db.fieldsAsked.includes('named:Biology'), 'the field by the name of the ontology root');
  assert.deepEqual(
    db.entries.map(e => [e.card_id, e.qid, e.field]),
    [
      ['orc', 'Q7102374', 'Q420'],
      ['helicase', null, 'Q420'],
      ['cell', null, 'Q420'],
    ],
  );
  assert.ok(!db.entries[1]?.keys.some(k => k.startsWith('q:')), 'a refused item is no key either');
  assert.equal(db.entries[1]?.card['wikidata'], undefined, '…nor in the card the glossary keeps');
  assert.equal(db.entries[1]?.hash, cardHash(card('helicase', 'helicase')), "…whose hash is that card's");
  assert.match(JSON.stringify(p2.glossary), /"wikidata":"Q7868"/, 'the saved pack is not changed');
  const [e0, e1] = db.entries;
  assert.ok(e0 && e1);
  assert.equal(e1.i18n['en']?.['wikidata'], undefined, 'nor in its words in the pack’s language');
  assert.equal(e1.i18n['el']?.['wikidata'], undefined, 'nor in a translation');
  assert.ok(e1.keys.includes('w:ελικαση'), "a translation's alias finds it, without a term of its own");
  assert.deepEqual(db.entries[0]?.i18n['el'], { id: 'orc', term: 'ORC', short: 'Ελληνικά' }, "the translation file's words");
  assert.equal(e0.i18n['en']?.['term'], 'ORC', "and the card itself in the pack's language");
  // saved again without a card: its use goes; a provisional entry gets its item later (linked)
  const again = await contributePack(ctx, 'p2', pack('p2', [card('cell', 'cell', 'term', { wikidata: 'Q7868' })]));
  assert.match(again, /1 card\(s\) into the app's glossary: 0 new, 0 known, 1 linked/);
  assert.deepEqual(
    db.uses.map(u => u.card),
    ['cell'],
  );
  assert.equal(await contributePack(ctx, 'p2', pack('p2', [])), '');
  assert.deepEqual(db.uses, [], 'a pack without cards: its uses go too');
  const viaAlias = pack('p5', [card('x', 'xylem')]);
  viaAlias.ontology = { root: 'r', nodes: [{ id: 'r', label: 'life science' }], relations: [] };
  assert.match(await contributePack(ctx, 'p5', viaAlias), /1 new/, 'or by an alias, case aside');
});

test('Wikidata down: the cards go in by their word; a pack with no field leaves out the cards without an item', async () => {
  const { ctx, db } = fakeCtx(true, {}, 'down');
  const p = pack('p3', [card('orc', 'ORC', 'acronym', { expansion: 'origin recognition complex', wikidata: 'Q7102374' })], {
    ontology: { relations: [] },
  });
  const line = await contributePack(ctx, 'p3', { ...p, subject: { ...p.subject, title: 'Nothing known' } });
  assert.match(line, /Wikidata could not be reached: 1 card/);
  assert.match(line, /1 card\(s\) without a Wikidata item left out: the pack names no field/);
  assert.equal(db.entries.length, 0);
  const own = await contributePack(ctx, 'p4', pack('p4', [card('x', 'xylem')], { field: 'Q420' }));
  assert.match(own, /1 card\(s\) into the app's glossary: 1 new/, "the subject's own field");
});

test('a lookup: the item is THE match, a word brings every meaning (the likely one marked), the file is new each time', async () => {
  const { ctx, written, removed } = fakeCtx(true, { 'u1/packs/p1.json': pack('p1', [], { field: 'Q420' }) });
  await contributePack(
    ctx,
    'p2',
    pack('p2', [
      card('orc', 'ORC', 'acronym', { expansion: 'origin recognition complex', wikidata: 'Q7102374' }),
      card('cell', 'cell'),
      card('okazaki', 'Okazaki fragment'),
    ]),
  );
  await contributePack(ctx, 'p9', pack('p9', [card('cell', 'cell')], { field: 'Q2329' }));
  const r = await lookup(ctx, [{ term: 'ORC', qid: 'Q7102374' }, 'cell', 'Okazaki fragments', 'telomere'], 'Q420');
  const by = Object.fromEntries(r.answers.map(a => [a.term, a]));
  assert.ok(by['ORC']?.match && !by['ORC'].likely, 'the item: the match');
  assert.equal(by['cell']?.meanings.length, 2, 'every meaning of the word');
  assert.equal(r.meanings.get(by['cell'].likely ?? '')?.field, 'Q420', 'the likely one is in the pack’s field');
  assert.ok(by['Okazaki fragments']?.likely, 'the plural finds it');
  assert.deepEqual(by['telomere']?.meanings, []);
  const out = await tool.handler(
    { items: [{ term: 'ORC', qid: 'Q7102374' }, { term: 'cell' }, { term: 'telomere' }], subject_id: 'p1' },
    ctx,
  );
  const t = txt(out);
  assert.ok(!out.isError && /2 of 3 term\(s\)/.test(t) && /ORC = Q7102374 ✓/.test(t) && /cell — likely [0-9a-f]{8}/.test(t), t);
  assert.ok(/\[Biology\]/.test(t) && /Field: Q420 \(subject\.field\)/.test(t), t);
  assert.ok(
    t.includes('glossary_shared.py work/p1 --write') &&
      /curl -sS -o work\/p1\/glossary\.lookup\.json "https:\/\/storage\.test\/sign\/u1\/glossary\/lookup-\d+-[0-9a-z]+\.json"/.test(t),
    t,
  );
  const path = Object.keys(written).find(p => p.startsWith('u1/glossary/lookup-')) ?? '';
  const file = JSON.parse(written[path] ?? '{}') as { format: string; v: number; entries: GlossaryEntryRow[] };
  assert.equal(file.format, 'noema-glossary-lookup');
  assert.equal(file.v, 2);
  assert.ok(file.entries.some(e => e.hash === cardHash(card('cell', 'cell'))));
  assert.notEqual(lookupPath('u1', 1, 0.5), lookupPath('u1', 1, 0.25), 'two lookups at once: two files');
  for (let i = 0; i < KEEP_LOOKUPS + 3; i++) written[`u1/glossary/lookup-${String(1000 + i)}-a.json`] = '{}';
  await pruneLookups(ctx);
  assert.equal(removed.length >= 3 && removed.every(p => /lookup-100[0-3]-a\.json$|lookup-\d+-[0-9a-z]+\.json$/.test(p)), true);
  assert.ok(removed.includes('u1/glossary/lookup-1000-a.json') && !removed.includes(path), 'the oldest go, the newest stay');
  assert.match(txt(await tool.handler({ items: [{ term: 'telomere' }], subject_id: 'p1' }, ctx)), /None of the 1 term\(s\)/);
  // a cut result: nothing is likely, and the terms without a line are not called missing
  const real = ctx.glossary.find.bind(ctx.glossary);
  ctx.glossary.find = async keys => ({ ...(await real(keys)), truncated: true });
  const cut = await lookup(ctx, ['cell'], 'Q420');
  assert.equal(cut.answers[0]?.likely, null);
  const ct = txt(await tool.handler({ items: [{ term: 'cell' }, { term: 'telomere' }], subject_id: 'p1' }, ctx));
  assert.ok(/look the other 1 term\(s\) up again in smaller batches/.test(ct) && !/Write the cards of the/.test(ct), ct);
  assert.ok((await tool.handler({ items: [] }, ctx)).isError);
});

test('a backfill goes through the saved packs in order, from a cursor (not translations, not folders)', async () => {
  const { ctx, db } = fakeCtx(true, {
    'u1/packs/a.json': pack('a', [card('x', 'xylem')]),
    'u1/packs/b.json': pack('b', [card('y', 'phloem')]),
    'u1/packs/b.tr.el.json': { glossary: { entries: [] } },
    'u1/packs/junk.json': { nope: true },
  });
  const r = await backfill(ctx, '', 0);
  assert.deepEqual(r, { done: ['a'], next: 'a', notes: [] }, 'one pack at least, then the budget is spent');
  const r2 = await backfill(ctx, r.next);
  assert.deepEqual(r2, { done: ['b'], next: '', notes: ['junk: not a pack file'] });
  assert.deepEqual([...new Set(db.uses.map(x => x.pack))].sort(), ['a', 'b']);
  const t = txt(await tool.handler({ action: 'backfill', cursor: 'a' }, ctx));
  assert.match(t, /Done: every saved pack is in/);
});

test('a database without §21: the upload goes on, the lookup says how to install it', async () => {
  const { ctx } = fakeCtx(false);
  assert.match(await contributePack(ctx, 'p2', pack('p2', [card('orc', 'ORC', 'acronym')])), /Not in the app's glossary: .*§21/);
  const out = await tool.handler({ items: [{ term: 'ORC' }], subject_id: 'p1' }, ctx);
  assert.ok(out.isError && /not installed on this database yet/.test(txt(out)));
});
