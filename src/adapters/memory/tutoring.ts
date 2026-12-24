/**
 * TutoringStore in memory, as cloud/sql/institutions/019_tutoring.sql: the generated row rules (policyOf), the triggers
 * (a client is a learner of the tenant, paid for by them or their guardian; a note is on the tutor's own client; a
 * booking is of its client's tutor and learner, made confirmed and cancelled once), the exclusion constraint (two
 * confirmed bookings of one tutor never overlap) and inst.tutor_busy. Its tables live in the memory tenancy's
 * (src/adapters/memory/tenancy.ts), so a unit of work's rollback undoes them.
 */
import { NoemaError } from '../../kernel/errors.ts';
import { policyOf, rowAllowed, type RowFacts } from '../../contracts/authz.ts';
import type { Membership } from '../../contracts/tenancy.ts';
import type { Availability, Booking, Client, ClientNote, ProgressReport } from '../../contracts/tutoring.ts';
import type { LedgerEntry, LessonPackage } from '../../contracts/payments.ts';
import type { RelationTuple } from '../../ports/access.ts';
import type { TutoringStore } from '../../ports/tutoring.ts';

export interface TutoringTables {
  /** key: tenant|person */
  members: Map<string, Membership>;
  relations: RelationTuple[];
  tutorClients: Map<string, Client>;
  tutorNotes: ClientNote[];
  /** key: tenant|tutor */
  tutorAvailability: Map<string, Availability>;
  tutorBookings: Map<string, Booking>;
  tutorPackages: LessonPackage[];
  tutorLedger: LedgerEntry[];
  tutorReports: ProgressReport[];
  /** bookings the worker reminded of (021_reports.sql: reminded_at) */
  tutorReminded: Set<string>;
}

/** as PostgreSQL's 42501 (row-level security, a trigger's refusal) comes out of src/adapters/postgres/errors.ts */
const refused = (what: string): Promise<never> =>
  Promise.reject(new NoemaError('auth.forbidden', `row-level security refuses ${what}`, { params: { action: 'db', reason: 'refused' } }));
/** as PostgreSQL's 23514 (a check, a trigger's rule) comes out of src/adapters/postgres/errors.ts */
const broken = (what: string): Promise<never> => Promise.reject(new NoemaError('input.constraint', what, { params: { rule: 'check' } }));
const overlaps = (a: { startsAt: number; endsAt: number }, from: number, to: number) => a.startsAt < to && a.endsAt > from;
const byStart = (a: { startsAt: number }, b: { startsAt: number }) => a.startsAt - b.startsAt;

/** What goes with a client: its notes, bookings, packages and ledger (the foreign keys' cascade). */
export function dropClients(t: TutoringTables, gone: ReadonlySet<string>): void {
  for (const id of gone) t.tutorClients.delete(id);
  t.tutorNotes = t.tutorNotes.filter(n => !gone.has(n.clientId));
  for (const [k, b] of t.tutorBookings) if (gone.has(b.clientId)) t.tutorBookings.delete(k);
  t.tutorPackages = t.tutorPackages.filter(p => !gone.has(p.clientId));
  t.tutorLedger = t.tutorLedger.filter(e => !gone.has(e.clientId));
  t.tutorReports = t.tutorReports.filter(r => !gone.has(r.clientId));
}

