/**
 * The learner's operations of phase 1 on a bus (src/contracts/operations/catalog/learner.ts): recording attempts, sessions
 * and moods in the learning log, and reading the learner model rebuilt from it (docs/adr/025, 026). The log stays the
 * source; signals, evidence and the model are derived records with versions (MODEL_VERSIONS), so a rebuild is a pure fold.
 * A distractor's error tag is only a proposal here: a person approves it before the pack changes (decision Σ-Δ).
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { err, ok, type AsyncResult, type Result } from '../../../kernel/result.ts';
import { isFailureSubtype } from '../../../contracts/errors/index.ts';
import type { DecisionRecordStore } from '../../../ports/records.ts';
import type { EventDraft } from '../domain/events/event.ts';
import type { EventDataMap, LearningEvent } from '../domain/events/types.ts';
import {
  buildLayers,
  buildLearnerModel,
  EMPTY_CONTENT,
  exerciseIn,
  mergeContent,
  failureTrace,
  type ContentIndex,
  type LearnerModel,
  type LearnerModelOptions,
} from '../domain/learner/index.ts';

/** The part of the learning log the operations use. */
export interface LearnerLog {
  events(): AsyncResult<LearningEvent[]>;
  record<T extends keyof EventDataMap>(draft: EventDraft<T>): Result<LearningEvent<T>>;
}

/** A proposed error tag of a wrong option, kept in the records store until a person decides. */
export interface DistractorTagProposal {
  readonly id: string;
  readonly at: string;
  readonly account: string;
  readonly agent: { readonly id: string };
  readonly kind: 'distractor_tag';
  readonly subject: string;
  readonly exercise: string;
  readonly option: number;
  readonly failure?: string;
  readonly misconception?: string;
  readonly why?: string;
  readonly status: 'proposed' | 'approved' | 'rejected';
}

export interface LearnerOperationsDeps {
  readonly log: LearnerLog;
  /** the content index of a subject's chapters (exercise tags, learnables); EMPTY_CONTENT when unknown */
  readonly content?: (subject: string) => AsyncResult<ContentIndex>;
  /** the signals switched off and the mastery rules of the learner (the settings) */
  readonly options?: () => Pick<LearnerModelOptions, 'disabled' | 'rules' | 'detectors'>;
  readonly proposals: DecisionRecordStore<DistractorTagProposal>;
  /** the learner's own words of a reflection, kept on the device only (never in the log, which syncs) */
  readonly notes?: { put(eventId: string, note: string): AsyncResult<void> };
  readonly clock: { now(): number };
  readonly newId: () => string;
}

