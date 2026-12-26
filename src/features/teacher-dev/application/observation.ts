/**
 * Peer observation on the operation bus (plan TD1-SIM, code Τ5, docs/adr/100), in the caller's unit of work:
 * tdev.request_observation, tdev.submit_observation (or decline) and tdev.list_observations.
 *
 *  · A teacher asks a colleague of the tenant's teaching staff (an owner, admin or teacher; `peer`) or a mentor (`mentor`:
 *    the same people, marked by the one who asks — the app has no mentor role) to observe one of their lessons: optionally
 *    a lesson of a class they teach (docs/adr/081) or a lesson plan they may read (docs/adr/060), with the common rubric's
 *    criteria to look at. The observer is told (notification kind tdev.observation).
 *  · The observer answers once: per criterion a level (1 … 4) with the rubric's descriptor and what they saw, and a free
 *    comment; or declines. No overall score. The teacher observed is told.
 *  · Only the two read it (row-level security); no manager, nobody else. Events carry ids only.
 */
import { err, ok } from '../../../kernel/result.ts';
import { textIn, type TdevLocale } from '../../../contracts/tdev.ts';
import {
  MAX_FOUND_COLLEAGUES,
  MAX_OBSERVED_TITLE,
  OBSERVED_LESSON_DAYS,
  RUBRIC_LEVELS,
  type CriterionNote,
  type Observation,
  type ObservationKind,
} from '../../../contracts/tdev-community.ts';
import type { TenancyTx, TenancyUnitOfWork } from '../../../ports/tenancy.ts';
import type { OperationBus } from '../../platform/application/operation-bus.ts';
import { featureOn } from '../../org/application/features.ts';
import { tell } from '../../communication/application/notify.ts';
import { criterionOf, focusProblem, notesProblem, RUBRIC } from '../domain/observation.ts';
import { iso, localeOf, notFound, rule, safeId, stale, tdevEvent } from './progress.ts';
import { trainingGate } from './gate.ts';
import type { ObservationEvent } from '../../../contracts/notify.ts';

export interface ObservationDeps {
  readonly transact: TenancyUnitOfWork;
  readonly now: () => number;
  readonly newId: () => string;
}

const LISTED = 200;
const DAY_MS = 86_400_000;

/** an observation as one of its two people reads it */
export function observationView(
  o: Observation,
  me: string,
  names: ReadonlyMap<string, string | null>,
  locale: TdevLocale,
): Record<string, unknown> {
  const same = o.rubric === RUBRIC.id && o.rubricVersion === RUBRIC.version;
  const label = (c: string) => {
    const x = criterionOf(c);
    return x ? textIn(x.label, locale) : c;
  };
  const name = (p: string) => names.get(p) ?? null;
  return {
    id: o.id,
    tenantId: o.tenantId,
    role: o.personId === me ? 'observed' : 'observer',
    personId: o.personId,
    ...(name(o.personId) ? { personName: name(o.personId) } : {}),
    observerId: o.observerId,
    ...(name(o.observerId) ? { observerName: name(o.observerId) } : {}),
    kind: o.kind,
    ...(o.classId !== null ? { classId: o.classId } : {}),
    ...(o.lessonAt !== null ? { lessonAt: iso(o.lessonAt) } : {}),
    ...(o.classTitle !== null ? { classTitle: o.classTitle } : {}),
    ...(o.planId !== null ? { planId: o.planId } : {}),
    ...(o.planTitle !== null ? { planTitle: o.planTitle } : {}),
    focus: o.focus.map(c => {
      const x = criterionOf(c);
      return { criterion: c, label: label(c), summary: x ? textIn(x.summary, locale) : '' };
    }),
    rubric: o.rubric,
    rubricVersion: o.rubricVersion,
    status: o.status,
    ...(o.status === 'submitted'
      ? {
          notes: o.notes.map(n => {
            const x = criterionOf(n.criterion);
            const lv = RUBRIC.levels[n.level - 1];
            const desc = same ? x?.levels[n.level - 1] : undefined;
            return {
              criterion: n.criterion,
              label: label(n.criterion),
              level: n.level,
              levelName: lv ? textIn(lv, locale) : String(n.level),
              ...(desc ? { descriptor: textIn(desc, locale) } : {}),
              evidence: n.evidence,
            };
          }),
        }
      : {}),
    ...(o.comment !== null ? { comment: o.comment } : {}),
    requestedAt: iso(o.requestedAt),
    ...(o.answeredAt !== null ? { answeredAt: iso(o.answeredAt) } : {}),
    revision: o.revision,
  };
}

export const rubricView = (locale: TdevLocale): Record<string, unknown> => ({
  id: RUBRIC.id,
  version: RUBRIC.version,
  title: textIn(RUBRIC.title, locale),
  levels: RUBRIC.levels.map(l => textIn(l, locale)),
  criteria: RUBRIC.criteria.map(c => ({
    id: c.id,
    label: textIn(c.label, locale),
    summary: textIn(c.summary, locale),
    terms: c.terms,
    levels: c.levels.map(l => textIn(l, locale)),
  })),
});

