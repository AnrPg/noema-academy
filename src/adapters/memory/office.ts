/**
 * OfficeStore in memory, as cloud/sql/institutions/052_office_hours.sql: the generated row rules (policyOf, with
 * guardianSees answered below as inst.person_guardian_sees does), the exclusion constraints (a person is never in two
 * confirmed bookings at once; a one-person slot holds one), the capacity check, and the security-definer answers
 * inst.office_load, inst.office_ward_facts and inst.office_public_profile worked out from the tables. Its tables live in
 * the memory tenancy's (src/adapters/memory/tenancy.ts), so a unit of work's rollback undoes them.
 */
import { policyOf, rowAllowed, type RowFacts } from '../../contracts/authz.ts';
import type { Membership } from '../../contracts/tenancy.ts';
import type { ErasureRequest } from '../../contracts/retention.ts';
import type { GuardianRules, PairFacts } from '../../contracts/messaging.ts';
import type { RelationTuple } from '../../ports/access.ts';
import type { FeatureSwitch } from '../../contracts/features.ts';
import type { OfficeBooking, OfficeHours, ProfilePartRow, SlotLoad, StaffProfile } from '../../contracts/office.ts';
import type { OfficeReminders, OfficeStore, PublicProfile } from '../../ports/office.ts';
import type { Notification } from '../../contracts/notify.ts';
import { pairFactsIn } from './messaging.ts';

export interface OfficeTables {
  /** key: tenant \u0000 staff */
  officeHours: Map<string, OfficeHours>;
  officeBookings: Map<string, OfficeBooking>;
  /** the bookings reminded of (reminded_at) */
  officeReminded: Set<string>;
  /** key: tenant \u0000 person */
  staffProfiles: Map<string, StaffProfile>;
  profileParts: ProfilePartRow[];
}

export const emptyOfficeTables = (): OfficeTables => ({
  officeHours: new Map(),
  officeBookings: new Map(),
  officeReminded: new Set(),
  staffProfiles: new Map(),
  profileParts: [],
});

export const copyOfficeTables = (t: OfficeTables): OfficeTables => ({
  officeHours: new Map(t.officeHours),
  officeBookings: new Map(t.officeBookings),
  officeReminded: new Set(t.officeReminded),
  staffProfiles: new Map(t.staffProfiles),
  profileParts: [...t.profileParts],
});

/** What the answers read besides the office tables (the memory tenancy's). */
interface World extends OfficeTables {
  members: Map<string, Membership>;
  relations: RelationTuple[];
  guardianRules: Map<string, GuardianRules>;
  featureSwitches: Map<string, FeatureSwitch>;
  platformSettings: Map<string, unknown>;
}

const STAFF = ['owner', 'admin', 'staff', 'teacher'];
const k = (...parts: string[]): string => parts.join('\u0000');
const refused = (what: string): Promise<never> => Promise.reject(new Error(`row-level security refuses ${what}`));
const overlaps = (b: { startsAt: number; endsAt: number }, from: number, to: number): boolean => b.startsAt < to && b.endsAt > from;
const active = (w: World, tenant: string, person: string): Membership | null => {
  const m = w.members.get(`${tenant}|${person}`);
  return m && m.status === 'active' ? m : null;
};
const officeOff = (w: World, tenant: string): boolean =>
  w.platformSettings.get('office.enabled') === false || w.featureSwitches.get(`${tenant}\u0000office`)?.enabled === false;

/** inst.person_guardian_sees: a guardian (an active member) of the learner who did not opt out of reading their conversations */
export function guardianSeesFor(db: { t: World }, person: string): NonNullable<RowFacts['guardianSees']> {
  return (tenant, ward) =>
    !!active(db.t, tenant, person) &&
    db.t.relations.some(r => r.tenantId === tenant && r.subjectId === person && r.relation === 'guardian_of' && r.objectId === ward) &&
    db.t.guardianRules.get(`${tenant}\u0000${person}\u0000${ward}`)?.sees !== false;
}

