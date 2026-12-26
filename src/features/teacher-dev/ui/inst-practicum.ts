/**
 * A virtual practicum (practicum@1, docs/adr/098; UI-6): 12 virtual weeks with three virtual learners.
 *  · #/inst/teaching/training/practicum — the practicums to play (the practice list of one kind, ./inst-practice.ts);
 *  · #/inst/teaching/training/practicum/<simulationId> — a run: the week planner while it runs, the end of the
 *    practicum (its debrief) once the twelve weeks are over;
 *  · #/inst/teaching/training/practicum/<simulationId>/<learnerId> — a learner's file (./inst-practicum-file.ts).
 *
 * The week planner, the owner's choice "B · One learner per tab" with C ("Grid of learners and weeks") as a view of the
 * same planner: the 12-week strip, what arrived this week (the retention checks of a unit two weeks old, the answers to
 * the check-in questions, what one could see), and per learner the week's plan — what they work on, the kind of feedback
 * and a check-in question — with what it costs of their usual minutes. Finish the week sends the plans as one action
 * (tdev.act, `ne1-rc0-xo0`); after week 12 the run is closed (tdev.complete_episode) and the end shows: each learner's
 * hidden side, what was found and used, their units' recall, and the run's criteria in words (never a number about the
 * teacher). A plan starts as the learner's last one, without the question.
 */
import { html, nothing, type TemplateResult } from 'lit';
import { PRACTICUM_CONTENT, PRACTICUM_FEEDBACK } from '../../../contracts/tdev.ts';
import { InstLoad } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import { btn, muted, row, type SimRun } from './inst-base.ts';
import { TrainingPractice, type Kind } from './inst-practice.ts';
import { levelList, T6Screen, tabsOf, viewSwitch, type CriterionLine } from './inst-t6sim-kit.ts';

/* ── the list ─────────────────────────────────────────────────────────────────────────────────────────────────────── */

export class TrainingPracticum extends TrainingPractice {
  protected override get only(): { readonly kind: Kind; readonly title: string; readonly sub: string } {
    return { kind: 'practicum', title: this.t('inst.tdev.t6sim.prac.title'), sub: this.t('inst.tdev.t6sim.prac.sub') };
  }
}

/* ── the run's view and debrief (src/engines/teaching/practicum.ts) ───────────────────────────────────────────────── */

type ContentName = (typeof PRACTICUM_CONTENT)[keyof typeof PRACTICUM_CONTENT];
type FeedbackName = (typeof PRACTICUM_FEEDBACK)[keyof typeof PRACTICUM_FEEDBACK];
export interface PracPlanOut {
  readonly content: ContentName;
  readonly feedback: FeedbackName;
  readonly question: number;
}
export interface PracWeek {
  readonly week: number;
  readonly plan: PracPlanOut;
  readonly load: number;
  readonly homework: 'done' | 'partly' | 'not_done' | 'none';
  readonly check: { readonly unitWeek: number; readonly result: 'recalled' | 'forgot' } | null;
  readonly answer: { readonly question: number; readonly text: string } | null;
  readonly notes: readonly string[];
}
export interface PracLearner {
  readonly id: string;
  readonly name: string;
  readonly history: string;
  readonly capacity: number;
  readonly unitsLearned: number;
  readonly found: readonly { readonly kind: string; readonly week: number; readonly text: string }[];
  readonly log: readonly PracWeek[];
}
export interface PracView {
  readonly finished: boolean;
  readonly step: number;
  readonly title?: string;
  readonly weeks?: number;
  readonly week?: number | null;
  readonly units?: number;
  readonly learners?: readonly PracLearner[];
  readonly questions?: readonly { readonly number: number; readonly kind: string; readonly text: string }[];
  readonly costs?: { readonly content: Readonly<Record<string, number>>; readonly feedback: Readonly<Record<string, number>> };
}
export interface PracDebrief {
  readonly learners: readonly {
    readonly id: string;
    readonly name: string;
    readonly model: { readonly difficulty: number; readonly pace: 'slow' | 'steady' | 'quick'; readonly shiftWeeks: readonly number[] };
    readonly hidden: readonly {
      readonly kind: string;
      readonly text: string;
      readonly foundAt: number | null;
      readonly used: boolean | null;
    }[];
    readonly units: readonly { readonly unit: number; readonly week: number; readonly recall: number; readonly misconception: boolean }[];
  }[];
  readonly criteria: readonly CriterionLine[];
}

