/**
 * ➕ A new Roadmap: which AI, what to learn, how big, preparing, the subjects the learner already has, build. Each part is
 * a method of its own (partAi, partGoal, partSize, partPreparing, partUseHave, partBuild) and the form reads its fields by
 * name, so the parts can be laid out another way (one card with "More options", two steps …) without touching their logic.
 *
 *   NoemaRoadmapNew.open(port, account)
 */
import { html, type TemplateResult } from 'lit';
import {
  APPS_CHOICES,
  blankOptions,
  budgetOf,
  checkNewRoadmap,
  defaultLanguage,
  PREFETCH_CHOICES,
  type NewRoadmapDraft,
} from '../../domain/dialogs.ts';
import type { NoemaRoadmapAiPick } from './ai-pick.ts';
import { aheadOptions, RoadmapDialog } from './base.ts';
import { openIn } from './open.ts';
import type { DialogsPort } from './port.ts';
import { NoemaRoadmapProgress } from './progress.ts';

export class NoemaRoadmapNew extends RoadmapDialog {
  static override properties = { ...RoadmapDialog.properties, error: { state: true } };
  declare error: string;

  static open(port: DialogsPort, account: string): NoemaRoadmapNew {
    return openIn(port, Object.assign(new NoemaRoadmapNew(), { account }), ['cg-box']);
  }

  constructor() {
    super();
    this.error = '';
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
      provider: this.querySelector<NoemaRoadmapAiPick>('noema-roadmap-ai-pick')?.value ?? 'claudeapp',
      prefetch: this.#value('prefetch'),
      budget: this.#value('budget'),
    };
  }

  #build(): void {
    this.error = '';
    const d = this.draft(),
      acc = this.account;
    const no = checkNewRoadmap(d, p => !!this.dlg.pick(acc, p));
    if (no) {
      this.error = '👆 ' + this.t(no === 'needGoal' ? 'roadmap.map.new.needGoal' : 'roadmap.map.new.needKey');
      if (no === 'needGoal') this.querySelector<HTMLTextAreaElement>('[name=goal]')?.focus();
      return;
    }
    const c = this.dlg.blank(blankOptions(d));
    if (this.field('.cm-attachfirst')?.checked) c.attachFirst = true; // 📦 the map waits for the learner's own subjects before its steps are planned
    this.dlg.save(acc, c);
    this.close();
    NoemaRoadmapProgress.open(this.dlg, acc, c, { start: true });
  }

  /** the step's title and its ⓘ */
  #title(key: string, ...tip: (TemplateResult | string)[]): TemplateResult {
    return html`<div class="cg-steptitle"><b>${this.t(key)}</b>${tip.length ? this.tip(...tip) : ''}</div>`;
  }

  /** 1 · which AI plans it */
  protected partAi(): TemplateResult {
    return html`${this.#title(
        'roadmap.map.new.whichAi',
        html`<div>
          <p>${this.bold('roadmap.map.new.whichAiApp')}</p>
          <p>${this.bold('roadmap.map.new.whichAiKey')}</p>
        </div>`,
      )}<noema-roadmap-ai-pick .account=${this.account} what="build"></noema-roadmap-ai-pick>`;
  }

  /** 2 · what to learn: the goal, the language, where the learner starts */
  protected partGoal(): TemplateResult {
    const L = this.data.sources.languages(),
      lang = defaultLanguage(globalThis.navigator.language, L);
    return html`${this.#title('roadmap.map.new.what', this.t('roadmap.map.new.whatTip'))}<textarea
        class="noema-input"
        name="goal"
        rows="2"
        placeholder=${this.t('roadmap.map.new.goalPh')}
      ></textarea
      ><label class="cg-field"
        >${this.t('roadmap.map.new.lang')}<select class="noema-input" name="language">
          ${Object.keys(L).map(v => html`<option value=${v} ?selected=${v === lang}>${this.langLabel(v)}</option>`)}
        </select></label
      ><label class="cg-field"
        >${this.t('roadmap.map.new.start')}<input class="noema-input" name="learner" placeholder=${this.t('roadmap.map.new.learnerPh')}
      /></label>`;
  }

  /** 3 · how big: depth, applications, more (scope, requirements) */
  protected partSize(): TemplateResult {
    const depth: [string, string][] = [
      ['standard', 'roadmap.map.new.depthStd'],
      ['deep', 'roadmap.map.new.depthDeep'],
      ['exhaustive', 'roadmap.map.new.depthAll'],
    ];
    return html`${this.#title('roadmap.map.new.howBig', this.t('roadmap.map.new.howBigTip'))}<label class="cg-field"
        >${this.t('roadmap.map.new.depth')}<select class="noema-input" name="depth">
          ${depth.map(([v, k]) => html`<option value=${v} ?selected=${v === 'deep'}>${this.t(k)}</option>`)}
        </select></label
      ><label class="cg-field"
        >${this.t('roadmap.map.new.appsLabel')}<select class="noema-input" name="apps">
          ${APPS_CHOICES.map(([a, b]) => html`<option value=${`${String(a)}-${String(b)}`} ?selected=${a === 3}>${this.t('roadmap.map.new.apps', { a, b })}</option>`)}
        </select></label
      >
      <details class="cg-faq">
        <summary>${this.t('roadmap.map.new.more')}</summary>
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
      </details>`;
  }

  /** 4 · preparing: steps ahead, the step limit */
  protected partPreparing(): TemplateResult {
    const budget = budgetOf(this.dlg.prefs(this.account).curBudget as string | number | undefined);
    return html`${this.#title('roadmap.map.new.preparing', this.t('roadmap.map.new.preparingTip'))}<label class="cg-field"
        >${this.t('roadmap.map.new.prepAhead')}<select class="noema-input" name="prefetch">
          ${aheadOptions(this.t.bind(this), 'roadmap.map.new.ahead', PREFETCH_CHOICES, 3)}</select
        >${this.tip(this.t('roadmap.map.new.prepAheadTip'))}</label
      ><label class="cg-field"
        >${this.t('roadmap.map.new.budget')}<input
          class="noema-input cg-budget"
          name="budget"
          type="number"
          min="1"
          .value=${String(budget)}
      /></label>`;
  }

  /** 5 · use what the learner already has (the map waits for their subjects) */
  protected partUseHave(): TemplateResult {
    return html`${this.#title('roadmap.map.new.useHave', this.t('roadmap.map.new.useHaveTip'))}<label class="tiny"
        ><input type="checkbox" class="cm-attachfirst" />${' ' + this.t('roadmap.map.new.attachFirst')}</label
      >`;
  }

  /** 6 · build */
  protected partBuild(): TemplateResult {
    return html`${this.#title('roadmap.map.new.buildStep')}<button
        class="btn primary cg-go"
        @click=${() => {
          this.#build();
        }}
      >
        ${'🧭 ' + this.t('roadmap.map.new.build')}
      </button>
      <div class="tiny cg-kstat bad">${this.error}</div>`;
  }

  protected override render(): TemplateResult {
    const parts = [this.partAi(), this.partGoal(), this.partSize(), this.partPreparing(), this.partUseHave(), this.partBuild()];
    return html`${this.backToLibrary()}${this.head('➕ ' + this.t('roadmap.map.lib.new'), this.t('roadmap.map.new.lead'))}
      <ol class="cg-steps">
        ${parts.map(p => html`<li class="cg-step">${p}</li>`)}
      </ol>
      <div class="row noema-ovfoot">${this.closeButton()}</div>`;
  }
}
