/**
 * The gate of every teacher-development operation (docs/adr/062, 063, 099): whether the person may train here (`write`:
 * start or change something of theirs). The tenant's switch (setting tdev.enabled, docs/adr/016) off refuses with
 * switched_off and keeps the data; a write while the person's data in the tenant is being erased is refused (rule
 * `erasing`, phase-3 review S1-05). A refusal is audited (not a non-member's); practice never is.
 */
import { NoemaError } from '../../../kernel/errors.ts';
import type { CloudEvent } from '../../../contracts/events/cloudevents.ts';
import type { TdevLocale } from '../../../contracts/tdev.ts';
import type { TenancyTx } from '../../../ports/tenancy.ts';
import { featureOn } from '../../org/application/features.ts';
import type { CallContext } from '../../platform/application/operation-bus.ts';
import { mayTrain, type TrainingRefusal } from '../domain/access.ts';

const noTenant = (): NoemaError => new NoemaError('state.not_found', 'no tenant', { params: { entity: 'tenant' } });
const refusal = (action: string, no: TrainingRefusal): NoemaError =>
  no === 'not_member' ? noTenant() : new NoemaError('auth.forbidden', `${action} refused (${no})`, { params: { action, reason: no } });

export const iso = (t: number): string => new Date(t).toISOString();
export const safeId = (prefix: string, raw: string): string => `${prefix}${raw.replace(/[^A-Za-z0-9_-]/g, '')}`;
export const localeOf = (l: string | undefined): TdevLocale => (l as TdevLocale | undefined) ?? 'en';
export const rule = (r: string, message: string): NoemaError => new NoemaError('input.constraint', message, { params: { rule: r } });
export const notFound = (entity: string, id: string): NoemaError =>
  new NoemaError('state.not_found', `no ${entity} ${id}`, { params: { entity } });
export const stale = (entity: string): NoemaError => new NoemaError('state.stale_revision', 'it moved on', { params: { entity } });

/** A teacher-development event: ids only. */
export function tdevEvent(
  newId: () => string,
  ctx: CallContext,
  now: number,
  name: string,
  subject: string,
  tenantId: string,
  data: Record<string, unknown>,
): CloudEvent {
  return {
    specversion: '1.0',
    id: newId(),
    source: '/noema/tdev',
    type: `noema.tdev.${name}.v1`,
    subject,
    time: iso(now),
    datacontenttype: 'application/json',
    tenantid: tenantId,
    ...(ctx.correlationId ? { correlationid: ctx.correlationId } : {}),
    data,
  };
}

export async function trainingGate(
  tx: TenancyTx,
  ctx: CallContext,
  now: number,
  action: string,
  tenantId: string,
  write: boolean,
): Promise<NoemaError | null> {
  const [tenant, m, on] = await Promise.all([
    tx.tenancy.getTenant(tenantId),
    tx.tenancy.myMembership(tenantId),
    featureOn(tx, tenantId, 'tdev'),
  ]);
  // the effective setting tdev.enabled: the tenant's feature switch, else the platform's level (S1-12, S2-10)
  const no = mayTrain(ctx.principal.id, tenant, m, on, write);
  // a write while the person's data in the tenant is being erased would outlive the erasure (phase-3 review S1-05)
  if (!no && write && !(await tx.classroom.writable(tenantId))) {
    await tx.audit.append(
      { tenantId, action, target: null, outcome: 'denied', reasons: ['erasing'], correlationId: ctx.correlationId ?? null },
      now,
    );
    return rule('erasing', 'your data in this tenant is being erased');
  }
  if (!no) return null;
  if (no !== 'not_member')
    await tx.audit.append(
      { tenantId, action, target: null, outcome: 'denied', reasons: [no], correlationId: ctx.correlationId ?? null },
      now,
    );
  return refusal(action, no);
}
