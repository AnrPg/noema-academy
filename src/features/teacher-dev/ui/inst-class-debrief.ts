/**
 * The debrief of a lesson with a virtual class (classroom@1's `debrief`, docs/adr/098; UI-6), the owner's choice
 * "B · A story in folds" first, with A and C as views of the same debrief:
 *  · B — the run's four criteria in words; each segment folds open with what you did, what it did (its effects, the share
 *    on task, the noise), why the move helps and the catalogue's terms, and Replay from here (the same class, your moves
 *    before it); the exit ticket; the learners, revealed, at the end;
 *  · A — the room: tap a learner to reveal what was hidden (those with a trait worth knowing marked); the criteria; a table
 *    of the segments (cards on a phone); replay from a segment;
 *  · C — compare with a branch: your run beside a run of the same class that changed one move (the branch is played to
 *    its end and closed, then shown here: the address's `vs`), the criteria of both in words and what changed segment by
 *    segment; a form to play another branch.
 * A criterion is a level in words between the engine's reference plays, never a number (UI-6's rule).
 */
import type { MessageParams } from '../../../ports/i18n.ts';
import { html, nothing, type TemplateResult } from 'lit';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import { btn, muted, row, type SimRun } from './inst-base.ts';
import { moveName, seatButton, splitAction, targetWords, type ClassMove, type ClassView, type TrainingClassRun } from './inst-class.ts';
import { levelList, seatNo, viewSwitch, type CriterionLine } from './inst-t6sim-kit.ts';

export interface ClassLearner {
  readonly seat: string;
  readonly table: string;
  readonly prior: number;
  readonly knowledge: number;
  readonly pace: 'slow' | 'steady' | 'quick';
  readonly attention: 'low' | 'mid' | 'high';
  readonly shy: boolean;
  readonly misconception: { readonly id: string; readonly text: string } | null;
  readonly need: { readonly id: string; readonly kind: string; readonly text: string } | null;
  readonly buddy: string | null;
  readonly turns: number;
  readonly surfacedAt: number | null;
  readonly fixedAt: number | null;
  readonly exit: 'right' | 'wrong';
}
export interface ClassSegment {
  readonly index: number;
  readonly text: string;
  readonly move: {
    readonly id: string;
    readonly kind: string;
    readonly text: string;
    readonly why: string;
    readonly terms: readonly string[];
  };
  readonly target: string | null;
  readonly onTask: number;
  readonly noise: number;
  readonly climate: number;
  readonly effects: readonly { readonly code: string; readonly n: number; readonly terms: readonly string[] }[];
}
export interface ClassDebrief {
  readonly learners: readonly ClassLearner[];
  readonly segments: readonly ClassSegment[];
  readonly exitTicket: {
    readonly right: number;
    readonly wrong: number;
    readonly hiddenUntilExit: number;
    readonly terms: readonly string[];
  };
  readonly criteria: readonly CriterionLine[];
}

type V = 'B' | 'A' | 'C';
const VIEWS: readonly V[] = ['B', 'A', 'C'];
type T = (k: string, p?: MessageParams) => string;

const band = (n: number): string => (n < 30 ? 'calm' : n < 60 ? 'busy' : 'loud');
/** a learner worth knowing about: a hidden idea, a need or shyness */
const marked = (l: ClassLearner): boolean => !!l.misconception || !!l.need || l.shy;

