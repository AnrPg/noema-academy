/**
 * TutoringStore over cloud/sql/institutions/019_tutoring.sql (plan T1-TUT, docs/adr/042), in the tenancy transaction
 * (row-level security names the person; the triggers keep clients, notes and bookings to their tutor; the exclusion
 * constraint refuses an overlapping booking, which `book` answers with false: nothing is inserted). Statements are parameterised; lists
 * travel as JSON.
 */
import type {
  Availability,
  Booking,
  Client,
  ClientNote,
  Payer,
  ProgressReport,
  ReportFigures,
  WeeklyRule,
} from '../../contracts/tutoring.ts';
import type { SqlClient } from '../../ports/sql.ts';
import type { LessonReminders, TutoringStore } from '../../ports/tutoring.ts';

interface ClientRow {
  id: string;
  tenant_id: string;
  tutor_id: string;
  learner_id: string;
  name: string;
  payer: Payer;
  guardian_id: string | null;
  created_at: number | string;
}
const clientOf = (r: ClientRow): Client => ({
  id: r.id,
  tenantId: r.tenant_id,
  tutorId: r.tutor_id,
  learnerId: r.learner_id,
  name: r.name,
  payer: r.payer,
  guardianId: r.guardian_id,
  createdAt: Number(r.created_at),
});
const CLIENT = 'id, tenant_id, tutor_id, learner_id, name, payer, guardian_id, created_at';

interface NoteRow {
  id: string;
  tenant_id: string;
  client_id: string;
  tutor_id: string;
  text: string;
  written_at: number | string;
}
const noteOf = (r: NoteRow): ClientNote => ({
  id: r.id,
  tenantId: r.tenant_id,
  clientId: r.client_id,
  tutorId: r.tutor_id,
  text: r.text,
  writtenAt: Number(r.written_at),
});

interface AvailabilityRow {
  tenant_id: string;
  tutor_id: string;
  time_zone: string;
  rules: WeeklyRule[];
  lesson_minutes: number;
  buffer_minutes: number;
  notice_hours: number;
  horizon_days: number;
  free_cancel_hours: number;
  late_cancel_percent: number;
  set_at: number | string;
}
const availabilityOf = (r: AvailabilityRow): Availability => ({
  tenantId: r.tenant_id,
  tutorId: r.tutor_id,
  timeZone: r.time_zone,
  rules: r.rules,
  lessonMinutes: r.lesson_minutes,
  bufferMinutes: r.buffer_minutes,
  noticeHours: r.notice_hours,
  horizonDays: r.horizon_days,
  freeCancelHours: r.free_cancel_hours,
  lateCancelPercent: r.late_cancel_percent,
  setAt: Number(r.set_at),
});

interface BookingRow {
  id: string;
  tenant_id: string;
  tutor_id: string;
  client_id: string;
  learner_id: string;
  starts_at: number | string;
  ends_at: number | string;
  status: Booking['status'];
  booked_by: string;
  booked_at: number | string;
  cancelled_by: string | null;
  cancelled_at: number | string | null;
  late: boolean;
  charge_percent: number;
  reason: string;
}
const bookingOf = (r: BookingRow): Booking => ({
  id: r.id,
  tenantId: r.tenant_id,
  tutorId: r.tutor_id,
  clientId: r.client_id,
  learnerId: r.learner_id,
  startsAt: Number(r.starts_at),
  endsAt: Number(r.ends_at),
  status: r.status,
  bookedBy: r.booked_by,
  bookedAt: Number(r.booked_at),
  cancelledBy: r.cancelled_by,
  cancelledAt: r.cancelled_at === null ? null : Number(r.cancelled_at),
  late: r.late,
  chargePercent: r.charge_percent,
  reason: r.reason,
});
const BOOKING =
  'id, tenant_id, tutor_id, client_id, learner_id, starts_at, ends_at, status, booked_by, booked_at, cancelled_by, cancelled_at, late, charge_percent, reason';

