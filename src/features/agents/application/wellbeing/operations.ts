/**
 * Wellbeing alerts on the operation bus (plan S1-LRS, docs/adr/097): agents.set_wellbeing_rules, agents.get_wellbeing_rules,
 * agents.scan_wellbeing, agents.list_wellbeing_alerts, agents.get_wellbeing_alert, agents.review_wellbeing_alert and
 * agents.route_wellbeing_alert. Every call runs as the signed-in person in one unit of work, so row-level security applies
 * and a change commits with its event and its audit entry (codes only: never a note, never a signal's numbers).
 *
 *  · Two roles, and only they: the school counsellor (unit role `counsellor`) and the wellbeing alert reviewer (unit role
 *    `wellbeing_reviewer`), each for the learners enrolled at or below the unit the role is given in. To anyone else an
 *    alert does not exist (not found): a manager, a teacher, the learner, the family. Behind the tenant's switches
 *    `wellbeing_alerts` and `school` (the roles are the school's units').
 *  · A scan works the signals out from the times of hand-ins and the marks of attendance only, against the school's
 *    thresholds, and raises a draft alert (status new) per learner who has signals, or updates the open one; an agent may
 *    scan for the person it acts for (L2-AGT: its alerts are marked `agent`), and that is all an agent does here.
 *  · A person reviews: acknowledges, dismisses, adds a note, or hands the alert to the counsellors (escalate: they are told,
 *    `wellbeing.escalated`). Only a counsellor, and only after a person's review, invites the learner, their guardians or
 *    their teachers to talk (`wellbeing.contact`): the invitation names who would like to talk and about whom — never a
 *    signal, a note or the word alert. Nothing else ever leaves the two roles.
 */
import { NoemaError } from '../../../../kernel/errors.ts';
import { err, ok, type Result } from '../../../../kernel/result.ts';
import type { CloudEvent } from '../../../../contracts/events/cloudevents.ts';
import { UNIT_BUILTIN_ROLES } from '../../../../contracts/authz.ts';
import type { Notification } from '../../../../contracts/notify.ts';
import { holds, MANAGERS, type Tenant } from '../../../../contracts/tenancy.ts';
import {
  DEFAULT_WELLBEING,
  OPEN_STATUSES,
  WELLBEING_LIMITS as WL,
  type AlertReview,
  type AlertStatus,
  type ReviewDecision,
  type RouteTarget,
  type WellbeingAlert,
  type WellbeingRule,
  type WellbeingRules,
  type WellbeingSignal,
  type WellbeingThresholds,
} from '../../../../contracts/wellbeing.ts';
import type { TenancyTx, TenancyUnitOfWork } from '../../../../ports/tenancy.ts';
import { audited, check } from '../../../identity/application/access.ts';
import { featureOn, switchedOff } from '../../../org/application/features.ts';
import { tenantTimeZone } from '../../../planning/application/schedule.ts';
import type { CallContext, OperationBus } from '../../../platform/application/operation-bus.ts';
import { scanStep, signalsOf, thresholdsProblem, withDefaults } from '../../domain/wellbeing/signals.ts';

export interface WellbeingDeps {
  readonly transact: TenancyUnitOfWork;
  readonly now: () => number;
  readonly newId: () => string;
}

const DAY = 86_400_000;
const WELLBEING_ROLES = ['counsellor', 'wellbeing_reviewer'] as const;
const iso = (t: number): string => new Date(t).toISOString();
const safeId = (prefix: string, raw: string): string => `${prefix}${raw.replace(/[^A-Za-z0-9_-]/g, '')}`;

