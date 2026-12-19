/* The app's glossary: the keys, the hash, the rows of a pack, the senses, how a lookup answers (docs/GLOSSARY.md "The app's glossary"). */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  cardHash,
  cardKeys,
  fieldIdOf,
  fieldNameOf,
  fitOf,
  lookupKeys,
  matchItems,
  placeOf,
  senseOf,
  shareRows,
  sharedOf,
  wordKeys,
} from './glossary_share.ts';
import { checkGlossary } from './glossary.ts';

const orc = {
  id: 'orc',
  kind: 'acronym',
  term: 'ORC',
  expansion: 'Origin Recognition Complex',
  aliases: ['ORC complex'],
  short: 'The six-protein complex that marks replication origins.',
  explain: 'x',
};

test('the keys: acronyms and short words exact, the rest folded, the plural s as a second key', () => {
  assert.deepEqual(wordKeys('ORC'), ['x:ORC']);
  assert.deepEqual(wordKeys('K'), ['x:K']);
  assert.deepEqual(wordKeys('Okazaki fragments'), ['w:okazaki fragments', 'w:okazaki fragment']);
  assert.deepEqual(wordKeys('Ελικάση'), ['w:ελικαση']);
  assert.deepEqual(wordKeys('process'), ['w:process'], 'ss is not a plural');
  assert.deepEqual(wordKeys('DNA–polymerase'), ['w:dna polymerase']);
  assert.deepEqual(cardKeys(orc as never), ['x:ORC', 'w:orc complex', 'w:origin recognition complex']);
  // a lookup computes the same keys: the acronym, its expansion, a plural all find the card
  const { keys, of } = lookupKeys([
    'ORC',
    'origin recognition complex',
    'Okazaki fragment',
    'mRNA',
    'm/s',
    7,
    { term: 'cell', qid: 'Q7868' },
  ]);
  assert.ok(keys.includes('x:ORC') && keys.includes('w:origin recognition complex') && keys.includes('w:okazaki fragment'));
  assert.deepEqual(
    of['x:ORC']?.map(i => i.term),
    ['ORC'],
  );
  assert.ok(keys.includes('x:mRNA') && keys.includes('x:m/s'), 'every word is also tried exactly as written (mRNA, m/s)');
  assert.ok(keys.includes('q:Q7868') && keys.includes('w:cell'), 'an item and its word');
  // two spellings of one word: both keep their matches
  const two = lookupKeys(['Cell', 'cell']);
  assert.deepEqual(
    two.of['w:cell']?.map(i => i.term),
    ['Cell', 'cell'],
  );
});

test('the hash: the words and drills, never the id, the link or the order of the keys', () => {
  const h = cardHash(orc);
  assert.match(h, /^[0-9a-z]{14}$/);
  assert.equal(cardHash({ ...orc, id: 'other', shared: { pack: 'p', card: 'c', hash: 'h' } }), h);
  assert.equal(cardHash(Object.fromEntries(Object.entries(orc).reverse())), h);
  assert.notEqual(cardHash({ ...orc, short: orc.short + ' More.' }), h);
});

test("a pack's rows: own cards with their translations' words, their place in the map and their link", () => {
  const pack = {
    subject: { id: 'p1', language: 'en-GB', field: 'Q420' },
    glossary: {
      entries: [
        orc,
        { id: 'mcm', kind: 'acronym', term: 'MCM', short: 's', explain: 'e', shared: { id: 'e-mcm', hash: 'abc123' }, wikidata: 'Q900' },
        { id: 'derived', kind: 'term', term: 'thing', derived: true, short: '', explain: '' },
        { id: 'orc', kind: 'term', term: 'twice' },
        { id: 'bad', kind: 'nope', term: 'x' },
      ],
    },
    ontology: {
      nodes: [{ id: 'complex', label: 'Protein complex', def: 'a group of proteins that work as one unit together' }],
      relations: [
        { from: 'orc', rel: 'is_a', to: 'complex' },
        { from: 'orc', rel: 'binds', to: 'origin' },
        { from: 'cdc6', rel: 'binds', to: 'orc' },
      ],
    },
    translations: {
      el: {
        glossary: {
          entries: [
            { id: 'orc', term: 'ORC', short: 'Το σύμπλοκο…' },
            { id: 'mcm', term: 'ΜΣΜ' },
          ],
        },
      },
    },
  };
  const rows = shareRows(pack);
  assert.deepEqual(
    rows.map(r => r.card_id),
    ['orc', 'mcm'],
    'derived cards, a repeated id and a wrong kind are left out',
  );
  const [r0, r1] = rows;
  assert.ok(r0 && r1);
  assert.equal(r0.lang, 'en');
  assert.deepEqual(Object.keys(r0.i18n), ['el', 'en'], "the translations' words and the card itself, in the pack's language");
  assert.ok(r1.keys.includes('x:ΜΣΜ'), "a translation's words find the card too");
  assert.deepEqual(r0.onto.up, [
    { rel: 'is_a', to: 'complex', label: 'Protein complex', def: 'a group of proteins that work as one unit together' },
  ]);
  assert.deepEqual(r0.onto.links, [
    { rel: 'binds', to: 'origin', out: true },
    { rel: 'binds', to: 'cdc6', out: false },
  ]);
  assert.equal(r0.from, null);
  assert.equal(r1.from, 'e-mcm');
  assert.equal(r0.sense, 'a:ORC|origin recognition complex');
  assert.equal(r0.field, 'Q420');
  assert.equal(r1.qid, 'Q900');
  assert.ok(r1.keys.includes('q:Q900'));
  assert.equal(r1.sense, 'a:MCM|?', 'the text sense stays beside the item');
  assert.deepEqual(sharedOf(pack.glossary.entries[1]), { id: 'e-mcm', hash: 'abc123' });
  assert.equal(shareRows(pack, 'Q413')[0]?.field, 'Q413', 'the field the connector resolved');
  assert.equal(shareRows(pack, 'Physics')[0]?.field, 'Q420', 'never free text');
  assert.equal(sharedOf(orc), null);
  assert.deepEqual(placeOf(undefined, 'x'), { up: [], links: [] });
});

