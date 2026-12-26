/**
 * #/inst/prog/outcomes — importing a framework of learning outcomes from a CASE 1.1 package (docs/adr/094, 100). The owner
 * chose Side by side (B) and asked for the Three-step preview (A) as well: the package (a file or pasted JSON) is read by
 * the server without keeping anything (plan.import_case_framework with dryRun), what changes is shown — now and after,
 * each outcome new, changed or the same, those gone — and Import keeps it.
 */
import { html, nothing, type TemplateResult } from 'lit';
import type { PlanImportCaseFrameworkOutput } from '../../../contracts/generated/ops-sdk.ts';
import { icon } from '../../../ui/kit/icons.ts';
import { InstCommand, InstLoad, instTip } from '../../../ui/screens/inst/kit.ts';
import { ProgScreen } from './inst-prog-kit.ts';

type Preview = NonNullable<PlanImportCaseFrameworkOutput['preview']>;
const STEPS = ['file', 'preview', 'import'] as const;
const MAX_BYTES = 2 * 1024 * 1024;

export class ProgOutcomes extends ProgScreen {
  static override properties = { ...ProgScreen.properties, step: { state: true } };
  declare step: number;
  #text = '';
  #pkg: Record<string, unknown> | null = null;
  #preview: Preview | null = null;
  #done: PlanImportCaseFrameworkOutput | null = null;
  #cmd = new InstCommand(this);
  #data = new InstLoad(this, ctx => ctx.ops.planListFrameworks({ tenantId: ctx.tenant.id }));

  constructor() {
    super();
    this.step = 0;
  }

  async #read(): Promise<void> {
    const c = this.ctx;
    if (!c) return;
    let pkg: unknown;
    try {
      pkg = JSON.parse(this.#text);
    } catch {
      this.#cmd.fail('read', this.p('case.notJson'));
      return;
    }
    if (!pkg || typeof pkg !== 'object' || Array.isArray(pkg)) {
      this.#cmd.fail('read', this.p('case.notJson'));
      return;
    }
    const input = { tenantId: c.tenant.id, package: pkg as Record<string, unknown>, dryRun: true };
    const r = await this.#cmd.run('read', input, key => c.ops.planImportCaseFramework(input, { idempotencyKey: key }), this.explain);
    if (!r?.preview) return;
    this.#pkg = pkg as Record<string, unknown>;
    this.#preview = r.preview;
    this.#done = null;
    if (this.step < 1) this.step = 1;
    this.requestUpdate();
  }

  async #import(): Promise<void> {
    const c = this.ctx;
    if (!c || !this.#pkg) return;
    const input = { tenantId: c.tenant.id, package: this.#pkg };
    const r = await this.#cmd.run('import', input, key => c.ops.planImportCaseFramework(input, { idempotencyKey: key }), this.explain);
    if (!r) return;
    this.#done = r;
    this.step = 2;
    c.toast(this.p(r.status === 'unchanged' ? 'case.unchanged' : 'case.imported', { n: r.outcomes }));
    void this.#data.reload();
  }

  #source(): TemplateResult {
    return html`<div class="ia-list pg-source">
      <div class="ia-field">
        <span class="ia-row"
          ><label for="pg-case-file">${this.p('case.file')}</label>${instTip(k => this.t(k), this.p('case.fileTip'))}</span
        >
        <input
          id="pg-case-file"
          type="file"
          accept=".json,application/json"
          @change=${async (e: Event) => {
            const f = (e.target as HTMLInputElement).files?.[0];
            if (!f) return;
            if (f.size > MAX_BYTES) {
              this.#cmd.fail('read', this.p('case.tooBig'));
              return;
            }
            this.#text = await f.text();
            this.requestUpdate();
            await this.#read();
          }}
        />
      </div>
      <div class="ia-field">
        <label for="pg-case-text">${this.p('case.paste')}</label>
        <textarea
          id="pg-case-text"
          spellcheck="false"
          .value=${this.#text}
          @input=${(e: Event) => {
            this.#text = (e.target as HTMLTextAreaElement).value;
            this.#cmd.clear();
            this.requestUpdate();
          }}
        ></textarea>
      </div>
      ${this.#cmd.failure('read')}
      <div class="ia-actions">
        <button
          type="button"
          class="ia-btn pg-read"
          ?disabled=${!this.#text.trim() || !!this.#cmd.busy}
          @click=${() => {
            void this.#read();
          }}
        >
          ${icon('eye')}<span>${this.p('case.read')}</span>
        </button>
      </div>
    </div>`;
  }

