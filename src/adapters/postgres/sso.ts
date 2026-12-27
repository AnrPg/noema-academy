/**
 * SsoStore over cloud/sql/institutions/045_sso_roster.sql (plan S1-SSO, docs/adr/079), in the tenancy transaction:
 * row-level security names the person; a connection's verified domains are rows of inst.sso_domains (unique across
 * tenants: one another connection holds is domain_taken, asked of inst.sso_domain_taken first); the questions of callers who are nobody yet go to the security-definer functions
 * inst.sso_route, inst.scim_token_use, inst.child_sign_in_page and inst.child_sign_in. Statements are parameterised.
 */
import { NoemaError } from '../../kernel/errors.ts';
import type {
  ChildCredential,
  ChildSignInOutcome,
  ClassSignIn,
  ScimToken,
  SsoConnection,
  SsoDomain,
  SsoKind,
  SsoRole,
  SsoSettings,
  SsoTest,
} from '../../contracts/sso.ts';
import type { DomainRoute, SignInPage, SsoStore } from '../../ports/sso.ts';
import type { SqlClient } from '../../ports/sql.ts';

type Num = number | string;
const num = (v: Num | null | undefined): number | null => (v === null || v === undefined ? null : Number(v));

interface ConnRow {
  id: string;
  tenant_id: string;
  kind: SsoKind;
  name: string;
  status: 'active' | 'disabled';
  domains: SsoDomain[];
  settings: SsoSettings;
  default_role: SsoRole;
  last_test: SsoTest | null;
  created_at: Num;
  updated_by: string;
  updated_at: Num;
  revision: Num;
}
const CONN = 'id, tenant_id, kind, name, status, domains, settings, default_role, last_test, created_at, updated_by, updated_at, revision';
const connOf = (r: ConnRow): SsoConnection =>
  Object.freeze({
    id: r.id,
    tenantId: r.tenant_id,
    kind: r.kind,
    name: r.name,
    status: r.status,
    domains: r.domains,
    settings: r.settings,
    defaultRole: r.default_role,
    lastTest: r.last_test,
    createdAt: Number(r.created_at),
    updatedBy: r.updated_by,
    updatedAt: Number(r.updated_at),
    revision: Number(r.revision),
  });

interface ScimRow {
  id: string;
  tenant_id: string;
  connection_id: string;
  hash: string;
  prefix: string;
  created_by: string;
  created_at: Num;
  last_used_at: Num | null;
  revoked_at: Num | null;
}
const SCIM = 'id, tenant_id, connection_id, hash, prefix, created_by, created_at, last_used_at, revoked_at';
const scimOf = (r: ScimRow): ScimToken =>
  Object.freeze({
    id: r.id,
    tenantId: r.tenant_id,
    connectionId: r.connection_id,
    hash: r.hash,
    prefix: r.prefix,
    createdBy: r.created_by,
    createdAt: Number(r.created_at),
    lastUsedAt: num(r.last_used_at),
    revokedAt: num(r.revoked_at),
  });

interface PageRow {
  tenant_id: string;
  class_id: string;
  code: string;
  created_by: string;
  created_at: Num;
  failures: Num;
  window_start: Num;
  paused_until: Num | null;
}
const PAGE = 'tenant_id, class_id, code, created_by, created_at, failures, window_start, paused_until';
const pageOf = (r: PageRow): ClassSignIn =>
  Object.freeze({
    tenantId: r.tenant_id,
    classId: r.class_id,
    code: r.code,
    createdBy: r.created_by,
    createdAt: Number(r.created_at),
    failures: Number(r.failures),
    windowStart: Number(r.window_start),
    pausedUntil: num(r.paused_until),
  });

interface CredRow {
  tenant_id: string;
  class_id: string;
  person_id: string;
  card_name: string;
  pictures: Num[];
  qr_secret: string;
  version: Num;
  status: 'active' | 'revoked';
  issued_by: string;
  issued_at: Num;
  failures: Num;
  locked_until: Num | null;
  last_sign_in_at: Num | null;
}
const CRED =
  'tenant_id, class_id, person_id, card_name, pictures, qr_secret, version, status, issued_by, issued_at, failures, locked_until, last_sign_in_at';
