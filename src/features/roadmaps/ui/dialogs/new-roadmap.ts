/**
 * ➕ A new Roadmap, as one short card (the owner's choice "B · One short card"): the goal; the course's language and the
 * learner's starting point side by side; a quiet "Built with: [AI ▾] ⓘ" line whose chip opens the AI picker below it; the
 * other options folded under "More options" with their defaults (depth and applications, scope and requirements,
 * preparing ahead and the step limit, the learner's own subjects first); the error line and Build. Each part is a method
 * of its own (partGoal, partAi, partMore, partBuild) and the form reads its fields by name.
 *
 *   NoemaRoadmapNew.open(port, account)
 */
import { html, nothing, type PropertyValues, type TemplateResult } from 'lit';
import {
  APPS_CHOICES,
  blankOptions,
  budgetOf,
  checkNewRoadmap,
  defaultLanguage,
  defaultProvider,
  keyMissing,
  PREFETCH_CHOICES,
  type NewRoadmapDraft,
} from '../../domain/dialogs.ts';
import { aheadOptions, RoadmapDialog, type Part } from './base.ts';
import { openOverlay } from '../../../../ui/core/overlays.ts';
import { openIn } from './open.ts';
import type { DialogsPort } from './port.ts';
import { NoemaRoadmapProgress } from './progress.ts';

/** how many cards were made on this page: their fields' ids stay unique */
let cards = 0;

export class NoemaRoadmapNew extends RoadmapDialog {
  static override properties = {
    ...RoadmapDialog.properties,
    error: { state: true },
    provider: { state: true },
    aiOpen: { state: true },
    hintOpen: { state: true },
  };
  declare error: string;
  /** the AI chosen in the picker: claudeapp · auto · claude · gemini */
  declare provider: string;
  /** the AI picker below "Built with:" is open (null: open only while the chosen AI needs a key that is missing) */
  declare aiOpen: boolean | null;
  /** the ⓘ hint that is open (its key), or null */
  declare hintOpen: string | null;

  static open(port: DialogsPort, account: string): NoemaRoadmapNew {
    return openIn(port, Object.assign(new NoemaRoadmapNew(), { account }), ['cg-box']);
  }

  constructor() {
    super();
    this.error = '';
    this.provider = '';
    this.aiOpen = null;
    this.hintOpen = null;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    if (!this.provider) {
      const acc = this.account;
      this.provider = defaultProvider(this.dlg.prefs(acc).curProvider, {
        cloud: this.data.cloudOn(acc),
        anyKey: !!this.dlg.pick(acc, 'auto'),
      });
    }
  }

  protected override firstUpdated(): void {
    setTimeout(() => this.querySelector<HTMLTextAreaElement>('[name=goal]')?.focus(), 200);
  }

