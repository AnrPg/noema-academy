/// <reference types="node" />
/**
 * The Companion contract (docs/adr/083): what every adapter of the Companion port must do, against a Companion app that
 * behaves as the local API v1 says (src/contracts/companion.ts). `make()` gives the page's adapter, the Companion's controls
 * (what the learner does in its own windows, and the test's knobs: src/adapters/memory/companion.ts CompanionControl), a
 * clock to move and the open account. The memory adapter runs it against the memory app; the browser adapter runs it against
 * the same app served as fetch (src/adapters/testing/fake-companion.ts), and, in CI's e2e job, against a live Companion.
 * A new port method gets a test here (CLAUDE.md rule 4).
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { sha256Hex } from '../../kernel/bytes.ts';
import { COMPANION_PAIRS_PER_ACCOUNT, LOCAL_PROBES, LOCAL_NONCE_RE } from '../../contracts/companion.ts';
import type { BridgeState, LocalProbeRequest, LocalProgram } from '../../contracts/companion.ts';
import type { Companion } from '../companion.ts';

/** what the learner does in the Companion's windows, and what a test changes */
export interface CompanionControl {
  /** the code the Companion's window shows for a pairing (the learner reads it there) */
  codeOf(pairingId: string): string | null;
  /** the next consent the Companion asks (an add-in install, a folder): the learner's answer; `grant`: the folder picked */
  answer(outcome: 'allowed' | 'denied', grant?: { readonly purpose?: string; readonly label: string }): void;
  /** unpair every site from the Companion's own Devices list */
  unpairAll(): void;
  /** the Companion quits (absent) or starts again */
  stop(): void;
  start(): void;
  setPrograms(programs: readonly LocalProgram[]): void;
  setBridge(state: BridgeState): void;
  setProbe(probe: (req: LocalProbeRequest) => string): void;
  /** the tokens the Companion keeps (their hashes) */
  paired(): number;
  /** the files in the task folders: "<grant>/<folder>/<path>" → sha256 */
  files(): Readonly<Record<string, string>>;
  /** the opens asked */
  opened(): readonly string[];
  readonly running: boolean;
  /** the Helper loses its key and makes another (a keychain error, a reinstall: phase 6 review 2, D1); a fixture without
      this knob skips the case */
  rekey?(): void;
  /** the learner puts a file of their own at `<the grant's folder>/<rel>` ("blender/mug/mine.blend"; review 2, D11) */
  writeOwn?(grant: string, rel: string, content: string): void;
}

export interface CompanionFixture {
  readonly companion: Companion;
  /** the Companion app's side: Fusion (add-in connected) and Blender 4.2 found, a probe that echoes the request's nonce */
  readonly control: CompanionControl;
  /** moves the Companion's clock */
  readonly advance: (ms: number) => void;
  /** switches the page's open account */
  readonly signIn: (account: string | null) => void;
  /** another browser (or profile) on the same computer: the same site and open account, its own token store (review 2,
      D11); a fixture without it skips the cases of several browsers */
  readonly browser?: () => Companion;
  /** a published starting file the Companion can download (the packs host has it) */
  readonly blob: { readonly sha256: string; readonly bytes: number };
  readonly close?: () => Promise<void>;
}

const NONCE = '0123456789abcdef0123456789abcdef';
const PUBLISHER = '0f8fad5b-d9cb-469f-a165-70867728950e';

