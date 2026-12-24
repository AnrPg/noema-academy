/**
 * Selkies (Selkies 2.x's web client protocol, the minimum: Selkies 2 is no longer selkies-gstreamer, docs/adr/072 "Phase 4c";
 * docs/TOOL_TASKS.md §20): the fast stream of a desktop workspace, WebRTC.
 *   · signalling (Selkies 2.3.1, read from its own web client and checked against the desktop image, tests/runner_desktop.js):
 *     a WebSocket at the ticket's address. On open the client says `HELLO client <json>` with
 *     {client_type:"controller", display_id:"primary", display_position:"right", client_tab_id, resume_key}; the server
 *     answers `HELLO`; the client asks `SESSION server`; the server answers `SESSION_OK <peer>`, then sends
 *     `<peer> {"sdp": {type, sdp}}` (its offer) and `<peer> {"ice": {candidate, sdpMid, sdpMLineIndex}}`; the client answers
 *     `<peer> {"sdp": answer}` and sends its own `<peer> {"ice": …}`. A text starting with `ERROR` is a refusal.
 *   · media: the offer's video track, shown in a <video> (muted: no sound in this phase);
 *   · input: the server's data channel ("input"), text messages: `m,<x>,<y>,<buttons>,0` (the pointer, absolute in the
 *     desktop's pixels; the wheel is buttons 4 and 5, bits 8 and 16, pressed and released), `kd,<keysym>` / `ku,<keysym>`
 *     (src/adapters/stream/keysyms.ts), `kr` (all keys up, when the picture loses focus) and `r,<W>x<H>` (the size to fit).
 *     View only sends nothing.
 *   · stats: RTCPeerConnection.getStats() — the selected candidate pair's round trip and the video's frames a second.
 *   · fresh TURN credentials (review R4: coturn checks the credentials' time on every Refresh and CreatePermission, so a
 *     relay dies once they expire): updateIce() gives them to the peer connection (setConfiguration) and restarts ICE — a
 *     new offer from the browser `<peer> {"sdp": offer}`, answered `<peer> {"sdp": answer}` within RESTART_MS. A desktop
 *     that does not answer (or says ERROR meanwhile) leaves the connection as it was (rolled back) and updateIce says
 *     false; the screen then opens a fresh stream with the new credentials (src/runtimes/tool-task/desktop.ts).
 * The WebSocket and RTCPeerConnection come from the page unless the caller gives its own (tests).
 */
import type { StreamClient, StreamEnd, StreamIce, StreamSession, StreamStats } from '../../ports/stream.ts';
import { keysym } from './keysyms.ts';

export interface SelkiesDeps {
  readonly socket?: (url: string) => WebSocket;
  readonly peer?: (config: RTCConfiguration) => RTCPeerConnection;
  /** how long an ICE restart waits for the desktop's answer (default RESTART_MS) */
  readonly restartMs?: number;
}

/** an ICE restart's answer comes within this, or the restart is given up (the connection stays as it was) */
export const RESTART_MS = 5_000;

/** the peer connection's configuration for the ICE servers */
const rtcConfig = (iceServers: readonly RTCIceServer[] | undefined, policy: RTCIceTransportPolicy | undefined): RTCConfiguration => ({
  iceServers: [...(iceServers ?? [])],
  ...(policy ? { iceTransportPolicy: policy } : {}),
});

interface Rect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** where the picture is inside the <video> (object-fit: contain) */
function pictureRect(v: HTMLVideoElement): Rect | null {
  const r = v.getBoundingClientRect();
  const vw = v.videoWidth,
    vh = v.videoHeight;
  if (!vw || !vh || !r.width || !r.height) return null;
  const s = Math.min(r.width / vw, r.height / vh);
  const w = vw * s,
    h = vh * s;
  return { x: r.left + (r.width - w) / 2, y: r.top + (r.height - h) / 2, w, h };
}

interface SignalMessage {
  readonly sdp?: RTCSessionDescriptionInit;
  readonly ice?: RTCIceCandidateInit;
}

const BUTTON_BIT = [1, 2, 4]; // left, middle, right (DOM buttons 0, 1, 2) → X buttons 1, 2, 3

