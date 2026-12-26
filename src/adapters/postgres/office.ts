/**
 * OfficeStore over cloud/sql/institutions/052_office_hours.sql (plan S1-OFF, docs/adr/088), in the tenancy transaction:
 * row-level security names the person (rule guardianSees = inst.person_guardian_sees); the load of a staff member's slots,
 * the lock taken before a booking, what the rules need about a ward and a profile through its link are answered by the
 * security-definer functions inst.office_load, inst.office_hold, inst.office_ward_facts and inst.office_public_profile.
 * The exclusion constraints answer an overlap with "nothing inserted" (DO NOTHING takes exclusion constraints). Changes
 * are compare-and-swaps on the revision. Statements are parameterised; JSON travels as text cast to jsonb.
 */
import type { PairFacts } from '../../contracts/messaging.ts';
import type {
  CancelCause,
  OfficeBooking,
  OfficeBookingStatus,
  OfficeException,
  OfficeHours,
  OfficePlace,
  OfficeWindow,
  ProfileLevel,
  ProfilePart,
  ProfilePartRow,
  ProfileValues,
  StaffProfile,
} from '../../contracts/office.ts';
import type { OfficeReminders, OfficeStore, PublicProfile } from '../../ports/office.ts';
import type { SqlClient } from '../../ports/sql.ts';

type Num = number | string;
const num = (v: Num | null): number | null => (v === null ? null : Number(v));

interface HoursRow {
  tenant_id: string;
  staff_id: string;
  unit_id: string | null;
  time_zone: string;
  windows: OfficeWindow[];
  exceptions: OfficeException[];
  notice_hours: Num;
  horizon_days: Num;
  published_at: Num;
  revision: Num;
}
const HOURS = 'tenant_id, staff_id, unit_id, time_zone, windows, exceptions, notice_hours, horizon_days, published_at, revision';
const hoursOf = (r: HoursRow): OfficeHours =>
  Object.freeze({
    tenantId: r.tenant_id,
    staffId: r.staff_id,
    unitId: r.unit_id,
    timeZone: r.time_zone,
    windows: r.windows,
    exceptions: r.exceptions,
    noticeHours: Number(r.notice_hours),
    horizonDays: Number(r.horizon_days),
    publishedAt: Number(r.published_at),
    revision: Number(r.revision),
  });

interface BookingRow {
  id: string;
  tenant_id: string;
  staff_id: string;
  attendee_id: string;
  booked_by: string;
  minor_id: string | null;
  starts_at: Num;
  ends_at: Num;
  capacity: Num;
  place: OfficePlace;
  note: string;
  status: OfficeBookingStatus;
  booked_at: Num;
  cancelled_by: string | null;
  cancelled_at: Num | null;
  cause: CancelCause | null;
  reason: string;
  rescheduled_from: string | null;
  rescheduled_to: string | null;
}
const BOOKING =
  'id, tenant_id, staff_id, attendee_id, booked_by, minor_id, starts_at, ends_at, capacity, place, note, status, booked_at, cancelled_by, cancelled_at, cause, reason, rescheduled_from, rescheduled_to';
const bookingOf = (r: BookingRow): OfficeBooking =>
  Object.freeze({
    id: r.id,
    tenantId: r.tenant_id,
    staffId: r.staff_id,
    attendeeId: r.attendee_id,
    bookedBy: r.booked_by,
    minorId: r.minor_id,
    startsAt: Number(r.starts_at),
    endsAt: Number(r.ends_at),
    capacity: Number(r.capacity),
    place: r.place,
    note: r.note,
    status: r.status,
    bookedAt: Number(r.booked_at),
    cancelledBy: r.cancelled_by,
    cancelledAt: num(r.cancelled_at),
    cause: r.cause,
    reason: r.reason,
    rescheduledFrom: r.rescheduled_from,
    rescheduledTo: r.rescheduled_to,
  });

interface ProfileRow {
  tenant_id: string;
  person_id: string;
  levels: Record<ProfilePart, ProfileLevel>;
  content: ProfileValues;
  token: string | null;
  published_at: Num;
  revision: Num;
}
const profileOf = (r: ProfileRow): StaffProfile =>
  Object.freeze({
    tenantId: r.tenant_id,
    personId: r.person_id,
    levels: r.levels,
    values: r.content,
    token: r.token,
    publishedAt: Number(r.published_at),
    revision: Number(r.revision),
  });