const credOf = (r: CredRow): ChildCredential =>
  Object.freeze({
    tenantId: r.tenant_id,
    classId: r.class_id,
    personId: r.person_id,
    cardName: r.card_name,
    pictures: r.pictures.map(Number),
    qrSecret: r.qr_secret,
    version: Number(r.version),
    status: r.status,
    issuedBy: r.issued_by,
    issuedAt: Number(r.issued_at),
    failures: Number(r.failures),
    lockedUntil: num(r.locked_until),
    lastSignInAt: num(r.last_sign_in_at),
  });

export function pgSsoStore(tx: SqlClient): SsoStore {
  return {
    async connections(tenantId) {
      const rows = await tx.query<ConnRow>(`select ${CONN} from inst.sso_connections where tenant_id = $1 order by created_at, id`, [
        tenantId,
      ]);
      return rows.map(connOf);
    },
    async connection(tenantId, id) {
      const rows = await tx.query<ConnRow>(`select ${CONN} from inst.sso_connections where tenant_id = $1 and id = $2`, [tenantId, id]);
      return rows[0] ? connOf(rows[0]) : null;
    },
    async saveConnection(c, expected) {
      const values = [
        c.id,
        c.tenantId,
        c.kind,
        c.name,
        c.status,
        JSON.stringify(c.domains),
        JSON.stringify(c.settings),
        c.defaultRole,
        c.lastTest ? JSON.stringify(c.lastTest) : null,
        c.createdAt,
        c.updatedBy,
        c.updatedAt,
        c.revision,
      ];
      // a verified domain another connection holds (any tenant's: asked of inst.sso_domain_taken) is refused first; a race
      // past this check ends in the unique key, and the unit of work fails as a whole
      const verified = c.status === 'active' ? c.domains.filter(d => d.verifiedAt !== null).map(d => d.domain) : [];
      if (verified.length) {
        const taken = await tx.query<{ d: string | null }>('select inst.sso_domain_taken($1::text[], $2) as d', [verified, c.id]);
        if (taken[0]?.d)
          throw new NoemaError('input.constraint', 'the domain is taken', { params: { rule: 'domain_taken', domain: taken[0].d } });
      }
      const rows =
        expected === 0
          ? await tx.query<{ id: string }>(
              `insert into inst.sso_connections (${CONN}) values ($1, $2, $3, $4, $5, ($6::text)::jsonb, ($7::text)::jsonb, $8, ($9::text)::jsonb, $10, $11, $12, $13)
               on conflict (id) do nothing returning id`,
              values,
            )
          : await tx.query<{ id: string }>(
              `update inst.sso_connections set kind = $3, name = $4, status = $5, domains = ($6::text)::jsonb, settings = ($7::text)::jsonb,
                      default_role = $8, last_test = ($9::text)::jsonb, updated_by = $11, updated_at = $12, revision = $13
                where id = $1 and tenant_id = $2 and revision = $10 returning id`,
              [...values.slice(0, 9), expected, ...values.slice(10)],
            );
      if (!rows.length) return false;
      await tx.query('delete from inst.sso_domains where tenant_id = $1 and connection_id = $2', [c.tenantId, c.id]);
      if (verified.length)
        await tx.query(`insert into inst.sso_domains (domain, tenant_id, connection_id) select d, $2, $3 from unnest($1::text[]) as d`, [
          verified,
          c.tenantId,
          c.id,
        ]);
      return true;
    },
    async routeDomain(domain) {
      const rows = await tx.query<{ r: DomainRoute | null }>('select inst.sso_route($1) as r', [domain]);
      const r = rows[0]?.r;
      return r ? { tenantId: r.tenantId, connectionId: r.connectionId, kind: r.kind, providerId: r.providerId ?? null } : null;
    },
    async addScimToken(t) {
      await tx.query(`insert into inst.scim_tokens (${SCIM}) values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`, [
        t.id,
        t.tenantId,
        t.connectionId,
        t.hash,
        t.prefix,
        t.createdBy,
        t.createdAt,
        t.lastUsedAt,
        t.revokedAt,
      ]);
    },
    async scimTokens(tenantId, connectionId) {
      const rows = await tx.query<ScimRow>(
        `select ${SCIM} from inst.scim_tokens where tenant_id = $1 and connection_id = $2 order by created_at desc, id desc`,
        [tenantId, connectionId],
      );
      return rows.map(scimOf);
    },
    async revokeScimTokens(tenantId, connectionId, at) {
      const rows = await tx.query<{ id: string }>(
        'update inst.scim_tokens set revoked_at = $3 where tenant_id = $1 and connection_id = $2 and revoked_at is null returning id',
        [tenantId, connectionId, at],
      );
      return rows.length;
    },
    async scimToken(hash, at) {
      const rows = await tx.query<{ t: ScimRow | null }>('select inst.scim_token_use($1, $2) as t', [hash, at]);
      const t = rows[0]?.t;
      return t ? scimOf(t) : null;
    },
    async classSignIn(tenantId, classId) {
      const rows = await tx.query<PageRow>(`select ${PAGE} from inst.class_sign_ins where tenant_id = $1 and class_id = $2`, [
        tenantId,
        classId,
      ]);
      return rows[0] ? pageOf(rows[0]) : null;
    },
    async createClassSignIn(c) {
      const rows = await tx.query<{ code: string }>(
        `insert into inst.class_sign_ins (${PAGE}) values ($1, $2, $3, $4, $5, $6, $7, $8) on conflict do nothing returning code`,
        [c.tenantId, c.classId, c.code, c.createdBy, c.createdAt, c.failures, c.windowStart, c.pausedUntil],
      );
      return rows.length === 1;
    },
    async childCredentials(tenantId, classId) {
      const rows = await tx.query<CredRow>(
        `select ${CRED} from inst.child_credentials where tenant_id = $1 and class_id = $2 and status = 'active'
          order by card_name, person_id`,
        [tenantId, classId],
      );
      return rows.map(credOf);
    },
    async saveChildCredential(c) {
      await tx.query(
        `insert into inst.child_credentials (${CRED}) values ($1, $2, $3, $4, $5::smallint[], $6, $7, $8, $9, $10, $11, $12, $13)
         on conflict (tenant_id, class_id, person_id) do update set card_name = excluded.card_name, pictures = excluded.pictures,
           qr_secret = excluded.qr_secret, version = excluded.version, status = excluded.status, issued_by = excluded.issued_by,
           issued_at = excluded.issued_at, failures = excluded.failures, locked_until = excluded.locked_until,
           last_sign_in_at = excluded.last_sign_in_at`,
        [
          c.tenantId,
          c.classId,
          c.personId,
          c.cardName,
          c.pictures,
          c.qrSecret,
          c.version,
          c.status,
          c.issuedBy,
          c.issuedAt,
          c.failures,
          c.lockedUntil,
          c.lastSignInAt,
        ],
      );
    },
    async signInPage(code, now) {
      const rows = await tx.query<{ p: (Omit<SignInPage, 'pausedUntil'> & { pausedUntil: Num | null }) | null }>(
        'select inst.child_sign_in_page($1, $2) as p',
        [code, now],
      );
      const p = rows[0]?.p;
      return p ? { ...p, pausedUntil: num(p.pausedUntil) } : null;
    },
    async childSignIn(a, now) {
      const rows = await tx.query<{ r: Record<string, unknown> }>('select inst.child_sign_in($1, $2, $3::smallint[], $4, $5, $6) as r', [
        a.code,
        'card' in a ? a.card : null,
        'pictures' in a ? a.pictures : null,
        'qrSecret' in a ? a.qrSecret : null,
        a.client,
        now,
      ]);
      const r = rows[0]?.r ?? { status: 'not_found' };
      const n = (k: string): number | null => num(r[k] as Num | null | undefined);
      switch (r['status']) {
        case 'ok':
          return { status: 'ok', tenantId: String(r['tenantId']), classId: String(r['classId']), personId: String(r['personId']) };
        case 'wrong':
          return { status: 'wrong', lockedUntil: n('lockedUntil') };
        case 'locked':
          return { status: 'locked', lockedUntil: n('lockedUntil') ?? now };
        case 'paused':
          return { status: 'paused', pausedUntil: n('pausedUntil') ?? now };
        default:
          return { status: 'not_found' } satisfies ChildSignInOutcome;
      }
    },
    async unlockChildCredential(tenantId, classId, personId, now) {
      const rows = await tx.query<{ ok: boolean }>('select inst.child_sign_in_unlock($1, $2, $3, $4) as ok', [
        tenantId,
        classId,
        personId,
        now,
      ]);
      return rows[0]?.ok === true;
    },
  };
}
