/* What a tool answer costs the model (docs/audits/token-usage-2026-12.md): the contract comes as an index plus the section a step
   needs, never as one answer of ≈ 1.1M characters that a client cuts short; a section is the doc's own text, unchanged; a long
   list of pack issues is cut to a few with counts by rule; a whole translation goes through the upload, not the call. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { INSTRUCTIONS } from '../protocol.ts';
import { guideSection, rulesPart, sectionsOf, WHOLE_PART_MAX } from '../services/guide.ts';
import { ruleCounts } from '../services/issues.ts';
import { fail, text, type Tool, type ToolContext, type ToolResult } from '../tool.ts';
import { callTool, withAfter } from '../router.ts';
import { TOOLS } from './index.ts';
import { inlineBytes, TR_INLINE_MAX } from './save_translation.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const rd = (f: string): string => fs.readFileSync(path.join(ROOT, f), 'utf8');
const lib = fs
  .readdirSync(path.join(ROOT, 'docs', 'library'))
  .filter(f => f.endsWith('.md'))
  .sort();
// the same parts tools/build.py bundles (build_mcp_function)
const docs = {
  workflow: rd('skill/noema-pack-builder/SKILL.md'),
  content: rd('tools/CONTENT_SPEC.md') + '\n\n---\n\n' + rd('docs/GLOSSARY.md'),
  visual: rd('docs/VISUAL.md'),
  interactive: [
    rd('docs/INTERACTIVE.md'),
    rd('docs/INTERACTIVE_AUTHORING.md'),
    rd('docs/INTERACTIVE_LIBRARY.md'),
    ...lib.map(f => rd('docs/library/' + f)),
  ].join('\n\n---\n\n'),
  languages: rd('docs/LANGUAGE_RULES.md'),
  rules: rd('docs/CONNECTOR_RULES.md'),
  engines: '# The engines — the full list\n\nintro\n\n## `ode@1` — dynamical systems\n\nA general engine.\n',
};
const guide = TOOLS.find(t => t.definition.name === 'noema_authoring_guide');
const ctx = { env: { docs } } as unknown as ToolContext;
const call = async (args: Record<string, unknown>): Promise<ToolResult> => {
  if (!guide) throw new Error('no noema_authoring_guide');
  return guide.handler(args, ctx);
};
const body = (r: ToolResult): string => {
  const c = r.content[0];
  return c?.type === 'text' ? c.text : '';
};

test('noema_authoring_guide: without arguments an index, small enough for one answer', async () => {
  const r = body(await call({}));
  assert.ok(r.length < 40_000, `index ${String(r.length)} characters`);
  assert.match(r, /## workflow/);
  assert.match(r, /## interactive/);
  assert.match(r, /content\/quality-rules-q0/);
  assert.match(r, /Before writing any content read part "workflow"/);
});

test('noema_authoring_guide: small parts whole as before, a part too big for one answer as its index', async () => {
  assert.equal(body(await call({ part: 'visual' })), docs.visual);
  assert.equal(body(await call({ part: 'content' })), docs.content);
  assert.ok(docs.interactive.length > WHOLE_PART_MAX);
  const i = body(await call({ part: 'interactive' }));
  assert.ok(i.length < WHOLE_PART_MAX && /interactive\//.test(i) && !/## workflow/.test(i));
  assert.ok(body(await call({ part: 'all' })).length < WHOLE_PART_MAX);
});

test("a section is the doc's own text, and the sections together are the whole part", async () => {
  for (const [p, t] of Object.entries(docs)) {
    const s = sectionsOf(p, t);
    assert.equal(s.map(x => x.text).join('\n'), t.replace(/^\n+/, ''), p);
    assert.equal(new Set(s.map(x => x.id)).size, s.length, `${p}: ids unique`);
  }
  const q = sectionsOf('content', docs.content).find(s => s.id.startsWith('content/quality-rules-q0'));
  assert.ok(q && guideSection(docs, q.id)?.text === q.text);
  assert.equal(body(await call({ section: q.id })), q.text);
  const bad = await call({ section: 'content/nope' });
  assert.ok(bad.isError === true && /without arguments for the index/.test(body(bad)));
});

test('part "engines" (the full list of engines) is a part like the others: whole, in the index, by section', async () => {
  assert.equal(body(await call({ part: 'engines' })), docs.engines);
  assert.match(body(await call({})), /## engines/);
  assert.match(body(await call({ section: 'engines/ode-1-dynamical-systems' })), /A general engine/);
});

test('headings inside code fences do not start a section', () => {
  const s = sectionsOf('x', '# A\ntext\n```\n# not a heading\n```\n## B\nmore');
  assert.deepEqual(
    s.map(x => x.id),
    ['x/a', 'x/b'],
  );
});

test('ruleCounts: the shape of a long list of issues in one line', () => {
  assert.equal(
    ruleCounts(['ch01: [concept.early] a', 'ch02: [concept.early] b', 'ch02: [theory.depth] c', 'no rule']),
    '\nBy rule: concept.early 2 · theory.depth 1 · other 1',
  );
});

test('save_translation: inline only for small files; the description says the upload is for the rest', () => {
  const d = TOOLS.find(t => t.definition.name === 'noema_save_translation')?.definition;
  assert.equal(TR_INLINE_MAX, 100_000);
  assert.equal(inlineBytes('αβγ'), 6); // bytes, not characters: 60,000 Greek letters are ≈ 120 KB and go through the upload
  assert.match(d?.description ?? '', /≤ 100 KB/);
  assert.match(JSON.stringify(d?.inputSchema), /bigger files go through the upload URL/);
});

test('the server instructions are a router: the content rules are in docs/CONNECTOR_RULES.md, part "rules", word for word', async () => {
  assert.ok(INSTRUCTIONS.length < 6000, `INSTRUCTIONS has ${String(INSTRUCTIONS.length)} characters, every turn carries them`);
  assert.match(INSTRUCTIONS, /CONTENT RULES: .*noema_pipeline.*detect and resume.*part "rules"/);
  assert.ok(!INSTRUCTIONS.includes('FIRST RULE, before every other one'));
  assert.match(docs.rules, /^FIRST RULE, before every other one \(Q0, gradual introduction\)/m);
  assert.equal(body(await call({ part: 'rules' })), docs.rules);
  assert.match(body(await call({})), /## rules/);
  assert.equal(rulesPart(docs.rules, 'L1'), '');
  assert.ok(rulesPart(docs.rules, '2').endsWith(docs.rules));
});

test('a tool\'s "after" (what to do with its answer, moved out of the description) comes with each of its answers', () => {
  const moved = TOOLS.filter(t => t.after);
  assert.ok(moved.length >= 15);
  for (const t of moved) {
    const after = t.after ?? '';
    assert.ok(!t.definition.description.includes(after.slice(0, 40)), `${t.definition.name}: the description no longer carries it`);
    if (t.afterIf) continue; // checked on their own below
    for (const r of [text('the answer'), fail('the problems')]) {
      const got = withAfter(t, r).content[0];
      assert.ok(got?.type === 'text' && got.text.endsWith(`(${t.definition.name}) ${after}`), t.definition.name);
    }
  }
  const plain = TOOLS.find(t => !t.after);
  if (plain) assert.deepEqual(withAfter(plain, text('x')), text('x'));
  const t = moved[0];
  if (t) assert.deepEqual(withAfter(t, text('{"a": 1}')), text('{"a": 1}'), 'a JSON answer stays JSON');
});

test('"after" only where it applies, and on a refusal of the arguments too', async () => {
  const byName = (n: string): Tool => {
    const t = TOOLS.find(x => x.definition.name === n);
    if (!t) throw new Error(n);
    return t;
  };
  const has = (r: ToolResult, t: Tool): boolean => r.content[0]?.type === 'text' && r.content[0].text.includes(t.after ?? '\u0000');
  const cur = byName('noema_curriculum_task'),
    glo = byName('noema_glossary_lookup'),
    turn = byName('noema_tutor_turn');
  assert.ok(!has(withAfter(cur, text('Next step (not claimed — peek)'), { peek: true }), cur), 'a peek claims nothing');
  assert.ok(has(withAfter(cur, text('Step task'), {}), cur));
  assert.ok(!has(withAfter(glo, text('Backfill: 3 packs'), { action: 'backfill' }), glo), 'backfill lists no meanings');
  assert.ok(!has(withAfter(glo, text('No term is in the glossary yet'), {}), glo), 'no file, no meanings to choose from');
  assert.ok(has(withAfter(glo, text('curl -sS -o work/x/glossary.lookup.json "…"'), {}), glo));
  const bad = await callTool(turn, { exercises: 'not a list' }, {} as ToolContext);
  assert.equal(bad.isError, true);
  assert.ok(has(bad, turn), 'a refusal of the arguments says what to do next as well');
});
