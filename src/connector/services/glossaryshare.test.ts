/* 📇 Glossary cards shared across packs on the connector's side: a saved pack is indexed (and re-indexed: cards it dropped
   go), a lookup finds the other packs' cards by their keys and writes the file the sandbox downloads, a backfill indexes the
   packs saved before, and a database without the table (§21 not run) only says so. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cardHash, lookupKeys, shareRows } from '../../features/content/domain/glossary_share.ts';
import type { Pack } from '../engine/api.ts';
import type { ToolContext } from '../tool.ts';
import { tool } from '../tools/glossary_lookup.ts';
import { backfill, indexPack, lookup, lookupPath } from './glossaryshare.ts';
import { GlossaryCards, type GlossaryCardRow } from './rows.ts';
import { SupabaseError, type Supabase } from './supabase.ts';

/** PostgREST over one table, as far as GlossaryCards asks: upsert, DELETE with not.in, GET with ov / neq / order / limit */
function fakeDb(installed = true) {
  const rows: (GlossaryCardRow & { user_id: string })[] = [];
  let clock = 0;
  const arr = (v: string): string[] => [...v.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map(m => (m[1] ?? '').replace(/\\(.)/g, '$1'));
  const sb = {
    request: (path: string, o: { method?: string; body?: unknown } = {}): Promise<unknown> => {
      if (!installed) return Promise.reject(new SupabaseError(404, '{"code":"PGRST205","message":"Could not find the table"}'));
      const u = new URL('http://x' + path);
      const q = (k: string): string => u.searchParams.get(k) ?? '';
      if (o.method === 'POST') {
        for (const r of o.body as (GlossaryCardRow & { user_id: string })[]) {
          const i = rows.findIndex(x => x.pack_id === r.pack_id && x.card_id === r.card_id);
          const row = { ...r, updated_at: new Date(Date.UTC(2026, 11, 18, 0, 0, ++clock)).toISOString() };
          if (i >= 0) rows[i] = row;
          else rows.push(row);
        }
        return Promise.resolve(null);
      }
      if (o.method === 'DELETE') {
        const pack = q('pack_id').replace(/^eq\./, '');
        const keep = q('card_id')
          .replace(/^not\.in\.\(|\)$/g, '')
          .split(',');
        for (let i = rows.length - 1; i >= 0; i--)
          if (rows[i]?.pack_id === pack && (!q('card_id') || !keep.includes(rows[i]?.card_id ?? ''))) rows.splice(i, 1);
        return Promise.resolve(null);
      }
      let out = [...rows];
      if (q('keys')) {
        const want = arr(q('keys').replace(/^ov\./, ''));
        out = out.filter(r => r.keys.some(k => want.includes(k)));
      }
      if (q('pack_id').startsWith('neq.')) out = out.filter(r => r.pack_id !== q('pack_id').slice(4));
      if (q('order') === 'updated_at.desc') out.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
      return Promise.resolve(out.slice(0, Number(q('limit') || 1000)));
    },
  } as unknown as Supabase;
  return { rows, sb };
}

const txt = (r: { content: readonly { type: string }[] }): string => r.content.map(c => ('text' in c ? String(c.text) : '')).join('');

function fakeCtx(installed = true, files: Record<string, unknown> = {}) {
  const db = fakeDb(installed);
  const written: Record<string, string> = {};
  const ctx = {
    uid: 'u1',
    engine: { content: { shareRows, lookupKeys } },
    glossaryCards: new GlossaryCards(db.sb, 'u1'),
    storage: {
      json: (p: string) => Promise.resolve(files[p] ?? null),
      list: (prefix: string) =>
        Promise.resolve(
          Object.keys(files)
            .filter(p => p.startsWith(prefix))
            .map(p => ({ name: p.slice(prefix.length) })),
        ),
      writeJson: (p: string, body: string) => {
        written[p] = body;
        return Promise.resolve();
      },
      downloadUrl: (p: string) => Promise.resolve('https://storage.test/sign/' + p),
    },
  } as unknown as ToolContext;
  return { ctx, db, written };
}

const card = (id: string, term: string, kind = 'term', more: Record<string, unknown> = {}) => ({
  id,
  kind,
  term,
  short: `What ${term} is, in one sentence that the drills test.`,
  explain: 'x',
  ...more,
});
const pack = (id: string, entries: unknown[], translations?: Pack['translations']): Pack => ({
  subject: { id, title: id, language: 'en' },
  glossary: { entries },
  ontology: { relations: [] },
  ...(translations ? { translations } : {}),
});

test('a saved pack is indexed, and indexed again without the cards it dropped', async () => {
  const { ctx, db } = fakeCtx(true, {
    'u1/packs/p2.tr.el.json': { glossary: { entries: [{ id: 'orc', term: 'ORC', short: 'Ελληνικά' }] } },
  });
  const p2 = pack('p2', [card('orc', 'ORC', 'acronym', { expansion: 'origin recognition complex' }), card('helicase', 'helicase')], {
    el: { file: true },
  });
  assert.match(await indexPack(ctx, 'p2', p2), /2 glossary card\(s\) indexed/);
  assert.deepEqual(
    db.rows.map(r => r.card_id),
    ['orc', 'helicase'],
  );
  assert.deepEqual(db.rows[0]?.i18n, { el: { id: 'orc', term: 'ORC', short: 'Ελληνικά' } }, "the translation file's words");
  await indexPack(ctx, 'p2', pack('p2', [card('orc', 'ORC', 'acronym')]));
  assert.deepEqual(
    db.rows.map(r => r.card_id),
    ['orc'],
    'the card the pack dropped is gone',
  );
});

test("a lookup finds the other packs' cards by term, alias, expansion or plural — never the pack's own", async () => {
  const { ctx, written } = fakeCtx();
  await indexPack(
    ctx,
    'p2',
    pack('p2', [card('orc', 'ORC', 'acronym', { expansion: 'origin recognition complex' }), card('okazaki', 'Okazaki fragment')]),
  );
  await indexPack(ctx, 'p1', pack('p1', [card('orc', 'ORC', 'acronym')]));
  const r = await lookup(ctx, ['origin recognition complex', 'Okazaki fragments', 'ORC', 'telomere'], 'p1');
  assert.deepEqual(r.matches.map(m => `${m.term}→${m.pack}/${m.card}`).sort(), [
    'ORC→p2/orc',
    'Okazaki fragments→p2/okazaki',
    'origin recognition complex→p2/orc',
  ]);
  assert.deepEqual(r.missing, ['telomere']);
  // the tool: a line per term, the download of every match whole, the script to copy them
  const out = await tool.handler({ terms: ['ORC', 'telomere'], subject_id: 'p1' }, ctx);
  const t = txt(out);
  assert.ok(!out.isError && /1 of 2 term\(s\)/.test(t) && /ORC: p2\/orc “ORC” \(acronym\)/.test(t), t);
  assert.ok(
    t.includes('curl -sS -o work/p1/glossary.lookup.json "https://storage.test/sign/u1/glossary/lookup.json"') &&
      t.includes('glossary_shared.py work/p1 --write'),
  );
  const file = JSON.parse(written[lookupPath('u1')] ?? '{}') as { format: string; cards: GlossaryCardRow[] };
  assert.equal(file.format, 'noema-glossary-lookup');
  assert.equal(file.cards[0]?.hash, cardHash(card('orc', 'ORC', 'acronym', { expansion: 'origin recognition complex' })));
  const none = await tool.handler({ terms: ['telomere'], subject_id: 'p1' }, ctx);
  assert.match(txt(none), /None of the 1 term\(s\)/);
  assert.ok((await tool.handler({ terms: [] }, ctx)).isError);
});

test('a backfill indexes the saved packs the index lacks (not translations, not folders)', async () => {
  const { ctx, db } = fakeCtx(true, {
    'u1/packs/a.json': pack('a', [card('x', 'xylem')]),
    'u1/packs/b.json': pack('b', [card('y', 'phloem')]),
    'u1/packs/b.tr.el.json': { glossary: { entries: [] } },
    'u1/packs/junk.json': { nope: true },
  });
  await indexPack(ctx, 'a', pack('a', [card('x', 'xylem')]));
  const r = await backfill(ctx, false);
  assert.deepEqual(r.done, ['b']);
  assert.deepEqual(r.notes, ['junk: not a pack file']);
  assert.deepEqual([...new Set(db.rows.map(x => x.pack_id))].sort(), ['a', 'b']);
  assert.deepEqual((await backfill(ctx, true)).done, ['a', 'b'], 'all: every pack again');
});

test('a database without the table: the upload goes on, the lookup says how to install it', async () => {
  const { ctx } = fakeCtx(false);
  assert.match(await indexPack(ctx, 'p2', pack('p2', [card('orc', 'ORC', 'acronym')])), /Not indexed: .*§21/);
  const out = await tool.handler({ terms: ['ORC'], subject_id: 'p1' }, ctx);
  assert.ok(out.isError && /not installed on this database yet/.test(txt(out)));
});