type C = keyof typeof PRACTICUM_CONTENT;
type F = keyof typeof PRACTICUM_FEEDBACK;
interface Plan {
  readonly c: C;
  readonly f: F;
  readonly q: number;
}
const letterOf = <K extends string>(map: Readonly<Record<K, string>>, name: string, fallback: K): K =>
  (Object.keys(map) as K[]).find(k => map[k] === name) ?? fallback;
const planText = (p: Plan): string => `${p.c}${p.c === 'x' ? 'o' : p.f}${String(p.q)}`;
/** the learner's last plan (without its question), or new material with corrective feedback */
const lastPlan = (l: PracLearner): Plan => {
  const w = l.log[l.log.length - 1];
  if (!w) return { c: 'n', f: 'c', q: 0 };
  const c = letterOf<C>(PRACTICUM_CONTENT, w.plan.content, 'n');
  const f = letterOf<F>(PRACTICUM_FEEDBACK, w.plan.feedback, 'c');
  return { c, f: c === 'x' ? 'o' : f === 'o' ? 'c' : f, q: 0 };
};

type T = TrainingPracticumRun['tr'];
/** what arrived in a week for a learner (a check, an answer, what one could see), in words */
export const arrivals = (t: T, l: PracLearner, w: PracWeek): string[] => [
  ...(w.check
    ? [t('inst.tdev.t6sim.prac.check', { week: w.check.unitWeek, result: t('inst.tdev.practicum.note.' + w.check.result) })]
    : []),
  ...(w.answer ? [t('inst.tdev.t6sim.prac.answered', { text: w.answer.text })] : []),
  ...w.notes.filter(n => n !== 'recalled' && n !== 'forgot').map(n => t('inst.tdev.practicum.note.' + n)),
  t('inst.tdev.practicum.homework.' + w.homework),
];
/** a week's plan in words */
export const planWords = (t: T, p: PracPlanOut, questions: PracView['questions']): string =>
  [
    t('inst.tdev.practicum.content.' + p.content),
    ...(p.content !== 'rest' ? [t('inst.tdev.practicum.feedback.' + p.feedback)] : []),
    ...(p.question ? [t('inst.tdev.t6sim.prac.asked', { q: questions?.find(q => q.number === p.question)?.text ?? '' })] : []),
  ].join(' · ');

