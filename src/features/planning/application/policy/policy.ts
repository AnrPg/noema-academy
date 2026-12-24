/**
 * Pedagogy at run time on the operation bus (plan LX-PED, docs/adr/027, docs/adr/064): pedagogy.list_bindings,
 * pedagogy.get_coverage, pedagogy.save_binding, pedagogy.publish_policy, pedagogy.preview_plan and
 * pedagogy.explain_decision, in the caller's tenancy unit of work; the catalogue is read in its own, before that one opens
 * (docs/adr/055; never a catalogue transaction inside a tenancy one: phase-3 review S1-01).
 *
 *  · A tenant runs on the catalogue's bindings with the priorities of «noema self-study» (LX-PED0) until its managers save
 *    their own; publishing freezes the draft as name@version, checked against a release of the catalogue, never changed.
 *  · A myth is never bound or chosen; the law's rules never run; every refusal names its rule (a reason code), is audited
 *    and changes nothing. Events carry ids only.
 *  · The preview runs the selector (src/features/planning/domain/policy/selector.ts): the teacher's choices stay as they
 *    are, and the answer says so (teacherChoicesKept, checked every time). Nothing of a preview is stored.
 *  · The tenant's policy in force — the setting pedagogy.policy_version at the tenant's level — is the policy it published
 *    last, else the catalogue's defaults: publishing sets it (SettingChanged), and the preview and the explanation run
 *    on it unless the call names another policy or `draft` (docs/adr/064, phase-3 review S1-07, S1R2-04).
 */
import { NoemaError } from '../../../../kernel/errors.ts';
import { err, ok } from '../../../../kernel/result.ts';
import type { CloudEvent } from '../../../../contracts/events/cloudevents.ts';
import {
  POLICY_ID_PATTERN,
  CATALOGUE_DEFAULTS,
  SELF_STUDY_POLICY_ID,
  SELF_STUDY_POLICY_NAME,
  TERM_STANDINGS,
  type PedagogyBinding,
  type PublishedPolicy,
  type RuntimeCoverage,
  type SavedBinding,
} from '../../../../contracts/pedagogy-runtime.ts';
import type { PedagogyUnitOfWork } from '../../../../ports/pedagogy.ts';
import type { TenancyTx, TenancyUnitOfWork } from '../../../../ports/tenancy.ts';
import { audited } from '../../../identity/application/access.ts';
import type { CallContext, OperationBus } from '../../../platform/application/operation-bus.ts';
import { catalogReader, type CatalogReader } from '../../../pedagogy/application/catalog.ts';
import type { CatalogIndex } from '../../../pedagogy/domain/catalog.ts';
import { mayChangePolicy, mayPreview, mayReadPolicy, type PolicyRefusal } from '../../domain/policy/access.ts';
import { featureOn, switchedOff } from '../../../org/application/features.ts';
import {
  bindingProblem,
  compareSemver,
  coverageCounts,
  defaultBindings,
  draftBindings,
  frozen,
  standingOf,
  type EffectiveBinding,
  type TermLookup,
} from '../../domain/policy/bindings.ts';
import { explain, keepsTeacherChoices, selectPlan, type PlanInput } from '../../domain/policy/selector.ts';

export interface PolicyDeps {
  readonly transact: TenancyUnitOfWork;
  /** the pedagogy catalogue's store (read only here) */
  readonly catalog: PedagogyUnitOfWork;
  /** the releases indexed once (shared with the catalogue's and the plans' operations; default: this feature's own) */
  readonly reader?: CatalogReader;
  readonly now: () => number;
  readonly newId: () => string;
}

const iso = (t: number): string => new Date(t).toISOString();
const rule = (r: string, message: string): NoemaError => new NoemaError('input.constraint', message, { params: { rule: r } });
const notFound = (entity: string, message: string): NoemaError => new NoemaError('state.not_found', message, { params: { entity } });