export function officeFor(db: { t: World }, f: RowFacts): OfficeStore {
  const P = {
    hours: policyOf('office_hours'),
    book: policyOf('office_bookings'),
    prof: policyOf('staff_profiles'),
    part: policyOf('staff_profile_parts'),
  };
  const me = f.person ?? '';
  const ok = (rule: Parameters<typeof rowAllowed>[0], row: Record<string, unknown>): boolean => rowAllowed(rule, row, f);
  const hoursRow = (h: Pick<OfficeHours, 'tenantId' | 'staffId'>) => ({ tenant_id: h.tenantId, staff_id: h.staffId });
  const bookRow = (b: OfficeBooking) => ({
    tenant_id: b.tenantId,
    staff_id: b.staffId,
    attendee_id: b.attendeeId,
    booked_by: b.bookedBy,
    minor_id: b.minorId,
    status: b.status,
    cancelled_by: b.cancelledBy,
  });
  const profRow = (p: Pick<StaffProfile, 'tenantId' | 'personId'>) => ({ tenant_id: p.tenantId, person_id: p.personId });
  const partRow = (p: ProfilePartRow) => ({ tenant_id: p.tenantId, person_id: p.personId, level: p.level });
  const confirmedOf = (tenant: string, staff: string, from: number, to: number) =>
    [...db.t.officeBookings.values()].filter(
      b => b.tenantId === tenant && b.staffId === staff && b.status === 'confirmed' && overlaps(b, from, to),
    );

  return {
    officeHours(tenantId, staffId) {
      const h = db.t.officeHours.get(k(tenantId, staffId));
      return Promise.resolve(h && ok(P.hours.select, hoursRow(h)) ? h : null);
    },
    saveOfficeHours(h, expected) {
      const key = k(h.tenantId, h.staffId);
      const was = db.t.officeHours.get(key);
      if (expected === 0) {
        if (was) return Promise.resolve(false);
        if (!ok(P.hours.insert, hoursRow(h))) return refused('these office hours');
      } else {
        if (!was || was.revision !== expected || !P.hours.update || !ok(P.hours.update, hoursRow(was))) return Promise.resolve(false);
        if (!ok(P.hours.updateCheck ?? P.hours.update, hoursRow(h))) return refused('these office hours');
      }
      db.t.officeHours.set(key, Object.freeze({ ...h, revision: expected + 1 }));
      return Promise.resolve(true);
    },
    load(tenantId, staffId, from, to) {
      if (!f.holds(tenantId)) return refused('a load of slots');
      const by = new Map<string, SlotLoad>();
      for (const b of confirmedOf(tenantId, staffId, from, to)) {
        const key = `${String(b.startsAt)}~${String(b.endsAt)}`;
        const was = by.get(key);
        by.set(key, { startsAt: b.startsAt, endsAt: b.endsAt, taken: (was?.taken ?? 0) + 1 });
      }
      return Promise.resolve([...by.values()].sort((a, b) => a.startsAt - b.startsAt || a.endsAt - b.endsAt));
    },

    book(b) {
      if (!ok(P.book.insert, bookRow(b))) return refused('this booking');
      if (db.t.officeBookings.has(b.id)) return Promise.reject(new Error('duplicate booking id'));
      const staffM = active(db.t, b.tenantId, b.staffId);
      if (!active(db.t, b.tenantId, b.attendeeId) || !staffM || !staffM.roles.some(r => STAFF.includes(r)))
        return Promise.reject(new Error('a booking is of an active member with a member of the staff'));
      const taken = confirmedOf(b.tenantId, b.staffId, b.startsAt, b.endsAt);
      if (taken.length >= b.capacity) return Promise.resolve('full');
      const clash = [...db.t.officeBookings.values()].some(
        x =>
          x.tenantId === b.tenantId &&
          x.status === 'confirmed' &&
          overlaps(x, b.startsAt, b.endsAt) &&
          (x.attendeeId === b.attendeeId || (b.capacity === 1 && x.capacity === 1 && x.staffId === b.staffId)),
      );
      if (clash) return Promise.resolve('clash');
      db.t.officeBookings.set(b.id, Object.freeze({ ...b }));
      return Promise.resolve('booked');
    },
    booking(tenantId, id) {
      const b = db.t.officeBookings.get(id);
      return Promise.resolve(b && b.tenantId === tenantId && ok(P.book.select, bookRow(b)) ? b : null);
    },
    bookings(tenantId, q) {
      return Promise.resolve(
        [...db.t.officeBookings.values()]
          .filter(
            b =>
              b.tenantId === tenantId &&
              overlaps(b, q.from, q.to) &&
              (q.cancelled === true || b.status === 'confirmed') &&
              (q.staffId === undefined || b.staffId === q.staffId) &&
              (q.personId === undefined || [b.staffId, b.attendeeId, b.bookedBy].includes(q.personId)) &&
              ok(P.book.select, bookRow(b)),
          )
          .sort((a, b) => a.startsAt - b.startsAt || a.id.localeCompare(b.id)),
      );
    },
    cancel(tenantId, id, c) {
      const b = db.t.officeBookings.get(id);
      if (!b || b.tenantId !== tenantId || !P.book.update || !ok(P.book.update, bookRow(b))) return Promise.resolve(null);
      const next: OfficeBooking = Object.freeze({
        ...b,
        status: 'cancelled',
        cancelledBy: me,
        cancelledAt: c.at,
        cause: c.cause,
        reason: c.reason,
        rescheduledTo: c.rescheduledTo,
      });
      if (!ok(P.book.updateCheck ?? P.book.update, bookRow(next))) return Promise.resolve(null);
      db.t.officeBookings.set(id, next);
      return Promise.resolve(next);
    },
    wardFacts(tenantId, wardId, staffId, today) {
      if (!f.related(tenantId, 'guardian_of', wardId)) return refused('facts about someone else’s child');
      const all = pairFactsIn(db.t as never, tenantId, wardId, staffId, today);
      const facts: PairFacts = {
        myRoles: all.myRoles,
        otherRoles: all.otherRoles,
        iTeachOther: false,
        otherTeachesMe: all.otherTeachesMe,
        shareClass: false,
        iGuardOther: false,
        otherGuardsMe: false,
        iTeachOthersWard: false,
        otherTeachesMyWard: false,
        meMinor: all.meMinor,
        otherMinor: false,
        guardians: all.meMinor
          ? all.guardians.filter(g => g.wardId === wardId).sort((a, b) => a.guardianId.localeCompare(b.guardianId))
          : [],
      };
      return Promise.resolve(facts);
    },

    profile(tenantId) {
      const p = db.t.staffProfiles.get(k(tenantId, me));
      return Promise.resolve(p && ok(P.prof.select, profRow(p)) ? p : null);
    },
    saveProfile(p, parts, expected) {
      const key = k(p.tenantId, p.personId);
      const was = db.t.staffProfiles.get(key);
      if (expected === 0) {
        if (was) return Promise.resolve(false);
        if (!ok(P.prof.insert, profRow(p))) return refused('this profile');
      } else {
        if (!was || was.revision !== expected || !P.prof.update || !ok(P.prof.update, profRow(was))) return Promise.resolve(false);
      }
      if (p.token !== null && [...db.t.staffProfiles.values()].some(x => x.token === p.token && k(x.tenantId, x.personId) !== key))
        return Promise.reject(new Error('the link is taken'));
      const mine = db.t.profileParts.filter(x => x.tenantId === p.tenantId && x.personId === p.personId);
      if (mine.some(x => !P.part.delete || !ok(P.part.delete, partRow(x)))) return refused('these parts');
      if (parts.some(x => x.tenantId !== p.tenantId || x.personId !== p.personId || !ok(P.part.insert, partRow(x))))
        return refused('these parts');
      db.t.staffProfiles.set(key, Object.freeze({ ...p, revision: expected + 1 }));
      db.t.profileParts = [
        ...db.t.profileParts.filter(x => !(x.tenantId === p.tenantId && x.personId === p.personId)),
        ...parts.map(x => Object.freeze({ ...x })),
      ];
      return Promise.resolve(true);
    },
    profileParts(tenantId, personId) {
      return Promise.resolve(
        db.t.profileParts
          .filter(x => x.tenantId === tenantId && x.personId === personId && ok(P.part.select, partRow(x)))
          .sort((a, b) => a.part.localeCompare(b.part)),
      );
    },
    publicProfile(token) {
      const p = [...db.t.staffProfiles.values()].find(x => x.token === token);
      if (!p || officeOff(db.t, p.tenantId) || !active(db.t, p.tenantId, p.personId)) return Promise.resolve(null);
      const parts = db.t.profileParts
        .filter(x => x.tenantId === p.tenantId && x.personId === p.personId && x.level === 'public')
        .sort((a, b) => a.part.localeCompare(b.part));
      if (!parts.length) return Promise.resolve(null);
      const h = parts.some(x => x.part === 'officeHours') ? db.t.officeHours.get(k(p.tenantId, p.personId)) : undefined;
      const out: PublicProfile = {
        tenantId: p.tenantId,
        personId: p.personId,
        parts,
        officeHours: h
          ? { ...h, unitId: null, windows: h.windows.map(w => ({ ...w, place: { kind: w.place.kind, resourceId: null, url: null } })) }
          : null,
      };
      return Promise.resolve(out);
    },
  };
}