/** the names of these people that a colleague may see (the teaching staff's) */
export async function namesOf(tx: TenancyTx, tenantId: string, ids: readonly string[]): Promise<Map<string, string | null>> {
  const got = ids.length ? await tx.tdevCommunity.colleagues(tenantId, ids) : [];
  return new Map(got.map(c => [c.personId, c.displayName]));
}

export function handleObservationOperations(bus: OperationBus, d: ObservationDeps): void {
  bus.handle(
    'tdev.request_observation',
    async (
      input: {
        tenantId: string;
        observerId: string;
        kind: ObservationKind;
        classId?: string;
        lessonAt?: string;
        planId?: string;
        focus?: readonly string[];
        locale?: string;
      },
      ctx,
    ) => {
      const now = d.now();
      const me = ctx.principal.id;
      const focus = input.focus?.length ? [...input.focus] : RUBRIC.criteria.map(c => c.id);
      if (focusProblem(focus)) return err(rule('focus', 'the focus names criteria of the common rubric, each once'));
      if (input.observerId === me) return err(rule('self', 'someone else observes your lesson'));
      if ((input.classId === undefined) !== (input.lessonAt === undefined))
        return err(rule('lesson', 'a lesson is named by its class and when it starts, both'));
      const at = input.lessonAt === undefined ? null : Date.parse(input.lessonAt);
      if (at !== null && (!Number.isFinite(at) || Math.abs(at - now) > OBSERVED_LESSON_DAYS * DAY_MS))
        return err(rule('lesson_time', `a lesson observed starts within ${String(OBSERVED_LESSON_DAYS)} days of now`));
      return d.transact(me, async tx => {
        const no = await trainingGate(tx, ctx, now, 'tdev.request_observation', input.tenantId, true);
        if (no) return err(no);
        const colleagues = await tx.tdevCommunity.colleagues(input.tenantId, [input.observerId, me]);
        if (!colleagues.some(c => c.personId === input.observerId)) return err(notFound('colleague', input.observerId));
        const standings = await tx.classroom.standings(input.tenantId);
        const teaches = (classId: string | null): boolean => classId !== null && standings.get(classId)?.teacher === true;
        let classTitle: string | null = null;
        if (input.classId !== undefined) {
          // a lesson of a class the person teaches
          if (!teaches(input.classId)) return err(rule('not_your_lesson', 'you are observed in a lesson of a class you teach'));
          const space = await tx.classroom.space(input.classId);
          if (space?.tenantId !== input.tenantId) return err(notFound('class', input.classId));
          classTitle = space.title.slice(0, MAX_OBSERVED_TITLE);
        }
        let planTitle: string | null = null;
        if (input.planId !== undefined) {
          const plan = (await featureOn(tx, input.tenantId, 'plan')) ? await tx.plans.plan(input.planId) : null;
          if (plan?.tenantId !== input.tenantId) return err(notFound('lesson_plan', input.planId));
          // one of the person's own plans, or a plan of a class they teach (as tdev.record_reflection), never discarded,
          // and of the lesson's class when a lesson is named too
          if (plan.madeBy !== me && !teaches(plan.classId))
            return err(rule('not_your_plan', 'you are observed with one of your lesson plans or a plan of a class you teach'));
          if (plan.status === 'discarded') return err(rule('discarded', 'a discarded lesson plan is never taught'));
          if (input.classId !== undefined && plan.classId !== null && plan.classId !== input.classId)
            return err(rule('plan_class', 'the plan is for another class'));
          planTitle = plan.title.slice(0, MAX_OBSERVED_TITLE);
        }
        const o: Observation = {
          id: safeId('tob_', d.newId()),
          tenantId: input.tenantId,
          personId: me,
          observerId: input.observerId,
          kind: input.kind,
          classId: input.classId ?? null,
          lessonAt: at,
          classTitle,
          planId: input.planId ?? null,
          planTitle,
          focus,
          rubric: RUBRIC.id,
          rubricVersion: RUBRIC.version,
          status: 'requested',
          notes: [],
          comment: null,
          requestedAt: now,
          answeredAt: null,
          revision: 1,
        };
        await tx.tdevCommunity.addObservation(o);
        const e = tdevEvent(d.newId, ctx, now, 'ObservationRequested', o.id, o.tenantId, {
          tenantId: o.tenantId,
          observationId: o.id,
          kind: o.kind,
          ...(o.classId !== null ? { classId: o.classId } : {}),
          ...(o.planId !== null ? { planId: o.planId } : {}),
        });
        await tx.outbox.append([e]);
        await tell(tx, {
          tenantId: o.tenantId,
          kind: 'tdev.observation',
          // what happened, so the words need not hedge (review R1-13): ids and the event's name only, never a name or text
          params: { observationId: o.id, event: 'requested' satisfies ObservationEvent },
          source: `ObservationRequested:${o.id}`,
          by: me,
          at: now,
          to: [o.observerId],
          newId: d.newId,
        });
        const names = new Map(colleagues.map(c => [c.personId, c.displayName]));
        return ok({ data: observationView(o, me, names, localeOf(input.locale)), events: [e.id] });
      });
    },
  );

  bus.handle(
    'tdev.submit_observation',
    async (
      input: {
        tenantId: string;
        observationId: string;
        decline?: boolean;
        notes?: readonly CriterionNote[];
        comment?: string;
        expectedRevision?: number;
        locale?: string;
      },
      ctx,
    ) => {
      const now = d.now();
      const me = ctx.principal.id;
      return d.transact(me, async tx => {
        const no = await trainingGate(tx, ctx, now, 'tdev.submit_observation', input.tenantId, true);
        if (no) return err(no);
        const o = await tx.tdevCommunity.observation(input.observationId);
        if (o?.tenantId !== input.tenantId) return err(notFound('observation', input.observationId));
        if (o.observerId !== me) return err(rule('not_observer', 'only the observer answers an observation'));
        if (o.status !== 'requested') return err(rule('answered', 'this observation was answered'));
        if (input.expectedRevision !== undefined && input.expectedRevision !== o.revision) return err(stale('observation'));
        const decline = input.decline === true;
        let next: Observation;
        if (decline) next = { ...o, status: 'declined', notes: [], comment: null, answeredAt: now, revision: o.revision + 1 };
        else {
          if (o.rubric !== RUBRIC.id || o.rubricVersion !== RUBRIC.version)
            return err(rule('rubric_changed', 'the rubric changed since it was asked'));
          const notes = (input.notes ?? []).map(n => ({ criterion: n.criterion, level: n.level, evidence: n.evidence.trim() }));
          const comment = input.comment?.trim() ? input.comment.trim() : null;
          const p = notesProblem(o, notes, comment);
          if (p)
            return err(
              rule(
                p,
                `the observation is refused (${p}): one note per criterion of its focus, a level 1 … ${String(RUBRIC_LEVELS)} and what you saw`,
              ),
            );
          // in the rubric's order
          const order = RUBRIC.criteria.map(c => c.id);
          notes.sort((a, b) => order.indexOf(a.criterion) - order.indexOf(b.criterion));
          next = { ...o, status: 'submitted', notes, comment, answeredAt: now, revision: o.revision + 1 };
        }
        if (!(await tx.tdevCommunity.answerObservation(next, o.revision))) return err(stale('observation'));
        const e = tdevEvent(d.newId, ctx, now, decline ? 'ObservationDeclined' : 'ObservationSubmitted', o.id, o.tenantId, {
          tenantId: o.tenantId,
          observationId: o.id,
        });
        await tx.outbox.append([e]);
        await tell(tx, {
          tenantId: o.tenantId,
          kind: 'tdev.observation',
          params: { observationId: o.id, event: (decline ? 'declined' : 'submitted') satisfies ObservationEvent },
          source: `${decline ? 'ObservationDeclined' : 'ObservationSubmitted'}:${o.id}`,
          by: me,
          at: now,
          to: [o.personId],
          newId: d.newId,
        });
        const names = await namesOf(tx, o.tenantId, [o.personId, o.observerId]);
        return ok({ data: observationView(next, me, names, localeOf(input.locale)), events: [e.id] });
      });
    },
  );

  bus.handle('tdev.find_colleagues', async (input: { tenantId: string; q: string }, ctx) => {
    const now = d.now();
    const me = ctx.principal.id;
    return d.transact(me, async tx => {
      const no = await trainingGate(tx, ctx, now, 'tdev.find_colleagues', input.tenantId, false);
      if (no) return err(no);
      const found = await tx.tdevCommunity.findColleagues(input.tenantId, input.q, MAX_FOUND_COLLEAGUES);
      return ok({
        data: { colleagues: found.map(c => ({ personId: c.personId, ...(c.displayName ? { displayName: c.displayName } : {}) })) },
      });
    });
  });

  bus.handle('tdev.list_observations', async (input: { tenantId: string; locale?: string }, ctx) => {
    const now = d.now();
    const me = ctx.principal.id;
    const locale = localeOf(input.locale);
    return d.transact(me, async tx => {
      const no = await trainingGate(tx, ctx, now, 'tdev.list_observations', input.tenantId, false);
      if (no) return err(no);
      const [list, members] = await Promise.all([
        tx.tdevCommunity.observations(input.tenantId, LISTED),
        tx.tdevCommunity.members(input.tenantId),
      ]);
      const myGroups = new Set(members.filter(m => m.personId === me).map(m => m.groupId));
      const pool = [...new Set(members.filter(m => myGroups.has(m.groupId) && m.personId !== me).map(m => m.personId))].sort();
      const names = await namesOf(tx, input.tenantId, [...new Set([...list.flatMap(o => [o.personId, o.observerId]), ...pool])]);
      return ok({
        data: {
          asked: list.filter(o => o.personId === me).map(o => observationView(o, me, names, locale)),
          askedOfMe: list.filter(o => o.observerId === me).map(o => observationView(o, me, names, locale)),
          rubric: rubricView(locale),
          // colleagues from the person's practice groups who are still on the teaching staff
          suggested: pool.filter(p => names.has(p)).map(p => ({ personId: p, ...(names.get(p) ? { displayName: names.get(p) } : {}) })),
        },
      });
    });
  });
}
