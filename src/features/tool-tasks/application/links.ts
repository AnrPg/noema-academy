/**
 * The learner's linked tools on this device, as an application service (src/ports/tool.ts ToolLinks; docs/TOOL_TASKS.md §16,
 * docs/adr/057 "The token rule"; review T15). It works over ports only:
 *   · DeviceSecrets (src/ports/device-secrets.ts): one record per account and tool, `<account>|tool:<tool>`, encrypted on the
 *     device, never in the account's store (so never synced, backed up or logged): the credential, the learner's host, scope and
 *     (Fabric) tenant, when it was linked and last used, the tasks that used it; and `<account>|pref:localstack`, LocalStack's
 *     endpoint on this device;
 *   · ToolPlaces (src/ports/tool-places.ts): each course's choice, an account setting written in one step;
 *   · `remote`: a check through our API with one credential (learn.check_tool_task), the test of a link.
 * Every record belongs to ONE account (review T12): with no account open nothing is kept, another account's records are never
 * read, and `wipe(account)` removes all of one account's (Log out on a shared device). A link is kept only after a test: one
 * read-only observation of the tool. Unlink wipes it. A device store that fails (a private window, a full disk, IndexedDB
 * blocked) answers storage.unavailable or storage.quota, which the screens turn into words (review T18).
 * Opening Settings › Accounts is the screens' business, never this service's or its port's: the runtime gets it as an option
 * (src/composition/tools-piece.ts, review T15).
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { err, ok, type AsyncResult } from '../../../kernel/result.ts';
import {
  TOOL_CATALOG,
  hostProblem,
  type ToolCheckReport,
  type ToolCredential,
  type ToolEnvironment,
} from '../../../contracts/tool-task.ts';
import type { DeviceSecrets } from '../../../ports/device-secrets.ts';
import type { ToolPlaces } from '../../../ports/tool-places.ts';
import type { ToolCheckRequest, ToolLinkInfo, ToolLinkInput, ToolLinks } from '../../../ports/tool.ts';

/** LocalStack where the learner runs it by default (docs/TOOL_TASKS.md §5) */
export const LOCALSTACK_DEFAULT = 'http://localhost:4566';
/** the tasks a link remembers having checked */
const USED_KEPT = 50;
/** the activity id of a link's test (learn.check_tool_task needs one) */
export const LINK_TEST_ACTIVITY = 'link-test';

interface Kept {
  readonly v: 1;
  readonly tool: string;
  readonly credential: ToolCredential;
  readonly host?: string;
  readonly scope?: string;
  readonly linkedAt: number;
  readonly expiresAt?: number;
  readonly lastUsedAt?: number;
  readonly usedBy: readonly string[];
}

export interface ToolLinksDeps {
  readonly secrets: DeviceSecrets;
  /** the account the links belong to (each account on a shared device has its own), or null when none is open */
  readonly account: () => string | null;
  readonly now: () => number;
  /** a check through our API with this credential; null where the app has no API */
  readonly remote: ((req: ToolCheckRequest, credential: ToolCredential) => AsyncResult<ToolCheckReport>) | null;
  /** the courses' choices */
  readonly places: ToolPlaces;
}

