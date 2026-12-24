/* The Roadmap dialogs behind their piece (roadmap-dialogs-gate.ts, review L2-1/L2-6): a dialog opens once build/roadmap-
   dialogs.js is in; only the import dialog also waits for build/roadmap-services.js; a failed load is said, and tried again. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { RoadmapDialogs } from '../features/roadmaps/ui/dialogs/index.ts';
import type { RoadmapsData } from '../features/roadmaps/ui/index.ts';
import type { I18n } from '../ports/i18n.ts';
import type { RoadmapDialogsPiece } from './roadmap-dialogs-door.ts';
import { roadmapDialogsGate } from './roadmap-dialogs-gate.ts';

const tick = (): Promise<void> => new Promise(r => setImmediate(r));

function rig(load: () => Promise<RoadmapDialogsPiece>) {
  const opened: string[] = [],
    toasts: string[] = [],
    reported: unknown[] = [];
  let release: () => void = () => undefined;
  let toolsCalls = 0;
  const tools = new Promise<void>(r => {
    release = r;
  });
  const dialogs = new Proxy({} as RoadmapDialogs, {
    get: (_t, k) =>
      k === 'then' // not a promise
        ? undefined
        : (...a: unknown[]): void => {
            opened.push(`${String(k)}:${String(a[0])}`);
          },
  });
  const piece: RoadmapDialogsPiece = { define: () => undefined, dialogs: () => dialogs };
  const data = { dialogs: { toast: (m: string) => toasts.push(m) } } as unknown as RoadmapsData;
  const i18n = { err: (e: unknown) => (e instanceof Error ? e.message : String(e)) } as unknown as I18n;
  const gate = roadmapDialogsGate({
    load: () => load().then(() => piece),
    toolsReady: () => {
      toolsCalls++;
      return tools;
    },
    data,
    i18n,
    page: { customElements: {} as CustomElementRegistry },
    report: e => reported.push(e),
  });
  return {
    gate,
    opened,
    toasts,
    reported,
    release: () => {
      release();
    },
    toolsCalls: () => toolsCalls,
  };
}

test('only the import dialog waits for the services piece; the others open without it', async () => {
  const r = rig(() => Promise.resolve({} as RoadmapDialogsPiece));
  r.gate.create('A');
  r.gate.editStep('A', 'c1', 's1');
  await tick();
  assert.deepEqual(r.opened, ['create:A', 'editStep:A'], 'opened without build/roadmap-services.js');
  assert.equal(r.toolsCalls(), 0, 'the services piece is not asked for');
  r.gate.importMap('A');
  await tick();
  assert.deepEqual(r.opened, ['create:A', 'editStep:A'], 'the import dialog waits for the piece');
  assert.equal(r.toolsCalls(), 1);
  r.release();
  await tick();
  assert.deepEqual(r.opened, ['create:A', 'editStep:A', 'importMap:A'], 'and opens once it is in');
});

test('a failed load of the dialogs piece is reported and said, and the next open tries again', async () => {
  let n = 0;
  const r = rig(() => (++n === 1 ? Promise.reject(new Error('offline')) : Promise.resolve({} as RoadmapDialogsPiece)));
  r.gate.create('A');
  await tick();
  assert.deepEqual(r.opened, []);
  assert.equal(r.reported.length, 1);
  assert.deepEqual(r.toasts, ['⚠️ offline']);
  r.gate.create('A');
  await tick();
  assert.deepEqual(r.opened, ['create:A'], 'the second open loads again and opens');
  assert.equal(n, 2);
});