export function tutoringFor(db: { t: TutoringTables }, f: RowFacts): TutoringStore {
  const pc = policyOf('tutor_clients');
  const pn = policyOf('tutor_client_notes');
  const pa = policyOf('tutor_availability');
  const pb = policyOf('tutor_bookings');
  const pr = policyOf('tutor_reports');
  const rrow = (r: ProgressReport) => ({ tenant_id: r.tenantId, tutor_id: r.tutorId, learner_id: r.learnerId, status: r.status });
  const crow = (c: Client) => ({ tenant_id: c.tenantId, tutor_id: c.tutorId, learner_id: c.learnerId });
  const nrow = (n: ClientNote) => ({ tenant_id: n.tenantId, tutor_id: n.tutorId });
  const arow = (a: Availability) => ({ tenant_id: a.tenantId, tutor_id: a.tutorId });
  const brow = (b: Booking) => ({
    tenant_id: b.tenantId,
    tutor_id: b.tutorId,
    learner_id: b.learnerId,
    booked_by: b.bookedBy,
    cancelled_by: b.cancelledBy,
    status: b.status,
  });
  const seenClient = (c: Client | undefined): c is Client => !!c && rowAllowed(pc.select, crow(c), f);
  const seenBooking = (b: Booking | undefined): b is Booking => !!b && rowAllowed(pb.select, brow(b), f);
  return {
    addClient(c) {
      if (!rowAllowed(pc.insert, crow(c), f)) return refused('this client');
      const m = db.t.members.get(`${c.tenantId}|${c.learnerId}`);
      if (!m || m.status !== 'active' || !m.roles.includes('learner')) return broken('a client is a learner of the tenant');
      if (
        c.guardianId !== null &&
        !db.t.relations.some(
          r => r.tenantId === c.tenantId && r.subjectId === c.guardianId && r.relation === 'guardian_of' && r.objectId === c.learnerId,
        )
      )
        return broken("the payer is the learner's guardian");
      if ((c.payer === 'guardian') !== (c.guardianId !== null)) return broken('a guardian pays only as payer guardian');
      const twin = [...db.t.tutorClients.values()].some(
        x => x.tenantId === c.tenantId && x.tutorId === c.tutorId && x.learnerId === c.learnerId,
      );
      if (db.t.tutorClients.has(c.id) || twin) return Promise.reject(new Error(`client ${c.id} exists`));
      db.t.tutorClients.set(c.id, c);
      return Promise.resolve();
    },
    client(id) {
      const c = db.t.tutorClients.get(id);
      return Promise.resolve(seenClient(c) ? c : null);
    },
    clients(tenantId, tutorId) {
      return Promise.resolve(
        [...db.t.tutorClients.values()]
          .filter(c => c.tenantId === tenantId && c.tutorId === tutorId && seenClient(c))
          .sort((a, b) => a.name.localeCompare(b.name) || (a.id < b.id ? -1 : 1)),
      );
    },
    mine(tenantId) {
      const p = f.person;
      return Promise.resolve(
        [...db.t.tutorClients.values()]
          .filter(
            c =>
              c.tenantId === tenantId &&
              p !== null &&
              (c.learnerId === p || f.related(tenantId, 'guardian_of', c.learnerId)) &&
              seenClient(c),
          )
          .sort((a, b) => a.name.localeCompare(b.name) || (a.id < b.id ? -1 : 1)),
      );
    },
    addNote(n) {
      if (!rowAllowed(pn.insert, nrow(n), f)) return refused('this note');
      const c = db.t.tutorClients.get(n.clientId);
      if (!c || c.tenantId !== n.tenantId || c.tutorId !== n.tutorId) return refused("a note on another tutor's client");
      if (db.t.tutorNotes.some(x => x.id === n.id)) return Promise.reject(new Error(`note ${n.id} exists`));
      db.t.tutorNotes = [...db.t.tutorNotes, n];
      return Promise.resolve();
    },
    notes(clientId) {
      return Promise.resolve(
        db.t.tutorNotes
          .filter(n => n.clientId === clientId && rowAllowed(pn.select, nrow(n), f))
          .sort((a, b) => b.writtenAt - a.writtenAt || (a.id < b.id ? 1 : -1)),
      );
    },
    setAvailability(a) {
      const key = `${a.tenantId}|${a.tutorId}`;
      const old = db.t.tutorAvailability.get(key);
      const rule = old ? pa.update : pa.insert;
      if (!rule || !rowAllowed(rule, arow(a), f) || (old && !rowAllowed(pa.select, arow(old), f))) return refused('this availability');
      db.t.tutorAvailability.set(key, a);
      return Promise.resolve();
    },
    availability(tenantId, tutorId) {
      const a = db.t.tutorAvailability.get(`${tenantId}|${tutorId}`);
      return Promise.resolve(a && rowAllowed(pa.select, arow(a), f) ? a : null);
    },
    book(b) {
      if (!rowAllowed(pb.insert, brow(b), f)) return refused('this booking');
      const c = db.t.tutorClients.get(b.clientId);
      if (!c || c.tenantId !== b.tenantId || c.tutorId !== b.tutorId || c.learnerId !== b.learnerId)
        return refused("a booking of another client's lessons");
      if (b.status !== 'confirmed' || b.cancelledAt !== null || b.late || b.chargePercent !== 0)
        return broken('a booking is made confirmed');
      if (b.endsAt <= b.startsAt || b.endsAt - b.startsAt > 4 * 3_600_000) return broken('a booking lasts up to 4 hours');
      if (db.t.tutorBookings.has(b.id)) return Promise.reject(new Error(`booking ${b.id} exists`));
      const clash = [...db.t.tutorBookings.values()].some(
        x => x.tutorId === b.tutorId && x.status === 'confirmed' && overlaps(x, b.startsAt, b.endsAt),
      );
      if (clash) return Promise.resolve(false);
      db.t.tutorBookings.set(b.id, b);
      return Promise.resolve(true);
    },
    booking(id) {
      const b = db.t.tutorBookings.get(id);
      return Promise.resolve(seenBooking(b) ? b : null);
    },
    busy(tenantId, tutorId, from, to) {
      // the tutor's lessons in every tenant (the exclusion is per person), as times only, when the tutor is a member here
      const tutor = db.t.members.get(`${tenantId}|${tutorId}`);
      if (!f.holds(tenantId) || tutor?.status !== 'active') return Promise.resolve([]);
      return Promise.resolve(
        [...db.t.tutorBookings.values()]
          .filter(b => b.tutorId === tutorId && b.status === 'confirmed' && overlaps(b, from, to))
          .sort(byStart)
          .map(b => ({ startsAt: b.startsAt, endsAt: b.endsAt })),
      );
    },
    bookings(tenantId, tutorId, from, to) {
      return Promise.resolve(
        [...db.t.tutorBookings.values()]
          .filter(b => b.tenantId === tenantId && b.tutorId === tutorId && overlaps(b, from, to) && seenBooking(b))
          .sort(byStart),
      );
    },
    bookingsOf(clientIds, from, to) {
      const ids = new Set(clientIds);
      return Promise.resolve(
        [...db.t.tutorBookings.values()].filter(b => ids.has(b.clientId) && overlaps(b, from, to) && seenBooking(b)).sort(byStart),
      );
    },
    nextBookings(clientIds, after) {
      const ids = new Set(clientIds);
      const next = new Map<string, Booking>();
      for (const b of [...db.t.tutorBookings.values()].sort((p, q) => byStart(p, q) || (p.id < q.id ? -1 : 1)))
        if (ids.has(b.clientId) && b.status === 'confirmed' && b.endsAt > after && seenBooking(b) && !next.has(b.clientId))
          next.set(b.clientId, b);
      return Promise.resolve([...next.values()].sort((p, q) => (p.clientId < q.clientId ? -1 : p.clientId > q.clientId ? 1 : 0)));
    },
    clientsByIds(clientIds) {
      const ids = new Set(clientIds);
      return Promise.resolve(
        [...db.t.tutorClients.values()]
          .filter(c => ids.has(c.id) && seenClient(c))
          .sort((a, b) => a.name.localeCompare(b.name) || (a.id < b.id ? -1 : 1)),
      );
    },
    cancel(id, at, late, chargePercent, reason) {
      const b = db.t.tutorBookings.get(id);
      if (!b || !pb.update || !seenBooking(b) || !rowAllowed(pb.update, brow(b), f) || b.status !== 'confirmed')
        return Promise.resolve(false);
      if (chargePercent < 0 || chargePercent > 100 || (!late && chargePercent !== 0))
        return broken('a share is charged only for a late cancelling');
      // the learner's side cancels only before the lesson starts; afterwards only its tutor
      if (f.person !== b.tutorId && at >= b.startsAt) return broken('a lesson that started is cancelled by its tutor alone');
      const next: Booking = { ...b, status: 'cancelled', cancelledBy: f.person, cancelledAt: at, late, chargePercent, reason };
      if (!rowAllowed(pb.updateCheck ?? pb.update, brow(next), f)) return Promise.resolve(false);
      db.t.tutorBookings.set(id, next);
      return Promise.resolve(true);
    },
    addReport(raw) {
      const c = db.t.tutorClients.get(raw.clientId);
      if (!c || c.tenantId !== raw.tenantId || c.tutorId !== raw.tutorId) return refused("a report of another tutor's client");
      const r: ProgressReport = { ...raw, learnerId: c.learnerId };
      if (!rowAllowed(pr.insert, rrow(r), f)) return refused('this report');
      if (r.status !== 'draft' || r.sentAt !== null || r.recipients.length) return broken('a report is made a draft');
      if (db.t.tutorReports.some(x => x.id === r.id)) return Promise.reject(new Error(`report ${r.id} exists`));
      db.t.tutorReports = [...db.t.tutorReports, r];
      return Promise.resolve();
    },
    dropDrafts(clientId, from, to) {
      const gone = db.t.tutorReports.filter(
        r =>
          r.clientId === clientId &&
          r.from === from &&
          r.to === to &&
          !!pr.delete &&
          rowAllowed(pr.select, rrow(r), f) &&
          rowAllowed(pr.delete, rrow(r), f),
      );
      db.t.tutorReports = db.t.tutorReports.filter(r => !gone.includes(r));
      return Promise.resolve(gone.length);
    },
    report(id) {
      const r = db.t.tutorReports.find(x => x.id === id);
      return Promise.resolve(r && rowAllowed(pr.select, rrow(r), f) ? r : null);
    },
    reports(clientId) {
      return Promise.resolve(
        db.t.tutorReports
          .filter(r => r.clientId === clientId && rowAllowed(pr.select, rrow(r), f))
          .sort((a, b) => b.createdAt - a.createdAt || (a.id < b.id ? 1 : -1)),
      );
    },
    sendReport(id, at, recipients) {
      const r = db.t.tutorReports.find(x => x.id === id);
      if (!r || !pr.update || !rowAllowed(pr.select, rrow(r), f) || !rowAllowed(pr.update, rrow(r), f) || r.status !== 'draft')
        return Promise.resolve(false);
      const next: ProgressReport = { ...r, status: 'sent', sentAt: at, recipients: [...recipients] };
      db.t.tutorReports = db.t.tutorReports.map(x => (x.id === id ? next : x));
      return Promise.resolve(true);
    },
  };
}
