import { test } from 'node:test';
import assert from 'node:assert/strict';
import { afterEdit, stepTo } from './reports.ts';

test('reports: draft → in review → approved; returned to draft; a sent one never moves', () => {
  assert.equal(stepTo('draft', 'submit'), 'in_review');
  assert.equal(stepTo('in_review', 'submit'), null);
  assert.equal(stepTo('draft', 'approve'), 'approved');
  assert.equal(stepTo('in_review', 'approve'), 'approved');
  assert.equal(stepTo('approved', 'approve'), null);
  assert.equal(stepTo('in_review', 'return'), 'draft');
  assert.equal(stepTo('approved', 'return'), 'draft');
  assert.equal(stepTo('draft', 'return'), null);
  for (const s of ['submit', 'approve', 'return'] as const) assert.equal(stepTo('sent', s), null);
});

test('reports: an edit returns an approved report to draft and never touches a sent one', () => {
  assert.equal(afterEdit('draft'), 'draft');
  assert.equal(afterEdit('in_review'), 'in_review');
  assert.equal(afterEdit('approved'), 'draft');
  assert.equal(afterEdit('sent'), null);
});
