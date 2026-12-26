/**
 * What the tools of the server runner's workspaces share (docs/TOOL_TASKS.md §19–22, docs/adr/072 "Phase 4b", docs/adr/074):
 * the learner works in their own workspace; observing it asks the runner to run its fixed, read-only probes inside and
 * answers the snapshot, graded by the shared engine like every tool. terminal@1 and desktop@1 (src/adapters/terminal),
 * blender@1 (src/adapters/blender) and wireshark@1 (src/adapters/wireshark) are each this tool with their descriptor and, for
 * an image with a probe of its own, the PUBLISHED task's probe targets (the session's `probe`, which learn.check_tool_task
 * sets from the published pack, never the device).
 *
 * The runner is asked only for the parts the assertions name (review P4: the image's own probe runs only when its parts
 * are among them) and hashes the files whose sha256 they read first (`hashFirst`, review P11). A program's task also answers
 * which saved file the probe read (`saved`: the learner's work among the targets, when it was saved, or why it could not be
 * read, and the other targets that could not be; Q2 A of phase 5, review 2 Q1 and P13), from the parts read whatever the
 * assertions name.
 *
 * The session's `scope` is the workspace id and its `owner` the asker's owner key, which the server sets: the runner
 * answers workspace.closed for a workspace that is not theirs, as for one that is gone. Noema prepares nothing in a
 * workspace through this port (its starting files come with code.open_workspace) and removes nothing (code.close_workspace does).
 */
import { NoemaError } from '../../kernel/errors.ts';
import { err, ok } from '../../kernel/result.ts';
import { evaluate, type Json, type SavedFile, type SavedProblem, type ToolDescriptor } from '../../contracts/tool-task.ts';
import { WORKSPACE_ID_RE, WORKSPACE_LIM, snapshotData, type ProbeTargets, type WorkspaceSnapshot } from '../../contracts/workspaces.ts';
import type { Tool, ToolSession } from '../../ports/tool.ts';
import type { WorkspaceRunner } from '../../ports/workspaces.ts';
import { prepareNothing, resetNothing } from '../tool-http/prepare-nothing.ts';

export interface WorkspaceToolDeps {
  readonly runner: WorkspaceRunner | null;
  readonly now: () => number;
}

const isObj = (v: unknown): v is Readonly<Record<string, unknown>> => v !== null && typeof v === 'object' && !Array.isArray(v);

/** why the probe could not read a file (its entry's `error`), as the saved line says it */
function problemOf(e: unknown): SavedProblem {
  return e === 'missing' || e === 'not-a-file' || e === 'notFile'
    ? 'missing'
    : // the probe's own limits on one file (over its cap) are not the learner's file being broken
      e === 'too-big' || e === 'tooLarge' || e === 'tooManyFrames'
      ? 'too-big'
      : // the probe's time or byte budget ran out before this capture (review P12): it was not read, and a check again
        // reads it (the captures read already come from the probe's cache; review 2 P13)
        e === 'noTime' || e === 'noBudget'
        ? 'not-read'
        : 'unreadable';
}

/** the saved file a program's probe read: the probe target `main` (savedTargetOf of the published task: the learner's work,
    such as a Wireshark export, rather than a starting file; review 2 Q1), else the first target (Blender's blender.main),
    when it was saved, or why it could not be read; the other targets that could not be read go in `others` (review 2 P13).
    undefined when the image's probe did not run or names no target */
