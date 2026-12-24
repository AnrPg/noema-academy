/// <reference types="node" />
import { sandboxesContract, scripted } from '../../ports/contract/sandboxes.contract.ts';
import { memorySandboxes } from './memory.ts';

sandboxesContract('memory', () => ({
  sandboxes: memorySandboxes({ script: scripted, now: Date.now, images: ['noema-run-test:local'] }),
  image: 'noema-run-test:local',
  missingImage: 'noema-run-none:0',
  now: Date.now,
}));