/** what was hidden about a learner, and what the lesson did for them, in words */
export function traits(t: T, l: ClassLearner): string[] {
  const moved = l.knowledge - l.prior;
  return [
    t('inst.tdev.t6sim.trait.pace.' + l.pace),
    t('inst.tdev.t6sim.trait.attention.' + l.attention),
    ...(l.shy ? [t('inst.tdev.t6sim.trait.shy')] : []),
    ...(l.misconception ? [t('inst.tdev.t6sim.trait.holds', { idea: l.misconception.text })] : []),
    ...(l.need ? [l.need.text] : []),
    ...(l.buddy ? [t('inst.tdev.t6sim.trait.chats', { n: seatNo(l.buddy) })] : []),
    t('inst.tdev.t6sim.trait.turns', { n: l.turns }),
    ...(l.surfacedAt !== null ? [t('inst.tdev.t6sim.trait.seen', { n: l.surfacedAt + 1 })] : []),
    ...(l.fixedAt !== null ? [t('inst.tdev.t6sim.trait.fixed', { n: l.fixedAt + 1 })] : []),
    t('inst.tdev.t6sim.trait.moved.' + (moved > 2_000 ? 'lot' : moved > 800 ? 'some' : 'little')),
    t('inst.tdev.t6sim.trait.exit.' + l.exit),
  ];
}

const onTaskOf = (bp: number, n: number): number => Math.round((bp / 10_000) * n);

export function classDebrief(h: TrainingClassRun, c: InstContext, sim: SimRun, v: ClassView, d: ClassDebrief): TemplateResult {
  const t: T = h.tr;
  const view = h.viewOf6(c, VIEWS, 'B');
  const title = v.title ?? t('inst.tdev.t6sim.class.title');
  return html`${h.head6(title)}
    <h2 id="t6-deb-h" tabindex="-1">${t('inst.tdev.t6sim.debrief')}</h2>
    ${viewSwitch(
      t,
      [
        { id: 'B', label: t('inst.tdev.t6sim.class.view.B') },
        { id: 'A', label: t('inst.tdev.t6sim.class.view.A') },
        { id: 'C', label: t('inst.tdev.t6sim.class.view.C') },
      ],
      view,
      x => {
        h.pick6(x);
      },
    )}
    ${view === 'A' ? viewA(h, c, sim, v, d) : view === 'C' ? viewC(h, c, sim, v, d) : viewB(h, c, sim, v, d)}
    ${row(btn(t('inst.tdev.sim.again'), 'regenerate', () => void h.again(c, sim), { off: h.isBusy }))} ${h.failed('replay')}`;
}

function criteriaCard(h: TrainingClassRun, d: ClassDebrief, other?: ClassDebrief): TemplateResult {
  const t: T = h.tr;
  return html`<section class="ia-card" aria-labelledby="t6-crit-h">
    <span class="ia-row it-split"
      ><h2 id="t6-crit-h">${t(other ? 'inst.tdev.t6sim.class.bothRuns' : 'inst.tdev.t6sim.thisRun')}</h2>
      ${h.tipOf(t('inst.tdev.t6sim.levelTip.class'))}</span
    >
    ${d.criteria.length ? levelList(t, d.criteria, x => h.tipOf(x), other?.criteria) : muted(t('inst.tdev.t6sim.noCriteria'))}
    <p class="t6-ind">${t('inst.tdev.t6sim.notYou')}</p>
  </section>`;
}

function exitCard(h: TrainingClassRun, c: InstContext, d: ClassDebrief): TemplateResult {
  const t: T = h.tr;
  const e = d.exitTicket;
  return html`<section class="ia-card" aria-labelledby="t6-exit-h">
    <h2 id="t6-exit-h">${t('inst.tdev.t6sim.class.exit')}</h2>
    <p>${t('inst.tdev.t6sim.class.exitLine', { right: e.right, wrong: e.wrong })}</p>
    ${e.hiddenUntilExit ? html`<p class="ia-muted">${t('inst.tdev.classroom.effect.hidden_until_exit', { n: e.hiddenUntilExit })}</p>` : nothing}
    ${h.terms.links(c, e.terms)}
  </section>`;
}

function segTitle(t: T, moves: readonly ClassMove[], s: ClassSegment): string {
  return `${String(s.index + 1)}. ${moveName(t, moves, s.move.id)}${s.target ? ' · ' + targetWords(t, s.target) : ''}`;
}

