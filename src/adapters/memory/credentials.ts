/**
 * CredentialStore in memory, as cloud/sql/institutions/066_credentials.sql: the generated row rules (policyOf), the
 * issuing unit taken from the micro-credential, course or programme, a place in a status list given once, a credential
 * changed only by its revocation (once), one open award per learner and micro-credential, and the functions nobody
 * reaches through (cred_public, cred_issuer, cred_revoked, cred_offer_take, cred_offer_redeem). Its tables live in the
 * memory tenancy's (src/adapters/memory/tenancy.ts), so a unit of work's rollback undoes them.
 */
import { policyOf, rowAllowed, type RowFacts } from '../../contracts/authz.ts';
import {
  CRED_LIMITS,
  type Award,
  type Credential,
  type MicroCredential,
  type PublicFacts,
  type WalletOffer,
} from '../../contracts/credentials.ts';
import type { Transcript } from '../../contracts/graduation.ts';
import type { Course, Programme } from '../../contracts/programmes.ts';
import type { OrgSettings } from '../../contracts/org.ts';
import type { Tenant } from '../../contracts/tenancy.ts';
import type { Enrolment } from '../../contracts/enrolment.ts';
import type { CredentialStore, DueSweep, MicroSweepDue } from '../../ports/credentials.ts';

export interface CredentialTables {
  microCredentials: Map<string, MicroCredential>;
  credentials: Map<string, Credential>;
  credentialAwards: Map<string, Award>;
  credentialOffers: Map<string, WalletOffer>;
}

export const emptyCredentialTables = (): CredentialTables => ({
  microCredentials: new Map(),
  credentials: new Map(),
  credentialAwards: new Map(),
  credentialOffers: new Map(),
});

export const copyCredentialTables = (t: CredentialTables): CredentialTables => ({
  microCredentials: new Map(t.microCredentials),
  credentials: new Map(t.credentials),
  credentialAwards: new Map(t.credentialAwards),
  credentialOffers: new Map(t.credentialOffers),
});

interface Db {
  t: CredentialTables & {
    tenants: Map<string, Tenant>;
    courses: Map<string, Course>;
    programmes: Map<string, Programme>;
    transcripts: Map<string, Transcript>;
    orgSettings: Map<string, OrgSettings>;
    enrolments: readonly Enrolment[];
  };
}

/** a place in the tenant's status lists is a credential's or a transcript's */
function placeIsTaken(db: Db, t: string, list: number, index: number): boolean {
  for (const c of db.t.credentials.values()) if (c.tenantId === t && c.statusList === list && c.statusIndex === index) return true;
  for (const x of db.t.transcripts.values()) if (x.tenantId === t && x.status.list === list && x.status.index === index) return true;
  return false;
}

/** inst.cred_take_place: the first list under three quarters full (else a new one), a free index at random */
export function takePlace(db: Db, f: RowFacts, t: string): { list: number; index: number } {
  if (!f.holds(t)) throw new Error('cred_take_place: not a member');
  const size = CRED_LIMITS.statusListSize;
  const used = new Map<number, number>();
  for (const c of db.t.credentials.values()) if (c.tenantId === t) used.set(c.statusList, (used.get(c.statusList) ?? 0) + 1);
  for (const x of db.t.transcripts.values()) if (x.tenantId === t) used.set(x.status.list, (used.get(x.status.list) ?? 0) + 1);
  const lists = [...used].sort((a, b) => a[0] - b[0]);
  const list = lists.find(([, n]) => n < Math.floor((size * 3) / 4))?.[0] ?? (lists.length ? Math.max(...lists.map(([l]) => l)) + 1 : 1);
  const r = new Uint32Array(1);
  for (let i = 0; i < 64; i++) {
    globalThis.crypto.getRandomValues(r);
    const index = (r[0] ?? 0) % size;
    if (!placeIsTaken(db, t, list, index)) return { list, index };
  }
  throw new Error('cred_take_place: no free place found');
}

const refused = (what: string): Promise<never> => Promise.reject(new Error(`row-level security refuses ${what}`));
const json = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