test('senses and fields: one entry per meaning, the field an id of the vault', () => {
  assert.notEqual(
    senseOf('acronym', 'ORC', 'origin recognition complex', 'Q420'),
    senseOf('acronym', 'ORC', 'Optimal Reactive Control', 'Q420'),
  );
  assert.equal(senseOf('term', 'Cell', null, 'Q420'), 't:cell|Q420');
  assert.equal(senseOf('symbol', 'P', 'power', 'Q413'), 's:P|power|Q413');
  assert.equal(fieldIdOf({ subject: { field: 'Q420' } }), 'Q420');
  assert.equal(fieldIdOf({ subject: { field: 'Biology' } }), '');
  assert.equal(fieldNameOf({ ontology: { root: 'r', nodes: [{ id: 'r', label: 'Molecular biology' }] } }), 'Molecular biology');
});

test('how a lookup answers: the item first, else every meaning, the one in the field marked likely', () => {
  const e = (id: string, field: string, more: Record<string, unknown> = {}) => ({
    id,
    kind: 'term',
    expansion: null,
    field,
    qid: null,
    keys: ['w:cell'],
    ...more,
  });
  const look = lookupKeys([{ term: 'cell' }, { term: 'cell', qid: 'Q7868' }, { term: 'ORC', expansion: 'origin recognition complex' }]);
  const found = [
    e('bio', 'Q420', { qid: 'Q7868', keys: ['w:cell', 'q:Q7868'] }),
    e('chem', 'Q2329'),
    e('orc1', 'Q420', { kind: 'acronym', expansion: 'Origin Recognition Complex', keys: ['x:ORC'] }),
    e('orc2', 'Q420', { kind: 'acronym', expansion: 'Optimal Reactive Control', keys: ['x:ORC'] }),
  ];
  const [plain, withQ, orc] = matchItems(found, look, 'Q420');
  assert.ok(withQ && orc);
  assert.deepEqual(plain, { item: { term: 'cell' }, match: null, meanings: ['bio', 'chem'], likely: 'bio' });
  assert.equal(withQ.match, 'bio');
  assert.equal(withQ.likely, null, 'a match needs no likely');
  assert.deepEqual(orc.meanings, ['orc1', 'orc2']);
  assert.equal(orc.likely, 'orc1', 'an acronym sent with its expansion: that meaning');
  assert.equal(matchItems(found, lookupKeys(['ORC']), 'Q420')[0]?.likely, null, 'two meanings in one field: the agent picks');
  assert.equal(
    fitOf({ kind: 'term', expansion: null, field: 'Q420', qid: 'Q1' }, { term: 'x', qid: 'Q2' }, 'Q420'),
    'other',
    'another item',
  );
  assert.equal(matchItems(found, lookupKeys(['cell']), '')[0]?.likely, null, 'no field known: nothing is likely');
});

test('the glossary check holds a link whole: an entry id, a hash', () => {
  const card = (shared: unknown) => ({ ...orc, shared });
  const msgs = (shared: unknown) =>
    checkGlossary({ subject: { id: 'p1' }, chapters: [], glossary: { entries: [card(shared)] } })
      .map(i => i.msg)
      .filter(m => m.includes('shared is the link'));
  const id = '0e5c1c55-0000-4000-8000-000000000001';
  assert.equal(msgs({ id, hash: 'abc123' }).length, 0);
  assert.equal(msgs({ id }).length, 1, 'no hash');
  assert.equal(msgs({ id: 'p2/orc', hash: 'abc123' }).length, 1, 'not an entry id');
  assert.equal(msgs({ id, hash: 'abc' }).length, 1, 'a hash too short');
  assert.equal(msgs('p2/orc').length, 1, 'not an object');
});