/**
 * The worker's reminders, as inst.office_remind (052): the attendee, whoever booked and the staff member are told (those
 * still active members and not being erased), the staff member as the teller (`tell` runs a unit of work as that person), once per booking.
 */
export function memoryOfficeRemindersOver(
  db: { t: World & { erasures: ReadonlyMap<string, ErasureRequest> } },
  tell: (staffId: string, n: readonly Notification[]) => Promise<void>,
): OfficeReminders {
  return {
    async remind(now, ahead, limit) {
      const t = db.t;
      const due = [...t.officeBookings.values()]
        .filter(
          b =>
            b.status === 'confirmed' &&
            !t.officeReminded.has(b.id) &&
            b.startsAt > now &&
            b.startsAt <= now + ahead &&
            !officeOff(t, b.tenantId),
        )
        .sort((a, b) => a.startsAt - b.startsAt)
        .slice(0, Math.max(1, limit));
      for (const b of due) {
        // only people still active members, not being erased (phase-4 review S1-23)
        const to = [...new Set([b.attendeeId, b.bookedBy, b.staffId])].filter(
          p =>
            active(t, b.tenantId, p) !== null &&
            ![...t.erasures.values()].some(
              x => x.tenantId === b.tenantId && x.subjectId === p && (x.status === 'requested' || x.status === 'running'),
            ),
        );
        await tell(
          b.staffId,
          to.map(personId => ({
            id: `nt_or_${b.id}_${personId}`.replace(/[^A-Za-z0-9_-]/g, ''),
            personId,
            tenantId: b.tenantId,
            kind: 'office.reminder' as const,
            params: { bookingId: b.id },
            source: b.id,
            createdBy: b.staffId,
            createdAt: now,
            readAt: null,
          })),
        );
        db.t.officeReminded.add(b.id);
      }
      return due.length;
    },
  };
}
