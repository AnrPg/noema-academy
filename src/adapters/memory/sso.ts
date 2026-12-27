/**
 * SsoStore in memory, as cloud/sql/institutions/045_sso_roster.sql: the generated row rules (policyOf), a verified
 * domain held by one connection of all tenants (the unique key of inst.sso_domains), and the three questions callers
 * who are nobody yet may ask — routeDomain (inst.sso_route), scimToken (inst.scim_token_use), signInPage and childSignIn
 * (inst.child_sign_in_page, inst.child_sign_in: the check, the card's lock and the class's pause in one step). Its tables
 * live in the memory tenancy's, so a unit of work's rollback undoes them.
 */
import { policyOf, rowAllowed, type RowFacts, type RowRule, type TablePolicy } from '../../contracts/authz.ts';

/** a table's rule for changing a row, and for the row after the change (none: nothing may change) */
const NOBODY_RULE: RowRule = { any: [] };
const updateOf = (p: TablePolicy): RowRule => p.update ?? NOBODY_RULE;
const checkOf = (p: TablePolicy): RowRule => p.updateCheck ?? p.update ?? NOBODY_RULE;
import type { ClassSpace } from '../../contracts/classroom.ts';
import type { Enrolment } from '../../contracts/enrolment.ts';
import type { Notification } from '../../contracts/notify.ts';
import type { ClassStaff } from '../../contracts/school.ts';
import type { Membership } from '../../contracts/tenancy.ts';
import { sha256Hex } from '../../kernel/bytes.ts';
import {
  afterClassFailure,
  afterClientFailure,
  CHILD_LIMITS,
  cardLock,
  cardRef,
  type ChildCredential,
  type ClassSignIn,
  type ScimToken,
  type SsoConnection,
} from '../../contracts/sso.ts';
import { NoemaError } from '../../kernel/errors.ts';
import type { SsoStore } from '../../ports/sso.ts';
import { featureKey, type FeatureTables } from './features.ts';

export interface SsoTables {
  ssoConnections: Map<string, SsoConnection>;
  /** verified domain → its connection */
  ssoDomains: Map<string, { tenantId: string; connectionId: string }>;
  scimTokens: ScimToken[];
  /** key: tenant \u0000 class */
  classSignIns: Map<string, ClassSignIn>;
  childCredentials: ChildCredential[];
  /** one client's wrong tries on a class's page (personId null) or one card (inst.child_sign_in_clients); key: signInClientsKey */
  signInClients: Map<string, SignInClient>;
}

/** a row of inst.child_sign_in_clients (phase-4 review S1-19) */
export interface SignInClient {
  readonly tenantId: string;
  readonly classId: string;
  readonly client: string;
  readonly personId: string | null;
  readonly failures: number;
  readonly windowStart: number;
  readonly pausedUntil: number | null;
}
export const signInClientsKey = (c: Pick<SignInClient, 'tenantId' | 'classId' | 'client' | 'personId'>): string =>
  [c.tenantId, c.classId, c.client, c.personId ?? ''].join('\u0000');

export const emptySsoTables = (): SsoTables => ({
  ssoConnections: new Map(),
  ssoDomains: new Map(),
  scimTokens: [],
  classSignIns: new Map(),
  childCredentials: [],
  signInClients: new Map(),
});

export const copySsoTables = (t: SsoTables): SsoTables => ({
  ssoConnections: new Map(t.ssoConnections),
  ssoDomains: new Map(t.ssoDomains),
  scimTokens: [...t.scimTokens],
  classSignIns: new Map(t.classSignIns),
  childCredentials: [...t.childCredentials],
  signInClients: new Map(t.signInClients),
});

const k2 = (a: string, b: string): string => `${a}\u0000${b}`;
const refused = (what: string): Promise<never> => Promise.reject(new Error(`row-level security refuses ${what}`));

