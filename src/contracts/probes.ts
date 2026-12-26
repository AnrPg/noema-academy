/* noema-academy — the image probes of phase 5 by kind (docs/adr/072 "Phase 5"): the reader of each kind's one line, and the
   argv the runner gives it after the image's command. Pure (no I/O). */
import type { ProbeTargets, WorkspaceImageProbe } from './workspaces.ts';
import { parseBlenderProbe, type ProbeRead } from './probe-blender.ts';
import { parseWiresharkProbe } from './probe-wireshark.ts';

export type { ProbeRead } from './probe-blender.ts';

/** the probe's stdout → the snapshot parts of its kind */
export function parseImageProbe(kind: WorkspaceImageProbe['kind'], out: string, nonce: string): ProbeRead {
  return kind === 'blender' ? parseBlenderProbe(out, nonce) : parseWiresharkProbe(out, nonce);
}

/** the probe's whole command line: the image's command, the nonce, the targets (checked: probeTargetsProblem), and a
    Wireshark task's dissections as ONE JSON argument after `--queries` (no target starts with "-", so it cannot be taken
    for one) */
export function imageProbeCommand(p: WorkspaceImageProbe, nonce: string, t: ProbeTargets | undefined): readonly string[] {
  const q = p.kind === 'wireshark' && t?.queries?.length ? ['--queries', JSON.stringify(t.queries)] : [];
  return [...p.cmd, nonce, ...(t?.targets ?? []), ...q];
}
