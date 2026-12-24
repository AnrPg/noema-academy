/**
 * A single-level organisation on the operation bus (plan O1-ORG, docs/adr/049): org.get_settings, org.update_settings and
 * org.get_setup. Every call runs as the signed-in person in one unit of work, so the store's row-level security applies
 * and a change commits with its event (ADR 013) and its audit entry.
 *
 *  · Any member reads the settings; until a manager saves them, they are the country's defaults (revision 0), so a tutor
 *    who just created the practice can invite learners straight away.
 *  · Only an owner or admin changes them (authorize(): tenant.update, docs/adr/015), from the revision they read; a stale
 *    revision is refused (state.stale_revision). The event and the audit name the fields changed, never their values.
 *  · The setup is worked out on each call from what the tenant has (settings, DPA, invitations, learners): never stored.
 *  · A tenant the caller does not belong to answers as not found.
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { err, ok } from '../../../kernel/result.ts';
import type { CloudEvent } from '../../../contracts/events/cloudevents.ts';
import { invitationState } from '../../../contracts/enrolment.ts';
import type { TenancyUnitOfWork } from '../../../ports/tenancy.ts';
import type { Tenant } from '../domain/tenant.ts';
import {
  applySettings,
  changedFields,
  defaultOrgSettings,
  settingsProblem,
  setupOf,
  type OrgSettings,
  type SettingsPatch,
} from '../domain/settings.ts';
import type { CallContext, OperationBus } from '../../platform/application/operation-bus.ts';
import { audited, check } from '../../identity/application/access.ts';

export interface OrgSettingsDeps {
  readonly transact: TenancyUnitOfWork;
  readonly now: () => number;
  readonly newId: () => string;
}

const view = (s: OrgSettings): Record<string, unknown> => ({
  tenantId: s.tenantId,
  timeZone: s.timeZone,
  locale: s.locale,
  currency: s.currency,
  lessonMinutes: s.lessonMinutes,
  freeCancelHours: s.freeCancelHours,
  weekStart: s.weekStart,
  subjects: s.subjects,
  terms: s.terms,
  saved: s.revision > 0,
  revision: s.revision,
  ...(s.revision > 0 ? { updatedAt: new Date(s.updatedAt).toISOString() } : {}),
});
const notFound = (id: string): NoemaError => new NoemaError('state.not_found', `no tenant ${id}`, { params: { entity: 'tenant', id } });
const rule = (r: string, message: string): NoemaError => new NoemaError('input.constraint', message, { params: { rule: r } });
const stale = (id: string, revision: number): NoemaError =>
  new NoemaError('state.stale_revision', `the settings of ${id} are at revision ${String(revision)}`, { params: { revision } });

export function handleOrgSettingsOperations(bus: OperationBus, d: OrgSettingsDeps): void {
  const event = (ctx: CallContext, tenant: string, data: unknown): CloudEvent => ({
    specversion: '1.0',
    id: d.newId(),
    source: '/noema/org',
    type: 'noema.org.OrgSettingsChanged.v1',
    subject: tenant,
    time: new Date(d.now()).toISOString(),
    datacontenttype: 'application/json',
    tenantid: tenant,
    ...(ctx.correlationId ? { correlationid: ctx.correlationId } : {}),
    data,
  });

  bus.handle('org.get_settings', async (input: { tenantId: string }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const allowed = await check(tx, ctx.principal.id, 'tenant.read', { tenantId: input.tenantId }, { now: d.now() });
      if (!allowed.ok) return err(allowed.error.code === 'state.not_found' ? notFound(input.tenantId) : allowed.error);
      const t = allowed.value.tenant as Tenant | null;
      if (!t) return err(notFound(input.tenantId));
      const s = (await tx.org.settings(t.id)) ?? defaultOrgSettings(t.id, t.country);
      return ok({ data: view(s) });
    }),
  );

  bus.handle('org.update_settings', async (input: { tenantId: string; revision: number } & SettingsPatch, ctx) => {
    const person = ctx.principal.id;
    return d.transact(person, async tx => {
      const allowed = await check(tx, person, 'tenant.update', { tenantId: input.tenantId }, { now: d.now() });
      if (!allowed.ok) return err(allowed.error.code === 'state.not_found' ? notFound(input.tenantId) : allowed.error);
      const t = allowed.value.tenant as Tenant | null;
      if (!t) return err(notFound(input.tenantId));
      const before = (await tx.org.settings(t.id)) ?? defaultOrgSettings(t.id, t.country);
      if (before.revision !== input.revision) return err(stale(t.id, before.revision));
      const patch: SettingsPatch = {
        ...(input.timeZone !== undefined ? { timeZone: input.timeZone } : {}),
        ...(input.locale !== undefined ? { locale: input.locale } : {}),
        ...(input.currency !== undefined ? { currency: input.currency } : {}),
        ...(input.lessonMinutes !== undefined ? { lessonMinutes: input.lessonMinutes } : {}),
        ...(input.freeCancelHours !== undefined ? { freeCancelHours: input.freeCancelHours } : {}),
        ...(input.weekStart !== undefined ? { weekStart: input.weekStart } : {}),
        ...(input.subjects !== undefined ? { subjects: input.subjects } : {}),
        ...(input.terms !== undefined ? { terms: input.terms } : {}),
      };
      const problem = settingsProblem(patch);
      if (problem) {
        const what: Record<typeof problem, string> = {
          time_zone: `${String(input.timeZone)} is not a time zone`,
          currency: `${String(input.currency)} is not a currency`,
          lesson_minutes: 'a lesson lasts 15 to 240 minutes',
          cancel_hours: 'the free-cancellation notice is 0 to 168 hours',
          subjects: 'at most 20 subjects of at most 60 characters',
          terms: 'at most 200 renamed words, each a known term and language and a word of 1 to 60 characters',
          terms_duplicate: 'a term is renamed at most once in each language',
        };
        return err(rule(problem, what[problem]));
      }
      const next = applySettings(before, patch, d.now());
      if (!(await tx.org.saveSettings(next, before.revision))) return err(stale(t.id, before.revision));
      const changed = changedFields(before, next);
      const e = event(ctx, t.id, { tenantId: t.id, revision: next.revision, changed });
      await audited(tx, ctx, d.now(), t.id, 'org.update_settings', t.id, changed);
      await tx.outbox.append([e]);
      return ok({ data: view(next), events: [e.id] });
    });
  });

  bus.handle('org.get_setup', async (input: { tenantId: string }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const allowed = await check(tx, ctx.principal.id, 'tenant.update', { tenantId: input.tenantId }, { now: d.now() });
      if (!allowed.ok) return err(allowed.error.code === 'state.not_found' ? notFound(input.tenantId) : allowed.error);
      const t = allowed.value.tenant as Tenant | null;
      if (!t) return err(notFound(input.tenantId));
      const now = d.now();
      // one after the other: a transaction runs one statement at a time
      const saved = await tx.org.settings(t.id);
      const dpa = await tx.consent.dpa(t.id);
      const invitations = await tx.enrolment.invitations(t.id);
      const roles = await tx.org.roleCounts(t.id);
      const members = await tx.tenancy.countMembers(t.id);
      const s = setupOf({
        settingsSaved: saved !== null,
        dpaSigned: dpa !== null,
        openInvitations: invitations.filter(i => i.role === 'learner' && invitationState(i, now) === 'active').length,
        learners: roles.learner ?? 0,
        members,
        maxMembers: t.maxMembers,
      });
      return ok({
        data: {
          tenantId: t.id,
          steps: s.steps,
          ...(s.next ? { next: s.next } : {}),
          done: s.done,
          learners: s.learners,
          seatsLeft: s.seatsLeft,
        },
      });
    }),
  );
}
