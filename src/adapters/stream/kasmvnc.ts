/**
 * KasmVNC (docs/TOOL_TASKS.md §20): the compatible stream of a desktop workspace — RFB (VNC) over an ordinary WebSocket at
 * the ticket's address, drawn by noVNC's RFB (@novnc/novnc, MPL-2.0, pinned; build/vnc.js, src/composition/vnc-piece.ts,
 * which hands its RFB class to this adapter). The picture scales to the box (scaleViewport) and asks the desktop for the
 * box's size (resizeSession); view only sends no input. noVNC tells "connect" after the server's init (the frame buffer's size
 * is known then): that counts as the first picture. Its delay is not measured (stats: null).
 */
import type { StreamClient, StreamEnd, StreamSession } from '../../ports/stream.ts';

/** what this adapter uses of noVNC's RFB */
export interface RfbLike extends EventTarget {
  viewOnly: boolean;
  scaleViewport: boolean;
  resizeSession: boolean;
  focusOnClick: boolean;
  qualityLevel: number;
  focus(): void;
  disconnect(): void;
}
export type RfbClass = new (target: HTMLElement, url: string, options?: { wsProtocols?: string[]; shared?: boolean }) => RfbLike;

export function kasmvncClient(RFB: RfbClass): StreamClient {
  return {
    kind: 'kasmvnc',
    connect(box, o): StreamSession {
      const doc = box.ownerDocument;
      const screen = doc.createElement('div');
      screen.className = 'st-vnc';
      screen.setAttribute('role', 'img');
      screen.setAttribute('aria-label', o.label);
      box.append(screen);
      const conns: (() => void)[] = [];
      const frames: (() => void)[] = [];
      const ends: ((w: StreamEnd) => void)[] = [];
      let connected = false,
        ended = false,
        closed = false;
      const end = (w: StreamEnd): void => {
        if (ended || closed) return;
        ended = true;
        for (const l of ends) l(w);
      };
      let rfb: RfbLike | null = null;
      try {
        rfb = new RFB(screen, o.url, { wsProtocols: ['binary'], shared: true });
        rfb.viewOnly = o.viewOnly;
        rfb.scaleViewport = true;
        rfb.resizeSession = true;
        rfb.focusOnClick = !o.viewOnly;
        rfb.qualityLevel = 6;
      } catch {
        queueMicrotask(() => {
          end('failed');
        });
      }
      rfb?.addEventListener('connect', () => {
        connected = true;
        for (const l of conns) l();
        for (const l of frames) l();
      });
      rfb?.addEventListener('disconnect', e => {
        const clean = !!(e as CustomEvent<{ clean?: boolean }>).detail.clean;
        end(!connected ? 'failed' : clean ? 'closed' : 'lost');
      });
      rfb?.addEventListener('securityfailure', () => {
        end('failed');
      });
      rfb?.addEventListener('credentialsrequired', () => {
        // the ticket is the only credential: a password asked for means the ticket was not taken
        rfb.disconnect();
        end('failed');
      });
      return {
        kind: 'kasmvnc',
        onConnected: l => {
          conns.push(l);
        },
        onFirstFrame: l => {
          frames.push(l);
        },
        onEnd: l => {
          ends.push(l);
        },
        stats: () => Promise.resolve({ delayMs: null, fps: null }),
        setViewOnly: on => {
          if (rfb) {
            rfb.viewOnly = on;
            rfb.focusOnClick = !on;
          }
        },
        focus: () => {
          if (rfb && !rfb.viewOnly) rfb.focus();
        },
        close: () => {
          if (closed) return;
          closed = true;
          // noVNC's disconnect of a closed connection does nothing
          rfb?.disconnect();
          screen.remove();
        },
      };
    },
  };
}
