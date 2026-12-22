/**
 * The learning loop on the shell's screens (plan task LX-UI1; docs D §5, §8, §11): on Today, the next step of the
 * session with its reason ("why this"), the person's alternatives and the quiet panel of the learning helpers; on
 * Progress, the learner's skills, open mistakes by kind, what memory still holds, the week, and how they learn (the
 * metacognition stage). Observation and next step first; the evidence one tap away; no probabilities, no scores of the
 * model. The data are the root's (src/composition/ui-root.ts over NoemaCore.learner): these draw them.
 */
import { html, nothing, type TemplateResult } from 'lit';
import { keyed } from 'lit/directives/keyed.js';
import type { MessageParams } from '../../../ports/i18n.ts';
import { ShellElement } from './base.ts';

/** A text of the catalogs and its params, as the operations give it (ui.why.*, ui.decision.*, ui.hypothesis.*). */
export interface Line {
  readonly key: string;
  readonly params?: MessageParams;
}
export interface StepRef {
  readonly kind: string;
  readonly subject?: string;
  readonly target?: string;
}
export interface NextStepModel {
  readonly step: (StepRef & { readonly record?: string }) | null;
  readonly why: Line;
  readonly done: number;
  readonly total: number;
  readonly alternatives: readonly (StepRef & { readonly why: Line })[];
  /** the subject's title, when the step is in one */
  readonly where?: string;
}
export interface NextStepData {
  model(): Promise<NextStepModel | null>;
  /** opens what the step asks for (a review, the Mistakes gym, a subject, the next chapter) */
  open(step: StepRef): void;
  /** the learner takes an alternative: kept on the decision's record when the step has one, then opened */
  choose(record: string | undefined, alt: StepRef): Promise<void>;
  /** the decision behind a step, explained (headline first) */
  explain(record: string): Promise<readonly Line[]>;
  predict(percent: number): Promise<void>;
  reflect(mood: number, tags: readonly string[]): Promise<void>;
  /** how useful a micro-lesson was: closes that lesson (not a reflection on the session, no mood) */
  rateLesson(lesson: string, useful: 'not' | 'some' | 'very'): Promise<void>;
  quiet(): Promise<boolean>;
  setQuiet(on: boolean): Promise<void>;
  /** what the helpers noticed (the open hypotheses), each explained observation first */
  noticed(): Promise<readonly (readonly Line[])[]>;
}

/** The steps the learner answers here, on the card, without leaving Today. */
const PREDICT: ReadonlySet<string> = new Set(['goal', 'prediction', 'ask_prediction']);
const REFLECT: ReadonlySet<string> = new Set(['reflection', 'what_do_you_keep', 'calibration_mirror']);
/** The steps that ask for nothing: a pause, the end. */
const REST: ReadonlySet<string> = new Set(['suggest_break', 'end_session']);
/** The names of the steps the catalogs have (ui.step.<kind>); any other is "study". */
export const STEP_KINDS: readonly string[] = [
  'placement',
  'return_check',
  'goal',
  'prediction',
  'ask_prediction',
  'due_cards',
  'recheck',
  'review_item',
  'retention_overview',
  'remediate',
  'reteach',
  'hyper_correct',
  'change_representation',
  'prereq_detour',
  'easier_success',
  'harder_item',
  'segment',
  'probe',
  'independent_followup',
  'self_explain',
  'micro_lesson',
  'calibration_mirror',
  'suggest_break',
  'streak_freeze_offer',
  'next_chapter',
  'mistakes_gym',
  'reflection',
  'what_do_you_keep',
  'end_session',
];
const KNOWN: ReadonlySet<string> = new Set(STEP_KINDS);

