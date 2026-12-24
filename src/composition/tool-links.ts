/**
 * The learner's linked tools on this device (src/ports/tool.ts ToolLinks; docs/TOOL_TASKS.md §16, docs/adr/057 "The token
 * rule"): one record per tool in DeviceSecrets (encrypted on the device, never in the account's store, so never synced, backed
 * up or logged) holding the credential, the learner's host, scope and (Fabric) tenant, when it was linked and last used, and the
 * tasks that used it. A link is kept only after a test: one read-only observation of the tool through our API. Unlink wipes it.
 * The course's choice of where AWS tasks run (LocalStack or the learner's own account) is an account setting (toolPlaces:
 * subject → tool → place): it holds no secret, and follows the learner to their other devices.
 */
import { NoemaError } from '../kernel/errors.ts';
import { err, ok, type AsyncResult } from '../kernel/result.ts';
import { TOOL_CATALOG, hostProblem, type ToolCheckReport, type ToolCredential, type ToolEnvironment } from '../contracts/tool-task.ts';
import type { DeviceSecrets } from '../ports/device-secrets.ts';
import type { ToolCheckRequest, ToolLinkInfo, ToolLinkInput, ToolLinks, ToolPlace } from '../ports/tool.ts';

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
  /** the account the links belong to (each account on a shared device has its own) */
  readonly account: () => string;
  readonly now: () => number;
  /** a check through our API with this credential; null where the app has no API */
  readonly remote: ((req: ToolCheckRequest, credential: ToolCredential) => AsyncResult<ToolCheckReport>) | null;
  /** the account's settings (toolPlaces) */
  readonly settings: { get(key: string): unknown; set(key: string, value: unknown): void };
  readonly manage?: (tool?: string) => void;
}

