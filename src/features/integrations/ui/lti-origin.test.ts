/** The tab's learning platform comes from a launch this browser took, never from the address (review 2 S2-R2-06). */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { handOff, LAUNCH_KEPT, originOf, withLaunch } from './lti-origin.ts';

class Mem implements Storage {
  #m = new Map<string, string>();
  get length(): number {
    return this.#m.size;
  }
  clear(): void {
    this.#m.clear();
  }
  getItem(k: string): string | null {
    return this.#m.get(k) ?? null;
  }
  key(i: number): string | null {
    return [...this.#m.keys()][i] ?? null;
  }
  removeItem(k: string): void {
    this.#m.delete(k);
  }
  setItem(k: string, v: string): void {
    this.#m.set(k, v);
  }
}
const tab = (local = new Mem()) => ({ localStorage: local, sessionStorage: new Mem() }) as unknown as Window;
const LAUNCH = { returnUrl: 'https://moodle.uni.test/course/view.php?id=1', issuer: 'https://moodle.uni.test', gradesBack: true };

test('an address alone plants nothing: ?from= is ignored, an unknown launch shows no line', () => {
  const w = tab();
  assert.equal(originOf(w, '#/inst?from=' + encodeURIComponent('https://moodle.evil.example/')), null);
  assert.equal(originOf(w, '#/inst?lti=ll_unknown'), null);
});

test('the launch kept in the tab names the platform from its issuer, and the tab keeps it', () => {
  const w = tab();
  w.sessionStorage.setItem(LAUNCH_KEPT + 'll_1', JSON.stringify(LAUNCH));
  assert.deepEqual(originOf(w, withLaunch('#/inst/class/c1', 'll_1')), { lms: 'Moodle', url: LAUNCH.returnUrl, grades: true });
  assert.deepEqual(originOf(w, '#/inst'), { lms: 'Moodle', url: LAUNCH.returnUrl, grades: true });
});

test('a new tab takes the hand-off once; a stale or non-https one is dropped', () => {
  const local = new Mem();
  handOff(tab(local), 'll_2', { ...LAUNCH, gradesBack: false });
  const w = tab(local);
  assert.deepEqual(originOf(w, '#/inst?lti=ll_2'), { lms: 'Moodle', url: LAUNCH.returnUrl, grades: false });
  assert.equal(local.getItem('noema-lti:handoff:ll_2'), null);
  assert.equal(originOf(tab(local), '#/inst?lti=ll_2'), null);
  local.setItem('noema-lti:handoff:ll_3', JSON.stringify({ url: LAUNCH.returnUrl, issuer: LAUNCH.issuer, grades: true, at: 0 }));
  assert.equal(originOf(tab(local), '#/inst?lti=ll_3'), null);
  handOff(tab(local), 'll_4', { ...LAUNCH, returnUrl: 'javascript:alert(1)' });
  assert.equal(local.getItem('noema-lti:handoff:ll_4'), null);
});
