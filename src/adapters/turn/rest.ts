/**
 * TURN credentials of the TURN REST scheme (src/ports/turn.ts; docs/adr/072 "Phase 4c"), for coturn with use-auth-secret
 * and static-auth-secret: username "<expiry>:<user>", credential base64(HMAC-SHA1(secret, username)). The secret is
 * NOEMA_TURN_SECRET (at least 32 characters), the URLs the browser is given NOEMA_TURN_URLS ("turn:turn.example.org:3478?
 * transport=udp,turns:turn.example.org:443?transport=tcp"). No setting: null, and the API offers no WebRTC stream.
 */
import { createHmac } from 'node:crypto';
import { turnUrls } from '../../contracts/desktops.ts';
import type { TurnCredentials } from '../../ports/turn.ts';

export const MIN_TURN_SECRET_CHARS = 32;

/** the REST scheme's credential of a username */
export const turnCredential = (secret: string, username: string): string => createHmac('sha1', secret).update(username).digest('base64');

export function turnRest(o: { readonly secret: string; readonly urls: readonly string[] }): TurnCredentials {
  const turn = o.urls.filter(u => /^turns?:/.test(u));
  const stun = o.urls.filter(u => u.startsWith('stun:'));
  return {
    mint(user, now, ttlMs) {
      const expires = Math.floor((now + ttlMs) / 1000);
      const username = `${String(expires)}:${user.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64) || 'noema'}`;
      return {
        iceServers: [
          ...(stun.length ? [{ urls: stun }] : []),
          ...(turn.length ? [{ urls: turn, username, credential: turnCredential(o.secret, username) }] : []),
        ],
        iceTransportPolicy: 'relay',
        expiresAt: expires * 1000,
      };
    },
  };
}

/** the adapter of the settings, or null (no secret, a short one, or no TURN URL) */
export function turnFrom(env: { readonly NOEMA_TURN_SECRET?: string; readonly NOEMA_TURN_URLS?: string }): TurnCredentials | null {
  const secret = env.NOEMA_TURN_SECRET ?? '';
  const urls = turnUrls(env.NOEMA_TURN_URLS);
  if (secret.length < MIN_TURN_SECRET_CHARS || !urls.some(u => /^turns?:/.test(u))) return null;
  return turnRest({ secret, urls });
}
