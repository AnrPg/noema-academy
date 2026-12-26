/**
 * What the tools of the learner's own computer share (environment `companion`, docs/adr/083 and 084, docs/TOOL_TASKS.md
 * §23–25): the Companion runs the program's fixed probe (Fusion: our read-only add-in reads the open design; Blender: the
 * probe file opens the task's saved .blend files) and answers its one line `NOEMA-PROBE <nonce> <json>`; the tool's parser
 * (src/contracts/companion.ts LOCAL_PROBES, the same on the server) keeps of it the snapshot's parts, and the shared engine
 * grades. It mirrors workspaceProbeTool (src/adapters/workspace-probe/tool.ts): only the parts the assertions name, the
 * session's time (`until`) shared out, the nonce, the saved line.
 *
 * On our API the adapter never reaches a computer: learn.check_tool_task hands it the line the learner's device sent
 * (session.line) and the nonce the server issued, and it parses that line exactly as the device would. A line of another
 * nonce, cut, or over its cap is no reading (workspace.probe, params.reason), never graded.
 *
 * Noema prepares nothing and resets nothing on the learner's computer in phase 6a (no starting design is opened in Fusion
 * through this port; Blender's starting files come with the Companion's /v1/files).
 */
import { NoemaError } from '../../kernel/errors.ts';
import { err, ok } from '../../kernel/result.ts';
import { evaluate, type Json, type SavedFile, type ToolDescriptor, type ToolSnapshot } from '../../contracts/tool-task.ts';
import { LOCAL_PROBES, type LocalProbeRequest } from '../../contracts/companion.ts';
import type { WorkspaceSnapshot } from '../../contracts/workspaces.ts';
import type { Companion } from '../../ports/companion.ts';
import type { Tool, ToolSession } from '../../ports/tool.ts';
import { prepareNothing, resetNothing } from '../tool-http/prepare-nothing.ts';
import { savedOf } from '../workspace-probe/tool.ts';

export interface CompanionToolDeps {
  /** the page's Companion; null where there is none (our API: the line comes in the session) */
  readonly companion: Companion | null;
  readonly now: () => number;
  /** a fresh nonce of 32 hex where the session brings none (default: the platform's crypto) */
  readonly nonce?: () => string;
}

const isObj = (v: unknown): v is Readonly<Record<string, unknown>> => v !== null && typeof v === 'object' && !Array.isArray(v);

/** 16 random bytes as hex (the platform's crypto, looked up when used) */
export function randomNonce(): string {
  const b = new Uint8Array(16);
  globalThis.crypto.getRandomValues(b);
  return Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
}

/** the request the Companion gets for a session: the tool's program, the parts the checks name, the targets and task folder
    (Blender), the time left of the session within the program's own */
export function localProbeRequest(desc: ToolDescriptor, s: ToolSession, nonce: string, now: number): LocalProbeRequest | null {
  const probe = LOCAL_PROBES[desc.id];
  if (!probe) return null;
  const parts = (s.parts?.length ? s.parts : desc.observes).filter(p => desc.observes.includes(p));
  const ms = Math.max(1, Math.min(probe.ms, s.until !== undefined ? s.until - now : probe.ms));
  const targets = s.probe?.targets ?? [];
  return {
    program: probe.program,
    nonce,
    parts,
    ms: Math.round(ms),
    ...(probe.program === 'blender' && s.local
      ? { grant: s.local.grant, folder: s.local.folder, ...(targets.length ? { targets } : {}) }
      : {}),
  };
}

/** the saved line of a local program's check: Fusion's open design (its name, the time of the check, unsaved changes:
    docs/adr/084, O5), Blender's saved file among the targets (as in a workspace) */
export function localSavedOf(
  desc: ToolDescriptor,
  data: { readonly [k: string]: Json },
  s: ToolSession,
  at: number,
): SavedFile | undefined {
  if (desc.id === 'fusion@1') {
    const f = data['fusion'];
    const doc = isObj(f) ? f['document'] : undefined;
    const name = isObj(doc) ? doc['name'] : undefined;
    if (typeof name !== 'string' || !name) return undefined;
    return {
      file: name.slice(0, 256),
      at: new Date(at).toISOString(),
      live: true,
      ...(isObj(doc) && doc['modified'] === true ? { modified: true } : {}),
    };
  }
  if (isObj(data['blender'])) return savedOf({ blender: data['blender'] } as unknown as WorkspaceSnapshot, s.probe, s.savedTarget);
  return undefined;
}

/** a tool observed by the Companion's probe of its program */
export function companionProbeTool(d: CompanionToolDeps, DESC: ToolDescriptor): Tool {
  const probe = LOCAL_PROBES[DESC.id];
  return {
    describe: () => DESC,
    prepare: (spec, s) => prepareNothing(DESC, spec, s),
    async observe(s) {
      if (s.environment !== 'companion' || !probe)
        return err(new NoemaError('plugin.unknown', `${DESC.id} has no environment ${s.environment}`, { params: { tool: DESC.id } }));
      if (s.signal?.aborted) return err(new NoemaError('dependency.timeout', 'the check was stopped', { retryable: true }));
      const parts = (s.parts?.length ? s.parts : DESC.observes).filter(p => DESC.observes.includes(p));
      let line: string;
      let nonce: string;
      if (s.line !== undefined) {
        // our API: the device's line, with the nonce the server issued (checked by the caller)
        if (!s.nonce) return err(new NoemaError('input.invalid', 'a probe line needs its nonce', { params: { path: '/nonce' } }));
        line = s.line;
        nonce = s.nonce;
      } else {
        if (!d.companion) return err(new NoemaError('companion.absent', 'no Companion on this computer'));
        if (probe.program === 'blender' && !s.local)
          return err(
            new NoemaError('input.invalid', `${DESC.id} on this computer needs the task folder (a granted folder)`, {
              params: { path: '/local' },
            }),
          );
        nonce = s.nonce ?? (d.nonce ?? randomNonce)();
        const req = localProbeRequest(DESC, { ...s, parts }, nonce, d.now());
        if (!req) return err(new NoemaError('plugin.unknown', `${DESC.id} has no local probe`, { params: { tool: DESC.id } }));
        const r = await d.companion.observe(req);
        if (!r.ok) return r;
        if (s.signal?.aborted) return err(new NoemaError('dependency.timeout', 'the check was stopped', { retryable: true }));
        line = r.value;
      }
      if (line.length > probe.bytes)
        return err(new NoemaError('workspace.probe', `${DESC.id}: the probe’s line is over its cap`, { params: { reason: 'too-big' } }));
      const read = probe.parse(line, nonce);
      if (!read.ok)
        return err(
          new NoemaError('workspace.probe', `${DESC.id}: no reading of the probe (${read.why})`, { params: { reason: read.why } }),
        );
      const data: Record<string, Json> = {};
      for (const p of parts) if (Object.prototype.hasOwnProperty.call(read.value, p)) data[p] = read.value[p] ?? null;
      const at = d.now();
      const saved = localSavedOf(DESC, data, s, at);
      const snapshot: ToolSnapshot = {
        tool: DESC.id,
        environment: 'companion',
        at,
        data,
        ...(read.partial?.length ? { partial: read.partial.map(p => ({ key: p.key, code: p.code })) } : {}),
        ...(saved ? { saved } : {}),
      };
      return ok(snapshot);
    },
    check: (assertions, snapshot, opts = {}) => ok(evaluate(assertions, snapshot, opts)),
    reset: (receipt, s) => resetNothing(receipt, s),
  };
}
