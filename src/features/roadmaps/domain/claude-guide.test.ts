import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  budgetOf,
  linksOf,
  newSubjectId,
  nextBudget,
  raisedBudget,
  returnHost,
  richParts,
  shortTitle,
  slotMarks,
  startProblem,
  subjectIdOf,
  tokensOf,
  unfinishedJobs,
} from './claude-guide.ts';

test('a subject id from its title: Greek in Latin letters, accents dropped, a dated id when nothing is left', () => {
  assert.equal(subjectIdOf('Καρδιά και αγγεία', 0), 'kardia-kai-aggeia');
  assert.equal(subjectIdOf('Ψυχολογία', 0), 'psychologia');
  assert.equal(subjectIdOf('Café Über-Physik!', 0), 'cafe-uber-physik');
  assert.equal(subjectIdOf('心臓', 36 * 36), 'subject-100');
  assert.equal(
    newSubjectId('Heart', id => id === 'heart', 0),
    'heart-mine',
  );
  assert.equal(
    newSubjectId('Heart', () => false, 0),
    'heart',
  );
});

test('the form: links one per line (http only), the limit at least 1, what keeps way A from starting in order', () => {
  assert.deepEqual(linksOf(' https://a.org/x \nnot a link\nhttp://b.org\n\nftp://c.org'), ['https://a.org/x', 'http://b.org']);
  assert.equal(budgetOf(''), 15);
  assert.equal(budgetOf('abc', 9), 9);
  assert.equal(budgetOf('0.2'), 1);
  assert.equal(budgetOf('7'), 7);
  assert.equal(startProblem({ keyOk: false, files: 0, links: '', title: '' }), 'needKey');
  assert.equal(startProblem({ keyOk: true, files: 0, links: '  ', title: 'x' }), 'needFiles');
  assert.equal(startProblem({ keyOk: true, files: 0, links: 'https://a.org', title: ' ' }), 'needTitle');
  assert.equal(startProblem({ keyOk: true, files: 2, links: '', title: 'Heart' }), null);
});

test('a job: its tokens, the jobs to resume, a raised limit', () => {
  assert.equal(tokensOf({ input: 1000, output: 500, cacheRead: 200, cacheWrite: 300, searches: 4 }), 2000);
  assert.equal(tokensOf({}), 0);
  const jobs = [
    { id: 'a', status: 'done' },
    { id: 'b', status: 'paused' },
    { id: 'c', status: 'running', kind: 'node' },
    { id: 'd', status: 'question', kind: 'subject' },
  ];
  assert.deepEqual(
    unfinishedJobs(jobs).map(j => j.id),
    ['b', 'd'],
  );
  assert.equal(nextBudget(5), 8);
  assert.equal(raisedBudget(5, '3'), 6, 'never less than the old limit + 1');
  assert.equal(raisedBudget(5, '20'), 20);
  assert.equal(raisedBudget(5, ''), 6);
});

test('the consent names the site it goes back to', () => {
  assert.equal(returnHost({ redirect_uri: 'https://claude.ai/api/mcp/auth_callback' }), 'claude.ai');
  assert.equal(returnHost({ redirect_url: 'https://x.test:8443/cb' }), 'x.test:8443');
  assert.equal(returnHost({}), '');
  assert.equal(returnHost(null), '');
});

test('a message with elements inside it: slots, <b> <code>, no empty pieces', () => {
  const marks = slotMarks(['link', 'btn']);
  const msg = `Open ${marks['link'] ?? ''} and press <b>Create</b>, then ${marks['btn'] ?? ''}`;
  assert.deepEqual(richParts(msg, ['link', 'btn']), [
    { kind: 'text', text: 'Open ' },
    { kind: 'slot', name: 'link' },
    { kind: 'text', text: ' and press ' },
    { kind: 'tag', tag: 'b', text: 'Create' },
    { kind: 'text', text: ', then ' },
    { kind: 'slot', name: 'btn' },
  ]);
  assert.deepEqual(richParts('<code>x</code>', []), [{ kind: 'tag', tag: 'code', text: 'x' }]);
  assert.deepEqual(richParts('plain', []), [{ kind: 'text', text: 'plain' }]);
});

test('a short title for the crumbs', () => {
  assert.equal(shortTitle('Biology'), 'Biology');
  assert.equal(shortTitle('Molecular biology: genes, proteins and cells'), 'Molecular biology');
  assert.equal(shortTitle('A'.repeat(40)), 'A'.repeat(28));
  assert.equal(shortTitle(': a very long title without a first part here'), ': a very long title without ');
});
