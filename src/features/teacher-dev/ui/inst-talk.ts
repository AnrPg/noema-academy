/**
 * Difficult conversations (dialogue@1 scenarios with a `partner`, docs/adr/098; UI-6): a parent, a discouraged learner or
 * a colleague. The owner's choice "A · As a chat", with C ("Prepare, talk, map") as a view of the same screens:
 *  · #/inst/teaching/training/talk[?with=parent|learner|colleague] — whom to talk with: A, a row of chips and the chosen
 *    one's situation with Start (or Continue a run not over); C, the three as cards, step 1 of 3;
 *  · #/inst/teaching/training/talk/<simulationId> — the conversation: their lines and yours as bubbles, what follows each
 *    of your lines in words, your choices under the last line (tdev.act); at the end (tdev.complete_episode) the map of
 *    every branch with yours marked, how each would have been taken, the ideas behind them (the catalogue's terms) and
 *    Replay from any turn (a new run of the same seed with your lines before it).
 * The lines so far of a run left and opened again are read with tdev.replay (the view after each action; it changes
 * nothing). Their reactions are described, never scored: no level, tone or number is shown.
 */
import { html, nothing, type TemplateResult } from 'lit';
import { CONVERSATION_PARTNERS, type ConversationPartner } from '../../../contracts/tdev.ts';
import type { TdevGetRehearsalOutput } from '../../../contracts/generated/ops-sdk.ts';
import { icon } from '../../../ui/kit/icons.ts';
import { InstLoad } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import { btn, linkBtn, muted, row, viewSwitch, type SimRun } from './inst-base.ts';
import { T6Screen } from './inst-t6sim-kit.ts';
import { TermNames } from './inst-terms.ts';

type V = 'A' | 'C';
const VIEWS: readonly V[] = ['A', 'C'];
type Card = TdevGetRehearsalOutput['scenarios'][number];

const partnerOf = (q: string | undefined): ConversationPartner | null =>
  q && (CONVERSATION_PARTNERS as readonly string[]).includes(q) ? (q as ConversationPartner) : null;

/** the three steps of view C */
function steps(t: (k: string) => string, at: 0 | 1 | 2): TemplateResult {
  const names = [t('inst.tdev.t6sim.talk.step.prepare'), t('inst.tdev.t6sim.talk.step.talk'), t('inst.tdev.t6sim.talk.step.map')];
  return html`<ol class="t6-steps" aria-label=${t('inst.tdev.t6sim.talk.steps')}>
    ${names.map(
      (n, i) =>
        html`<li class=${i < at ? 't6-done' : ''} aria-current=${i === at ? 'step' : nothing}>
          <b aria-hidden="true">${i < at ? icon('check') : i + 1}</b>${n}
        </li>`,
    )}
  </ol>`;
}

/** the chips of whom to talk with (A): links to the list on that partner */
function chips(t: (k: string) => string, c: InstContext, cards: readonly Card[], current: ConversationPartner | null): TemplateResult {
  return html`<nav class="t6-chips" aria-label=${t('inst.tdev.t6sim.talk.with')}>
    ${cards.map(
      s =>
        html`<a href=${c.href('training.talk', {}, { with: s.partner ?? '' })} aria-current=${s.partner === current ? 'page' : nothing}
          >${t('inst.tdev.t6sim.talk.partner.' + (s.partner ?? ''))}</a
        >`,
    )}
  </nav>`;
}

/* ── whom to talk with ────────────────────────────────────────────────────────────────────────────────────────────── */

export class TrainingTalk extends T6Screen {
  #data = new InstLoad(this, ctx => ctx.ops.tdevGetRehearsal({ tenantId: ctx.tenant.id, locale: this.locale }));

