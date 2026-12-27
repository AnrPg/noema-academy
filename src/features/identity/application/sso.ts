/**
 * Single sign-on and children's sign-in on the operation bus (plan S1-SSO, docs/adr/079): a school's connections
 * (iam.configure_sso, get_sso_status, test_sso), which sign-in an address uses before anyone is signed in (iam.find_sso),
 * and the children's cards of a class (iam.issue_child_credentials, print_login_cards, reset_child_credential) with the
 * class's sign-in page and the sign-in itself (iam.child_sign_in_page, child_sign_in).
 *
 *  · Supabase Auth (GoTrue) signs people in, as before (ADR 006): the app keeps which verified e-mail domains go to which
 *    connection, checks the provider's metadata, registers a SAML provider with GoTrue's admin API, and issues a GoTrue
 *    session to a child who signed in with a card (AuthAdmin). Google and Microsoft are GoTrue's own providers, switched
 *    on by the operator (docs/API_SERVER.md "Single sign-on"); the test says when one is not.
 *  · A connection's domains route sign-ins only once proved by a DNS TXT record (the same record as the tenant's own
 *    domain, ADR 076), and never a public mail service; a domain belongs to one connection of all tenants.
 *  · A connection's OIDC client secret is sealed with the server's key (SecretBox) and never shown again. A SCIM token is
 *    shown once and kept as its SHA-256; issuing one makes the connection's roster source of kind `scim`.
 *  · Children's cards: a teacher of the class or a manager issues, prints and resets them; the sign-in checks, counts and
 *    locks in one statement of the database (inst.child_sign_in).
 *  · The tenant's switch `sso` (docs/adr/016): off, these are refused with the reason switched_off (the questions of
 *    callers who are nobody yet answer nothing), and the data stays.
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { err, ok, type Result } from '../../../kernel/result.ts';
import { fromBase64, sha256Hex, toBase64 } from '../../../kernel/bytes.ts';
import type { CloudEvent } from '../../../contracts/events/cloudevents.ts';
import { domainRecordName, domainRecordValue } from '../../../contracts/school.ts';
import { MANAGERS, holds, type Tenant } from '../../../contracts/tenancy.ts';
import {
  CHILD_LIMITS,
  GOTRUE_PROVIDER,
  PICTURES,
  SSO_LIMITS,
  childSignInPath,
  signInClientKey,
  type ChildCredential,
  type ChildCredentialKind,
  type ScimToken,
  type SsoCheck,
  type SsoConnection,
  type SsoDomain,
  type SsoKind,
  type SsoRole,
  type SsoRule,
  type SsoSettings,
} from '../../../contracts/sso.ts';
import type { RosterSource } from '../../../contracts/roster.ts';
import type { DnsTxt } from '../../../ports/dns.ts';
import type { AuthAdmin, MetadataReader, SecretBox } from '../../../ports/sso.ts';
import type { TenancyTx, TenancyUnitOfWork } from '../../../ports/tenancy.ts';
import { audited, check } from './access.ts';
import { featureOn, switchedOff } from '../../org/application/features.ts';
import { domainToken } from '../../org/domain/branding.ts';
import type { CallContext, OperationBus } from '../../platform/application/operation-bus.ts';
import { oidcChecks, passed, samlChecks, ssoDomain } from '../domain/sso-checks.ts';
import { cardNameOf, cleanCardName, newClassCode, newPictures, newQrSecret, pictureNames, picturesOf } from '../domain/sso-cards.ts';

export interface SsoDeps {
  readonly transact: TenancyUnitOfWork;
  readonly now: () => number;
  readonly newId: () => string;
  readonly random: (n: number) => Uint8Array;
  readonly dns: DnsTxt;
  readonly auth: AuthAdmin;
  /** seals an OIDC client secret (null: NOEMA_SECRETS_KEY unset, and none is kept) */
  readonly secrets: SecretBox | null;
  /** reads a provider's metadata (pinned: https to public addresses only) */
  readonly metadata: MetadataReader;
  /** the address SCIM clients call (e.g. https://api.noema-academy.com/scim/v2) */
  readonly scimUrl: string;
}

/** who asks before anyone is signed in */
const NOBODY = 'anonymous';
const iso = (t: number): string => new Date(t).toISOString();
const safeId = (prefix: string, raw: string): string => `${prefix}${raw.replace(/[^A-Za-z0-9_-]/g, '')}`;
const notFound = (entity: string, id?: string): NoemaError =>
  new NoemaError('state.not_found', `no ${entity}${id ? ` ${id}` : ''}`, { params: { entity, ...(id ? { id } : {}) } });