export function savedOf(snap: WorkspaceSnapshot, targets: ProbeTargets | undefined, main?: string): SavedFile | undefined {
  let entries: readonly Readonly<Record<string, unknown>>[];
  let first: unknown;
  let savedAt: (x: Readonly<Record<string, unknown>>) => string | undefined;
  if (isObj(snap.blender)) {
    const files: unknown = snap.blender['files'];
    if (!Array.isArray(files)) return undefined;
    entries = (files as unknown[]).filter(isObj);
    first = snap.blender['main'];
    savedAt = x => (typeof x['savedAt'] === 'string' && Number.isFinite(Date.parse(x['savedAt'])) ? x['savedAt'] : undefined);
  } else if (Array.isArray(snap.captures)) {
    entries = (snap.captures as unknown[]).filter(isObj);
    first = targets?.targets[0];
    savedAt = x => {
      const s: unknown = x['savedAt'];
      return typeof s === 'number' && Number.isFinite(s) && s > 0 ? new Date(Math.round(s * 1000)).toISOString() : undefined;
    };
  } else return undefined;
  const file = main && (targets?.targets ?? []).includes(main) ? main : first;
  if (typeof file !== 'string' || !file) return undefined;
  const f = entries.find(x => x['path'] === file);
  if (!f) return undefined;
  const at = savedAt(f);
  const others: { file: string; problem: SavedProblem }[] = [];
  for (const t of targets?.targets ?? []) {
    if (t === file || others.length >= 7) continue;
    const o = entries.find(x => x['path'] === t);
    if (o && o['ok'] !== true) others.push({ file: t, problem: problemOf(o['error']) });
  }
  return {
    file,
    ...(at ? { at } : {}),
    ...(f['ok'] === true ? {} : { problem: problemOf(f['error']) }),
    ...(others.length ? { others } : {}),
  };
}

/** a tool observed by the runner's probes in the learner's own workspace; `targetsOf`: what the image's probe reads, from the
    session (none: the common probe only) */
export function workspaceProbeTool(
  d: WorkspaceToolDeps,
  DESC: ToolDescriptor,
  targetsOf: (s: ToolSession) => ProbeTargets | undefined = () => undefined,
): Tool {
  return {
    describe: () => DESC,
    prepare: (spec, s) => prepareNothing(DESC, spec, s),
    async observe(s) {
      if (s.environment !== 'workspace')
        return err(new NoemaError('plugin.unknown', `${DESC.id} has no environment ${s.environment}`, { params: { tool: DESC.id } }));
      if (!s.scope || !WORKSPACE_ID_RE.test(s.scope))
        return err(new NoemaError('input.invalid', `${DESC.id} needs the workspace to look in (scope)`, { params: { path: '/scope' } }));
      if (!s.owner) return err(new NoemaError('tool.denied', `${DESC.id} looks only in the asker’s own workspace`));
      if (!d.runner)
        return err(
          new NoemaError(
            'runner.unavailable',
            'Workspaces run on our code server, which cannot be reached right now. Try again in a moment.',
            {
              params: { language: 'workspace' },
            },
          ),
        );
      if (s.signal?.aborted) return err(new NoemaError('dependency.timeout', 'the check was stopped', { retryable: true }));
      const targets = targetsOf(s);
      // only the parts the assertions name: the runner runs an image's own probe only for its parts (review P4)
      const parts = (s.parts?.length ? s.parts : DESC.observes).filter(p => DESC.observes.includes(p));
      // the checked files first, then the targets, cut to what the runner takes (review 2 Q2: 16 checked files and a target
      // more must not refuse the whole check)
      const hashFirst = [...new Set([...(s.hashFirst ?? []), ...(targets?.targets ?? [])])].slice(0, WORKSPACE_LIM.hashFirst);
      const r = await d.runner.probe(s.scope, s.owner, {
        ...(targets ? { targets } : {}),
        parts,
        ...(hashFirst.length ? { hashFirst } : {}),
      });
      if (!r.ok) return r;
      const all = snapshotData(r.value);
      const data: Record<string, Json> = {};
      for (const p of parts) if (Object.prototype.hasOwnProperty.call(all, p)) data[p] = all[p] ?? null;
      const saved = savedOf(r.value, targets, s.savedTarget);
      return ok({ tool: DESC.id, environment: 'workspace', at: d.now(), data, ...(saved ? { saved } : {}) });
    },
    check: (assertions, snapshot, opts = {}) => ok(evaluate(assertions, snapshot, opts)),
    reset: (receipt, s) => resetNothing(receipt, s),
  };
}
