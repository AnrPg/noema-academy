/**
 * #/inst/teaching/training/sim/<simulationId> — a short simulation of a classroom moment (dialogue@1, docs/adr/062): a
 * situation, a few teaching moves, what follows; the same seed gives the same class.
 *
 * The owner's layout (phase 3 choices, "C · Choices, then the map"): play once (tdev.act; the run ends by itself with
 * tdev.complete_episode after the last beat); at the end a map shows every branch of each beat met (the debrief's
 * `options`: what each move leads to, the best marked), yours marked, each one replayable — a new run with the same seed
 * that takes your moves up to that beat and then that branch (tdev.start_simulation with the seed, then tdev.act). Each
 * branch folds to its move and marks, with its Replay on the folded line. A criterion the path never measured (every
 * move of its beats alike for it) has no score: it gets no bar and is named once, out of the total.
 */
import { html, nothing, type TemplateResult } from 'lit';
import type { TdevGetSimulationViewOutput } from '../../../contracts/generated/ops-sdk.ts';
import { InstLoad, instTip } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import { btn, linkBtn, muted, row, TrainScreen } from './inst-base.ts';

type Sim = TdevGetSimulationViewOutput;
interface DialogueView {
  readonly finished: boolean;
  readonly step: number;
  readonly title?: string;
  readonly beats?: number;
  readonly situation?: { readonly beat: string; readonly text: string } | null;
  readonly options?: readonly { readonly id: string; readonly text: string }[];
  readonly last?: { readonly text: string; readonly feedback: string } | null;
}
interface Branch {
  readonly id: string;
  readonly text: string;
  readonly feedback: string;
  readonly tone: 'best' | 'good' | 'weak';
}
interface DebriefStep {
  readonly beat: string;
  readonly situation: string;
  readonly chose: { readonly id: string } | null;
  readonly options?: readonly Branch[];
}
interface Debrief {
  readonly steps?: readonly DebriefStep[];
  readonly criteria?: readonly { readonly id: string; readonly label: string }[];
}

