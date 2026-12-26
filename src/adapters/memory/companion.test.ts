/// <reference types="node" />
/** The memory Companion (docs/adr/083) passes the Companion contract: the page's side calling the memory app directly. */
import { sha256Hex } from '../../kernel/bytes.ts';
import { companionContract } from '../../ports/contract/companion.contract.ts';
import { memoryCompanion, memoryCompanionApp } from './companion.ts';

const BLOB = 'a starting .blend, as the packs host serves it';

companionContract('memory', async () => {
  let t = Date.UTC(2026, 11, 26, 9);
  let account: string | null = 'acc_1';
  const app = memoryCompanionApp({
    now: () => t,
    programs: [
      { id: 'fusion', found: true, version: '2.0.21508', bridge: 'connected' },
      { id: 'blender', found: true, version: '4.2.3', label: 'Blender 4.2' },
    ],
    blobs: { [sha256Hex(BLOB)]: BLOB },
  });
  await Promise.resolve();
  const page = () => memoryCompanion({ app, origin: 'https://noema.anr.4kq.net', account: () => account, now: () => t });
  return {
    companion: page(),
    // another browser on the same computer: its own tokens (review 2, D11)
    browser: page,
    control: app.control,
    advance: ms => {
      t += ms;
    },
    signIn: a => {
      account = a;
    },
    blob: { sha256: sha256Hex(BLOB), bytes: BLOB.length },
  };
});