  #value(name: string): string {
    return this.field(`[name=${name}]`)?.value ?? '';
  }

  /** what the learner filled in */
  draft(): NewRoadmapDraft {
    return {
      goal: this.#value('goal'),
      language: this.#value('language'),
      learner: this.#value('learner'),
      depth: this.#value('depth'),
      apps: this.#value('apps'),
      scope: this.#value('scope'),
      constraints: this.#value('constraints'),
      provider: this.provider,
      prefetch: this.#value('prefetch'),
      budget: this.#value('budget'),
    };
  }

  #keyReady = (p: string): boolean => !!this.dlg.pick(this.account, p);

  #build(): void {
    this.error = '';
    const d = this.draft(),
      acc = this.account;
    const no = checkNewRoadmap(d, this.#keyReady);
    if (no) {
      this.error = '👆 ' + this.t(no === 'needGoal' ? 'roadmap.map.new.needGoal' : 'roadmap.map.new.needKey');
      if (no === 'needGoal') this.querySelector<HTMLTextAreaElement>('[name=goal]')?.focus();
      else this.aiOpen = true; // the picker and its keys, where the key goes
      return;
    }
    const c = this.dlg.blank(blankOptions(d));
    if (this.field('.cm-attachfirst')?.checked) c.attachFirst = true; // 📦 the map waits for the learner's own subjects before its steps are planned
    this.dlg.save(acc, c);
    this.close();
    NoemaRoadmapProgress.open(this.dlg, acc, c, { start: true });
  }

  /**
   * ⓘ more information beside a field's label (never inside it: the field's name stays the label's text alone): a toggle
   * button (a tap or Enter opens and closes it, aria-expanded), also shown while the pointer is on it; Escape or a press
   * elsewhere closes it (it sits on the page's overlay stack while open, so that Escape does not close the dialog).
   */
  protected hint(key: string, field: string, ...body: Part[]): TemplateResult {
    const open = this.hintOpen === key,
      id = `${this.#ids}-tip-${key}`;
    return html`<span
      class="cm-hintwrap"
      @pointerenter=${(e: PointerEvent) => {
        if (e.pointerType === 'mouse') this.#showHint(key, e.currentTarget as Element, 'hover');
      }}
      @pointerleave=${(e: PointerEvent) => {
        if (e.pointerType === 'mouse' && this.#hintBy === 'hover') this.#hideHint();
      }}
      ><button
        type="button"
        class="cm-hint"
        aria-label=${this.t('roadmap.map.moreInfoOn', { field })}
        aria-expanded=${open ? 'true' : 'false'}
        aria-controls=${id}
        @click=${(e: Event) => {
          if (open && this.#hintBy === 'click') this.#hideHint();
          else this.#showHint(key, (e.currentTarget as Element).parentElement as Element, 'click');
        }}
      >
        i</button
      ><span class="cm-hintbody" id=${id} role="note" ?hidden=${!open}>${body}</span></span
    >`;
  }

  /** page-unique ids of this card's fields and hints */
  readonly #ids = `cm-nr${String(++cards)}`;
  #hintBy: 'hover' | 'click' | null = null;
  #hintRelease: (() => void) | null = null;

  #showHint(key: string, host: Element, by: 'hover' | 'click'): void {
    if (this.hintOpen === key && (by === 'hover' || this.#hintBy === 'click')) return;
    this.#hintRelease?.();
    this.hintOpen = key;
    this.#hintBy = by;
    this.#hintRelease = openOverlay({
      host,
      lightDismiss: true,
      close: () => {
        this.#hideHint();
      },
    });
  }

  #hideHint(): void {
    this.#hintRelease?.();
    this.#hintRelease = null;
    this.#hintBy = null;
    this.hintOpen = null;
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#hintRelease?.();
    this.#hintRelease = null;
    this.#aiRelease?.();
    this.#aiRelease = null;
  }

  /** the AI picker is open now (as last drawn) */
  #aiShown = false;
  #aiRelease: (() => void) | null = null;

  /** an open AI picker sits on the page's overlay stack, like the ⓘ tips: Escape folds it (back on its chip), never the dialog */
  protected override updated(changed: PropertyValues<this>): void {
    super.updated(changed);
    if (this.#aiShown && !this.#aiRelease) {
      const host = this.querySelector('.cm-nr-ai');
      if (!host) return;
      this.#aiRelease = openOverlay({
        host,
        lightDismiss: false,
        close: () => {
          this.aiOpen = false;
          this.querySelector<HTMLElement>('.cm-aichip')?.focus();
        },
      });
    } else if (!this.#aiShown && this.#aiRelease) {
      this.#aiRelease();
      this.#aiRelease = null;
    }
  }

  /** the goal, the course's language, where the learner starts */
  protected partGoal(): TemplateResult {
    const L = this.data.sources.languages(),
      lang = defaultLanguage(globalThis.navigator.language, L);
    return html`<div class="cg-field">
        <span class="cm-nr-lab"
          ><label for=${this.#ids + '-goal'}>${this.t('roadmap.map.new.what')}</label
          >${this.hint('goal', this.t('roadmap.map.new.what'), this.t('roadmap.map.new.whatTip'))}</span
        ><textarea
          class="noema-input"
          id=${this.#ids + '-goal'}
          name="goal"
          rows="2"
          placeholder=${this.t('roadmap.map.new.goalPh')}
        ></textarea>
      </div>
      <div class="cm-nr-two">
        <label class="cg-field"
          >${this.t('roadmap.map.new.lang')}<select class="noema-input" name="language">
            ${Object.keys(L).map(v => html`<option value=${v} ?selected=${v === lang}>${this.langLabel(v)}</option>`)}
          </select></label
        ><label class="cg-field"
          >${this.t('roadmap.map.new.start')}<input class="noema-input" name="learner" placeholder=${this.t('roadmap.map.new.learnerPh')}
        /></label>
      </div>`;
  }

  /** "Built with: [AI ▾] ⓘ": the chip opens the AI picker (what each AI needs, the keys) below the line */
  protected partAi(): TemplateResult {
    const open = this.aiOpen ?? keyMissing(this.provider, this.#keyReady);
    this.#aiShown = open;
    return html`<div class="cm-nr-by">
        ${this.t('roadmap.map.new.builtBy')}
        <button
          class="cm-aichip"
          aria-expanded=${open ? 'true' : 'false'}
          aria-controls="cm-nr-ai"
          @click=${() => {
            this.aiOpen = !open;
          }}
        >
          ${this.t('roadmap.map.new.aiName', { ai: this.provider }) + ' ▾'}</button
        >${this.hint(
          'ai',
          this.t('roadmap.map.new.whichAi'),
          html`<p>${this.bold('roadmap.map.new.whichAiApp')}</p>
            <p>${this.bold('roadmap.map.new.whichAiKey')}</p>`,
        )}
      </div>
      <div
        id="cm-nr-ai"
        class="cm-nr-ai"
        ?hidden=${!open}
        @change=${(e: Event) => {
          const t = e.target;
          if (t instanceof HTMLSelectElement && t.classList.contains('cm-provider')) this.provider = t.value;
        }}
      >
        <noema-roadmap-ai-pick .account=${this.account} .value=${this.provider} what="build"></noema-roadmap-ai-pick>
      </div>`;
  }

  /** More options: depth and applications, scope and requirements, preparing ahead and the step limit, own subjects first */
  protected partMore(): TemplateResult {
    const depth: [string, string][] = [
      ['standard', 'roadmap.map.new.depthStd'],
      ['deep', 'roadmap.map.new.depthDeep'],
      ['exhaustive', 'roadmap.map.new.depthAll'],
    ];
    const budget = budgetOf(this.dlg.prefs(this.account).curBudget as string | number | undefined);
    return html`<details class="cm-nr-more">
      <summary>${this.t('roadmap.map.new.more')}</summary>
      <div class="cm-nr-opts">
        <div class="cm-nr-two">
          <div class="cg-field">
            <span class="cm-nr-lab"
              ><label for=${this.#ids + '-depth'}>${this.t('roadmap.map.new.depth')}</label>${this.hint(
                'depth',
                this.t('roadmap.map.new.depth'),
                this.t('roadmap.map.new.howBigTip'),
              )}</span
            ><select class="noema-input" id=${this.#ids + '-depth'} name="depth">
              ${depth.map(([v, k]) => html`<option value=${v} ?selected=${v === 'deep'}>${this.t(k)}</option>`)}
            </select>
          </div>
          <label class="cg-field"
            >${this.t('roadmap.map.new.appsLabel')}<select class="noema-input" name="apps">
              ${APPS_CHOICES.map(
                ([a, b]) =>
                  html`<option value=${`${String(a)}-${String(b)}`} ?selected=${a === 3}>
                    ${this.t('roadmap.map.new.apps', { a, b })}
                  </option>`,
              )}
            </select></label
          >
        </div>
        <label class="cg-field"
          >${this.t('roadmap.map.new.scope')}<input
            class="noema-input"
            name="scope"
            placeholder=${this.t('roadmap.map.new.scopePh')} /></label
        ><label class="cg-field"
          >${this.t('roadmap.map.new.requirements')}<textarea
            class="noema-input"
            name="constraints"
            rows="2"
            placeholder=${this.t('roadmap.map.new.constraintsPh')}
          ></textarea>
        </label>
        <div class="cm-nr-two">
          <div class="cg-field">
            <span class="cm-nr-lab"
              ><label for=${this.#ids + '-prefetch'}>${this.t('roadmap.map.new.prepAhead')}</label>${this.hint(
                'ahead',
                this.t('roadmap.map.new.prepAhead'),
                html`<p>${this.t('roadmap.map.new.preparingTip')}</p>
                  <p>${this.t('roadmap.map.new.prepAheadTip')}</p>`,
              )}</span
            ><select class="noema-input" id=${this.#ids + '-prefetch'} name="prefetch">
              ${aheadOptions(this.t.bind(this), 'roadmap.map.new.ahead', PREFETCH_CHOICES, 3)}
            </select>
          </div>
          <label class="cg-field"
            >${this.t('roadmap.map.new.budget')}<input
              class="noema-input cg-budget"
              name="budget"
              type="number"
              min="1"
              .value=${String(budget)}
          /></label>
        </div>
        <div class="cm-nr-check">
          <label class="tiny"><input type="checkbox" class="cm-attachfirst" />${' ' + this.t('roadmap.map.new.attachFirst')}</label
          >${this.hint('first', this.t('roadmap.map.new.attachFirst'), this.t('roadmap.map.new.useHaveTip'))}
        </div>
      </div>
    </details>`;
  }

  /** the error line and Build */
  protected partBuild(): TemplateResult {
    return html`<div class="tiny cg-kstat bad" role="status">${this.error || nothing}</div>
      <button
        class="btn primary cg-go"
        @click=${() => {
          this.#build();
        }}
      >
        ${'🧭 ' + this.t('roadmap.map.new.build')}
      </button>`;
  }

  protected override render(): TemplateResult {
    return html`${this.backToLibrary()}${this.head('➕ ' + this.t('roadmap.map.lib.new'))}
      <div class="cm-nr">${this.partGoal()}${this.partAi()}${this.partMore()}${this.partBuild()}</div>
      <div class="row noema-ovfoot">${this.closeButton()}</div>`;
  }
}