export function ssoFor(
  db: {
    t: SsoTables &
      FeatureTables & {
        spaces: Map<string, ClassSpace>;
        members: Map<string, Membership>;
        enrolments: readonly Enrolment[];
        classStaff: readonly ClassStaff[];
        notifications: Notification[];
      };
  },
  f: RowFacts,
): SsoStore {
  const P = {
    conn: policyOf('sso_connections'),
    scim: policyOf('scim_tokens'),
    page: policyOf('class_sign_ins'),
    cred: policyOf('child_credentials'),
  };
  const connRow = (c: Pick<SsoConnection, 'tenantId' | 'updatedBy'>) => ({ tenant_id: c.tenantId, updated_by: c.updatedBy });
  const scimRow = (t: ScimToken) => ({ tenant_id: t.tenantId, created_by: t.createdBy });
  const pageRow = (c: ClassSignIn) => ({ tenant_id: c.tenantId, class_id: c.classId, created_by: c.createdBy });
  const credRow = (c: ChildCredential) => ({ tenant_id: c.tenantId, class_id: c.classId, issued_by: c.issuedBy });
  const active = (tenantId: string, personId: string): boolean => db.t.members.get(`${tenantId}|${personId}`)?.status === 'active';
  // the questions of callers who are nobody yet answer nothing while the tenant's switch `sso` is off (inst.sso_on)
  const on = (tenantId: string): boolean =>
    db.t.platformSettings.get('sso.enabled') !== false && db.t.featureSwitches.get(featureKey(tenantId, 'sso'))?.enabled !== false;
  /** the clients with wrong tries in the window on the page (personId null) or a card (S1-R2-03) */
  const clientsIn = (tenantId: string, classId: string, personId: string | null, now: number): number =>
    [...db.t.signInClients.values()].filter(
      x =>
        x.tenantId === tenantId &&
        x.classId === classId &&
        x.personId === personId &&
        x.failures > 0 &&
        now - x.windowStart < CHILD_LIMITS.classWindowMs,
    ).length;
  const classFailure = (c: ClassSignIn, now: number): number | null => {
    const next = afterClassFailure(c, clientsIn(c.tenantId, c.classId, null, now), now);
    db.t.classSignIns.set(k2(c.tenantId, c.classId), {
      ...c,
      ...next,
      pausedUntil: next.pausedUntil ?? (next.windowStart === c.windowStart ? c.pausedUntil : null),
    });
    return next.pausedUntil;
  };
  /** a card locked or the page paused for everyone: the class's teachers (active members) are told (inst.child_sign_in) */
  const tellTeachers = (page: ClassSignIn, event: 'card_locked' | 'page_paused', personId: string | null, until: number, now: number) => {
    const c = db.t.spaces.get(page.classId);
    const who = new Set([
      ...(c && c.tenantId === page.tenantId ? [c.createdBy] : []),
      ...db.t.enrolments
        .filter(e => e.tenantId === page.tenantId && e.classId === page.classId && e.role === 'teacher' && e.until === null)
        .map(e => e.personId),
      ...db.t.classStaff
        .filter(x => x.tenantId === page.tenantId && x.classId === page.classId && x.role === 'coteacher')
        .map(x => x.personId),
    ]);
    const source = `signin:${page.classId}:${personId ?? ''}:${String(now)}`;
    for (const p of who) {
      if (
        !active(page.tenantId, p) ||
        db.t.notifications.some(n => n.personId === p && n.kind === 'sso.sign_in_held' && n.source === source)
      )
        continue;
      db.t.notifications.push({
        id: `nt_sh_${sha256Hex(`${page.classId}:${p}:${event}:${personId ?? ''}:${String(now)}`).slice(0, 32)}`,
        personId: p,
        tenantId: page.tenantId,
        kind: 'sso.sign_in_held',
        params: { event, classId: page.classId, ...(personId ? { personId } : {}), until: String(until) },
        source,
        createdBy: p,
        createdAt: now,
        readAt: null,
      });
    }
  };
  /** one client's wrong try on the page (personId null) or a card: its count, and until when it waits */
  const clientFailure = (k: Pick<SignInClient, 'tenantId' | 'classId' | 'client' | 'personId'>, budget: number, now: number) => {
    const next = afterClientFailure(db.t.signInClients.get(signInClientsKey(k)), budget, now);
    db.t.signInClients.set(signInClientsKey(k), { ...k, ...next });
    return next.pausedUntil;
  };
  const waiting = (k: Pick<SignInClient, 'tenantId' | 'classId' | 'client' | 'personId'>, now: number): number | null => {
    const until = db.t.signInClients.get(signInClientsKey(k))?.pausedUntil ?? null;
    return until !== null && until > now ? until : null;
  };
  return {
    connections(tenantId) {
      return Promise.resolve(
        [...db.t.ssoConnections.values()]
          .filter(c => c.tenantId === tenantId && rowAllowed(P.conn.select, connRow(c), f))
          .sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id)),
      );
    },
    connection(tenantId, id) {
      const c = db.t.ssoConnections.get(id);
      return Promise.resolve(c && c.tenantId === tenantId && rowAllowed(P.conn.select, connRow(c), f) ? c : null);
    },
    saveConnection(c, expected) {
      const was = db.t.ssoConnections.get(c.id);
      if (expected === 0) {
        if (was) return Promise.resolve(false);
        if (!rowAllowed(P.conn.insert, connRow(c), f)) return refused('this connection');
      } else {
        if (!was || was.tenantId !== c.tenantId || was.revision !== expected || !rowAllowed(updateOf(P.conn), connRow(was), f))
          return Promise.resolve(false);
        if (!rowAllowed(checkOf(P.conn), connRow(c), f)) return refused('this change');
      }
      const verified = c.status === 'active' ? c.domains.filter(d => d.verifiedAt !== null).map(d => d.domain) : [];
      for (const d of verified) {
        const holder = db.t.ssoDomains.get(d);
        if (holder && holder.connectionId !== c.id)
          return Promise.reject(new NoemaError('input.constraint', 'the domain is taken', { params: { rule: 'domain_taken', domain: d } }));
      }
      for (const [d, h] of db.t.ssoDomains) if (h.connectionId === c.id) db.t.ssoDomains.delete(d);
      for (const d of verified) db.t.ssoDomains.set(d, { tenantId: c.tenantId, connectionId: c.id });
      db.t.ssoConnections.set(c.id, c);
      return Promise.resolve(true);
    },
    routeDomain(domain) {
      const h = db.t.ssoDomains.get(domain);
      const c = h ? db.t.ssoConnections.get(h.connectionId) : undefined;
      if (!h || !c || c.status !== 'active' || !on(c.tenantId)) return Promise.resolve(null);
      return Promise.resolve({
        tenantId: c.tenantId,
        connectionId: c.id,
        kind: c.kind,
        providerId: c.settings.kind === 'saml' ? c.settings.providerId : null,
      });
    },
    addScimToken(t) {
      if (!rowAllowed(P.scim.insert, scimRow(t), f)) return refused('this token');
      db.t.scimTokens.push(t);
      return Promise.resolve();
    },
    scimTokens(tenantId, connectionId) {
      return Promise.resolve(
        db.t.scimTokens
          .filter(t => t.tenantId === tenantId && t.connectionId === connectionId && rowAllowed(P.scim.select, scimRow(t), f))
          .sort((a, b) => b.createdAt - a.createdAt),
      );
    },
    revokeScimTokens(tenantId, connectionId, at) {
      let n = 0;
      db.t.scimTokens = db.t.scimTokens.map(t => {
        if (
          t.tenantId !== tenantId ||
          t.connectionId !== connectionId ||
          t.revokedAt !== null ||
          !rowAllowed(updateOf(P.scim), scimRow(t), f)
        )
          return t;
        n++;
        return { ...t, revokedAt: at };
      });
      return Promise.resolve(n);
    },
    scimToken(hash, at) {
      const t = db.t.scimTokens.find(x => x.hash === hash && x.revokedAt === null);
      const c = t ? db.t.ssoConnections.get(t.connectionId) : undefined;
      if (!t || c?.status !== 'active' || !on(c.tenantId)) return Promise.resolve(null);
      const used = { ...t, lastUsedAt: at };
      db.t.scimTokens = db.t.scimTokens.map(x => (x.id === t.id ? used : x));
      return Promise.resolve(used);
    },
    classSignIn(tenantId, classId) {
      const c = db.t.classSignIns.get(k2(tenantId, classId));
      return Promise.resolve(c && rowAllowed(P.page.select, pageRow(c), f) ? c : null);
    },
    createClassSignIn(c) {
      if (!rowAllowed(P.page.insert, pageRow(c), f)) return refused('this sign-in page');
      if (db.t.classSignIns.has(k2(c.tenantId, c.classId)) || [...db.t.classSignIns.values()].some(x => x.code === c.code))
        return Promise.resolve(false);
      db.t.classSignIns.set(k2(c.tenantId, c.classId), c);
      return Promise.resolve(true);
    },
    childCredentials(tenantId, classId) {
      return Promise.resolve(
        db.t.childCredentials
          .filter(
            c => c.tenantId === tenantId && c.classId === classId && c.status === 'active' && rowAllowed(P.cred.select, credRow(c), f),
          )
          .sort((a, b) => a.cardName.localeCompare(b.cardName) || a.personId.localeCompare(b.personId)),
      );
    },
    saveChildCredential(c) {
      const i = db.t.childCredentials.findIndex(x => x.tenantId === c.tenantId && x.classId === c.classId && x.personId === c.personId);
      if (i < 0) {
        if (!rowAllowed(P.cred.insert, credRow(c), f)) return refused('this card');
        db.t.childCredentials.push(c);
      } else {
        const was = db.t.childCredentials[i];
        if (!was || !rowAllowed(updateOf(P.cred), credRow(was), f) || !rowAllowed(checkOf(P.cred), credRow(c), f))
          return refused('this card');
        db.t.childCredentials[i] = c;
      }
      return Promise.resolve();
    },
    signInPage(code, now) {
      const c = [...db.t.classSignIns.values()].find(x => x.code === code);
      const space = c ? db.t.spaces.get(c.classId) : undefined;
      if (!c || !space || !on(c.tenantId)) return Promise.resolve(null);
      return Promise.resolve({
        tenantId: c.tenantId,
        classId: c.classId,
        classTitle: space.title,
        pausedUntil: c.pausedUntil !== null && c.pausedUntil > now ? c.pausedUntil : null,
        cards: db.t.childCredentials
          .filter(x => x.tenantId === c.tenantId && x.classId === c.classId && x.status === 'active' && active(x.tenantId, x.personId))
          .sort((a, b) => a.cardName.localeCompare(b.cardName) || a.personId.localeCompare(b.personId))
          .map(x => ({
            card: cardRef(x.personId, x.version),
            cardName: x.cardName,
            locked: x.lockedUntil !== null && x.lockedUntil > now,
          })),
      });
    },
    childSignIn(a, now) {
      const page = [...db.t.classSignIns.values()].find(x => x.code === a.code);
      if (!page || !on(page.tenantId)) return Promise.resolve({ status: 'not_found' as const });
      if (page.pausedUntil !== null && page.pausedUntil > now)
        return Promise.resolve({ status: 'paused' as const, pausedUntil: page.pausedUntil });
      const mine = { tenantId: page.tenantId, classId: page.classId, client: a.client };
      const held = waiting({ ...mine, personId: null }, now);
      if (held !== null) return Promise.resolve({ status: 'paused' as const, pausedUntil: held });
      const cards = db.t.childCredentials.filter(
        x => x.tenantId === page.tenantId && x.classId === page.classId && x.status === 'active' && active(x.tenantId, x.personId),
      );
      const card =
        'qrSecret' in a ? cards.find(x => x.qrSecret === a.qrSecret) : cards.find(x => cardRef(x.personId, x.version) === a.card);
      const save = (c: ChildCredential): void => {
        db.t.childCredentials = db.t.childCredentials.map(x =>
          x.tenantId === c.tenantId && x.classId === c.classId && x.personId === c.personId ? c : x,
        );
      };
      /** the page's side of a wrong try: the client's own count, the page's, and the teachers told of a pause */
      const onPage = (held: boolean): void => {
        clientFailure({ ...mine, personId: null }, CHILD_LIMITS.clientFailures, now);
        const paused = classFailure(page, now);
        if (paused !== null && !held) tellTeachers(page, 'page_paused', null, paused, now);
      };
      if (!card) {
        onPage(false);
        return Promise.resolve({ status: 'wrong' as const, lockedUntil: null });
      }
      const onCard = { ...mine, personId: card.personId };
      if ('pictures' in a) {
        if (card.lockedUntil !== null && card.lockedUntil > now)
          return Promise.resolve({ status: 'locked' as const, lockedUntil: card.lockedUntil });
        const mineHeld = waiting(onCard, now);
        if (mineHeld !== null) return Promise.resolve({ status: 'locked' as const, lockedUntil: mineHeld });
        const same = a.pictures.length === card.pictures.length && a.pictures.every((p, i) => p === card.pictures[i]);
        if (!same) {
          const waits = clientFailure(onCard, CHILD_LIMITS.clientCardFailures, now);
          // the card locks for everyone only when cardClients different clients got it wrong in the window (S1-R2-03)
          let lock: number | null = null;
          if (clientsIn(card.tenantId, card.classId, card.personId, now) >= CHILD_LIMITS.cardClients) {
            const next = cardLock(card.failures, now);
            save({ ...card, ...next });
            lock = next.lockedUntil;
            // the next lock needs new clients again (each client's own wait stays)
            for (const [k, x] of db.t.signInClients)
              if (x.tenantId === card.tenantId && x.classId === card.classId && x.personId === card.personId)
                db.t.signInClients.set(k, { ...x, failures: 0 });
            tellTeachers(page, 'card_locked', card.personId, lock, now);
          }
          onPage(lock !== null);
          const lockedUntil = waits === null ? lock : Math.max(lock ?? 0, waits);
          return Promise.resolve({ status: 'wrong' as const, lockedUntil });
        }
      }
      db.t.signInClients.delete(signInClientsKey(onCard));
      save({ ...card, failures: 0, lockedUntil: null, lastSignInAt: now });
      return Promise.resolve({ status: 'ok' as const, tenantId: card.tenantId, classId: card.classId, personId: card.personId });
    },
    unlockChildCredential(tenantId, classId, personId, now) {
      // a teacher of the class or a manager (inst.child_sign_in_unlock: the card's row rule says the same)
      const card = db.t.childCredentials.find(
        x => x.tenantId === tenantId && x.classId === classId && x.personId === personId && x.status === 'active',
      );
      if (!rowAllowed(updateOf(P.cred), { tenant_id: tenantId, class_id: classId, issued_by: '' }, f)) return refused('this unlock');
      if (!card) return Promise.resolve(false);
      db.t.childCredentials = db.t.childCredentials.map(x => (x === card ? { ...x, failures: 0, lockedUntil: null } : x));
      for (const [k, c] of db.t.signInClients)
        if (c.tenantId === tenantId && c.classId === classId && (c.personId === personId || c.personId === null))
          db.t.signInClients.delete(k);
      const page = db.t.classSignIns.get(k2(tenantId, classId));
      if (page) db.t.classSignIns.set(k2(tenantId, classId), { ...page, failures: 0, windowStart: now, pausedUntil: null });
      return Promise.resolve(true);
    },
  };
}
