/**
 * Which keys of an account the key/value channel mirrors into the cloud's rows (noema_kv), and which it leaves to others
 * (docs/SYNC.md §Key/value). A key here is the part after `noema1:<account>:`.
 *
 *  • Progress (s:<subject>:state, a:stats) goes as the learning log's events and the settings (a:settings) as per-field
 *    registers: the cloud's old rows of both are only read, once per version (`legacyKey`).
 *  • Rows other writers append for the app to read and delete (the Claude app's answers and claims, other apps' results,
 *    language courses through Claude), the "in use" row of the lease and tutor mode's rows are never mirrored (`remoteOnly`).
 *  • The local caches of the entry tables (source files, 文A bridges, bookmarks, the learner's media) are kept from the
 *    tables' rows (`tabled`, entry-tables.ts).
 */
export const SETTINGS_KEY = 'a:settings';

/** Rows other writers append for the app to read and delete (+ language courses through Claude, docs/LANGUAGES.md §10.1). */
export const inboxKey = (k: string): boolean =>
  k.startsWith('a:curin:') ||
  k.startsWith('a:curclaim:') ||
  k.startsWith('a:inbox:') ||
  k.startsWith('a:langin:') ||
  k.startsWith('a:langclaim:');

/** Progress of a subject or the account (a language course's progress stays a key: mergeLang). */
export const progressKey = (k: string): boolean => k === 'a:stats' || (/^s:.+:state$/.test(k) && !k.startsWith('s:lang:'));

export const legacyKey = (k: string): boolean => progressKey(k) || k === SETTINGS_KEY;

/** The connector's and the lease's rows (+ tutor mode's, docs/TUTOR_MODE.md §4): never stored on a device as they are. */
export const remoteOnly = (k: string): boolean => inboxKey(k) || k === 'a:inuse' || k.startsWith('a:tutor:');

/** The local caches of the entry tables: kept from the tables' rows, never mirrored into noema_kv. */
export const tabled = (k: string): boolean =>
  k.startsWith('a:srcfiles:') || k === 'a:bridges' || k === 'a:bookmarks' || k.startsWith('a:usermedia:');

/** Keys the key/value rows leave alone. */
export const kvSkip = (k: string): boolean => remoteOnly(k) || tabled(k) || legacyKey(k);

/** The device key of an account's key. */
export const deviceKey = (account: string, k: string): string => `noema1:${account}:${k}`;
/** The account's prefix of the device keys. */
export const accountPrefix = (account: string): string => `noema1:${account}:`;
