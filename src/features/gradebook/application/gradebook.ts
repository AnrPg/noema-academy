/**
 * The gradebook on the operation bus (plan G1-BOOK, docs/adr/045): grade.define_categories, grade.define_scale,
 * grade.convert, grade.record, grade.lock_period, grade.get_gradebook and report.get_outcome_progress, in the caller's
 * unit of work.
 *
 *  · A class's teachers and the tenant's managers set its gradebook (categories with weights, the scale, the mastery
 *    threshold), record grades and lock periods, in their own name; teachers and managers make the tenant's own scales.
 *  · A grade is written in the class's scale, or taken from the learner's newest grade on an assignment of the class
 *    (its final points over the rubric's most); it is kept in basis points with what was written. Entries are never
 *    changed: a correction is a new entry that replaces one, with a reason; work dated before the lock needs a reason
 *    too. The reason stays on the entry; the audit names the correction and the locked period by codes.
 *  · The final grade is always worked out from the entries (src/features/gradebook/domain/book.ts), never stored.
 *  · A learner reads their own gradebook and outcomes, a guardian their child's, the class's teachers and the
 *    tenant's managers everyone's. Row-level security keeps the same rules.
 * Every change and refusal is audited; events carry ids only.
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { err, ok } from '../../../kernel/result.ts';
import type { CloudEvent } from '../../../contracts/events/cloudevents.ts';
import type { Category, GradeEntry, Gradebook, Scale, ScaleDef } from '../../../contracts/gradebook.ts';
import { DEFAULT_MASTERY, FULL } from '../../../contracts/gradebook.ts';
import { holds, MANAGERS, type Role } from '../../../contracts/tenancy.ts';
import type { TenancyTx, TenancyUnitOfWork } from '../../../ports/tenancy.ts';
import { audited } from '../../identity/application/access.ts';
import type { CallContext, OperationBus } from '../../platform/application/operation-bus.ts';
import { mayRunAssignments, type AssignRefusal } from '../../assignments/domain/assignment.ts';
import { builtinScale, passes, scaleProblem, toLabel, toScore } from '../domain/scales.ts';
import { categoriesProblem, finalGrade, outcomeProgress, standing } from '../domain/book.ts';
import { featureOn } from '../../org/application/features.ts';

export interface GradebookDeps {
  readonly transact: TenancyUnitOfWork;
  readonly now: () => number;
  readonly newId: () => string;
}

/** who makes a tenant's own scales */
const SCALE_MAKERS: readonly Role[] = ['owner', 'admin', 'teacher'];

const iso = (t: number): string => new Date(t).toISOString();
const safeId = (prefix: string, raw: string): string => `${prefix}${raw.replace(/[^A-Za-z0-9_-]/g, '')}`;

export const gradebookView = (b: Gradebook): Record<string, unknown> => ({
  tenantId: b.tenantId,
  classId: b.classId,
  categories: b.categories.map(c => ({ key: c.key, name: c.name, weight: c.weight })),
  scale: b.scale,
  mastery: b.mastery,
  ...(b.lockedUntil !== null ? { lockedUntil: iso(b.lockedUntil) } : {}),
  setBy: b.setBy,
  setAt: iso(b.setAt),
});
export const scaleView = (s: Scale): Record<string, unknown> => ({ id: s.id, name: s.name, def: s.def, builtin: s.tenantId === null });
export const entryView = (e: GradeEntry): Record<string, unknown> => ({
  id: e.id,
  classId: e.classId,
  learnerId: e.learnerId,
  category: e.category,
  score: e.score,
  raw: e.raw,
  outcomes: e.outcomes,
  ...(e.assignmentId !== null ? { assignmentId: e.assignmentId } : {}),
  takenAt: iso(e.takenAt),
  ...(e.replaces !== null ? { replaces: e.replaces, reason: e.reason } : e.reason ? { reason: e.reason } : {}),
  recordedBy: e.recordedBy,
  recordedAt: iso(e.recordedAt),
});

interface ClassRef {
  readonly tenantId: string;
  readonly classId: string;
}

interface ScaleInput {
  readonly kind: 'bands' | 'numeric';
  readonly bands?: readonly { label: string; min: number }[];
  readonly pass: string | number;
  readonly min?: number;
  readonly max?: number;
  readonly decimals?: number;
}

