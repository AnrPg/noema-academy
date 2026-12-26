/**
 * A lesson with a virtual class (classroom@1, docs/adr/098; UI-6):
 *  · #/inst/teaching/training/class — the virtual classes to play (the practice list of one kind, ./inst-practice.ts);
 *  · #/inst/teaching/training/class/<simulationId> — a run: playing it while it runs, its debrief once it is over.
 *
 * Playing, the owner's layout "B · Room with a side panel", with the owner's note: the panel goes BELOW the room on
 * every width. The segment, the room as a teacher sees it (tables of four, each learner on or off task, a hand up,
 * talking, the answer they showed after a check; the noise), what the last move did that one can see; below it the panel:
 * your move and whom it is for (tap a learner or a table in the room; "Whole class"), the moves in folds by purpose,
 * Play the segment (tdev.act, the move written `<move>--<seat or table>` when it is aimed), Start again (the same class:
 * the same seed) and the timeline. After the last segment the run is closed (tdev.complete_episode) and the debrief shows.
 *
 * The debrief (./inst-class-debrief.ts), "B · A story in folds" by default, with A (room, then segments) and C (compare
 * with a branch) as views of the same debrief. Nothing here shows a number about the teacher: a criterion of the run is
 * a level in words (./inst-t6sim-kit.ts levelList).
 */
import type { MessageParams } from '../../../ports/i18n.ts';
import { html, nothing, type TemplateResult } from 'lit';
import { TARGET_SEPARATOR, type ClassroomMoveKind } from '../../../contracts/tdev.ts';
import { icon } from '../../../ui/kit/icons.ts';
import { InstLoad } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import { btn, muted, row, type SimRun } from './inst-base.ts';
import { classDebrief, type ClassDebrief } from './inst-class-debrief.ts';
import { TrainingPractice, type Kind } from './inst-practice.ts';
import { seatNo, T6Screen } from './inst-t6sim-kit.ts';
import { TermNames } from './inst-terms.ts';

/* ── the list ─────────────────────────────────────────────────────────────────────────────────────────────────────── */

export class TrainingClass extends TrainingPractice {
  protected override get only(): { readonly kind: Kind; readonly title: string; readonly sub: string } {
    return { kind: 'class', title: this.t('inst.tdev.t6sim.class.title'), sub: this.t('inst.tdev.t6sim.class.sub') };
  }
}

/* ── a run ────────────────────────────────────────────────────────────────────────────────────────────────────────── */

export interface ClassSeat {
  readonly id: string;
  readonly table: string;
  readonly onTask: boolean;
  readonly hand: boolean;
  readonly talking: boolean;
  readonly answer: { readonly kind: 'right' | 'wrong' | 'unsure' | 'blank'; readonly text: string | null } | null;
}
export interface ClassMove {
  readonly id: string;
  readonly kind: ClassroomMoveKind;
  readonly text: string;
  readonly target: 'learner' | 'table' | 'none';
}
export interface ClassView {
  readonly finished: boolean;
  readonly step: number;
  readonly title?: string;
  readonly segments?: number;
  readonly segment?: { readonly index: number; readonly text: string } | null;
  readonly noise?: { readonly level: number; readonly band: 'calm' | 'busy' | 'loud' };
  readonly room?: {
    readonly tables: readonly { readonly id: string; readonly seats: readonly string[] }[];
    readonly seats: readonly ClassSeat[];
  };
  readonly moves?: readonly ClassMove[];
  readonly last?: {
    readonly segment: number;
    readonly move: string;
    readonly target: string | null;
    readonly effects: readonly { readonly code: string; readonly n: number }[];
  } | null;
}

/** the moves by purpose (the panel's folds) */
const GROUPS: readonly (readonly [string, readonly ClassroomMoveKind[]])[] = [
  ['check', ['explain', 'whiteboards', 'cold-call', 'reteach']],
  ['engage', ['think-pair-share', 'groups', 'group-roles', 'tiered', 'individual', 'extension']],
  ['manage', ['proximity', 'nonverbal', 'reprimand', 'reset']],
];

