/**
 * Reflection with data and the teacher's advisor on the operation bus (plan TD1-SIM, code Τ4, docs/adr/099), in the
 * caller's unit of work: tdev.record_reflection, tdev.list_taught_lessons, tdev.get_insights and tdev.get_weekly_suggestion.
 *
 *  · A reflection is the teacher's own (row-level security): on a lesson of a class they teach, or a plan they made or
 *    one of a class they teach. Its note never leaves their rows: not in the event (ids only), not in an audit entry, not
 *    in a log; their export has it, their erasure takes it.
 *  · The lessons taught lately (to reflect on) are the attendance lessons of the classes the person teaches now that
 *    started in the window and before now, each with the person's own reflection on it once there is one.
 *  · Insights are worked out when asked from the classes the person teaches now, k-anonymous; never stored.
 *  · The advisor's suggestion for the week is made once, from data up to the week's start, kept as a derived record
 *    (one per week: later reads give it back), and its outcome is measured once due. Reading it writes no event and no
 *    audit entry (practice is not audited; refusals are, by the gate).
 *  · The tenant's switch (tdev.enabled) off refuses every one of them (switched_off); the data stays.
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { err, ok } from '../../../kernel/result.ts';
import type { CloudEvent } from '../../../contracts/events/cloudevents.ts';
import type { OptionTag } from '../../../contracts/insight.ts';
import { MAX_INSIGHT_EVENTS } from '../../../contracts/insight.ts';
import { textIn, type TdevLocale } from '../../../contracts/tdev.ts';
import {
  ADVISOR_AGENT,
  ADVISOR_HISTORY,
  ADVISOR_VERSION,
  INSIGHT_WINDOW_MS,
  MAX_REFLECTION_NOTE,
  MAX_REFLECTION_TERMS,
  MAX_TAUGHT_LESSONS,
  NOT_A_CAUSE_KEY,
  TAUGHT_LESSON_DAYS,
  type AdvisorSuggestion,
  type Reflection,
  type ReflectionNext,
  type ReflectionWent,
} from '../../../contracts/tdev-reflection.ts';
import type { TenancyTx, TenancyUnitOfWork } from '../../../ports/tenancy.ts';
import { featureOn } from '../../org/application/features.ts';
import type { CallContext, OperationBus } from '../../platform/application/operation-bus.ts';
import { voidedKey } from '../../analytics/domain/insight.ts';
import { agentOutcomes } from '../../agents/domain/index.ts';
import { isTimeZone } from '../../tutoring/domain/zone.ts';
import { errorTags, INSIGHT_AFTER_MS, indications, lessonCell, tapsByTerm, tapsOf } from '../domain/reflection-insights.ts';
import { isoWeekOf, recordOf, takenUp, weeklySuggestion, type TakenUp } from '../domain/advisor.ts';
import { scenarioOf, SCENARIOS } from '../domain/scenarios.ts';
import { trainingSuggestions } from '../domain/suggestions.ts';
import { trainingGate } from './gate.ts';
import { classData, gatherPatterns, RUNS_READ, taughtClasses } from './patterns.ts';

export interface ReflectionDeps {
  readonly transact: TenancyUnitOfWork;
  readonly now: () => number;
  readonly newId: () => string;
}

const iso = (t: number): string => new Date(t).toISOString();
const safeId = (prefix: string, raw: string): string => `${prefix}${raw.replace(/[^A-Za-z0-9_-]/g, '')}`;
const localeOf = (l: string | undefined): TdevLocale => (l as TdevLocale | undefined) ?? 'en';
const REFLECTIONS_READ = 500;
const RECENT_SHOWN = 10;
const PAST_WEEKS = 30;

/** A reflection as its teacher reads it. */
export const reflectionView = (r: Reflection): Record<string, unknown> => ({
  id: r.id,
  tenantId: r.tenantId,
  ...(r.classId !== null ? { classId: r.classId } : {}),
  ...(r.lessonId !== null ? { lessonId: r.lessonId } : {}),
  ...(r.planId !== null ? { planId: r.planId } : {}),
  taughtAt: iso(r.taughtAt),
  ...(r.subject !== null ? { subject: r.subject } : {}),
  terms: r.terms,
  went: r.went,
  next: r.next,
  ...(r.note !== null ? { note: r.note } : {}),
  createdAt: iso(r.createdAt),
  updatedAt: iso(r.updatedAt),
  revision: r.revision,
});

