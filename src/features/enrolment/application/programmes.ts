/**
 * Programmes, courses with their ECTS credits and course registration on the operation bus (plan U1-PROG,
 * docs/adr/093): enrol.define_course, list_courses, define_programme, list_programmes, admit_to_programme,
 * offer_section, set_registration_setting; enrol.check_eligibility, enrol_in_section, drop_section,
 * get_programme_progress. Every call runs as the signed-in person in one unit of work, so row-level security applies
 * (src/contracts/authz.ts) and a change commits with its event (ADR 013) and its audit entry.
 *
 *  · Who: the office (owner, admin, staff) or a role given in the unit that keeps the course or programme, or where the
 *    section's class counts, that allows `enrolment.manage` (S1-HIER, docs/adr/075) keeps the catalogue, offers
 *    sections and admits learners; only the office sets the settings of registration. A learner registers and drops
 *    for themselves; the office for any learner. A tenant the caller does not belong to answers as not found.
 *  · Reused from S1-ENR (docs/adr/077): a section's seats are an intake (its places, what it counts, its waitlist); a
 *    registration is an enrolment of its class; a full section under the policy `waitlist` puts the learner on the
 *    intake's waitlist (an application of kind registration) and S1-ENR's promotion offers them a seat that frees up;
 *    a drop is a line of the enrolment's history, its reason sealed.
 *  · The window, the capacity policy and the overbooking are settings of the registry (docs/adr/016), kept per tenant,
 *    programme and section and resolved by the registry's resolver (features/platform/domain/settings.ts).
 *  · The decision is the Specification of domain/registration.ts; the seats are counted again under the section's row
 *    lock when the enrolment is written (ProgrammeStore.enrolInSection), so two learners for the last seat never both
 *    get it.
 *  · A refusal is input.constraint with params.rule (the first reason) and params.reasons (all of them, each a rule and
 *    the parameters its words need: `inst.enrol.problem.<rule>`, i18n/inst-enrol).
 *  · Behind the tenant's switches `programmes` and `enrolment` (docs/adr/016): off, refused with switched_off; data stays.
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { err, ok, type Result } from '../../../kernel/result.ts';
import type { CloudEvent } from '../../../contracts/events/cloudevents.ts';
import type { UnitAction } from '../../../contracts/authz.ts';
import {
  ENROL_LIMITS,
  isRunning,
  recordContext,
  type Application,
  type Enrolment,
  type EnrolmentChange,
  type Intake,
} from '../../../contracts/enrolment.ts';
import {
  CAPACITY_POLICIES,
  DROP_REASON,
  PROGRAMME_LIMITS as PL,
  REGISTRATION_LEVELS,
  slotsClash,
  type CapacityPolicy,
  type CatalogueRule,
  type Course,
  type CourseSection,
  type ElectiveGroup,
  type Programme,
  type ProgrammeCourse,
  type ProgrammeProgress,
  type RegistrationProblem,
  type RegistrationSetting,
  type RegistrationSettingKey,
  type RegistrationWindow,
} from '../../../contracts/programmes.ts';
import { SETTINGS } from '../../../contracts/settings/catalog.ts';
import { checkValue } from '../../../contracts/operations/schema-check.ts';
import { holds, type Tenant } from '../../../contracts/tenancy.ts';
import { defaultOrgSettings } from '../../../contracts/org.ts';
import type { FieldCipher } from '../../../ports/field-cipher.ts';
import type { TenancyTx, TenancyUnitOfWork } from '../../../ports/tenancy.ts';
import { audited, check, personFacts, unitFacts } from '../../identity/application/access.ts';
import { authorize } from '../../identity/domain/authorize.ts';
import { featureOn, switchedOff } from '../../org/application/features.ts';
import { localDay } from '../../org/domain/calendar.ts';
import { resolveSetting, type SettingAssignment, type SettingScope } from '../../platform/domain/settings.ts';
import type { CallContext, OperationBus } from '../../platform/application/operation-bus.ts';
import { checkGroups, checkPrerequisites, checkProgramme, cleanComponents, courseEctsProblem } from '../domain/catalogue.ts';
import { cleanReason } from '../domain/lifecycle.ts';
import { cleanWindow, dropProblem, eligibility, type Eligibility, type Reason, type RunningCourse } from '../domain/registration.ts';
import { enrolmentView, enrolRule } from './life.ts';

export interface ProgrammeDeps {
  readonly transact: TenancyUnitOfWork;
  readonly now: () => number;
  readonly newId: () => string;
  /** seals the reason of a drop and a registration's (empty) details; null: none configured (dependency.unavailable) */
  readonly cipher: FieldCipher | null;
}

const iso = (t: number): string => new Date(t).toISOString();
const safeId = (prefix: string, raw: string): string => `${prefix}${raw.replace(/[^A-Za-z0-9_-]/g, '')}`;
const notFound = (entity: string, id?: string): NoemaError =>
  new NoemaError('state.not_found', `no ${entity}${id ? ` ${id}` : ''}`, { params: { entity, ...(id ? { id } : {}) } });
const stale = (entity: string): NoemaError =>
  new NoemaError('state.stale_revision', `the ${entity} moved on: read it again`, { params: { entity } });
const forbidden = (action: string, reason = 'not_allowed'): NoemaError =>
  new NoemaError('auth.forbidden', `${action} refused (${reason})`, { params: { action, reason } });
const catalogueRule = (rule: CatalogueRule, message: string, params: Record<string, unknown> = {}): NoemaError =>
  enrolRule(rule, message, params);
const noKey = (): NoemaError =>
  new NoemaError('dependency.unavailable', 'the key that seals learners’ records is not configured on this server', {
    params: { rule: 'no_key', dependency: 'record_keys' },
  });
/** a refusal by the specification: the first reason's rule, and every reason */
const registrationRefused = (reasons: readonly Reason[]): NoemaError => {
  const first = reasons[0];
  return new NoemaError('input.constraint', first?.message ?? 'refused', {
    params: { rule: first?.rule ?? 'not_a_section', ...(first?.params ?? {}), rules: reasons.map(r => r.rule).join(',') },
  });
};

