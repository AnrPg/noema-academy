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
 *
 * Views (UI-6, review R1-05): a screen with a second way to show itself draws `viewSwitch` (the one small segmented
 * "View" control of every training screen) and shows `viewIn(c, views, default)`: the view picked on the screen, else the
 * address's `view` (a link may open one), else the owner's choice. Switching changes no address and nothing is kept on
 * the device (no training screen remembers a view).
 */
import { html, nothing, type TemplateResult } from 'lit';
import { icon, type IconName } from '../../../ui/kit/icons.ts';
import { adoptInstCss, errorText, InstCommand, InstLoad, instLoading, InstScreen, instTip } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import type { I18n } from '../../../ports/i18n.ts';
import type { TdevLocale } from '../../../contracts/tdev.ts';
import type { TdevGetSimulationViewOutput } from '../../../contracts/generated/ops-sdk.ts';
import { TRAINING_CSS } from './inst-css.ts';
import { isSwitchedOff, outOfTen, tdevLocale } from './model.ts';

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

/**
 * the route of a run by its engine; a dialogue that is a difficult conversation (its scenario card's `partner`) opens as
 * a conversation (docs/adr/098)
 */
/**
 * The words of a training error: a refused input's rule in training's own words (inst.tdev.problem.<rule>: the
 * observation, group, progress and reflection rules), else errorText's (the app's words for its code).
 */
export function trainingErrorText(i18n: I18n, e: unknown): string {
  const o = typeof e === 'object' && e !== null ? (e as { code?: unknown; params?: unknown }) : {};
  const params = typeof o.params === 'object' && o.params !== null ? (o.params as Record<string, string | number>) : {};
  const key = o.code === 'input.constraint' && typeof params['rule'] === 'string' ? 'inst.tdev.problem.' + params['rule'] : '';
  return key && i18n.has(key) ? i18n.t(key, params) : errorText(i18n, e);
}

/** the view the address asks for (`view`), when it is one of `views`; else `fallback` */
export const viewOf = <V extends string>(c: InstContext, views: readonly V[], fallback: V): V => {
  const q = c.query['view'];
  return q !== undefined && (views as readonly string[]).includes(q) ? (q as V) : fallback;
};

/** the "View" control of a training screen: its label, one button per view, the current one pressed; `pick` shows another */
export const viewSwitch = <V extends string>(
  t: (k: string) => string,
  views: readonly { readonly id: V; readonly label: string }[],
  current: V,
  pick: (v: V) => void,
): TemplateResult =>
  html`<div class="it-views" role="group" aria-label=${t('inst.tdev.view')}>
    <span class="ia-muted" aria-hidden="true">${t('inst.tdev.view')}</span>
    ${views.map(
      v =>
        html`<button
          type="button"
          class="it-view"
          aria-pressed=${String(v.id === current)}
          data-view=${v.id}
          @click=${() => {
            pick(v.id);
          }}
        >
          ${v.label}
        </button>`,
    )}
  </div>`;

export const runScreen = (engine: string, partner?: string | null): string =>
  engine === 'diagnosis@1'
    ? 'training.diagnose'
    : engine === 'classroom@1'
      ? 'training.class-run'
      : engine === 'practicum@1'
        ? 'training.practicum-run'
        : partner
          ? 'training.talk-run'
          : 'training.sim';

/** a run as the screens read it (tdev.get_simulation_view, tdev.act, tdev.start_simulation, tdev.complete_episode) */
export type SimRun = TdevGetSimulationViewOutput;

export { isSwitchedOff };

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
  /** the view picked on the screen (null: none yet, the address's or the default) */
  #view: string | null = null;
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

  /** the view shown: the one picked, else the address's, else `fallback` (the owner's choice) */
  protected viewIn<V extends string>(c: InstContext, views: readonly V[], fallback: V): V {
    return this.#view !== null && (views as readonly string[]).includes(this.#view) ? (this.#view as V) : viewOf(c, views, fallback);
  }

  /** shows another view */
  protected pickView(v: string): void {
    this.#view = v;
    this.requestUpdate();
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
      <p>${isGone(e) ? this.goneText : trainingErrorText(this.i18n, e)}</p>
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
    const r = await this.#cmd.run(what, input, fn, e => trainingErrorText(this.i18n, e));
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

  /** starts a run of a scenario and opens it (its screen by engine, or `screen`) */
  protected async startRun(
    c: InstContext,
    scenarioId: string,
    more: { seed?: number; rehearsalId?: string } = {},
    screen?: string,
  ): Promise<void> {
    const sim = await this.run(
      'start:' + scenarioId,
      { scenarioId, ...more },
      idempotencyKey => c.ops.tdevStartSimulation({ tenantId: c.tenant.id, scenarioId, locale: this.locale, ...more }, { idempotencyKey }),
      () => void this.startRun(c, scenarioId, more, screen),
    );
    if (sim) c.go(c.href(screen ?? runScreen(sim.engine), { simulationId: sim.id }));
  }

  /**
   * a new run of `sim`'s scenario with the same seed that takes `moves` first (a replay from a point, a branch: ADR 062),
   * then — `complete` — closes it (tdev.complete_episode); → the new run, or null when it failed (the failure shows under
   * `what`, with Try again)
   */
  protected async replayRun(
    c: InstContext,
    sim: Pick<SimRun, 'id' | 'scenarioId' | 'seed'>,
    moves: readonly string[],
    what = 'replay',
    complete = false,
  ): Promise<SimRun | null> {
    return this.run(
      what,
      { from: sim.id, moves, complete },
      async idempotencyKey => {
        const tenantId = c.tenant.id,
          locale = this.locale;
        let run = await c.ops.tdevStartSimulation({ tenantId, scenarioId: sim.scenarioId, seed: sim.seed, locale }, { idempotencyKey });
        for (const choice of moves)
          run = await c.ops.tdevAct({ tenantId, simulationId: run.id, choice, expectedRevision: run.revision, locale });
        if (complete) run = await c.ops.tdevCompleteEpisode({ tenantId, simulationId: run.id, locale });
        return run;
      },
      () => void this.replayRun(c, sim, moves, what, complete),
    );
  }
}
