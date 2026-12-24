/// <reference types="node" />
/** The WorkspaceRunner contract (src/ports/contract/workspace-runner.contract.ts, review R22) for each adapter: the HTTP
    adapter the API uses against the runner's own service with the memory workspaces, and the memory runner. */
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { memoryWorkspaces } from '../adapters/memory/workspaces.ts';
import { memoryWorkspaceRunner } from '../adapters/memory/workspace-runner.ts';
import { workspacesHttp } from '../adapters/runner-http/workspaces-http.ts';
import { workspaceRunnerContract } from '../ports/contract/workspace-runner.contract.ts';
import { createRunnerService } from './runner-node.ts';

const SECRET = 'test-only-runner-key-'.padEnd(40, 'k');

workspaceRunnerContract('http → the runner (memory workspaces)', async () => {
  let n = 0;
  // the Blender image's probe answers its one line, with the first target as main (the real probe reads the .blend)
  const memory = memoryWorkspaces({
    run: argv => {
      if (argv[0] !== '/opt/noema/probe/blender') return { exitCode: 0, stdout: '' };
      const [nonce = '', main = ''] = argv.slice(1);
      return { exitCode: 0, stdout: `Blender 5.2\nNOEMA-PROBE ${nonce} ${JSON.stringify({ main, files: [], renders: [] })}\n` };
    },
  });
  const service = createRunnerService(
    { NOEMA_RUNNER_SECRET: SECRET },
    { workspaces: memory, log: () => undefined, newId: () => `id${String(++n)}` },
  );
  const srv = createServer((req, res) => {
    service.handle(req, res);
  });
  await new Promise<void>(r => srv.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${String((srv.address() as AddressInfo).port)}`;
  return {
    runner: workspacesHttp({ url, secret: SECRET, now: Date.now }),
    done: async () => {
      await service.workspaces.closeAll();
      srv.closeAllConnections();
      await new Promise<void>(r => {
        srv.close(() => {
          r();
        });
      });
    },
  };
});

workspaceRunnerContract('memory', () =>
  Promise.resolve({
    runner: memoryWorkspaceRunner({
      imageProbe: (_image, t) => ({ blender: { main: t?.targets[0] ?? null, files: [], renders: [] } }),
    }),
  }),
);