export class NoemaNextStep extends ShellElement {
  static override properties = {
    ...ShellElement.properties,
    data: { attribute: false },
    m: { state: true },
    why: { state: true },
    quietOn: { state: true },
    seen: { state: true },
    busy: { state: true },
  };
  declare data: NextStepData | undefined;
  declare m: NextStepModel | null;
  declare why: readonly Line[] | null;
  declare quietOn: boolean | null;
  declare seen: readonly (readonly Line[])[] | null;
  declare busy: boolean;
  constructor() {
    super();
    this.m = null;
    this.why = null;
    this.quietOn = null;
    this.seen = null;
    this.busy = false;
  }
  override connectedCallback(): void {
    super.connectedCallback();
    void this.reload();
  }
  async reload(): Promise<void> {
    this.m = (await this.data?.model().catch(() => null)) ?? null;
    this.why = null;
  }
  #line(l: Line): string {
    return this.t(l.key, l.params);
  }
  #name(kind: string): string {
    return this.t('ui.step.' + (KNOWN.has(kind) ? kind : 'study'));
  }
  async #run(f: () => Promise<void>): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      await f();
    } finally {
      this.busy = false;
    }
    await this.reload();
  }
  override render(): TemplateResult | typeof nothing {
    const m = this.m,
      d = this.data;
    if (!m || !d) return nothing;
    const s = m.step;
    return html`<section class="ns-panel ns-next" aria-live="polite">
      <div class="row spread">
        <span class="ns-label">${this.t('ui.learn.next')}</span>
        ${m.total ? html`<span title=${this.t('ui.learn.doneOf', { done: m.done, total: m.total })}>${this.pill(`${String(m.done)}/${String(m.total)}`, 2)}</span>` : nothing}
      </div>
      ${
        s
          ? html`<div>
              <h2>${this.#name(s.kind)}</h2>
              ${m.where ? html`<small class="ns-muted">${m.where}</small>` : nothing}
            </div>`
          : nothing
      }
      <p class="ns-muted">
        ${this.#line(m.why)}
        ${
          s?.record
            ? html`<button
                class="linkish"
                aria-expanded=${String(this.why !== null)}
                @click=${async () => {
                  this.why = this.why ? null : await d.explain(s.record ?? '').catch(() => []);
                }}
              >
                ${this.t('ui.learn.whyThis')}
              </button>`
            : nothing
        }
      </p>
      ${
        this.why?.length
          ? html`<ul class="ns-why">
              ${this.why.map(l => html`<li>${this.#line(l)}</li>`)}
            </ul>`
          : nothing
      }
      ${s ? this.#act(s, d) : nothing}
      ${
        m.alternatives.length
          ? html`<div class="row ns-alts">
              <span class="tiny">${this.t('ui.learn.or')}</span>
              ${m.alternatives.map(
                a =>
                  html`<button
                    class="btn ghost"
                    title=${this.#line(a.why)}
                    ?disabled=${this.busy}
                    @click=${() => this.#run(() => d.choose(s?.record, a))}
                  >
                    ${this.#name(a.kind)}
                  </button>`,
              )}
            </div>`
          : nothing
      }
      ${this.#helpers(d)}
    </section>`;
  }
  /** the step's own action: a button that opens it, or its few taps right here */
  #act(s: StepRef, d: NextStepData): TemplateResult | typeof nothing {
    if (REST.has(s.kind)) return nothing;
    if (PREDICT.has(s.kind))
      return html`<div>
        <p>${this.t('ui.learn.predictAsk')}</p>
        ${this.seg<string>(
          this.t('ui.learn.predictAsk'),
          '',
          [30, 50, 70, 90].map(p => [String(p), this.i18n.format.percent(p / 100)] as const),
          k => void this.#run(() => d.predict(Number(k))),
        )}
      </div>`;
    if (REFLECT.has(s.kind))
      return html`<div>
        <p>${this.t('ui.learn.reflectAsk')}</p>
        ${this.seg<string>(
          this.t('ui.learn.reflectAsk'),
          '',
          [
            ['hard', this.t('ui.learn.reflect.hard')],
            ['mixed', this.t('ui.learn.reflect.mixed')],
            ['good', this.t('ui.learn.reflect.good')],
          ],
          k => void this.#run(() => d.reflect(k === 'good' ? 4 : k === 'mixed' ? 3 : 2, ['went_' + k])),
        )}
      </div>`;
    const start = html`<div class="row">
      <button
        class="btn primary"
        @click=${() => {
          d.open(s);
        }}
      >
        ${this.t('ui.learn.start')}
      </button>
    </div>`;
    // a micro-lesson is done when its reflection carries its id: one tap after reading says how useful it was
    if (s.kind === 'micro_lesson' && s.target) {
      const lesson = s.target;
      return html`${start}
        <div>
          <p>${this.t('ui.learn.lessonAsk')}</p>
          ${this.seg<'' | 'not' | 'some' | 'very'>(
            this.t('ui.learn.lessonAsk'),
            '',
            [
              ['not', this.t('ui.learn.lesson.not')],
              ['some', this.t('ui.learn.lesson.some')],
              ['very', this.t('ui.learn.lesson.very')],
            ],
            k => {
              if (k) void this.#run(() => d.rateLesson(lesson, k));
            },
          )}
        </div>`;
    }
    return start;
  }
  /** the learning helpers, quiet: quiet mode and what they noticed, folded away */
  #helpers(d: NextStepData): TemplateResult {
    return html`<details
      class="ns-helpers"
      @toggle=${async (e: Event) => {
        if (!(e.currentTarget as HTMLDetailsElement).open) return;
        this.quietOn = await d.quiet().catch(() => false);
        this.seen = await d.noticed().catch(() => []);
      }}
    >
      <summary class="tiny">${this.t('ui.learn.helpers')}</summary>
      ${
        this.quietOn === null
          ? nothing
          : html`<div class="row spread">
                <span>${this.t('ui.learn.quiet')}</span>
                ${this.seg<'on' | 'off'>(
                  this.t('ui.learn.quiet'),
                  this.quietOn ? 'on' : 'off',
                  [
                    ['off', this.t('ui.learn.off')],
                    ['on', this.t('ui.learn.on')],
                  ],
                  k => {
                    this.quietOn = k === 'on';
                    void d.setQuiet(k === 'on');
                  },
                )}
              </div>
              <p class="tiny ns-muted">${this.t('ui.learn.quietTip')}</p>`
      }
      ${
        this.seen === null
          ? nothing
          : this.seen.length
            ? html`<span class="ns-label">${this.t('ui.learn.noticed')}</span>
                <ul class="ns-why">
                  ${this.seen.map(ls => html`<li>${ls.slice(0, 2).map(l => html`<span>${this.#line(l)} </span>`)}</li>`)}
                </ul>`
            : html`<p class="tiny ns-muted">${this.t('ui.learn.noticedNone')}</p>`
      }
    </details>`;
  }
}

/* ---------------- Progress: skills, mistakes, memory, the week, how I learn ---------------- */

export type SkillStatus = 'mastered' | 'learning' | 'needs_check' | 'not_started';
export interface LearningProgressModel {
  /** per subject: its title and how many of its skills are in each state */
  readonly subjects: readonly { readonly title: string; readonly counts: Readonly<Record<SkillStatus, number>> }[];
  readonly mistakes: readonly { readonly kind: string; readonly open: number }[];
  readonly retention: { readonly learnt: number; readonly held: number };
  readonly week: {
    readonly this: { readonly answers: number; readonly right: number; readonly days: number };
    readonly last: { readonly answers: number; readonly right: number; readonly days: number };
  };
  readonly levelTest: boolean;
  readonly stage: number;
  /** where the stage comes from: the app (auto), the learner, or a teacher's minimum */
  readonly stageFrom: 'auto' | 'learner' | 'minimum';
}
export interface LearningProgressData {
  model(): Promise<LearningProgressModel | null>;
  setStage(stage: number): Promise<void>;
  gym(): void;
}

const STATUSES: readonly SkillStatus[] = ['mastered', 'learning', 'needs_check', 'not_started'];
const MISTAKE_KINDS: ReadonlySet<string> = new Set(['gap', 'misconception', 'interference', 'prerequisite', 'slip']);

export class NoemaLearningProgress extends ShellElement {
  static override properties = {
    ...ShellElement.properties,
    data: { attribute: false },
    m: { state: true },
    tab: { state: true },
    rev: { state: true },
  };
  declare data: LearningProgressData | undefined;
  declare m: LearningProgressModel | null;
  declare tab: 'skills' | 'mistakes' | 'how';
  /** each model read: the stage selector is drawn again from it (never left as a tap made it) */
  declare rev: number;
  constructor() {
    super();
    this.m = null;
    this.tab = 'skills';
    this.rev = 0;
  }
  override connectedCallback(): void {
    super.connectedCallback();
    void this.data
      ?.model()
      .catch(() => null)
      .then(m => {
        this.m = m;
      });
  }
  override render(): TemplateResult | typeof nothing {
    const m = this.m;
    if (!m) return nothing;
    return html`<section class="ns-panel ns-learnprog">
      ${this.seg<'skills' | 'mistakes' | 'how'>(
        this.t('ui.learn.progressTabs'),
        this.tab,
        [
          ['skills', this.t('ui.learn.tab.skills')],
          ['mistakes', this.t('ui.learn.tab.mistakes')],
          ['how', this.t('ui.learn.tab.how')],
        ],
        k => {
          this.tab = k;
        },
      )}
      ${this.tab === 'skills' ? this.#skills(m) : this.tab === 'mistakes' ? this.#mistakes(m) : this.#how(m)}
    </section>`;
  }
  #skills(m: LearningProgressModel): TemplateResult {
    const w = m.week;
    return html`${m.levelTest ? html`<p><b>${this.t('ui.learn.levelTest')}</b></p>` : nothing}
      ${
        m.subjects.length
          ? html`<div class="ns-list">
              ${m.subjects.map(
                s =>
                  html`<div class="ns-item">
                    <span class="t"
                      ><b>${s.title}</b
                      ><small
                        >${STATUSES.filter(k => s.counts[k] > 0)
                          .map(k => this.t('ui.learn.skill.' + k, { n: s.counts[k] }))
                          .join(' · ')}</small
                      ></span
                    >
                  </div>`,
              )}
            </div>`
          : html`<p class="ns-muted">${this.t('ui.learn.skillsNone')}</p>`
      }
      ${m.retention.learnt ? html`<p>${this.t('ui.learn.retention', { held: m.retention.held, learnt: m.retention.learnt })}</p>` : nothing}
      <p class="tiny ns-muted">
        ${this.t('ui.learn.weekThis', { answers: w.this.answers, right: w.this.right, days: w.this.days })}<br />
        ${this.t('ui.learn.weekLast', { answers: w.last.answers, right: w.last.right, days: w.last.days })}
      </p>`;
  }
  #mistakes(m: LearningProgressModel): TemplateResult {
    const open = m.mistakes.filter(x => x.open > 0);
    return html`${
        open.length
          ? html`<ul class="ns-why">
              ${open.map(
                x => html`<li>${this.t('ui.learn.mistake.' + (MISTAKE_KINDS.has(x.kind) ? x.kind : 'other'), { n: x.open })}</li>`,
              )}
            </ul>`
          : html`<p class="ns-muted">${this.t('ui.learn.mistakesNone')}</p>`
      }
      <div class="row">
        <button
          class="btn"
          @click=${() => {
            this.data?.gym();
          }}
        >
          ${this.t('ui.step.mistakes_gym')}
        </button>
      </div>`;
  }
  #how(m: LearningProgressModel): TemplateResult {
    return html`<p>${this.t('ui.learn.stageIntro')}</p>
      ${keyed(
        `${String(this.rev)}:${String(m.stage)}`,
        this.seg<string>(
          this.t('ui.learn.tab.how'),
          String(m.stage),
          [0, 1, 2, 3, 4, 5].map(n => [String(n), this.t('ui.learn.stage.' + String(n))] as const),
          k => {
            void this.data
              ?.setStage(Number(k))
              .catch(() => undefined)
              .then(async () => {
                // the stage in force (a minimum may hold it higher) is what the selector shows
                this.m = (await this.data?.model().catch(() => null)) ?? this.m;
                this.rev++;
              });
          },
        ),
      )}
      <p class="ns-muted">${this.t('ui.learn.stageTip.' + String(m.stage))}</p>
      ${m.stageFrom === 'minimum' ? html`<p class="tiny ns-muted">${this.t('ui.learn.stageMinimum')}</p>` : nothing}`;
  }
}