export interface LearnerOperations {
  model(subject?: string): AsyncResult<LearnerModel>;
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

/** Register the operations on a bus; `accountOf` names the account of a principal (the device has one in use). */
export function handleLearnerOperations(bus: Bus, d: LearnerOperationsDeps, accountOf: (principalId: string) => string): LearnerOperations {
  const content = async (subject: string): AsyncResult<ContentIndex> => (d.content ? d.content(subject) : ok(EMPTY_CONTENT));
  /** one subject's index, or (account-wide) the indexes of every subject in the log, each under its subject */
  const contentFor = async (subject: string | undefined, events: readonly LearningEvent[]): AsyncResult<ContentIndex> => {
    if (subject !== undefined) return content(subject);
    if (!d.content) return ok(EMPTY_CONTENT);
    const subjects = [...new Set(events.map(e => e.subject).filter((x): x is string => x !== undefined))].sort();
    const all: Record<string, ContentIndex> = {};
    for (const s of subjects) {
      const c = await content(s);
      if (!c.ok) return c;
      all[s] = c.value;
    }
    return ok(mergeContent(all));
  };
  const withLog = async <T>(subject: string | undefined, f: (events: LearningEvent[], o: LearnerModelOptions) => T): AsyncResult<T> => {
    const events = await d.log.events();
    if (!events.ok) return events;
    const c = await contentFor(subject, events.value);
    if (!c.ok) return c;
    return ok(f(events.value, { ...(d.options?.() ?? {}), content: c.value, ...(subject !== undefined ? { subject } : {}) }));
  };
  const recorded = (r: Result<LearningEvent>): Result<{ data: { event: string }; events: string[] }> =>
    r.ok ? ok({ data: { event: r.value.id }, events: [r.value.id] }) : r;

  bus.handle(
    'learn.record_attempt',
    async (input: {
      subject: string;
      item: string;
      ok: boolean;
      firstTry?: boolean;
      conf?: 'sure' | 'think' | 'guess';
      option?: number;
      answer?: string;
      ms?: number;
      hints?: number;
      changes?: number;
      mode?: NonNullable<EventDataMap['answer.given']['mode']>;
      probe?: boolean;
    }) => {
      if (input.option !== undefined && input.answer !== undefined)
        return Promise.resolve(err(constraint('an option or an answer, not both', 'choice')));
      const { subject, item, option, answer, ...rest } = input;
      const choice = option ?? answer;
      return Promise.resolve(
        recorded(d.log.record({ type: 'answer.given', subject, item, data: { ...rest, ...(choice !== undefined ? { choice } : {}) } })),
      );
    },
  );

  bus.handle(
    'learn.record_session',
    async (input: { subject?: string; mood?: number; energy?: number; tags?: string[]; note?: string }) => {
      // the learner's own words never enter the log (it syncs): they stay on the device, beside the event's id
      const { subject, note, ...rest } = input;
      if (note !== undefined && !d.notes) return err(constraint('no place on this device for the note', 'note'));
      const data = { at: 'session_end', ...rest } as EventDataMap['reflection.recorded'];
      const r = d.log.record({ type: 'reflection.recorded', ...(subject !== undefined ? { subject } : {}), data });
      if (!r.ok) return r;
      if (note !== undefined && d.notes) {
        const kept = await d.notes.put(r.value.id, note);
        if (!kept.ok) return kept;
      }
      return recorded(r);
    },
  );

  bus.handle('learn.record_mood', (input: { mood: number; energy?: number }) =>
    Promise.resolve(recorded(d.log.record({ type: 'reflection.recorded', data: { at: 'mood', ...input } }))),
  );

  bus.handle('learn.get_signals', async (input: { subject?: string }) => {
    const r = await withLog(input.subject, (events, o) => buildLayers(events, o).signals);
    return r.ok ? ok({ data: { signals: r.value } }) : r;
  });

  bus.handle('learn.get_evidence', async (input: { subject?: string; item?: string; learnable?: string }) => {
    const r = await withLog(input.subject, (events, o) =>
      buildLayers(events, o).evidence.filter(
        e => (input.item === undefined || e.item === input.item) && (input.learnable === undefined || e.learnable === input.learnable),
      ),
    );
    return r.ok ? ok({ data: { evidence: r.value } }) : r;
  });

  const model = (subject?: string): AsyncResult<LearnerModel> => withLog(subject, (events, o) => buildLearnerModel(events, o));
  bus.handle('learn.get_learner_model', async (input: { subject?: string }) => {
    const r = await model(input.subject);
    if (!r.ok) return r;
    const { format, versions, through, ...layers } = r.value;
    return ok({ data: { format, versions, through, layers } });
  });

  bus.handle('learn.get_failure_trace', async (input: { subject: string; item: string }) => {
    const r = await withLog(input.subject, (events, o) => failureTrace(events, input.subject, input.item, o));
    if (!r.ok) return r;
    const { subject, item, learnable, steps, state } = r.value;
    return ok({ data: { subject, item, learnable, steps, ...(state ? { state } : {}) } });
  });

  bus.handle('learn.get_misconception_map', async (input: { subject?: string }) => {
    const r = await model(input.subject);
    return r.ok ? ok({ data: { misconceptions: r.value.l3.misconceptions } }) : r;
  });

  bus.handle('learn.rebuild_projection', async (input: { subject?: string }) => {
    // on the device the rebuild is the fold itself (no snapshot of the model is kept yet), so the job is done when it
    // answers; ProjectionRebuilt goes to the outbox of the institution's server from phase 2 (its id is the job's)
    const r = await model(input.subject);
    if (!r.ok) return r;
    const id = `job_${d.newId()}`;
    return ok({ data: { id, state: 'done', through: r.value.through }, events: [id] });
  });

  bus.handle(
    'library.tag_distractor',
    async (input: { subject: string; exercise: string; option: number; failure?: string; misconception?: string; why?: string }, ctx) => {
      if (input.failure === undefined && input.misconception === undefined)
        return err(constraint('a tag names a failure subtype, a misconception or both', 'tag'));
      const failure: string | undefined = input.failure;
      if (failure !== undefined && !isFailureSubtype(input.failure))
        return err(constraint(`${failure} is not a failure subtype of the error ontology`, 'failure'));
      const c = await content(input.subject);
      if (!c.ok) return c;
      const ex = exerciseIn(c.value, input.subject, input.exercise);
      if (!ex)
        return err(
          new NoemaError('state.not_found', `no exercise ${input.exercise} in ${input.subject}`, { params: { id: input.exercise } }),
        );
      if (ex.options === undefined) return err(constraint(`${input.exercise} has no options`, 'options'));
      if (input.option >= ex.options) return err(constraint(`${input.exercise} has ${String(ex.options)} options`, 'option'));
      if (ex.answers?.includes(input.option)) return err(constraint('the option is a right answer', 'right_option'));
      const proposal: DistractorTagProposal = {
        id: `tag_${input.subject}_${input.exercise}_${String(input.option)}`,
        at: new Date(d.clock.now()).toISOString(),
        account: accountOf(ctx.principal.id),
        agent: { id: ctx.principal.kind === 'agent' ? ctx.principal.id : 'person' },
        kind: 'distractor_tag',
        subject: input.subject,
        exercise: input.exercise,
        option: input.option,
        ...(input.failure !== undefined ? { failure: input.failure } : {}),
        ...(input.misconception !== undefined ? { misconception: input.misconception } : {}),
        ...(input.why !== undefined ? { why: input.why } : {}),
        status: 'proposed',
      };
      const kept = await d.proposals.insert(proposal);
      if (!kept.ok) return kept;
      // the kept proposal is the trace of DistractorTagged on the device (its id is the record's)
      return ok({ data: { id: kept.value.id, status: kept.value.status }, events: [kept.value.id] });
    },
  );

  return { model };
}