const signalView = (s: WellbeingSignal): Record<string, unknown> => ({ kind: s.kind, key: s.key, params: s.params, refs: [...s.refs] });
const alertView = (a: WellbeingAlert): Record<string, unknown> => ({
  id: a.id,
  learnerId: a.learnerId,
  status: a.status,
  origin: a.origin,
  signals: a.signals.map(signalView),
  raisedAt: iso(a.raisedAt),
  updatedAt: iso(a.updatedAt),
  revision: a.revision,
  // a draft until a person reviewed it
  reviewed: a.status !== 'new',
});
const reviewView = (r: AlertReview): Record<string, unknown> => ({
  id: r.id,
  action: r.action,
  ...(r.routedTo !== null ? { routedTo: r.routedTo } : {}),
  recipients: r.recipients,
  note: r.note,
  reviewedBy: r.reviewedBy,
  reviewedAt: iso(r.reviewedAt),
});
const rulesView = (t: WellbeingThresholds, r: WellbeingRules | null): Record<string, unknown> => ({
  thresholds: t,
  ...(r ? { setBy: r.setBy, setAt: iso(r.setAt), revision: r.revision } : { revision: 0 }),
});

/** what each status a decision leads to (a note changes nothing) */
const AFTER: Readonly<Record<Exclude<ReviewDecision, 'note'>, AlertStatus>> = { acknowledge: 'acknowledged', dismiss: 'dismissed' };

