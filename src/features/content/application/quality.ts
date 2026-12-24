/**
 * Content quality from mistakes (plan LX-QUAL, feature Ξ27, docs/adr/048).
 *
 *  · refreshItemStats (the worker, every few minutes): each class and each tenant whose learners shared new answers
 *    (raw answer.given events of a share contract) is analysed again, subject by subject
 *    (src/features/content/domain/distractor_stats.ts), and its statistics replaced; every flag raised since the last
 *    analysis is told once as DistractorFlagged (ids only), with the analysis, in one transaction. An erasure marks the
 *    tenant's statistics to be worked out again without the person's answers.
 *  · library.get_distractor_stats: a class's teachers read their class's statistics, the tenant's managers every class's
 *    and the whole tenant's (no class named). Without a subject, the subjects analysed. Counts only: no learner is named,
 *    and an exercise answered by fewer than five learners is not shown. A flag is a sign for a person to check; nothing
 *    here changes a pack.
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { err, ok } from '../../../kernel/result.ts';
import type { CloudEvent } from '../../../contracts/events/cloudevents.ts';
import type { ItemStat, ItemStatsScope } from '../../../contracts/quality.ts';
import { holds, MANAGERS } from '../../../contracts/tenancy.ts';
import type { ItemStatsWork } from '../../../ports/quality.ts';
import type { TenancyTx, TenancyUnitOfWork } from '../../../ports/tenancy.ts';
import type { CallContext, OperationBus } from '../../platform/application/operation-bus.ts';
import { analyse, raisedSince } from '../domain/distractor_stats.ts';

const iso = (t: number): string => new Date(t).toISOString();

export interface RefreshDeps {
  readonly work: ItemStatsWork;
  readonly now: () => number;
  readonly newId: () => string;
  /** scopes per pass (default 50) */
  readonly limit?: number;
}

/** One pass: the scopes with new answers analysed again; how many, and how many flags were raised. */
export async function refreshItemStats(d: RefreshDeps): Promise<{ readonly scopes: number; readonly flagged: number }> {
  let flagged = 0;
  const due = await d.work.due(d.limit ?? 50);
  for (const ref of due) {
    const [{ answers, through }, before] = await Promise.all([d.work.answers(ref), d.work.current(ref)]);
    // an exercise voided by an earlier pass stays voided (docs/adr/048, S2-27): the evidence is judged without it. A
    // scope marked to be worked out again from the start (an erasure's recount) hands back nothing voided, so an
    // exercise whose evidence went with the erased answers is judged afresh (R2-S2-17)
    const carried = new Set(before.filter(i => i.voided).map(i => i.item));
    // how many options each exercise offered, as the devices said (S2-27): the most any answer names
    const options = new Map<string, number>();
    for (const x of answers) if (x.options !== undefined) options.set(x.item, Math.max(options.get(x.item) ?? 0, x.options));
    const a = analyse(answers, { voided: carried, optionCount: item => options.get(item) });
    const now = d.now();
    const scope: ItemStatsScope = {
      ...ref,
      learners: a.learners,
      answers: a.answers,
      hidden: a.hidden,
      rounds: a.rounds,
      through: Math.max(through, 0),
      computedAt: now,
    };
    const raised = raisedSince(before, a.items);
    const voided = new Set(a.voided);
    const events: CloudEvent[] = raised.map(f => ({
      specversion: '1.0',
      id: d.newId(),
      source: '/noema/library',
      type: 'noema.library.DistractorFlagged.v1',
      subject: `${ref.subject}/${f.item}`,
      time: iso(now),
      datacontenttype: 'application/json',
      tenantid: ref.tenantId,
      data: {
        tenantId: ref.tenantId,
        ...(ref.classId !== null ? { classId: ref.classId } : {}),
        subject: ref.subject,
        item: f.item,
        ...(f.option !== null ? { option: f.option } : {}),
        flag: f.flag,
        voided: voided.has(f.item),
      },
    }));
    await d.work.save(scope, a.items, events);
    flagged += raised.length;
  }
  return { scopes: due.length, flagged };
}

