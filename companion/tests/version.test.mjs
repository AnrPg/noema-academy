// One version of the Noema Helper: Cargo.toml (the binary, its hello), tauri.conf.json (the installers) and package.json
// (the frontend's SBOM, `npm sbom`: review 1 C22) say the same, so a release bumps all three.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('..', import.meta.url));
const read = f => readFileSync(`${here}${f}`, 'utf8');

test('Cargo.toml, tauri.conf.json and package.json have the same version', () => {
  const cargo = /^version\s*=\s*"([^"]+)"/m.exec(read('src-tauri/Cargo.toml'))?.[1];
  const tauri = JSON.parse(read('src-tauri/tauri.conf.json')).version;
  const pkg = JSON.parse(read('package.json')).version;
  const lock = JSON.parse(read('package-lock.json')).packages[''].version;
  assert.ok(cargo);
  assert.deepEqual([tauri, pkg, lock], [cargo, cargo, cargo]);
});
