/// <reference types="node" />
/** The Docker adapter: the tar writer and the stream demultiplexer always; the contract against a real Engine only when
    tests/runner_docker.js has built the test image and says so (NOEMA_TEST_DOCKER_IMAGE), since it needs a daemon. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sandboxesContract } from '../../ports/contract/sandboxes.contract.ts';
import { Demux, dockerAnswers, dockerSandboxes } from './docker.ts';
import { splitTarPath, tarOf } from './tar.ts';

test('tar: ustar headers with a valid checksum, folders before their files, root-owned, padded to 512', () => {
  const t = tarOf({ 'main.sh': 'echo hi\n', 'lib/x.txt': 'x' }, 1_700_000_000);
  assert.equal(t.length % 512, 0);
  const name = (at: number): string => new TextDecoder().decode(t.subarray(at, at + 100)).replace(/\0.*$/s, '');
  assert.equal(name(0), 'lib/');
  assert.equal(String.fromCharCode(t[156] ?? 0), '5');
  assert.equal(name(512), 'lib/x.txt');
  const h = t.subarray(0, 512);
  const stored = parseInt(new TextDecoder().decode(h.subarray(148, 154)), 8);
  let sum = 0;
  for (let i = 0; i < 512; i++) sum += i >= 148 && i < 156 ? 32 : (h[i] ?? 0);
  assert.equal(stored, sum);
  assert.equal(new TextDecoder().decode(h.subarray(257, 262)), 'ustar');
  assert.equal(new TextDecoder().decode(h.subarray(108, 115)), '0000000', 'uid 0');
  assert.deepEqual(splitTarPath(`${'a'.repeat(60)}/${'b'.repeat(60)}/c.txt`), { prefix: 'a'.repeat(60), name: `${'b'.repeat(60)}/c.txt` });
});

test('demux: frames split anywhere are put back together, stdout and stderr apart', () => {
  const got: string[] = [];
  const d = new Demux((s, p) => got.push(`${String(s)}:${p.toString()}`));
  const frame = (s: number, text: string): Buffer => {
    const b = Buffer.from(text);
    const h = Buffer.alloc(8);
    h[0] = s;
    h.writeUInt32BE(b.length, 4);
    return Buffer.concat([h, b]);
  };
  const all = Buffer.concat([frame(1, 'out\n'), frame(2, 'err\n'), frame(1, 'more')]);
  for (let i = 0; i < all.length; i += 3) d.push(all.subarray(i, i + 3));
  assert.deepEqual(got, ['1:out\n', '2:err\n', '1:more']);
});

const image = process.env['NOEMA_TEST_DOCKER_IMAGE'];
if (image && (await dockerAnswers())) {
  sandboxesContract(
    `docker (${process.env['NOEMA_RUNNER_DOCKER_RUNTIME'] || 'runc'})`,
    () => ({
      sandboxes: dockerSandboxes({ runtime: process.env['NOEMA_RUNNER_DOCKER_RUNTIME'] ?? '', now: Date.now }),
      image,
      missingImage: 'noema-run-none:0',
      now: Date.now,
    }),
    { timeoutMs: 60_000 },
  );
} else {
  test('docker contract: skipped (run tests/runner_docker.js, which builds the test image)', { skip: true }, () => undefined);
}