export interface QualityDeps {
  readonly transact: TenancyUnitOfWork;
  readonly now: () => number;
}

interface StatsInput {
  readonly tenantId: string;
  readonly classId?: string;
  readonly subject?: string;
  readonly item?: string;
  readonly flaggedOnly?: boolean;
}

const itemView = (i: ItemStat): Record<string, unknown> => ({
  item: i.item,
  n: i.n,
  p: i.p,
  d: i.d,
  ...(i.medianMs !== null ? { medianMs: i.medianMs } : {}),
  helped: i.helped,
  options: i.options.map(o => ({ option: o.option, key: o.key, n: o.n, share: o.share, upper: o.upper, lower: o.lower, flags: o.flags })),
  flags: i.flags,
  voided: i.voided,
});
const scopeView = (s: ItemStatsScope): Record<string, unknown> => ({
  subject: s.subject,
  learners: s.learners,
  answers: s.answers,
  hidden: s.hidden,
  rounds: s.rounds,
  computedAt: iso(s.computedAt),
});

export function handleQualityOperations(bus: OperationBus, d: QualityDeps): void {
  const noTenant = (): NoemaError => new NoemaError('state.not_found', 'no tenant', { params: { entity: 'tenant' } });
  const noClass = (id: string): NoemaError => new NoemaError('state.not_found', `no class ${id}`, { params: { entity: 'class' } });
  const forbidden = (reason: string): NoemaError =>
    new NoemaError('auth.forbidden', `library.get_distractor_stats refused (${reason})`, {
      params: { action: 'library.get_distractor_stats', reason },
    });

  /** a class's teachers and the tenant's managers; the whole tenant only its managers; a switched-off tenant only them */
  const mayRead = async (tx: TenancyTx, input: StatsInput): Promise<NoemaError | null> => {
    const [tenant, m] = await Promise.all([tx.tenancy.getTenant(input.tenantId), tx.tenancy.myMembership(input.tenantId)]);
    if (!tenant || !m || m.status !== 'active') return noTenant();
    const manager = holds(m, MANAGERS);
    // the same rule as every other class read (S2-32): a suspended tenant is read by nobody, a switched-off one by its
    // managers only
    if (tenant.status !== 'active' || (!tenant.enabled && !manager)) return forbidden('tenant_suspended');
    if (input.classId === undefined) return manager ? null : forbidden('not_allowed');
    const space = await tx.classroom.space(input.classId);
    if (!space || space.tenantId !== input.tenantId) return noClass(input.classId);
    if (manager) return null;
    return (await tx.classroom.standing(input.tenantId, input.classId)).teacher ? null : forbidden('not_allowed');
  };

  bus.handle('library.get_distractor_stats', async (input: StatsInput, ctx: CallContext) =>
    d.transact(ctx.principal.id, async tx => {
      const no = await mayRead(tx, input);
      if (no) {
        if (no.code === 'auth.forbidden')
          await tx.audit.append(
            {
              tenantId: input.tenantId,
              action: 'library.get_distractor_stats',
              target: input.classId ?? null,
              outcome: 'denied',
              reasons: [String(no.params['reason'] ?? 'not_allowed')],
              correlationId: ctx.correlationId ?? null,
            },
            d.now(),
          );
        return err(no);
      }
      const classId = input.classId ?? null;
      const where = { tenantId: input.tenantId, ...(input.classId !== undefined ? { classId: input.classId } : {}) };
      if (input.subject === undefined) {
        const scopes = await tx.quality.scopes(input.tenantId, classId);
        return ok({ data: { ...where, subjects: scopes.map(scopeView) } });
      }
      const ref = { tenantId: input.tenantId, classId, subject: input.subject };
      const scope = await tx.quality.scope(ref);
      if (!scope) return ok({ data: { ...where, subject: input.subject, items: [] } });
      const items = (await tx.quality.items(ref)).filter(
        i => (input.item === undefined || i.item === input.item) && (!input.flaggedOnly || i.flags.length > 0),
      );
      return ok({ data: { ...where, ...scopeView(scope), items: items.map(itemView) } });
    }),
  );
}
