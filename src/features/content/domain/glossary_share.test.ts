/* Glossary cards shared across packs: the keys, the hash, the rows of a pack (docs/GLOSSARY.md "Shared cards across packs"). */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cardHash, cardKeys, lookupKeys, placeOf, shareRows, sharedOf, wordKeys } from './glossary_share.ts';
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
  const { keys, of } = lookupKeys(['ORC', 'origin recognition complex', 'Okazaki fragment', 'orc', 7]);
  assert.ok(keys.includes('x:ORC') && keys.includes('w:origin recognition complex') && keys.includes('w:okazaki fragment'));
  assert.equal(of['x:ORC'], 'ORC');
  assert.ok(!keys.includes('x:orc'), 'the lower-case word is not the acronym: "orc" is looked up folded');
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
    subject: { id: 'p1', language: 'en-GB' },
    glossary: {
      entries: [
        orc,
        { id: 'mcm', kind: 'acronym', term: 'MCM', short: 's', explain: 'e', shared: { pack: 'p2', card: 'mcm', hash: 'abc123' } },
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
    translations: { el: { glossary: { entries: [{ id: 'orc', term: 'ORC', short: 'Το σύμπλοκο…' }] } } },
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
  assert.deepEqual(Object.keys(r0.i18n), ['el']);
  assert.deepEqual(r0.onto.up, [
    { rel: 'is_a', to: 'complex', label: 'Protein complex', def: 'a group of proteins that work as one unit together' },
  ]);
  assert.deepEqual(r0.onto.links, [
    { rel: 'binds', to: 'origin', out: true },
    { rel: 'binds', to: 'cdc6', out: false },
  ]);
  assert.equal(r0.from_pack, null);
  assert.equal(r1.from_pack, 'p2');
  assert.equal(r1.from_card, 'mcm');
  assert.deepEqual(sharedOf(pack.glossary.entries[1]), { pack: 'p2', card: 'mcm', hash: 'abc123' });
  assert.equal(sharedOf(orc), null);
  assert.deepEqual(placeOf(undefined, 'x'), { up: [], links: [] });
});

test('the glossary check holds a link whole: another pack, a card, a hash', () => {
  const card = (shared: unknown) => ({ ...orc, shared });
  const msgs = (shared: unknown) =>
    checkGlossary({ subject: { id: 'p1' }, chapters: [], glossary: { entries: [card(shared)] } })
      .map(i => i.msg)
      .filter(m => m.includes('shared is the link'));
  assert.equal(msgs({ pack: 'p2', card: 'orc', hash: 'abc123' }).length, 0);
  assert.equal(msgs({ pack: 'p2', card: 'orc' }).length, 1, 'no hash');
  assert.equal(msgs({ pack: 'p1', card: 'orc', hash: 'abc123' }).length, 1, 'a link to the pack itself');
  assert.equal(msgs('p2/orc').length, 1, 'not an object');
});