export class TrainingSim extends TrainScreen {
  #data = new InstLoad(this, async ctx => {
    const sim = await ctx.ops.tdevGetSimulationView({
      tenantId: ctx.tenant.id,
      simulationId: ctx.params['simulationId'] ?? '',
      locale: this.locale,
    });
    this.#sim = null;
    return sim;
  });
  /** the run as the last command answered it (newer than the read) */
  #sim: Sim | null = null;

  protected override get goneText(): string {
    return this.t('inst.tdev.err.runGone');
  }
  protected override reloadData(): void {
    void this.#data.reload();
  }

  async #act(c: InstContext, sim: Sim, choice: string): Promise<void> {
    const next = await this.run(
      'act',
      { id: sim.id, step: sim.actions.length, choice },
      idempotencyKey =>
        c.ops.tdevAct(
          { tenantId: c.tenant.id, simulationId: sim.id, choice, expectedRevision: sim.revision, locale: this.locale },
          { idempotencyKey },
        ),
      () => void this.#act(c, sim, choice),
    );
    if (!next) return;
    this.#sim = next;
    this.requestUpdate();
    if ((next.view as unknown as DialogueView).finished) await this.#complete(c, next);
    else void this.updateComplete.then(() => this.querySelector<HTMLElement>('.it-situation')?.focus());
  }

  async #complete(c: InstContext, sim: Sim): Promise<void> {
    const done = await this.run(
      'complete',
      { id: sim.id },
      idempotencyKey => c.ops.tdevCompleteEpisode({ tenantId: c.tenant.id, simulationId: sim.id, locale: this.locale }, { idempotencyKey }),
      () => void this.#complete(c, sim),
    );
    if (!done) return;
    this.#sim = done;
    this.requestUpdate();
    void this.updateComplete.then(() => this.querySelector<HTMLElement>('#it-map-h')?.focus());
  }

  /** a new run with the same seed: your moves up to `upTo` beats, then `branch` (none: from the start) */
  async #replay(c: InstContext, sim: Sim, upTo: number, branch: string | null): Promise<void> {
    const steps = ((sim.debrief ?? {}) as Debrief).steps ?? [];
    const moves = [...steps.slice(0, upTo).flatMap(s => (s.chose ? [s.chose.id] : [])), ...(branch ? [branch] : [])];
    const again = await this.run(
      'replay',
      { from: sim.id, moves },
      async idempotencyKey => {
        let run = await c.ops.tdevStartSimulation(
          { tenantId: c.tenant.id, scenarioId: sim.scenarioId, seed: sim.seed, locale: this.locale },
          { idempotencyKey },
        );
        for (const choice of moves)
          run = await c.ops.tdevAct({
            tenantId: c.tenant.id,
            simulationId: run.id,
            choice,
            expectedRevision: run.revision,
            locale: this.locale,
          });
        return run;
      },
      () => void this.#replay(c, sim, upTo, branch),
    );
    if (again) c.go(c.href('training.sim', { simulationId: again.id }));
  }

  #play(c: InstContext, sim: Sim, v: DialogueView): TemplateResult {
    const off = !!this.busy;
    return html`${
      v.last
        ? html`<section class="ia-card it-last" aria-labelledby="it-last-h">
            <h2 id="it-last-h">${this.t('inst.tdev.sim.happened')}</h2>
            ${muted(this.t('inst.tdev.sim.you', { move: v.last.text }))}
            <p>${v.last.feedback}</p>
          </section>`
        : nothing
    }
    ${
      v.situation
        ? html`<p class="it-quote it-situation" tabindex="-1">${v.situation.text}</p>
            <div class="it-choices" role="group" aria-label=${this.t('inst.tdev.sim.choose')}>
              ${(v.options ?? []).map(o => btn(o.text, 'forward', () => void this.#act(c, sim, o.id), { off, cls: 'it-choice' }))}
            </div>`
        : row(btn(this.t('inst.tdev.sim.finish'), 'check', () => void this.#complete(c, sim), { main: true, off }))
    }
    ${this.failure('act', 'complete')}`;
  }

  #map(c: InstContext, sim: Sim): TemplateResult {
    const d = (sim.debrief ?? {}) as Debrief;
    const off = !!this.busy;
    const crit = d.criteria ?? [];
    const unmeasured = sim.result ? crit.filter(k => sim.result?.criteria[k.id] === undefined) : [];
    return html`<section aria-labelledby="it-map-h">
        <h2 id="it-map-h" tabindex="-1">${this.t('inst.tdev.sim.map')}</h2>
        ${sim.result ? this.bar(sim.result.total, this.t('inst.tdev.sim.total')) : nothing}
        ${crit.map(k => (sim.result?.criteria[k.id] !== undefined ? this.bar(Number(sim.result.criteria[k.id]), k.label) : nothing))}
        ${
          // a criterion this path never put to the test has no score and stays out of the total (dialogue@1): no bar
          unmeasured.length
            ? muted(
                html`${this.t('inst.tdev.sim.unmeasured', { criteria: this.i18n.format.list(unmeasured.map(k => k.label)) })}
                ${instTip(this.t.bind(this), this.t('inst.tdev.sim.unmeasuredTip'))}`,
              )
            : nothing
        }
      </section>
      ${(d.steps ?? []).map(
        (s, k) =>
          html`<section class="it-beat" aria-labelledby=${'it-beat-' + String(k)}>
            <h3 id=${'it-beat-' + String(k)}>${this.t('inst.tdev.sim.beat', { n: k + 1 })}</h3>
            <p class="it-quote">${s.situation}</p>
            <ul class="ia-list it-map">
              ${(s.options ?? []).map(o => {
                const mine = s.chose?.id === o.id;
                // compact: each branch folds to its move and its marks (yours open: what followed it), Replay beside it
                return html`<li class=${mine ? 'ia-item it-mine' : 'ia-item'} data-option=${o.id}>
                  <details class="it-branch" ?open=${mine}>
                    <summary>
                      <span class="ia-row it-split"
                        ><b>${o.text}</b
                        ><span class="ia-row"
                          >${mine ? html`<span class="ia-pill">${this.t('inst.tdev.sim.yours')}</span>` : nothing}<span
                            class=${'ia-pill it-tone-' + o.tone}
                            >${this.t('inst.tdev.sim.tone.' + o.tone)}</span
                          ></span
                        ></span
                      >
                    </summary>
                    <p class="ia-muted">${o.feedback}</p>
                  </details>
                  ${
                    // on the folded line, not inside it: each branch is replayable at a glance (review S3-20)
                    mine
                      ? nothing
                      : btn(this.t('inst.tdev.sim.replayThis'), 'regenerate', () => void this.#replay(c, sim, k, o.id), {
                          off,
                          cls: 'it-sm it-replay',
                        })
                  }
                </li>`;
              })}
            </ul>
          </section>`,
      )}
      ${row(
        btn(this.t('inst.tdev.sim.again'), 'regenerate', () => void this.#replay(c, sim, 0, null), { off }),
        sim.rehearsalId
          ? linkBtn(this.t('inst.tdev.sim.toRehearsal'), 'back', c.href('training.rehearsal', { rehearsalId: sim.rehearsalId }))
          : nothing,
      )}
      ${muted(this.t('inst.tdev.sim.seed'))} ${this.failure('replay')}`;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    return html`<section class="ia-page ia-training it-sim">
      ${this.show(
        this.#data,
        read => {
          const sim = this.#sim ?? read;
          const v = sim.view as unknown as DialogueView;
          const title = v.title ?? this.t('inst.tdev.sim.title');
          return html`${this.head(title)}
          ${
            sim.status === 'completed'
              ? this.#map(c, sim)
              : html`<p class="ia-row">
                    <span class="ia-pill"
                      >${this.t('inst.tdev.sim.step', { n: Math.min(v.step + 1, v.beats ?? v.step + 1), of: v.beats ?? v.step + 1 })}</span
                    >
                  </p>
                  ${this.#play(c, sim, v)}`
          }`;
        },
        this.t('inst.tdev.sim.title'),
      )}
    </section>`;
  }
}