export const ssoRule = (r: SsoRule, extra: Record<string, unknown> = {}): NoemaError =>
  new NoemaError('input.constraint', `refused: ${r}`, { params: { rule: r, ...extra } });
const stale = (revision: number): NoemaError =>
  new NoemaError('state.stale_revision', `it is at revision ${String(revision)}`, { params: { revision } });
const b64url = (b: Uint8Array): string => toBase64(b).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

const settingsOut = (s: SsoSettings): Record<string, unknown> => {
  switch (s.kind) {
    case 'google':
      return s.hostedDomain !== null ? { hostedDomain: s.hostedDomain } : {};
    case 'microsoft':
      return s.tenant !== null ? { directoryTenant: s.tenant } : {};
    case 'saml':
      return {
        ...(s.providerId !== null ? { providerId: s.providerId } : {}),
        saml: { ...(s.metadataUrl !== null ? { metadataUrl: s.metadataUrl } : {}), metadataGiven: s.metadataXml !== null },
      };
    case 'oidc':
      return { oidc: { issuer: s.issuer, clientId: s.clientId, secretKept: s.secretSealed !== null } };
  }
};

export const connectionView = (
  c: SsoConnection,
  o: { providersOn: readonly string[]; scimUrl: string; tokens: readonly ScimToken[]; token?: string },
): Record<string, unknown> => ({
  id: c.id,
  tenantId: c.tenantId,
  kind: c.kind,
  name: c.name,
  status: c.status,
  domains: c.domains.map(d => ({
    domain: d.domain,
    verified: d.verifiedAt !== null,
    record: { type: 'TXT', name: domainRecordName(d.domain), value: domainRecordValue(d.token) },
    ...(d.verifiedAt !== null ? { verifiedAt: iso(d.verifiedAt) } : {}),
  })),
  defaultRole: c.defaultRole,
  provider: GOTRUE_PROVIDER[c.kind],
  providerOn: o.providersOn.includes(GOTRUE_PROVIDER[c.kind]),
  ...settingsOut(c.settings),
  ...(c.lastTest ? { lastTest: { at: iso(c.lastTest.at), ok: c.lastTest.ok, checks: c.lastTest.checks } } : {}),
  scim: {
    url: o.scimUrl,
    tokens: o.tokens.map(t => ({
      prefix: t.prefix,
      createdAt: iso(t.createdAt),
      ...(t.lastUsedAt !== null ? { lastUsedAt: iso(t.lastUsedAt) } : {}),
      ...(t.revokedAt !== null ? { revokedAt: iso(t.revokedAt) } : {}),
    })),
    ...(o.token ? { token: o.token } : {}),
  },
  updatedAt: iso(c.updatedAt),
  revision: c.revision,
});

const cardView = (c: ChildCredential, code: string | null, now: number): Record<string, unknown> => ({
  personId: c.personId,
  cardName: c.cardName,
  pictures: pictureNames(c.pictures),
  ...(code !== null ? { qrPath: childSignInPath(code, c.qrSecret) } : {}),
  version: c.version,
  locked: c.lockedUntil !== null && c.lockedUntil > now,
  ...(c.lockedUntil !== null && c.lockedUntil > now ? { lockedUntil: iso(c.lockedUntil) } : {}),
  ...(c.lastSignInAt !== null ? { lastSignInAt: iso(c.lastSignInAt) } : {}),
});

interface ConfigureInput {
  tenantId: string;
  connectionId?: string;
  revision?: number;
  kind: SsoKind;
  name: string;
  status?: 'active' | 'disabled';
  domains?: string[];
  defaultRole?: SsoRole;
  saml?: { metadataUrl?: string; metadataXml?: string };
  oidc?: { issuer: string; clientId: string; clientSecret?: string };
  google?: { hostedDomain?: string };
  microsoft?: { directoryTenant?: string };
  scim?: 'issue' | 'revoke';
}