export function selkiesClient(d: SelkiesDeps = {}): StreamClient {
  const makeSocket = d.socket ?? ((url: string) => new WebSocket(url));
  const makePeer = d.peer ?? ((c: RTCConfiguration) => new RTCPeerConnection(c));
  return {
    kind: 'selkies',
    connect(box, o): StreamSession {
      const doc = box.ownerDocument;
      const video = doc.createElement('video');
      video.className = 'st-video';
      video.autoplay = true;
      video.muted = true;
      video.playsInline = true;
      video.setAttribute('aria-label', o.label);
      video.tabIndex = o.viewOnly ? -1 : 0;
      box.append(video);
      const conns: (() => void)[] = [];
      const frames: (() => void)[] = [];
      const ends: ((w: StreamEnd) => void)[] = [];
      let connected = false,
        framed = false,
        ended = false,
        closed = false,
        viewOnly = o.viewOnly;
      let channel: RTCDataChannel | null = null;
      const end = (w: StreamEnd): void => {
        if (ended || closed) return;
        ended = true;
        for (const l of ends) l(w);
      };
      const firstFrame = (): void => {
        if (framed || closed) return;
        framed = true;
        for (const l of frames) l();
      };
      const pc = makePeer(rtcConfig(o.iceServers, o.iceTransportPolicy));
      /** an ICE restart waiting for the desktop's answer */
      let restart: ((answered: boolean) => void) | null = null;
      let ws: WebSocket | null = null;
      try {
        ws = makeSocket(o.url);
      } catch {
        queueMicrotask(() => {
          end('failed');
        });
      }
      let peerId: string | null = null;
      const send = (m: unknown): void => {
        if (ws && ws.readyState === 1 && peerId) ws.send(`${peerId} ${JSON.stringify(m)}`);
      };
      const tabId = Math.random().toString(36).slice(2, 12);
      ws?.addEventListener('open', () => {
        const meta = {
          client_type: 'controller',
          display_id: 'primary',
          display_position: 'right',
          client_tab_id: tabId,
          resume_key: tabId,
        };
        ws.send(`HELLO client ${JSON.stringify(meta)}`);
      });
      ws?.addEventListener('message', (e: MessageEvent<unknown>) => {
        if (typeof e.data !== 'string') return;
        const text = e.data;
        if (text === 'HELLO') {
          ws.send('SESSION server');
          return;
        }
        if (text.startsWith('SESSION_OK')) {
          peerId = text.slice('SESSION_OK'.length).trim() || null;
          return;
        }
        if (text.startsWith('ERROR')) {
          // a refused restart: the connection itself goes on
          if (restart) restart(false);
          else end('failed');
          return;
        }
        // `<peer> {json}`: what the desktop sends
        const sp = text.indexOf(' ');
        if (sp <= 0 || (peerId !== null && text.slice(0, sp) !== peerId)) return;
        const body = text.slice(sp + 1);
        let m: SignalMessage | null;
        try {
          m = JSON.parse(body) as SignalMessage | null;
        } catch {
          return;
        }
        if (m?.sdp?.type === 'answer') {
          // the answer to our ICE restart's offer
          const sdp = m.sdp;
          const done = restart;
          if (!done || pc.signalingState !== 'have-local-offer') return;
          pc.setRemoteDescription(sdp).then(
            () => {
              done(true);
            },
            () => {
              done(false);
            },
          );
        } else if (m?.sdp) {
          const sdp = m.sdp;
          const done = restart;
          void (async () => {
            // an offer while our restart waits: the desktop restarts itself (the browser rolls its own offer back)
            await pc.setRemoteDescription(sdp);
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            send({ sdp: pc.localDescription?.toJSON() ?? answer });
            done?.(true);
          })().catch(() => {
            if (done) done(false);
            else end('failed');
          });
        } else if (m?.ice) {
          pc.addIceCandidate(m.ice).catch(() => {
            // a candidate the browser cannot use: the others may still connect
          });
        }
      });
      ws?.addEventListener('close', () => {
        // the signalling may close once the peers are connected; before that the stream failed
        if (!connected) end('failed');
      });
      ws?.addEventListener('error', () => {
        if (!connected) end('failed');
      });
      pc.addEventListener('icecandidate', e => {
        if (e.candidate) send({ ice: e.candidate.toJSON() });
      });
      pc.addEventListener('track', e => {
        if (e.track.kind !== 'video') return;
        video.srcObject = e.streams[0] ?? new MediaStream([e.track]);
        void video.play().catch(() => undefined);
      });
      pc.addEventListener('datachannel', e => {
        channel = e.channel;
      });
      pc.addEventListener('connectionstatechange', () => {
        const s = pc.connectionState;
        if (s === 'connected' && !connected) {
          connected = true;
          for (const l of conns) l();
        } else if (s === 'failed' || s === 'closed') end(framed ? 'lost' : 'failed');
      });
      if (typeof (video as Partial<HTMLVideoElement>).requestVideoFrameCallback === 'function') video.requestVideoFrameCallback(firstFrame);
      else video.addEventListener('loadeddata', firstFrame, { once: true });

      /* ---------- input over the data channel ---------- */
      const input = (m: string): void => {
        if (!viewOnly && channel?.readyState === 'open') channel.send(m);
      };
      let buttons = 0;
      const pointer = (e: MouseEvent): void => {
        const r = pictureRect(video);
        if (!r) return;
        const x = Math.round(((e.clientX - r.x) / r.w) * video.videoWidth);
        const y = Math.round(((e.clientY - r.y) / r.h) * video.videoHeight);
        if (x < 0 || y < 0 || x > video.videoWidth || y > video.videoHeight) return;
        input(`m,${String(x)},${String(y)},${String(buttons)},0`);
      };
      const onMove = (e: MouseEvent): void => {
        pointer(e);
      };
      const onDown = (e: MouseEvent): void => {
        if (viewOnly) return;
        video.focus();
        buttons |= BUTTON_BIT[e.button] ?? 0;
        pointer(e);
        e.preventDefault();
      };
      const onUp = (e: MouseEvent): void => {
        buttons &= ~(BUTTON_BIT[e.button] ?? 0);
        pointer(e);
      };
      const onWheel = (e: WheelEvent): void => {
        if (viewOnly) return;
        e.preventDefault();
        const bit = e.deltaY < 0 ? 8 : 16;
        buttons |= bit;
        pointer(e);
        buttons &= ~bit;
        pointer(e);
      };
      const onKey = (e: KeyboardEvent): void => {
        if (viewOnly) return;
        const k = keysym(e.key, e.code);
        if (k === null) return;
        e.preventDefault();
        e.stopPropagation();
        input(`${e.type === 'keydown' ? 'kd' : 'ku'},${String(k)}`);
      };
      const onBlur = (): void => {
        input('kr');
      };
      video.addEventListener('mousemove', onMove);
      video.addEventListener('mousedown', onDown);
      video.addEventListener('mouseup', onUp);
      video.addEventListener('contextmenu', e => {
        e.preventDefault();
      });
      video.addEventListener('wheel', onWheel, { passive: false });
      video.addEventListener('keydown', onKey);
      video.addEventListener('keyup', onKey);
      video.addEventListener('blur', onBlur);
      // the size to fit, a moment after the box stops changing
      let sizeTimer: ReturnType<typeof setTimeout> | null = null;
      const ro =
        typeof ResizeObserver === 'function'
          ? new ResizeObserver(() => {
              if (sizeTimer) clearTimeout(sizeTimer);
              sizeTimer = setTimeout(() => {
                const r = box.getBoundingClientRect();
                if (r.width > 0 && r.height > 0) input(`r,${String(Math.round(r.width))}x${String(Math.round(r.height))}`);
              }, 400);
            })
          : null;
      ro?.observe(box);

      return {
        kind: 'selkies',
        onConnected: l => {
          conns.push(l);
        },
        onFirstFrame: l => {
          frames.push(l);
        },
        onEnd: l => {
          ends.push(l);
        },
        async stats(): Promise<StreamStats> {
          let delayMs: number | null = null,
            fps: number | null = null;
          const report = await pc.getStats();
          report.forEach(
            (s: {
              type?: string;
              state?: string;
              nominated?: boolean;
              currentRoundTripTime?: number;
              kind?: string;
              framesPerSecond?: number;
            }) => {
              if (s.type === 'candidate-pair' && s.state === 'succeeded' && typeof s.currentRoundTripTime === 'number')
                delayMs = Math.round(s.currentRoundTripTime * 1000);
              if (s.type === 'inbound-rtp' && s.kind === 'video' && typeof s.framesPerSecond === 'number')
                fps = Math.round(s.framesPerSecond);
            },
          );
          return { delayMs, fps };
        },
        async updateIce(ice: StreamIce): Promise<boolean> {
          if (closed || ended) return false;
          try {
            // new allocations (any later gathering) use the fresh credentials
            pc.setConfiguration(rtcConfig(ice.iceServers, ice.iceTransportPolicy ?? o.iceTransportPolicy));
          } catch {
            return false;
          }
          // the live allocations keep the old ones until ICE restarts: offer a restart to the desktop
          if (!ws || ws.readyState !== 1 || !peerId || restart || pc.signalingState !== 'stable') return false;
          let give: (yes: boolean) => void = () => undefined;
          const answered = new Promise<boolean>(resolve => {
            const finish = (yes: boolean): void => {
              if (restart !== finish) return;
              restart = null;
              clearTimeout(timer);
              resolve(yes);
            };
            const timer = setTimeout(() => {
              finish(false);
            }, d.restartMs ?? RESTART_MS);
            restart = finish;
            give = finish;
          });
          try {
            const offer = await pc.createOffer({ iceRestart: true });
            await pc.setLocalDescription(offer);
            send({ sdp: pc.localDescription?.toJSON() ?? offer });
          } catch {
            give(false);
          }
          const yes = await answered;
          // the state changed meanwhile (read again: the check above narrowed it)
          const state = pc.signalingState as RTCSignalingState;
          if (!yes && state === 'have-local-offer') await pc.setLocalDescription({ type: 'rollback' }).catch(() => undefined);
          return yes && !closed;
        },
        setViewOnly: on => {
          viewOnly = on;
          video.tabIndex = on ? -1 : 0;
        },
        focus: () => {
          if (!viewOnly) video.focus();
        },
        close: () => {
          if (closed) return;
          closed = true;
          restart?.(false);
          ro?.disconnect();
          if (sizeTimer) clearTimeout(sizeTimer);
          ws?.close(1000);
          pc.close();
          video.srcObject = null;
          video.remove();
        },
      };
    },
  };
}
