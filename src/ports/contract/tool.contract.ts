/// <reference types="node" />
/**
 * The Tool contract (docs/adr/057): what every tool adapter must do, whatever its tool. `make()` gives a fresh tool over an
 * empty state (a new fake, a LocalStack with nothing in it, recorded answers), a session that reaches it, a sample task (a
 * prepare spec and assertions that hold once it is made, and not before) and, when the adapter can be made to fail, a session
 * that cannot reach the tool. A tool that prepares nothing (no emulator: Noema makes nothing in a learner's account) gives an
 * empty spec and `learner`, the learner's work that makes the sample hold; its prepare makes nothing, offline. A new adapter runs this suite; a new port method gets a test here (CLAUDE.md rule 4).
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { TOOL_ID_RE, holdsNoSecret, type Assertion } from '../../contracts/tool-task.ts';
import type { Tool, ToolSession } from '../tool.ts';

export interface ToolFixture {
  readonly tool: Tool;
  readonly session: ToolSession;
  readonly sample: { readonly spec: Readonly<Record<string, unknown>>; readonly holds: readonly Assertion[] };
  /** the same kind of tool where it cannot be reached (refused: tool.unreachable) */
  readonly unreachable?: { readonly tool: Tool; readonly session: ToolSession };
  /** a session whose credential the tool refuses (tool.denied) */
  readonly denied?: ToolSession;
  /** the credential's secrets: never in a snapshot, a receipt or a report */
  readonly secrets?: readonly string[];
  /** a tool that prepares nothing (describe().prepares is empty: only the learner's own account, docs/adr/057 "Tools without an
      emulator"): the learner's work, after which the sample holds (a fixture moves to its "done" state) */
  readonly learner?: () => void | Promise<void>;
  readonly close?: () => Promise<void>;
}

