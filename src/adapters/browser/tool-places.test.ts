/// <reference types="node" />
/** ToolPlaces: the contract on the memory adapter and on the account's settings (one read-change-write on a shared store). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toolPlacesContract } from '../../ports/contract/tool-places.contract.ts';
import { memoryToolPlaces } from '../memory/tool-places.ts';
import { settingsToolPlaces } from './tool-places.ts';

const KEY = 'noema1:acc-1:a:settings';
const store = () => {
  const m = new Map<string, string>();
  return { get: (k: string) => m.get(k) ?? null, set: (k: string, v: string) => m.set(k, v), m };
};

toolPlacesContract('memory', () => ({ places: memoryToolPlaces() }));
toolPlacesContract('account settings', () => {
  const kv = store();
  return { places: settingsToolPlaces({ kv, key: () => KEY }), twin: () => settingsToolPlaces({ kv, key: () => KEY }) };
});

test('the other settings stay as stored; the page’s copy is told; no account, nothing written', () => {
  const kv = store();
  kv.set(KEY, JSON.stringify({ lang: 'el', toolPlaces: { old: { 'aws@1': 'emulator', bad: 'x' } } }));
  const seen: unknown[] = [];
  const p = settingsToolPlaces({ kv, key: () => KEY, mirror: v => seen.push(v) });
  // a write elsewhere (the lesson's save of another setting) between two of ours is kept
  p.set('new', 'aws@1', 'account');
  kv.set(KEY, JSON.stringify({ ...(JSON.parse(kv.get(KEY) ?? '{}') as object), theme: 'dark' }));
  p.set('old', 'aws@1', null);
  assert.deepEqual(JSON.parse(kv.get(KEY) ?? ''), { lang: 'el', theme: 'dark', toolPlaces: { new: { 'aws@1': 'account' } } });
  assert.deepEqual(seen.at(-1), { new: { 'aws@1': 'account' } });
  const none = settingsToolPlaces({ kv, key: () => null });
  none.set('x', 'aws@1', 'account');
  assert.deepEqual(none.all(), {});
  kv.set(KEY, 'not json');
  assert.deepEqual(p.all(), {});
});
