/**
 * The tenant's feature switches on the operation bus (docs/adr/016, phase-3 review S2-10): org.get_features and
 * org.set_feature. Each feature of the institutions' area whose rollback is "feature flag per tenant off: the data stays,
 * the feature is hidden" — teacher development (`tdev`), lesson planning (`plan`), the pedagogy policy at run time
 * (`pedagogy`) — is the setting `<feature>.enabled`; its effective value is the tenant's switch when a manager set one,
 * else the platform's default (src/contracts/features.ts). The features' own gates read it (`featureOn`) and refuse with
 * the reason `switched_off` while it is off; nothing of their data is touched.
 *
 *  · Any member reads the switches (authorize(): tenant.read); an owner or admin sets one (tenant.update).
 *  · A switch names who set it: not while that person's data in the tenant is being erased (rule `erasing`, S1-05).
 *  · A change is audited (`org.set_feature`, reasons the feature and on / off) and emits `SettingChanged` (key
 *    `<feature>.enabled`, level tenant) with the change, in one unit of work (ADR 013).
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { err, ok } from '../../../kernel/result.ts';
import type { CloudEvent } from '../../../contracts/events/cloudevents.ts';
import { FEATURE_OPERATIONS, FEATURES, featureEnabled, featureSetting, type FeatureId } from '../../../contracts/features.ts';
import type { TenancyTx, TenancyUnitOfWork } from '../../../ports/tenancy.ts';
import type { OperationBus } from '../../platform/application/operation-bus.ts';
import { audited, check } from '../../identity/application/access.ts';

export interface FeatureSwitchDeps {
  readonly transact: TenancyUnitOfWork;
  readonly now: () => number;
  readonly newId: () => string;
}

const iso = (t: number): string => new Date(t).toISOString();
const notFound = (id: string): NoemaError => new NoemaError('state.not_found', `no tenant ${id}`, { params: { entity: 'tenant', id } });
const rule = (r: string, message: string): NoemaError => new NoemaError('input.constraint', message, { params: { rule: r } });

/** Whether `feature` is on for the tenant, as its gates read it (the platform's off, else the tenant's switch, else the platform's level). */
export async function featureOn(tx: TenancyTx, tenantId: string, feature: FeatureId): Promise<boolean> {
  const [sw, platform] = await Promise.all([tx.features.switchOf(tenantId, feature), tx.features.platformSwitchOf(feature)]);
  return featureEnabled(feature, sw, platform).enabled;
}

/** The refusal of an operation of a feature that is switched off (the feature is hidden; its data stays). */
export const switchedOff = (action: string): NoemaError =>
  new NoemaError('auth.forbidden', `${action} refused (switched_off)`, { params: { action, reason: 'switched_off' } });

export function handleFeatureSwitchOperations(bus: OperationBus, d: FeatureSwitchDeps): void {
  bus.handle('org.get_features', async (input: { tenantId: string }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const allowed = await check(tx, ctx.principal.id, 'tenant.read', { tenantId: input.tenantId }, { now: d.now() });
      if (!allowed.ok) return err(allowed.error.code === 'state.not_found' ? notFound(input.tenantId) : allowed.error);
      const set = new Map((await tx.features.switches(input.tenantId)).map(s => [s.feature, s]));
      const platform = await Promise.all(FEATURES.map(f => tx.features.platformSwitchOf(f)));
      return ok({
        data: {
          tenantId: input.tenantId,
          features: FEATURES.map((feature, k) => {
            const sw = set.get(feature) ?? null;
            return {
              feature,
              ...featureEnabled(feature, sw, platform[k] ?? null),
              ...(sw ? { tenantSwitch: sw.enabled, setAt: iso(sw.setAt) } : {}),
              operations: FEATURE_OPERATIONS[feature],
            };
          }),
        },
      });
    }),
  );

  bus.handle('org.set_feature', async (input: { tenantId: string; feature: FeatureId; enabled: boolean }, ctx) => {
    const now = d.now();
    const person = ctx.principal.id;
    if (!(FEATURES as readonly string[]).includes(input.feature)) return err(rule('feature', `no feature ${input.feature}`));
    return d.transact(person, async tx => {
      const allowed = await check(tx, person, 'tenant.update', { tenantId: input.tenantId }, { now }, 'tenant', ctx.correlationId);
      if (!allowed.ok) return err(allowed.error.code === 'state.not_found' ? notFound(input.tenantId) : allowed.error);
      // the switch names who set it: not while that person's data in the tenant is being erased (S1-05)
      if (!(await tx.classroom.writable(input.tenantId))) {
        await tx.audit.append(
          {
            tenantId: input.tenantId,
            action: 'org.set_feature',
            target: input.tenantId,
            outcome: 'denied',
            reasons: ['erasing'],
            correlationId: ctx.correlationId ?? null,
          },
          now,
        );
        return err(rule('erasing', 'your data in this tenant is being erased'));
      }
      // the value it has already: nothing is written, audited or announced (the bus's noop, R2-S1-11; S1R2-13)
      const was = await tx.features.switchOf(input.tenantId, input.feature);
      if (was?.enabled === input.enabled)
        return ok({
          data: { tenantId: input.tenantId, feature: input.feature, enabled: input.enabled, setAt: iso(was.setAt) },
          noop: true,
        });
      await tx.features.setSwitch({ tenantId: input.tenantId, feature: input.feature, enabled: input.enabled, setBy: person, setAt: now });
      await audited(tx, ctx, now, input.tenantId, 'org.set_feature', input.tenantId, [input.feature, input.enabled ? 'on' : 'off']);
      const e: CloudEvent = {
        specversion: '1.0',
        id: d.newId(),
        source: '/noema/org',
        type: 'noema.platform.SettingChanged.v1',
        subject: input.tenantId,
        time: iso(now),
        datacontenttype: 'application/json',
        tenantid: input.tenantId,
        ...(ctx.correlationId ? { correlationid: ctx.correlationId } : {}),
        data: { tenantId: input.tenantId, key: featureSetting(input.feature), level: 'tenant', value: input.enabled },
      };
      await tx.outbox.append([e]);
      return ok({
        data: { tenantId: input.tenantId, feature: input.feature, enabled: input.enabled, setAt: iso(now) },
        events: [e.id],
      });
    });
  });
}