export function companionContract(name: string, make: () => Promise<CompanionFixture>): void {
  describe(`Companion contract: ${name}`, () => {
    const withFixture = async (body: (f: CompanionFixture) => Promise<void>): Promise<void> => {
      const f = await make();
      try {
        await body(f);
      } finally {
        await f.close?.();
      }
    };
    /** pairs the open account: the learner reads the code in the Companion's window and types it */
    const pairNow = async (f: CompanionFixture, page: Companion = f.companion): Promise<void> => {
      const p = await page.pair({ deviceLabel: 'test' });
      assert.ok(p.ok, p.ok ? '' : p.error.code);
      const code = f.control.codeOf(p.value.pairingId);
      assert.ok(code);
      const c = await page.confirm(p.value.pairingId, code);
      assert.ok(c.ok, c.ok ? '' : c.error.code);
    };
    /** a grant made by the learner in the Companion's folder picker */
    const grantNow = async (f: CompanionFixture): Promise<string> => {
      const g = await f.companion.requestGrant('tasks', '~/Noema');
      assert.ok(g.ok);
      assert.equal(g.value, 'pending');
      f.control.answer('allowed', { label: '~/Noema' });
      const all = await f.companion.grants();
      assert.ok(all.ok);
      const id = all.value[0]?.id;
      assert.ok(id);
      return id;
    };

    test('absent: a Companion that does not run is a state (absent), and every call is companion.absent', () =>
      withFixture(async f => {
        const s = await f.companion.status();
        assert.ok(s.ok);
        assert.equal(s.value.state, 'unpaired');
        f.control.stop();
        const t = await f.companion.status();
        assert.ok(t.ok);
        assert.equal(t.value.state, 'absent');
        const p = await f.companion.pair({});
        assert.ok(!p.ok);
        assert.equal(p.error.code, 'companion.absent');
      }));

    test('an unpaired page is refused (companion.unpaired) on every call that needs the token', () =>
      withFixture(async f => {
        for (const r of [
          await f.companion.programs(),
          await f.companion.grants(),
          await f.companion.observe({ program: 'fusion', nonce: NONCE, ms: 1000 }),
          await f.companion.events(0),
        ]) {
          assert.ok(!r.ok);
          assert.equal(r.error.code, 'companion.unpaired');
        }
      }));

    test('pairing: the code the Companion shows pairs this site and account; then status is paired and programs answer', () =>
      withFixture(async f => {
        await pairNow(f);
        const s = await f.companion.status();
        assert.ok(s.ok);
        assert.equal(s.value.state, 'paired');
        const ps = await f.companion.programs();
        assert.ok(ps.ok);
        assert.deepEqual(ps.value.map(p => p.id).sort(), ['blender', 'fusion']);
        assert.equal(f.control.paired(), 1);
      }));

    test('pairing: a wrong code says how many tries are left; the fifth locks the pairing; an expired one is over', () =>
      withFixture(async f => {
        const p = await f.companion.pair({});
        assert.ok(p.ok);
        const right = f.control.codeOf(p.value.pairingId) ?? '';
        const wrong = right === '000000' ? '111111' : '000000';
        const a = await f.companion.confirm(p.value.pairingId, wrong);
        assert.ok(!a.ok);
        assert.equal(a.error.code, 'companion.pair_code');
        assert.equal(a.error.params['left'], 4);
        for (let i = 0; i < 3; i++) await f.companion.confirm(p.value.pairingId, wrong);
        const fifth = await f.companion.confirm(p.value.pairingId, wrong);
        assert.ok(!fifth.ok);
        assert.equal(fifth.error.code, 'companion.pair_expired');
        const late = await f.companion.confirm(p.value.pairingId, right);
        assert.ok(!late.ok, 'locked: the right code no longer pairs');
        assert.equal(late.error.code, 'companion.pair_expired');
        const q = await f.companion.pair({});
        assert.ok(q.ok);
        f.advance(2 * 60_000 + 1);
        const old = await f.companion.confirm(q.value.pairingId, f.control.codeOf(q.value.pairingId) ?? '');
        assert.ok(!old.ok);
        assert.equal(old.error.code, 'companion.pair_expired');
        assert.equal(f.control.paired(), 0);
      }));

    test('observe: the program’s probe line comes back unparsed, with the nonce passed through; another nonce is refused by the parser', () =>
      withFixture(async f => {
        await pairNow(f);
        let seen = '';
        f.control.setProbe(r => {
          seen = r.nonce;
          return `NOEMA-PROBE ${r.nonce} {"document":{"name":"Bracket v3"}}\n`;
        });
        const o = await f.companion.observe({ program: 'fusion', nonce: NONCE, parts: ['fusion'], ms: 8000 });
        assert.ok(o.ok, o.ok ? '' : o.error.code);
        assert.equal(seen, NONCE);
        const parse = LOCAL_PROBES['fusion@1']?.parse;
        assert.ok(parse);
        const good = parse(o.value, NONCE);
        assert.ok(good.ok);
        assert.deepEqual(good.value, { fusion: { document: { name: 'Bracket v3' } } });
        assert.deepEqual(parse(o.value, 'f'.repeat(32)), { ok: false, why: 'missing' });
        assert.match(NONCE, LOCAL_NONCE_RE);
      }));

    test('observe: an output over the program’s cap is refused (input.invalid), never cut; a missing add-in or program is said', () =>
      withFixture(async f => {
        await pairNow(f);
        f.control.setProbe(r => `NOEMA-PROBE ${r.nonce} {"pad":"${'x'.repeat(1024 * 1024)}"}\n`);
        const big = await f.companion.observe({ program: 'fusion', nonce: NONCE, ms: 8000 });
        assert.ok(!big.ok);
        assert.equal(big.error.code, 'input.invalid');
        f.control.setBridge('installed');
        const nb = await f.companion.observe({ program: 'fusion', nonce: NONCE, ms: 8000 });
        assert.ok(!nb.ok);
        assert.equal(nb.error.code, 'companion.bridge_missing');
        f.control.setPrograms([{ id: 'fusion', found: false }]);
        const np = await f.companion.observe({ program: 'blender', nonce: NONCE, ms: 8000 });
        assert.ok(!np.ok);
        assert.equal(np.error.code, 'companion.program_missing');
      }));

    test('grants: the learner picks a folder in the Companion; targets outside a grant of this account are refused', () =>
      withFixture(async f => {
        await pairNow(f);
        const g = await grantNow(f);
        const inside = await f.companion.observe({
          program: 'blender',
          nonce: NONCE,
          ms: 30000,
          grant: g,
          folder: 'blender/mug',
          targets: ['mug.blend'],
        });
        assert.ok(inside.ok, inside.ok ? '' : inside.error.code);
        const other = await f.companion.observe({
          program: 'blender',
          nonce: NONCE,
          ms: 30000,
          grant: 'gnotmine',
          folder: 'blender/mug',
          targets: ['mug.blend'],
        });
        assert.ok(!other.ok);
        assert.equal(other.error.code, 'input.invalid');
        const escape = await f.companion.observe({
          program: 'blender',
          nonce: NONCE,
          ms: 30000,
          grant: g,
          folder: 'blender/mug',
          targets: ['../../.ssh/id_rsa'],
        });
        assert.ok(!escape.ok);
        assert.equal(escape.error.code, 'input.invalid');
        // a denied picker leaves the list as it was
        await f.companion.requestGrant('blender');
        f.control.answer('denied');
        const all = await f.companion.grants();
        assert.ok(all.ok);
        assert.equal(all.value.length, 1);
        const ev = await f.companion.events(0);
        assert.ok(ev.ok);
        assert.deepEqual(
          ev.value.flatMap(e => (e.kind === 'consent' ? [e.outcome] : [])),
          ['allowed', 'denied'],
        );
      }));

    test('installBridge asks the learner in the Companion; the answer comes as an event', () =>
      withFixture(async f => {
        await pairNow(f);
        f.control.setPrograms([{ id: 'fusion', found: true, bridge: 'absent' }]);
        const r = await f.companion.installBridge('fusion');
        assert.ok(r.ok);
        assert.equal(r.value, 'pending');
        f.control.answer('allowed');
        const ev = await f.companion.events(0);
        assert.ok(ev.ok);
        assert.ok(ev.value.some(e => e.kind === 'consent' && e.about === 'addin' && e.outcome === 'allowed'));
        const after = ev.value[ev.value.length - 1]?.seq ?? 0;
        const none = await f.companion.events(after);
        assert.ok(none.ok);
        assert.equal(none.value.length, 0);
        const ps = await f.companion.programs();
        assert.ok(ps.ok);
        assert.equal(ps.value.find(p => p.id === 'fusion')?.bridge, 'installed');
      }));

    test('fetchFile: the published file lands in the task folder; a wrong sha256 leaves nothing behind; no overwrite without replace', () =>
      withFixture(async f => {
        await pairNow(f);
        const g = await grantNow(f);
        const req = {
          grant: g,
          folder: 'blender/mug',
          path: 'starter.blend',
          publisher: PUBLISHER,
          subject: 'blender',
          sha256: f.blob.sha256,
          bytes: f.blob.bytes,
        };
        const bad = await f.companion.fetchFile({ ...req, sha256: sha256Hex('something else') });
        assert.ok(!bad.ok);
        assert.equal(bad.error.code, 'input.invalid');
        assert.deepEqual(f.control.files(), {}, 'nothing left behind');
        const good = await f.companion.fetchFile(req);
        assert.ok(good.ok, good.ok ? '' : good.error.code);
        assert.deepEqual(Object.values(f.control.files()), [f.blob.sha256]);
        const again = await f.companion.fetchFile(req);
        assert.ok(!again.ok);
        assert.equal(again.error.code, 'input.constraint');
        assert.ok((await f.companion.fetchFile({ ...req, replace: true })).ok);
        const o = await f.companion.open({ program: 'blender', grant: g, folder: 'blender/mug', path: 'starter.blend' });
        assert.ok(o.ok, o.ok ? '' : o.error.code);
        assert.equal(f.control.opened().length, 1);
      }));

    test('unpair forgets the token on both sides; unpairing in the Companion is seen by the page', () =>
      withFixture(async f => {
        await pairNow(f);
        assert.ok((await f.companion.unpair()).ok);
        assert.equal(f.control.paired(), 0);
        const s = await f.companion.status();
        assert.ok(s.ok);
        assert.equal(s.value.state, 'unpaired');
        const p = await f.companion.programs();
        assert.ok(!p.ok);
        assert.equal(p.error.code, 'companion.unpaired');
        await pairNow(f);
        f.control.unpairAll();
        const q = await f.companion.programs();
        assert.ok(!q.ok);
        assert.equal(q.error.code, 'companion.unpaired');
        const t = await f.companion.status();
        assert.ok(t.ok);
        assert.equal(t.value.state, 'unpaired');
      }));

    test('another Noema account on the same browser pairs on its own and sees only its own grants', () =>
      withFixture(async f => {
        await pairNow(f);
        await grantNow(f);
        f.signIn('acc_other');
        const s = await f.companion.status();
        assert.ok(s.ok);
        assert.equal(s.value.state, 'unpaired');
        await pairNow(f);
        const g = await f.companion.grants();
        assert.ok(g.ok);
        assert.deepEqual(g.value, []);
        assert.equal(f.control.paired(), 2);
      }));
    /* ---------- the memory Companion behaves as the Rust Helper (phase 6 review 2, D11, D1, D6) ---------- */

    test('several browsers of one account pair on their own; past the limit the one used least recently goes', async t => {
      await withFixture(async f => {
        if (!f.browser) {
          t.skip('the fixture has no second browser');
          return;
        }
        const browser = f.browser;
        assert.ok(browser);
        const first = f.companion;
        await pairNow(f, first);
        const second = browser();
        await pairNow(f, second);
        assert.equal(f.control.paired(), 2, 'a second browser does not replace the first');
        assert.ok((await first.programs()).ok, 'the first browser stays paired');
        assert.ok((await second.programs()).ok);
        // more browsers: the first, now used least recently, goes
        await second.programs();
        for (let i = 2; i < COMPANION_PAIRS_PER_ACCOUNT + 1; i++) {
          const other = browser();
          await pairNow(f, other);
          assert.ok((await other.programs()).ok);
        }
        assert.equal(f.control.paired(), COMPANION_PAIRS_PER_ACCOUNT);
        // the page asks the hello about its own pairing (tokenCheck), so the evicted browser reads unpaired at once (C18)
        const st = await first.status();
        assert.ok(st.ok);
        assert.equal(st.value.state, 'unpaired');
        const gone = await first.programs();
        assert.ok(!gone.ok);
        assert.equal(gone.error.code, 'companion.unpaired');
        assert.ok((await second.programs()).ok, 'the ones used since stay');
      });
    });

    test('fetchFile with replace never overwrites the learner’s own file (only a file the Helper downloaded)', async t => {
      await withFixture(async f => {
        if (!f.control.writeOwn) {
          t.skip('the fixture cannot write a file of the learner');
          return;
        }
        await pairNow(f);
        const g = await grantNow(f);
        f.control.writeOwn(g, 'blender/mug/mine.blend', 'my own work');
        const before = { ...f.control.files() };
        const r = await f.companion.fetchFile({
          grant: g,
          folder: 'blender/mug',
          path: 'mine.blend',
          publisher: PUBLISHER,
          subject: 'blender',
          sha256: f.blob.sha256,
          bytes: f.blob.bytes,
          replace: true,
        });
        assert.ok(!r.ok);
        assert.equal(r.error.code, 'input.constraint');
        assert.equal(r.error.params['rule'], 'companion.exists');
        assert.deepEqual(f.control.files(), before, 'the learner’s file keeps its bytes');
      });
    });

    test('open: a file that is not in the task folder is said as missing (companion.missing), so the page says where to put it', () =>
      withFixture(async f => {
        await pairNow(f);
        const g = await grantNow(f);
        const r = await f.companion.open({ program: 'blender', grant: g, folder: 'blender/mug', path: 'not-there.blend' });
        assert.ok(!r.ok);
        assert.equal(r.error.code, 'input.invalid');
        assert.equal(r.error.params['rule'], 'companion.missing');
      }));

    test('rekeyed: a Helper whose key changed after pairing is not "absent"; the page forgets its token and pairs again', async t => {
      await withFixture(async f => {
        if (!f.control.rekey) {
          t.skip('the fixture cannot change the Helper’s key');
          return;
        }
        await pairNow(f);
        f.control.rekey();
        const s = await f.companion.status();
        assert.ok(s.ok);
        assert.equal(s.value.state, 'rekeyed');
        assert.match(s.value.fingerprint ?? '', /^[0-9A-F]{4}( [0-9A-F]{4}){3}$/);
        const p = await f.companion.programs();
        assert.ok(!p.ok);
        assert.equal(p.error.code, 'companion.unpaired', 'the token is forgotten');
        const again = await f.companion.status();
        assert.ok(again.ok);
        assert.equal(again.value.state, 'unpaired');
        await pairNow(f);
        const ok2 = await f.companion.status();
        assert.ok(ok2.ok);
        assert.equal(ok2.value.state, 'paired');
      });
    });
  });
}
