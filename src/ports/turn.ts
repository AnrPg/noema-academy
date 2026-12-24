/**
 * TurnCredentials port (docs/adr/072 "Phase 4c: streamed programs"): the ICE servers a browser gets for the WebRTC stream of
 * a desktop (Selkies), with TURN credentials of the TURN REST scheme (draft-uberti-behave-turn-rest, coturn's
 * use-auth-secret): username "<expiry unix seconds>:<user>", password base64(HMAC-SHA1(static auth secret, username)). They
 * are minted by the API only (the operation code.stream_ice, for one open desktop of the person that offers selkies), good
 * until that desktop's closesAt and DESKTOP_LIM.iceMarginMs (review R4, R8): one username per desktop, the same on every
 * call, so coturn's user-quota counts per person and its Refresh and CreatePermission keep working while the stream lasts.
 * Neither the runner nor the desktop holds the secret or any credential (the TURN server reaches the desktop's one UDP port;
 * the desktop is not a TURN client). Adapter: src/adapters/turn/rest.ts (NOEMA_TURN_SECRET, NOEMA_TURN_URLS).
 */
import type { IceServer } from '../contracts/desktops.ts';

export interface TurnIce {
  readonly iceServers: readonly IceServer[];
  /** relay: the browser uses TURN only (the desktop has no address of its own the browser could reach) */
  readonly iceTransportPolicy: 'relay' | 'all';
  /** the credentials are good until then (epoch ms) */
  readonly expiresAt: number;
}

export interface TurnCredentials {
  /** the ICE servers for `user` (an opaque label, never a person's id), good until `until` (epoch ms, whole seconds kept). The
      same user and until give the same username and password: the caller chooses a fixed until (a desktop's) */
  mint(user: string, until: number): TurnIce;
}