export function handleWellbeingOperations(bus: OperationBus, d: WellbeingDeps): void {
  const event = (ctx: CallContext, name: string, subject: string, tenant: string, data: unknown): CloudEvent => ({
    specversion: '1.0',
    id: d.newId(),
    source: '/noema/agents',
    type: `noema.agents.${name}.v1`,
    subject,
    time: iso(d.now()),
    datacontenttype: 'application/json',
    tenantid: tenant,
    ...(ctx.correlationId ? { correlationid: ctx.correlationId } : {}),
    data,
  });
  const denied = (tx: TenancyTx, ctx: CallContext, tenantId: string, op: string, target: string | null, reason: string) =>
    tx.audit.append(
      { tenantId, action: op, target, outcome: 'denied', reasons: [reason], correlationId: ctx.correlationId ?? null },
      d.now(),
    );
  const refuse = async (
    tx: TenancyTx,
    ctx: CallContext,
    tenantId: string,
    op: string,
    target: string | null,
    rule: WellbeingRule,
    message: string,
  ): Promise<Result<never>> => {
    await denied(tx, ctx, tenantId, op, target, rule);
    return err(new NoemaError('input.constraint', message, { params: { rule } }));
  };
  const forbidden = (op: string, reason: string): NoemaError =>
    new NoemaError('auth.forbidden', `${op} refused (${reason})`, { params: { action: op, reason } });
  const stale = (revision: number): NoemaError =>
    new NoemaError('state.stale_revision', `it is at revision ${String(revision)}`, { params: { revision } });
  const notFound = (id: string): NoemaError =>
    new NoemaError('state.not_found', `no alert ${id}`, { params: { entity: 'wellbeing_alert', id } });

  /** a member (else not found), the switches on; `person`: a person acts (not an agent); `write`: not being erased */
  const gate = async (
    tx: TenancyTx,
    ctx: CallContext,
    op: string,
    tenantId: string,
    o: { readonly person?: boolean; readonly write?: boolean } = {},
  ): Promise<Result<Tenant>> => {
    const member = await check(tx, ctx.principal.id, 'tenant.read', { tenantId }, { now: d.now() }, 'tenant', ctx.correlationId);
    if (!member.ok) return member;
    if (!(await featureOn(tx, tenantId, 'wellbeing_alerts')) || !(await featureOn(tx, tenantId, 'school'))) {
      await denied(tx, ctx, tenantId, op, null, 'switched_off');
      return err(switchedOff(op));
    }
    if ((o.person && ctx.principal.kind === 'agent') || ctx.principal.kind === 'service') {
      await denied(tx, ctx, tenantId, op, null, 'person_acts');
      return err(forbidden(op, 'person_acts'));
    }
    if (o.write && !(await tx.classroom.writable(tenantId))) {
      await denied(tx, ctx, tenantId, op, null, 'erasing');
      return err(
        new NoemaError('input.constraint', 'Your data in this institution is being erased: nothing is written in your name now.', {
          params: { rule: 'erasing' },
        }),
      );
    }
    return ok(member.value.tenant as Tenant);
  };

  /** the person's live wellbeing roles in the tenant: the units each is given in */
  const myRoles = async (tx: TenancyTx, person: string, tenantId: string) =>
    (await tx.school.unitRoles(tenantId, { personId: person })).filter(
      r => r.revokedAt === null && r.personId === person && (WELLBEING_ROLES as readonly string[]).includes(r.role),
    );

  /** whether a wellbeing role of the person allowing `action` reaches the learner (as inst.person_wellbeing_for_learner) */
  const reaches = async (
    tx: TenancyTx,
    person: string,
    tenantId: string,
    learnerId: string,
    action: 'wellbeing.review' | 'wellbeing.counsel',
  ) => {
    const roles = (await myRoles(tx, person, tenantId)).filter(r =>
      (UNIT_BUILTIN_ROLES as Readonly<Record<string, readonly string[]>>)[r.role]?.includes(action),
    );
    if (!roles.length) return false;
    const given = new Set(roles.map(r => r.unitId));
    const places = await tx.enrolment.learnerPlaces(tenantId, learnerId);
    const units = new Set(places.unitIds);
    for (const c of places.classIds) {
      const u = await tx.school.unitOfClass(tenantId, c);
      if (u) units.add(u.id);
    }
    for (const u of units) if ((await tx.school.ancestors(tenantId, u)).some(s => given.has(s.unitId))) return true;
    return false;
  };

  const thresholdsOf = async (tx: TenancyTx, tenantId: string) => {
    const r = await tx.wellbeing.rules(tenantId);
    return { rules: r, thresholds: r ? withDefaults(r.thresholds) : DEFAULT_WELLBEING };
  };

  /** an alert the person may read and act on (else not found, audited) */
  const alertFor = async (tx: TenancyTx, ctx: CallContext, op: string, tenantId: string, id: string) => {
    const a = await tx.wellbeing.alert(tenantId, id);
    if (!a || !(await reaches(tx, ctx.principal.id, tenantId, a.learnerId, 'wellbeing.review'))) {
      await denied(tx, ctx, tenantId, op, id, 'not_found');
      return null;
    }
    return a;
  };

  bus.handle('agents.get_wellbeing_rules', async (input: { tenantId: string }, ctx) => {
    const op = 'agents.get_wellbeing_rules';
    return d.transact(ctx.principal.id, async tx => {
      const g = await gate(tx, ctx, op, input.tenantId);
      if (!g.ok) return g;
      const { rules, thresholds } = await thresholdsOf(tx, input.tenantId);
      return ok({ data: rulesView(thresholds, rules) });
    });
  });

  bus.handle(
    'agents.set_wellbeing_rules',
    async (input: { tenantId: string; thresholds: Partial<WellbeingThresholds>; revision: number }, ctx) => {
      const op = 'agents.set_wellbeing_rules';
      const person = ctx.principal.id;
      const now = d.now();
      return d.transact(person, async tx => {
        const g = await gate(tx, ctx, op, input.tenantId, { person: true, write: true });
        if (!g.ok) return g;
        const root = (await tx.school.units(input.tenantId, { archived: false })).find(u => u.kind === 'school') ?? null;
        const manager = holds(await tx.tenancy.myMembership(input.tenantId), MANAGERS);
        const counsellorAtRoot =
          root !== null && (await myRoles(tx, person, input.tenantId)).some(r => r.role === 'counsellor' && r.unitId === root.id);
        if (!manager && !counsellorAtRoot) {
          if ((await myRoles(tx, person, input.tenantId)).some(r => r.role === 'counsellor'))
            return refuse(tx, ctx, input.tenantId, op, null, 'not_root', 'Only the counsellor of the whole school sets its thresholds.');
          await denied(tx, ctx, input.tenantId, op, null, 'not_allowed');
          return err(forbidden(op, 'not_allowed'));
        }
        const was = await tx.wellbeing.rules(input.tenantId);
        if ((was?.revision ?? 0) !== input.revision) return err(stale(was?.revision ?? 0));
        const thresholds = withDefaults({ ...(was?.thresholds ?? {}), ...input.thresholds });
        if (thresholdsProblem(thresholds))
          return refuse(tx, ctx, input.tenantId, op, null, 'thresholds', 'Each threshold is a whole number in its range.');
        const r: WellbeingRules = {
          tenantId: input.tenantId,
          unitId: root?.id ?? null,
          thresholds,
          setBy: person,
          setAt: now,
          revision: input.revision + 1,
        };
        if (!(await tx.wellbeing.saveRules(r, input.revision))) return err(stale(input.revision));
        await audited(tx, ctx, now, input.tenantId, op, input.tenantId, [manager ? 'manager' : 'counsellor']);
        const e = event(ctx, 'WellbeingRulesSet', input.tenantId, input.tenantId, { tenantId: input.tenantId, revision: r.revision });
        await tx.outbox.append([e]);
        return ok({ data: rulesView(thresholds, r), events: [e.id] });
      });
    },
  );

  bus.handle('agents.scan_wellbeing', async (input: { tenantId: string }, ctx) => {
    const op = 'agents.scan_wellbeing';
    const person = ctx.principal.id;
    const now = d.now();
    return d.transact(person, async tx => {
      const g = await gate(tx, ctx, op, input.tenantId, { write: true });
      if (!g.ok) return g;
      if (!(await myRoles(tx, person, input.tenantId)).length) {
        await denied(tx, ctx, input.tenantId, op, null, 'not_allowed');
        return err(forbidden(op, 'not_allowed'));
      }
      const { thresholds: t } = await thresholdsOf(tx, input.tenantId);
      const learners = (await tx.wellbeing.reach(input.tenantId)).slice(0, WL.maxScan);
      const timeZone = await tenantTimeZone(tx, input.tenantId);
      const facts = await tx.wellbeing.facts(input.tenantId, learners, now - t.windowDays * DAY, now + 1);
      const origin = ctx.principal.kind === 'agent' ? 'agent' : 'scan';
      let raised = 0;
      let updated = 0;
      for (const f of facts) {
        const signals = signalsOf(f, t, now, timeZone);
        if (!signals.length) continue;
        const alerts = await tx.wellbeing.alerts(input.tenantId, { learnerId: f.learnerId, limit: 20 });
        const step = scanStep(signals, alerts, t, now);
        if (step.step === 'raise') {
          const a: WellbeingAlert = {
            id: safeId('wa_', d.newId()),
            tenantId: input.tenantId,
            learnerId: f.learnerId,
            signals,
            origin,
            raisedBy: person,
            raisedAt: now,
            status: 'new',
            updatedBy: person,
            updatedAt: now,
            revision: 1,
          };
          if (await tx.wellbeing.saveAlert(a, 0)) raised++;
        } else if (step.step === 'update') {
          const a = step.alert;
          if (await tx.wellbeing.saveAlert({ ...a, signals, updatedBy: person, updatedAt: now, revision: a.revision + 1 }, a.revision))
            updated++;
        }
      }
      await audited(tx, ctx, now, input.tenantId, op, input.tenantId, [origin, String(learners.length), String(raised), String(updated)]);
      const e = event(ctx, 'WellbeingScanned', input.tenantId, input.tenantId, {
        tenantId: input.tenantId,
        origin,
        learners: learners.length,
        raised,
        updated,
      });
      await tx.outbox.append([e]);
      return ok({ data: { learners: learners.length, raised, updated, at: iso(now) }, events: [e.id] });
    });
  });

  bus.handle(
    'agents.list_wellbeing_alerts',
    async (input: { tenantId: string; learnerId?: string; statuses?: AlertStatus[]; open?: boolean; limit?: number }, ctx) => {
      const op = 'agents.list_wellbeing_alerts';
      const person = ctx.principal.id;
      const now = d.now();
      return d.transact(person, async tx => {
        const g = await gate(tx, ctx, op, input.tenantId, { person: true });
        if (!g.ok) return g;
        if (!(await myRoles(tx, person, input.tenantId)).length) {
          await denied(tx, ctx, input.tenantId, op, null, 'not_allowed');
          return err(forbidden(op, 'not_allowed'));
        }
        const statuses = input.statuses ?? (input.open === false ? undefined : OPEN_STATUSES);
        const alerts = await tx.wellbeing.alerts(input.tenantId, {
          ...(input.learnerId !== undefined ? { learnerId: input.learnerId } : {}),
          ...(statuses ? { statuses } : {}),
          limit: Math.min(input.limit ?? 50, WL.maxList),
        });
        const counts: Record<string, number> = {};
        for (const a of alerts) counts[a.status] = (counts[a.status] ?? 0) + 1;
        return ok({ data: { alerts: alerts.map(alertView), counts, at: iso(now) } });
      });
    },
  );

  bus.handle('agents.get_wellbeing_alert', async (input: { tenantId: string; alertId: string }, ctx) => {
    const op = 'agents.get_wellbeing_alert';
    return d.transact(ctx.principal.id, async tx => {
      const g = await gate(tx, ctx, op, input.tenantId, { person: true });
      if (!g.ok) return g;
      const a = await alertFor(tx, ctx, op, input.tenantId, input.alertId);
      if (!a) return err(notFound(input.alertId));
      const [{ thresholds }, history, counsel] = await Promise.all([
        thresholdsOf(tx, input.tenantId),
        tx.wellbeing.reviews(input.tenantId, a.id),
        reaches(tx, ctx.principal.id, input.tenantId, a.learnerId, 'wellbeing.counsel'),
      ]);
      // the explanation: each signal with what was measured, the threshold and the records; what it is not
      return ok({
        data: {
          alert: alertView(a),
          history: history.map(reviewView),
          thresholds,
          explanation: { key: 'inst.wellbeing.explain', not: 'inst.wellbeing.explain_not' },
          youMay: {
            review: a.status !== 'dismissed',
            // a counsellor is never offered to hand it to the counsellors (phase-4 review S3-05): the hint only, the route stays open
            escalate: !counsel && a.status !== 'dismissed',
            contact: counsel && a.status !== 'new' && a.status !== 'dismissed',
          },
        },
      });
    });
  });

  bus.handle(
    'agents.review_wellbeing_alert',
    async (input: { tenantId: string; alertId: string; decision: ReviewDecision; note?: string; revision: number }, ctx) => {
      const op = 'agents.review_wellbeing_alert';
      const person = ctx.principal.id;
      const now = d.now();
      return d.transact(person, async tx => {
        const g = await gate(tx, ctx, op, input.tenantId, { person: true, write: true });
        if (!g.ok) return g;
        const a = await alertFor(tx, ctx, op, input.tenantId, input.alertId);
        if (!a) return err(notFound(input.alertId));
        if (a.revision !== input.revision) return err(stale(a.revision));
        const note = (input.note ?? '').trim();
        if (input.decision === 'note' && !note) return refuse(tx, ctx, input.tenantId, op, a.id, 'note_needed', 'Write the note.');
        if (a.status === 'dismissed' && input.decision !== 'acknowledge' && input.decision !== 'note')
          return refuse(tx, ctx, input.tenantId, op, a.id, 'closed', 'This alert was dismissed.');
        const status = input.decision === 'note' ? (a.status === 'new' ? 'acknowledged' : a.status) : AFTER[input.decision];
        const next: WellbeingAlert = { ...a, status, updatedBy: person, updatedAt: now, revision: a.revision + 1 };
        if (!(await tx.wellbeing.saveAlert(next, a.revision))) return err(stale(a.revision));
        const r: AlertReview = {
          id: safeId('wv_', d.newId()),
          tenantId: input.tenantId,
          alertId: a.id,
          learnerId: a.learnerId,
          action: input.decision,
          routedTo: null,
          recipients: 0,
          note,
          reviewedBy: person,
          reviewedAt: now,
        };
        await tx.wellbeing.addReview(r);
        // the audit keeps codes, never the note
        await audited(tx, ctx, now, input.tenantId, op, a.id, [input.decision, status]);
        const e = event(ctx, 'WellbeingAlertReviewed', a.id, input.tenantId, {
          tenantId: input.tenantId,
          alertId: a.id,
          decision: input.decision,
        });
        await tx.outbox.append([e]);
        return ok({ data: { alert: alertView(next), review: reviewView(r) }, events: [e.id] });
      });
    },
  );

  bus.handle(
    'agents.route_wellbeing_alert',
    async (input: { tenantId: string; alertId: string; to: RouteTarget; note?: string; revision: number }, ctx) => {
      const op = 'agents.route_wellbeing_alert';
      const person = ctx.principal.id;
      const now = d.now();
      return d.transact(person, async tx => {
        const g = await gate(tx, ctx, op, input.tenantId, { person: true, write: true });
        if (!g.ok) return g;
        const a = await alertFor(tx, ctx, op, input.tenantId, input.alertId);
        if (!a) return err(notFound(input.alertId));
        if (a.revision !== input.revision) return err(stale(a.revision));
        if (a.status === 'dismissed') return refuse(tx, ctx, input.tenantId, op, a.id, 'closed', 'This alert was dismissed.');
        const note = (input.note ?? '').trim();
        let recipients: readonly string[];
        let status: AlertStatus;
        if (input.to === 'counsellor') {
          recipients = (await tx.wellbeing.counsellors(input.tenantId, a.learnerId)).filter(p => p !== person);
          status = 'escalated';
        } else {
          // an invitation to talk: a counsellor's alone, after a person's review, with the reason written down
          if (!(await reaches(tx, person, input.tenantId, a.learnerId, 'wellbeing.counsel')))
            return refuse(tx, ctx, input.tenantId, op, a.id, 'counsellor_only', 'Only a counsellor invites someone to talk.');
          if (a.status === 'new')
            return refuse(tx, ctx, input.tenantId, op, a.id, 'review_first', 'Review the alert first: nothing leaves before a person has.');
          if (!note) return refuse(tx, ctx, input.tenantId, op, a.id, 'note_needed', 'Write down why, for the history.');
          recipients = await tx.wellbeing.contacts(input.tenantId, a.learnerId, input.to);
          status = 'contacted';
        }
        if (!recipients.length) return refuse(tx, ctx, input.tenantId, op, a.id, 'no_recipients', 'There is nobody to send it to.');
        const next: WellbeingAlert = { ...a, status, updatedBy: person, updatedAt: now, revision: a.revision + 1 };
        if (!(await tx.wellbeing.saveAlert(next, a.revision))) return err(stale(a.revision));
        const r: AlertReview = {
          id: safeId('wv_', d.newId()),
          tenantId: input.tenantId,
          alertId: a.id,
          learnerId: a.learnerId,
          action: input.to === 'counsellor' ? 'escalate' : 'contact',
          routedTo: input.to,
          recipients: recipients.length,
          note,
          reviewedBy: person,
          reviewedAt: now,
        };
        await tx.wellbeing.addReview(r);
        // escalated: the counsellors see the alert; an invitation: who would like to talk, and about whom — nothing else
        const tell: Notification[] = recipients.map(who => ({
          id: safeId('nt_', d.newId()),
          personId: who,
          tenantId: input.tenantId,
          kind: input.to === 'counsellor' ? 'wellbeing.escalated' : 'wellbeing.contact',
          params: input.to === 'counsellor' ? { alertId: a.id } : { from: person, learnerId: a.learnerId },
          source: input.to === 'counsellor' ? `wellbeing:${a.id}` : `wellbeing:contact:${r.id}`,
          createdBy: person,
          createdAt: now,
          readAt: null,
        }));
        await tx.notify.tell(tell);
        await audited(tx, ctx, now, input.tenantId, op, a.id, [input.to, String(recipients.length)]);
        const e = event(ctx, 'WellbeingAlertRouted', a.id, input.tenantId, {
          tenantId: input.tenantId,
          alertId: a.id,
          to: input.to,
          recipients: recipients.length,
        });
        await tx.outbox.append([e]);
        return ok({ data: { alert: alertView(next), review: reviewView(r) }, events: [e.id] });
      });
    },
  );
}
