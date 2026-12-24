/// <reference types="node" />
/**
 * The ToolPlaces contract (src/ports/tool-places.ts): what every place that keeps the courses' choices (LocalStack or my
 * account) must do. `make()` gives an empty store; `twin()`, when the adapter has one, gives a second store over the SAME
 * storage (another tab, or the lesson beside Settings): a write of one is never lost by a write of the other.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { ToolPlaces } from '../tool-places.ts';

export function toolPlacesContract(name: string, make: () => { readonly places: ToolPlaces; readonly twin?: () => ToolPlaces }): void {
  describe(`ToolPlaces contract: ${name}`, () => {
    test('empty, set, change, forget', () => {
      const { places } = make();
      assert.deepEqual(places.all(), {});
      places.set('aws-course', 'aws@1', 'emulator');
      assert.deepEqual(places.all(), { 'aws-course': { 'aws@1': 'emulator' } });
      places.set('aws-course', 'aws@1', 'account');
      assert.deepEqual(places.all(), { 'aws-course': { 'aws@1': 'account' } });
      places.set('aws-course', 'aws@1', null);
      assert.deepEqual(places.all(), {}, 'a course with no choice left is gone');
      places.set('nobody', 'aws@1', null);
      assert.deepEqual(places.all(), {});
    });
    test('one course’s choice leaves the others as they are', () => {
      const { places } = make();
      places.set('a', 'aws@1', 'emulator');
      places.set('b', 'aws@1', 'account');
      places.set('a', 'other@1', 'account');
      assert.deepEqual(places.all(), { a: { 'aws@1': 'emulator', 'other@1': 'account' }, b: { 'aws@1': 'account' } });
    });
    test('two writers over the same storage never lose each other’s choice', t => {
      const { places, twin } = make();
      if (!twin) {
        t.skip('this adapter has no shared storage');
        return;
      }
      const other = twin();
      places.set('a', 'aws@1', 'emulator');
      other.set('b', 'aws@1', 'account');
      places.set('c', 'aws@1', 'account');
      assert.deepEqual(other.all(), { a: { 'aws@1': 'emulator' }, b: { 'aws@1': 'account' }, c: { 'aws@1': 'account' } });
      assert.deepEqual(places.all(), other.all());
    });
  });
}