/** inst.erase_step for these tables (006): offers and awards go; a credential keeps its place, revoked and emptied. */
export function eraseCredentials(
  db: Db,
  t: string,
  who: string,
  anon: string,
  at: number,
): { erased: Record<string, number>; anonymised: Record<string, number> } {
  const erased = { credential_offers: 0, credential_awards: 0 };
  const a = {
    credentials_holder: 0,
    credentials_issued_by: 0,
    credentials_revoked_by: 0,
    micro_credentials_updated_by: 0,
    credential_awards_created_by: 0,
    credential_awards_decided_by: 0,
    credential_offers_created_by: 0,
  };
  for (const [id, o] of db.t.credentialOffers)
    if (o.tenantId === t && o.personId === who) {
      db.t.credentialOffers.delete(id);
      erased.credential_offers++;
    }
  for (const [id, x] of db.t.credentialAwards)
    if (x.tenantId === t && x.personId === who) {
      db.t.credentialAwards.delete(id);
      erased.credential_awards++;
    }
  for (const [id, c] of db.t.credentials) {
    if (c.tenantId !== t) continue;
    let next = c;
    if (c.personId === who) {
      a.credentials_holder++;
      next = {
        ...next,
        personId: anon,
        holderName: '',
        vc: {},
        jwt: '',
        edc: null,
        words: null,
        revoked: next.revoked ? { ...next.revoked, note: '' } : { at, by: anon, reason: 'withdrawn', note: '' },
      };
    }
    if (next.issuedBy === who) {
      a.credentials_issued_by++;
      next = { ...next, issuedBy: anon };
    }
    if (next.revoked?.by === who) {
      a.credentials_revoked_by++;
      next = { ...next, revoked: { ...next.revoked, by: anon } };
    }
    if (next !== c) db.t.credentials.set(id, next);
  }
  for (const [id, m] of db.t.microCredentials)
    if (m.tenantId === t && m.updatedBy === who) {
      a.micro_credentials_updated_by++;
      db.t.microCredentials.set(id, { ...m, updatedBy: anon });
    }
  for (const [id, x] of db.t.credentialAwards) {
    if (x.tenantId !== t) continue;
    if (x.createdBy === who) {
      a.credential_awards_created_by++;
      db.t.credentialAwards.set(id, { ...x, createdBy: anon });
    }
    const y = db.t.credentialAwards.get(id) ?? x;
    if (y.decidedBy === who) {
      a.credential_awards_decided_by++;
      db.t.credentialAwards.set(id, { ...y, decidedBy: anon });
    }
  }
  for (const [id, o] of db.t.credentialOffers)
    if (o.tenantId === t && o.createdBy === who) {
      a.credential_offers_created_by++;
      db.t.credentialOffers.set(id, { ...o, createdBy: anon });
    }
  return { erased, anonymised: a };
}

/** The export parts of these tables: the person's credentials (without the JWT) and awards. */
export const exportCredentials = (
  db: Db,
  tenantId: string,
  s: string,
): Record<'credentials' | 'credential_awards', Record<string, unknown>[]> => ({
  credentials: [...db.t.credentials.values()]
    .filter(x => x.tenantId === tenantId && x.personId === s)
    .map(x => ({
      id: x.id,
      tenant_id: x.tenantId,
      unit_id: x.unitId,
      person_id: x.personId,
      holder_name: x.holderName,
      kind: x.kind,
      micro_id: x.achievement.microId,
      course_id: x.achievement.courseId,
      programme_id: x.achievement.programmeId,
      achievement: x.achievement,
      language: x.language,
      formats: x.formats,
      status_list: x.statusList,
      status_index: x.statusIndex,
      valid_from: x.validFrom,
      valid_until: x.validUntil,
      vc: x.vc,
      edc: x.edc,
      words: x.words,
      pdf_digest: x.pdfDigest,
      kid: x.kid,
      award_id: x.awardId,
      issued_by: x.issuedBy,
      issued_at: x.issuedAt,
      revoked_at: x.revoked?.at ?? null,
      revoked_by: x.revoked?.by ?? null,
      revoke_reason: x.revoked?.reason ?? null,
      revoke_note: x.revoked?.note ?? '',
    })),
  credential_awards: [...db.t.credentialAwards.values()]
    .filter(x => x.tenantId === tenantId && x.personId === s)
    .map(x => ({
      id: x.id,
      tenant_id: x.tenantId,
      micro_id: x.microId,
      unit_id: x.unitId,
      person_id: x.personId,
      state: x.state,
      made_by: x.by,
      results: x.results,
      credential_id: x.credentialId,
      note: x.note,
      created_by: x.createdBy,
      created_at: x.createdAt,
      decided_by: x.decidedBy,
      decided_at: x.decidedAt,
      revision: x.revision,
    })),
});