export const courseView = (c: Course): Record<string, unknown> => ({
  id: c.id,
  tenantId: c.tenantId,
  code: c.code,
  title: c.title,
  ects: c.ects,
  prerequisites: [...c.prerequisites],
  ...(c.unitId !== null ? { unitId: c.unitId } : {}),
  components: [...c.components],
  status: c.status,
  revision: c.revision,
});
export const programmeView = (p: Programme): Record<string, unknown> => ({
  id: p.id,
  tenantId: p.tenantId,
  code: p.code,
  name: p.name,
  ...(p.unitId !== null ? { unitId: p.unitId } : {}),
  ects: p.ects,
  maxTermEcts: p.maxTermEcts,
  courses: p.courses.map(c => ({
    courseId: c.courseId,
    kind: c.kind,
    ...(c.semester !== undefined ? { semester: c.semester } : {}),
    ...(c.group !== undefined ? { group: c.group } : {}),
  })),
  groups: p.groups.map(g => ({ ...g })),
  status: p.status,
  revision: p.revision,
});
const sectionView = (s: CourseSection, intake: Intake | null): Record<string, unknown> => ({
  classId: s.classId,
  courseId: s.courseId,
  intakeId: s.intakeId,
  ...(s.termId !== null ? { termId: s.termId } : {}),
  places: intake?.places ?? 0,
  revision: s.revision,
});
const eligibilityView = (e: Eligibility, window: RegistrationWindow | null, policy: CapacityPolicy): Record<string, unknown> => ({
  eligible: e.eligible,
  outcome: e.outcome,
  reasons: e.reasons.map(r => ({ rule: r.rule, key: `inst.enrol.problem.${r.rule}`, params: r.params, message: r.message })),
  seats: { capacity: e.capacity, taken: e.taken, free: e.free },
  policy,
  ...(window ? { window } : {}),
  termEcts: e.termEcts,
  termLimit: e.termLimit,
});
export const progressView = (p: ProgrammeProgress, programmes: readonly Programme[]): Record<string, unknown> => ({
  tenantId: p.tenantId,
  personId: p.personId,
  programmes: p.programmes.map(m => {
    const prog = programmes.find(x => x.id === m.programmeId);
    const compulsory = (prog?.courses ?? []).filter(c => c.kind === 'compulsory').map(c => c.courseId);
    return {
      programmeId: m.programmeId,
      from: iso(m.from),
      ...(m.until !== null ? { until: iso(m.until) } : {}),
      ...(prog ? { code: prog.code, ects: prog.ects, compulsoryLeft: compulsory.filter(c => !p.completed.includes(c)) } : {}),
    };
  }),
  courses: p.courses.map(c => ({
    courseId: c.courseId,
    code: c.code,
    ects: c.ects,
    classId: c.classId,
    enrolmentId: c.enrolmentId,
    ...(c.termId !== null ? { termId: c.termId } : {}),
    state: c.state,
    completed: c.completed,
    from: iso(c.from),
    ...(c.until !== null ? { until: iso(c.until) } : {}),
  })),
  completed: [...p.completed],
  ectsEarned: p.ectsEarned,
});

/**
 * What a learner has done (U1-GRAD's read port, under the caller's rights): their programmes, every course enrolment,
 * the courses completed and the ECTS earned, with the programmes' definitions.
 */
export async function readProgrammeProgress(
  tx: TenancyTx,
  tenantId: string,
  personId: string,
): Promise<{ readonly progress: ProgrammeProgress; readonly programmes: readonly Programme[] }> {
  const progress = await tx.programmes.progress(tenantId, personId);
  const ids = [...new Set(progress.programmes.map(m => m.programmeId))];
  return { progress, programmes: ids.length ? await tx.programmes.programmes(tenantId, ids) : [] };
}

const DESCRIPTORS = new Map(SETTINGS.map(s => [s.key, s]));

/** The effective value of a setting of registration for a scope, by the registry's resolver. */
export function registrationSetting(key: RegistrationSettingKey, rows: readonly RegistrationSetting[], scope: SettingScope): unknown {
  const d = DESCRIPTORS.get(key);
  if (!d) return null;
  const assignments: SettingAssignment[] = rows
    .filter(r => r.key === key && r.value !== null)
    .map(r => ({
      key: r.key,
      level: r.level,
      target: r.target,
      value: r.value,
      ...(r.lock ? { lock: true } : {}),
      setBy: r.setBy,
      setAt: iso(r.setAt),
    }));
  return resolveSetting(d, assignments, scope).value;
}