export const bindingView = (b: PedagogyBinding & { origin?: string; revision?: number; savedAt?: number }): Record<string, unknown> => ({
  term: b.term,
  rules: b.rules,
  priority: b.priority,
  coverage: b.coverage,
  ...(b.pendingReason !== undefined ? { pendingReason: b.pendingReason } : {}),
  ...(b.origin !== undefined ? { origin: b.origin } : {}),
  ...(b.revision !== undefined ? { revision: b.revision } : {}),
  ...(b.savedAt !== undefined ? { savedAt: iso(b.savedAt) } : {}),
});
const policyBrief = (p: PublishedPolicy): Record<string, unknown> => ({
  id: p.id,
  release: p.release,
  coverage: p.coverage,
  complete: p.complete,
  publishedAt: iso(p.publishedAt),
});

/** a value as JSON with its keys in order, so a binding read back from the store compares equal to the one written */
const canonical = (v: unknown): string =>
  JSON.stringify(v, (_k, x: unknown) =>
    x && typeof x === 'object' && !Array.isArray(x)
      ? Object.fromEntries(Object.entries(x as Record<string, unknown>).sort(([p], [q]) => (p < q ? -1 : p > q ? 1 : 0)))
      : x,
  );
/** the id of a policy's PedagogyPolicyPublished: the same for a retried publish, which answers the first (S1-18) */
const policyEventId = (tenantId: string, id: string): string => `ev_policy_${tenantId}_${id}`;

const lookupOf = (i: CatalogIndex): TermLookup => ({ term: id => i.term(id), selection: axis => i.axis(axis)?.selection });

interface Which {
  readonly tenantId: string;
  readonly policy?: string;
  readonly release?: string;
}
type PlanCall = Which & PlanInput & { readonly plan?: string };
/** the tenant's policy in force (pedagogy.policy_version at the tenant's level): its last published, else the defaults */
export const inForceOf = (published: readonly PublishedPolicy[]): string =>
  [...published].sort((a, b) => b.publishedAt - a.publishedAt || (a.id < b.id ? 1 : -1))[0]?.id ?? CATALOGUE_DEFAULTS;
/** the releases a read needs, read before its unit of work: the one named (or the newest) and a published policy's own */
interface ReadCatalogue {
  readonly named: CatalogIndex | NoemaError;
  readonly own?: CatalogIndex | NoemaError;
}