export function credentialsFor(db: Db, f: RowFacts): CredentialStore {
  const P = {
    micro: policyOf('micro_credentials'),
    credential: policyOf('credentials'),
    award: policyOf('credential_awards'),
    offer: policyOf('credential_offers'),
  };
  const microRow = (m: MicroCredential) => ({ tenant_id: m.tenantId, unit_id: m.unitId, updated_by: m.updatedBy });
  const credentialRow = (c: Credential) => ({
    tenant_id: c.tenantId,
    unit_id: c.unitId,
    person_id: c.personId,
    issued_by: c.issuedBy,
    revoked_by: c.revoked?.by ?? null,
  });
  const awardRow = (a: Award) => ({
    tenant_id: a.tenantId,
    unit_id: a.unitId,
    person_id: a.personId,
    created_by: a.createdBy,
    decided_by: a.decidedBy,
  });
  const offerRow = (o: WalletOffer) => ({ tenant_id: o.tenantId, person_id: o.personId, created_by: o.createdBy });
  /** the issuing unit, as inst.credential_unit */
  const unitOf = (c: Credential): string | null => {
    const a = c.achievement;
    if (a.microId) return db.t.microCredentials.get(a.microId)?.unitId ?? null;
    if (a.courseId) return db.t.courses.get(a.courseId)?.unitId ?? null;
    if (a.programmeId) return db.t.programmes.get(a.programmeId)?.unitId ?? null;
    return c.unitId;
  };
  const newest = (a: Credential, b: Credential): number => b.issuedAt - a.issuedAt || b.id.localeCompare(a.id);
  const placeTaken = (t: string, list: number, index: number): boolean => placeIsTaken(db, t, list, index);

  return {
    saveMicro(m, expected) {
      const was = db.t.microCredentials.get(m.id);
      if (expected === 0) {
        if (was) return Promise.resolve(false);
        if (!rowAllowed(P.micro.insert, microRow(m), f)) return refused('this micro-credential');
        db.t.microCredentials.set(m.id, json(m));
        return Promise.resolve(true);
      }
      if (!was || was.tenantId !== m.tenantId || was.revision !== expected) return Promise.resolve(false);
      if (!P.micro.update || !rowAllowed(P.micro.update, microRow(was), f)) return Promise.resolve(false);
      if (!rowAllowed(P.micro.updateCheck ?? P.micro.update, microRow(m), f)) return refused('this change of a micro-credential');
      db.t.microCredentials.set(m.id, json(m));
      return Promise.resolve(true);
    },
    micros(tenantId, filter = {}) {
      return Promise.resolve(
        [...db.t.microCredentials.values()]
          .filter(m => m.tenantId === tenantId && (!filter.ids || filter.ids.includes(m.id)) && rowAllowed(P.micro.select, microRow(m), f))
          .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
          .map(json),
      );
    },
    issue(c) {
      if (db.t.credentials.has(c.id)) return Promise.reject(new Error('credentials: the id is taken'));
      if (c.achievement.microId && db.t.microCredentials.get(c.achievement.microId)?.tenantId !== c.tenantId)
        return Promise.reject(new Error('credentials: no micro-credential'));
      if (placeTaken(c.tenantId, c.statusList, c.statusIndex)) return Promise.reject(new Error('credentials: the place is taken'));
      const row = { ...json(c), unitId: unitOf(c) };
      if (!rowAllowed(P.credential.insert, credentialRow(row), f)) return refused('this credential');
      db.t.credentials.set(c.id, row);
      return Promise.resolve();
    },
    takePlace(tenantId) {
      return Promise.resolve(takePlace(db, f, tenantId));
    },
    learnerClasses(tenantId, personIds) {
      const out = new Map<string, string[]>();
      if (!f.holds(tenantId)) return Promise.resolve(out);
      const wanted = new Set(personIds);
      for (const e of db.t.enrolments)
        if (e.tenantId === tenantId && wanted.has(e.personId) && e.role === 'learner' && e.classId) {
          const had = out.get(e.personId) ?? [];
          if (!had.includes(e.classId)) out.set(e.personId, [...had, e.classId]);
        }
      return Promise.resolve(out);
    },
    credentials(tenantId, filter) {
      return Promise.resolve(
        [...db.t.credentials.values()]
          .filter(
            c =>
              c.tenantId === tenantId &&
              (filter.personId === undefined || c.personId === filter.personId) &&
              (!filter.ids || filter.ids.includes(c.id)) &&
              (filter.microId === undefined || c.achievement.microId === filter.microId) &&
              rowAllowed(P.credential.select, credentialRow(c), f),
          )
          .sort(newest)
          .slice(0, filter.limit ?? 1000)
          .map(json),
      );
    },
    mine() {
      return Promise.resolve(
        [...db.t.credentials.values()]
          .filter(c => f.person !== null && c.personId === f.person)
          .sort(newest)
          .map(json),
      );
    },
    revoke(tenantId, id, r) {
      const was = db.t.credentials.get(id);
      if (!was || was.tenantId !== tenantId || was.revoked) return Promise.resolve(false);
      if (!P.credential.update || !rowAllowed(P.credential.update, credentialRow(was), f)) return Promise.resolve(false);
      const next = { ...was, revoked: { ...r } };
      if (!rowAllowed(P.credential.updateCheck ?? P.credential.update, credentialRow(next), f)) return refused('this revocation');
      db.t.credentials.set(id, next);
      return Promise.resolve(true);
    },
    saveAward(a, expected) {
      const was = db.t.credentialAwards.get(a.id);
      const unitId = db.t.microCredentials.get(a.microId)?.unitId ?? null;
      const row = { ...json(a), unitId };
      const open = [...db.t.credentialAwards.values()].some(
        o =>
          o.id !== a.id &&
          o.tenantId === a.tenantId &&
          o.microId === a.microId &&
          o.personId === a.personId &&
          o.state !== 'declined' &&
          a.state !== 'declined',
      );
      if (expected === 0) {
        if (was || open) return Promise.resolve(false);
        if (!rowAllowed(P.award.insert, awardRow(row), f)) return refused('this award');
        db.t.credentialAwards.set(a.id, row);
        return Promise.resolve(true);
      }
      if (!was || was.tenantId !== a.tenantId || was.revision !== expected || open) return Promise.resolve(false);
      if (!P.award.update || !rowAllowed(P.award.update, awardRow(was), f)) return Promise.resolve(false);
      if (!rowAllowed(P.award.updateCheck ?? P.award.update, awardRow(row), f)) return refused('this decision');
      db.t.credentialAwards.set(a.id, row);
      return Promise.resolve(true);
    },
    microCounts(tenantId, microIds) {
      return Promise.resolve(
        [...new Set(microIds)]
          .filter(id => {
            const m = db.t.microCredentials.get(id);
            return m?.tenantId === tenantId && rowAllowed(P.micro.select, microRow(m), f);
          })
          .sort()
          .map(microId => ({
            microId,
            issued: [...db.t.credentials.values()].filter(
              c => c.tenantId === tenantId && c.achievement.microId === microId && rowAllowed(P.credential.select, credentialRow(c), f),
            ).length,
            held: [...db.t.credentialAwards.values()].filter(
              a => a.tenantId === tenantId && a.microId === microId && a.state === 'held' && rowAllowed(P.award.select, awardRow(a), f),
            ).length,
          })),
      );
    },
    awards(tenantId, filter) {
      return Promise.resolve(
        [...db.t.credentialAwards.values()]
          .filter(
            a =>
              a.tenantId === tenantId &&
              (filter.microId === undefined || a.microId === filter.microId) &&
              (filter.personId === undefined || a.personId === filter.personId) &&
              (!filter.ids || filter.ids.includes(a.id)) &&
              rowAllowed(P.award.select, awardRow(a), f),
          )
          .sort((a, b) => b.createdAt - a.createdAt || b.id.localeCompare(a.id))
          .map(json),
      );
    },
    addOffer(o) {
      const c = db.t.credentials.get(o.credentialId);
      if (!c || c.tenantId !== o.tenantId) return Promise.reject(new Error('credential_offers: no credential'));
      // inst.credential_offer_holder (phase-5 review S1-18): an offer is for its credential's holder
      if (c.personId !== o.personId) return Promise.reject(new Error("credential_offers: an offer is for its credential's holder"));
      if (db.t.credentialOffers.has(o.id) || [...db.t.credentialOffers.values()].some(x => x.codeHash === o.codeHash))
        return Promise.reject(new Error('credential_offers: taken'));
      if (!rowAllowed(P.offer.insert, offerRow(o), f)) return refused('this offer');
      db.t.credentialOffers.set(o.id, json(o));
      return Promise.resolve();
    },
    offers(tenantId, filter) {
      return Promise.resolve(
        [...db.t.credentialOffers.values()]
          .filter(
            o =>
              o.tenantId === tenantId &&
              (filter.credentialId === undefined || o.credentialId === filter.credentialId) &&
              (!filter.ids || filter.ids.includes(o.id)) &&
              rowAllowed(P.offer.select, offerRow(o), f),
          )
          .sort((a, b) => b.createdAt - a.createdAt || b.id.localeCompare(a.id))
          .map(json),
      );
    },

    publicFacts(id) {
      if (/^cr_/.test(id)) {
        const c = db.t.credentials.get(id);
        if (!c) return Promise.resolve(null);
        const out: PublicFacts = {
          kind: 'credential',
          id: c.id,
          tenantId: c.tenantId,
          issuer: db.t.tenants.get(c.tenantId)?.name ?? '',
          title: c.achievement.name,
          holderName: c.holderName,
          issuedAt: c.issuedAt,
          validFrom: c.validFrom,
          validUntil: c.validUntil,
          revokedAt: c.revoked?.at ?? null,
          revokeReason: c.revoked?.reason ?? null,
          supersededBy: null,
          vc: json(c.vc),
          transcript: null,
          pdfDigest: c.pdfDigest,
        };
        return Promise.resolve(out);
      }
      const t = /^tr_/.test(id) ? db.t.transcripts.get(id) : undefined;
      if (!t) return Promise.resolve(null);
      // emptied by the erasure of its learner (006): only that it was revoked
      const s = Object.keys(t.snapshot).length ? t.snapshot : null;
      return Promise.resolve({
        kind: 'transcript',
        id: t.id,
        tenantId: t.tenantId,
        issuer: s?.institution ?? db.t.tenants.get(t.tenantId)?.name ?? '',
        title: s ? `${s.words.title} · ${s.programme.name}` : '',
        holderName: s?.learnerName ?? '',
        issuedAt: t.issuedAt,
        validFrom: t.issuedAt,
        validUntil: null,
        revokedAt: t.revoked?.at ?? null,
        revokeReason: t.revoked?.reason ?? null,
        supersededBy: t.supersededBy,
        vc: null,
        transcript: { digest: t.digest, kid: t.signature.kid, value: t.signature.value },
        pdfDigest: t.pdfDigest,
      });
    },
    issuer(tenantId) {
      const t = db.t.tenants.get(tenantId);
      const any =
        [...db.t.credentials.values()].some(c => c.tenantId === tenantId) ||
        [...db.t.transcripts.values()].some(x => x.tenantId === tenantId);
      return Promise.resolve(
        t && any ? { name: t.name, timeZone: db.t.orgSettings.get(tenantId)?.timeZone ?? null, country: t.country } : null,
      );
    },
    revokedIndexes(tenantId, list) {
      const xs = [
        ...[...db.t.credentials.values()]
          .filter(c => c.tenantId === tenantId && c.statusList === list)
          .map(c => ({ index: c.statusIndex, revoked: c.revoked !== null })),
        ...[...db.t.transcripts.values()]
          .filter(x => x.tenantId === tenantId && x.status.list === list)
          .map(x => ({ index: x.status.index, revoked: x.revoked !== null })),
      ];
      if (!xs.length) return Promise.resolve(null);
      return Promise.resolve(
        xs
          .filter(x => x.revoked)
          .map(x => x.index)
          .sort((a, b) => a - b),
      );
    },
    peekOffer(codeHash, now) {
      const o = [...db.t.credentialOffers.values()].find(x => x.codeHash === codeHash);
      const c = o ? db.t.credentials.get(o.credentialId) : undefined;
      if (!o || o.state !== 'offered' || o.expiresAt <= now || !c || c.revoked) return Promise.resolve(null);
      return Promise.resolve({
        tenantId: o.tenantId,
        configurations: [...o.configurations],
        txCode: o.txCodeHash !== null,
        expiresAt: o.expiresAt,
      });
    },
    takeOffer(tenantId, codeHash, txCodeHash, now, maxAttempts) {
      const o = [...db.t.credentialOffers.values()].find(x => x.codeHash === codeHash && x.tenantId === tenantId);
      const c = o ? db.t.credentials.get(o.credentialId) : undefined;
      if (!o || o.state !== 'offered' || o.expiresAt <= now || o.attempts >= maxAttempts || !c || c.revoked)
        return Promise.resolve({ ok: false, reason: 'invalid' });
      if (o.txCodeHash !== null && txCodeHash === null) return Promise.resolve({ ok: false, reason: 'tx_needed' });
      if (o.txCodeHash === null && txCodeHash !== null) return Promise.resolve({ ok: false, reason: 'tx_unexpected' });
      if (o.txCodeHash !== null && o.txCodeHash !== txCodeHash) {
        db.t.credentialOffers.set(o.id, { ...o, attempts: o.attempts + 1 });
        return Promise.resolve({ ok: false, reason: 'tx_code' });
      }
      db.t.credentialOffers.set(o.id, { ...o, state: 'token', tokenAt: now });
      return Promise.resolve({ ok: true, offerId: o.id, tenantId: o.tenantId, configurations: [...o.configurations] });
    },
    redeemOffer(offerId, holder, now, tokenTtlMs) {
      const o = db.t.credentialOffers.get(offerId);
      if (!o || o.state !== 'token' || (o.tokenAt ?? 0) + tokenTtlMs <= now) return Promise.resolve(null);
      const c = db.t.credentials.get(o.credentialId);
      if (!c || c.tenantId !== o.tenantId || c.revoked) return Promise.resolve(null);
      db.t.credentialOffers.set(o.id, { ...o, state: 'issued', issuedAt: now, holder });
      return Promise.resolve({
        offerId: o.id,
        tenantId: o.tenantId,
        credentialId: c.id,
        vc: json(c.vc),
        configurations: [...o.configurations],
      });
    },
  };
}

