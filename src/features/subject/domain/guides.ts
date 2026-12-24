/**
 * Help: the setup guides and the first sessions' setup status. The guides' words are in the catalog
 * (engine.guide.<id>.title / .who / .step1… / .note1…, Markdown); here only their icon and how many steps and notes each
 * has. Pure: the words come from the `t` it is handed.
 */
import type { MessageParams } from '../../../ports/i18n.ts';

export const GUIDE_DEF = Object.freeze({
  gemini: { icon: '🔑', steps: 4, notes: 2 },
  backupFolder: { icon: '📁', steps: 5, notes: 1 },
  restore: { icon: '♻️', steps: 4, notes: 0 },
  cloudUser: { icon: '☁️', steps: 4, notes: 1 },
  cloudOwner: { icon: '🛠️', steps: 5, notes: 0 },
  github: { icon: '🐙', steps: 4, notes: 0 },
  claude: { icon: '✨', steps: 6, notes: 2 },
  curricula: { icon: '🧭', steps: 6, notes: 2 },
  friends: { icon: '👥', steps: 4, notes: 1 },
});
export type GuideId = keyof typeof GUIDE_DEF;
export const isGuide = (id: unknown): id is GuideId => typeof id === 'string' && Object.prototype.hasOwnProperty.call(GUIDE_DEF, id);

export interface Guide {
  readonly icon: string;
  readonly title: string;
  readonly who: string;
  readonly steps: readonly string[];
  readonly notes: readonly string[] | null;
}

type T = (key: string, params?: MessageParams) => string;

/** A guide in the UI language: its words with the site's address, the account and the connector's address filled in. */
export function guideOf(id: GuideId, t: T, o: { readonly site: string; readonly account: string }): Guide {
  const d = GUIDE_DEF[id],
    k = 'engine.guide.' + id + '.';
  const P = {
    site: o.site,
    hasSite: o.site ? 'yes' : 'no',
    acc: o.account,
    mcp: o.site ? o.site + '/mcp' : t('engine.guide.mcpPlaceholder'),
  };
  const list = (part: string, n: number): string[] => Array.from({ length: n }, (_, i) => t(k + part + String(i + 1), P));
  return {
    icon: d.icon,
    title: t(k + 'title'),
    who: t(k + 'who'),
    steps: list('step', d.steps),
    notes: d.notes ? list('note', d.notes) : null,
  };
}

/** links in a guide's text (already safe HTML) → anchors that open in a new tab */
export const linkify = (html: string): string =>
  html.replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, '$1<a href="$2" target="_blank" rel="noopener">$2</a>'); // i18n-ignore

export interface SetupStatus {
  readonly gemini: boolean;
  readonly protectedData: boolean;
  readonly dismissed: Record<string, unknown>;
}

const BACKUP_FRESH_MS = 14 * 864e5;

/** What is set up: a Gemini key, the learner's data protected (a cloud account, a backup folder, a download in the last 14
    days), and which reminders were dismissed. */
export function setupStatus(o: {
  readonly apiKey: unknown;
  readonly cloud: boolean;
  readonly lastFolderBackup: unknown;
  readonly lastDownloadBackup: unknown;
  readonly dismissedSetup: unknown;
  readonly now: number;
}): SetupStatus {
  const lastDl = typeof o.lastDownloadBackup === 'number' ? o.lastDownloadBackup : 0;
  return {
    gemini: !!o.apiKey,
    protectedData: o.cloud || !!o.lastFolderBackup || o.now - lastDl < BACKUP_FRESH_MS,
    dismissed: o.dismissedSetup && typeof o.dismissedSetup === 'object' ? (o.dismissedSetup as Record<string, unknown>) : {},
  };
}

/** the first sessions of a profile in which the setup banner shows */
export const SETUP_SESSIONS = 5;

/** The setup banner's rows during the first sessions, only for things not set up yet (none: no banner). */
export function setupItems(status: SetupStatus, sessions: number): readonly ('gemini' | 'backup')[] {
  if (sessions > SETUP_SESSIONS) return [];
  const items: ('gemini' | 'backup')[] = [];
  if (!status.gemini && !status.dismissed.gemini) items.push('gemini');
  if (!status.protectedData && !status.dismissed.backup) items.push('backup');
  return items;
}
