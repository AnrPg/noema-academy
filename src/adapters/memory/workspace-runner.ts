/**
 * The tests' WorkspaceRunner (src/ports/workspaces.ts; review R22): the runner as the API sees it, in memory. One workspace
 * per owner: the same activity gets it back, another activity replaces it; another owner's, or one that closed, is
 * workspace.closed; a probe reads the task's files and what was uploaded (no history, no repository), and an image with a
 * probe of its own (phase 5) answers what `imageProbe` says for its targets (default: nothing of it), only when the probe's
 * parts name its parts. An upload checks its sha256 and keeps the bytes; the same file again is ok, and the state says how
 * many of the open's announced uploads are still to come (uploadsPending). It passes src/ports/contract/workspace-runner.contract.ts as the HTTP adapter does against the
 * runner itself.
 */
import { NoemaError } from '../../kernel/errors.ts';
import { sha256Hex } from '../../kernel/bytes.ts';
import { err, ok, OK_VOID } from '../../kernel/result.ts';
import {
  SHA256_RE,
  WORKSPACE_IMAGES,
  WORKSPACE_LIM,
  WORKSPACE_PATH_RE,
  probeTargetsProblem,
  needsImageProbe,
  probeOptionsProblem,
  type ProbeOptions,
  type ProbeTargets,
  type WorkspaceSnapshot,
  type WorkspaceState,
} from '../../contracts/workspaces.ts';
import type { WorkspaceRunner } from '../../ports/workspaces.ts';

interface Held {
  state: WorkspaceState;
  readonly owner: string;
  readonly files: Readonly<Record<string, string>>;
  readonly uploaded: Map<string, Uint8Array>;
  readonly open?: string;
  /** the uploads the open announced */
  readonly uploads: number;
}

/** what a test reads back of a workspace */
export interface HeldWorkspace {
  readonly state: WorkspaceState;
  readonly files: Readonly<Record<string, string>>;
  readonly uploaded: ReadonlyMap<string, Uint8Array>;
  readonly open?: string;
}

export interface MemoryWorkspaceRunner extends WorkspaceRunner {
  held(id: string): HeldWorkspace | undefined;
  /** the probe targets each probe got, in order (undefined: none) */
  readonly probes: (ProbeTargets | undefined)[];
  /** the options of each probe, in order (parts, hashFirst) */
  readonly probeOptions: ProbeOptions[];
}

const closed = (): NoemaError =>
  new NoemaError('workspace.closed', 'This workspace has closed and its files are gone. Start a new one.', { params: { why: 'closed' } });

export function memoryWorkspaceRunner(
  o: {
    readonly now?: () => number;
    /** an image probe's parts for these targets (blender; wireshark, captures) */
    readonly imageProbe?: (image: string, targets: ProbeTargets | undefined, held: HeldWorkspace) => Partial<WorkspaceSnapshot>;
  } = {},
): MemoryWorkspaceRunner {
  const now = o.now ?? Date.now;
  const held = new Map<string, Held>();
  const probes: (ProbeTargets | undefined)[] = [];
  const probeOptions: ProbeOptions[] = [];
  let n = 0;
  /** the state with what is still to upload (review P8) */
  const stateOf = (h: Held): WorkspaceState =>
    h.uploads && h.uploaded.size < h.uploads ? { ...h.state, uploadsPending: h.uploads - h.uploaded.size } : h.state;
  const mine = (id: string, owner: string): Held | null => {
    const h = held.get(id);
    return h && h.owner === owner ? h : null;
  };
  return {
    probes,
    probeOptions,
    held: id => {
      const h = held.get(id);
      return h ? { ...h, state: stateOf(h) } : undefined;
    },
    open(input) {
      for (const [id, h] of held) {
        if (h.owner !== input.owner) continue;
        if (h.state.activity === input.activity && h.state.image === input.image) return Promise.resolve(ok(stateOf(h)));
        held.delete(id);
      }
      const t = now();
      const desktop = WORKSPACE_IMAGES[input.image]?.kind === 'desktop';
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
      held.set(state.id, {
        state,
        owner: input.owner,
        files: input.files ?? {},
        uploaded: new Map(),
        ...(input.open ? { open: input.open } : {}),
        uploads: input.uploads ?? 0,
      });
      return Promise.resolve(ok(stateOf(held.get(state.id) as Held)));
    },
    state(id, owner) {
      const h = mine(id, owner);
      return Promise.resolve(h ? ok(stateOf(h)) : err(closed()));
    },
    close(id, owner) {
      const h = mine(id, owner);
      if (!h) return Promise.resolve(err(closed()));
      held.delete(id);
      return Promise.resolve(OK_VOID);
    },
    probe(id, owner, opts = {}) {
      const h = mine(id, owner);
      if (!h) return Promise.resolve(err(closed()));
      const image = WORKSPACE_IMAGES[h.state.image];
      const why = opts.targets ? probeTargetsProblem(image, opts.targets.targets) : null;
      if (why) return Promise.resolve(err(new NoemaError('input.invalid', why, { params: { path: '/targets' } })));
      const owhy = probeOptionsProblem(opts);
      if (owhy) return Promise.resolve(err(new NoemaError('input.invalid', owhy, { params: { path: '/parts' } })));
      probes.push(opts.targets);
      probeOptions.push({ ...(opts.parts ? { parts: opts.parts } : {}), ...(opts.hashFirst ? { hashFirst: opts.hashFirst } : {}) });
      const desktop = image?.kind === 'desktop';
      const files = [
        ...Object.entries(h.files).map(([path, text]) => {
          const b = new TextEncoder().encode(text);
          return { path, type: 'file' as const, size: b.length, ...(desktop ? { sha256: sha256Hex(b) } : {}) };
        }),
        ...[...h.uploaded].map(([path, b]) => ({
          path,
          type: 'file' as const,
          size: b.length,
          ...(desktop ? { sha256: sha256Hex(b) } : {}),
        })),
      ].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
      // the image's own probe only for its parts (review P4), as the runner
      const extra =
        image?.probe && needsImageProbe(image.probe.kind, opts.parts) ? (o.imageProbe?.(h.state.image, opts.targets, h) ?? {}) : {};
      return Promise.resolve(ok({ files, history: [], git: { repos: [] }, ...extra }));
    },
    upload(id, owner, file) {
      const h = mine(id, owner);
      if (!h) return Promise.resolve(err(closed()));
      if (!WORKSPACE_PATH_RE.test(file.path) || file.path.startsWith('-'))
        return Promise.resolve(err(new NoemaError('input.invalid', 'not a path under the home', { params: { path: '/path' } })));
      if (!SHA256_RE.test(file.sha256) || sha256Hex(file.bytes) !== file.sha256)
        return Promise.resolve(err(new NoemaError('input.invalid', 'the bytes are not of that sha256', { params: { path: '/sha256' } })));
      // the same file again is ok (an open that sends its files again: review P8)
      const had = h.uploaded.get(file.path);
      if (had && sha256Hex(had) === file.sha256) return Promise.resolve(OK_VOID);
      if (had || Object.prototype.hasOwnProperty.call(h.files, file.path))
        return Promise.resolve(
          err(
            new NoemaError('input.constraint', `${file.path} is there already`, { params: { rule: 'workspace.exists', path: file.path } }),
          ),
        );
      h.uploaded.set(file.path, file.bytes.slice());
      return Promise.resolve(OK_VOID);
    },
  };
}