/** The worker's micro-credentials awarded automatically (inst.cred_sweep_claim, inst.cred_sweep_micros; S1-05). */
export function memoryMicroSweepDue(db: Db): MicroSweepDue {
  // when each was swept last (inst.micro_credentials.swept_at): the worker's own mark
  const swept = new Map<string, number>();
  const live = (tenantId: string): boolean => {
    const t = db.t.tenants.get(tenantId);
    return !!t && t.status === 'active' && t.enabled;
  };
  const of = (m: MicroCredential): DueSweep => ({ tenantId: m.tenantId, microId: m.id, updatedBy: m.updatedBy });
  const automatic = (m: MicroCredential): boolean => m.status === 'active' && m.awardMode !== 'manual' && live(m.tenantId);
  return {
    claim(now, every, limit) {
      const due = [...db.t.microCredentials.values()]
        .filter(m => automatic(m) && (swept.get(m.id) ?? 0) <= now - every)
        .sort((a, b) => (swept.get(a.id) ?? 0) - (swept.get(b.id) ?? 0) || a.id.localeCompare(b.id))
        .slice(0, Math.max(0, Math.min(limit, 200)));
      for (const m of due) swept.set(m.id, now);
      return Promise.resolve(due.map(of));
    },
    micros(tenantId) {
      return Promise.resolve(
        [...db.t.microCredentials.values()]
          .filter(m => m.tenantId === tenantId && automatic(m))
          .sort((a, b) => a.id.localeCompare(b.id))
          .map(of),
      );
    },
  };
}
