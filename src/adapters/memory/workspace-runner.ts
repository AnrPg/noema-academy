/**
 * The tests' WorkspaceRunner (src/ports/workspaces.ts; review R22): the runner as the API sees it, in memory. One workspace
 * per owner: the same activity gets it back, another activity replaces it; another owner's, or one that closed, is
 * workspace.closed; a probe reads the task's files (no history, no repository). It passes
 * src/ports/contract/workspace-runner.contract.ts as the HTTP adapter does against the runner itself.
 */
import { NoemaError } from '../../kernel/errors.ts';
import { err, ok, OK_VOID } from '../../kernel/result.ts';
import { WORKSPACE_LIM, type WorkspaceState } from '../../contracts/workspaces.ts';
import type { WorkspaceRunner } from '../../ports/workspaces.ts';

interface Held {
  state: WorkspaceState;
  readonly owner: string;
  readonly files: Readonly<Record<string, string>>;
}

const closed = (): NoemaError =>
  new NoemaError('workspace.closed', 'This workspace has closed and its files are gone. Start a new one.', { params: { why: 'closed' } });

export function memoryWorkspaceRunner(o: { readonly now?: () => number } = {}): WorkspaceRunner {
  const now = o.now ?? Date.now;
  const held = new Map<string, Held>();
  let n = 0;
  const mine = (id: string, owner: string): Held | null => {
    const h = held.get(id);
    return h && h.owner === owner ? h : null;
  };
  return {
    open(input) {
      for (const [id, h] of held) {
        if (h.owner !== input.owner) continue;
        if (h.state.activity === input.activity && h.state.image === input.image) return Promise.resolve(ok(h.state));
        held.delete(id);
      }
      const t = now();
      const desktop = input.image === 'desktop';
      const state: WorkspaceState = {
        id: `mw${String(++n).padStart(18, '0')}`,
        status: 'on',
        image: input.image,
        activity: input.activity,
        startedAt: t,
        lastActiveAt: t,
        idleAt: t + WORKSPACE_LIM.idleMs,
        closesAt: t + Math.min(input.capMs ?? WORKSPACE_LIM.maxMs, WORKSPACE_LIM.maxMs),
        ...(desktop ? { kind: 'desktop' as const, streams: input.streams ?? ['kasmvnc'] } : {}),
      };
      held.set(state.id, { state, owner: input.owner, files: input.files ?? {} });
      return Promise.resolve(ok(state));
    },
    state(id, owner) {
      const h = mine(id, owner);
      return Promise.resolve(h ? ok(h.state) : err(closed()));
    },
    close(id, owner) {
      const h = mine(id, owner);
      if (!h) return Promise.resolve(err(closed()));
      held.delete(id);
      return Promise.resolve(OK_VOID);
    },
    probe(id, owner) {
      const h = mine(id, owner);
      if (!h) return Promise.resolve(err(closed()));
      return Promise.resolve(
        ok({
          files: Object.entries(h.files).map(([path, text]) => ({
            path,
            type: 'file' as const,
            size: new TextEncoder().encode(text).length,
          })),
          history: [],
          git: { repos: [] },
        }),
      );
    },
  };
}