function viewB(h: TrainingClassRun, c: InstContext, sim: SimRun, v: ClassView, d: ClassDebrief): TemplateResult {
  const t: T = h.tr;
  const moves = v.moves ?? [];
  const n = d.learners.length;
  return html`${criteriaCard(h, d)}
    <h2>${t('inst.tdev.t6sim.class.story')}</h2>
    ${d.segments.map(
      s =>
        html`<details class="t6-fold" data-segment=${s.index}>
          <summary>${segTitle(t, moves, s)}</summary>
          <p class="it-quote">${s.text}</p>
          <p>
            ${t('inst.tdev.t6sim.class.onTask', { n: onTaskOf(s.onTask, n), of: n })} ·
            ${t('inst.tdev.t6sim.class.noise', { band: t('inst.tdev.classroom.noise.' + band(s.noise)) })}
          </p>
          ${
            s.effects.length
              ? html`<ul class="t6-plain">
                  ${s.effects.map(e => html`<li>${t('inst.tdev.classroom.effect.' + e.code, { n: e.n })}</li>`)}
                </ul>`
              : nothing
          }
          <p class="ia-muted">${s.move.why}</p>
          ${h.terms.links(c, [...s.move.terms, ...s.effects.flatMap(e => e.terms)])}
          ${btn(t('inst.tdev.t6sim.replayFrom'), 'regenerate', () => void h.again(c, sim, s.index), { cls: 'it-sm', off: h.isBusy })}
        </details>`,
    )}
    ${exitCard(h, c, d)}
    <details>
      <summary>${t('inst.tdev.t6sim.class.revealed', { n })}</summary>
      <ul class="ia-list">
        ${d.learners.map(
          l =>
            html`<li class="ia-item" data-learner=${l.seat}>
              <b
                >${t('inst.tdev.t6sim.class.learner', { n: seatNo(l.seat) })} ·
                ${t('inst.tdev.t6sim.class.table', { n: seatNo(l.table) })}</b
              >
              <span class="ia-muted">${traits(t, l).join(' · ')}</span>
            </li>`,
        )}
      </ul>
    </details>`;
}

function viewA(h: TrainingClassRun, c: InstContext, sim: SimRun, v: ClassView, d: ClassDebrief): TemplateResult {
  const t: T = h.tr;
  const moves = v.moves ?? [];
  const n = d.learners.length;
  const tables = [...new Set(d.learners.map(l => l.table))];
  const shown = d.learners.find(l => l.seat === h.form6.reveal);
  const from = h.form6.from;
  return html`<section class="ia-card" aria-labelledby="t6-who-h">
      <h2 id="t6-who-h">${t('inst.tdev.t6sim.class.who')}</h2>
      ${muted(t('inst.tdev.t6sim.class.whoHint'))}
      <div class="t6-room" role="group" aria-label=${t('inst.tdev.t6sim.class.room')}>
        <div class="t6-board" aria-hidden="true">${t('inst.tdev.t6sim.class.board')}</div>
        ${tables.map(
          tb =>
            html`<div class="t6-table">
              <span class="t6-tlab">${t('inst.tdev.t6sim.class.table', { n: seatNo(tb) })}</span>
              <div class="t6-seats">
                ${d.learners
                  .filter(l => l.table === tb)
                  .map(l =>
                    seatButton(
                      t,
                      { id: l.seat, onTask: true, hand: false, talking: false, answer: null },
                      l.seat === h.form6.reveal,
                      () => {
                        h.set6({ reveal: l.seat });
                      },
                      marked(l),
                    ),
                  )}
              </div>
            </div>`,
        )}
      </div>
      <div class="ia-card t6-trait" aria-live="polite">
        ${
          shown
            ? html`<b>${t('inst.tdev.t6sim.class.learner', { n: seatNo(shown.seat) })}</b><span>${traits(t, shown).join(' · ')}</span>`
            : muted(t('inst.tdev.t6sim.class.nobody'))
        }
      </div>
    </section>
    ${criteriaCard(h, d)}
    <h2>${t('inst.tdev.t6sim.class.bySegment')}</h2>
    <table class="it-table t6-segtable">
      <thead>
        <tr>
          <th scope="col">${t('inst.tdev.t6sim.class.col.segment')}</th>
          <th scope="col">${t('inst.tdev.t6sim.class.col.move')}</th>
          <th scope="col">${t('inst.tdev.t6sim.class.col.terms')}</th>
          <th scope="col">${t('inst.tdev.t6sim.class.col.did')}</th>
        </tr>
      </thead>
      <tbody>
        ${d.segments.map(
          s =>
            html`<tr>
              <th scope="row">${String(s.index + 1)}. ${s.text}</th>
              <td data-label=${t('inst.tdev.t6sim.class.col.move')}>
                ${moveName(t, moves, s.move.id)}${s.target ? ' · ' + targetWords(t, s.target) : ''}
              </td>
              <td data-label=${t('inst.tdev.t6sim.class.col.terms')}>${h.terms.links(c, s.move.terms)}</td>
              <td data-label=${t('inst.tdev.t6sim.class.col.did')}>
                ${[
                  t('inst.tdev.t6sim.class.onTask', { n: onTaskOf(s.onTask, n), of: n }),
                  ...s.effects.map(e => t('inst.tdev.classroom.effect.' + e.code, { n: e.n })),
                ].join(' · ')}
              </td>
            </tr>`,
        )}
      </tbody>
    </table>
    ${exitCard(h, c, d)}
    <div class="ia-row t6-replay">
      <label class="it-field"
        >${t('inst.tdev.t6sim.replayFromLabel')}
        <select
          @change=${(e: Event) => {
            h.set6({ from: Number((e.target as HTMLSelectElement).value) });
          }}
        >
          ${d.segments.map(s => html`<option value=${s.index} ?selected=${s.index === from}>${segTitle(t, moves, s)}</option>`)}
        </select></label
      >
      ${btn(t('inst.tdev.t6sim.replayBranch'), 'regenerate', () => void h.again(c, sim, from), { main: true, off: h.isBusy })}
    </div>`;
}