export function handleReflectionOperations(bus: OperationBus, d: ReflectionDeps): void {
  const notFound = (entity: string, id: string): NoemaError =>
    new NoemaError('state.not_found', `no ${entity} ${id}`, { params: { entity } });
  const rule = (r: string, message: string): NoemaError => new NoemaError('input.constraint', message, { params: { rule: r } });
  const stale = (): NoemaError => new NoemaError('state.stale_revision', 'the reflection moved on', { params: { entity: 'reflection' } });

  /** a refusal of a reflection on a class the person does not teach, audited (no note, no lesson: the action only) */
  const notTeacher = async (tx: TenancyTx, ctx: CallContext, now: number, tenantId: string): Promise<NoemaError> => {
    await tx.audit.append(
      {
        tenantId,
        action: 'tdev.record_reflection',
        target: null,
        outcome: 'denied',
        reasons: ['not_teacher'],
        correlationId: ctx.correlationId ?? null,
      },
      now,
    );
    return new NoemaError('auth.forbidden', 'tdev.record_reflection refused (not_teacher)', {
      params: { action: 'tdev.record_reflection', reason: 'not_teacher' },
    });
  };

  bus.handle(
    'tdev.record_reflection',
    async (
      input: {
        tenantId: string;
        lessonId?: string;
        planId?: string;
        taughtAt?: string;
        went: ReflectionWent;
        next: ReflectionNext;
        note?: string;
        expectedRevision?: number;
      },
      ctx,
    ) => {
      const now = d.now();
      if (input.lessonId === undefined && input.planId === undefined)
        return err(rule('lesson_or_plan', 'a reflection is on a lesson or a plan'));
      if (input.lessonId !== undefined && input.taughtAt !== undefined) return err(rule('taught_at', 'a lesson keeps its own time'));
      const note = input.note?.trim() ? input.note.trim().slice(0, MAX_REFLECTION_NOTE) : null;
      const named = input.taughtAt !== undefined ? Date.parse(input.taughtAt) : null;
      if (named !== null && !(named <= now)) return err(rule('not_yet_taught', 'a lesson is reflected on once it is taught'));
      return d.transact(ctx.principal.id, async tx => {
        const no = await trainingGate(tx, ctx, now, 'tdev.record_reflection', input.tenantId, true);
        if (no) return err(no);
        const standings = await tx.classroom.standings(input.tenantId);
        const teaches = (classId: string | null): boolean => classId !== null && standings.get(classId)?.teacher === true;
        const lesson = input.lessonId !== undefined ? await tx.lessons.lesson(input.lessonId) : null;
        if (input.lessonId !== undefined && lesson?.tenantId !== input.tenantId) return err(notFound('lesson', input.lessonId));
        if (lesson && !teaches(lesson.classId)) return err(await notTeacher(tx, ctx, now, input.tenantId));
        if (lesson && lesson.startsAt > now) return err(rule('not_yet_taught', 'a lesson is reflected on once it is taught'));
        // a plan is read as its reader may read it, and only while lesson planning is on (its plans are hidden while off)
        const plan = input.planId !== undefined && (await featureOn(tx, input.tenantId, 'plan')) ? await tx.plans.plan(input.planId) : null;
        if (input.planId !== undefined && plan?.tenantId !== input.tenantId) return err(notFound('lesson_plan', input.planId));
        if (plan?.status === 'discarded') return err(rule('discarded', 'a discarded lesson plan is never taught'));
        if (plan && !lesson && plan.madeBy !== ctx.principal.id && !teaches(plan.classId))
          return err(await notTeacher(tx, ctx, now, input.tenantId));
        if (plan && lesson && plan.classId !== null && plan.classId !== lesson.classId)
          return err(rule('plan_class', 'the plan is for another class'));
        const had = await tx.reflect.reflectionOn(input.tenantId, lesson?.id ?? null, lesson ? null : (plan?.id ?? null));
        if (input.expectedRevision !== undefined && (had?.revision ?? 0) !== input.expectedRevision) return err(stale());
        if (had && plan && had.planId !== plan.id) return err(rule('plan_changed', 'a reflection keeps the plan it was recorded with'));
        // what the plan chose, as it is now (recording again takes it again)
        const kept = plan ?? (had?.planId ? await tx.plans.plan(had.planId) : null);
        const terms = kept
          ? [...new Set(Object.values(kept.pedagogy.terms).flat())].sort().slice(0, MAX_REFLECTION_TERMS)
          : (had?.terms ?? []);
        const r: Reflection = {
          id: had?.id ?? safeId('rf_', d.newId()),
          tenantId: input.tenantId,
          personId: ctx.principal.id,
          classId: had ? had.classId : (lesson?.classId ?? plan?.classId ?? null),
          lessonId: lesson?.id ?? null,
          planId: had ? (had.planId ?? null) : (plan?.id ?? null),
          taughtAt: lesson?.startsAt ?? named ?? had?.taughtAt ?? now,
          subject: kept?.subject ?? had?.subject ?? null,
          terms,
          went: input.went,
          next: input.next,
          note,
          createdAt: had?.createdAt ?? now,
          updatedAt: now,
          revision: (had?.revision ?? 0) + 1,
        };
        if (!(await tx.reflect.saveReflection(r, had?.revision ?? 0))) return err(stale());
        const e: CloudEvent = {
          specversion: '1.0',
          id: d.newId(),
          source: '/noema/tdev',
          type: 'noema.tdev.ReflectionRecorded.v1',
          subject: r.id,
          time: iso(now),
          datacontenttype: 'application/json',
          tenantid: r.tenantId,
          ...(ctx.correlationId ? { correlationid: ctx.correlationId } : {}),
          // ids only: never the taps, never the note
          data: {
            tenantId: r.tenantId,
            reflectionId: r.id,
            ...(r.classId !== null ? { classId: r.classId } : {}),
            ...(r.lessonId !== null ? { lessonId: r.lessonId } : {}),
            ...(r.planId !== null ? { planId: r.planId } : {}),
            revision: r.revision,
          },
        };
        await tx.outbox.append([e]);
        return ok({ data: reflectionView(r), events: [e.id] });
      });
    },
  );

  bus.handle('tdev.list_taught_lessons', async (input: { tenantId: string; days?: number }, ctx) => {
    const now = d.now();
    const from = now - (input.days ?? TAUGHT_LESSON_DAYS) * 86_400_000;
    return d.transact(ctx.principal.id, async tx => {
      const no = await trainingGate(tx, ctx, now, 'tdev.list_taught_lessons', input.tenantId, false);
      if (no) return err(no);
      // attendance lessons exist only while the tenant's lessons are on (docs/adr/081)
      const classes = (await featureOn(tx, input.tenantId, 'lessons')) ? await taughtClasses(tx, input.tenantId) : [];
      const found = await Promise.all(
        classes.map(async classId => {
          const [space, lessons] = await Promise.all([tx.classroom.space(classId), tx.lessons.lessons(classId, from, now + 1)]);
          return lessons.filter(l => l.tenantId === input.tenantId && l.startsAt <= now).map(l => ({ l, classTitle: space?.title ?? '' }));
        }),
      );
      const lessons = found
        .flat()
        .sort((a, b) => b.l.startsAt - a.l.startsAt || (a.l.id < b.l.id ? -1 : 1))
        .slice(0, MAX_TAUGHT_LESSONS);
      const mine = new Map(
        (await tx.reflect.reflections(input.tenantId, { from, to: now + 1, limit: REFLECTIONS_READ }))
          .filter(r => r.lessonId !== null)
          .map(r => [r.lessonId, r]),
      );
      return ok({
        data: {
          from: iso(from),
          lessons: lessons.map(({ l, classTitle }) => {
            const r = mine.get(l.id);
            return {
              lessonId: l.id,
              classId: l.classId,
              classTitle,
              ...(l.title ? { title: l.title } : {}),
              startsAt: iso(l.startsAt),
              ...(r ? { reflection: reflectionView(r) } : {}),
            };
          }),
        },
      });
    });
  });

  bus.handle('tdev.get_insights', async (input: { tenantId: string; tags?: readonly OptionTag[]; locale?: string }, ctx) => {
    const now = d.now();
    return d.transact(ctx.principal.id, async tx => {
      const no = await trainingGate(tx, ctx, now, 'tdev.get_insights', input.tenantId, false);
      if (no) return err(no);
      const from = now - INSIGHT_WINDOW_MS;
      const taught = new Set(await taughtClasses(tx, input.tenantId));
      const rs = await tx.reflect.reflections(input.tenantId, { from, to: now + 1, limit: REFLECTIONS_READ });
      // only the classes the person teaches now: their answers are theirs to read
      const inClass = rs.filter(r => r.classId !== null && taught.has(r.classId));
      const byClass = new Map<string, Reflection[]>();
      for (const r of inClass) if (r.classId !== null) byClass.set(r.classId, [...(byClass.get(r.classId) ?? []), r]);
      const cells = [];
      let cut = false;
      for (const [classId, list] of [...byClass].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
        const start = Math.min(...list.map(r => r.taughtAt));
        const end = Math.min(now + 1, Math.max(...list.map(r => r.taughtAt)) + INSIGHT_AFTER_MS);
        const [data, voided] = await Promise.all([
          classData(tx, input.tenantId, classId, start, end),
          tx.quality.voided(input.tenantId, classId, null),
        ]);
        if (data.events.length >= MAX_INSIGHT_EVENTS) cut = true;
        // exercises the quality analysis voided count for nothing (docs/adr/048)
        const off = new Set(voided.map(v => voidedKey(v.subject, v.item)));
        const events = data.events.filter(e => !(e.subject && e.item && off.has(voidedKey(e.subject, e.item))));
        for (const r of list) cells.push(lessonCell({ reflection: r, learners: data.learners, events }, input.tags ?? []));
      }
      const ind = indications(cells, new Map(inClass.map(r => [r.id, r.terms])));
      const tags = errorTags(cells);
      return ok({
        data: {
          notice: NOT_A_CAUSE_KEY,
          classes: byClass.size,
          lessons: inClass.length,
          from: iso(from),
          cut,
          indications: ind.map(x => ({
            term: x.term,
            measure: x.measure,
            comparison: x.comparison,
            shown: x.heldBack === null,
            with: sideView(x.with),
            without: sideView(x.without),
            ...(x.difference !== null ? { difference: x.difference } : {}),
            ...(x.differenceRange !== null ? { differenceRange: x.differenceRange } : {}),
            ...(x.heldBack !== null ? { heldBack: x.heldBack } : {}),
            notice: NOT_A_CAUSE_KEY,
          })),
          errorTags: tags.tags.map(t => ({
            failure: t.failure,
            ...(t.family !== null ? { family: t.family } : {}),
            learners: t.learners,
            answers: t.answers,
          })),
          hiddenTags: tags.hidden,
          reflections: { taps: tapsOf(rs), byTerm: tapsByTerm(rs), recent: rs.slice(0, RECENT_SHOWN).map(reflectionView) },
        },
      });
    });
  });

  /** What the teacher did with the terms since: completed runs, rehearsals, plans and reflections (the outcome loop's data). */
  const didOf = async (tx: TenancyTx, tenantId: string, me: string): Promise<TakenUp[]> => {
    const [sims, rehearsals, plans, rs] = await Promise.all([
      tx.tdev.simulations(tenantId, { limit: RUNS_READ }),
      tx.tdev.rehearsals(tenantId, RUNS_READ),
      (await featureOn(tx, tenantId, 'plan')) ? tx.plans.plans(tenantId, { madeBy: me, archived: null, limit: 200 }) : Promise.resolve([]),
      tx.reflect.reflections(tenantId, { limit: REFLECTIONS_READ }),
    ]);
    return [
      ...sims.flatMap(s =>
        s.status === 'completed' && s.completedAt !== null ? [{ at: s.completedAt, terms: scenarioOf(s.scenarioId)?.terms ?? [] }] : [],
      ),
      ...rehearsals.map(r => ({ at: r.createdAt, terms: r.terms })),
      ...plans.map(p => ({ at: p.updatedAt, terms: Object.values(p.pedagogy.terms).flat() })),
      ...rs.map(r => ({ at: r.updatedAt, terms: r.terms })),
    ];
  };

  bus.handle('tdev.get_weekly_suggestion', async (input: { tenantId: string; locale?: string }, ctx) => {
    const now = d.now();
    const locale = localeOf(input.locale);
    return d.transact(ctx.principal.id, async tx => {
      const no = await trainingGate(tx, ctx, now, 'tdev.get_weekly_suggestion', input.tenantId, false);
      if (no) return err(no);
      const me = ctx.principal.id;
      const zone = (await tx.org.settings(input.tenantId))?.timeZone;
      const week = isoWeekOf(now, zone && isTimeZone(zone) ? zone : 'UTC');
      // a derived record is written only while the person's data here may be written (never during their erasure)
      const writable = await tx.classroom.writable(input.tenantId);
      let past = await tx.reflect.suggestions(input.tenantId, PAST_WEEKS);
      // the outcome loop: each earlier suggestion's measure, written once it is due
      const open = past.filter(s => s.outcome === null && s.week !== week.week);
      if (open.length && writable) {
        const did = await didOf(tx, input.tenantId, me);
        for (const s of open) {
          const v = takenUp(s, did, now);
          if (v !== null) await tx.reflect.setOutcome(s.id, { value: v, at: now });
        }
        past = await tx.reflect.suggestions(input.tenantId, PAST_WEEKS);
      }
      let shown: AdvisorSuggestion | null = past.find(s => s.week === week.week) ?? null;
      if (!shown) {
        const p = await gatherPatterns(tx, input.tenantId, me, week.start);
        const rules = trainingSuggestions(p.classes, p.progress, p.profile, SCENARIOS, p.teacher, p.diagnoses);
        const last = past.find(s => s.weekStart < week.start) ?? null;
        const made = weeklySuggestion({
          tenantId: input.tenantId,
          personId: me,
          week,
          suggestions: rules,
          lastTerm: last?.term ?? null,
          now,
          id: safeId('adv_', d.newId()),
        });
        if (made) {
          shown = made.suggestion;
          // kept once: a read that lost the race reads the one kept
          if (writable && !(await tx.reflect.addSuggestion(made.suggestion)))
            shown = await tx.reflect.suggestion(input.tenantId, week.week);
        }
      }
      const history = past
        .filter(x => x.week !== week.week && x.weekStart < week.start)
        .sort((a, b) => b.weekStart - a.weekStart)
        .slice(0, ADVISOR_HISTORY)
        .map(x => {
          const sc = scenarioOf(x.scenarioId);
          return {
            week: x.week,
            weekStart: iso(x.weekStart),
            pattern: x.pattern,
            technique: { term: x.term, unit: { axis: x.axis, term: x.term } },
            scenario: { id: x.scenarioId, title: sc ? textIn(sc.title, locale) : x.scenarioId, minutes: sc?.minutes ?? 0 },
            outcome: x.outcome === null ? 'open' : x.outcome.value === 1 ? 'taken_up' : 'not_taken_up',
            due: x.decision.outcome.due,
          };
        });
      const measured = agentOutcomes(past.filter(s => s.outcome !== null).map(recordOf), r => r.outcome?.value ?? null)[0];
      const s = shown;
      const scenario = s ? scenarioOf(s.scenarioId) : undefined;
      return ok({
        data: {
          week: week.week,
          timeZone: week.timeZone,
          weekStart: iso(week.start),
          weekEnd: iso(week.end),
          ...(s
            ? {
                suggestion: {
                  id: s.id,
                  pattern: s.pattern,
                  reason: {
                    code: s.pattern,
                    key: `inst.tdev.advisor.reason.${s.pattern}`,
                    evidence: { size: s.evidence.size, classes: s.evidence.classes },
                  },
                  technique: { term: s.term, unit: { axis: s.axis, term: s.term } },
                  scenario: {
                    id: s.scenarioId,
                    title: scenario ? textIn(scenario.title, locale) : s.scenarioId,
                    minutes: scenario?.minutes ?? 0,
                  },
                  evidenceIds: s.evidenceIds,
                  engineVersion: s.engineVersion,
                  decision: {
                    id: s.decision.id,
                    agent: s.decision.agent.id,
                    version: s.decision.agent.version,
                    rollout: s.decision.rollout,
                    status: s.decision.status,
                    outcome: s.decision.outcome,
                  },
                  createdAt: iso(s.createdAt),
                },
              }
            : { none: 'no_pattern' }),
          history,
          advisor: {
            agent: ADVISOR_AGENT,
            version: ADVISOR_VERSION,
            rollout: 'observe_only',
            measured: (measured?.applied.n ?? 0) + (measured?.observed.n ?? 0),
            followed: past.filter(x => x.outcome?.value === 1).length,
          },
        },
      });
    });
  });
}

const sideView = (s: {
  readonly lessons: number;
  readonly counted: number;
  readonly learners: number;
  readonly n: number;
  readonly rate: number | null;
  readonly range: readonly [number, number] | null;
}): Record<string, unknown> => ({
  lessons: s.lessons,
  counted: s.counted,
  learners: s.learners,
  n: s.n,
  ...(s.rate !== null ? { rate: s.rate } : {}),
  ...(s.range !== null ? { range: s.range } : {}),
});
