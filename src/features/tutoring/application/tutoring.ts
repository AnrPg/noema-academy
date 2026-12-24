/**
 * Private tutoring on the operation bus, part 1 (plan T1-TUT, docs/adr/042): tutor.add_client, tutor.get_client,
 * tutor.list_my_clients, tutor.note, tutor.set_availability, tutor.get_availability, tutor.find_slots, tutor.list_bookings,
 * tutor.book and tutor.cancel, in the caller's unit of work.
 *
 *  · A tutor is a teacher or a manager of the tenant; their clients are learners of the tenant, paid for by the learner
 *    or their guardian. Notes are the tutor's alone.
 *  · Free slots come from the tutor's weekly hours on their own clock (src/features/tutoring/domain/slots.ts); a learner
 *    or a guardian books one of them, the tutor any time. The store refuses an overlapping booking whoever makes it.
 *  · Cancelling by the learner's side after the policy's free time is late, and the policy's share is charged: the share
 *    is fixed on the booking when it is cancelled. Once the lesson started, only its tutor cancels it.
 * Every change and refusal is audited; events carry ids only.
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { err, ok } from '../../../kernel/result.ts';
import type { CloudEvent } from '../../../contracts/events/cloudevents.ts';
import type { Availability, Booking, Client, ClientNote, Payer, WeeklyRule } from '../../../contracts/tutoring.ts';
import { MAX_SLOT_DAYS } from '../../../contracts/tutoring.ts';
import type { TenancyTx, TenancyUnitOfWork } from '../../../ports/tenancy.ts';
import { audited } from '../../identity/application/access.ts';
import type { CallContext, OperationBus } from '../../platform/application/operation-bus.ts';
import { mayReadTutoring, mayTutor } from '../domain/access.ts';
import { cancellation, freeSlots, offered, rulesProblem } from '../domain/slots.ts';
import { isTimeZone } from '../domain/zone.ts';
import { defaultOrgSettings } from '../../../contracts/org.ts';

export interface TutoringDeps {
  readonly transact: TenancyUnitOfWork;
  readonly now: () => number;
  readonly newId: () => string;
}

const DAY = 86_400_000;
const MIN = 60_000;
/** the most client records one person's list holds (bookingsOf reads at most 200 clients) */
const MAX_MINE = 200;
const iso = (t: number): string => new Date(t).toISOString();
const safeId = (prefix: string, raw: string): string => `${prefix}${raw.replace(/[^A-Za-z0-9_-]/g, '')}`;

const clientView = (c: Client): Record<string, unknown> => ({
  id: c.id,
  tenantId: c.tenantId,
  tutorId: c.tutorId,
  learnerId: c.learnerId,
  name: c.name,
  payer: c.payer,
  ...(c.guardianId !== null ? { guardianId: c.guardianId } : {}),
  createdAt: iso(c.createdAt),
});
const noteView = (n: ClientNote): Record<string, unknown> => ({
  id: n.id,
  clientId: n.clientId,
  text: n.text,
  writtenAt: iso(n.writtenAt),
});
const availabilityView = (a: Availability): Record<string, unknown> => ({
  tenantId: a.tenantId,
  tutorId: a.tutorId,
  timeZone: a.timeZone,
  rules: a.rules,
  lessonMinutes: a.lessonMinutes,
  bufferMinutes: a.bufferMinutes,
  noticeHours: a.noticeHours,
  horizonDays: a.horizonDays,
  freeCancelHours: a.freeCancelHours,
  lateCancelPercent: a.lateCancelPercent,
  setAt: iso(a.setAt),
});
export const bookingView = (b: Booking): Record<string, unknown> => ({
  id: b.id,
  tenantId: b.tenantId,
  tutorId: b.tutorId,
  clientId: b.clientId,
  learnerId: b.learnerId,
  startsAt: iso(b.startsAt),
  endsAt: iso(b.endsAt),
  status: b.status,
  bookedBy: b.bookedBy,
  bookedAt: iso(b.bookedAt),
  ...(b.cancelledBy !== null ? { cancelledBy: b.cancelledBy } : {}),
  ...(b.cancelledAt !== null ? { cancelledAt: iso(b.cancelledAt) } : {}),
  late: b.late,
  ...(b.status === 'cancelled' ? { chargePercent: b.chargePercent } : {}),
  ...(b.reason ? { reason: b.reason } : {}),
});