  #start(c: InstContext, d: TdevGetRehearsalOutput, s: Card, big = false): TemplateResult {
    const open = d.unfinished.find(u => u.scenarioId === s.id && !u.rehearsalId);
    return html`${row(
      open
        ? linkBtn(this.t('inst.tdev.continue'), 'forward', c.href('training.talk-run', { simulationId: open.simulationId }), true)
        : nothing,
      btn(
        open ? this.t('inst.tdev.startAgain') : big ? this.t('inst.tdev.t6sim.talk.talkTo') : this.t('inst.tdev.start'),
        'chat',
        () => void this.startRun(c, s.id, {}, 'training.talk-run'),
        { main: !open, off: !!this.busy },
      ),
    )}
    ${this.failure('start:' + s.id)}`;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const view = this.viewIn(c, VIEWS, 'A');
    return html`<section class="ia-page ia-training it-talk">
      ${this.head(this.t('inst.tdev.t6sim.talk.title'), this.t('inst.tdev.t6sim.talk.sub'))}
      ${this.show(this.#data, d => {
        const cards = d.scenarios.filter(s => !!s.partner);
        if (!cards.length) return muted(this.t('inst.tdev.practice.none'));
        const sw = viewSwitch(
          this.tr,
          [
            { id: 'A', label: this.t('inst.tdev.t6sim.talk.view.A') },
            { id: 'C', label: this.t('inst.tdev.t6sim.talk.view.C') },
          ],
          view,
          x => {
            this.pickView(x);
          },
        );
        if (view === 'C')
          return html`${sw} ${steps(this.t.bind(this), 0)} ${muted(this.t('inst.tdev.t6sim.talk.who'))}
            <ul class="t6-who ia-list">
              ${cards.map(
                s =>
                  html`<li class="ia-item" data-scenario=${s.id}>
                    <b>${this.t('inst.tdev.t6sim.talk.partner.' + (s.partner ?? ''))}</b>
                    <span>${s.title}</span>
                    <span class="ia-muted">${s.summary}</span>
                    ${this.#start(c, d, s, true)}
                  </li>`,
              )}
            </ul>
            <p class="t6-ind">${this.t('inst.tdev.t6sim.talk.about')}</p>`;
        const want = partnerOf(c.query['with']);
        const s = cards.find(x => x.partner === want) ?? cards[0];
        if (!s) return muted(this.t('inst.tdev.practice.none'));
        return html`${sw} ${chips(this.t.bind(this), c, cards, s.partner ?? null)}
          <section class="ia-card" data-scenario=${s.id} aria-labelledby="t6-talk-h">
            <h2 id="t6-talk-h">${s.title}</h2>
            <p class="ia-muted">${s.summary}</p>
            <p class="ia-muted">${this.t('inst.tdev.minutes', { n: s.minutes })}</p>
            ${this.#start(c, d, s)}
          </section>
          <p class="t6-ind">${this.t('inst.tdev.t6sim.talk.about')}</p>`;
      })}
    </section>`;
  }
}

/* ── a conversation ───────────────────────────────────────────────────────────────────────────────────────────────── */

interface TalkView {
  readonly finished: boolean;
  readonly step: number;
  readonly title?: string;
  readonly beats?: number;
  readonly situation?: { readonly beat: string; readonly text: string } | null;
  readonly options?: readonly { readonly id: string; readonly text: string }[];
  readonly last?: { readonly beat: string; readonly option: string; readonly text: string; readonly feedback: string } | null;
}
interface TalkDebrief {
  readonly steps: readonly {
    readonly beat: string;
    readonly situation: string;
    readonly chose: { readonly id: string; readonly text: string; readonly feedback: string; readonly terms: readonly string[] } | null;
    readonly options: readonly {
      readonly id: string;
      readonly text: string;
      readonly feedback: string;
      readonly terms: readonly string[];
    }[];
  }[];
  readonly criteria: readonly { readonly id: string; readonly label: string }[];
}
/** a turn of the conversation: their line, yours, and what followed */
interface Turn {
  readonly they: string;
  readonly me: string;
  readonly then: string;
}

