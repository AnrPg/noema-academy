/* The words of the learning helpers (LX-WELL "no dark patterns", ADR 028): every reason code an agent, a wellbeing
   indicator, a micro-lesson trigger, the feedback table, the session blueprint or the promotion rule can give has its text in English and in
   every UI language, and none of the English texts of reasons, decisions or hypotheses uses guilt, fear of loss, urgency
   or shame. */
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';

const ROOT = new URL('../../i18n/ui/', import.meta.url);
const en = JSON.parse(readFileSync(new URL('en.arb', ROOT), 'utf8')) as Record<string, unknown>;
const drafts = readdirSync(new URL('drafts/', ROOT))
  .filter(f => f.endsWith('.arb'))
  .map(f => [f, JSON.parse(readFileSync(new URL('drafts/' + f, ROOT), 'utf8')) as Record<string, unknown>] as const);
const src = (p: string): string => readFileSync(new URL('../' + p, import.meta.url), 'utf8');

/** The codes the code can produce, read from its own source (so a new code without a text fails here). */
function codes(): string[] {
  const out = new Set<string>();
  const agents = src('features/agents/domain/agents.ts');
  for (const m of agents.matchAll(/why\('([a-z_]+)'/g)) out.add(m[1] ?? '');
  for (const m of agents.matchAll(/'(more_sure_than_right|less_sure_than_right)'/g)) out.add(m[1] ?? '');
  for (const m of src('features/study/domain/learner/l3/metacog.ts').matchAll(/why: '([a-z_]+)'/g)) out.add(m[1] ?? '');
  for (const m of src('features/study/domain/learner/l3/wellbeing.ts').matchAll(/(?:push|indicators: \[)\(?'([a-z_]+)'/g))
    out.add(m[1] ?? '');
  for (const m of src('features/study/domain/learner/l3/wellbeing.ts').matchAll(/push\([^;\n]*\? '([a-z_]+)' : '([a-z_]+)'/g)) {
    out.add(m[1] ?? '');
    out.add(m[2] ?? '');
  }
  for (const m of src('features/agents/domain/session.ts').matchAll(/why: '([a-z_]+)'/g)) out.add(m[1] ?? '');
  for (const m of src('features/study/domain/learner/l4/feedback.ts').matchAll(/why: '([a-z_]+)'/g)) out.add(m[1] ?? '');
  for (const m of src('features/agents/domain/next.ts').matchAll(
    /why: '([a-z_]+)'|'(session_done|placement_first|welcome_back|another_angle)'/g,
  ))
    out.add(m[1] ?? m[2] ?? '');
  for (const m of src('features/agents/domain/outcomes.ts').matchAll(/reasons\.push\('([a-z_]+)'\)/g)) out.add(m[1] ?? '');
  for (const g of ['dropout', 'frustration', 'overconfidence', 'overtime']) out.add('guard_' + g);
  out.add('helps_without_harm');
  out.delete('');
  return [...out].sort();
}

test('every reason code has its text in English and in every UI language', () => {
  const all = codes();
  assert.ok(all.length >= 30, all.join(' '));
  for (const c of all) {
    const k = 'ui.why.' + c;
    assert.equal(typeof en[k], 'string', `${k} in en.arb`);
    for (const [f, cat] of drafts) assert.equal(typeof cat[k], 'string', `${k} in ${f}`);
  }
  for (const rule of ['myth', 'manifest', 'policy', 'conflict', 'budget', 'quiet_mode', 'quiet_hours', 'rollout', 'power', 'session'])
    assert.equal(typeof en['ui.decision.check.' + rule], 'string', rule);
});

/** Guilt, fear of loss, urgency, shame (D §10.3): none of these in what the helpers say. */
const DARK =
  /\b(hurry|quick(ly)?!|now or never|last chance|don’t lose|don't lose|you will lose|you’ll lose|lose your streak|streak (is|will be) lost|disappoint|shame|lazy|failed you|you failed|only \d+ left|before it’s too late|before it's too late|you should have|why didn’t you|why didn't you|behind (the )?others|everyone else)\b/i;

test('no dark patterns: no guilt, urgency or fear of loss in the helpers’ words', () => {
  const keys = Object.keys(en).filter(k => /^ui\.(why|decision|hypothesis|agent)\./.test(k));
  assert.ok(keys.length >= 70);
  for (const k of keys) {
    const text = en[k];
    if (typeof text !== 'string') continue;
    assert.doesNotMatch(text, DARK, k);
    assert.ok(!text.includes('!'), `${k}: calm, no exclamation`);
  }
});
