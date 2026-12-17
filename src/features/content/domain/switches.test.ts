/* noema-lite — the TEMPORARY switches of the rules pack.glossary and pack.games / pack.engines (switches.ts, owner's request
   2026-12-17): off, a pack without a glossary, an ontology or minigames passes every check that would refuse it, each issue
   still reported as a [paused] warning; on, the refusal is back. The two switches are independent; other rules stay on. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkPack } from './pack.ts';
import { checkLeaks, leakGate } from './leaks.ts';
import { checkTranslation } from './translation.ts';
import { PAUSED, RULE_SWITCHES, ruleGate } from './switches.ts';
import { PACK_RULES } from './rules.ts';

const noActivities = () => ({ errors: [], warnings: [] });
const tag = (ms: readonly string[], rule: string): string[] => ms.filter(m => m.includes(`[${rule}]`));

/** a pack Claude built today, through the connector: one chapter that uses a term, no glossary, no ontology, no activities */
const bare = (o: Record<string, unknown> = {}) => ({
  format: 'noema-pack',
  builtAt: '2026-12-17T20:00:00Z',
  subject: { id: 'dna-rep', title: 'DNA replication', language: 'en', authoring: { rules: 3, by: 'claude' } },
  chapters: [
    {
      id: 'ch01',
      title: 'The helicase',
      sections: [{ id: 'ch01-s01', title: 'CMG', blocks: [{ t: 'p', md: 'The **CMG** helicase unwinds the DNA.' }] }],
      map: { concepts: [{ id: 'cmg', terms: ['CMG'], in: 'ch01-s01', def: 'the replicative helicase' }] },
      exercises: [],
    },
  ],
  ...o,
});
const check = (p: unknown) => checkPack(p, null, { requireQuality: true }, noActivities);
/** run fn with the switches set, then put them back */
function withSwitches<T>(s: { glossary: boolean; minigames: boolean }, fn: () => T): T {
  const before = { ...ruleGate };
  Object.assign(ruleGate, s);
  try {
    return fn();
  } finally {
    Object.assign(ruleGate, before);
  }
}

test("the switches: both rules are paused for now, at the owner's request (2026-12-17)", () => {
  assert.deepEqual(
    RULE_SWITCHES,
    { glossary: false, minigames: false },
    'TODO(temporary): set RULE_SWITCHES.glossary and .minigames back to true to enforce the rules again, and update this test',
  );
  assert.deepEqual(ruleGate, { glossary: false, minigames: false }, 'the checks read the switches as RULE_SWITCHES sets them');
});

test('switches off: a pack without a glossary, an ontology or minigames is not refused for them; each issue is a [paused] warning', () => {
  const r = withSwitches({ glossary: false, minigames: false }, () => check(bare()));
  for (const rule of ['pack.glossary', 'pack.games', 'pack.engines']) {
    assert.deepEqual(tag(r.errors, rule), [], `${rule}: no error while paused`);
    assert.ok(
      tag(r.warnings, rule).some(w => w.startsWith(PAUSED)),
      `${rule}: still reported, as a [paused] warning`,
    );
  }
  assert.ok(r.warnings.some(w => w.startsWith(`${PAUSED}[pack.glossary] [glossary.present]`)));
});

test('switches on: the refusal is back', () => {
  const r = withSwitches({ glossary: true, minigames: true }, () => check(bare()));
  assert.ok(tag(r.errors, 'pack.glossary').some(e => e.startsWith('[pack.glossary] [glossary.present]')));
  assert.equal(tag(r.errors, 'pack.games').length, 1);
  assert.equal(tag(r.errors, 'pack.engines').length, 1);
  for (const rule of ['pack.glossary', 'pack.games', 'pack.engines'])
    assert.ok(!r.warnings.some(w => w.startsWith(PAUSED) && w.includes(`[${rule}]`)), `${rule}: nothing marked paused`);
});

test('the two switches are independent', () => {
  const g = withSwitches({ glossary: true, minigames: false }, () => check(bare()));
  assert.ok(tag(g.errors, 'pack.glossary').length > 0, 'glossary on: refused for it');
  assert.deepEqual([...tag(g.errors, 'pack.games'), ...tag(g.errors, 'pack.engines')], [], 'minigames off: not refused for them');
  const m = withSwitches({ glossary: false, minigames: true }, () => check(bare()));
  assert.deepEqual(tag(m.errors, 'pack.glossary'), [], 'glossary off: not refused for it');
  assert.equal(tag(m.errors, 'pack.games').length + tag(m.errors, 'pack.engines').length, 2, 'minigames on: refused for both');
});

test('every other rule stays on: the same pack is still refused, for what the switches do not cover', () => {
  const r = withSwitches({ glossary: false, minigames: false }, () => check(bare()));
  const other = r.errors.filter(e => !/\[pack\.(glossary|games|engines)\]/.test(e));
  assert.ok(other.length > 0, 'the pack has no exercises: the other quality rules still refuse it');
  // the animations rule, next to them in checkPack, is not paused
  assert.ok(r.errors.some(e => e.includes('[pack.animations]')));
});

test("the glossary switch covers the cards' drills (answer leaks) and the translated cards too", () => {
  const card = {
    id: 'cmg',
    kind: 'acronym',
    term: 'CMG',
    short: 'The replicative helicase of eukaryotes, assembled at origins.',
    explain: 'x '.repeat(70),
    drills: [{ q: 'Which?', a: 'Same', options: ['Same', 'Same', 'Other', 'Else'] }],
  };
  const p = bare({ glossary: { entries: [card] } });
  // with the leak gate on (it is off for now too, LEAKS.enforced), the glossary switch alone decides for the cards' drills
  const leaks = (on: boolean) => {
    const was = leakGate.enforced;
    leakGate.enforced = true;
    try {
      return withSwitches({ glossary: on, minigames: false }, () => checkLeaks(p, { fresh: true }));
    } finally {
      leakGate.enforced = was;
    }
  };
  assert.ok(
    leaks(true).errors.some(e => e.startsWith('glossary/cmg#0')),
    'on: a leaking drill of a card is refused',
  );
  assert.deepEqual(
    leaks(false).errors.filter(e => e.startsWith('glossary/')),
    [],
    'off: it is not',
  );
  assert.ok(
    leaks(false).warnings.some(w => w.startsWith('glossary/cmg#0')),
    'off: still reported',
  );
  const tr = { format: 'noema-translation', pack: 'dna-rep', locale: 'el', chapters: [] };
  const trCheck = (on: boolean) => withSwitches({ glossary: on, minigames: false }, () => checkTranslation(tr, p, { fresh: true }));
  const on = trCheck(true),
    off = trCheck(false);
  const glossaryMsgs = (ms: readonly string[]) => ms.filter(m => /glossary/i.test(m));
  assert.ok(glossaryMsgs(on.errors).length > 0, 'on: a new translation without the glossary cards is refused');
  assert.deepEqual(glossaryMsgs(off.errors), [], 'off: it is not');
  assert.ok(glossaryMsgs(off.warnings).some(w => w.startsWith(PAUSED)));
});

test("the switches are part of the rule set, so a verdict kept under the rules' hash is checked again when one is flipped", () => {
  assert.equal(PACK_RULES.switches, RULE_SWITCHES);
});
