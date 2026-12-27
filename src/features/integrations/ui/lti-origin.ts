/**
 * The learning platform a tab came from (docs/adr/103, the owner's C · a new tab when the teacher wants one): the line
 * "From Moodle · Back to Moodle" on the institution's pages of that tab. A module with no lit and no words, so the inst
 * frame (src/composition/inst-root.ts) uses it without the LMS screens.
 *
 * Review 2 S2-R2-06: nothing of it comes from the address. An address carries only the launch's id (?lti=<launchId>);
 * the return address, the platform (its registered issuer) and whether grades go back come from the launch's own answer
 * (integ.lti_launch), which this app keeps — in the tab's session storage when the launch page itself goes on, or handed
 * to the new tab it opens through local storage (the same site's, read once, within minutes). A crafted link names a
 * launch this browser never took, and shows nothing.
 */
import type { InstOrigin } from '../../../ui/screens/inst/area.ts';
import { kindOfIssuer, lmsBrand } from './lms-kind.ts';

/** what the launch page keeps of a launch's answer (integ.lti_launch), per launch, for the tab */
export const LAUNCH_KEPT = 'noema-lti:launch:';
/** the tab's platform, once known (session storage) */
const ORIGIN_KEY = 'noema-lti:origin';
/** a launch's platform handed to the new tab the launch page opens (local storage, taken once) */
const HANDOFF = 'noema-lti:handoff:';
const HANDOFF_MS = 10 * 60_000;

/** the parts of a launch's answer the line needs */
export interface LaunchOrigin {
  readonly returnUrl?: string;
  readonly issuer: string;
  readonly gradesBack: boolean;
}

interface Kept {
  readonly url: string;
  readonly issuer: string;
  readonly grades: boolean;
}

const httpsUrl = (s: unknown): string | null => {
  try {
    const u = new URL(typeof s === 'string' ? s : '');
    return u.protocol === 'https:' ? u.href : null;
  } catch {
    return null;
  }
};

const keptOf = (l: Partial<LaunchOrigin> | null): Kept | null => {
  const url = httpsUrl(l?.returnUrl);
  return url && typeof l?.issuer === 'string' ? { url, issuer: l.issuer, grades: l.gradesBack === true } : null;
};

const parse = (s: string | null | undefined): unknown => {
  try {
    return s ? (JSON.parse(s) as unknown) : null;
  } catch {
    return null;
  }
};

const storage = (win: Window, kind: 'local' | 'session'): Storage | null => {
  try {
    return kind === 'local' ? win.localStorage : win.sessionStorage;
  } catch {
    return null; // storage switched off: no line
  }
};

const put = (s: Storage | null, key: string, value: string): void => {
  try {
    s?.setItem(key, value);
  } catch (e) {
    if (!(e instanceof DOMException)) throw e; // full: no line
  }
};

/** the address of the launch's next page, marked with the launch (?lti=) so the page knows its platform */
export const withLaunch = (to: string, launchId: string): string =>
  to + (to.includes('?') ? '&' : '?') + 'lti=' + encodeURIComponent(launchId);

/** hands a launch's platform to the new tab about to open (the launch page's "Open in a new tab"); old hand-offs go */
export function handOff(win: Window, launchId: string, l: LaunchOrigin): void {
  const kept = keptOf(l);
  const s = storage(win, 'local');
  if (!kept || !s) return;
  const now = Date.now();
  for (let i = s.length - 1; i >= 0; i--) {
    const k = s.key(i);
    const at = k?.startsWith(HANDOFF) ? (parse(s.getItem(k)) as { at?: unknown } | null)?.at : undefined;
    if (k && at !== undefined && !(typeof at === 'number' && now - at < HANDOFF_MS)) s.removeItem(k);
  }
  put(s, HANDOFF + launchId, JSON.stringify({ ...kept, at: now }));
}

/** the platform this tab came from (see the header), null when none */
export function originOf(win: Window, hash: string): InstOrigin | null {
  const q = hash.indexOf('?');
  const launchId = q < 0 ? null : new URLSearchParams(hash.slice(q + 1)).get('lti');
  const session = storage(win, 'session');
  let kept: Kept | null = null;
  if (launchId) {
    kept = keptOf(parse(session?.getItem(LAUNCH_KEPT + launchId)) as LaunchOrigin | null);
    if (!kept) {
      const local = storage(win, 'local');
      const h = parse(local?.getItem(HANDOFF + launchId)) as (Kept & { at?: unknown }) | null;
      local?.removeItem(HANDOFF + launchId);
      if (h && typeof h.at === 'number' && Date.now() - h.at < HANDOFF_MS)
        kept = keptOf({ returnUrl: h.url, issuer: h.issuer, gradesBack: h.grades });
    }
    if (kept) put(session, ORIGIN_KEY, JSON.stringify(kept));
  }
  if (!kept) {
    const k = parse(session?.getItem(ORIGIN_KEY)) as Kept | null;
    kept = keptOf(k ? { returnUrl: k.url, issuer: k.issuer, gradesBack: k.grades } : null);
  }
  return kept ? { lms: lmsBrand(kindOfIssuer(kept.issuer)), url: kept.url, grades: kept.grades } : null;
}
