/// <reference types="node" />
/**
 * An operation of the API names a person as its audience only if a person's token can call it: its scopes are among the
 * ones a person's token carries (PERSON_SCOPES). Otherwise the docs and the SDK promise people what the API refuses
 * them (phase-3 review S1-21: pedagogy.import_release listed admin).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultRegistry } from '../contracts/operations/index.ts';
import { PERSON_SCOPES } from '../contracts/scopes.ts';

const covers = (scope: string): boolean => PERSON_SCOPES.some(p => p === scope || (p.endsWith(':*') && scope.startsWith(p.slice(0, -1))));
const PEOPLE: readonly string[] = ['learner', 'teacher', 'admin', 'guardian'];

test('a server operation names people as its audience only when a person’s token may call it', () => {
  const wrong = defaultRegistry()
    .list()
    .filter(d => d.runs === 'server')
    .filter(d => d.authorization.scopes.required.some(s => !covers(s)))
    .filter(d => d.audiences.some(a => PEOPLE.includes(a)))
    .map(d => d.name);
  assert.deepEqual(wrong, []);
});