interface AvailabilityInput {
  readonly tenantId: string;
  readonly timeZone: string;
  readonly rules: readonly WeeklyRule[];
  readonly lessonMinutes: number;
  readonly bufferMinutes?: number;
  readonly noticeHours?: number;
  readonly horizonDays?: number;
  readonly freeCancelHours?: number;
  readonly lateCancelPercent?: number;
}

export function handleTutoringOperations(bus: OperationBus, d: TutoringDeps): void {
  const event = (ctx: CallContext, type: string, subject: string, tenant: string, data: unknown, id = d.newId()): CloudEvent => ({
    specversion: '1.0',
    id,
    source: '/noema/tutor',
    type,
    subject,
    time: iso(d.now()),
    datacontenttype: 'application/json',
    tenantid: tenant,
    ...(ctx.correlationId ? { correlationid: ctx.correlationId } : {}),
    data,
  });
  const denied = (tx: TenancyTx, ctx: CallContext, now: number, tenantId: string, action: string, target: string | null, reason: string) =>
    tx.audit.append({ tenantId, action, target, outcome: 'denied', reasons: [reason], correlationId: ctx.correlationId ?? null }, now);
  const noTenant = (): NoemaError => new NoemaError('state.not_found', 'no tenant', { params: { entity: 'tenant' } });
  const noClient = (id: string): NoemaError => new NoemaError('state.not_found', `no client ${id}`, { params: { entity: 'client' } });
  const noBooking = (id: string): NoemaError => new NoemaError('state.not_found', `no booking ${id}`, { params: { entity: 'booking' } });
  const rule = (r: string, message: string): NoemaError => new NoemaError('input.constraint', message, { params: { rule: r } });
  /**
   * A refusal by the store's own rules (row-level security, a trigger), as both adapters answer it: auth.forbidden
   * (action db) or input.constraint (rule check). Anything else (a lost connection, a bug) is not caught (R2-S2-10).
   */
  const storeRefused = (e: unknown): boolean =>
    e instanceof NoemaError &&
    ((e.code === 'auth.forbidden' && e.params['action'] === 'db') || (e.code === 'input.constraint' && e.params['rule'] === 'check'));
  /**
   * Run a unit of work whose write the store may refuse: a refusal rolls it back (on PostgreSQL nothing more can be
   * written in it), and the denial is audited in a unit of work of its own (R2-S2-10, S2-07).
   */
  const refusable = async <T>(
    ctx: CallContext,
    work: () => Promise<T>,
    denial: { now: number; tenantId: string; action: string; target: string | null; reason: string },
    answer: () => T,
  ): Promise<T> => {
    try {
      return await work();
    } catch (e) {
      if (!storeRefused(e)) throw e;
      await d.transact(ctx.principal.id, tx => denied(tx, ctx, denial.now, denial.tenantId, denial.action, denial.target, denial.reason));
      return answer();
    }
  };

  /** the person as a tutor of the tenant (a teacher or a manager), able to write: refused and audited otherwise */
  const tutoring = async (tx: TenancyTx, ctx: CallContext, now: number, action: string, tenantId: string) => {
    const [tenant, m] = await Promise.all([tx.tenancy.getTenant(tenantId), tx.tenancy.myMembership(tenantId)]);
    const no = mayTutor(ctx.principal.id, tenant, m);
    if (no === 'not_member') return { error: noTenant() } as const;
    if (no) {
      await denied(tx, ctx, now, tenantId, action, null, no);
      return { error: new NoemaError('auth.forbidden', `${action} refused (${no})`, { params: { action, reason: no } }) } as const;
    }
    if (!(await tx.classroom.writable(tenantId))) {
      await denied(tx, ctx, now, tenantId, action, null, 'erasing');
      return { error: rule('erasing', 'your data in this tenant is being erased') } as const;
    }
    return { ok: true } as const;
  };
  /** an active member of the tenant (to read a tutor's slots, book and cancel) */
  const member = async (tx: TenancyTx, tenantId: string): Promise<boolean> => {
    const [tenant, m] = await Promise.all([tx.tenancy.getTenant(tenantId), tx.tenancy.myMembership(tenantId)]);
    return mayReadTutoring(m?.personId ?? '', tenant, m);
  };

  bus.handle(
    'tutor.add_client',
    async (input: { tenantId: string; learnerId: string; name: string; payer?: Payer; guardianId?: string }, ctx) => {
      const person = ctx.principal.id;
      const now = d.now();
      const notLearner = () => err(rule('not_learner', 'the client is a learner of the tenant, and a paying guardian is their guardian'));
      const denial = { now, tenantId: input.tenantId, action: 'tutor.add_client', target: null, reason: 'not_learner' };
      return refusable(
        ctx,
        () =>
          d.transact(person, async tx => {
            const run = await tutoring(tx, ctx, now, 'tutor.add_client', input.tenantId);
            if ('error' in run) return err(run.error);
            const name = input.name.trim();
            if (!name) return err(rule('name', 'a client has a name'));
            const payer: Payer = input.payer ?? (input.guardianId !== undefined ? 'guardian' : 'learner');
            if ((payer === 'guardian') !== (input.guardianId !== undefined))
              return err(rule('payer', 'a guardian is named exactly when the guardian pays'));
            if (input.learnerId === person) return err(rule('self', 'you are not your own client'));
            if ((await tx.tutoring.clients(input.tenantId, person)).some(c => c.learnerId === input.learnerId))
              return err(rule('client_exists', 'this learner is your client already'));
            const c: Client = {
              id: safeId('ct_', d.newId()),
              tenantId: input.tenantId,
              tutorId: person,
              learnerId: input.learnerId,
              name,
              payer,
              guardianId: input.guardianId ?? null,
              createdAt: now,
            };
            // the store refuses a client who is not a learner of the tenant, or a payer who is not their guardian
            await tx.tutoring.addClient(c);
            await audited(tx, ctx, now, c.tenantId, 'tutor.add_client', c.id);
            const e = event(ctx, 'noema.tutor.ClientAdded.v1', c.id, c.tenantId, { clientId: c.id, tenantId: c.tenantId });
            await tx.outbox.append([e]);
            return ok({ data: clientView(c), events: [e.id] });
          }),
        denial,
        notLearner,
      );
    },
  );

  bus.handle('tutor.get_client', async (input: { tenantId: string; clientId?: string }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const person = ctx.principal.id;
      if (!(await member(tx, input.tenantId))) return err(noTenant());
      if (input.clientId === undefined)
        return ok({ data: { clients: (await tx.tutoring.clients(input.tenantId, person)).map(clientView) } });
      const c = await tx.tutoring.client(input.clientId);
      if (!c || c.tenantId !== input.tenantId) return err(noClient(input.clientId));
      const now = d.now();
      const coming = (await tx.tutoring.bookings(c.tenantId, c.tutorId, now - DAY, now + 366 * DAY)).filter(b => b.clientId === c.id);
      return ok({
        data: {
          client: clientView(c),
          bookings: coming.map(bookingView),
          ...(c.tutorId === person ? { notes: (await tx.tutoring.notes(c.id)).map(noteView) } : {}),
        },
      });
    }),
  );

  // the person's own client records, as a learner or a guardian, each with its next lesson (docs/adr/042: they read their
  // client and its bookings, never the notes)
  bus.handle('tutor.list_my_clients', async (input: { tenantId: string }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      if (!(await member(tx, input.tenantId))) return err(noTenant());
      const now = d.now();
      const clients = (await tx.tutoring.mine(input.tenantId)).slice(0, MAX_MINE);
      // one booking per client, the next (R2-S2-16)
      const coming = await tx.tutoring.nextBookings(
        clients.map(c => c.id),
        now,
      );
      return ok({
        data: {
          items: clients.map(c => {
            const next = coming.find(b => b.clientId === c.id);
            return { ...clientView(c), ...(next ? { nextBooking: bookingView(next) } : {}) };
          }),
        },
      });
    }),
  );

  bus.handle('tutor.note', async (input: { tenantId: string; clientId: string; text: string }, ctx) => {
    const person = ctx.principal.id;
    const now = d.now();
    return d.transact(person, async tx => {
      const run = await tutoring(tx, ctx, now, 'tutor.note', input.tenantId);
      if ('error' in run) return err(run.error);
      const c = await tx.tutoring.client(input.clientId);
      if (!c || c.tenantId !== input.tenantId || c.tutorId !== person) return err(noClient(input.clientId));
      const n: ClientNote = {
        id: safeId('cn_', d.newId()),
        tenantId: c.tenantId,
        clientId: c.id,
        tutorId: person,
        text: input.text,
        writtenAt: now,
      };
      await tx.tutoring.addNote(n);
      await audited(tx, ctx, now, c.tenantId, 'tutor.note', c.id);
      const e = event(ctx, 'noema.tutor.ClientNoteAdded.v1', c.id, c.tenantId, { clientId: c.id, noteId: n.id, tenantId: c.tenantId });
      await tx.outbox.append([e]);
      return ok({ data: noteView(n), events: [e.id] });
    });
  });

  bus.handle('tutor.set_availability', async (input: AvailabilityInput, ctx) => {
    const person = ctx.principal.id;
    const now = d.now();
    return d.transact(person, async tx => {
      const run = await tutoring(tx, ctx, now, 'tutor.set_availability', input.tenantId);
      if ('error' in run) return err(run.error);
      if (!isTimeZone(input.timeZone)) return err(rule('time_zone', `${input.timeZone} is not a time zone`));
      const problem = rulesProblem(input.rules);
      if (problem)
        return err(
          rule(problem, problem === 'overlap' ? 'two windows of a day overlap' : 'a window is a weekday 1–7 and ends after it starts'),
        );
      const a: Availability = {
        tenantId: input.tenantId,
        tutorId: person,
        timeZone: input.timeZone,
        rules: input.rules.map(r => ({ day: r.day, start: r.start, end: r.end })),
        lessonMinutes: input.lessonMinutes,
        bufferMinutes: input.bufferMinutes ?? 0,
        noticeHours: input.noticeHours ?? 0,
        horizonDays: input.horizonDays ?? 60,
        freeCancelHours: input.freeCancelHours ?? 24,
        lateCancelPercent: input.lateCancelPercent ?? 100,
        setAt: now,
      };
      await tx.tutoring.setAvailability(a);
      await audited(tx, ctx, now, a.tenantId, 'tutor.set_availability', person);
      const e = event(ctx, 'noema.tutor.TutorAvailabilitySet.v1', person, a.tenantId, { tutorId: person, tenantId: a.tenantId });
      await tx.outbox.append([e]);
      return ok({ data: availabilityView(a), events: [e.id] });
    });
  });

  // a tutor's hours and policy as saved (any member reads them, as the store allows); none saved yet: the tenant's
  // settings (docs/adr/049) fill the lesson's length, the free time to cancel and the time zone, with no window yet
  bus.handle('tutor.get_availability', async (input: { tenantId: string; tutorId?: string }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      if (!(await member(tx, input.tenantId))) return err(noTenant());
      const tutorId = input.tutorId ?? ctx.principal.id;
      const [a, tenant, settings] = await Promise.all([
        tx.tutoring.availability(input.tenantId, tutorId),
        tx.tenancy.getTenant(input.tenantId),
        tx.org.settings(input.tenantId),
      ]);
      const s = settings ?? defaultOrgSettings(input.tenantId, tenant?.country ?? '');
      // the policy a new week starts from, from the tenant's settings (ADR 049): always in the answer, so an editor
      // never has to make up its own (R2-S2-03)
      const defaults = {
        timeZone: s.timeZone,
        lessonMinutes: s.lessonMinutes,
        bufferMinutes: 0,
        noticeHours: 0,
        horizonDays: 60,
        freeCancelHours: s.freeCancelHours,
        lateCancelPercent: 100,
      };
      if (a) return ok({ data: { ...availabilityView(a), saved: true, defaults } });
      return ok({
        data: {
          tenantId: input.tenantId,
          tutorId,
          rules: [],
          ...defaults,
          defaults,
          saved: false,
        },
      });
    }),
  );

  // the person's own lessons as a tutor in [from, to), each with its client's name: one read for a calendar's week
  bus.handle('tutor.list_bookings', async (input: { tenantId: string; from: string; to: string }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      if (!(await member(tx, input.tenantId))) return err(noTenant());
      const [from, to] = [Date.parse(input.from), Date.parse(input.to)];
      if (!(to > from) || to - from > MAX_SLOT_DAYS * DAY)
        return err(rule('span', `from before to, at most ${String(MAX_SLOT_DAYS)} days`));
      const person = ctx.principal.id;
      // only the clients of the lessons in the span are read (R2-S2-16)
      const bookings = (await tx.tutoring.bookings(input.tenantId, person, from, to)).filter(b => b.tutorId === person);
      const clients = await tx.tutoring.clientsByIds([...new Set(bookings.map(b => b.clientId))]);
      const names = new Map(clients.map(c => [c.id, c.name]));
      return ok({
        data: {
          items: bookings.map(b => ({ ...bookingView(b), ...(names.has(b.clientId) ? { clientName: names.get(b.clientId) } : {}) })),
        },
      });
    }),
  );

  bus.handle('tutor.find_slots', async (input: { tenantId: string; tutorId: string; from: string; to: string }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      if (!(await member(tx, input.tenantId))) return err(noTenant());
      const [from, to] = [Date.parse(input.from), Date.parse(input.to)];
      if (!(to > from) || to - from > MAX_SLOT_DAYS * DAY)
        return err(rule('span', `from before to, at most ${String(MAX_SLOT_DAYS)} days`));
      const a = await tx.tutoring.availability(input.tenantId, input.tutorId);
      if (!a) return err(new NoemaError('state.not_found', 'no availability', { params: { entity: 'availability' } }));
      const pad = (a.lessonMinutes + a.bufferMinutes) * MIN;
      const busy = await tx.tutoring.busy(a.tenantId, a.tutorId, from - pad, to + pad);
      const slots = freeSlots(a, busy, from, to, d.now());
      return ok({
        data: {
          tutorId: a.tutorId,
          timeZone: a.timeZone,
          lessonMinutes: a.lessonMinutes,
          slots: slots.map(s => ({ startsAt: iso(s.startsAt), endsAt: iso(s.endsAt) })),
        },
      });
    }),
  );

  bus.handle('tutor.book', async (input: { tenantId: string; clientId: string; startsAt: string; minutes?: number }, ctx) => {
    const person = ctx.principal.id;
    const now = d.now();
    const notAllowed = () =>
      new NoemaError('auth.forbidden', 'tutor.book refused (not_allowed)', { params: { action: 'tutor.book', reason: 'not_allowed' } });
    return refusable(
      ctx,
      () =>
        d.transact(person, async tx => {
          if (!(await member(tx, input.tenantId))) return err(noTenant());
          const c = await tx.tutoring.client(input.clientId);
          if (!c || c.tenantId !== input.tenantId) return err(noClient(input.clientId));
          if (!(await tx.classroom.writable(c.tenantId))) return err(rule('erasing', 'your data in this tenant is being erased'));
          const byTutor = c.tutorId === person;
          // the client's tutor, learner or the learner's guardian books, as the store's rules say: checked first, so the
          // refusal is audited in this unit of work (R2-S2-10; a manager reads the client but books no lesson for it)
          const mayBook =
            byTutor ||
            c.learnerId === person ||
            (await tx.access.relations(c.tenantId)).some(
              r => r.subjectId === person && r.relation === 'guardian_of' && r.objectId === c.learnerId,
            );
          if (!mayBook) {
            await denied(tx, ctx, now, c.tenantId, 'tutor.book', c.id, 'not_allowed');
            return err(notAllowed());
          }
          const a = await tx.tutoring.availability(c.tenantId, c.tutorId);
          const startsAt = Date.parse(input.startsAt);
          const minutes = byTutor ? (input.minutes ?? a?.lessonMinutes ?? 60) : (a?.lessonMinutes ?? 0);
          if (startsAt <= now) return err(rule('in_past', 'the lesson starts in the past'));
          const span = { startsAt, endsAt: startsAt + minutes * MIN };
          if (!byTutor) {
            // the learner's side books a slot the tutor offers, at the tutor's length
            const pad = a ? (a.lessonMinutes + a.bufferMinutes) * MIN : 0;
            const busy = a ? await tx.tutoring.busy(c.tenantId, c.tutorId, span.startsAt - pad, span.endsAt + pad) : [];
            if (!a || !offered(a, busy, span, now)) return err(rule('not_offered', 'the tutor offers no free slot then'));
          }
          const b: Booking = {
            id: safeId('bk_', d.newId()),
            tenantId: c.tenantId,
            tutorId: c.tutorId,
            clientId: c.id,
            learnerId: c.learnerId,
            startsAt: span.startsAt,
            endsAt: span.endsAt,
            status: 'confirmed',
            bookedBy: person,
            bookedAt: now,
            cancelledBy: null,
            cancelledAt: null,
            late: false,
            chargePercent: 0,
            reason: '',
          };
          // anything the store still refuses (a rule checked above changed meanwhile) rolls back; refusable audits it
          const booked = await tx.tutoring.book(b);
          if (!booked) return err(rule('taken', 'the tutor has another lesson then'));
          await audited(tx, ctx, now, c.tenantId, 'tutor.book', b.id, [c.id]);
          const e = event(ctx, 'noema.tutor.BookingConfirmed.v1', b.id, b.tenantId, {
            bookingId: b.id,
            clientId: c.id,
            tenantId: b.tenantId,
          });
          await tx.outbox.append([e]);
          return ok({ data: bookingView(b), events: [e.id] });
        }),
      { now, tenantId: input.tenantId, action: 'tutor.book', target: input.clientId, reason: 'not_allowed' },
      () => err(notAllowed()),
    );
  });

  bus.handle('tutor.cancel', async (input: { tenantId: string; bookingId: string; reason?: string }, ctx) => {
    const person = ctx.principal.id;
    const now = d.now();
    return d.transact(person, async tx => {
      if (!(await member(tx, input.tenantId))) return err(noTenant());
      const b = await tx.tutoring.booking(input.bookingId);
      if (!b || b.tenantId !== input.tenantId) return err(noBooking(input.bookingId));
      // cancelled again: the same answer and the same event as the first time
      const e = event(
        ctx,
        'noema.tutor.BookingCancelled.v1',
        b.id,
        b.tenantId,
        { bookingId: b.id, tenantId: b.tenantId },
        `ev_cancelled_${b.id}`,
      );
      // the share fixed when it was cancelled, whatever the policy says now
      if (b.status === 'cancelled')
        return ok({ data: { ...bookingView(b), chargePercent: b.chargePercent, already: true }, events: [e.id] });
      const byTutor = person === b.tutorId;
      if (!byTutor && now >= b.startsAt) {
        await denied(tx, ctx, now, b.tenantId, 'tutor.cancel', b.id, 'started');
        return err(rule('started', 'the lesson has started: ask your tutor'));
      }
      const a = await tx.tutoring.availability(b.tenantId, b.tutorId);
      const c = cancellation(a, b.startsAt, now, byTutor);
      const reason = input.reason ?? '';
      if (!(await tx.tutoring.cancel(b.id, now, c.late, c.percent, reason))) {
        await denied(tx, ctx, now, b.tenantId, 'tutor.cancel', b.id, 'not_allowed');
        return err(noBooking(b.id));
      }
      await audited(tx, ctx, now, b.tenantId, 'tutor.cancel', b.id, c.late ? ['late'] : []);
      await tx.outbox.append([e]);
      const done: Booking = {
        ...b,
        status: 'cancelled',
        cancelledBy: person,
        cancelledAt: now,
        late: c.late,
        chargePercent: c.percent,
        reason,
      };
      return ok({ data: { ...bookingView(done), chargePercent: c.percent, already: false }, events: [e.id] });
    });
  });
}
