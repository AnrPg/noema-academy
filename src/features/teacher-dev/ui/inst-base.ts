/**
 * The base of the training screens (docs/adr/062, 063 §The screens): the area's screen (kit.ts InstScreen) with the
 * training sheet, one way to run a command (kit.ts InstCommand: one idempotency key per action and input, the error in
 * the interface language under the form) and the pieces every training screen shows — the "Only you" pill, buttons,
 * a score as a bar, the locale the server is asked in.
 *
 * Errors (review S3-09): a screen's data goes through `show(load, ready)` — a bad or stale link (state.not_found, or an
 * id the server refuses as input.invalid) says the run or rehearsal is not there, an outage says so (errorText), and
 * every error state has Try again; a command's failure (`failure(...)`) has Try again too (the action again, or a fresh
 * read after someone else's change). Switched off (org.set_feature tdev, docs/adr/016): org.get_features is read with the
 * screen, and while training is off — or when an operation answers `switched_off` — the screen shows one quiet line
 * instead of its content or an error; nothing of the teacher's training is touched.
 */
import { html, nothing, type TemplateResult } from 'lit';
import { icon, type IconName } from '../../../ui/kit/icons.ts';
import { adoptInstCss, errorText, InstCommand, InstLoad, instLoading, InstScreen, instTip } from '../../../ui/screens/inst/kit.ts';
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

/** the reason an operation of a switched-off feature is refused with (src/features/org/application/features.ts) */
export const isSwitchedOff = (e: unknown): boolean =>
  typeof e === 'object' &&
  e !== null &&
  (e as { code?: unknown }).code === 'auth.forbidden' &&
  ((e as { params?: { reason?: unknown } }).params?.reason ?? '') === 'switched_off';

const codeOf = (e: unknown): string =>
  typeof e === 'object' && e !== null && typeof (e as { code?: unknown }).code === 'string' ? (e as { code: string }).code : '';

/** a link that names nothing there: not found, or an id the server refuses as input (a mistyped or cut address) */
const isGone = (e: unknown): boolean => ['state.not_found', 'input.invalid'].includes(codeOf(e));

export class TrainScreen extends InstScreen {
  #cmd = new InstCommand(this);
  /** the action of each command, to try again from its failure */
  #again = new Map<string, () => void>();
  /** an operation answered switched_off while the screen was open */
  #off = false;
  /** whether training is on in the tenant (org.get_features; unread: as if on, the operations say it otherwise) */
  #features = new InstLoad(this, ctx => ctx.ops.orgGetFeatures({ tenantId: ctx.tenant.id }));
  protected get busy(): string {
    return this.#cmd.busy;
  }

  /** the words of a read of this screen that names nothing there (its id is wrong or gone) */
  protected get goneText(): string {
    return this.t('inst.tdev.err.gone');
  }

  /** reads the screen's data again (a command refused because the run changed meanwhile) */
  protected reloadData(): void {
    // a screen with data of its own reads it again
  }

  /** training switched off in the tenant: by its switch, or by an operation's answer */
  protected get switchedOff(): boolean {
    if (this.#off) return true;
    const f = this.#features.value?.features.find(x => x.feature === 'tdev');
    return f ? !f.enabled : false;
  }

  /** the quiet line of training switched off */
  protected offState(): TemplateResult {
    return html`<div class="ia-state ia-empty it-off" role="status">
      <span class="ia-ico" aria-hidden="true">${icon('lock')}</span>
      <p>${this.t('inst.tdev.off')} ${instTip(this.t.bind(this), this.t('inst.tdev.offTip'))}</p>
    </div>`;
  }

  /**
   * a screen's data: loading, its error (the right words, Try again), switched off (the quiet line), or `ready`; `title`:
   * the heading of a screen whose `ready` draws it, shown above the other states
   */
  protected show<T>(load: InstLoad<T>, ready: (value: T) => TemplateResult, title?: string): TemplateResult {
    const s = load.state;
    if (s.kind === 'ready' && !this.switchedOff) return ready(s.value);
    const state =
      this.switchedOff || (s.kind === 'error' && isSwitchedOff(s.error))
        ? this.offState()
        : s.kind === 'error'
          ? this.errorState(s.error, () => void load.reload())
          : instLoading((k, p) => this.t(k, p));
    return title === undefined ? state : html`${this.head(title)}${state}`;
  }

  /** an error as a state of the screen, with Try again */
  protected errorState(e: unknown, retry: () => void): TemplateResult {
    return html`<div class="ia-state ia-error" role="alert">
      <span class="ia-ico" aria-hidden="true">${icon('alert')}</span>
      <p>${isGone(e) ? this.goneText : errorText(this.i18n, e)}</p>
      <button type="button" class="ia-btn" @click=${retry}>${icon('regenerate')}<span>${this.t('inst.state.retry')}</span></button>
    </div>`;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    adoptInstCss(this.ownerDocument, 'inst-training', TRAINING_CSS);
  }

  /** the locale the training operations are asked in */
  protected get locale(): TdevLocale {
    return tdevLocale(this.i18n.locale());
  }

  /**
   * a command named `what` with this input; → its answer, or null when it failed (the failure shows under it, with Try
   * again running `again`, the action that sent it)
   */
  protected async run<T>(what: string, input: unknown, fn: (idempotencyKey: string) => Promise<T>, again?: () => void): Promise<T | null> {
    if (again) this.#again.set(what, again);
    const r = await this.#cmd.run(what, input, fn);
    if (r === null && isSwitchedOff(this.#cmd.failed?.error)) {
      this.#off = true;
      this.requestUpdate();
    }
    return r;
  }

  /** the failure of one of the commands `what`, with Try again (a fresh read when the run changed meanwhile) */
  protected failure(...what: readonly string[]): TemplateResult | typeof nothing {
    const f = this.#cmd.failed;
    if (!f || (what.length && !what.includes(f.what))) return nothing;
    const stale = codeOf(f.error) === 'state.stale_revision';
    const again = stale
      ? () => {
          this.reloadData();
        }
      : this.#again.get(f.what);
    return html`<div class="it-fail">
      <p class="ia-err" role="alert">${f.text}</p>
      ${again ? btn(this.t('inst.state.retry'), 'regenerate', again, { cls: 'it-sm', off: !!this.busy }) : nothing}
    </div>`;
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
    const sim = await this.run(
      'start:' + scenarioId,
      { scenarioId, ...more },
      idempotencyKey => c.ops.tdevStartSimulation({ tenantId: c.tenant.id, scenarioId, locale: this.locale, ...more }, { idempotencyKey }),
      () => void this.startRun(c, scenarioId, more),
    );
    if (sim) c.go(c.href(runScreen(sim.engine), { simulationId: sim.id }));
  }
}