export function handleProgrammeOperations(bus: OperationBus, d: ProgrammeDeps): void {
  const event = (ctx: CallContext, name: string, subject: string, tenant: string, data: unknown): CloudEvent => ({
    specversion: '1.0',
    id: d.newId(),
    source: '/noema/enrol',
    type: `noema.enrol.${name}.v1`,
    subject,
    time: iso(d.now()),
    datacontenttype: 'application/json',
    tenantid: tenant,
    ...(ctx.correlationId ? { correlationid: ctx.correlationId } : {}),
    data,
  });
  const emit = async (tx: TenancyTx, es: readonly CloudEvent[]): Promise<string[]> => {
    if (es.length) await tx.outbox.append([...es]);
    return es.map(e => e.id);
  };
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
    e: NoemaError,
  ): Promise<Result<never>> => {
    await denied(tx, ctx, tenantId, op, target, String(e.params['rule'] ?? e.code));
    return err(e);
  };

  /** the caller may `action` tenant-wide or in one of `units` (a role given there or above) */
  const mayIn = async (tx: TenancyTx, person: string, action: UnitAction, tenantId: string, units: readonly (string | null)[]) => {
    const now = d.now();
    const own = await personFacts(tx, tenantId);
    const me = { id: person, kind: 'person' as const };
    if (authorize(me, action, { tenantId }, own, { now }).allow) return true;
    for (const unitId of new Set(units))
      if (unitId) {
        const unit = await unitFacts(tx, tenantId, unitId, person);
        if (unit && authorize(me, action, { tenantId, unitId }, { ...own, unit }, { now }).allow) return true;
      }
    return false;
  };
  /** the gate: a member (else not found), the switches `enrolment` and `programmes` on, a writer not being erased */
  const gate = async (tx: TenancyTx, ctx: CallContext, op: string, tenantId: string, write = false): Promise<Result<Tenant>> => {
    const member = await check(tx, ctx.principal.id, 'tenant.read', { tenantId }, { now: d.now() }, 'tenant', ctx.correlationId);
    if (!member.ok) return member;
    for (const f of ['enrolment', 'programmes'] as const)
      if (!(await featureOn(tx, tenantId, f))) {
        await denied(tx, ctx, tenantId, op, null, 'switched_off');
        return err(switchedOff(op));
      }
    if (write && !(await tx.classroom.writable(tenantId))) {
      await denied(tx, ctx, tenantId, op, null, 'erasing');
      return err(enrolRule('erasing', 'Your data in this institution is being erased: nothing is written in your name now.'));
    }
    return ok(member.value.tenant as Tenant);
  };
  /** the gate, then enrolment.manage tenant-wide or in one of `units` */
  const office = async (
    tx: TenancyTx,
    ctx: CallContext,
    op: string,
    tenantId: string,
    units: readonly (string | null)[],
    target: string | null,
  ) => {
    const g = await gate(tx, ctx, op, tenantId, true);
    if (!g.ok) return g;
    if (await mayIn(tx, ctx.principal.id, 'enrolment.manage', tenantId, units)) return g;
    await denied(tx, ctx, tenantId, op, target, 'not_allowed');
    return err(forbidden(op));
  };
  /** an active learner of the tenant (a keyed read where the caller may, else the directory page by page) */
  const isLearner = async (tx: TenancyTx, tenantId: string, personId: string): Promise<boolean> => {
    const m = await tx.tenancy.member(tenantId, personId);
    if (m) return m.status === 'active' && m.roles.includes('learner');
    let after: { at: number; personId: string } | undefined;
    for (;;) {
      const page = await tx.tenancy.members(tenantId, { role: 'learner', limit: 500, ...(after ? { after } : {}) });
      if (page.some(x => x.personId === personId && x.status === 'active')) return true;
      const last = page[page.length - 1];
      if (page.length < 500 || !last) return false;
      after = { at: last.createdAt, personId: last.personId };
    }
  };
  /** whom a registration is for: the caller themselves, or (the office, a role where the class counts) another learner */
  const forWhom = async (
    tx: TenancyTx,
    ctx: CallContext,
    op: string,
    tenantId: string,
    personId: string | undefined,
    unitId: string | null,
  ) => {
    const me = ctx.principal.id;
    const who = personId ?? me;
    if (who !== me && !(await mayIn(tx, me, 'enrolment.manage', tenantId, [unitId]))) {
      await denied(tx, ctx, tenantId, op, who, 'not_allowed');
      return err(forbidden(op));
    }
    if (!(await isLearner(tx, tenantId, who)))
      return refuse(tx, ctx, tenantId, op, who, enrolRule('not_learner', 'Only a learner of the institution registers for a course.'));
    return ok(who);
  };
  /** a section's waiting line, first in line first: its registration applications waitlisted or submitted */
  const waitingIn = (apps: readonly Application[]): Application[] =>
    apps
      .filter(a => a.kind === 'registration' && (a.status === 'waitlisted' || a.status === 'submitted'))
      .sort((a, b) => (a.waitlistedAt ?? a.submittedAt) - (b.waitlistedAt ?? b.submittedAt) || a.id.localeCompare(b.id));
  const catalogue = async (tx: TenancyTx, tenantId: string): Promise<Map<string, Course>> =>
    new Map((await tx.programmes.courses(tenantId)).map(c => [c.id, c]));

  /**
   * The facts of a registration: the section, its course, the learner's record, the settings, the seats. With `lock`, the
   * section's intake is locked before its seats are counted (a registration takes a seat: S2-06, S2-R2-07).
   */
  const facts = async (tx: TenancyTx, tenantId: string, classId: string, personId: string, lock = false) => {
    const now = d.now();
    // only what eligibility reads (phase-5 review S1-10): the section, its course and its prerequisites, the learner's
    // running sections — never the whole catalogue at the registration peak
    const [section] = await tx.programmes.sections(tenantId, { classIds: [classId] });
    const [course = null] = section ? await tx.programmes.courses(tenantId, [section.courseId]) : [];
    const courses = new Map<string, Course>(course ? [[course.id, course]] : []);
    if (course?.prerequisites.length) for (const c of await tx.programmes.courses(tenantId, course.prerequisites)) courses.set(c.id, c);
    const progress = await tx.programmes.progress(tenantId, personId);
    const programmesNow = progress.programmes.filter(m => m.until === null);
    const programmes = programmesNow.length
      ? await tx.programmes.programmes(
          tenantId,
          programmesNow.map(m => m.programmeId),
        )
      : [];
    // the programme the course belongs to, else the first the learner is in now: its window and its term limit
    const programme = programmes.find(p => p.courses.some(c => c.courseId === course?.id)) ?? programmes[0] ?? null;
    const runningNow = progress.courses.filter(c => isRunning(c.state as Enrolment['state']));
    const sectionsById = new Map(
      (runningNow.length ? await tx.programmes.sections(tenantId, { classIds: runningNow.map(c => c.classId) }) : []).map(s => [
        s.classId,
        s,
      ]),
    );
    const running: RunningCourse[] = runningNow.map(c => ({
      courseId: c.courseId,
      classId: c.classId,
      termId: sectionsById.get(c.classId)?.termId ?? c.termId,
      ects: c.ects,
    }));
    const rows = await tx.programmes.settings(tenantId);
    const scope: SettingScope = { tenant: tenantId, ...(programme ? { programme: programme.id } : {}), section: classId };
    const w = cleanWindow(registrationSetting('enrolment.window', rows, scope));
    const policyValue = registrationSetting('enrolment.capacity_policy', rows, scope);
    const policy: CapacityPolicy = (CAPACITY_POLICIES as readonly unknown[]).includes(policyValue)
      ? (policyValue as CapacityPolicy)
      : 'waitlist';
    const pct = registrationSetting('enrolment.overbook_percent', rows, scope);
    const intake = section ? await tx.enrolment.intake(tenantId, section.intakeId) : null;
    if (section && lock) await tx.enrolment.lockIntakes(tenantId, [section.intakeId]);
    const [seats] = section ? await tx.enrolment.intakeSeats(tenantId, [section.intakeId], now) : [];
    const taken = seats?.taken ?? 0;
    // the learner's own registration applications of this section (a learner reads their own, the office every one)
    const mine = section
      ? (await tx.enrolment.applications(tenantId, { intakeId: section.intakeId })).filter(
          a => a.kind === 'registration' && a.applicantId === personId,
        )
      : [];
    const waiting = mine.some(a => a.status === 'waitlisted' || a.status === 'offered' || a.status === 'submitted');
    // the others in line (S1-08): the seats they wait for are not this learner's
    const othersWaiting = Math.max(0, (seats?.waiting ?? 0) - waitingIn(mine).length);
    const [settings, tenant] = await Promise.all([tx.org.settings(tenantId), tx.tenancy.getTenant(tenantId)]);
    const tz = (settings ?? defaultOrgSettings(tenantId, tenant?.country ?? '')).timeZone;
    const window = w === 'invalid' ? null : w;
    return {
      section: section ?? null,
      course,
      window,
      policy,
      programme,
      facts: {
        today: localDay(now, tz),
        window,
        section: section ?? null,
        course,
        courses,
        completed: new Set(progress.completed),
        running,
        termLimit: programme?.maxTermEcts ?? PL.defaultTermEcts,
        seats: { places: intake?.places ?? 0, taken, waiting: othersWaiting },
        policy,
        overbookPercent: typeof pct === 'number' ? pct : 0,
        waiting,
      },
    };
  };

  // ── the catalogue ─────────────────────────────────────────────────────────────────────────────────────────────────
  bus.handle(
    'enrol.define_course',
    async (
      input: {
        tenantId: string;
        courseId?: string;
        revision?: number;
        code: string;
        title: string;
        ects: number;
        prerequisites?: string[];
        unitId?: string;
        components?: string[];
        status?: Course['status'];
      },
      ctx,
    ) =>
      d.transact(ctx.principal.id, async tx => {
        const op = 'enrol.define_course';
        const now = d.now();
        const g = await office(tx, ctx, op, input.tenantId, [input.unitId ?? null], input.courseId ?? null);
        if (!g.ok) return g;
        const bad = courseEctsProblem(input.ects);
        if (bad && !bad.ok) return refuse(tx, ctx, input.tenantId, op, null, catalogueRule(bad.rule, bad.message, bad.params));
        const all = await catalogue(tx, input.tenantId);
        const was = input.courseId !== undefined ? all.get(input.courseId) : undefined;
        if (input.courseId !== undefined && !was) return err(notFound('course', input.courseId));
        if (was && input.revision !== was.revision) return err(stale('course'));
        const id = was?.id ?? safeId('co_', d.newId());
        const pre = checkPrerequisites(id, input.prerequisites ?? [], all);
        if (!pre.ok) return refuse(tx, ctx, input.tenantId, op, id, catalogueRule(pre.rule, pre.message, pre.params));
        const c: Course = {
          id,
          tenantId: input.tenantId,
          code: input.code,
          title: input.title.trim(),
          ects: input.ects,
          prerequisites: pre.value,
          unitId: input.unitId ?? null,
          components: input.components !== undefined ? cleanComponents(input.components) : [...(was?.components ?? [])],
          status: input.status ?? 'active',
          updatedBy: ctx.principal.id,
          updatedAt: now,
          revision: (was?.revision ?? 0) + 1,
        };
        const w = await tx.programmes.saveCourse(c, was?.revision ?? 0);
        if (w === 'code_taken')
          return refuse(
            tx,
            ctx,
            input.tenantId,
            op,
            id,
            catalogueRule('code_taken', `The code ${c.code} is another course’s.`, { code: c.code }),
          );
        if (w === 'stale') return err(stale('course'));
        await audited(tx, ctx, now, c.tenantId, op, c.id);
        const events = await emit(tx, [
          event(ctx, 'CourseDefined', c.id, c.tenantId, { tenantId: c.tenantId, courseId: c.id, revision: c.revision }),
        ]);
        return ok({ data: courseView(c), events });
      }),
  );

  bus.handle('enrol.list_courses', async (input: { tenantId: string }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const g = await gate(tx, ctx, 'enrol.list_courses', input.tenantId);
      if (!g.ok) return g;
      const [courses, sections] = await Promise.all([tx.programmes.courses(input.tenantId), tx.programmes.sections(input.tenantId)]);
      return ok({
        data: {
          courses: courses.map(c => ({ ...courseView(c), sections: sections.filter(s => s.courseId === c.id).map(s => s.classId) })),
        },
      });
    }),
  );

  bus.handle(
    'enrol.define_programme',
    async (
      input: {
        tenantId: string;
        programmeId?: string;
        revision?: number;
        code: string;
        name: string;
        ects: number;
        maxTermEcts?: number;
        courses: ProgrammeCourse[];
        groups?: ElectiveGroup[];
        unitId?: string;
        status?: Programme['status'];
      },
      ctx,
    ) =>
      d.transact(ctx.principal.id, async tx => {
        const op = 'enrol.define_programme';
        const now = d.now();
        const g = await office(tx, ctx, op, input.tenantId, [input.unitId ?? null], input.programmeId ?? null);
        if (!g.ok) return g;
        const [was] = input.programmeId !== undefined ? await tx.programmes.programmes(input.tenantId, [input.programmeId]) : [];
        if (input.programmeId !== undefined && !was) return err(notFound('programme', input.programmeId));
        if (was && input.revision !== was.revision) return err(stale('programme'));
        const maxTermEcts = input.maxTermEcts ?? was?.maxTermEcts ?? PL.defaultTermEcts;
        const groups = checkGroups(input.groups ?? was?.groups ?? [], input.ects);
        if (!groups.ok)
          return refuse(tx, ctx, input.tenantId, op, was?.id ?? null, catalogueRule(groups.rule, groups.message, groups.params));
        const checked = checkProgramme(
          { ects: input.ects, maxTermEcts, courses: input.courses, groups: groups.value },
          await catalogue(tx, input.tenantId),
        );
        if (!checked.ok)
          return refuse(tx, ctx, input.tenantId, op, was?.id ?? null, catalogueRule(checked.rule, checked.message, checked.params));
        const p: Programme = {
          id: was?.id ?? safeId('pg_', d.newId()),
          tenantId: input.tenantId,
          code: input.code,
          name: input.name.trim(),
          unitId: input.unitId ?? null,
          ects: input.ects,
          maxTermEcts,
          courses: checked.value,
          groups: groups.value,
          status: input.status ?? 'active',
          updatedBy: ctx.principal.id,
          updatedAt: now,
          revision: (was?.revision ?? 0) + 1,
        };
        const w = await tx.programmes.saveProgramme(p, was?.revision ?? 0);
        if (w === 'code_taken')
          return refuse(
            tx,
            ctx,
            input.tenantId,
            op,
            p.id,
            catalogueRule('code_taken', `The code ${p.code} is another programme’s.`, { code: p.code }),
          );
        if (w === 'stale') return err(stale('programme'));
        await audited(tx, ctx, now, p.tenantId, op, p.id);
        const events = await emit(tx, [
          event(ctx, 'ProgrammeDefined', p.id, p.tenantId, { tenantId: p.tenantId, programmeId: p.id, revision: p.revision }),
        ]);
        return ok({ data: programmeView(p), events });
      }),
  );

  bus.handle('enrol.list_programmes', async (input: { tenantId: string }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const g = await gate(tx, ctx, 'enrol.list_programmes', input.tenantId);
      if (!g.ok) return g;
      return ok({ data: { programmes: (await tx.programmes.programmes(input.tenantId)).map(programmeView) } });
    }),
  );

  bus.handle('enrol.admit_to_programme', async (input: { tenantId: string; programmeId: string; personId: string }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const op = 'enrol.admit_to_programme';
      const now = d.now();
      const [p] = await tx.programmes.programmes(input.tenantId, [input.programmeId]);
      const g = await office(tx, ctx, op, input.tenantId, [p?.unitId ?? null], input.programmeId);
      if (!g.ok) return g;
      if (!p) return err(notFound('programme', input.programmeId));
      if (!(await isLearner(tx, input.tenantId, input.personId)))
        return refuse(
          tx,
          ctx,
          input.tenantId,
          op,
          input.personId,
          enrolRule('not_learner', 'Only a learner of the institution is admitted to a programme.'),
        );
      const status = await tx.programmes.admit({
        tenantId: input.tenantId,
        programmeId: p.id,
        personId: input.personId,
        from: now,
        until: null,
        admittedBy: ctx.principal.id,
      });
      if (status === 'already') return ok({ data: { programmeId: p.id, personId: input.personId, status }, noop: true });
      await audited(tx, ctx, now, input.tenantId, op, p.id);
      const events = await emit(tx, [
        event(ctx, 'ProgrammeAdmitted', p.id, input.tenantId, { tenantId: input.tenantId, programmeId: p.id, personId: input.personId }),
      ]);
      return ok({ data: { programmeId: p.id, personId: input.personId, status, from: iso(now) }, events });
    }),
  );

  // ── sections ──────────────────────────────────────────────────────────────────────────────────────────────────────
  bus.handle(
    'enrol.offer_section',
    async (
      input: {
        tenantId: string;
        classId: string;
        courseId: string;
        places: number;
        termId?: string;
        offerDays?: number;
        revision?: number;
      },
      ctx,
    ) =>
      d.transact(ctx.principal.id, async tx => {
        const op = 'enrol.offer_section';
        const now = d.now();
        const unit = (await tx.school.unitOfClass(input.tenantId, input.classId))?.id ?? null;
        const g = await office(tx, ctx, op, input.tenantId, [unit], input.classId);
        if (!g.ok) return g;
        const space = await tx.classroom.space(input.classId);
        if ((space && space.tenantId !== input.tenantId) || (!space && unit === null)) return err(notFound('class', input.classId));
        const [course] = await tx.programmes.courses(input.tenantId, [input.courseId]);
        if (!course)
          return refuse(
            tx,
            ctx,
            input.tenantId,
            op,
            input.classId,
            catalogueRule('course_unknown', `No such course: ${input.courseId}.`, { courses: input.courseId }),
          );
        if (course.status === 'retired')
          return refuse(
            tx,
            ctx,
            input.tenantId,
            op,
            input.classId,
            enrolRule('course_retired', 'This course is retired: it takes no new sections.', { course: course.code }),
          );
        if (input.termId !== undefined) {
          const t = await tx.school.period(input.tenantId, input.termId);
          if (!t || t.kind !== 'term')
            return refuse(
              tx,
              ctx,
              input.tenantId,
              op,
              input.classId,
              catalogueRule('term_unknown', 'No such term in the school’s calendar.', { termId: input.termId }),
            );
        }
        const [was] = await tx.programmes.sections(input.tenantId, { classIds: [input.classId] });
        if (was && input.revision !== was.revision) return err(stale('section'));
        // the seats are an intake of S1-ENR: its places, the enrolments and open offers it counts, its waitlist
        const oldIntake = was ? await tx.enrolment.intake(input.tenantId, was.intakeId) : null;
        const intake: Intake = {
          id: oldIntake?.id ?? safeId('in_', d.newId()),
          tenantId: input.tenantId,
          name: `${course.code} ${space?.title ?? input.classId}`.slice(0, ENROL_LIMITS.maxName),
          unitId: unit,
          classId: input.classId,
          places: input.places,
          open: false,
          offerDays: input.offerDays ?? oldIntake?.offerDays ?? ENROL_LIMITS.defaultOfferDays,
          updatedBy: ctx.principal.id,
          updatedAt: now,
          revision: (oldIntake?.revision ?? 0) + 1,
        };
        if (!(await tx.enrolment.saveIntake(intake, oldIntake?.revision ?? 0))) return err(stale('section'));
        const s: CourseSection = {
          tenantId: input.tenantId,
          classId: input.classId,
          courseId: course.id,
          intakeId: intake.id,
          termId: input.termId ?? null,
          offeredBy: ctx.principal.id,
          offeredAt: now,
          revision: (was?.revision ?? 0) + 1,
        };
        if (!(await tx.programmes.saveSection(s, was?.revision ?? 0))) return err(stale('section'));
        await audited(tx, ctx, now, s.tenantId, op, s.classId);
        const events = await emit(tx, [
          event(ctx, 'SectionOffered', s.classId, s.tenantId, {
            tenantId: s.tenantId,
            classId: s.classId,
            courseId: s.courseId,
            intakeId: s.intakeId,
          }),
        ]);
        return ok({ data: sectionView(s, intake), events });
      }),
  );

  bus.handle(
    'enrol.set_registration_setting',
    async (
      input: {
        tenantId: string;
        key: RegistrationSettingKey;
        level: RegistrationSetting['level'];
        target?: string;
        value: unknown;
        lock?: boolean;
      },
      ctx,
    ) =>
      d.transact(ctx.principal.id, async tx => {
        const op = 'enrol.set_registration_setting';
        const now = d.now();
        const g = await gate(tx, ctx, op, input.tenantId, true);
        if (!g.ok) return g;
        if (!holds(await tx.tenancy.myMembership(input.tenantId), ['owner', 'admin', 'staff'])) {
          await denied(tx, ctx, input.tenantId, op, null, 'not_allowed');
          return err(forbidden(op));
        }
        const bad = (message: string) =>
          refuse(tx, ctx, input.tenantId, op, null, catalogueRule('setting_invalid', message, { key: input.key, level: input.level }));
        if (!REGISTRATION_LEVELS[input.key].includes(input.level)) return bad(`${input.key} is not set per ${input.level}.`);
        const target = input.level === 'tenant' ? input.tenantId : input.target;
        if (target === undefined) return bad(`Name the ${input.level} it is set for.`);
        if (input.level === 'programme' && !(await tx.programmes.programmes(input.tenantId, [target])).length)
          return err(notFound('programme', target));
        if (input.level === 'section' && !(await tx.programmes.sections(input.tenantId, { classIds: [target] })).length)
          return err(notFound('section', target));
        const desc = DESCRIPTORS.get(input.key);
        if (input.value !== null) {
          if (!desc || checkValue(desc.schema, input.value).length) return bad(`That is not a value of ${input.key}.`);
          if (input.key === 'enrolment.window' && cleanWindow(input.value) === 'invalid')
            return bad('A window opens on or before the day it closes, and dropping ends on or after the day it opens.');
          if (
            input.key === 'enrolment.overbook_percent' &&
            (typeof input.value !== 'number' || input.value < 0 || input.value > PL.maxOverbookPercent)
          )
            return bad(`Overbooking is 0 to ${String(PL.maxOverbookPercent)} percent.`);
        }
        const s: RegistrationSetting = {
          tenantId: input.tenantId,
          key: input.key,
          level: input.level,
          target,
          value: input.value,
          lock: input.lock ?? false,
          setBy: ctx.principal.id,
          setAt: now,
        };
        await tx.programmes.putSetting(s);
        await audited(tx, ctx, now, s.tenantId, op, `${s.key}@${s.level}:${s.target}`);
        const events = await emit(tx, [
          event(ctx, 'RegistrationSettingSet', s.target, s.tenantId, {
            tenantId: s.tenantId,
            key: s.key,
            level: s.level,
            target: s.target,
          }),
        ]);
        return ok({
          data: { key: s.key, level: s.level, target: s.target, value: s.value, lock: s.lock, setAt: iso(now) },
          events,
        });
      }),
  );

  // ── registration ──────────────────────────────────────────────────────────────────────────────────────────────────
  bus.handle('enrol.check_eligibility', async (input: { tenantId: string; classId: string; personId?: string }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const op = 'enrol.check_eligibility';
      const g = await gate(tx, ctx, op, input.tenantId);
      if (!g.ok) return g;
      const unit = (await tx.school.unitOfClass(input.tenantId, input.classId))?.id ?? null;
      const who = await forWhom(tx, ctx, op, input.tenantId, input.personId, unit);
      if (!who.ok) return who;
      const f = await facts(tx, input.tenantId, input.classId, who.value);
      return ok({ data: { classId: input.classId, personId: who.value, ...eligibilityView(eligibility(f.facts), f.window, f.policy) } });
    }),
  );

  bus.handle('enrol.enrol_in_section', async (input: { tenantId: string; classId: string; personId?: string }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const op = 'enrol.enrol_in_section';
      const now = d.now();
      const g = await gate(tx, ctx, op, input.tenantId, true);
      if (!g.ok) return g;
      const unit = (await tx.school.unitOfClass(input.tenantId, input.classId))?.id ?? null;
      const who = await forWhom(tx, ctx, op, input.tenantId, input.personId, unit);
      if (!who.ok) return who;
      // one registration of this learner at a time, before their courses are read (S1-21)
      await tx.programmes.lockRegistrations(input.tenantId, who.value);
      const f = await facts(tx, input.tenantId, input.classId, who.value, true);
      const e = eligibility(f.facts);
      if (e.outcome === 'refuse') return refuse(tx, ctx, input.tenantId, op, input.classId, registrationRefused(e.reasons));
      const course = f.course as Course;
      const section = f.section as CourseSection;
      if (e.outcome === 'enrol') {
        const id = safeId('en_', d.newId());
        const made: Enrolment = {
          id,
          tenantId: input.tenantId,
          personId: who.value,
          invitationId: null,
          role: 'learner',
          classId: input.classId,
          from: now,
          until: null,
          state: 'active',
          unitId: unit,
          applicationId: null,
          previousId: null,
          suspendedUntil: null,
          revision: 1,
          updatedAt: now,
        };
        // the seats again, under the section's row lock: the last seat goes to one learner only
        const r = await tx.programmes.enrolInSection(made, e.capacity);
        if (r.status === 'refused') {
          await denied(tx, ctx, input.tenantId, op, input.classId, 'not_allowed');
          return err(forbidden(op));
        }
        if (r.status === 'already')
          return refuse(
            tx,
            ctx,
            input.tenantId,
            op,
            input.classId,
            registrationRefused([
              {
                rule: 'already_registered',
                params: { course: course.code, classId: input.classId },
                message: 'You are registered in this section already.',
              },
            ]),
          );
        if (r.status === 'full') {
          // taken in the meantime: refused, or (policy waitlist) on the waitlist below
          if (f.policy !== 'waitlist')
            return refuse(
              tx,
              ctx,
              input.tenantId,
              op,
              input.classId,
              registrationRefused([
                {
                  rule: 'section_full',
                  params: { capacity: e.capacity, taken: r.taken },
                  message: 'This section is full: choose another section, or ask the office.',
                },
              ]),
            );
        } else {
          await audited(tx, ctx, now, input.tenantId, op, id);
          const events = await emit(tx, [
            event(ctx, 'EnrolmentActivated', id, input.tenantId, {
              tenantId: input.tenantId,
              enrolmentId: id,
              personId: who.value,
              classId: input.classId,
              courseId: course.id,
            }),
          ]);
          const saved = (await tx.enrolment.enrolment(id)) ?? made;
          return ok({ data: { status: 'enrolled', enrolment: enrolmentView(saved), courseId: course.id, ects: course.ects }, events });
        }
      }
      // the waitlist: the learner waits for a seat of this section themselves (an application of kind registration)
      if (who.value !== ctx.principal.id)
        return refuse(
          tx,
          ctx,
          input.tenantId,
          op,
          input.classId,
          registrationRefused([
            {
              rule: 'section_full',
              params: { capacity: e.capacity, taken: e.taken, waitlist: true },
              message: 'This section is full: the learner joins its waitlist themselves.',
            },
          ]),
        );
      if (!d.cipher) return err(noKey());
      const appId = safeId('ap_', d.newId());
      const a: Application = {
        id: appId,
        tenantId: input.tenantId,
        intakeId: section.intakeId,
        kind: 'registration',
        applicantId: who.value,
        unitId: unit,
        classId: input.classId,
        status: 'waitlisted',
        detailsSealed: await d.cipher.seal('{}', recordContext(input.tenantId, appId, 'application')),
        submittedAt: now,
        waitlistedAt: now,
        decidedBy: null,
        decidedAt: null,
        decisionSealed: null,
        invitationId: null,
        offerCode: null,
        offerExpiresAt: null,
        learnerId: null,
        enrolmentId: null,
        updatedBy: who.value,
        updatedAt: now,
        revision: 1,
      };
      const w = await tx.programmes.joinWaitlist(a);
      if (w === 'refused') {
        await denied(tx, ctx, input.tenantId, op, input.classId, 'not_allowed');
        return err(forbidden(op));
      }
      if (w === 'already')
        return refuse(
          tx,
          ctx,
          input.tenantId,
          op,
          input.classId,
          registrationRefused([
            {
              rule: 'already_registered',
              params: { course: course.code, waitlist: true },
              message: 'You are on this section’s waitlist already.',
            },
          ]),
        );
      // the place in line: everyone waiting now, this learner last (a learner reads no one else's application: the count
      // comes from the seats, S1-08)
      const line = (await tx.enrolment.intakeSeats(input.tenantId, [section.intakeId], now))[0]?.waiting ?? 0;
      await audited(tx, ctx, now, input.tenantId, op, appId);
      const events = await emit(tx, [
        event(ctx, 'RegistrationWaitlisted', appId, input.tenantId, {
          tenantId: input.tenantId,
          applicationId: appId,
          classId: input.classId,
          intakeId: section.intakeId,
          courseId: course.id,
        }),
      ]);
      return ok({
        data: {
          status: 'waitlisted',
          applicationId: appId,
          courseId: course.id,
          ects: course.ects,
          ...(line ? { waitlistPosition: line } : {}),
        },
        events,
      });
    }),
  );

  bus.handle('enrol.drop_section', async (input: { tenantId: string; enrolmentId: string; revision: number; reason?: string }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const op = 'enrol.drop_section';
      const now = d.now();
      const g = await gate(tx, ctx, op, input.tenantId, true);
      if (!g.ok) return g;
      if (!d.cipher) return err(noKey());
      const e = await tx.enrolment.enrolment(input.enrolmentId);
      if (!e || e.tenantId !== input.tenantId || e.role !== 'learner' || e.classId === null)
        return err(notFound('enrolment', input.enrolmentId));
      if (e.personId !== ctx.principal.id && !(await mayIn(tx, ctx.principal.id, 'enrolment.manage', e.tenantId, [e.unitId]))) {
        await denied(tx, ctx, e.tenantId, op, e.id, 'not_allowed');
        return err(forbidden(op));
      }
      if (e.revision !== input.revision) return err(stale('enrolment'));
      const f = await facts(tx, e.tenantId, e.classId, e.personId);
      if (!f.section)
        return refuse(
          tx,
          ctx,
          e.tenantId,
          op,
          e.id,
          registrationRefused([{ rule: 'not_a_section', params: {}, message: 'This class is not offered as a section of a course.' }]),
        );
      const no = dropProblem(f.facts.today, f.window, isRunning(e.state));
      if (no) return refuse(tx, ctx, e.tenantId, op, e.id, registrationRefused([no]));
      const changeId = safeId('ec_', d.newId());
      const reason = cleanReason(input.reason) ?? DROP_REASON;
      const change: EnrolmentChange = {
        id: changeId,
        tenantId: e.tenantId,
        enrolmentId: e.id,
        personId: e.personId,
        action: 'drop',
        fromState: e.state,
        toState: 'dropped',
        fromClassId: e.classId,
        toClassId: null,
        nextEnrolmentId: null,
        unitId: e.unitId,
        destination: null,
        reasonSealed: await d.cipher.seal(JSON.stringify(reason), recordContext(e.tenantId, changeId, 'reason')),
        changedBy: ctx.principal.id,
        changedAt: now,
      };
      const next: Enrolment = { ...e, state: 'dropped', until: now, suspendedUntil: null, revision: e.revision + 1, updatedAt: now };
      if (!(await tx.programmes.dropSection(next, e.revision, change))) return err(stale('enrolment'));
      await audited(tx, ctx, now, e.tenantId, op, e.id);
      const events = await emit(tx, [
        event(ctx, 'EnrolmentDropped', e.id, e.tenantId, {
          tenantId: e.tenantId,
          enrolmentId: e.id,
          personId: e.personId,
          classId: e.classId,
          courseId: f.section.courseId,
        }),
      ]);
      const saved = (await tx.enrolment.enrolment(e.id)) ?? next;
      return ok({ data: { enrolment: enrolmentView(saved), courseId: f.section.courseId }, events });
    }),
  );

  // ── what the screens read (docs/adr/103) ─────────────────────────────────────────────────────────────────────────
  /** the capacity policy and overbooking a section has (the registry's resolver) */
  const policyOf = (rows: readonly RegistrationSetting[], tenantId: string, classId?: string): { policy: CapacityPolicy; pct: number } => {
    const scope: SettingScope = { tenant: tenantId, ...(classId ? { section: classId } : {}) };
    const v = registrationSetting('enrolment.capacity_policy', rows, scope);
    const pct = registrationSetting('enrolment.overbook_percent', rows, scope);
    return {
      policy: (CAPACITY_POLICIES as readonly unknown[]).includes(v) ? (v as CapacityPolicy) : 'waitlist',
      pct: typeof pct === 'number' ? pct : 0,
    };
  };

  /** each intake's waiting line, in order, read in one query per hundred intakes */
  const waitingLines = async (tx: TenancyTx, tenantId: string, intakeIds: readonly string[]): Promise<Map<string, Application[]>> => {
    const out = new Map<string, Application[]>();
    for (let i = 0; i < intakeIds.length; i += 100)
      for (const a of waitingIn(await tx.enrolment.applications(tenantId, { intakeIds: intakeIds.slice(i, i + 100) }))) {
        const line = out.get(a.intakeId);
        if (line) line.push(a);
        else out.set(a.intakeId, [a]);
      }
    return out;
  };

  bus.handle('enrol.list_sections', async (input: { tenantId: string; termId?: string; courseId?: string }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const g = await gate(tx, ctx, 'enrol.list_sections', input.tenantId);
      if (!g.ok) return g;
      const now = d.now();
      const all = (await tx.programmes.sections(input.tenantId, input.courseId ? { courseId: input.courseId } : {})).filter(
        s => input.termId === undefined || s.termId === input.termId,
      );
      const office = await mayIn(tx, ctx.principal.id, 'enrolment.manage', input.tenantId, []);
      const offers = new Map(
        (
          await tx.programmes.offerings(
            input.tenantId,
            all.map(s => s.classId),
          )
        ).map(o => [o.classId, o]),
      );
      const rows = await tx.programmes.settings(input.tenantId);
      // the intakes, their seats and their waiting lines in a few reads, not three per section (phase-5 review S1-10)
      const intakeIds = [...new Set(all.map(s => s.intakeId))];
      const intakes = new Map((await tx.enrolment.intakes(input.tenantId, intakeIds)).map(i => [i.id, i]));
      const seatsBy = new Map((await tx.enrolment.intakeSeats(input.tenantId, intakeIds, now)).map(t => [t.intakeId, t]));
      const sections = [];
      for (const s of all) {
        const intake = intakes.get(s.intakeId);
        const seats = seatsBy.get(s.intakeId);
        const taken = seats?.taken ?? 0;
        const places = intake?.places ?? 0;
        const o = offers.get(s.classId);
        const { policy } = policyOf(rows, input.tenantId, s.classId);
        const waiting = office ? (seats?.waiting ?? 0) : null;
        sections.push({
          classId: s.classId,
          courseId: s.courseId,
          ...(s.termId !== null ? { termId: s.termId } : {}),
          title: o?.title ?? intake?.name ?? '',
          slots: (o?.slots ?? []).map(x => ({ ...x })),
          teacherIds: [...(o?.teacherIds ?? [])],
          places,
          taken,
          // a seat someone waits for is not free (S1-08)
          free: Math.max(0, places - taken - (seats?.waiting ?? 0)),
          ...(waiting !== null ? { waiting } : {}),
          policy,
        });
      }
      return ok({ data: { sections } });
    }),
  );

  bus.handle('enrol.get_registration_settings', async (input: { tenantId: string }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const op = 'enrol.get_registration_settings';
      const g = await gate(tx, ctx, op, input.tenantId);
      if (!g.ok) return g;
      if (!holds(await tx.tenancy.myMembership(input.tenantId), ['owner', 'admin', 'staff'])) {
        await denied(tx, ctx, input.tenantId, op, null, 'not_allowed');
        return err(forbidden(op));
      }
      const rows = await tx.programmes.settings(input.tenantId);
      const w = cleanWindow(registrationSetting('enrolment.window', rows, { tenant: input.tenantId }));
      const { policy, pct } = policyOf(rows, input.tenantId);
      return ok({
        data: {
          settings: rows
            .filter(r => r.value !== null)
            .map(r => ({ key: r.key, level: r.level, target: r.target, value: r.value, lock: r.lock, setAt: iso(r.setAt) })),
          effective: { ...(w && w !== 'invalid' ? { window: w } : {}), policy, overbookPercent: pct },
        },
      });
    }),
  );

  bus.handle(
    'enrol.list_registrations',
    async (input: { tenantId: string; termId?: string; classId?: string; problems?: boolean; after?: string }, ctx) =>
      d.transact(ctx.principal.id, async tx => {
        const op = 'enrol.list_registrations';
        const g = await gate(tx, ctx, op, input.tenantId);
        if (!g.ok) return g;
        if (!(await mayIn(tx, ctx.principal.id, 'enrolment.manage', input.tenantId, []))) {
          await denied(tx, ctx, input.tenantId, op, null, 'not_allowed');
          return err(forbidden(op));
        }
        const sections = (await tx.programmes.sections(input.tenantId)).filter(
          s => input.termId === undefined || s.termId === input.termId,
        );
        const byClass = new Map(sections.map(s => [s.classId, s]));
        const courseIds = [...new Set(sections.map(s => s.courseId))];
        const courses = new Map((courseIds.length ? await tx.programmes.courses(input.tenantId, courseIds) : []).map(c => [c.id, c]));
        const enrolments = (await tx.programmes.registrations(input.tenantId, [...byClass.keys()])).filter(e => isRunning(e.state));
        const programmes = new Map((await tx.programmes.programmes(input.tenantId)).map(p => [p.id, p]));
        type Row = {
          personId: string;
          sections: { classId: string; courseId: string; enrolmentId: string }[];
          waiting: { classId: string; courseId: string; applicationId: string; position: number; since: string }[];
        };
        const people = new Map<string, Row>();
        const row = (id: string): Row => {
          let r = people.get(id);
          if (!r) people.set(id, (r = { personId: id, sections: [], waiting: [] }));
          return r;
        };
        for (const e of enrolments) {
          const s = e.classId ? byClass.get(e.classId) : undefined;
          if (s) row(e.personId).sections.push({ classId: s.classId, courseId: s.courseId, enrolmentId: e.id });
        }
        const lines = await waitingLines(
          tx,
          input.tenantId,
          sections.map(s => s.intakeId),
        );
        for (const s of sections)
          (lines.get(s.intakeId) ?? []).forEach((a, i) =>
            row(a.applicantId).waiting.push({
              classId: s.classId,
              courseId: s.courseId,
              applicationId: a.id,
              position: i + 1,
              since: iso(a.waitlistedAt ?? a.submittedAt),
            }),
          );
        // a term's learners of a programme who registered for nothing and wait for nothing: "no course this term"
        if (input.termId !== undefined && input.classId === undefined)
          for (const p of programmes.values())
            for (const m of await tx.programmes.cohort(input.tenantId, p.id)) if (m.until === null) row(m.personId);
        // one section's people (registered or waiting) when asked; then each learner's problems, the counts, and one page
        // after the cursor (review 2 S2-R2-18: the office's page no longer takes the whole term in one answer)
        const ids = [...people.keys()]
          .filter(id => {
            const r = people.get(id);
            return (
              input.classId === undefined ||
              !!r?.sections.some(x => x.classId === input.classId) ||
              !!r?.waiting.some(x => x.classId === input.classId)
            );
          })
          .sort();
        const memberships = new Map<string, string[]>();
        for (let i = 0; i < ids.length; i += 500)
          for (const m of await tx.programmes.membersOf(input.tenantId, ids.slice(i, i + 500)))
            if (m.until === null) memberships.set(m.personId, [...(memberships.get(m.personId) ?? []), m.programmeId]);
        const slots = new Map((await tx.programmes.offerings(input.tenantId, [...byClass.keys()])).map(o => [o.classId, o.slots]));
        const all = [];
        for (const r of ids.map(id => people.get(id)).filter((x): x is Row => x !== undefined)) {
          const mine = memberships.get(r.personId) ?? [];
          const limit = mine.length
            ? Math.min(...mine.map(id => programmes.get(id)?.maxTermEcts ?? PL.defaultTermEcts), PL.maxTermEcts)
            : PL.defaultTermEcts;
          const ects = [...new Set(r.sections.map(x => x.courseId))].reduce((n, id) => n + (courses.get(id)?.ects ?? 0), 0);
          const problems: RegistrationProblem[] = [];
          if (limit && ects > limit) problems.push('over');
          if (r.waiting.length) problems.push('waiting');
          if (!r.sections.length && !r.waiting.length) problems.push('none');
          const times = r.sections.map(x => slots.get(x.classId) ?? []);
          if (times.some((a, i) => times.some((b, j) => i < j && slotsClash(a, b)))) problems.push('clash');
          all.push({ ...r, programmeIds: mine, ects, limit, problems });
        }
        const withProblems = all.filter(l => l.problems.length).length;
        const asked = (input.problems === true ? all.filter(l => l.problems.length) : all).filter(
          l => input.after === undefined || l.personId > input.after,
        );
        const learners = asked.slice(0, PL.registrationsPage);
        const next = asked.length > learners.length ? learners.at(-1)?.personId : undefined;
        return ok({ data: { learners, total: all.length, withProblems, ...(next !== undefined ? { next } : {}) } });
      }),
  );

  bus.handle('enrol.get_programme_progress', async (input: { tenantId: string; personId?: string }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const op = 'enrol.get_programme_progress';
      const g = await gate(tx, ctx, op, input.tenantId);
      if (!g.ok) return g;
      const who = input.personId ?? ctx.principal.id;
      // the learner, their guardian, the office or a role in a unit of theirs: whoever row-level security lets read them
      if (who !== ctx.principal.id) {
        const mine = await tx.programmes.members(input.tenantId, who);
        const sees =
          mine.length > 0 ||
          (await mayIn(tx, ctx.principal.id, 'enrolment.manage', input.tenantId, [])) ||
          (await tx.enrolment.enrolmentsOf(input.tenantId, who)).length > 0;
        if (!sees) {
          await denied(tx, ctx, input.tenantId, op, who, 'not_allowed');
          return err(forbidden(op));
        }
      }
      const r = await readProgrammeProgress(tx, input.tenantId, who);
      // the institution's window in force, readable by whoever reads the progress: a learner's pages open on the term
      // it registers for (review 2 S2-R2-08); its sections' exceptions stay the office's
      const w = cleanWindow(
        registrationSetting('enrolment.window', await tx.programmes.settings(input.tenantId), { tenant: input.tenantId }),
      );
      return ok({ data: { ...progressView(r.progress, r.programmes), ...(w && w !== 'invalid' ? { registrationWindow: w } : {}) } });
    }),
  );
}