/** the service: ToolLinks for the screens, and what the gateway needs for one check */
export interface ToolLinksService extends Omit<ToolLinks, 'manage'> {
  /** the credential and the host and scope kept with it, for one check (never handed to a screen) */
  credential(tool: string): Promise<{ readonly credential: ToolCredential; readonly host?: string; readonly scope?: string } | null>;
  /** a check used the link: when, and for which task */
  touch(tool: string, activityId: string): Promise<void>;
  /** every link of the open account read again */
  refresh(): Promise<void>;
  /** removes every record of one account from this device (its links and its LocalStack address) → how many */
  wipe(account: string): Promise<number>;
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** a token as the screens may show it: its first and last characters */
export function maskSecret(s: string): string {
  return s.length >= 12 ? `${s.slice(0, 4)}…${s.slice(-4)}` : '••••';
}
/** what a link shows instead of its secret */
export function linkLabel(c: ToolCredential): string {
  if (c.kind === 'aws-keys' || c.kind === 'entra-client') return c.id ? maskSecret(c.id) : '••••';
  return maskSecret(c.secret);
}
/** base64url → text (atob of the platform: browsers and Node both have it) */
const b64 = (s: string): string => {
  const b = s.replace(/-/g, '+').replace(/_/g, '/');
  return atob(b + '='.repeat((4 - (b.length % 4)) % 4));
};
/** when a token says it expires (a JWT's exp), in ms */
export function tokenExpiry(c: ToolCredential): number | undefined {
  if (c.kind !== 'token') return undefined;
  const parts = c.secret.split('.');
  if (parts.length !== 3 || !parts[1]) return undefined;
  try {
    const json = JSON.parse(b64(parts[1])) as unknown;
    return isObj(json) && typeof json.exp === 'number' && json.exp > 0 ? json.exp * 1000 : undefined;
  } catch {
    return undefined;
  }
}
/** "https://adb-1.2.azuredatabricks.net/?o=1#x" → "adb-1.2.azuredatabricks.net" (what a learner pastes from the address bar) */
export function hostOf(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/^[a-z][a-z0-9+.-]*:\/\//, '')
    .replace(/[/?#].*$/, '')
    .replace(/\.$/, '');
}
/** an http(s) origin, nothing more (LocalStack's endpoint); null when it is not one */
export function originOf(url: string): string | null {
  try {
    const u = new URL(url.trim());
    if (!/^https?:$/.test(u.protocol) || u.username || u.password || (u.pathname !== '/' && u.pathname !== '') || u.search || u.hash)
      return null;
    return u.origin;
  } catch {
    return null;
  }
}

/** the environment a link is tested in: the tool's first one observed through our API */
const accountEnvironment = (tool: string): ToolEnvironment | null =>
  TOOL_CATALOG[tool]?.environments.find(e => e.where === 'api')?.id ?? null;

/** what is wrong with a link's input, or null (the same checks the server makes) */
export function linkProblem(tool: string, input: ToolLinkInput): string | null {
  const d = TOOL_CATALOG[tool];
  if (!d) return 'plugin.unknown';
  const c = input.credential;
  if (!c.secret.trim()) return 'secret';
  if (tool === 'aws@1' && (c.kind !== 'aws-keys' || !c.id || !/^[A-Z0-9]{16,128}$/.test(c.id))) return 'id';
  if (c.kind === 'entra-client' && !(c.id && c.tenant)) return 'tenant';
  if (d.learnerHost && (input.host === undefined || hostProblem(input.host, d.apiHosts))) return 'host';
  if (input.scope !== undefined && d.scopePattern && !new RegExp(d.scopePattern).test(input.scope)) return 'scope';
  return null;
}

/** the DOMException names a store (IndexedDB, WebCrypto) throws when it cannot be used here: private mode, blocked site data, a
    closed or upgraded database, a key that cannot open a value */
const STORE_FAILURES: ReadonlySet<string> = new Set([
  'InvalidStateError',
  'SecurityError',
  'UnknownError',
  'NotFoundError',
  'NotAllowedError',
  'NotSupportedError',
  'TransactionInactiveError',
  'ReadOnlyError',
  'VersionError',
  'AbortError',
  'DataError',
  'DataCloneError',
  'OperationError',
  'InvalidAccessError',
]);

/** a thrown failure as the error the screens have words for (review 2 U13): a NoemaError as it is; the store's own refusals
    (a DOMException by its name) as storage.quota or storage.unavailable; anything else — a bug — as `fallback`
    (internal.unexpected: the screens say the generic words and the cause is logged, never "the browser does not keep keys") */
export function storageError(thrown: unknown, fallback: 'internal.unexpected' | 'storage.unavailable' = 'internal.unexpected'): NoemaError {
  if (thrown instanceof NoemaError) return thrown;
  const name = isObj(thrown) && typeof thrown.name === 'string' ? thrown.name : '';
  if (name === 'QuotaExceededError') return new NoemaError('storage.quota', 'the device has no room left for the key', { cause: thrown });
  if (STORE_FAILURES.has(name) || fallback === 'storage.unavailable')
    return new NoemaError('storage.unavailable', 'the device’s store of keys cannot be used here', { cause: thrown });
  return NoemaError.from(thrown, fallback);
}

export function createToolLinksService(d: ToolLinksDeps): ToolLinksService {
  const cache = new Map<string, ToolLinkInfo>();
  let localstack = LOCALSTACK_DEFAULT;
  let loadedFor: string | null = null;
  const nameOf = (acc: string, tool: string): string => `${acc}|tool:${tool}`;
  const LS = (acc: string): string => `${acc}|pref:localstack`;
  const info = (k: Kept): ToolLinkInfo => ({
    tool: k.tool,
    kind: k.credential.kind,
    label: linkLabel(k.credential),
    ...(k.host ? { host: k.host } : {}),
    ...(k.scope ? { scope: k.scope } : {}),
    ...(k.credential.tenant ? { tenant: k.credential.tenant } : {}),
    linkedAt: k.linkedAt,
    ...(k.expiresAt ? { expiresAt: k.expiresAt } : {}),
    ...(k.lastUsedAt ? { lastUsedAt: k.lastUsedAt } : {}),
    usedBy: [...k.usedBy],
  });
  /** a store call, its failure as storage.* */
  const store = async <T>(f: () => Promise<T>): Promise<T> => {
    try {
      return await f();
    } catch (thrown) {
      throw storageError(thrown, 'storage.unavailable'); // a call of the store itself: whatever it throws, it cannot be used
    }
  };
  const read = async (acc: string, tool: string): Promise<Kept | null> => {
    const raw = await store(() => d.secrets.get(nameOf(acc, tool)));
    if (!raw) return null;
    try {
      const v = JSON.parse(raw) as unknown;
      if (!isObj(v) || v.v !== 1 || v.tool !== tool || !isObj(v.credential) || typeof v.credential.secret !== 'string') return null;
      return v as unknown as Kept;
    } catch {
      return null;
    }
  };
  const write = async (acc: string, k: Kept): Promise<void> => {
    await store(() => d.secrets.put(nameOf(acc, k.tool), JSON.stringify(k)));
    if (loadedFor === acc) cache.set(k.tool, info(k));
  };
  const refresh = async (): Promise<void> => {
    const acc = d.account();
    cache.clear();
    localstack = LOCALSTACK_DEFAULT;
    loadedFor = null;
    if (!acc) return;
    const names = await store(() => d.secrets.names(`${acc}|tool:`));
    const seen = new Map<string, ToolLinkInfo>();
    for (const n of names) {
      const k = await read(acc, n.slice(`${acc}|tool:`.length));
      if (k) seen.set(k.tool, info(k));
    }
    for (const [t, i] of seen) cache.set(t, i);
    const ls = await store(() => d.secrets.get(LS(acc)));
    localstack = (ls && originOf(ls)) ?? LOCALSTACK_DEFAULT;
    loadedFor = acc;
  };
  /** the open account, its records read; err when none is open */
  const accountNow = async (): Promise<string | null> => {
    const acc = d.account();
    if (acc && loadedFor !== acc) await refresh();
    return acc;
  };
  const noAccount = (): NoemaError => new NoemaError('auth.not_signed_in', 'linked tools belong to an account: open one first');
  /** one read-only observation with this link (the test) */
  const probe = async (tool: string, k: Omit<Kept, 'v' | 'linkedAt' | 'usedBy'>): AsyncResult<void> => {
    const env = accountEnvironment(tool);
    const first = TOOL_CATALOG[tool]?.observes[0];
    if (!env || !first) return err(new NoemaError('plugin.unknown', `no account environment for ${tool}`, { params: { tool } }));
    if (!d.remote) return err(new NoemaError('dependency.unavailable', 'checks of an own account need our API'));
    const r = await d.remote(
      {
        activityId: LINK_TEST_ACTIVITY,
        tool,
        environment: env,
        ...(tool === 'aws@1' ? { region: 'us-east-1' } : {}),
        ...(k.host ? { host: k.host } : {}),
        ...(k.scope ? { scope: k.scope } : {}),
        assertions: [{ id: 'linked', path: first, op: 'exists' }],
        hintsUsed: 0,
        probe: true, // a light test: no event, no audit (review T19)
      },
      k.credential,
    );
    return r.ok ? ok(undefined) : r;
  };
  const guarded = async <T>(f: () => AsyncResult<T>): AsyncResult<T> => {
    try {
      return await f();
    } catch (thrown) {
      return err(storageError(thrown));
    }
  };
  void refresh().catch(() => undefined);
  return {
    async list() {
      await refresh();
      return [...cache.values()].sort((a, b) => a.tool.localeCompare(b.tool));
    },
    has: tool => !!loadedFor && loadedFor === d.account() && cache.has(tool),
    link: (tool, input) =>
      guarded(async () => {
        const acc = await accountNow();
        if (!acc) return err(noAccount());
        const problem = linkProblem(tool, input);
        if (problem)
          return err(
            new NoemaError('input.invalid', `the link of ${tool} is not complete`, { params: { rule: 'tool.link', field: problem } }),
          );
        const exp = tokenExpiry(input.credential);
        const t = await probe(tool, {
          tool,
          credential: input.credential,
          ...(input.host ? { host: input.host } : {}),
          ...(input.scope ? { scope: input.scope } : {}),
        });
        if (!t.ok) return t;
        const before = await read(acc, tool);
        const k: Kept = {
          v: 1,
          tool,
          credential: input.credential,
          ...(input.host ? { host: input.host } : {}),
          ...(input.scope ? { scope: input.scope } : {}),
          linkedAt: d.now(),
          ...(exp ? { expiresAt: exp } : {}),
          lastUsedAt: d.now(),
          usedBy: before?.usedBy ?? [],
        };
        await write(acc, k);
        return ok(info(k));
      }),
    test: tool =>
      guarded(async () => {
        const acc = await accountNow();
        if (!acc) return err(noAccount());
        const k = await read(acc, tool);
        if (!k) return err(new NoemaError('tool.credential_missing', 'link your own account first'));
        const t = await probe(tool, k);
        if (!t.ok) return t;
        const k2: Kept = { ...k, lastUsedAt: d.now() };
        await write(acc, k2);
        return ok(info(k2));
      }),
    async unlink(tool) {
      const acc = d.account();
      if (!acc) return;
      await store(() => d.secrets.remove(nameOf(acc, tool)));
      if (loadedFor === acc) cache.delete(tool);
    },
    localstack: () => localstack,
    async setLocalstack(url) {
      const o = originOf(url);
      const acc = d.account();
      if (!o) return false;
      if (acc) await store(() => d.secrets.put(LS(acc), o));
      localstack = o;
      return true;
    },
    place: (subject, tool) => d.places.all()[subject]?.[tool] ?? null,
    setPlace(subject, tool, place) {
      d.places.set(subject, tool, place);
    },
    places: () => d.places.all(),
    remote: () => d.remote !== null,
    async credential(tool) {
      const acc = await accountNow();
      if (!acc) return null;
      const k = await read(acc, tool);
      return k ? { credential: k.credential, ...(k.host ? { host: k.host } : {}), ...(k.scope ? { scope: k.scope } : {}) } : null;
    },
    async touch(tool, activityId) {
      const acc = d.account();
      if (!acc) return;
      const k = await read(acc, tool);
      if (!k) return;
      await write(acc, { ...k, lastUsedAt: d.now(), usedBy: [activityId, ...k.usedBy.filter(a => a !== activityId)].slice(0, USED_KEPT) });
    },
    refresh,
    async wipe(account) {
      if (!account) return 0; // never every account's
      const n = await store(() => d.secrets.removeAll(`${account}|`));
      if (loadedFor === account) await refresh();
      return n;
    },
  };
}