export function handlePolicyOperations(bus: OperationBus, d: PolicyDeps): void {
  const reader = d.reader ?? catalogReader();
  /*
   * A release of the catalogue (the newest unless one is named), read before a call's unit of work opens and never inside
   * it: a catalogue transaction inside a tenancy one holds a second connection of the pool, and a few such calls at a
   * time take every connection and wait for ever (phase-3 review S1-01).
   */
  const releases = (versions: readonly (string | undefined)[]): Promise<(CatalogIndex | NoemaError)[]> =>
    d.catalog(async tx => {
      const out: (CatalogIndex | NoemaError)[] = [];
      for (const v of versions) out.push(await reader.open(tx, v));
      return out;
    });
  const release = async (version: string | undefined): Promise<CatalogIndex | NoemaError> =>
    (await releases([version]))[0] ?? notFound('pedagogy_release', 'no pedagogy catalogue is imported yet');
  /** what a read needs of the catalogue: the release named (or the newest), and a published policy's own release */
  const forReading = async (ctx: CallContext, w: Which): Promise<ReadCatalogue> => {
    const own =
      w.release === undefined && w.policy !== undefined && w.policy !== SELF_STUDY_POLICY_ID
        ? await d.transact(ctx.principal.id, async tx => (await tx.policy.policies(w.tenantId)).find(x => x.id === w.policy)?.release)
        : undefined;
    const [named, kept] = await releases(own !== undefined ? [w.release, own] : [w.release]);
    return {
      named: named ?? notFound('pedagogy_release', 'no pedagogy catalogue is imported yet'),
      ...(own !== undefined && kept ? { own: kept } : {}),
    };
  };

  const denied = (tx: TenancyTx, ctx: CallContext, now: number, tenantId: string, action: string, target: string | null, reason: string) =>
    tx.audit.append({ tenantId, action, target, outcome: 'denied', reasons: [reason], correlationId: ctx.correlationId ?? null }, now);
  const refusal = (action: string, no: PolicyRefusal): NoemaError =>
    no === 'not_member'
      ? notFound('tenant', 'no tenant')
      : new NoemaError('auth.forbidden', `${action} refused (${no})`, { params: { action, reason: no } });
  /** the person's standing, checked by `may`; a refusal is audited */
  const gate = async (
    tx: TenancyTx,
    ctx: CallContext,
    now: number,
    action: string,
    tenantId: string,
    may: typeof mayReadPolicy,
  ): Promise<NoemaError | null> => {
    const [tenant, m, on] = await Promise.all([
      tx.tenancy.getTenant(tenantId),
      tx.tenancy.myMembership(tenantId),
      featureOn(tx, tenantId, 'pedagogy'),
    ]);
    const no = may(ctx.principal.id, tenant, m);
    // the tenant's switch pedagogy.enabled off hides the policy at run time from every member, its data kept (S2-10)
    if (no !== 'not_member' && !on) {
      await denied(tx, ctx, now, tenantId, action, null, 'switched_off');
      return switchedOff(action);
    }
    if (!no) return null;
    if (no !== 'not_member') await denied(tx, ctx, now, tenantId, action, null, no);
    return refusal(action, no);
  };

  /** the bindings named: the tenant's draft, the platform's default, or one of its published policies */
  const bindingsOf = async (
    tx: TenancyTx,
    i: CatalogIndex,
    w: Which,
  ): Promise<{ id: string; bindings: EffectiveBinding[]; release?: string } | NoemaError> => {
    const defaults = defaultBindings(i.release.bindings);
    if (w.policy === undefined) return { id: 'draft', bindings: draftBindings(defaults, await tx.policy.bindings(w.tenantId)) };
    if (w.policy === CATALOGUE_DEFAULTS)
      return { id: CATALOGUE_DEFAULTS, bindings: defaults.map(b => ({ ...b, origin: 'default' as const })) };
    if (w.policy === SELF_STUDY_POLICY_ID)
      return rule(
        'use_catalogue_defaults',
        `${SELF_STUDY_POLICY_ID} is the self-study session's policy, whose constraints bind no catalogue term; the catalogue's defaults are ${CATALOGUE_DEFAULTS}`,
      );
    const p = (await tx.policy.policies(w.tenantId)).find(x => x.id === w.policy);
    if (!p) return notFound('pedagogy_policy', `no policy ${w.policy}`);
    return { id: p.id, bindings: p.bindings.map(b => ({ ...b, origin: 'tenant' as const })), release: p.release };
  };

  /** read: the gate, the release (a published policy's own unless one is named), the bindings */
  const reading = async (tx: TenancyTx, ctx: CallContext, action: string, w: Which, may: typeof mayReadPolicy, cat: ReadCatalogue) => {
    const no = await gate(tx, ctx, d.now(), action, w.tenantId, may);
    if (no) return no;
    let i = cat.named;
    if (i instanceof NoemaError) return i;
    const b = await bindingsOf(tx, i, w);
    if (b instanceof NoemaError) return b;
    if (w.release === undefined && b.release !== undefined && b.release !== i.release.version) {
      // the policy's own release, read before this unit of work (a policy never changes: it is the one read then)
      const own = cat.own;
      if (own instanceof NoemaError) return own;
      if (own?.release.version !== b.release) return notFound('pedagogy_release', `no release ${b.release}`);
      i = own;
    }
    return { i, ...b };
  };

  bus.handle('pedagogy.list_bindings', async (input: Which, ctx) => {
    const cat = await forReading(ctx, input);
    return d.transact(ctx.principal.id, async tx => {
      const r = await reading(tx, ctx, 'pedagogy.list_bindings', input, mayReadPolicy, cat);
      if (r instanceof NoemaError) return err(r);
      const published = await tx.policy.policies(input.tenantId);
      return ok({
        data: {
          policy: r.id,
          inForce: inForceOf(published),
          base: SELF_STUDY_POLICY_ID,
          release: r.i.release.version,
          bindings: r.bindings.map(bindingView),
          published: published.map(policyBrief),
        },
      });
    });
  });

  bus.handle('pedagogy.get_coverage', async (input: Which & { axis?: string }, ctx) => {
    const cat = await forReading(ctx, input);
    return d.transact(ctx.principal.id, async tx => {
      const r = await reading(tx, ctx, 'pedagogy.get_coverage', input, mayReadPolicy, cat);
      if (r instanceof NoemaError) return err(r);
      const c = lookupOf(r.i);
      const byTerm = new Map<string, PedagogyBinding>(r.bindings.map(b => [b.term, b]));
      const counts: Record<string, number> = Object.fromEntries(TERM_STANDINGS.map(s => [s, 0]));
      for (const t of r.i.release.terms) {
        const s = standingOf(t.id, byTerm, c);
        counts[s] = (counts[s] ?? 0) + 1;
      }
      const listed = input.axis !== undefined ? r.i.termsOn(input.axis) : r.i.release.terms.filter(t => byTerm.has(t.id));
      const terms = listed.map(t => {
        const b = byTerm.get(t.id);
        return {
          term: t.id,
          axis: t.axis,
          standing: standingOf(t.id, byTerm, c),
          ...(b ? { rules: b.rules, priority: b.priority } : {}),
          ...(b?.pendingReason !== undefined ? { pendingReason: b.pendingReason } : {}),
        };
      });
      return ok({ data: { policy: r.id, release: r.i.release.version, counts, complete: (counts['pending'] ?? 0) === 0, terms } });
    });
  });

  bus.handle(
    'pedagogy.save_binding',
    async (
      input: {
        tenantId: string;
        term: string;
        rules: readonly string[];
        priority: number;
        coverage: RuntimeCoverage;
        pendingReason?: string;
        expectedRevision: number;
        release?: string;
      },
      ctx,
    ) => {
      const person = ctx.principal.id;
      const now = d.now();
      const i = await release(input.release);
      if (i instanceof NoemaError) return err(i);
      return d.transact(person, async tx => {
        const no = await gate(tx, ctx, now, 'pedagogy.save_binding', input.tenantId, mayChangePolicy);
        if (no) return err(no);
        if (!(await tx.classroom.writable(input.tenantId))) return err(rule('erasing', 'your data in this tenant is being erased'));
        const pendingReason = input.pendingReason?.trim();
        const b: PedagogyBinding = {
          term: input.term,
          rules: [...input.rules],
          priority: input.priority,
          coverage: input.coverage,
          ...(pendingReason ? { pendingReason } : {}),
        };
        const problem = bindingProblem(b, lookupOf(i));
        if (problem) {
          await denied(tx, ctx, now, input.tenantId, 'pedagogy.save_binding', input.term, problem);
          return err(rule(problem, `the binding of ${input.term} is refused (${problem})`));
        }
        const stored = (await tx.policy.bindings(input.tenantId)).find(x => x.term === input.term);
        if ((stored?.revision ?? 0) !== input.expectedRevision)
          return err(
            new NoemaError('state.stale_revision', `the binding of ${input.term} is at revision ${String(stored?.revision ?? 0)}`, {
              params: { revision: stored?.revision ?? 0 },
            }),
          );
        const saved: SavedBinding = { ...b, tenantId: input.tenantId, savedBy: person, savedAt: now, revision: input.expectedRevision + 1 };
        if (!(await tx.policy.saveBinding(saved, input.expectedRevision)))
          return err(
            new NoemaError('state.stale_revision', `the binding of ${input.term} moved on`, {
              params: { revision: input.expectedRevision },
            }),
          );
        await audited(tx, ctx, now, input.tenantId, 'pedagogy.save_binding', input.term);
        const e: CloudEvent = {
          specversion: '1.0',
          id: d.newId(),
          source: '/noema/pedagogy',
          type: 'noema.pedagogy.PedagogyBindingSaved.v1',
          subject: input.term,
          time: iso(now),
          datacontenttype: 'application/json',
          tenantid: input.tenantId,
          ...(ctx.correlationId ? { correlationid: ctx.correlationId } : {}),
          data: { tenantId: input.tenantId, term: input.term, revision: saved.revision },
        };
        await tx.outbox.append([e]);
        return ok({ data: bindingView({ ...saved, origin: 'tenant' }), events: [e.id] });
      });
    },
  );

  bus.handle('pedagogy.publish_policy', async (input: { tenantId: string; name: string; version: string; release?: string }, ctx) => {
    const person = ctx.principal.id;
    const now = d.now();
    const id = `${input.name}@${input.version}`;
    if (input.name === SELF_STUDY_POLICY_NAME) return err(rule('reserved_name', `${SELF_STUDY_POLICY_NAME} is the platform’s own policy`));
    if (!new RegExp(POLICY_ID_PATTERN).test(id)) return err(rule('policy_id', `${id} is not name@version`));
    // a retry that names no release is compared with the release its first publish used, not a newer one imported since
    // (phase-3 review S1R2-11); the tenancy read comes before the catalogue's, never inside it (S1-01)
    const first =
      input.release === undefined
        ? await d.transact(person, async tx => (await tx.policy.policies(input.tenantId)).find(p => p.id === id)?.release)
        : undefined;
    const i = await release(input.release ?? first);
    if (i instanceof NoemaError) return err(i);
    return d.transact(person, async tx => {
      const no = await gate(tx, ctx, now, 'pedagogy.publish_policy', input.tenantId, mayChangePolicy);
      if (no) return err(no);
      if (!(await tx.classroom.writable(input.tenantId))) return err(rule('erasing', 'your data in this tenant is being erased'));
      const earlier = (await tx.policy.policies(input.tenantId)).filter(p => p.name === input.name);
      const bindings = draftBindings(defaultBindings(i.release.bindings), await tx.policy.bindings(input.tenantId)).map(frozen);
      // published again (a retry after a lost answer, or after a restart): the same name@version, release and bindings
      // answer the first publish, with its event's id; nothing is written twice (phase-3 review S1-18)
      const same = earlier.find(p => p.version === input.version);
      if (same && same.release === i.release.version && canonical(same.bindings) === canonical(bindings))
        return ok({ data: { ...policyBrief(same), already: true }, events: [policyEventId(input.tenantId, id)] });
      if (earlier.some(p => compareSemver(input.version, p.version) <= 0)) {
        await denied(tx, ctx, now, input.tenantId, 'pedagogy.publish_policy', id, 'version_not_newer');
        return err(rule('version_not_newer', `${id} does not come after the tenant’s earlier ${input.name}`));
      }
      // checked against the release again: a term may be gone, or have become a myth, since it was saved
      const c = lookupOf(i);
      const bad = bindings.map(b => [b.term, bindingProblem(b, c)] as const).find(([, p]) => p !== null);
      if (bad) {
        await denied(tx, ctx, now, input.tenantId, 'pedagogy.publish_policy', id, bad[1] ?? 'binding');
        return err(rule(bad[1] ?? 'binding', `the binding of ${bad[0]} is refused (${String(bad[1])})`));
      }
      const coverage = coverageCounts(bindings);
      const p: PublishedPolicy = {
        tenantId: input.tenantId,
        id,
        name: input.name,
        version: input.version,
        release: i.release.version,
        bindings,
        coverage,
        complete: coverage.pending === 0,
        publishedBy: person,
        publishedAt: now,
      };
      if (!(await tx.policy.publish(p))) return err(rule('version_not_newer', `${id} is published already`));
      await audited(tx, ctx, now, input.tenantId, 'pedagogy.publish_policy', id);
      const e: CloudEvent = {
        specversion: '1.0',
        id: policyEventId(input.tenantId, id),
        source: '/noema/pedagogy',
        type: 'noema.pedagogy.PedagogyPolicyPublished.v1',
        subject: id,
        time: iso(now),
        datacontenttype: 'application/json',
        tenantid: input.tenantId,
        ...(ctx.correlationId ? { correlationid: ctx.correlationId } : {}),
        data: { tenantId: input.tenantId, policy: id, release: p.release, complete: p.complete },
      };
      // the published policy is the tenant's in force from now on: the setting pedagogy.policy_version at its level
      // names it (docs/adr/064, S1R2-04); the preview and the explanation run on it
      const setting: CloudEvent = {
        specversion: '1.0',
        id: d.newId(),
        source: '/noema/pedagogy',
        type: 'noema.platform.SettingChanged.v1',
        subject: input.tenantId,
        time: iso(now),
        datacontenttype: 'application/json',
        tenantid: input.tenantId,
        ...(ctx.correlationId ? { correlationid: ctx.correlationId } : {}),
        data: { tenantId: input.tenantId, key: 'pedagogy.policy_version', level: 'tenant', value: id },
      };
      await tx.outbox.append([e, setting]);
      return ok({ data: { ...policyBrief(p), already: false }, events: [e.id, setting.id] });
    });
  });

  /** run the selector for a plan */
  const decide = async (
    tx: TenancyTx,
    ctx: CallContext,
    action: string,
    input: PlanCall,
    may: typeof mayReadPolicy,
    cat: ReadCatalogue,
  ) => {
    const r = await reading(tx, ctx, action, input, may, cat);
    if (r instanceof NoemaError) return r;
    const c = lookupOf(r.i);
    const plan: PlanInput = {
      choices: input.choices,
      ...(input.constraints ? { constraints: input.constraints } : {}),
      ...(input.suggestions ? { suggestions: input.suggestions } : {}),
      ...(input.preferences ? { preferences: input.preferences } : {}),
    };
    const decision = selectPlan(plan, r.bindings, c);
    return { policy: r.id, release: r.i.release.version, decision, kept: keepsTeacherChoices(plan, decision, c) };
  };

  /** a preview's policy: the one named, the draft when `draft` is named, else the tenant's in force */
  const inForce = async <T extends PlanCall>(ctx: CallContext, input: T): Promise<T> => {
    if (input.policy === 'draft') {
      const rest: PlanCall = { ...input };
      delete (rest as { policy?: string }).policy;
      return rest as T;
    }
    if (input.policy !== undefined) return input;
    return { ...input, policy: await d.transact(ctx.principal.id, async tx => inForceOf(await tx.policy.policies(input.tenantId))) };
  };

  bus.handle('pedagogy.preview_plan', async (asked: PlanCall, ctx) => {
    const input = await inForce(ctx, asked);
    const cat = await forReading(ctx, input);
    return d.transact(ctx.principal.id, async tx => {
      const r = await decide(tx, ctx, 'pedagogy.preview_plan', input, mayPreview, cat);
      if (r instanceof NoemaError) return err(r);
      return ok({
        data: {
          policy: r.policy,
          release: r.release,
          ...(input.plan !== undefined ? { plan: input.plan } : {}),
          ...r.decision,
          teacherChoicesKept: r.kept,
        },
      });
    });
  });

  bus.handle('pedagogy.explain_decision', async (asked: PlanCall & { term?: string; rule?: string }, ctx) => {
    if ((asked.term === undefined) === (asked.rule === undefined)) return err(rule('about', 'ask about one term or one rule'));
    const input = await inForce(ctx, asked);
    const cat = await forReading(ctx, input);
    return d.transact(ctx.principal.id, async tx => {
      const r = await decide(tx, ctx, 'pedagogy.explain_decision', input, mayReadPolicy, cat);
      if (r instanceof NoemaError) return err(r);
      const about = input.term !== undefined ? { term: input.term } : { rule: input.rule ?? '' };
      return ok({ data: { policy: r.policy, release: r.release, ...explain(r.decision, about) } });
    });
  });
}
