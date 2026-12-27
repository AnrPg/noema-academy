/**
 * The tool's own LTI messages, in the domain (plan U1-LTI, docs/adr/092): the deep-linking response (Deep Linking 2.0
 * §4.5: its claims; the tool's key signs them), the AGS score of a grade (AGS 2.0 §3.4), and when a score is tried again.
 * Pure: no clock, no crypto, no network.
 */
import { LTI, LTI_LIMITS as L, type LaunchFacts } from '../../../../contracts/lti.ts';
import type { AgsScore } from '../../../../ports/lti.ts';

/** Our own claim in a deep-linking response: where the browser posts it (the platform's deep_link_return_url). */
export const RETURN_CLAIM = 'https://noema-academy.com/lti/deep_link_return_url';

/** One resource link the teacher picked: what it opens, and the gradebook column it asks for. */
export interface DeepLinkItem {
  readonly title: string;
  /** `class` or `assignment:<id>` (custom.noema_target of the launches it makes) */
  readonly target: string;
  readonly lineItem: { readonly label: string; readonly scoreMaximum: number; readonly resourceId: string } | null;
  /** the teacher asked it to open in a new tab (Deep Linking 2.0 §3.1 window; custom.noema_open) */
  readonly newTab?: boolean;
}

/** An ltiResourceLink content item (Deep Linking 2.0 §3.1). */
export function contentItem(i: DeepLinkItem, launchUrl: string): Record<string, unknown> {
  return {
    type: 'ltiResourceLink',
    title: i.title,
    url: launchUrl,
    custom: { [LTI.targetParam]: i.target, ...(i.newTab ? { [LTI.openParam]: 'window' } : {}) },
    ...(i.newTab ? { window: { targetName: 'noema' } } : {}),
    ...(i.lineItem
      ? { lineItem: { scoreMaximum: i.lineItem.scoreMaximum, label: i.lineItem.label, resourceId: i.lineItem.resourceId, tag: 'noema' } }
      : {}),
  };
}

export interface DeepLinkAnswer {
  /** the deep-linking request's facts (its platform, deployment, settings) */
  readonly facts: LaunchFacts;
  readonly items: readonly DeepLinkItem[];
  readonly launchUrl: string;
  readonly now: number;
  readonly nonce: string;
}

/**
 * The claims of the LtiDeepLinkingResponse: from our client id (iss) to the platform (aud), for the request's
 * deployment, with the items and the request's `data` given back as it came.
 */
export function deepLinkResponse(a: DeepLinkAnswer): Record<string, unknown> {
  const dl = a.facts.deepLinking;
  if (!dl) throw new Error('deepLinkResponse needs a deep-linking request');
  const iat = Math.floor(a.now / 1000);
  return {
    iss: a.facts.clientId,
    aud: a.facts.issuer,
    azp: a.facts.clientId,
    iat,
    exp: iat + Math.floor(L.responseMs / 1000),
    nonce: a.nonce,
    [LTI.claim.messageType]: LTI.message.deepLinkingResponse,
    [LTI.claim.version]: LTI.version,
    [LTI.claim.deploymentId]: a.facts.deploymentId,
    [LTI.claim.contentItems]: a.items.map(i => contentItem(i, a.launchUrl)),
    ...(dl.data !== null ? { [LTI.claim.data]: dl.data } : {}),
    [RETURN_CLAIM]: dl.returnUrl,
  };
}

/** A grade (basis points of the full mark) as the AGS score of a line item worth `scoreMaximum`. */
export function agsScore(s: {
  readonly userId: string;
  readonly score: number;
  readonly scoreMaximum: number;
  readonly at: number;
}): AgsScore {
  const given = Math.round((Math.max(0, Math.min(10_000, s.score)) / 10_000) * s.scoreMaximum * 100) / 100;
  return { userId: s.userId, scoreGiven: given, scoreMaximum: s.scoreMaximum, timestamp: new Date(s.at).toISOString() };
}

/** When the `attempt`-th failed try is tried again (null: it fails for good). */
export function retryAt(attempt: number, now: number): number | null {
  if (attempt >= L.maxAttempts) return null;
  const wait = L.retryMs[Math.min(attempt - 1, L.retryMs.length - 1)] ?? L.retryMs[L.retryMs.length - 1] ?? 60_000;
  return now + wait;
}