export function handleSsoOperations(bus: OperationBus, d: SsoDeps): void {
  const event = (ctx: CallContext, type: string, subject: string, tenant: string, data: unknown): CloudEvent => ({
    specversion: '1.0',
    id: d.newId(),
    source: '/noema/iam',
    type,
    subject,
    time: iso(d.now()),
    datacontenttype: 'application/json',
    tenantid: tenant,
    ...(ctx.correlationId ? { correlationid: ctx.correlationId } : {}),
    data,
  });
  const emit = async (tx: TenancyTx, e: CloudEvent): Promise<string[]> => {
    await tx.outbox.append([e]);
    return [e.id];
  };
  const denied = (tx: TenancyTx, ctx: CallContext, tenantId: string, op: string, target: string | null, reason: string) =>
    tx.audit.append(
      { tenantId, action: op, target, outcome: 'denied', reasons: [reason], correlationId: ctx.correlationId ?? null },
      d.now(),
    );
  const refuse = async (tx: TenancyTx, ctx: CallContext, tenantId: string, op: string, target: string | null, r: SsoRule, extra = {}) => {
    await denied(tx, ctx, tenantId, op, target, r);
    return err(ssoRule(r, extra));
  };
  const providersOn = (): Promise<readonly string[]> => d.auth.providers().catch(() => []);

  /** a member allowed `action` in the tenant, the switch on, and (a write) not being erased */
  const gate = async (
    tx: TenancyTx,
    ctx: CallContext,
    op: string,
    tenantId: string,
    action: 'tenant.read' | 'tenant.update',
    write: boolean,
  ): Promise<Result<Tenant>> => {
    const now = d.now();
    const allowed = await check(tx, ctx.principal.id, action, { tenantId }, { now }, 'tenant', ctx.correlationId);
    if (!allowed.ok) return allowed;
    if (!(await featureOn(tx, tenantId, 'sso'))) {
      await denied(tx, ctx, tenantId, op, null, 'switched_off');
      return err(switchedOff(op));
    }
    if (write && !(await tx.classroom.writable(tenantId))) {
      await denied(tx, ctx, tenantId, op, null, 'erasing');
      return err(ssoRule('erasing'));
    }
    return ok(allowed.value.tenant as Tenant);
  };

  // ── connections ──────────────────────────────────────────────────────────────────────────────────────────────────
  bus.handle('iam.configure_sso', async (input: ConfigureInput, ctx) => {
    const person = ctx.principal.id;
    const on = await providersOn();
    // a client secret is sealed before the unit of work (WebCrypto is asynchronous, the database need not wait)
    let sealed: string | null | undefined;
    if (input.oidc?.clientSecret !== undefined) {
      if (!d.secrets) return err(ssoRule('secret_unsealable'));
      sealed = await d.secrets.seal(input.oidc.clientSecret);
    }
    return d.transact(person, async tx => {
      const op = 'iam.configure_sso';
      const g = await gate(tx, ctx, op, input.tenantId, 'tenant.update', true);
      if (!g.ok) return g;
      const now = d.now();
      const was = input.connectionId !== undefined ? await tx.sso.connection(input.tenantId, input.connectionId) : null;
      if (input.connectionId !== undefined && !was) return err(notFound('sso_connection', input.connectionId));
      if (was && input.revision !== was.revision) return err(stale(was.revision));
      if (was && was.kind !== input.kind) return refuse(tx, ctx, input.tenantId, op, was.id, 'kind_changed');
      if (!was && (await tx.sso.connections(input.tenantId)).length >= SSO_LIMITS.maxConnections)
        return refuse(tx, ctx, input.tenantId, op, null, 'too_many_connections', { max: SSO_LIMITS.maxConnections });
      // the domains: each a host name, never a public mail service; a kept one keeps its token and its proof
      let domains: SsoDomain[] = [...(was?.domains ?? [])];
      if (input.domains !== undefined) {
        const next: SsoDomain[] = [];
        for (const raw of input.domains) {
          const dom = ssoDomain(raw);
          if (dom === null) return refuse(tx, ctx, input.tenantId, op, null, 'domain_invalid', { domain: raw.slice(0, 253) });
          if (dom === 'public') return refuse(tx, ctx, input.tenantId, op, null, 'domain_public', { domain: raw.slice(0, 253) });
          if (next.some(x => x.domain === dom)) continue;
          next.push(domains.find(x => x.domain === dom) ?? { domain: dom, token: domainToken(d.random(24)), verifiedAt: null });
        }
        if (next.length > SSO_LIMITS.maxDomains)
          return refuse(tx, ctx, input.tenantId, op, null, 'too_many_domains', { max: SSO_LIMITS.maxDomains });
        domains = next;
      }
      // the provider's settings
      let settings: SsoSettings;
      switch (input.kind) {
        case 'google': {
          const w = was?.settings.kind === 'google' ? was.settings : null;
          const hd = input.google?.hostedDomain !== undefined ? ssoDomain(input.google.hostedDomain) : (w?.hostedDomain ?? null);
          if (hd === 'public' || (input.google?.hostedDomain !== undefined && hd === null))
            return refuse(tx, ctx, input.tenantId, op, null, 'domain_invalid');
          settings = { kind: 'google', hostedDomain: hd };
          break;
        }
        case 'microsoft': {
          const w = was?.settings.kind === 'microsoft' ? was.settings : null;
          settings = { kind: 'microsoft', tenant: input.microsoft?.directoryTenant ?? w?.tenant ?? null };
          break;
        }
        case 'saml': {
          const w = was?.settings.kind === 'saml' ? was.settings : null;
          const metadataUrl = input.saml?.metadataUrl ?? (input.saml?.metadataXml !== undefined ? null : (w?.metadataUrl ?? null));
          const metadataXml = input.saml?.metadataXml ?? (input.saml?.metadataUrl !== undefined ? null : (w?.metadataXml ?? null));
          if (metadataUrl === null && metadataXml === null) return refuse(tx, ctx, input.tenantId, op, null, 'metadata_missing');
          settings = { kind: 'saml', metadataUrl, metadataXml, providerId: w?.providerId ?? null };
          break;
        }
        case 'oidc': {
          const w = was?.settings.kind === 'oidc' ? was.settings : null;
          const issuer = input.oidc?.issuer ?? w?.issuer;
          const clientId = input.oidc?.clientId ?? w?.clientId;
          if (!issuer || !clientId) return refuse(tx, ctx, input.tenantId, op, null, 'metadata_missing');
          const next = issuer.replace(/\/+$/, '');
          // a kept client secret is the old issuer's: a new issuer gets it only given again (phase-4 review S1-04)
          const kept = w !== null && w.issuer === next ? w.secretSealed : null;
          settings = { kind: 'oidc', issuer: next, clientId, secretSealed: sealed ?? kept };
          break;
        }
      }
      const status = input.status ?? was?.status ?? 'active';
      const base: SsoConnection = {
        id: was?.id ?? safeId('sso_', d.newId()),
        tenantId: input.tenantId,
        kind: input.kind,
        name: input.name.replace(/\s+/g, ' ').trim(),
        status,
        domains,
        settings,
        defaultRole: input.defaultRole ?? was?.defaultRole ?? 'learner',
        lastTest: was?.lastTest ?? null,
        createdAt: was?.createdAt ?? now,
        updatedBy: person,
        updatedAt: now,
        revision: (was?.revision ?? 0) + 1,
      };
      const fields = was
        ? (['name', 'status', 'domains', 'settings', 'defaultRole'] as const).filter(
            f => JSON.stringify(base[f]) !== JSON.stringify(was[f]),
          )
        : ['created'];
      if (was && !fields.length && input.scim === undefined && sealed === undefined) {
        const tokens = await tx.sso.scimTokens(was.tenantId, was.id);
        return ok({ data: connectionView(was, { providersOn: on, scimUrl: d.scimUrl, tokens }), noop: true });
      }
      // SCIM's refusals come before anything is kept (a unit of work commits what it did before a refusal)
      if (input.scim === 'issue') {
        if (status !== 'active') return refuse(tx, ctx, input.tenantId, op, base.id, 'scim_needs_active');
        const live = was ? (await tx.sso.scimTokens(base.tenantId, base.id)).filter(t => t.revokedAt === null) : [];
        if (live.length >= SSO_LIMITS.maxScimTokens)
          return refuse(tx, ctx, input.tenantId, op, base.id, 'scim_tokens_full', { max: SSO_LIMITS.maxScimTokens });
      }
      try {
        if (!(await tx.sso.saveConnection(base, was?.revision ?? 0))) return err(stale(was?.revision ?? 0));
      } catch (e) {
        if (NoemaError.from(e).params['rule'] === 'domain_taken') return refuse(tx, ctx, input.tenantId, op, base.id, 'domain_taken');
        throw e;
      }
      // SCIM: a token shown once (its connection's roster source made with the first), or every live one revoked
      let token: string | undefined;
      if (input.scim === 'revoke') await tx.sso.revokeScimTokens(base.tenantId, base.id, now);
      if (input.scim === 'issue') {
        token = `nscim_${b64url(d.random(32))}`;
        await tx.sso.addScimToken({
          id: safeId('scim_', d.newId()),
          tenantId: base.tenantId,
          connectionId: base.id,
          hash: sha256Hex(token),
          prefix: token.slice(0, 12),
          createdBy: person,
          createdAt: now,
          lastUsedAt: null,
          revokedAt: null,
        });
        const sources = await tx.roster.sources(base.tenantId);
        if (!sources.some(s => s.settings.kind === 'scim' && s.settings.connectionId === base.id)) {
          const s: RosterSource = {
            id: safeId('rsrc_', d.newId()),
            tenantId: base.tenantId,
            kind: 'scim',
            name: base.name,
            settings: { kind: 'scim', connectionId: base.id },
            secretSealed: null,
            parentUnitId: null,
            everyHours: null,
            autoApply: true,
            status: 'active',
            connectedBy: person,
            createdAt: now,
            updatedAt: now,
            lastSyncAt: null,
            lastRunId: null,
            lastError: null,
            revision: 1,
            failures: 0,
            lastTriedAt: null,
            pausedBy: null,
          };
          await tx.roster.saveSource(s, 0);
        }
      }
      await audited(tx, ctx, now, input.tenantId, op, base.id, [...fields, ...(input.scim ? [`scim_${input.scim}`] : [])]);
      const events = await emit(
        tx,
        event(ctx, 'noema.iam.SsoConfigured.v1', base.id, base.tenantId, {
          tenantId: base.tenantId,
          connectionId: base.id,
          kind: base.kind,
          revision: base.revision,
          fields: [...fields, ...(input.scim ? [`scim_${input.scim}`] : [])],
        }),
      );
      const tokens = await tx.sso.scimTokens(base.tenantId, base.id);
      return ok({ data: connectionView(base, { providersOn: on, scimUrl: d.scimUrl, tokens, ...(token ? { token } : {}) }), events });
    });
  });

  bus.handle('iam.get_sso_status', async (input: { tenantId: string }, ctx) => {
    const on = await providersOn();
    return d.transact(ctx.principal.id, async tx => {
      const g = await gate(tx, ctx, 'iam.get_sso_status', input.tenantId, 'tenant.update', false);
      if (!g.ok) return g;
      const conns = await tx.sso.connections(input.tenantId);
      const views = await Promise.all(
        conns.map(async c => connectionView(c, { providersOn: on, scimUrl: d.scimUrl, tokens: await tx.sso.scimTokens(c.tenantId, c.id) })),
      );
      return ok({ data: { tenantId: input.tenantId, connections: views, providersOn: on } });
    });
  });

  /** a provider's metadata document (a SAML one as text, an OpenID one as JSON); null: it does not answer */
  const read = (url: string): Promise<string | null> => d.metadata.read(url);

  bus.handle('iam.test_sso', async (input: { tenantId: string; connectionId: string }, ctx) => {
    const person = ctx.principal.id;
    // the connection as it is now, read first (the checks reach out to the provider and the DNS outside any unit of work)
    const first = await d.transact(person, async tx => {
      const g = await gate(tx, ctx, 'iam.test_sso', input.tenantId, 'tenant.update', true);
      if (!g.ok) return g;
      const c = await tx.sso.connection(input.tenantId, input.connectionId);
      return c ? ok(c) : err(notFound('sso_connection', input.connectionId));
    });
    if (!first.ok) return first;
    const c = first.value;
    const now = d.now();
    const checks: SsoCheck[] = [];
    const on = await providersOn();
    checks.push({
      code: 'provider_on',
      status: on.includes(GOTRUE_PROVIDER[c.kind]) ? 'ok' : 'failed',
      params: { provider: GOTRUE_PROVIDER[c.kind] },
    });
    const st = c.settings;
    if (st.kind === 'saml') checks.push(...samlChecks(st.metadataXml ?? (st.metadataUrl ? await read(st.metadataUrl) : null), now));
    if (st.kind === 'oidc') {
      const text = await read(`${st.issuer}/.well-known/openid-configuration`);
      let doc: unknown = null;
      try {
        doc = text ? (JSON.parse(text) as unknown) : null;
      } catch {
        doc = null;
      }
      checks.push(...oidcChecks(doc, st.issuer));
      checks.push({ code: 'oidc_secret', status: st.secretSealed !== null ? 'ok' : 'warning' });
    }
    // each domain's record: found, it is verified from now on
    const domains: SsoDomain[] = [];
    for (const dom of c.domains) {
      if (dom.verifiedAt !== null) {
        domains.push(dom);
        checks.push({ code: 'domain', status: 'ok', params: { domain: dom.domain } });
        continue;
      }
      const found = (await d.dns.txt(domainRecordName(dom.domain)).catch(() => [] as readonly string[])).includes(
        domainRecordValue(dom.token),
      );
      domains.push(found ? { ...dom, verifiedAt: now } : dom);
      checks.push({
        code: 'domain',
        status: found ? 'ok' : 'warning',
        params: { domain: dom.domain, record: domainRecordName(dom.domain) },
      });
    }
    if (!domains.some(x => x.verifiedAt !== null)) checks.push({ code: 'no_verified_domain', status: 'warning' });
    let settings = st;
    if (st.kind === 'saml' && passed(checks) && domains.some(x => x.verifiedAt !== null)) {
      try {
        const providerId = await d.auth.registerSaml({
          providerId: st.providerId,
          metadataUrl: st.metadataUrl,
          metadataXml: st.metadataXml,
          domains: domains.filter(x => x.verifiedAt !== null).map(x => x.domain),
        });
        settings = { ...st, providerId };
        checks.push({ code: 'provider_registered', status: 'ok' });
      } catch {
        checks.push({ code: 'provider_registered', status: 'failed' });
      }
    }
    const okAll = passed(checks);
    return d.transact(person, async tx => {
      const op = 'iam.test_sso';
      const g = await gate(tx, ctx, op, input.tenantId, 'tenant.update', true);
      if (!g.ok) return g;
      const cur = await tx.sso.connection(input.tenantId, input.connectionId);
      if (!cur) return err(notFound('sso_connection', input.connectionId));
      // the domains proved now, kept on the connection as it is now (a change in between keeps its own list)
      const proved = new Map(domains.filter(x => x.verifiedAt !== null).map(x => [x.domain, x.verifiedAt]));
      const next: SsoConnection = {
        ...cur,
        domains: cur.domains.map(x =>
          x.verifiedAt === null && proved.has(x.domain) ? { ...x, verifiedAt: proved.get(x.domain) ?? null } : x,
        ),
        settings:
          cur.settings.kind === 'saml' && settings.kind === 'saml' ? { ...cur.settings, providerId: settings.providerId } : cur.settings,
        lastTest: { at: now, ok: okAll, checks },
        updatedBy: person,
        updatedAt: now,
        revision: cur.revision + 1,
      };
      try {
        if (!(await tx.sso.saveConnection(next, cur.revision))) return err(stale(cur.revision));
      } catch (e) {
        const n = NoemaError.from(e);
        if (n.params['rule'] === 'domain_taken') return refuse(tx, ctx, input.tenantId, op, cur.id, 'domain_taken');
        throw e;
      }
      await audited(tx, ctx, now, input.tenantId, op, cur.id, [okAll ? 'ok' : 'failed']);
      const events = await emit(
        tx,
        event(ctx, 'noema.iam.SsoTested.v1', cur.id, cur.tenantId, {
          tenantId: cur.tenantId,
          connectionId: cur.id,
          ok: okAll,
          failed: checks.filter(x => x.status === 'failed').map(x => x.code),
        }),
      );
      const tokens = await tx.sso.scimTokens(cur.tenantId, cur.id);
      return ok({
        data: {
          connectionId: cur.id,
          ok: okAll,
          at: iso(now),
          checks,
          connection: connectionView(next, { providersOn: on, scimUrl: d.scimUrl, tokens }),
        },
        events,
      });
    });
  });

  bus.handle('iam.find_sso', async (input: { email: string }) => {
    const domain = input.email.slice(input.email.lastIndexOf('@') + 1).toLowerCase();
    const route = await d.transact(NOBODY, tx => tx.sso.routeDomain(domain));
    if (!route) return ok({ data: { found: false } });
    return ok({
      data: {
        found: true,
        kind: route.kind,
        provider: GOTRUE_PROVIDER[route.kind],
        ...(route.providerId ? { providerId: route.providerId } : {}),
        domain,
      },
    });
  });

  // ── children's cards ─────────────────────────────────────────────────────────────────────────────────────────────
  /** the class, and whether the caller teaches it or manages the tenant (else not found, as if it were not there) */
  const classOf = async (tx: TenancyTx, ctx: CallContext, op: string, tenantId: string, classId: string) => {
    const space = await tx.classroom.space(classId);
    if (!space || space.tenantId !== tenantId) return err(notFound('class', classId));
    const [standing, m] = await Promise.all([tx.classroom.standing(tenantId, classId), tx.tenancy.myMembership(tenantId)]);
    if (!standing.teacher && !holds(m, MANAGERS)) {
      await denied(tx, ctx, tenantId, op, classId, 'not_teacher');
      return err(
        new NoemaError('auth.forbidden', `${op} needs a teacher of the class or a manager`, {
          params: { action: op, reason: 'not_teacher' },
        }),
      );
    }
    return ok(space);
  };
  /** the class's learners now (their current enrolments as learners) */
  const learnersOf = async (tx: TenancyTx, classId: string): Promise<Set<string>> =>
    new Set((await tx.classroom.members(classId)).filter(e => e.role === 'learner' && e.until === null).map(e => e.personId));

  bus.handle(
    'iam.issue_child_credentials',
    async (
      input: {
        tenantId: string;
        classId: string;
        personIds?: string[];
        pictures?: number;
        names?: { personId: string; cardName: string }[];
      },
      ctx,
    ) => {
      const person = ctx.principal.id;
      return d.transact(person, async tx => {
        const op = 'iam.issue_child_credentials';
        const g = await gate(tx, ctx, op, input.tenantId, 'tenant.read', true);
        if (!g.ok) return g;
        const c = await classOf(tx, ctx, op, input.tenantId, input.classId);
        if (!c.ok) return c;
        const now = d.now();
        const learners = await learnersOf(tx, input.classId);
        const wanted = input.personIds ?? [...learners].sort();
        if (wanted.length > CHILD_LIMITS.maxChildren)
          return refuse(tx, ctx, input.tenantId, op, input.classId, 'too_many_cards', { max: CHILD_LIMITS.maxChildren });
        for (const p of wanted)
          if (!learners.has(p)) return refuse(tx, ctx, input.tenantId, op, input.classId, 'not_in_class', { personId: p });
        // the class's page: its code (a new one again when another class drew the same)
        let page = await tx.sso.classSignIn(input.tenantId, input.classId);
        for (let i = 0; !page && i < 5; i++) {
          const fresh = {
            tenantId: input.tenantId,
            classId: input.classId,
            code: newClassCode(d.random),
            createdBy: person,
            createdAt: now,
            failures: 0,
            windowStart: now,
            pausedUntil: null,
          };
          if (await tx.sso.createClassSignIn(fresh)) page = fresh;
          else page = await tx.sso.classSignIn(input.tenantId, input.classId);
        }
        if (!page) return err(new NoemaError('internal.unexpected', 'no free class code'));
        const have = new Map((await tx.sso.childCredentials(input.tenantId, input.classId)).map(x => [x.personId, x]));
        const given = new Map((input.names ?? []).map(n => [n.personId, n.cardName]));
        const fresh = wanted.filter(p => !have.has(p));
        const names = new Map((await tx.tenancy.people(input.tenantId, fresh)).map(p => [p.personId, p.displayName]));
        const rostered = fresh.length
          ? await tx.roster.cardNames(input.tenantId, input.classId)
          : new Map<string, { givenName: string; familyName: string }>();
        const issued: ChildCredential[] = [];
        for (const p of fresh) {
          let cardName: string | null = given.has(p) ? cleanCardName(given.get(p) ?? '') : null;
          if (!cardName && !given.has(p)) {
            const e = rostered.get(p);
            cardName = e ? cardNameOf(e.givenName, e.familyName) : null;
            if (!cardName) {
              const dn = names.get(p) ?? '';
              const parts = dn.trim().split(/\s+/);
              cardName = cardNameOf(parts[0] ?? '', parts.slice(1).join(' '));
            }
          }
          if (!cardName) return refuse(tx, ctx, input.tenantId, op, input.classId, 'card_name', { personId: p });
          const cred: ChildCredential = {
            tenantId: input.tenantId,
            classId: input.classId,
            personId: p,
            cardName,
            pictures: newPictures(d.random, input.pictures ?? CHILD_LIMITS.defaultPictures),
            qrSecret: newQrSecret(d.random),
            version: 1,
            status: 'active',
            issuedBy: person,
            issuedAt: now,
            failures: 0,
            lockedUntil: null,
            lastSignInAt: null,
          };
          await tx.sso.saveChildCredential(cred);
          issued.push(cred);
        }
        const out = {
          classId: input.classId,
          code: page.code,
          issued: issued.map(x => cardView(x, page.code, now)),
          kept: wanted.length - issued.length,
          signInPath: `/#/kids?c=${page.code}`,
        };
        if (!issued.length) return ok({ data: out, noop: true });
        await audited(tx, ctx, now, input.tenantId, op, input.classId, [String(issued.length)]);
        const events = await emit(
          tx,
          event(ctx, 'noema.iam.ChildCredentialsIssued.v1', input.classId, input.tenantId, {
            tenantId: input.tenantId,
            classId: input.classId,
            personIds: issued.map(x => x.personId),
          }),
        );
        return ok({ data: out, events });
      });
    },
  );

  bus.handle('iam.print_login_cards', async (input: { tenantId: string; classId: string; personIds?: string[] }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const op = 'iam.print_login_cards';
      const g = await gate(tx, ctx, op, input.tenantId, 'tenant.read', false);
      if (!g.ok) return g;
      const c = await classOf(tx, ctx, op, input.tenantId, input.classId);
      if (!c.ok) return c;
      const page = await tx.sso.classSignIn(input.tenantId, input.classId);
      if (!page) return err(notFound('class_sign_in', input.classId));
      const only = input.personIds ? new Set(input.personIds) : null;
      const now = d.now();
      const cards = (await tx.sso.childCredentials(input.tenantId, input.classId)).filter(x => !only || only.has(x.personId));
      // the cards are secrets: who read them is in the audit log
      await audited(tx, ctx, now, input.tenantId, op, input.classId, [String(cards.length)]);
      return ok({
        data: {
          classId: input.classId,
          classTitle: c.value.title,
          code: page.code,
          signInPath: `/#/kids?c=${page.code}`,
          cards: cards.map(x => cardView(x, page.code, now)),
        },
      });
    }),
  );

  bus.handle(
    'iam.reset_child_credential',
    async (input: { tenantId: string; classId: string; personId: string; what?: ChildCredentialKind | 'both' | 'unlock' }, ctx) => {
      const person = ctx.principal.id;
      return d.transact(person, async tx => {
        const op = 'iam.reset_child_credential';
        const g = await gate(tx, ctx, op, input.tenantId, 'tenant.read', true);
        if (!g.ok) return g;
        const c = await classOf(tx, ctx, op, input.tenantId, input.classId);
        if (!c.ok) return c;
        const was = (await tx.sso.childCredentials(input.tenantId, input.classId)).find(x => x.personId === input.personId);
        if (!was) return err(notFound('child_credential', input.personId));
        const what = input.what ?? 'both';
        const now = d.now();
        // a lighter action than a new code (phase-4 review S1-19): the same card, its lock and every client's count on it
        // cleared, and the class's page resumed
        const next: ChildCredential =
          what === 'unlock'
            ? { ...was, failures: 0, lockedUntil: null }
            : {
                ...was,
                pictures: what === 'qr' ? was.pictures : newPictures(d.random, was.pictures.length),
                qrSecret: what === 'picture' ? was.qrSecret : newQrSecret(d.random),
                version: was.version + 1,
                issuedBy: person,
                issuedAt: now,
                failures: 0,
                lockedUntil: null,
              };
        if (what !== 'unlock') await tx.sso.saveChildCredential(next);
        await tx.sso.unlockChildCredential(input.tenantId, input.classId, input.personId, now);
        const page = await tx.sso.classSignIn(input.tenantId, input.classId);
        await audited(tx, ctx, now, input.tenantId, op, input.personId, [what]);
        const events = await emit(
          tx,
          event(ctx, 'noema.iam.ChildCredentialReset.v1', input.personId, input.tenantId, {
            tenantId: input.tenantId,
            classId: input.classId,
            personId: input.personId,
            what,
            version: next.version,
          }),
        );
        return ok({ data: cardView(next, page?.code ?? null, now), events });
      });
    },
  );

  // ── the sign-in of a child ───────────────────────────────────────────────────────────────────────────────────────
  bus.handle('iam.child_sign_in_page', async (input: { code: string }) => {
    const page = await d.transact(NOBODY, tx => tx.sso.signInPage(input.code, d.now()));
    if (!page) return err(notFound('class_sign_in'));
    return ok({
      data: {
        classTitle: page.classTitle,
        ...(page.pausedUntil !== null ? { pausedUntil: iso(page.pausedUntil) } : {}),
        cards: page.cards,
        pictures: [...PICTURES],
      },
    });
  });

  bus.handle('iam.child_sign_in', async (input: { code: string; card?: string; pictures?: string[]; qr?: string }, ctx) => {
    const now = d.now();
    let attempt: { code: string; card: string; pictures: readonly number[] } | { code: string; qrSecret: string };
    if (input.qr !== undefined && fromBase64(input.qr.replace(/-/g, '+').replace(/_/g, '/') + '==') !== null)
      attempt = { code: input.code, qrSecret: input.qr };
    else if (input.card !== undefined && input.pictures !== undefined) {
      const pictures = picturesOf(input.pictures);
      if (!pictures) return err(ssoRule('wrong_code'));
      attempt = { code: input.code, card: input.card, pictures };
    } else return err(ssoRule('wrong_code'));
    const r = await d.transact(NOBODY, async tx => {
      const out = await tx.sso.childSignIn({ ...attempt, client: signInClientKey(ctx.client ?? '') }, now);
      if (out.status !== 'ok') return { out, events: [] as string[] };
      const events = await emit(
        tx,
        event(ctx, 'noema.iam.ChildSignedIn.v1', out.personId, out.tenantId, {
          tenantId: out.tenantId,
          classId: out.classId,
          personId: out.personId,
          how: 'qrSecret' in attempt ? 'qr' : 'picture',
        }),
      );
      return { out, events };
    });
    const o = r.out;
    switch (o.status) {
      case 'not_found':
        return err(notFound('class_sign_in'));
      case 'paused':
        return err(ssoRule('paused', { until: iso(o.pausedUntil) }));
      case 'locked':
        return err(ssoRule('locked', { until: iso(o.lockedUntil) }));
      case 'wrong':
        return err(ssoRule('wrong_code', o.lockedUntil !== null ? { lockedUntil: iso(o.lockedUntil) } : {}));
      case 'ok': {
        const s = await d.auth.session(o.personId);
        return ok({
          data: {
            accessToken: s.accessToken,
            refreshToken: s.refreshToken,
            expiresAt: iso(s.expiresAt),
            tenantId: o.tenantId,
            classId: o.classId,
          },
          events: r.events,
        });
      }
    }
  });
}