export class TrainingPracticumRun extends T6Screen {
  #data = new InstLoad(this, async ctx => {
    const sim = await ctx.ops.tdevGetSimulationView({
      tenantId: ctx.tenant.id,
      simulationId: ctx.params['simulationId'] ?? '',
      locale: this.locale,
    });
    this.#sim = null;
    this.#plans = new Map();
    return sim;
  });
  #sim: SimRun | null = null;
  #plans = new Map<string, Plan>();
  #tab = 0;
  /** the grid's first week shown (C), and the past cell opened (learner, week) */
  #from: number | null = null;
  #cell: { readonly learner: string; readonly week: number } | null = null;

  protected override get goneText(): string {
    return this.t('inst.tdev.err.runGone');
  }
  protected override reloadData(): void {
    void this.#data.reload();
  }

  #plan(l: PracLearner): Plan {
    return this.#plans.get(l.id) ?? lastPlan(l);
  }
  #set(l: PracLearner, p: Partial<Plan>): void {
    const was = this.#plan(l);
    const c = p.c ?? was.c;
    let f = p.f ?? was.f;
    if (c === 'x') f = 'o';
    else if (f === 'o') f = 'c';
    this.#plans.set(l.id, { c, f, q: p.q ?? was.q });
    this.requestUpdate();
  }

  async #finish(c: InstContext, sim: SimRun, v: PracView): Promise<void> {
    const choice = (v.learners ?? []).map(l => planText(this.#plan(l))).join('-');
    const next = await this.run(
      'act',
      { id: sim.id, step: sim.actions.length, choice },
      idempotencyKey =>
        c.ops.tdevAct(
          { tenantId: c.tenant.id, simulationId: sim.id, choice, expectedRevision: sim.revision, locale: this.locale },
          { idempotencyKey },
        ),
      () => void this.#finish(c, sim, v),
    );
    if (!next) return;
    this.#sim = next;
    this.#plans = new Map();
    this.#cell = null;
    this.#from = null;
    this.requestUpdate();
    if ((next.view as unknown as PracView).finished) await this.#complete(c, next);
    else void this.updateComplete.then(() => this.querySelector<HTMLElement>('#t6-arr-h')?.focus());
  }

  async #complete(c: InstContext, sim: SimRun): Promise<void> {
    const done = await this.run(
      'complete',
      { id: sim.id },
      idempotencyKey => c.ops.tdevCompleteEpisode({ tenantId: c.tenant.id, simulationId: sim.id, locale: this.locale }, { idempotencyKey }),
      () => void this.#complete(c, sim),
    );
    if (!done) return;
    this.#sim = done;
    this.requestUpdate();
    void this.updateComplete.then(() => this.querySelector<HTMLElement>('#t6-end-h')?.focus());
  }

  async #again(c: InstContext, sim: SimRun): Promise<void> {
    const r = await this.replayRun(c, sim, []);
    if (r) c.go(c.href('training.practicum-run', { simulationId: r.id }));
  }

  #strip(v: PracView): TemplateResult {
    const n = v.weeks ?? 12;
    return html`<ol class="t6-strip" style=${`--n:${String(n)}`} aria-label=${this.t('inst.tdev.t6sim.prac.weeks')}>
      ${Array.from(
        { length: n },
        (_, i) =>
          html`<li
            class=${i < v.step ? 't6-done' : i === v.step ? 't6-now' : ''}
            aria-current=${i === v.step ? 'step' : nothing}
            title=${this.t('inst.tdev.t6sim.prac.weekN', { n: i + 1 })}
          >
            ${i + 1}
          </li>`,
      )}
    </ol>`;
  }

  #arrived(v: PracView): TemplateResult {
    const ls = v.learners ?? [];
    const items = ls.flatMap(l => {
      const w = l.log.find(x => x.week === v.step);
      return w ? [{ l, w }] : [];
    });
    return html`<section aria-labelledby="t6-arr-h">
      <h2 id="t6-arr-h" tabindex="-1">${this.t('inst.tdev.t6sim.prac.arrived')}</h2>
      ${
        items.length
          ? items.map(
              ({ l, w }) =>
                html`<div class="t6-arrived" data-learner=${l.id}>
                  <b>${this.t('inst.tdev.t6sim.prac.weekTo', { n: w.week, name: l.name })}</b>
                  <span>${arrivals(this.tr, l, w).join(' · ')}</span>
                </div>`,
            )
          : muted(this.t('inst.tdev.t6sim.prac.nothingYet'))
      }
    </section>`;
  }

  /** the units learnt in the last two weeks, whose check arrives two weeks after */
  #later(v: PracView): TemplateResult | typeof nothing {
    const items = (v.learners ?? []).flatMap(l =>
      l.log.filter(w => w.week >= v.step - 1 && w.plan.content === 'new').map(w => ({ l, w: w.week })),
    );
    if (!items.length) return nothing;
    return html`<details>
      <summary>${this.t('inst.tdev.t6sim.prac.later', { n: items.length })}</summary>
      <ul class="ia-list">
        ${items.map(
          x =>
            html`<li class="ia-item">
              <b>${this.t('inst.tdev.t6sim.prac.weekTo', { n: x.w + 2, name: x.l.name })}</b
              ><span class="ia-muted">${this.t('inst.tdev.t6sim.prac.unitOf', { n: x.w })}</span>
            </li>`,
        )}
      </ul>
    </details>`;
  }

  /** one learner's plan for the week */
  #planner(c: InstContext, sim: SimRun, v: PracView, l: PracLearner): TemplateResult {
    const p = this.#plan(l);
    const off = !!this.busy;
    const costs = v.costs;
    const load = (costs?.content[p.c] ?? 0) + (costs?.feedback[p.c === 'x' ? 'o' : p.f] ?? 0);
    const seg = (label: string, tip: string, options: readonly [string, string][], cur: string, set: (k: string) => void) =>
      html`<div class="t6-q" role="group" aria-label=${label}>
        <span class="ia-row"><b>${label}</b> ${this.tip(tip)}</span>
        <div class="t6-seg">
          ${options.map(([k, w]) =>
            btn(
              w,
              k === cur ? 'check' : 'plus',
              () => {
                set(k);
              },
              { pressed: k === cur, off, cls: 'it-sm' },
            ),
          )}
        </div>
      </div>`;
    const qid = `t6-q-${l.id}`;
    return html`<div class="t6-plan" data-learner=${l.id}>
      <p class="ia-muted">${l.history}</p>
      <p class="ia-muted">${this.t('inst.tdev.t6sim.prac.usual', { n: l.capacity, units: l.unitsLearned, of: v.units ?? 0 })}</p>
      ${seg(
        this.t('inst.tdev.t6sim.prac.content'),
        this.t('inst.tdev.t6sim.prac.contentTip'),
        (Object.keys(PRACTICUM_CONTENT) as C[]).map(
          k => [k, this.t('inst.tdev.practicum.content.' + PRACTICUM_CONTENT[k])] as [string, string],
        ),
        p.c,
        k => {
          this.#set(l, { c: k as C });
        },
      )}
      ${
        p.c === 'x'
          ? nothing
          : seg(
              this.t('inst.tdev.t6sim.prac.feedback'),
              this.t('inst.tdev.t6sim.prac.feedbackTip'),
              (['e', 'c', 'v'] as const).map(k => [k, this.t('inst.tdev.practicum.feedback.' + PRACTICUM_FEEDBACK[k])] as [string, string]),
              p.f,
              k => {
                this.#set(l, { f: k as F });
              },
            )
      }
      <div class="it-field">
        <span class="ia-row"
          ><label for=${qid}>${this.t('inst.tdev.t6sim.prac.question')}</label>
          ${this.tip(this.t('inst.tdev.t6sim.prac.questionTip'))}</span
        >
        <select
          id=${qid}
          @change=${(e: Event) => {
            this.#set(l, { q: Number((e.target as HTMLSelectElement).value) });
          }}
        >
          <option value="0" ?selected=${p.q === 0}>${this.t('inst.tdev.t6sim.prac.noQuestion')}</option>
          ${(v.questions ?? []).map(q => html`<option value=${q.number} ?selected=${q.number === p.q}>${q.text}</option>`)}
        </select>
      </div>
      <p class=${load > l.capacity ? 't6-load t6-over' : 't6-load ia-muted'}>
        ${this.t(load > l.capacity ? 'inst.tdev.t6sim.prac.loadOver' : 'inst.tdev.t6sim.prac.load', { n: load, of: l.capacity })}
      </p>
      <a href=${c.href('training.practicum-learner', { simulationId: sim.id, learnerId: l.id })}
        >${this.t('inst.tdev.t6sim.prac.openFile', { name: l.name })}</a
      >
    </div>`;
  }

  #tabs(c: InstContext, sim: SimRun, v: PracView): TemplateResult {
    const ls = v.learners ?? [];
    const k = Math.min(this.#tab, Math.max(0, ls.length - 1));
    const l = ls[k];
    return tabsOf(
      this,
      't6-prac',
      this.t('inst.tdev.t6sim.prac.learners'),
      ls.map(x => x.name),
      k,
      i => {
        this.#tab = i;
        this.requestUpdate();
      },
      l ? this.#planner(c, sim, v, l) : html``,
    );
  }

  /** C: rows are the learners, columns four weeks around now; a past cell opens its week, the current one its plan */
  #grid(c: InstContext, sim: SimRun, v: PracView): TemplateResult {
    const ls = v.learners ?? [];
    const now = v.week ?? v.step;
    const n = v.weeks ?? 12;
    const from = Math.min(Math.max(1, this.#from ?? now - 2), Math.max(1, n - 3));
    const weeks = [from, from + 1, from + 2, from + 3];
    const move = (d: number) => {
      this.#from = Math.min(Math.max(1, from + d), Math.max(1, n - 3));
      this.requestUpdate();
    };
    const sel = ls[Math.min(this.#tab, ls.length - 1)];
    const open = this.#cell ? ls.find(l => l.id === this.#cell?.learner)?.log.find(w => w.week === this.#cell?.week) : undefined;
    const openL = this.#cell ? ls.find(l => l.id === this.#cell?.learner) : undefined;
    return html`<div class="ia-row it-split">
        <b>${this.t('inst.tdev.t6sim.prac.weeksRange', { a: from, b: from + 3 })}</b>
        <span class="ia-row"
          >${btn(
            this.t('inst.tdev.t6sim.prac.earlier'),
            'prev',
            () => {
              move(-1);
            },
            { cls: 'it-sm', off: from <= 1 },
          )}
          ${btn(
            this.t('inst.tdev.t6sim.prac.laterWeeks'),
            'forward',
            () => {
              move(1);
            },
            { cls: 'it-sm', off: from >= n - 3 },
          )}</span
        >
      </div>
      <div class="t6-grid" role="group" aria-label=${this.t('inst.tdev.t6sim.prac.grid')}>
        <span></span>
        ${weeks.map(w => html`<span class="t6-h">${this.t('inst.tdev.t6sim.prac.wShort', { n: w })}</span>`)}
        ${ls.map((l, i) => {
          return html`<span class="t6-name">${l.name}</span> ${weeks.map(w => {
              const past = l.log.find(x => x.week === w);
              if (past) {
                const mark = past.check ? (past.check.result === 'recalled' ? '✓' : '✗') : '·';
                const pressed = this.#cell?.learner === l.id && this.#cell.week === w;
                return html`<button
                  type="button"
                  class="t6-cell"
                  aria-pressed=${String(pressed)}
                  @click=${() => {
                    this.#cell = pressed ? null : { learner: l.id, week: w };
                    this.requestUpdate();
                  }}
                >
                  <span>${this.t('inst.tdev.t6sim.prac.short.' + past.plan.content)}</span><b aria-hidden="true">${mark}</b
                  ><span class="t6-sr"
                    >, ${l.name}, ${this.t('inst.tdev.t6sim.prac.weekN', { n: w })}: ${planWords(this.tr, past.plan, v.questions)}</span
                  >
                </button>`;
              }
              if (w === now && !v.finished)
                return html`<button
                  type="button"
                  class="t6-cell"
                  aria-pressed=${String(sel?.id === l.id && !this.#cell)}
                  aria-label=${this.t('inst.tdev.t6sim.prac.planFor', { name: l.name })}
                  @click=${() => {
                    this.#tab = i;
                    this.#cell = null;
                    this.requestUpdate();
                  }}
                >
                  ${this.t('inst.tdev.t6sim.prac.planCell')}
                </button>`;
              return html`<button
                type="button"
                class="t6-cell"
                disabled
                aria-label=${`${l.name}, ${this.t('inst.tdev.t6sim.prac.weekN', { n: w })}`}
              >
                ·
              </button>`;
            })}`;
        })}
      </div>
      <p class="ia-muted">${this.t('inst.tdev.t6sim.prac.gridKey')}</p>
      ${
        open && openL
          ? html`<section class="ia-card" aria-live="polite">
              <b>${this.t('inst.tdev.t6sim.prac.weekTo', { n: open.week, name: openL.name })}</b>
              <span>${planWords(this.tr, open.plan, v.questions)}</span>
              <span class="ia-muted">${arrivals(this.tr, openL, open).join(' · ')}</span>
            </section>`
          : sel
            ? html`<section class="ia-card" aria-labelledby="t6-cel-h">
                <h3 id="t6-cel-h">${this.t('inst.tdev.t6sim.prac.weekTo', { n: now, name: sel.name })}</h3>
                ${this.#planner(c, sim, v, sel)}
              </section>`
            : nothing
      }`;
  }

  #planning(c: InstContext, sim: SimRun, v: PracView): TemplateResult {
    const view = this.viewIn(c, ['B', 'C'] as const, 'B');
    const week = v.week ?? v.step;
    return html`${this.head(v.title ?? this.t('inst.tdev.t6sim.prac.title'))}
      <p class="ia-muted">
        ${this.t('inst.tdev.t6sim.prac.lead', { n: week, of: v.weeks ?? 12, learners: v.learners?.length ?? 0 })}
        ${this.tip(this.t('inst.tdev.t6sim.prac.leadTip'))}
      </p>
      ${this.#strip(v)} ${this.#arrived(v)}
      ${viewSwitch(
        this.tr,
        [
          { id: 'B', label: this.t('inst.tdev.t6sim.prac.view.B') },
          { id: 'C', label: this.t('inst.tdev.t6sim.prac.view.C') },
        ],
        view,
        x => {
          this.pickView(x);
        },
      )}
      ${view === 'C' ? this.#grid(c, sim, v) : this.#tabs(c, sim, v)} ${this.#later(v)}
      ${row(
        btn(this.t('inst.tdev.t6sim.prac.finish', { n: week }), 'forward', () => void this.#finish(c, sim, v), {
          main: true,
          off: !!this.busy,
          cls: 't6-finish',
        }),
      )}
      ${this.failure('act', 'complete')}`;
  }

  #end(c: InstContext, sim: SimRun, v: PracView): TemplateResult {
    const d = sim.debrief as unknown as PracDebrief | undefined;
    const off = !!this.busy;
    return html`${this.head(v.title ?? this.t('inst.tdev.t6sim.prac.title'))}
      <h2 id="t6-end-h" tabindex="-1">${this.t('inst.tdev.t6sim.prac.end')}</h2>
      ${muted(this.t('inst.tdev.t6sim.prac.endSub', { n: v.learners?.length ?? 0 }))}
      <section class="ia-card" aria-labelledby="t6-crit-h">
        <span class="ia-row it-split"
          ><h3 id="t6-crit-h">${this.t('inst.tdev.t6sim.thisRun')}</h3>
          ${this.tip(this.t('inst.tdev.t6sim.levelTip.prac'))}</span
        >
        ${d?.criteria.length ? levelList(this.tr, d.criteria, x => this.tip(x)) : muted(this.t('inst.tdev.t6sim.noCriteria'))}
        <p class="t6-ind">${this.t('inst.tdev.t6sim.notYou')}</p>
      </section>
      <ul class="ia-list">
        ${(d?.learners ?? []).map(
          l =>
            html`<li class="ia-item" data-learner=${l.id}>
              <b>${l.name}</b>
              ${
                l.hidden.length
                  ? l.hidden.map(
                      x =>
                        html`<span
                          >${this.t('inst.tdev.practicum.hidden.' + x.kind)}: ${x.text}
                          <span class="ia-muted"
                            >·
                            ${x.foundAt !== null ? this.t('inst.tdev.t6sim.prac.foundAt', { n: x.foundAt }) : this.t('inst.tdev.t6sim.prac.neverFound')}${
                              x.used === null ? '' : ' · ' + this.t(x.used ? 'inst.tdev.t6sim.prac.used' : 'inst.tdev.t6sim.prac.notUsed')
                            }</span
                          ></span
                        >`,
                    )
                  : html`<span class="ia-muted">${this.t('inst.tdev.t6sim.prac.noHidden')}</span>`
              }
              <span class="ia-muted"
                >${this.t('inst.tdev.t6sim.trait.pace.' + l.model.pace)} ·
                ${this.t('inst.tdev.t6sim.prac.hard.' + (l.model.difficulty >= 6.5 ? 'hard' : l.model.difficulty <= 4 ? 'easy' : 'mid'))} ·
                ${this.t('inst.tdev.t6sim.prac.recallEnd', {
                  n: l.units.filter(u => u.recall >= 5_000).length,
                  of: l.units.length,
                })}</span
              >
              <a href=${c.href('training.practicum-learner', { simulationId: sim.id, learnerId: l.id })}
                >${this.t('inst.tdev.t6sim.prac.openFile', { name: l.name })}</a
              >
            </li>`,
        )}
      </ul>
      <p class="t6-ind">${this.t('inst.tdev.t6sim.prac.ind')}</p>
      ${row(
        btn(this.t('inst.tdev.t6sim.prac.again'), 'regenerate', () => void this.#again(c, sim), { off }),
        btn(this.t('inst.tdev.t6sim.prac.new'), 'play', () => void this.startRun(c, sim.scenarioId, {}, 'training.practicum-run'), { off }),
      )}
      ${this.failure('replay', 'start:' + sim.scenarioId)}`;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    return html`<section class="ia-page ia-training it-practicum">
      ${this.show(
        this.#data,
        read => {
          const sim = this.#sim ?? read;
          const v = sim.view as unknown as PracView;
          if (sim.status === 'completed') return this.#end(c, sim, v);
          if (v.finished)
            return html`${this.head(v.title ?? this.t('inst.tdev.t6sim.prac.title'))} ${this.#strip(v)}
            ${row(btn(this.t('inst.tdev.t6sim.prac.toEnd'), 'check', () => void this.#complete(c, sim), { main: true, off: !!this.busy }))}
            ${this.failure('complete')}`;
          return this.#planning(c, sim, v);
        },
        this.t('inst.tdev.t6sim.prac.title'),
      )}
    </section>`;
  }
}
