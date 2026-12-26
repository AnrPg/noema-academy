/**
 * AuthAdmin in memory (plan S1-SSO, docs/adr/079): accounts by e-mail address, sessions as opaque tokens, the providers
 * a test switches on, SAML providers by id. Tests and a server without Supabase Auth's admin key use it; the latter
 * keeps nothing across restarts, so noema-api uses it only when NOEMA_AUTH_URL is unset (a development server).
 */
import type { AuthAdmin } from '../../ports/sso.ts';

export interface MemoryAuthAdmin extends AuthAdmin {
  /** the accounts, by address */
  readonly accounts: ReadonlyMap<string, string>;
  /** the sessions issued, newest last */
  readonly sessions: readonly { readonly personId: string; readonly accessToken: string }[];
  readonly saml: ReadonlyMap<string, { readonly domains: readonly string[] }>;
  setProviders(p: readonly string[]): void;
}

export function memoryAuthAdmin(o: { readonly now: () => number; readonly providers?: readonly string[] }): MemoryAuthAdmin {
  const accounts = new Map<string, string>();
  const sessions: { personId: string; accessToken: string }[] = [];
  const saml = new Map<string, { domains: readonly string[] }>();
  let providers = [...(o.providers ?? ['google', 'azure', 'sso'])];
  let n = 0;
  return {
    accounts,
    sessions,
    saml,
    setProviders: p => {
      providers = [...p];
    },
    ensureAccount(a) {
      const k = a.email.toLowerCase();
      const found = accounts.get(k);
      if (found) return Promise.resolve({ personId: found, created: false });
      const id = `acct-${String(++n).padStart(4, '0')}`;
      accounts.set(k, id);
      return Promise.resolve({ personId: id, created: true });
    },
    session(personId) {
      const t = {
        accessToken: `at-${personId}-${String(++n)}`,
        refreshToken: `rt-${personId}-${String(n)}`,
        expiresAt: o.now() + 3600_000,
      };
      sessions.push({ personId, accessToken: t.accessToken });
      return Promise.resolve(t);
    },
    providers: () => Promise.resolve([...providers].sort()),
    registerSaml(p) {
      const id = p.providerId ?? `saml-${String(++n)}`;
      saml.set(id, { domains: p.domains });
      return Promise.resolve(id);
    },
  };
}
