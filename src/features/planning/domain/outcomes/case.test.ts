/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parentsOf, readCasePackage, versionOf } from './case.ts';

/** the i-th of a list, there */
function at<X>(xs: readonly X[], i: number): X {
  const x = xs[i];
  assert.ok(x !== undefined);
  return x;
}
const T = '2025-01-24T10:00:00+00:00';
const link = (id: string) => ({ title: id, identifier: id, uri: `https://example.org/uri/${id}` });
const samplePackage = () => ({
  CFDocument: {
    identifier: 'doc-1',
    uri: 'https://example.org/uri/doc-1',
    creator: 'Ministry',
    title: 'Physics standards',
    lastChangeDateTime: T,
    version: '2025',
  },
  CFItems: [
    {
      identifier: 'it-1',
      uri: 'u',
      fullStatement: 'Forces and motion',
      humanCodingScheme: 'PHY.1',
      CFDocumentURI: link('doc-1'),
      lastChangeDateTime: T,
      language: 'en-GB',
    },
    {
      identifier: 'it-2',
      uri: 'u',
      fullStatement: 'Applies Newton’s second law',
      humanCodingScheme: 'PHY.1.a',
      CFDocumentURI: link('doc-1'),
      lastChangeDateTime: T,
    },
  ],
  CFAssociations: [
    {
      identifier: 'as-1',
      uri: 'u',
      associationType: 'isChildOf',
      originNodeURI: link('it-1'),
      destinationNodeURI: link('doc-1'),
      lastChangeDateTime: T,
    },
    {
      identifier: 'as-2',
      uri: 'u',
      associationType: 'isChildOf',
      originNodeURI: link('it-2'),
      destinationNodeURI: link('it-1'),
      lastChangeDateTime: T,
    },
  ],
});

test('a CFPackage becomes a framework: its title and version, an outcome per CFItem, its human codes', () => {
  const r = readCasePackage(samplePackage());
  assert.ok(r.ok);
  assert.equal(r.value.framework.name, 'Physics standards');
  assert.equal(r.value.framework.version, '2025');
  assert.deepEqual(
    r.value.framework.outcomes.map(o => [o.code, o.lang ?? null]),
    [
      ['PHY.1', 'en'],
      ['PHY.1.a', null],
    ],
  );
  assert.deepEqual(
    [...parentsOf(r.value)],
    [
      ['it-1', 'doc-1'],
      ['it-2', 'it-1'],
    ],
  );
});

test('the same package hashes the same; a changed association changes the hash', () => {
  const a = readCasePackage(samplePackage());
  const p = samplePackage();
  at(p.CFAssociations, 1).associationType = 'isPartOf';
  const b = readCasePackage(p);
  assert.ok(a.ok && b.ok);
  const again = readCasePackage(samplePackage());
  assert.ok(again.ok);
  assert.equal(a.value.hash, again.value.hash);
  assert.notEqual(a.value.hash, b.value.hash);
});

test('a bad package says where: no items, an identifier twice, a link without its identifier', () => {
  const none = readCasePackage({ ...samplePackage(), CFItems: [] });
  assert.equal(!none.ok && none.path, '/CFItems');
  const p = samplePackage();
  at(p.CFItems, 1).identifier = 'it-1';
  const twice = readCasePackage(p);
  assert.equal(!twice.ok && twice.path, '/CFItems/1/identifier');
  const q = samplePackage() as unknown as { CFAssociations: { originNodeURI: unknown }[] };
  at(q.CFAssociations, 0).originNodeURI = { title: 'x' };
  const bad = readCasePackage(q);
  assert.equal(!bad.ok && bad.path, '/CFAssociations/0/originNodeURI/identifier');
  assert.equal(readCasePackage('nope').ok, false);
});

test('codes: a human code used twice or not ours falls back to the identifier, else a hash', () => {
  const p = samplePackage();
  at(p.CFItems, 1).humanCodingScheme = 'PHY.1';
  const r = readCasePackage(p);
  assert.ok(r.ok);
  assert.deepEqual(
    r.value.items.map(i => i.code),
    ['it-1', 'it-2'],
  );
  const q = samplePackage();
  at(q.CFItems, 0).identifier = 'c9f5d4a2-6a39-11e7-9a6d-0242ac150004 with spaces';
  at(q.CFItems, 0).humanCodingScheme = 'has spaces too';
  const s = readCasePackage(q);
  assert.ok(s.ok);
  assert.match(at(s.value.items, 0).code, /^case-[0-9a-f]{24}$/);
});

test('the version: the document’s own, made one of ours, else the day it last changed', () => {
  assert.equal(versionOf('v1.2', T), 'v1.2');
  assert.equal(versionOf('Edition 3 (2024)', T).length > 0, true);
  assert.equal(versionOf(null, T), '2025-01-24');
});
