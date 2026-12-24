/**
 * The learner's loop operations of phase 1 on a bus (plan tasks LX-DIAG, LX-META, LX-FB, LX-WELL; catalogue
 * src/contracts/operations/catalog/learner.ts LEARNER_LOOP_OPERATIONS): what the learner does goes into the learning log
 * (a probe's answer, "what happened?", a prediction, a reflection, the stage, a hint, a self-explanation, a frozen day);
 * what the app concludes is read from the model rebuilt from it (hypotheses, the metacognition profile). Settings the
 * learner changes (quiet mode) go through the settings port, which writes their event.
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { compareDays, daysBetween, isLocalDay, localMoment, parseDay, weekStart, type LocalDay } from '../../../kernel/day.ts';
import { err, ok, type AsyncResult, type Result } from '../../../kernel/result.ts';
import type { EventDataMap, LearningEvent } from '../domain/events/types.ts';
import {
  buildLayers,
  EMPTY_CONTENT,
  failedItems,
  HINT_LEVELS,
  hypothesesOf,
  interventionOf,
  metacogProfile,
  metacogTimeline,
  microLessonsFor,
  mergeContent,
  nextHint,
  observe,
  progressOf,
  masteryOf,
  DEFAULT_MASTERY_RULES,
  remediationFor,
  withAccountStage,
  type ContentIndex,
  type Hypothesis,
  type LearnerLayers,
} from '../domain/learner/index.ts';
import { familyOf, subtypeOf } from '../../../contracts/errors/index.ts';
import type { LearnerOperationsDeps } from './learner-operations.ts';

/** The settings the loop reads and the learner may change (the settings service, resolved for the learner in use). */
export interface LearnerSettings {
  get(key: string): AsyncResult<unknown>;
  /** set at the learner's own level; the event it wrote */
  set(key: string, value: unknown): AsyncResult<{ readonly event: string }>;
}

export interface LearnerLoopDeps extends LearnerOperationsDeps {
  readonly settings?: LearnerSettings;
  /** the learner's local day and minutes since midnight (default: the device's local time, never the UTC date) */
  readonly local?: (now: number) => { readonly day: string; readonly minutes: number };
}

type Bus = {
  handle(
    name: string,
    h: (
      input: never,
      ctx: { readonly principal: { readonly id: string; readonly kind: string } },
    ) => AsyncResult<{ readonly data: unknown; readonly events?: readonly string[] }>,
  ): void;
};

const constraint = (message: string, rule: string): NoemaError => new NoemaError('input.constraint', message, { params: { rule } });
/** the Monday of a stored day's week, or null for a malformed one (never counted) */
const mondayOf = (day: unknown): LocalDay | null => (isLocalDay(day) ? weekStart(day) : null);

/** One hypothesis without its internal posterior (shown to a teacher on request only, D §7). */
export const publicHypothesis = (h: Hypothesis): Omit<Hypothesis, 'p'> =>
  Object.fromEntries(Object.entries(h).filter(([k]) => k !== 'p')) as Omit<Hypothesis, 'p'>;

/** The learner reads the observation and the next step first, then the evidence (decision Σ-Β). */
export function explainHypothesis(
  h: Hypothesis,
  content: ContentIndex | undefined,
  evidence: readonly { readonly subject: string; readonly item: string; readonly ok: boolean }[] = [],
) {
  const plan = remediationFor(h, content, { failed: failedItems(evidence, h.subject) });
  const intervention = interventionOf(h);
  const lines = [
    { key: 'ui.hypothesis.observation.' + h.kind, params: {} },
    { key: 'ui.hypothesis.next.' + (h.kind === 'slip' ? 'none' : h.kind), params: {} },
    { key: 'ui.hypothesis.state.' + h.state, params: {} },
    { key: 'ui.hypothesis.evidence', params: { support: h.evidence.length, against: h.against.length } },
    ...(h.relapses > 0 ? [{ key: 'ui.hypothesis.relapses', params: { n: h.relapses } }] : []),
    ...(h.disputed ? [{ key: 'ui.hypothesis.disputed', params: {} }] : []),
  ];
  return {
    hypothesis: publicHypothesis(h),
    next: { intervention, card: plan.card, technique: plan.technique, material: plan.material.map(m => ({ kind: m.kind, ref: m.ref })) },
    explanation: lines,
  };
}

