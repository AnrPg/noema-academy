/**
 * The base of the training screens (docs/adr/062, 063 §The screens): the area's screen (kit.ts InstScreen) with the
 * training sheet, one way to run a command (kit.ts InstCommand: one idempotency key per action and input, the error in
 * the interface language under the form) and the pieces every training screen shows — the "Only you" pill, buttons,
 * a score as a bar, the locale the server is asked in.
 */
import { html, nothing, type TemplateResult } from 'lit';
import { icon, type IconName } from '../../../ui/kit/icons.ts';
import { adoptInstCss, InstCommand, InstScreen, instTip } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import type { TdevLocale } from '../../../contracts/tdev.ts';
import { TRAINING_CSS } from './inst-css.ts';
import { outOfTen, tdevLocale } from './model.ts';

/** a button: a line icon and its words; `run` absent: it submits its form */
export const btn = (
  label: string,
  ic: IconName,
  run?: () => void,
  o: { readonly main?: boolean; readonly off?: boolean; readonly cls?: string; readonly pressed?: boolean } = {},
): TemplateResult =>
  html`<button
    class=${`ia-btn${o.main ? ' it-main' : ''}${o.cls ? ' ' + o.cls : ''}`}
    type=${run ? 'button' : 'submit'}
    ?disabled=${!!o.off}
    aria-pressed=${o.pressed === undefined ? nothing : String(o.pressed)}
    @click=${run}
  >
    ${icon(ic)}<span>${label}</span>
  </button>`;
/** a link that looks like a button */
export const linkBtn = (label: string, ic: IconName, href: string, main = false): TemplateResult =>
  html`<a class=${main ? 'ia-btn it-main' : 'ia-btn'} href=${href}>${icon(ic)}<span>${label}</span></a>`;
/** a row of buttons (one under the other when they do not fit) */
export const row = (...items: unknown[]): TemplateResult => html`<div class="ia-actions">${items}</div>`;
export const muted = (text: string | TemplateResult): TemplateResult => html`<p class="ia-muted">${text}</p>`;

/** the route of a run by its engine */
export const runScreen = (engine: string): string => (engine === 'diagnosis@1' ? 'training.diagnose' : 'training.sim');

export class TrainScreen extends InstScreen {
  #cmd = new InstCommand(this);
  protected get busy(): string {
    return this.#cmd.busy;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    adoptInstCss(this.ownerDocument, 'inst-training', TRAINING_CSS);
  }

  /** the locale the training operations are asked in */
  protected get locale(): TdevLocale {
    return tdevLocale(this.i18n.locale());
  }

  /** a command named `what` with this input; → its answer, or null when it failed (the failure shows under it) */
  protected run<T>(what: string, input: unknown, fn: (idempotencyKey: string) => Promise<T>): Promise<T | null> {
    return this.#cmd.run(what, input, fn);
  }
  protected failure(...what: readonly string[]): TemplateResult | typeof nothing {
    return this.#cmd.failure(...what);
  }

  /** the heading of a training screen: its title, and the pill that says nobody else sees it */
  protected head(title: string, sub?: string): TemplateResult {
    return html`<div class="ia-head">
        <h1>${title}</h1>
        <span class="ia-pill it-private" title=${this.t('inst.tdev.private.tip')}
          ><span class="ia-ico" aria-hidden="true">${icon('lock')}</span> ${this.t('inst.tdev.private')}</span
        >
      </div>
      ${sub ? muted(sub) : nothing}`;
  }

  /** a score (0 … 10 000) in words, "7.3 of 10" */
  protected score(bp: number): string {
    return this.t('inst.tdev.score', { score: this.i18n.format.number(outOfTen(bp), { maximumFractionDigits: 1 }) });
  }

  /** a score as a bar with its words (the bar is drawn, the words are read) */
  protected bar(bp: number, label: string, tip?: string): TemplateResult {
    return html`<div class="it-bar">
      <span class="ia-row it-split"
        ><b>${label}</b>${tip ? instTip(this.t.bind(this), tip) : nothing}<span class="it-val">${this.score(bp)}</span></span
      >
      <span class="it-meter" aria-hidden="true"
        ><i style=${`width:${String(Math.round(Math.max(0, Math.min(10_000, bp)) / 100))}%`}></i
      ></span>
    </div>`;
  }

  /** starts a run of a scenario and opens it (its screen by engine) */
  protected async startRun(c: InstContext, scenarioId: string, more: { seed?: number; rehearsalId?: string } = {}): Promise<void> {
    const sim = await this.run('start:' + scenarioId, { scenarioId, ...more }, idempotencyKey =>
      c.ops.tdevStartSimulation({ tenantId: c.tenant.id, scenarioId, locale: this.locale, ...more }, { idempotencyKey }),
    );
    if (sim) c.go(c.href(runScreen(sim.engine), { simulationId: sim.id }));
  }
}
