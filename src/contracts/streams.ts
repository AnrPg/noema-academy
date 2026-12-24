/* noema-academy — streamed programs (docs/adr/072 "The screens" (streamed programs), docs/TOOL_TASKS.md §20): the data the
   browser's stream clients, the tool task's desktop screen, Settings › Advanced and the server share. Pure (no I/O).

   A desktop workspace is a workspace of the server runner whose program (Blender, later Wireshark…) draws on a virtual
   screen; the browser sees it as a video stream of one of two kinds:
     · selkies — WebRTC (Selkies 2, no longer selkies-gstreamer): smooth, little delay; some networks block it;
     · kasmvnc — RFB (VNC) over an ordinary WebSocket (KasmVNC, read with noVNC): gets through proxies and strict firewalls.
   The learner's setting (the account's "streamMode") is auto, selkies or kasmvnc; auto tries Selkies first and takes KasmVNC
   when Selkies has not shown its first picture within STREAM_LIM.autoMs. */

import { WORKSPACE_IMAGES } from './workspaces.ts';

/** a kind of stream */
export type StreamKind = 'selkies' | 'kasmvnc';
export const STREAM_KINDS: readonly StreamKind[] = Object.freeze(['selkies', 'kasmvnc']);

/** the learner's setting (Settings › Advanced › Streamed programs) */
export type StreamMode = 'auto' | StreamKind;
export const STREAM_MODES: readonly StreamMode[] = Object.freeze(['auto', 'selkies', 'kasmvnc']);
/** the key of the setting in the account's settings */
export const STREAM_MODE_KEY = 'streamMode';

/** a stored value → the mode (anything else is auto) */
export const readStreamMode = (v: unknown): StreamMode => (v === 'selkies' || v === 'kasmvnc' ? v : 'auto');

/** the kinds to try for a mode, in order, among those the workspace offers */
export function streamOrder(mode: StreamMode, offered: readonly string[]): readonly StreamKind[] {
  const has = (k: StreamKind): boolean => offered.includes(k);
  if (mode !== 'auto') return has(mode) ? [mode] : [];
  return STREAM_KINDS.filter(has);
}

export const STREAM_LIM = Object.freeze({
  /** auto: Selkies must be connected and show its first picture within this, else KasmVNC */
  autoMs: 8_000,
  /** a forced kind (or KasmVNC after Selkies) must show its first picture within this */
  connectMs: 20_000,
  /** Test my connection: each kind gets this long */
  testMs: 8_000,
  /** how often the delay and the frames a second are read */
  statsMs: 2_000,
  /** the delay above which the connection is slow (one bar) */
  slowMs: 150,
  /** the delay above which it is fair (two bars), under it good (three) */
  fairMs: 60,
});

/** the signal's bars for a delay in ms (null: not measured → by the state alone) */
export function signalBars(delayMs: number | null, fps: number | null = null): 1 | 2 | 3 {
  if (delayMs === null) return fps !== null && fps < 15 ? 2 : 3;
  if (delayMs > STREAM_LIM.slowMs || (fps !== null && fps < 15)) return 1;
  if (delayMs > STREAM_LIM.fairMs || (fps !== null && fps < 30)) return 2;
  return 3;
}

/** the images of desktop workspaces a desktop@1 task may name (task.json "workspace.image"): the runner's images of kind
    desktop (WORKSPACE_IMAGES, src/contracts/workspaces.ts; cloud/runner/images/<id>) */
export const DESKTOP_IMAGE_IDS: readonly string[] = Object.freeze(
  Object.values(WORKSPACE_IMAGES)
    .filter(i => i.kind === 'desktop')
    .map(i => i.id),
);

/** where a stream's address takes its one-time ticket: the address as the server gave it, with ?ticket= unless it has one */
export function withTicket(url: string, ticket: string): string {
  if (!ticket) return url;
  const u = new URL(url);
  if (!u.searchParams.has('ticket')) u.searchParams.set('ticket', ticket);
  return u.toString();
}