export function toolContract(name: string, make: () => Promise<ToolFixture>): void {
  describe(`Tool contract: ${name}`, () => {
    const withFixture = async (body: (f: ToolFixture) => Promise<void>): Promise<void> => {
      const f = await make();
      try {
        await body(f);
      } finally {
        await f.close?.();
      }
    };

    test('describe: an id of the catalogue form, what it observes and prepares, its environments', () =>
      withFixture(async f => {
        const d = f.tool.describe();
        assert.match(d.id, TOOL_ID_RE);
        assert.ok(d.observes.length > 0);
        assert.ok(d.environments.some(e => e.id === f.session.environment));
        for (const k of Object.keys(f.sample.spec)) assert.ok(d.prepares.includes(k), `prepare key ${k} is described`);
        await Promise.resolve();
      }));

    test('observe: a JSON snapshot of the tool, with its keys, and the same twice', () =>
      withFixture(async f => {
        const a = await f.tool.observe(f.session);
        assert.ok(a.ok, a.ok ? '' : a.error.code);
        const s = a.value;
        assert.equal(s.tool, f.tool.describe().id);
        assert.equal(s.environment, f.session.environment);
        assert.ok(Number.isFinite(s.at));
        for (const k of Object.keys(s.data)) assert.ok(f.tool.describe().observes.includes(k), `snapshot key ${k} is described`);
        assert.deepEqual(JSON.parse(JSON.stringify(s.data)), s.data, 'plain JSON');
        const b = await f.tool.observe(f.session);
        assert.ok(b.ok);
        assert.deepEqual(b.value.data, s.data);
      }));

    test('prepare (or the learner, for a tool that prepares nothing) → the sample holds; check is pure; prepare twice changes nothing', () =>
      withFixture(async f => {
        const before = await f.tool.observe(f.session);
        assert.ok(before.ok);
        const no = f.tool.check(f.sample.holds, before.value);
        assert.ok(no.ok && !no.value.passed, 'the sample does not hold before prepare');
        const r = await f.tool.prepare(f.sample.spec, f.session);
        assert.ok(r.ok, r.ok ? '' : r.error.code);
        assert.equal(r.value.tool, f.tool.describe().id);
        if (f.tool.describe().prepares.length) assert.ok(r.value.created.length > 0);
        else {
          assert.deepEqual(r.value.created, [], 'a tool without an emulator makes nothing');
          assert.ok(f.learner, 'a tool that prepares nothing gives the learner’s work');
          await f.learner();
        }
        const again = await f.tool.prepare(f.sample.spec, f.session);
        assert.ok(again.ok, again.ok ? '' : again.error.code);
        const after = await f.tool.observe(f.session);
        assert.ok(after.ok);
        const yes = f.tool.check(f.sample.holds, after.value, { hintsUsed: 0 });
        assert.ok(yes.ok && yes.value.passed && yes.value.score === 1, yes.ok ? yes.value.detail : '');
        const hinted = f.tool.check(f.sample.holds, after.value, { hintsUsed: 2 });
        assert.ok(hinted.ok && hinted.value.score < 1 && hinted.value.passed);
        const again2 = f.tool.check(f.sample.holds, after.value);
        assert.deepEqual(again2, yes);
      }));

    test('reset removes what prepare made, and twice changes nothing', () =>
      withFixture(async f => {
        const r = await f.tool.prepare(f.sample.spec, f.session);
        assert.ok(r.ok);
        const x = await f.tool.reset(r.value, f.session);
        assert.ok(x.ok, x.ok ? '' : x.error.code);
        assert.equal(x.value.removed.length + x.value.missing.length + x.value.kept.length, r.value.created.length);
        const after = await f.tool.observe(f.session);
        assert.ok(after.ok);
        const c = f.tool.check(f.sample.holds, after.value);
        assert.ok(c.ok && !c.value.passed, 'the sample no longer holds');
        const y = await f.tool.reset(r.value, f.session);
        assert.ok(y.ok);
        assert.equal(y.value.removed.length, 0);
      }));

    test('a credential never reaches a snapshot, a receipt or a report', () =>
      withFixture(async f => {
        const secrets = f.secrets ?? [];
        const r = await f.tool.prepare(f.sample.spec, f.session);
        const s = await f.tool.observe(f.session);
        assert.ok(r.ok && s.ok);
        const c = f.tool.check(f.sample.holds, s.value);
        assert.ok(holdsNoSecret(JSON.stringify([r.value, s.value, c]), secrets));
        if (f.denied) {
          const d = await f.tool.observe(f.denied);
          assert.ok(!d.ok);
          assert.equal(d.error.code, 'tool.denied');
          assert.ok(holdsNoSecret(JSON.stringify(d.error) + d.error.message, secrets));
        }
      }));

    test('an unreachable tool is an error (tool.unreachable), never a thrown exception', () =>
      withFixture(async f => {
        if (!f.unreachable) return;
        const { tool, session } = f.unreachable;
        const o = await tool.observe(session);
        assert.ok(!o.ok);
        assert.equal(o.error.code, 'tool.unreachable');
        const p = await tool.prepare(f.sample.spec, session);
        if (tool.describe().prepares.length) {
          assert.ok(!p.ok);
          assert.equal(p.error.code, 'tool.unreachable');
        } else assert.ok(p.ok && p.value.created.length === 0, 'prepares nothing, so needs no answer');
      }));

    test('a stopped call ends with an error', () =>
      withFixture(async f => {
        const ac = new AbortController();
        ac.abort();
        const o = await f.tool.observe({ ...f.session, signal: ac.signal });
        assert.ok(!o.ok);
      }));

    test('highlight, where the tool has it, answers a Result', () =>
      withFixture(async f => {
        if (!f.tool.highlight) return;
        const h = await f.tool.highlight({ kind: 'nothing', id: 'nothing' }, f.session);
        assert.ok(h.ok || typeof h.error.code === 'string');
      }));

    test('a prepare spec with a key the tool does not describe is refused (input.invalid)', () =>
      withFixture(async f => {
        const r = await f.tool.prepare({ ...f.sample.spec, notAKey: [] }, f.session);
        assert.ok(!r.ok);
        assert.equal(r.error.code, 'input.invalid');
      }));
  });
}