export function handleLearnerLoopOperations(bus: Bus, d: LearnerLoopDeps): void {
  // one subject's packs, or (account-wide) every studied subject's merged
  const content = async (subject: string | undefined, events: readonly LearningEvent[]): AsyncResult<ContentIndex> => {
    if (!d.content) return ok(EMPTY_CONTENT);
    if (subject !== undefined) return d.content(subject);
    const all: Record<string, ContentIndex> = {};
    for (const s of [...new Set(events.map(e => e.subject).filter((x): x is string => x !== undefined))].sort()) {
      const c = await d.content(s);
      if (!c.ok) return c;
      all[s] = c.value;
    }
    return ok(mergeContent(all));
  };
  const setting = async <T>(key: string, fallback: T): Promise<T> => {
    if (!d.settings) return fallback;
    const r = await d.settings.get(key);
    return r.ok && r.value !== undefined && r.value !== null ? (r.value as T) : fallback;
  };
  const layers = async (subject: string | undefined): AsyncResult<{ L: LearnerLayers; c: ContentIndex; events: LearningEvent[] }> => {
    const events = await d.log.events();
    if (!events.ok) return events;
    const c = await content(subject, events.value);
    if (!c.ok) return c;
    const L = buildLayers(events.value, { ...(d.options?.() ?? {}), content: c.value, ...(subject !== undefined ? { subject } : {}) });
    return ok({ L, c: c.value, events: events.value });
  };
  const hypotheses = async (
    subject: string | undefined,
  ): AsyncResult<{ hs: Hypothesis[]; L: LearnerLayers; c: ContentIndex; events: LearningEvent[] }> => {
    const r = await layers(subject);
    if (!r.ok) return r;
    const recheckDays = await setting<readonly number[]>('learning.recheck.days', [1, 7, 21, 35]);
    return ok({ hs: hypothesesOf(r.value.L, r.value.c, { recheckDays }), L: r.value.L, c: r.value.c, events: r.value.events });
  };
  const recorded = (r: Result<{ readonly id: string }>): Result<{ data: { event: string }; events: string[] }> =>
    r.ok ? ok({ data: { event: r.value.id }, events: [r.value.id] }) : r;
  const record = <T extends keyof EventDataMap>(type: T, data: EventDataMap[T], where: { subject?: string; item?: string } = {}) =>
    Promise.resolve(recorded(d.log.record({ type, data, ...where })));

  bus.handle(
    'learn.answer_probe',
    (input: {
      subject: string;
      item: string;
      ok: boolean;
      conf?: 'sure' | 'think' | 'guess';
      option?: number;
      answer?: string;
      ms?: number;
    }) => {
      if (input.option !== undefined && input.answer !== undefined)
        return Promise.resolve(err(constraint('an option or an answer, not both', 'choice')));
      const { subject, item, option, answer, ...rest } = input;
      const choice = option ?? answer;
      // a probe is diagnostic evidence (never a grade): the evidence layer reads `probe`
      return record('answer.given', { ...rest, probe: true, ...(choice !== undefined ? { choice } : {}) }, { subject, item });
    },
  );

  bus.handle(
    'learn.answer_what_happened',
    (input: { subject: string; item: string; cause: EventDataMap['error.cause_reported']['cause']; answer?: string; with?: string }) => {
      const { subject, item, ...data } = input;
      return record('error.cause_reported', data, { subject, item });
    },
  );

  bus.handle('learn.list_hypotheses', async (input: { subject?: string; open?: boolean; state?: Hypothesis['state'] }) => {
    const r = await hypotheses(input.subject);
    if (!r.ok) return r;
    const closed = new Set(['resolved', 'rejected', 'invalidated']);
    const hs = r.value.hs.filter(h => (input.state === undefined || h.state === input.state) && (!input.open || !closed.has(h.state)));
    return ok({ data: { hypotheses: hs.map(publicHypothesis) } });
  });

  bus.handle('learn.explain_hypothesis', async (input: { id: string }) => {
    const subject = /^h:([^|]+)\|/.exec(input.id)?.[1];
    const r = await hypotheses(subject);
    if (!r.ok) return r;
    const h = r.value.hs.find(x => x.id === input.id);
    if (!h) return err(new NoemaError('state.not_found', `no hypothesis ${input.id}`, { params: { id: input.id } }));
    return ok({ data: explainHypothesis(h, r.value.c, r.value.L.evidence) });
  });

  bus.handle('learn.choose_study_method', (input: { method: string; subject?: string }) =>
    record('study_method.chosen', { method: input.method }, input.subject !== undefined ? { subject: input.subject } : {}),
  );

  bus.handle('learn.get_metacog_profile', async (input: { subject?: string }) => {
    const r = await hypotheses(input.subject);
    if (!r.ok) return r;
    const { hs, L } = r.value;
    // the stage is the account's: a subject's profile reads it from the whole log
    const obs = input.subject === undefined ? L.observations : withAccountStage(L.observations, observe(r.value.events));
    const profile = metacogProfile(obs, L.evidence, hs, {
      minStage: await setting('metacog.min_stage', 0),
      minThinkSeconds: await setting('learning.hints.min_think_seconds', 8),
    });
    const families = L.readings.flatMap(x => {
      const top = x.candidates[0];
      const s = top ? subtypeOf(top.subtype) : undefined;
      return s?.family ? [s.family] : top && familyOf(top.subtype) ? [top.subtype] : [];
    });
    const done = new Set(L.observations.filter(o => o.kind === 'reflection').flatMap(o => o.tags ?? []));
    const lessons = microLessonsFor(profile, L.observations, hs, families).filter(l => !done.has(l.lesson));
    return ok({ data: { profile, lessons, timeline: metacogTimeline(L.observations, L.evidence, hs) } });
  });

  bus.handle('learn.get_progress', async (input: { subject?: string }) => {
    const r = await hypotheses(input.subject);
    if (!r.ok) return r;
    const threshold = await setting('learning.mastery.autonomous_threshold', 0.85);
    const { L, hs, c } = r.value;
    const now = d.clock.now();
    // mastery judged now (a long absence asks for a check), with the learner's own rules
    const learnables = masteryOf(L.evidence, d.options?.().rules ?? DEFAULT_MASTERY_RULES, now);
    const p = progressOf(
      {
        evidence: L.evidence,
        learnables,
        hypotheses: hs,
        content: c,
        ...(input.subject !== undefined ? { subject: input.subject } : {}),
      },
      { threshold, now },
    );
    // what is not known yet is left out (no null in the answer)
    const skills = p.skills.map(({ label, ...x }) => (label === null ? x : { ...x, label }));
    const { share, ...held } = p.retention;
    const retention = share === null ? held : { ...held, share };
    return ok({ data: { skills, mistakes: p.mistakes, retention, week: p.week, mastery: p.mastery } });
  });

  bus.handle('learn.record_prediction', (input: { kind: 'score' | 'sure' | 'time'; value: number; of?: string; subject?: string }) => {
    const { subject, ...data } = input;
    return record('prediction.recorded', data, subject !== undefined ? { subject } : {});
  });

  bus.handle(
    'learn.record_reflection',
    (input: { at: 'session_end' | 'chapter_end' | 'week'; subject?: string; mood?: number; energy?: number; tags?: string[] }) => {
      const { subject, ...data } = input;
      return record('reflection.recorded', data as EventDataMap['reflection.recorded'], subject !== undefined ? { subject } : {});
    },
  );

  bus.handle('learn.set_metacog_stage', async (input: { stage: number }) => {
    const r = d.log.record({ type: 'metacog.stage_set', data: { stage: input.stage } });
    if (!r.ok) return r;
    const min = await setting('metacog.min_stage', 0);
    const stage = Math.max(input.stage, min);
    return ok({ data: { event: r.value.id, stage, stageFrom: min > input.stage ? 'minimum' : 'learner' }, events: [r.value.id] });
  });

  bus.handle('learn.request_hint', async (input: { subject: string; item: string; current: number; thinkingMs: number; mode?: string }) => {
    const minThinkSeconds = await setting('learning.hints.min_think_seconds', 8);
    const a = nextHint(input.current, input.thinkingMs, { minThinkSeconds, ...(input.mode !== undefined ? { mode: input.mode } : {}) });
    if (a.level === null) return err(constraint(`no hint now: ${a.refused ?? 'no_more'}`, a.refused ?? 'no_more'));
    const r = d.log.record({ type: 'hint.used', subject: input.subject, item: input.item, data: { level: a.level } });
    if (!r.ok) return r;
    return ok({ data: { event: r.value.id, level: a.level, form: HINT_LEVELS[a.level - 1] }, events: [r.value.id] });
  });

  bus.handle('learn.submit_self_explanation', (input: { subject: string; item: string; choice: string; ok?: boolean }) => {
    const { subject, item, ...data } = input;
    return record('self_explanation.given', data, { subject, item });
  });

  bus.handle('learn.set_quiet_mode', async (input: { on: boolean }) => {
    if (!d.settings)
      return err(new NoemaError('dependency.unavailable', 'no settings on this device', { params: { dependency: 'settings' } }));
    const r = await d.settings.set('wellbeing.quiet_mode', input.on);
    return r.ok ? ok({ data: { event: r.value.event, on: input.on }, events: [r.value.event] }) : r;
  });

  bus.handle('learn.use_streak_freeze', async (input: { day: string }) => {
    if (!(await setting('motivation.streak_freeze', true))) return err(constraint('the streak freeze is off', 'off'));
    const now = d.clock.now();
    const today = parseDay(d.local?.(now).day ?? localMoment(now).day);
    const day = parseDay(input.day);
    if (!today.ok) return today;
    if (!day.ok || compareDays(day.value, today.value) >= 0) return err(constraint('only a past day can be frozen', 'past'));
    if (daysBetween(day.value, today.value) > 7) return err(constraint('only a day of the last 7 can be frozen', 'last_7_days'));
    const events = await d.log.events();
    if (!events.ok) return events;
    // a day the streak already counts: studied (XP or an active day) or frozen before
    if (
      events.value.some(
        e =>
          ((e.type === 'xp.earned' || e.type === 'day.active') && e.day === input.day) ||
          (e.type === 'streak.frozen' && e.data.frozen === input.day),
      )
    )
      return err(constraint('that day already counts', 'studied'));
    const week = weekStart(day.value);
    if (events.value.some(e => e.type === 'streak.frozen' && mondayOf(e.data.frozen) === week))
      return err(constraint('one frozen day a week', 'one_a_week'));
    return record('streak.frozen', { frozen: input.day });
  });
}