/** A scale definition from the input (null: the parts do not fit its kind). */
function defOf(x: ScaleInput): ScaleDef | null {
  if (x.kind === 'bands') {
    if (!x.bands || typeof x.pass !== 'string') return null;
    return { kind: 'bands', bands: x.bands.map(b => ({ label: b.label.trim(), min: b.min })), pass: x.pass.trim() };
  }
  if (x.min === undefined || x.max === undefined || typeof x.pass !== 'number') return null;
  return { kind: 'numeric', min: x.min, max: x.max, pass: x.pass, decimals: x.decimals ?? 0 };
}

/** Whether an assignment grade is the learner's: they started the work, or their group's submission names them. */
export const gradeOf = (g: { learnerId: string; members?: readonly string[] | null }, learnerId: string): boolean =>
  g.learnerId === learnerId || (g.members ?? []).includes(learnerId);

export function handleGradebookOperations(bus: OperationBus, d: GradebookDeps): void {
  const event = (ctx: CallContext, type: string, subject: string, tenant: string, data: unknown): CloudEvent => ({
    specversion: '1.0',
    id: d.newId(),
    source: '/noema/grade',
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
  const noClass = (id: string): NoemaError => new NoemaError('state.not_found', `no class ${id}`, { params: { entity: 'class' } });
  const noBook = (id: string): NoemaError =>
    new NoemaError('state.not_found', `class ${id} has no gradebook yet`, { params: { entity: 'gradebook' } });
  const noScale = (id: string): NoemaError => new NoemaError('state.not_found', `no scale ${id}`, { params: { entity: 'scale' } });
  const rule = (r: string, message: string): NoemaError => new NoemaError('input.constraint', message, { params: { rule: r } });
  const refusal = (action: string, no: AssignRefusal): NoemaError =>
    no === 'not_member' ? noTenant() : new NoemaError('auth.forbidden', `${action} refused (${no})`, { params: { action, reason: no } });

  /** a change by a teacher of the class or a manager, in an active tenant, while their data is not erased */
  const teaching = async (tx: TenancyTx, ctx: CallContext, now: number, action: string, input: ClassRef) => {
    const [tenant, m] = await Promise.all([tx.tenancy.getTenant(input.tenantId), tx.tenancy.myMembership(input.tenantId)]);
    if (!m || !tenant) return { error: noTenant() } as const;
    const space = await tx.classroom.space(input.classId);
    if (!space || space.tenantId !== input.tenantId) {
      await denied(tx, ctx, now, input.tenantId, action, input.classId, 'not_found');
      return { error: noClass(input.classId) } as const;
    }
    const no = mayRunAssignments(ctx.principal.id, tenant, m, await tx.classroom.standing(input.tenantId, input.classId));
    if (no) {
      await denied(tx, ctx, now, input.tenantId, action, input.classId, no);
      return { error: refusal(action, no) } as const;
    }
    if (!(await tx.classroom.writable(input.tenantId))) {
      await denied(tx, ctx, now, input.tenantId, action, input.classId, 'erasing');
      return { error: rule('erasing', 'your data in this tenant is being erased') } as const;
    }
    return { ok: true } as const;
  };

  /** a scale by id: a built-in one, or one of the tenant's own */
  const scaleOf = async (tx: TenancyTx, tenantId: string | null, id: string): Promise<Scale | null> => {
    const b = builtinScale(id);
    if (b) return b;
    if (tenantId === null) return null;
    const s = await tx.gradebook.scale(id);
    return s && s.tenantId === tenantId ? s : null;
  };

  /**
   * Whose grades the person reads in a class: everyone's (a teacher of the class or a manager), their own, or their
   * child's (a guardian, naming the learner). null: none.
   */
  const readers = async (tx: TenancyTx, person: string, input: ClassRef & { learnerId?: string }) => {
    const [tenant, m] = await Promise.all([tx.tenancy.getTenant(input.tenantId), tx.tenancy.myMembership(input.tenantId)]);
    if (!tenant || !m || m.status !== 'active' || (!tenant.enabled && !holds(m, MANAGERS))) return null;
    const s = await tx.classroom.standing(input.tenantId, input.classId);
    if (holds(m, MANAGERS) || s.teacher) return { all: true, learner: input.learnerId ?? null } as const;
    const who = input.learnerId ?? person;
    if (who !== person) {
      const relations = await tx.access.relations(input.tenantId);
      if (!relations.some(r => r.subjectId === person && r.relation === 'guardian_of' && r.objectId === who)) return null;
    }
    // a learner of the class, or one who has grades in it (left it since): another class's gradebook is not theirs
    // (S2-32); the database lets every member read a gradebook's categories, which are no secret (docs/adr/045)
    const inClass =
      (who === person && s.member) ||
      (await tx.classroom.members(input.classId)).some(e => e.personId === who && e.role === 'learner') ||
      (await tx.gradebook.entries(input.classId, who)).length > 0;
    return inClass ? ({ all: false, learner: who } as const) : null;
  };

  /** the learners a reading covers, with their entries */
  const learnersOf = async (tx: TenancyTx, classId: string, r: { all: boolean; learner: string | null }) => {
    const entries = await tx.gradebook.entries(classId, r.learner);
    const ids = new Set(entries.map(e => e.learnerId));
    if (r.learner !== null) ids.add(r.learner);
    else for (const e of await tx.classroom.members(classId)) if (e.role === 'learner') ids.add(e.personId);
    return [...ids].sort().map(id => ({ learnerId: id, entries: entries.filter(e => e.learnerId === id) }));
  };

  bus.handle(
    'grade.define_categories',
    async (input: ClassRef & { categories: readonly Category[]; scale?: string; mastery?: number }, ctx) => {
      const person = ctx.principal.id;
      const now = d.now();
      return d.transact(person, async tx => {
        const t = await teaching(tx, ctx, now, 'grade.define_categories', input);
        if ('error' in t) return err(t.error);
        const categories = input.categories.map(c => ({ key: c.key, name: c.name.trim(), weight: c.weight }));
        const bad = categoriesProblem(categories);
        if (bad) return err(rule(bad, 'categories: each key once, at least one with a weight above 0'));
        const before = await tx.gradebook.book(input.tenantId, input.classId);
        const scaleId = input.scale ?? before?.scale ?? 'gr20';
        if (!(await scaleOf(tx, input.tenantId, scaleId))) return err(noScale(scaleId));
        const keys = new Set(categories.map(c => c.key));
        const used = new Set(standing(await tx.gradebook.entries(input.classId, null)).map(e => e.category));
        const lost = [...used].filter(k => !keys.has(k));
        if (lost.length) return err(rule('category_in_use', `grades were recorded in ${lost.join(', ')}: keep these categories`));
        const b: Gradebook = {
          tenantId: input.tenantId,
          classId: input.classId,
          categories,
          scale: scaleId,
          mastery: input.mastery ?? before?.mastery ?? DEFAULT_MASTERY,
          lockedUntil: before?.lockedUntil ?? null,
          setBy: person,
          setAt: now,
        };
        await tx.gradebook.setBook(b);
        // a lock covers entries, not the weights and the scale the final grade is worked out with (docs/adr/045):
        // changing those after a lock moves the finals of the locked period too, so the audit marks it (S2-20)
        const weightOf = (cs: readonly Category[]) =>
          cs
            .map(c => `${c.key}:${c.weight}`)
            .sort()
            .join();
        const reweighed =
          before !== null &&
          before.lockedUntil !== null &&
          (before.scale !== scaleId || weightOf(before.categories) !== weightOf(categories));
        await audited(tx, ctx, now, b.tenantId, 'grade.define_categories', b.classId, [
          String(categories.length),
          scaleId,
          ...(reweighed ? ['locked_period'] : []),
        ]);
        const e = event(ctx, 'noema.grade.GradeCategoriesDefined.v1', b.classId, b.tenantId, { tenantId: b.tenantId, classId: b.classId });
        await tx.outbox.append([e]);
        return ok({ data: gradebookView(b), events: [e.id] });
      });
    },
  );

  bus.handle('grade.define_scale', async (input: { tenantId: string; name: string; def: ScaleInput }, ctx) => {
    const person = ctx.principal.id;
    const now = d.now();
    return d.transact(person, async tx => {
      const [tenant, m] = await Promise.all([tx.tenancy.getTenant(input.tenantId), tx.tenancy.myMembership(input.tenantId)]);
      if (!tenant || !m || m.status !== 'active') return err(noTenant());
      const no = tenant.status !== 'active' || !tenant.enabled ? 'tenant_suspended' : holds(m, SCALE_MAKERS) ? null : 'not_allowed';
      if (no) {
        await denied(tx, ctx, now, input.tenantId, 'grade.define_scale', null, no);
        return err(refusal('grade.define_scale', no));
      }
      if (!(await tx.classroom.writable(input.tenantId))) {
        await denied(tx, ctx, now, input.tenantId, 'grade.define_scale', null, 'erasing');
        return err(rule('erasing', 'your data in this tenant is being erased'));
      }
      const def = defOf(input.def);
      if (!def) return err(rule('scale_kind', 'bands need bands and a label that passes; numbers need min, max and a number that passes'));
      const bad = scaleProblem(def);
      if (bad)
        return err(
          rule(
            `scale_${bad}`,
            'a scale: bands with different labels and lows, the lowest from 0, passing at one of them; or max above min',
          ),
        );
      const s: Scale = {
        id: safeId('gs_', d.newId()),
        tenantId: input.tenantId,
        name: input.name.trim(),
        def,
        createdBy: person,
        createdAt: now,
      };
      await tx.gradebook.addScale(s);
      await audited(tx, ctx, now, input.tenantId, 'grade.define_scale', s.id, [def.kind]);
      const e = event(ctx, 'noema.grade.GradeScaleDefined.v1', s.id, input.tenantId, { tenantId: input.tenantId, scaleId: s.id });
      await tx.outbox.append([e]);
      return ok({ data: scaleView(s), events: [e.id] });
    });
  });

  bus.handle('grade.convert', async (input: { tenantId?: string; value: string; from: string; to: string }, ctx) => {
    const person = ctx.principal.id;
    return d.transact(person, async tx => {
      let tenantId: string | null = null;
      if (input.tenantId !== undefined) {
        const m = await tx.tenancy.myMembership(input.tenantId);
        if (!m || m.status !== 'active') return err(noTenant());
        tenantId = input.tenantId;
      }
      const [from, to] = await Promise.all([scaleOf(tx, tenantId, input.from), scaleOf(tx, tenantId, input.to)]);
      if (!from) return err(noScale(input.from));
      if (!to) return err(noScale(input.to));
      const score = toScore(from.def, input.value);
      if (score === null) return err(rule('value', `“${input.value}” is not a grade of ${from.name}`));
      return ok({ data: { value: toLabel(to.def, score), score, passes: passes(to.def, score) } });
    });
  });

  bus.handle(
    'grade.record',
    async (
      input: ClassRef & {
        learnerId: string;
        category: string;
        value?: string;
        assignmentId?: string;
        outcomes?: readonly string[];
        takenAt?: string;
        replaces?: string;
        reason?: string;
      },
      ctx,
    ) => {
      const person = ctx.principal.id;
      const now = d.now();
      return d.transact(person, async tx => {
        const t = await teaching(tx, ctx, now, 'grade.record', input);
        if ('error' in t) return err(t.error);
        const book = await tx.gradebook.book(input.tenantId, input.classId);
        if (!book) return err(noBook(input.classId));
        if (!book.categories.some(c => c.key === input.category))
          return err(rule('category', `the gradebook has no category ${input.category}`));
        const enrolled = (await tx.classroom.members(input.classId)).some(e => e.personId === input.learnerId && e.role === 'learner');
        if (!enrolled) return err(rule('not_learner', 'grades are recorded for the class’s learners'));
        const scale = await scaleOf(tx, input.tenantId, book.scale);
        if (!scale) return err(noScale(book.scale));
        if ((input.value === undefined) === (input.assignmentId === undefined))
          return err(rule('value_or_assignment', 'give the grade or the assignment it comes from, one of them'));
        let score: number;
        let raw: string;
        let takenAt = input.takenAt !== undefined ? Date.parse(input.takenAt) : now;
        if (input.value !== undefined) {
          const s = toScore(scale.def, input.value);
          if (s === null) return err(rule('value', `“${input.value}” is not a grade of ${scale.name}`));
          score = s;
          raw = input.value.trim();
        } else {
          const a = await tx.assign.get(input.assignmentId ?? '');
          if (!a || a.tenantId !== input.tenantId || a.classId !== input.classId)
            return err(
              new NoemaError('state.not_found', `no assignment ${input.assignmentId ?? ''}`, { params: { entity: 'assignment' } }),
            );
          // a group's grade is each member's (docs/adr/039): the submission's starter or one of its members
          const g = (await tx.feedback.latestGrades(a.id))
            .filter(x => gradeOf(x, input.learnerId))
            .sort((x, y) => y.gradedAt - x.gradedAt)[0];
          if (!g) return err(new NoemaError('state.not_found', 'the learner has no grade on it yet', { params: { entity: 'grade' } }));
          if (!(g.maxPoints > 0)) return err(rule('max_points', 'the rubric gives no points'));
          score = Math.max(0, Math.min(FULL, Math.round((g.final / g.maxPoints) * FULL)));
          raw = toLabel(scale.def, score);
          if (input.takenAt === undefined) takenAt = g.gradedAt;
        }
        const reason = (input.reason ?? '').trim();
        let outcomes = [...new Set(input.outcomes ?? [])];
        if (input.replaces !== undefined) {
          if (!reason) return err(rule('reason', 'a correction needs a reason'));
          const all = await tx.gradebook.entries(input.classId, input.learnerId);
          const old = all.find(e => e.id === input.replaces);
          if (!old || old.category !== input.category)
            return err(
              new NoemaError('state.not_found', `no entry ${input.replaces} of this learner and category`, { params: { entity: 'entry' } }),
            );
          if (all.some(e => e.replaces === old.id)) return err(rule('replaced', 'that entry was corrected already: correct the newer one'));
          // a correction keeps the outcomes it shows unless it names others, and the date of the work it corrects, so
          // the corrected grade stays in its period (S2-20)
          if (input.outcomes === undefined) outcomes = [...old.outcomes];
          if (input.takenAt === undefined) takenAt = old.takenAt;
        }
        if (book.lockedUntil !== null && takenAt < book.lockedUntil && !reason)
          return err(rule('locked', 'the period is locked: a grade for it needs a reason'));
        const e: GradeEntry = {
          id: safeId('ge_', d.newId()),
          tenantId: input.tenantId,
          classId: input.classId,
          learnerId: input.learnerId,
          category: input.category,
          score,
          raw,
          outcomes,
          assignmentId: input.assignmentId ?? null,
          takenAt,
          replaces: input.replaces ?? null,
          reason,
          recordedBy: person,
          recordedAt: now,
        };
        await tx.gradebook.record(e);
        // the audit keeps reason codes (never free text); the reason itself stays on the entry, which is never changed
        const codes = [
          ...(e.replaces !== null ? ['correction', e.replaces] : []),
          ...(book.lockedUntil !== null && takenAt < book.lockedUntil ? ['locked_period'] : []),
        ];
        await audited(tx, ctx, now, e.tenantId, 'grade.record', e.id, codes);
        const ev = event(ctx, 'noema.grade.GradeRecorded.v1', e.id, e.tenantId, {
          tenantId: e.tenantId,
          classId: e.classId,
          learnerId: e.learnerId,
          entryId: e.id,
          ...(e.replaces !== null ? { replaces: e.replaces } : {}),
        });
        await tx.outbox.append([ev]);
        return ok({ data: entryView(e), events: [ev.id] });
      });
    },
  );

  bus.handle('grade.lock_period', async (input: ClassRef & { until: string }, ctx) => {
    const person = ctx.principal.id;
    const now = d.now();
    return d.transact(person, async tx => {
      const t = await teaching(tx, ctx, now, 'grade.lock_period', input);
      if ('error' in t) return err(t.error);
      const book = await tx.gradebook.book(input.tenantId, input.classId);
      if (!book) return err(noBook(input.classId));
      const until = Date.parse(input.until);
      if (book.lockedUntil !== null && until < book.lockedUntil) return err(rule('lock_back', 'a lock never moves back'));
      // a lock closes a period that is over: one in the future would make every grade recorded today need a reason
      if (until > now) return err(rule('lock_future', 'a period is locked once it is over: pick a time before now'));
      const b: Gradebook = { ...book, lockedUntil: until, setBy: person, setAt: now };
      await tx.gradebook.setBook(b);
      await audited(tx, ctx, now, b.tenantId, 'grade.lock_period', b.classId, [input.until]);
      const e = event(ctx, 'noema.grade.GradesLocked.v1', b.classId, b.tenantId, { tenantId: b.tenantId, classId: b.classId });
      await tx.outbox.append([e]);
      return ok({ data: gradebookView(b), events: [e.id] });
    });
  });

  bus.handle('grade.get_gradebook', async (input: ClassRef & { learnerId?: string }, ctx) => {
    const person = ctx.principal.id;
    return d.transact(person, async tx => {
      const r = await readers(tx, person, input);
      if (!r) return err(noClass(input.classId));
      const book = await tx.gradebook.book(input.tenantId, input.classId);
      const scale = book ? await scaleOf(tx, input.tenantId, book.scale) : null;
      const ward = !r.all && r.learner !== person ? r.learner : null;
      // the work each learner was excused from (R2-S2-09), and the class's title for anyone the book answers
      // (R2-S3-08): a guardian reads neither the class nor the variants, so their ward's come through the board's
      // read model (security definer, guardian_of only)
      const [work, space, wardClasses] = await Promise.all([
        ward !== null
          ? tx.pending.wardWork(input.tenantId, ward, null)
          : tx.pending.work({ tenantId: input.tenantId, classIds: [input.classId], learnerId: r.learner, since: null }),
        ward !== null ? Promise.resolve(null) : tx.classroom.space(input.classId),
        ward !== null ? tx.pending.wardClasses(input.tenantId, ward) : Promise.resolve([]),
      ]);
      const excusedFrom = (learnerId: string): string[] =>
        [
          ...new Set(work.filter(w => w.classId === input.classId && w.learnerId === learnerId && w.excused).map(w => w.assignmentId)),
        ].sort();
      const classTitle = space?.title ?? wardClasses.find(c => c.classId === input.classId)?.title;
      // normalisation (S1-GRD, docs/adr/091): an entry a run in force adjusted shows its adjusted value beside the raw
      // one, and the final grade worked out from the adjusted values beside the raw final; the raw never changes
      const adjusted = new Map<string, { adjusted: number; runId: string }>();
      if (await featureOn(tx, input.tenantId, 'normalisation'))
        for (const m of await tx.grades.marks(input.tenantId, { classId: input.classId, active: true }))
          adjusted.set(m.entryId, { adjusted: m.adjusted, runId: m.runId });
      const view = (e: GradeEntry): Record<string, unknown> => {
        const a = adjusted.get(e.id);
        return { ...entryView(e), ...(a ? { adjusted: a.adjusted, normalisationRun: a.runId } : {}) };
      };
      const learners = (await learnersOf(tx, input.classId, r)).map(l => {
        const counted = standing(l.entries);
        if (!book || !scale)
          return { learnerId: l.learnerId, categories: [], entries: counted.map(view), excusedFrom: excusedFrom(l.learnerId) };
        const g = finalGrade(book.categories, l.entries);
        const touched = counted.some(e => adjusted.has(e.id));
        const ga = touched
          ? finalGrade(
              book.categories,
              l.entries.map(e => ({ ...e, score: adjusted.get(e.id)?.adjusted ?? e.score })),
            ).final
          : null;
        return {
          learnerId: l.learnerId,
          excusedFrom: excusedFrom(l.learnerId),
          categories: g.categories.map(c => ({
            key: c.key,
            weight: c.weight,
            entries: c.entries,
            ...(c.mean !== null ? { mean: c.mean, label: toLabel(scale.def, c.mean) } : {}),
          })),
          ...(g.final !== null ? { final: g.final, finalLabel: toLabel(scale.def, g.final), passes: passes(scale.def, g.final) } : {}),
          ...(ga !== null ? { adjustedFinal: ga, adjustedFinalLabel: toLabel(scale.def, ga) } : {}),
          entries: counted.map(view),
        };
      });
      return ok({
        data: {
          ...(classTitle !== undefined ? { classTitle } : {}),
          ...(book ? { gradebook: gradebookView(book) } : {}),
          ...(scale ? { scale: scaleView(scale) } : {}),
          learners,
        },
      });
    });
  });

  bus.handle('report.get_outcome_progress', async (input: ClassRef & { learnerId?: string }, ctx) => {
    const person = ctx.principal.id;
    return d.transact(person, async tx => {
      const r = await readers(tx, person, input);
      if (!r) return err(noClass(input.classId));
      const book = await tx.gradebook.book(input.tenantId, input.classId);
      const mastery = book?.mastery ?? DEFAULT_MASTERY;
      const learners = (await learnersOf(tx, input.classId, r)).map(l => ({
        learnerId: l.learnerId,
        outcomes: outcomeProgress(l.entries, mastery),
      }));
      return ok({ data: { mastery, learners } });
    });
  });
}