interface PartRow {
  tenant_id: string;
  person_id: string;
  part: ProfilePart;
  level: Exclude<ProfileLevel, 'off'>;
  value: unknown;
}
const partOf = (r: PartRow): ProfilePartRow =>
  Object.freeze({ tenantId: r.tenant_id, personId: r.person_id, part: r.part, level: r.level, value: r.value });

export function pgOfficeStore(tx: SqlClient): OfficeStore {
  return {
    async officeHours(tenantId, staffId) {
      const rows = await tx.query<HoursRow>(`select ${HOURS} from inst.office_hours where tenant_id = $1 and staff_id = $2`, [
        tenantId,
        staffId,
      ]);
      return rows[0] ? hoursOf(rows[0]) : null;
    },
    async saveOfficeHours(h, expected) {
      const params = [
        h.tenantId,
        h.staffId,
        h.unitId,
        h.timeZone,
        JSON.stringify(h.windows),
        JSON.stringify(h.exceptions),
        h.noticeHours,
        h.horizonDays,
        h.publishedAt,
      ];
      if (expected === 0) {
        const rows = await tx.query<{ staff_id: string }>(
          `insert into inst.office_hours (${HOURS}) values ($1, $2, $3, $4, ($5::text)::jsonb, ($6::text)::jsonb, $7, $8, $9, 1)
           on conflict (tenant_id, staff_id) do nothing returning staff_id`,
          params,
        );
        return rows.length === 1;
      }
      const rows = await tx.query<{ staff_id: string }>(
        `update inst.office_hours set unit_id = $3, time_zone = $4, windows = ($5::text)::jsonb, exceptions = ($6::text)::jsonb,
                notice_hours = $7, horizon_days = $8, published_at = $9, revision = revision + 1
          where tenant_id = $1 and staff_id = $2 and revision = $10 returning staff_id`,
        [...params, expected],
      );
      return rows.length === 1;
    },
    async load(tenantId, staffId, from, to) {
      const rows = await tx.query<{ starts_at: Num; ends_at: Num; taken: Num }>(
        'select starts_at, ends_at, taken from inst.office_load($1, $2, $3, $4)',
        [tenantId, staffId, from, to],
      );
      return rows.map(r => ({ startsAt: Number(r.starts_at), endsAt: Number(r.ends_at), taken: Number(r.taken) }));
    },

    async book(b) {
      // the staff member's slots are locked to the end of the unit of work: a full slot is found before the insert
      const held = await tx.query<{ n: Num }>('select inst.office_hold($1, $2, $3, $4) as n', [
        b.tenantId,
        b.staffId,
        b.startsAt,
        b.endsAt,
      ]);
      if (Number(held[0]?.n ?? 0) >= b.capacity) return 'full';
      const rows = await tx.query<{ id: string }>(
        `insert into inst.office_bookings (${BOOKING})
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, ($10::text)::jsonb, $11, 'confirmed', $12, null, null, null, '', $13, null)
         on conflict do nothing returning id`,
        [
          b.id,
          b.tenantId,
          b.staffId,
          b.attendeeId,
          b.bookedBy,
          b.minorId,
          b.startsAt,
          b.endsAt,
          b.capacity,
          JSON.stringify(b.place),
          b.note,
          b.bookedAt,
          b.rescheduledFrom,
        ],
      );
      return rows.length === 1 ? 'booked' : 'clash';
    },
    async booking(tenantId, id) {
      const rows = await tx.query<BookingRow>(`select ${BOOKING} from inst.office_bookings where tenant_id = $1 and id = $2`, [
        tenantId,
        id,
      ]);
      return rows[0] ? bookingOf(rows[0]) : null;
    },
    async bookings(tenantId, q) {
      const params: unknown[] = [tenantId, q.from, q.to];
      let where = 'tenant_id = $1 and starts_at < $3 and ends_at > $2';
      if (q.cancelled !== true) where += " and status = 'confirmed'";
      if (q.staffId !== undefined) {
        params.push(q.staffId);
        where += ` and staff_id = $${String(params.length)}`;
      }
      if (q.personId !== undefined) {
        params.push(q.personId);
        const n = String(params.length);
        where += ` and (staff_id = $${n} or attendee_id = $${n} or booked_by = $${n})`;
      }
      const rows = await tx.query<BookingRow>(`select ${BOOKING} from inst.office_bookings where ${where} order by starts_at, id`, params);
      return rows.map(bookingOf);
    },
    async cancel(tenantId, id, c) {
      const rows = await tx.query<BookingRow>(
        `update inst.office_bookings
            set status = 'cancelled', cancelled_by = inst.current_person(), cancelled_at = $3, cause = $4, reason = $5, rescheduled_to = $6
          where tenant_id = $1 and id = $2 and status = 'confirmed' returning ${BOOKING}`,
        [tenantId, id, c.at, c.cause, c.reason, c.rescheduledTo],
      );
      return rows[0] ? bookingOf(rows[0]) : null;
    },
    async wardFacts(tenantId, wardId, staffId, today) {
      const rows = await tx.query<{ f: PairFacts }>('select inst.office_ward_facts($1, $2, $3, $4::date) as f', [
        tenantId,
        wardId,
        staffId,
        today,
      ]);
      const f = rows[0]?.f;
      if (!f) throw new Error('no ward facts');
      return f;
    },

    async profile(tenantId) {
      const rows = await tx.query<ProfileRow>(
        `select tenant_id, person_id, levels, content, token, published_at, revision from inst.staff_profiles
          where tenant_id = $1 and person_id = inst.current_person()`,
        [tenantId],
      );
      return rows[0] ? profileOf(rows[0]) : null;
    },
    async saveProfile(p, parts, expected) {
      const params = [p.tenantId, p.personId, JSON.stringify(p.levels), JSON.stringify(p.values), p.token, p.publishedAt];
      const rows =
        expected === 0
          ? await tx.query<{ person_id: string }>(
              `insert into inst.staff_profiles (tenant_id, person_id, levels, content, token, published_at, revision)
               values ($1, $2, ($3::text)::jsonb, ($4::text)::jsonb, $5, $6, 1)
               on conflict (tenant_id, person_id) do nothing returning person_id`,
              params,
            )
          : await tx.query<{ person_id: string }>(
              `update inst.staff_profiles set levels = ($3::text)::jsonb, content = ($4::text)::jsonb, token = $5, published_at = $6,
                      revision = revision + 1
                where tenant_id = $1 and person_id = $2 and revision = $7 returning person_id`,
              [...params, expected],
            );
      if (rows.length !== 1) return false;
      await tx.query('delete from inst.staff_profile_parts where tenant_id = $1 and person_id = $2', [p.tenantId, p.personId]);
      for (const x of parts)
        await tx.query(
          'insert into inst.staff_profile_parts (tenant_id, person_id, part, level, value) values ($1, $2, $3, $4, ($5::text)::jsonb)',
          [x.tenantId, x.personId, x.part, x.level, JSON.stringify(x.value ?? null)],
        );
      return true;
    },
    async profileParts(tenantId, personId) {
      const rows = await tx.query<PartRow>(
        'select tenant_id, person_id, part, level, value from inst.staff_profile_parts where tenant_id = $1 and person_id = $2 order by part',
        [tenantId, personId],
      );
      return rows.map(partOf);
    },
    async publicProfile(token) {
      const rows = await tx.query<{
        p: {
          tenantId: string;
          personId: string;
          parts: { part: ProfilePart; level: 'public'; value: unknown }[];
          officeHours: {
            timeZone: string;
            noticeHours: number;
            horizonDays: number;
            publishedAt: number;
            revision: number;
            windows: OfficeWindow[];
            exceptions: OfficeException[];
          } | null;
        } | null;
      }>('select inst.office_public_profile($1) as p', [token]);
      const p = rows[0]?.p;
      if (!p) return null;
      const out: PublicProfile = {
        tenantId: p.tenantId,
        personId: p.personId,
        parts: p.parts.map(x => ({ tenantId: p.tenantId, personId: p.personId, part: x.part, level: x.level, value: x.value })),
        officeHours: p.officeHours
          ? {
              tenantId: p.tenantId,
              staffId: p.personId,
              unitId: null,
              timeZone: p.officeHours.timeZone,
              windows: p.officeHours.windows,
              exceptions: p.officeHours.exceptions,
              noticeHours: p.officeHours.noticeHours,
              horizonDays: p.officeHours.horizonDays,
              publishedAt: p.officeHours.publishedAt,
              revision: p.officeHours.revision,
            }
          : null,
      };
      return out;
    },
  };
}

/** The worker's reminders (inst.office_remind). */
export function pgOfficeReminders(sql: SqlClient): OfficeReminders {
  return {
    async remind(now, ahead, limit) {
      const rows = await sql.query<{ n: Num }>('select inst.office_remind($1, $2, $3) as n', [now, ahead, limit]);
      return Number(rows[0]?.n ?? 0);
    },
  };
}