/** a move's short name: its kind's words, or its own text when the menu has two of that kind */
export const moveName = (t: (k: string) => string, moves: readonly Pick<ClassMove, 'id' | 'kind' | 'text'>[], id: string): string => {
  const m = moves.find(x => x.id === id);
  if (!m) return id;
  return moves.filter(x => x.kind === m.kind).length > 1 ? m.text : t('inst.tdev.t6sim.move.' + m.kind);
};
/** whom a move went to, in words: a learner, a table, or nothing (the whole class) */
export const targetWords = (t: (k: string, p?: MessageParams) => string, target: string | null): string =>
  !target
    ? t('inst.tdev.t6sim.class.all')
    : target.startsWith('t')
      ? t('inst.tdev.t6sim.class.table', { n: seatNo(target) })
      : t('inst.tdev.t6sim.class.learner', { n: seatNo(target) });
/** an action's move and target (`cold--s07` → cold, s07) */
export const splitAction = (a: string): { move: string; target: string | null } => {
  const i = a.indexOf(TARGET_SEPARATOR);
  return i < 0 ? { move: a, target: null } : { move: a.slice(0, i), target: a.slice(i + TARGET_SEPARATOR.length) };
};

export class TrainingClassRun extends T6Screen {
  #data = new InstLoad(this, async ctx => {
    const sim = await ctx.ops.tdevGetSimulationView({
      tenantId: ctx.tenant.id,
      simulationId: ctx.params['simulationId'] ?? '',
      locale: this.locale,
    });
    this.#sim = null;
    this.#move = null;
    this.#target = null;
    return sim;
  });
  #sim: SimRun | null = null;
  /** the move picked for the segment, and whom it is for (a seat or a table; null: the whole class) */
  #move: string | null = null;
  #target: string | null = null;
  terms = new TermNames(this);

  protected override get goneText(): string {
    return this.t('inst.tdev.err.runGone');
  }
  protected override reloadData(): void {
    void this.#data.reload();
  }

  /** the run shown: the last command's answer, else the read */
  get current(): SimRun | null {
    return this.#sim ?? this.#data.value ?? null;
  }
  /** shows another run's answer (a debrief's command) */
  show6(sim: SimRun): void {
    this.#sim = sim;
    this.requestUpdate();
  }

  async #play(c: InstContext, sim: SimRun, v: ClassView): Promise<void> {
    const m = v.moves?.find(x => x.id === this.#move);
    if (!m) return;
    const target = this.#aim(v, m);
    if (m.target !== 'none' && !target) return;
    const choice = m.target === 'none' ? m.id : `${m.id}${TARGET_SEPARATOR}${target ?? ''}`;
    const next = await this.run(
      'act',
      { id: sim.id, step: sim.actions.length, choice },
      idempotencyKey =>
        c.ops.tdevAct(
          { tenantId: c.tenant.id, simulationId: sim.id, choice, expectedRevision: sim.revision, locale: this.locale },
          { idempotencyKey },
        ),
      () => void this.#play(c, sim, v),
    );
    if (!next) return;
    this.#sim = next;
    this.#move = null;
    this.#target = null;
    this.requestUpdate();
    if ((next.view as unknown as ClassView).finished) await this.#complete(c, next);
    else void this.updateComplete.then(() => this.querySelector<HTMLElement>('#t6-seg-h')?.focus());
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
    void this.updateComplete.then(() => this.querySelector<HTMLElement>('#t6-deb-h')?.focus());
  }

  /** a new run of the same class from the start, or from segment `from` with your moves before it */
  async again(c: InstContext, sim: SimRun, from = 0): Promise<void> {
    const r = await this.replayRun(c, sim, sim.actions.slice(0, from));
    if (r) c.go(c.href('training.class-run', { simulationId: r.id }));
  }
  /** the failure of a command, for the debrief */
  failed(...what: string[]): TemplateResult | typeof nothing {
    return this.failure(...what);
  }
  /** a command of the debrief (a branch), with its failure under `what` */
  branch(c: InstContext, sim: SimRun, moves: readonly string[]): Promise<SimRun | null> {
    return this.replayRun(c, sim, moves, 'branch', true);
  }
  /** the debrief's own choices: the learner revealed, the segment to replay from, the branch's form */
  form6 = { reveal: '', from: 0, seg: 0, move: '', target: '' };
  set6(p: Partial<TrainingClassRun['form6']>): void {
    this.form6 = { ...this.form6, ...p };
    this.requestUpdate();
  }
  #branches = new Map<string, SimRun | 'loading' | 'error'>();
  /** a branch played from this run (the address's `vs`), read once */
  branchRun(c: InstContext, id: string): SimRun | 'loading' | 'error' {
    const had = this.#branches.get(id);
    if (had) return had;
    this.#branches.set(id, 'loading');
    c.ops.tdevGetSimulationView({ tenantId: c.tenant.id, simulationId: id, locale: this.locale }).then(
      r => {
        this.#branches.set(id, r);
        this.requestUpdate();
      },
      () => {
        this.#branches.set(id, 'error');
        this.requestUpdate();
      },
    );
    return 'loading';
  }
  head6(title: string, sub?: string): TemplateResult {
    return this.head(title, sub);
  }
  get isBusy(): boolean {
    return !!this.busy;
  }
  tipOf(text: string): TemplateResult {
    return this.tip(text);
  }
  viewOf6<V extends string>(c: InstContext, views: readonly V[], fallback: V): V {
    return this.viewIn(c, views, fallback);
  }
  pick6(v: string): void {
    this.pickView(v);
  }

  /** whom the move picked is for: the seat or table tapped, a seat's table for a move on a table */
  #aim(v: ClassView, m: ClassMove): string | null {
    const t = this.#target;
    if (!t || m.target === 'none') return null;
    if (m.target === 'learner') return t.startsWith('s') ? t : null;
    return t.startsWith('t') ? t : (v.room?.seats.find(s => s.id === t)?.table ?? null);
  }

  #tap(id: string): void {
    this.#target = this.#target === id ? null : id;
    this.requestUpdate();
  }

  /** the room as a teacher sees it; `tap`: tapping a seat or a table aims the move */
  #room(v: ClassView): TemplateResult {
    const seats = new Map((v.room?.seats ?? []).map(s => [s.id, s]));
    const aimed = this.#target;
    const aimedTable = aimed?.startsWith('t') ? aimed : null;
    return html`<div class="t6-room" role="group" aria-label=${this.t('inst.tdev.t6sim.class.room')}>
      <div class="t6-board" aria-hidden="true">${this.t('inst.tdev.t6sim.class.board')}</div>
      ${(v.room?.tables ?? []).map(
        tb =>
          html`<div class=${tb.id === aimedTable ? 't6-table t6-on' : 't6-table'} data-table=${tb.id}>
            <button
              type="button"
              class="t6-tlab"
              aria-pressed=${String(tb.id === aimedTable)}
              @click=${() => {
                this.#tap(tb.id);
              }}
            >
              ${this.t('inst.tdev.t6sim.class.table', { n: seatNo(tb.id) })}
            </button>
            <div class="t6-seats">
              ${tb.seats.map(id => {
                const s = seats.get(id);
                return s
                  ? seatButton(this.t.bind(this), s, aimed === id, () => {
                      this.#tap(id);
                    })
                  : nothing;
              })}
            </div>
          </div>`,
      )}
    </div>`;
  }

  #see(v: ClassView): TemplateResult {
    const seats = v.room?.seats ?? [];
    const on = seats.filter(s => s.onTask).length;
    const hands = seats.filter(s => s.hand).length;
    const talking = seats.filter(s => s.talking).length;
    const shown = seats.flatMap(s => (s.answer && s.answer.kind !== 'blank' ? [s.answer] : []));
    const wrong = new Map<string, number>();
    for (const a of shown) if (a.kind === 'wrong' && a.text) wrong.set(a.text, (wrong.get(a.text) ?? 0) + 1);
    const n = (k: 'right' | 'wrong' | 'unsure') => shown.filter(a => a.kind === k).length;
    const band = v.noise?.band ?? 'calm';
    const level = v.noise?.level ?? 0;
    return html`<section class="ia-card" aria-labelledby="t6-see-h">
      <h2 id="t6-see-h">${this.t('inst.tdev.t6sim.class.see')}</h2>
      <p class="t6-see" aria-live="polite">
        <span>${this.t('inst.tdev.t6sim.class.onTask', { n: on, of: seats.length })}</span>
        <span>${this.t('inst.tdev.t6sim.class.hands', { n: hands })}</span>
        ${talking ? html`<span>${this.t('inst.tdev.t6sim.class.talking', { n: talking })}</span>` : nothing}
        <span
          >${this.t('inst.tdev.t6sim.class.noise', { band: this.t('inst.tdev.classroom.noise.' + band) })}
          <span class="t6-noise" aria-hidden="true"
            >${[1, 2, 3, 4, 5].map(i => html`<i class=${level / 20 >= i - 0.5 ? 't6-lit' : ''} style=${`height:${String(4 + i * 2.4)}px`}></i>`)}</span
          ></span
        >
      </p>
      ${
        shown.length
          ? html`<p class="ia-muted">
              ${this.t('inst.tdev.t6sim.class.answers', { right: n('right'), wrong: n('wrong'), unsure: n('unsure') })}
              ${[...wrong].map(([text, k]) => html`<br />“${text}” · ${this.t('inst.tdev.t6sim.class.times', { n: k })}`)}
            </p>`
          : nothing
      }
      ${
        v.last?.effects.length
          ? html`<ul class="t6-plain">
              ${v.last.effects.map(e => html`<li>${this.t('inst.tdev.classroom.effect.' + e.code, { n: e.n })}</li>`)}
            </ul>`
          : nothing
      }
    </section>`;
  }

  #panel(c: InstContext, sim: SimRun, v: ClassView): TemplateResult {
    const off = !!this.busy;
    const moves = v.moves ?? [];
    const m = moves.find(x => x.id === this.#move);
    const aim = m ? this.#aim(v, m) : null;
    const needs = m && m.target !== 'none' && !aim ? m.target : null;
    const forWhom =
      m && m.target !== 'none'
        ? targetWords(this.t.bind(this), aim)
        : this.#target && !m
          ? targetWords(this.t.bind(this), this.#target)
          : targetWords(this.t.bind(this), null);
    const segNo = (v.segment?.index ?? v.step) + 1;
    const groups = GROUPS.map(([g, kinds]) => [g, moves.filter(x => kinds.includes(x.kind))] as const).filter(([, l]) => l.length);
    return html`<section class="ia-card t6-panel-card" aria-labelledby="t6-move-h">
      <div class="ia-row it-split">
        <h2 id="t6-move-h">${this.t('inst.tdev.t6sim.class.yourMove')}</h2>
        <span class="ia-row"
          ><span class="ia-muted">${this.t('inst.tdev.t6sim.class.for', { whom: forWhom })}</span> ${btn(
            this.t('inst.tdev.t6sim.class.wholeClass'),
            'people',
            () => {
              this.#tap(this.#target ?? '');
            },
            {
              cls: 'it-sm',
              off: !this.#target,
            },
          )}</span
        >
      </div>
      ${groups.map(
        ([g, list], i) =>
          html`<details ?open=${i === 0 || list.some(x => x.id === this.#move)}>
            <summary>${this.t('inst.tdev.t6sim.class.group.' + g)}</summary>
            <div class="t6-moves">
              ${list.map(x =>
                btn(
                  moveName(this.t.bind(this), moves, x.id),
                  x.target === 'none' ? 'people' : 'user',
                  () => {
                    this.#move = this.#move === x.id ? null : x.id;
                    this.requestUpdate();
                  },
                  { pressed: x.id === this.#move, off, cls: 't6-move' },
                ),
              )}
            </div>
          </details>`,
      )}
      ${m ? html`<p class="it-quote t6-what">${m.text}</p>` : muted(this.t('inst.tdev.t6sim.class.pick'))}
      ${needs ? html`<p class="ia-muted" role="status">${this.t('inst.tdev.t6sim.class.needs.' + needs)}</p>` : nothing}
      ${row(
        btn(this.t('inst.tdev.t6sim.class.play', { n: segNo }), 'play', () => void this.#play(c, sim, v), {
          main: true,
          off: off || !m || !!needs,
          cls: 't6-play',
        }),
        btn(this.t('inst.tdev.t6sim.class.restart'), 'regenerate', () => void this.again(c, sim), { off }),
      )}
      ${this.failure('act', 'complete', 'replay')}
      <details class="t6-tl">
        <summary>${this.t('inst.tdev.t6sim.class.timeline')}</summary>
        <ol class="t6-timeline">
          ${Array.from({ length: v.segments ?? 0 }, (_, i) => {
            const a = sim.actions[i];
            const p = a ? splitAction(a) : null;
            return html`<li class=${i === v.step ? 't6-now' : ''} aria-current=${i === v.step ? 'step' : nothing}>
              <span class="t6-no">${i + 1}</span>
              <span
                >${
                  p
                    ? `${moveName(this.t.bind(this), moves, p.move)}${p.target ? ' · ' + targetWords(this.t.bind(this), p.target) : ''}`
                    : i === v.step
                      ? (v.segment?.text ?? '')
                      : this.t('inst.tdev.t6sim.class.later')
                }</span
              >
            </li>`;
          })}
        </ol>
      </details>
    </section>`;
  }

  #playing(c: InstContext, sim: SimRun, v: ClassView): TemplateResult {
    const n = v.room?.seats.length ?? 0;
    return html`${this.head(v.title ?? this.t('inst.tdev.t6sim.class.title'))}
      <p class="ia-muted">${this.t('inst.tdev.t6sim.class.lead', { n })} ${this.tip(this.t('inst.tdev.t6sim.class.leadTip'))}</p>
      <ol class="t6-strip" style=${`--n:${String(v.segments ?? 8)}`} aria-label=${this.t('inst.tdev.t6sim.class.timeline')}>
        ${Array.from(
          { length: v.segments ?? 0 },
          (_, i) =>
            html`<li class=${i < v.step ? 't6-done' : i === v.step ? 't6-now' : ''} aria-current=${i === v.step ? 'step' : nothing}>
              ${i + 1}
            </li>`,
        )}
      </ol>
      ${
        v.segment
          ? html`<h2 id="t6-seg-h" tabindex="-1">
                ${this.t('inst.tdev.t6sim.class.segment', { n: v.segment.index + 1, of: v.segments ?? 0 })}
              </h2>
              <p class="it-quote">${v.segment.text}</p>`
          : nothing
      }
      ${this.#room(v)} ${legend(this.t.bind(this))} ${this.#see(v)}
      ${
        v.finished
          ? html`${muted(this.t('inst.tdev.t6sim.class.over'))}
            ${row(btn(this.t('inst.tdev.t6sim.class.toDebrief'), 'check', () => void this.#complete(c, sim), { main: true, off: !!this.busy }))}
            ${this.failure('complete')}`
          : this.#panel(c, sim, v)
      }`;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    return html`<section class="ia-page ia-training it-class">
      ${this.show(
        this.#data,
        read => {
          const sim = this.#sim ?? read;
          const v = sim.view as unknown as ClassView;
          if (sim.status === 'completed' && sim.debrief) {
            const d = sim.debrief as unknown as ClassDebrief;
            this.terms.load(
              c,
              [...d.segments.flatMap(s => [...s.move.terms, ...s.effects.flatMap(e => e.terms)]), ...d.exitTicket.terms],
              this.locale,
            );
            return classDebrief(this, c, sim, v, d);
          }
          return this.#playing(c, sim, v);
        },
        this.t('inst.tdev.t6sim.class.title'),
      )}
    </section>`;
  }
}

/** a learner's seat: their number, on or off task, a hand up, talking, the answer they showed */
export function seatButton(
  t: (k: string, p?: MessageParams) => string,
  s: Pick<ClassSeat, 'id' | 'onTask' | 'hand' | 'talking' | 'answer'>,
  pressed: boolean,
  tap: () => void,
  marked = false,
): TemplateResult {
  const n = seatNo(s.id);
  const parts = [
    s.onTask ? t('inst.tdev.t6sim.class.seat.on') : t('inst.tdev.t6sim.class.seat.off'),
    ...(s.hand ? [t('inst.tdev.t6sim.class.seat.hand')] : []),
    ...(s.talking ? [t('inst.tdev.t6sim.class.seat.talking')] : []),
    ...(s.answer && s.answer.kind !== 'blank' ? [t('inst.tdev.t6sim.class.seat.answer.' + s.answer.kind)] : []),
    ...(marked ? [t('inst.tdev.t6sim.class.seat.marked')] : []),
  ];
  const mark = s.answer?.kind === 'right' ? '✓' : s.answer?.kind === 'wrong' ? '!' : s.answer?.kind === 'unsure' ? '?' : '';
  return html`<button
    type="button"
    class=${`t6-seat${s.onTask ? '' : ' t6-off'}${marked ? ' t6-marked' : ''}`}
    data-seat=${s.id}
    aria-pressed=${String(pressed)}
    aria-label=${`${t('inst.tdev.t6sim.class.learner', { n })}: ${parts.join(', ')}`}
    @click=${tap}
  >
    ${n}${s.hand ? html`<i class="t6-hand" aria-hidden="true">${icon('up')}</i>` : nothing}${
      s.talking ? html`<i class="t6-talk" aria-hidden="true">…</i>` : nothing
    }${mark ? html`<i class=${s.answer?.kind === 'wrong' ? 't6-ans t6-wrong' : 't6-ans'} aria-hidden="true">${mark}</i>` : nothing}
  </button>`;
}

const legend = (t: (k: string) => string): TemplateResult =>
  html`<p class="t6-key">
    <span>${t('inst.tdev.t6sim.class.key.on')}</span><span>${t('inst.tdev.t6sim.class.key.off')}</span
    ><span>${t('inst.tdev.t6sim.class.key.marks')}</span>
  </p>`;