export class TrainingTalkRun extends T6Screen {
  #data = new InstLoad(this, async ctx => {
    const tenantId = ctx.tenant.id,
      simulationId = ctx.params['simulationId'] ?? '';
    const [sim, cards] = await Promise.all([
      ctx.ops.tdevGetSimulationView({ tenantId, simulationId, locale: this.locale }),
      ctx.ops.tdevGetRehearsal({ tenantId, locale: this.locale }),
    ]);
    // the lines so far of a run not over (a run left and opened again): the view after each action
    const views =
      sim.status === 'running' && sim.actions.length
        ? ((await ctx.ops.tdevReplay({ tenantId, simulationId, locale: this.locale })).steps as unknown as TalkView[])
        : [sim.view as unknown as TalkView];
    this.#sim = null;
    this.#views = views;
    return { sim, cards: cards.scenarios.filter(s => !!s.partner) };
  });
  #sim: SimRun | null = null;
  /** the view after each action so far (the first before any) */
  #views: TalkView[] = [];
  #terms = new TermNames(this);

  protected override get goneText(): string {
    return this.t('inst.tdev.err.runGone');
  }
  protected override reloadData(): void {
    void this.#data.reload();
  }

  #turns(): Turn[] {
    const out: Turn[] = [];
    for (let k = 0; k + 1 < this.#views.length; k++) {
      const they = this.#views[k]?.situation?.text;
      const last = this.#views[k + 1]?.last;
      if (they && last) out.push({ they, me: last.text, then: last.feedback });
    }
    return out;
  }

  async #say(c: InstContext, sim: SimRun, choice: string): Promise<void> {
    const next = await this.run(
      'act',
      { id: sim.id, step: sim.actions.length, choice },
      idempotencyKey =>
        c.ops.tdevAct(
          { tenantId: c.tenant.id, simulationId: sim.id, choice, expectedRevision: sim.revision, locale: this.locale },
          { idempotencyKey },
        ),
      () => void this.#say(c, sim, choice),
    );
    if (!next) return;
    this.#sim = next;
    this.#views = [...this.#views, next.view as unknown as TalkView];
    this.requestUpdate();
    if ((next.view as unknown as TalkView).finished) await this.#complete(c, next);
    else void this.updateComplete.then(() => this.querySelector<HTMLElement>('.t6-chat .t6-they:last-of-type')?.focus());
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
    void this.updateComplete.then(() => this.querySelector<HTMLElement>('#t6-map-h')?.focus());
  }

  async #replayFrom(c: InstContext, sim: SimRun, turn: number): Promise<void> {
    const r = await this.replayRun(c, sim, sim.actions.slice(0, turn));
    if (r) c.go(c.href('training.talk-run', { simulationId: r.id }));
  }

  #chat(turns: readonly Turn[], now: TalkView | null, who: string): TemplateResult {
    const they = (text: string) => html`<p class="t6-bub t6-they" tabindex="-1"><small>${who}</small>${text}</p>`;
    return html`<div class="t6-chat" role="log" aria-label=${this.t('inst.tdev.t6sim.talk.chat')}>
      ${turns.map(
        x =>
          html`${they(x.they)}
            <p class="t6-bub t6-me"><small>${this.t('inst.tdev.t6sim.talk.you')}</small>${x.me}</p>
            <p class="t6-react">${x.then}</p>`,
      )}
      ${now?.situation ? they(now.situation.text) : nothing}
    </div>`;
  }

  #map(c: InstContext, sim: SimRun, d: TalkDebrief): TemplateResult {
    const off = !!this.busy;
    const terms = d.steps.flatMap(s => s.options.flatMap(o => o.terms));
    this.#terms.load(c, terms, this.locale);
    return html`<section aria-labelledby="t6-map-h">
      <h2 id="t6-map-h" tabindex="-1">${this.t('inst.tdev.t6sim.talk.map')}</h2>
      <ol class="ia-list t6-map">
        ${d.steps.map(
          (s, k) =>
            html`<li class="ia-item" data-turn=${k}>
              <span class="ia-muted">${k + 1}. ${s.situation}</span>
              ${s.options.map(o => {
                const mine = s.chose?.id === o.id;
                return html`<div class=${mine ? 't6-branch t6-mine' : 't6-branch'} data-option=${o.id}>
                  <span>${mine ? html`<span class="ia-pill">${this.t('inst.tdev.sim.yours')}</span> ` : nothing}<b>${o.text}</b></span>
                  <span class="ia-muted">${o.feedback}</span>
                  ${this.#terms.links(c, o.terms)}
                </div>`;
              })}
              ${btn(this.t('inst.tdev.t6sim.replayFrom'), 'regenerate', () => void this.#replayFrom(c, sim, k), { cls: 'it-sm', off })}
            </li>`,
        )}
      </ol>
      <section class="ia-card">
        <b>${this.t('inst.tdev.t6sim.talk.ideas')}</b>
        ${this.#terms.links(c, terms)}
        ${d.criteria.length ? html`<span class="ia-muted">${this.t('inst.tdev.t6sim.talk.practises', { list: this.i18n.format.list(d.criteria.map(x => x.label)) })}</span>` : nothing}
        <p class="t6-ind">${this.t('inst.tdev.t6sim.talk.notScored')}</p>
      </section>
      ${row(btn(this.t('inst.tdev.sim.again'), 'regenerate', () => void this.#replayFrom(c, sim, 0), { off }))} ${this.failure('replay')}
    </section>`;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const view = this.viewIn(c, VIEWS, 'A');
    return html`<section class="ia-page ia-training it-talk-run">
      ${this.show(
        this.#data,
        ({ sim: read, cards }) => {
          const sim = this.#sim ?? read;
          const v = sim.view as unknown as TalkView;
          const card = cards.find(x => x.id === sim.scenarioId);
          const partner = card?.partner ?? null;
          const who = partner ? this.t('inst.tdev.t6sim.talk.partner.' + partner) : (v.title ?? '');
          const done = sim.status === 'completed';
          const d = done ? (sim.debrief as unknown as TalkDebrief | undefined) : undefined;
          const turns = d
            ? d.steps.flatMap(s => (s.chose ? [{ they: s.situation, me: s.chose.text, then: s.chose.feedback }] : []))
            : this.#turns();
          const now = done ? null : (this.#views[this.#views.length - 1] ?? v);
          const off = !!this.busy;
          return html`${this.head(this.t('inst.tdev.t6sim.talk.title'))}
            ${viewSwitch(
              this.tr,
              [
                { id: 'A', label: this.t('inst.tdev.t6sim.talk.view.A') },
                { id: 'C', label: this.t('inst.tdev.t6sim.talk.view.C') },
              ],
              view,
              x => {
                this.pickView(x);
              },
            )}
            ${
              view === 'C'
                ? html`${steps(this.t.bind(this), done || v.finished ? 2 : 1)}
                    <a class="ia-btn it-sm t6-back" href=${c.href('training.talk', {}, { view: 'C' })}
                      >${icon('back')}<span>${this.t('inst.tdev.t6sim.talk.someoneElse')}</span></a
                    >`
                : chips(this.t.bind(this), c, cards, partner)
            }
            <section class="ia-card">
              <b>${v.title ?? card?.title ?? ''}</b>
              ${card ? html`<span class="ia-muted">${card.summary}</span>` : nothing}
            </section>
            ${
              done
                ? nothing
                : html`<p class="ia-muted">
                    ${this.t('inst.tdev.t6sim.talk.turn', { n: Math.min(v.step + 1, v.beats ?? 1), of: v.beats ?? 1 })}
                  </p>`
            }
            ${view === 'C' && done ? nothing : this.#chat(turns, now, who)}
            ${
              !done && now?.situation
                ? html`<div class="it-choices" role="group" aria-label=${this.t('inst.tdev.t6sim.talk.youSay')}>
                    <p class="ia-muted">${this.t('inst.tdev.t6sim.talk.youSay')}</p>
                    ${(now.options ?? []).map(o => btn(o.text, 'chat', () => void this.#say(c, sim, o.id), { off, cls: 'it-choice' }))}
                  </div>`
                : nothing
            }
            ${
              !done && v.finished
                ? row(btn(this.t('inst.tdev.t6sim.talk.toMap'), 'check', () => void this.#complete(c, sim), { main: true, off }))
                : nothing
            }
            ${this.failure('act', 'complete')} ${d ? this.#map(c, sim, d) : nothing}`;
        },
        this.t('inst.tdev.t6sim.talk.title'),
      )}
    </section>`;
  }
}