export interface ToolLinksImpl extends ToolLinks {
  /** the credential and the host and scope kept with it, for one check (never handed to a screen) */
  credential(tool: string): Promise<{ readonly credential: ToolCredential; readonly host?: string; readonly scope?: string } | null>;
  /** a check used the link: when, and for which task */
  touch(tool: string, activityId: string): Promise<void>;
  /** every link read again (another account, or at start) */
  refresh(): Promise<void>;
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** a token as the screens may show it: its first and last characters */
export function maskSecret(s: string): string {
  return s.length >= 12 ? `${s.slice(0, 4)}…${s.slice(-4)}` : '••••';
}
/** what a link shows instead of its secret */
export function linkLabel(c: ToolCredential): string {
  if (c.kind === 'aws-keys') return c.id ? maskSecret(c.id) : '••••';
  if (c.kind === 'entra-client') return c.id ? maskSecret(c.id) : '••••';
  return maskSecret(c.secret);
}
/** when a token says it expires (a JWT's exp), in ms */
export function tokenExpiry(c: ToolCredential): number | undefined {
  if (c.kind !== 'token') return undefined;
  const parts = c.secret.split('.');
  if (parts.length !== 3 || !parts[1]) return undefined;
  try {
    const b = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const json = JSON.parse(atob(b + '='.repeat((4 - (b.length % 4)) % 4))) as unknown;
    return isObj(json) && typeof json.exp === 'number' && json.exp > 0 ? json.exp * 1000 : undefined;
  } catch {
    return undefined;
  }
}
/** "https://adb-1.2.azuredatabricks.net/?o=1#x" → "adb-1.2.azuredatabricks.net" (what a learner pastes from the address bar) */
export function hostOf(text: string): string {
  const t = text.trim().toLowerCase();
  return t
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

export function createToolLinks(d: ToolLinksDeps): ToolLinksImpl {
  const cache = new Map<string, ToolLinkInfo>();
  let localstack = LOCALSTACK_DEFAULT;
  let loadedFor: string | null = null;
  const prefix = (): string => `${d.account()}|`;
  const nameOf = (tool: string): string => `${prefix()}tool:${tool}`;
  const LS = (): string => `${prefix()}pref:localstack`;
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
  const read = async (tool: string): Promise<Kept | null> => {
    const raw = await d.secrets.get(nameOf(tool));
    if (!raw) return null;
    try {
      const v = JSON.parse(raw) as unknown;
      if (!isObj(v) || v.v !== 1 || v.tool !== tool || !isObj(v.credential) || typeof v.credential.secret !== 'string') return null;
      return v as unknown as Kept;
    } catch {
      return null;
    }
  };
  const write = async (k: Kept): Promise<void> => {
    await d.secrets.put(nameOf(k.tool), JSON.stringify(k));
    cache.set(k.tool, info(k));
  };
  const refresh = async (): Promise<void> => {
    const acc = d.account();
    const names = await d.secrets.names(`${acc}|tool:`);
    const seen = new Map<string, ToolLinkInfo>();
    for (const n of names) {
      const k = await read(n.slice(`${acc}|tool:`.length));
      if (k) seen.set(k.tool, info(k));
    }
    cache.clear();
    for (const [t, i] of seen) cache.set(t, i);
    const ls = await d.secrets.get(LS());
    localstack = (ls && originOf(ls)) ?? LOCALSTACK_DEFAULT;
    loadedFor = acc;
  };
  const fresh = async (): Promise<void> => {
    if (loadedFor !== d.account()) await refresh();
  };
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
      },
      k.credential,
    );
    return r.ok ? ok(undefined) : r;
  };
  const places = (): Record<string, Record<string, ToolPlace>> => {
    const v = d.settings.get('toolPlaces');
    const out: Record<string, Record<string, ToolPlace>> = {};
    if (isObj(v))
      for (const [s, m] of Object.entries(v))
        if (isObj(m)) for (const [t, p] of Object.entries(m)) if (p === 'emulator' || p === 'account') (out[s] ??= {})[t] = p;
    return out;
  };
  void refresh().catch(() => undefined);
  return {
    async list() {
      await refresh();
      return [...cache.values()].sort((a, b) => a.tool.localeCompare(b.tool));
    },
    has: tool => loadedFor === d.account() && cache.has(tool),
    async link(tool, input) {
      await fresh();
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
      const before = await read(tool);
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
      await write(k);
      return ok(info(k));
    },
    async test(tool) {
      await fresh();
      const k = await read(tool);
      if (!k) return err(new NoemaError('tool.credential_missing', 'link your own account first'));
      const t = await probe(tool, k);
      if (!t.ok) return t;
      const k2: Kept = { ...k, lastUsedAt: d.now() };
      await write(k2);
      return ok(info(k2));
    },
    async unlink(tool) {
      await d.secrets.remove(nameOf(tool));
      cache.delete(tool);
    },
    localstack: () => localstack,
    async setLocalstack(url) {
      const o = originOf(url);
      if (!o) return false;
      await d.secrets.put(LS(), o);
      localstack = o;
      return true;
    },
    place: (subject, tool) => places()[subject]?.[tool] ?? null,
    setPlace(subject, tool, place) {
      const all = places();
      const m = Object.fromEntries(Object.entries(all[subject] ?? {}).filter(([k]) => k !== tool));
      if (place) m[tool] = place;
      const next = Object.fromEntries(Object.entries(all).filter(([k]) => k !== subject));
      d.settings.set('toolPlaces', Object.keys(m).length ? { ...next, [subject]: m } : next);
    },
    places,
    ...(d.manage ? { manage: d.manage } : {}),
    remote: () => d.remote !== null,
    async credential(tool) {
      await fresh();
      const k = await read(tool);
      return k ? { credential: k.credential, ...(k.host ? { host: k.host } : {}), ...(k.scope ? { scope: k.scope } : {}) } : null;
    },
    async touch(tool, activityId) {
      const k = await read(tool);
      if (!k) return;
      await write({ ...k, lastUsedAt: d.now(), usedBy: [activityId, ...k.usedBy.filter(a => a !== activityId)].slice(0, USED_KEPT) });
    },
    refresh,
  };
}