export function pgTutoringStore(tx: SqlClient): TutoringStore {
  return {
    async addClient(c) {
      await tx.query(`insert into inst.tutor_clients (${CLIENT}) values ($1, $2, $3, $4, $5, $6, $7, $8)`, [
        c.id,
        c.tenantId,
        c.tutorId,
        c.learnerId,
        c.name,
        c.payer,
        c.guardianId,
        c.createdAt,
      ]);
    },
    async client(id) {
      const rows = await tx.query<ClientRow>(`select ${CLIENT} from inst.tutor_clients where id = $1`, [id]);
      return rows[0] ? clientOf(rows[0]) : null;
    },
    async mine(tenantId) {
      const rows = await tx.query<ClientRow>(
        `select ${CLIENT} from inst.tutor_clients c
          where c.tenant_id = $1
            and (c.learner_id = inst.current_person() or inst.person_related(c.tenant_id, 'guardian_of', c.learner_id))
          order by c.name, c.id`,
        [tenantId],
      );
      return rows.map(clientOf);
    },
    async clients(tenantId, tutorId) {
      const rows = await tx.query<ClientRow>(
        `select ${CLIENT} from inst.tutor_clients where tenant_id = $1 and tutor_id = $2 order by name, id`,
        [tenantId, tutorId],
      );
      return rows.map(clientOf);
    },
    async addNote(n) {
      await tx.query(
        'insert into inst.tutor_client_notes (id, tenant_id, client_id, tutor_id, text, written_at) values ($1, $2, $3, $4, $5, $6)',
        [n.id, n.tenantId, n.clientId, n.tutorId, n.text, n.writtenAt],
      );
    },
    async notes(clientId) {
      const rows = await tx.query<NoteRow>(
        `select id, tenant_id, client_id, tutor_id, text, written_at from inst.tutor_client_notes
          where client_id = $1 order by written_at desc, id desc`,
        [clientId],
      );
      return rows.map(noteOf);
    },
    async setAvailability(a) {
      await tx.query(
        `insert into inst.tutor_availability (tenant_id, tutor_id, time_zone, rules, lesson_minutes, buffer_minutes, notice_hours,
                                              horizon_days, free_cancel_hours, late_cancel_percent, set_at)
         values ($1, $2, $3, ($4::text)::jsonb, $5, $6, $7, $8, $9, $10, $11)
         on conflict (tenant_id, tutor_id) do update set time_zone = excluded.time_zone, rules = excluded.rules,
           lesson_minutes = excluded.lesson_minutes, buffer_minutes = excluded.buffer_minutes, notice_hours = excluded.notice_hours,
           horizon_days = excluded.horizon_days, free_cancel_hours = excluded.free_cancel_hours,
           late_cancel_percent = excluded.late_cancel_percent, set_at = excluded.set_at`,
        [
          a.tenantId,
          a.tutorId,
          a.timeZone,
          JSON.stringify(a.rules),
          a.lessonMinutes,
          a.bufferMinutes,
          a.noticeHours,
          a.horizonDays,
          a.freeCancelHours,
          a.lateCancelPercent,
          a.setAt,
        ],
      );
    },
    async availability(tenantId, tutorId) {
      const rows = await tx.query<AvailabilityRow>('select * from inst.tutor_availability where tenant_id = $1 and tutor_id = $2', [
        tenantId,
        tutorId,
      ]);
      return rows[0] ? availabilityOf(rows[0]) : null;
    },
    async book(b) {
      // the exclusion constraint answers an overlap with "nothing inserted" (DO NOTHING takes exclusion constraints)
      const rows = await tx.query<{ id: string }>(
        `insert into inst.tutor_bookings (${BOOKING}) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
         on conflict do nothing returning id`,
        [
          b.id,
          b.tenantId,
          b.tutorId,
          b.clientId,
          b.learnerId,
          b.startsAt,
          b.endsAt,
          b.status,
          b.bookedBy,
          b.bookedAt,
          b.cancelledBy,
          b.cancelledAt,
          b.late,
          b.chargePercent,
          b.reason,
        ],
      );
      return rows.length === 1;
    },
    async booking(id) {
      const rows = await tx.query<BookingRow>(`select ${BOOKING} from inst.tutor_bookings where id = $1`, [id]);
      return rows[0] ? bookingOf(rows[0]) : null;
    },
    async busy(tenantId, tutorId, from, to) {
      const rows = await tx.query<{ starts_at: number | string; ends_at: number | string }>(
        'select starts_at, ends_at from inst.tutor_busy($1, $2, $3, $4)',
        [tenantId, tutorId, from, to],
      );
      return rows.map(r => ({ startsAt: Number(r.starts_at), endsAt: Number(r.ends_at) }));
    },
    async bookings(tenantId, tutorId, from, to) {
      const rows = await tx.query<BookingRow>(
        `select ${BOOKING} from inst.tutor_bookings
          where tenant_id = $1 and tutor_id = $2 and starts_at < $4 and ends_at > $3 order by starts_at, id`,
        [tenantId, tutorId, from, to],
      );
      return rows.map(bookingOf);
    },
    async bookingsOf(clientIds, from, to) {
      if (!clientIds.length) return [];
      const rows = await tx.query<BookingRow>(
        `select ${BOOKING} from inst.tutor_bookings
          where client_id = any ($1::text[]) and starts_at < $3 and ends_at > $2 order by starts_at, id`,
        [[...clientIds], from, to],
      );
      return rows.map(bookingOf);
    },
    async nextBookings(clientIds, after) {
      if (!clientIds.length) return [];
      const rows = await tx.query<BookingRow>(
        `select distinct on (client_id) ${BOOKING} from inst.tutor_bookings
          where client_id = any ($1::text[]) and status = 'confirmed' and ends_at > $2
          order by client_id, starts_at, id`,
        [[...clientIds], after],
      );
      return rows.map(bookingOf);
    },
    async clientsByIds(clientIds) {
      if (!clientIds.length) return [];
      const rows = await tx.query<ClientRow>(`select ${CLIENT} from inst.tutor_clients where id = any ($1::text[]) order by name, id`, [
        [...clientIds],
      ]);
      return rows.map(clientOf);
    },
    async cancel(id, at, late, chargePercent, reason) {
      const rows = await tx.query<{ id: string }>(
        `update inst.tutor_bookings set status = 'cancelled', cancelled_by = inst.current_person(), cancelled_at = $2, late = $3,
                charge_percent = $4, reason = $5
          where id = $1 and status = 'confirmed' returning id`,
        [id, at, late, chargePercent, reason],
      );
      return rows.length === 1;
    },
    async addReport(r) {
      await tx.query(
        `insert into inst.tutor_reports (id, tenant_id, tutor_id, client_id, period_from, period_to, figures, message, created_at,
                                         status, sent_at, recipients)
         values ($1, $2, $3, $4, $5, $6, ($7::text)::jsonb, $8, $9, $10, $11, $12::text[])`,
        [
          r.id,
          r.tenantId,
          r.tutorId,
          r.clientId,
          r.from,
          r.to,
          JSON.stringify(r.figures),
          r.message,
          r.createdAt,
          r.status,
          r.sentAt,
          [...r.recipients],
        ],
      );
    },
    async dropDrafts(clientId, from, to) {
      const rows = await tx.query<{ id: string }>(
        `delete from inst.tutor_reports where client_id = $1 and period_from = $2 and period_to = $3 and status = 'draft'
           and tutor_id = inst.current_person() returning id`,
        [clientId, from, to],
      );
      return rows.length;
    },
    async report(id) {
      const rows = await tx.query<ReportRow>(`select ${REPORT} from inst.tutor_reports where id = $1`, [id]);
      return rows[0] ? reportOf(rows[0]) : null;
    },
    async reports(clientId) {
      const rows = await tx.query<ReportRow>(
        `select ${REPORT} from inst.tutor_reports where client_id = $1 order by created_at desc, id desc`,
        [clientId],
      );
      return rows.map(reportOf);
    },
    async sendReport(id, at, recipients) {
      const rows = await tx.query<{ id: string }>(
        `update inst.tutor_reports set status = 'sent', sent_at = $2, recipients = $3::text[]
          where id = $1 and status = 'draft' returning id`,
        [id, at, [...recipients]],
      );
      return rows.length === 1;
    },
  };
}