  #summary(p: Preview): TemplateResult {
    const n = (k: 'new' | 'changed' | 'same'): number => p.items.filter(i => i.change === k).length;
    return html`<p class="ia-row pg-summary" role="status">
        <b>${p.name} · ${p.version}</b>
        <span class="ia-pill">${this.p('case.outcome.' + p.outcome, { version: p.previous?.version ?? '' })}</span>
      </p>
      <p class="pg-meta">
        <span>${this.p('case.new', { n: n('new') })}</span><span>${this.p('case.changed', { n: n('changed') })}</span
        ><span>${this.p('case.gone', { n: p.gone.length })}</span><span>${this.p('case.same', { n: n('same') })}</span>
      </p>`;
  }

  #sideBySide(p: Preview): TemplateResult {
    const items = [...p.items].sort((a, b) => a.code.localeCompare(b.code));
    return html`<div class="pg-side pg-compare">
      <section class="ia-list" aria-labelledby="pg-now">
        <h2 id="pg-now">${p.previous ? this.p('case.now', { version: p.previous.version }) : this.p('case.nowNone')}</h2>
        <ul class="ia-list">
          ${items
            .filter(i => i.change !== 'new')
            .map(
              i =>
                html`<li class="ia-item ${i.change === 'changed' ? 'pg-change-changed' : ''}">
                  <b>${i.before?.code ?? i.code}</b> ${i.before?.text ?? i.text}
                </li>`,
            )}
          ${p.gone.map(g => html`<li class="ia-item pg-change-gone" data-change="gone"><b>${g.code}</b> <del>${g.text}</del> <span class="ia-pill pg-bad">${this.p('case.goneOne')}</span></li>`)}
        </ul>
      </section>
      <section class="ia-list" aria-labelledby="pg-after">
        <h2 id="pg-after">${this.p('case.after', { version: p.version })}</h2>
        <ul class="ia-list">
          ${items.map(
            i =>
              html`<li class="ia-item pg-change-${i.change}" data-change=${i.change}>
                <b>${i.code}</b> ${i.text}
                ${i.change !== 'same' ? html`<span class="ia-pill ${i.change === 'new' ? 'pg-passed' : 'pg-warn'}">${this.p('case.change.' + i.change)}</span>` : nothing}
              </li>`,
          )}
        </ul>
      </section>
    </div>`;
  }

  #importButton(p: Preview): TemplateResult {
    const blocked = p.outcome === 'version_taken' || p.outcome === 'unchanged';
    return html`${this.#cmd.failure('import')}
      <div class="ia-actions">
        <button
          type="button"
          class="ia-btn pg-import"
          ?disabled=${blocked || !!this.#cmd.busy}
          @click=${() => {
            void this.#import();
          }}
        >
          ${icon('upload')}<span>${this.p('case.import', { n: p.items.length })}</span>
        </button>
      </div>`;
  }

  #steps(): TemplateResult {
    const p = this.#preview;
    const step = STEPS[this.step] ?? 'file';
    return html`<nav aria-label=${this.p('steps')}>
        <ol class="pg-steps">
          ${STEPS.map(
            (s, i) =>
              html`<li>
                <button
                  type="button"
                  class="ia-btn"
                  data-step=${s}
                  aria-current=${i === this.step ? 'step' : nothing}
                  @click=${() => {
                    this.step = i;
                  }}
                >
                  <span aria-hidden="true">${i + 1}</span><span>${this.p('case.step.' + s)}</span>
                </button>
              </li>`,
          )}
        </ol>
      </nav>
      <div class="ia-card ia-list" data-step=${step}>
        ${
          step === 'file'
            ? this.#source()
            : !p
              ? html`<p class="ia-muted">${this.p('case.readFirst')}</p>`
              : step === 'preview'
                ? html`${this.#summary(p)}
                    <ul class="ia-list">
                      ${p.items
                        .filter(i => i.change !== 'same')
                        .map(
                          i =>
                            html`<li class="ia-item pg-change-${i.change}" data-change=${i.change}>
                              <b>${i.code}</b>
                              ${i.before && i.change === 'changed' ? html`<del>${i.before.text}</del><br />` : nothing}${i.text}
                            </li>`,
                        )}
                      ${p.gone.map(g => html`<li class="ia-item pg-change-gone" data-change="gone"><b>${g.code}</b> <del>${g.text}</del></li>`)}
                    </ul>
                    <div class="ia-actions">
                      <button
                        type="button"
                        class="ia-btn"
                        @click=${() => {
                          this.step = 2;
                        }}
                      >
                        <span>${this.p('next')}</span>${icon('forward')}
                      </button>
                    </div>`
                : this.#done
                  ? html`<p class="ia-row" role="status">
                      ${icon('check')}<b
                        >${this.p(this.#done.status === 'unchanged' ? 'case.unchanged' : 'case.imported', { n: this.#done.outcomes })}</b
                      >
                    </p>`
                  : html`${this.#summary(p)}${this.#importButton(p)}`
        }
      </div>`;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const p = this.#preview;
    return html`<section class="ia-page ia-prog pg-outcomes">
      <div class="ia-head"><h1>${this.p('case.title')}</h1></div>
      ${this.#data.render(
        this.i18n,
        d =>
          html`${
              d.frameworks.length
                ? html`<p class="pg-meta">
                    ${this.p('case.have')} ${d.frameworks.map(f => html`<span class="ia-pill">${f.name} · ${f.version}</span>`)}
                  </p>`
                : nothing
            }
            ${this.views('prog.outcomes', [
              { key: 'side', label: this.p('view.side'), icon: 'cards' },
              { key: 'steps', label: this.p('view.steps'), icon: 'list' },
            ])}
            <div class="pg-view" data-view=${this.view}>
              ${
                this.view === 'steps'
                  ? this.#steps()
                  : html`${p ? nothing : this.#source()}
                    ${
                      p
                        ? html`${this.#summary(p)}${this.#sideBySide(p)}${this.#done ? nothing : this.#importButton(p)}
                            <div class="ia-actions">
                              <button
                                type="button"
                                class="ia-btn"
                                @click=${() => {
                                  this.#preview = null;
                                  this.#pkg = null;
                                  this.#done = null;
                                  this.step = 0;
                                }}
                              >
                                ${icon('back')}<span>${this.p('case.another')}</span>
                              </button>
                            </div>`
                        : nothing
                    }`
              }
            </div>`,
      )}
    </section>`;
  }
}