function viewC(h: TrainingClassRun, c: InstContext, sim: SimRun, v: ClassView, d: ClassDebrief): TemplateResult {
  const t: T = h.tr;
  const moves = v.moves ?? [];
  const n = d.learners.length;
  const vs = c.query['vs'];
  const other = vs ? h.branchRun(c, vs) : null;
  const od = other && other !== 'loading' && other !== 'error' ? (other.debrief as unknown as ClassDebrief | undefined) : undefined;
  const ob = other && other !== 'loading' && other !== 'error' ? other : null;
  const diffAt = ob ? sim.actions.findIndex((x, i) => x !== ob.actions[i]) : -1;
  const f = h.form6;
  const m = moves.find(x => x.id === f.move) ?? moves[0];
  const aims = m?.target ?? 'none';
  const seats = d.learners.map(l => l.seat);
  const tables = [...new Set(d.learners.map(l => l.table))];
  const play = async (e: Event) => {
    e.preventDefault();
    if (!m) return;
    const target =
      aims === 'learner'
        ? f.target.startsWith('s')
          ? f.target
          : seats[0]
        : aims === 'table'
          ? f.target.startsWith('t')
            ? f.target
            : tables[0]
          : null;
    const choice = target ? `${m.id}--${target}` : m.id;
    const moves2 = [...sim.actions.slice(0, f.seg), choice, ...sim.actions.slice(f.seg + 1)];
    const b = await h.branch(c, sim, moves2);
    if (b) c.go(c.href('training.class-run', { simulationId: sim.id }, { view: 'C', vs: b.id }));
  };
  const changed = od
    ? d.segments.flatMap(s => {
        const o = od.segments[s.index];
        if (!o) return [];
        const a = onTaskOf(s.onTask, n),
          b = onTaskOf(o.onTask, n);
        return a !== b || band(s.noise) !== band(o.noise) ? [{ s, a, b, o }] : [];
      })
    : [];
  const at = diffAt >= 0 ? diffAt : -1;
  const yours = at >= 0 ? splitAction(sim.actions[at] ?? '') : null;
  const theirs = at >= 0 && ob ? splitAction(ob.actions[at] ?? '') : null;
  return html`${
      other === 'loading'
        ? muted(t('inst.state.loading'))
        : other === 'error'
          ? html`<p class="ia-err" role="alert">${t('inst.tdev.t6sim.class.branchGone')}</p>`
          : nothing
    }
    ${
      od && yours && theirs
        ? html`<section class="ia-card" aria-labelledby="t6-br-h">
            <h2 id="t6-br-h">${t('inst.tdev.t6sim.class.branchAt', { n: at + 1 })}</h2>
            <p class="ia-muted">
              ${t('inst.tdev.t6sim.class.branchMoves', {
                yours: `${moveName(t, moves, yours.move)}${yours.target ? ' · ' + targetWords(t, yours.target) : ''}`,
                branch: `${moveName(t, moves, theirs.move)}${theirs.target ? ' · ' + targetWords(t, theirs.target) : ''}`,
              })}
            </p>
          </section>`
        : od
          ? muted(t('inst.tdev.t6sim.class.branchSame'))
          : nothing
    }
    ${criteriaCard(h, d, od)}
    ${
      od
        ? html`<h2>${t('inst.tdev.t6sim.class.changed')}</h2>
            ${
              changed.length
                ? html`<ul class="ia-list">
                    ${changed.map(
                      x =>
                        html`<li class="ia-item">
                          <b>${String(x.s.index + 1)}. ${x.s.text}</b>
                          <span class="ia-muted"
                            >${t('inst.tdev.t6sim.class.onTaskFromTo', { a: x.a, b: x.b, of: n })} ·
                            ${t('inst.tdev.classroom.noise.' + band(x.s.noise))} →
                            ${t('inst.tdev.classroom.noise.' + band(x.o.noise))}</span
                          >
                        </li>`,
                    )}
                  </ul>`
                : muted(t('inst.tdev.t6sim.class.nothingChanged'))
            }
            <p class="ia-muted">${t('inst.tdev.t6sim.class.exitFromTo', { a: d.exitTicket.right, b: od.exitTicket.right, of: n })}</p>`
        : muted(t('inst.tdev.t6sim.class.noBranch'))
    }
    <p class="t6-ind">${t('inst.tdev.t6sim.class.branchInd')}</p>
    <form class="ia-card t6-branch-form" @submit=${play} aria-labelledby="t6-bf-h">
      <h2 id="t6-bf-h">${t('inst.tdev.t6sim.class.tryBranch')}</h2>
      <label class="it-field"
        >${t('inst.tdev.t6sim.class.col.segment')}
        <select
          name="seg"
          @change=${(e: Event) => {
            h.set6({ seg: Number((e.target as HTMLSelectElement).value) });
          }}
        >
          ${d.segments.map(s => html`<option value=${s.index} ?selected=${s.index === f.seg}>${segTitle(t, moves, s)}</option>`)}
        </select></label
      >
      <label class="it-field"
        >${t('inst.tdev.t6sim.class.col.move')}
        <select
          name="move"
          @change=${(e: Event) => {
            h.set6({ move: (e.target as HTMLSelectElement).value, target: '' });
          }}
        >
          ${moves.map(x => html`<option value=${x.id} ?selected=${x.id === m?.id}>${moveName(t, moves, x.id)}</option>`)}
        </select></label
      >
      ${
        aims !== 'none'
          ? html`<label class="it-field"
              >${t('inst.tdev.t6sim.class.forWhom')}
              <select
                name="target"
                @change=${(e: Event) => {
                  h.set6({ target: (e.target as HTMLSelectElement).value });
                }}
              >
                ${(aims === 'learner' ? seats : tables).map(id => html`<option value=${id} ?selected=${id === f.target}>${targetWords(t, id)}</option>`)}
              </select></label
            >`
          : nothing
      }
      ${row(btn(t('inst.tdev.t6sim.class.playBranch'), 'play', undefined, { main: true, off: h.isBusy }))} ${h.failed('branch')}
    </form>`;
}