interface ReportRow {
  id: string;
  tenant_id: string;
  tutor_id: string;
  client_id: string;
  learner_id: string;
  period_from: number | string;
  period_to: number | string;
  figures: ReportFigures;
  message: string;
  status: ProgressReport['status'];
  recipients: string[];
  created_at: number | string;
  sent_at: number | string | null;
}
const reportOf = (r: ReportRow): ProgressReport => ({
  id: r.id,
  tenantId: r.tenant_id,
  tutorId: r.tutor_id,
  clientId: r.client_id,
  learnerId: r.learner_id,
  from: Number(r.period_from),
  to: Number(r.period_to),
  figures: r.figures,
  message: r.message,
  status: r.status,
  recipients: r.recipients,
  createdAt: Number(r.created_at),
  sentAt: r.sent_at === null ? null : Number(r.sent_at),
});
const REPORT =
  'id, tenant_id, tutor_id, client_id, learner_id, period_from, period_to, figures, message, status, recipients, created_at, sent_at';

/** The worker's lesson reminders (inst.tutor_remind, 021_reports.sql), outside any person's unit of work. */
export function pgLessonReminders(sql: SqlClient): LessonReminders {
  return {
    async remind(now, ahead, limit) {
      const rows = await sql.query<{ n: number | string }>('select inst.tutor_remind($1, $2, $3) as n', [now, ahead, limit]);
      return Number(rows[0]?.n ?? 0);
    },
  };
}
