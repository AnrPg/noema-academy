/**
 * #/inst/qa — run a programme's quality-assurance export and see its history (docs/adr/106, 103). The owner's choice is
 * "Steps with a gap check" (C, default): choose the template, the programme, the terms and the as-of day; check the gaps
 * (each with what is missing, where it comes from and the screen that fixes it); export, then the checksum and the files.
 * The other views: "Run with a preview" (A: the same choice, every field's figure before exporting) and "History" (B: every
 * export with its checksum; made again, it says whether the bytes came out the same).
 */
import { html, nothing, type TemplateResult } from 'lit';
import type { JobsGetOutput, ReportListQaExportsOutput } from '../../../contracts/generated/ops-sdk.ts';
import { icon } from '../../../ui/kit/icons.ts';
import { InstCommand, InstLoad, instTip, keepView } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import { packFiles, QaScreen, saveText, loadQaSetup, type PackFile, type Preview, type QaSetup, type Template } from './qa-kit.ts';

type Export = ReportListQaExportsOutput['exports'][number];
interface Choice {
  readonly templateId: string;
  readonly programmeId: string;
  readonly termIds: readonly string[];
  readonly asOf: string;
}
interface Remade {
  readonly same: boolean;
  readonly files: readonly PackFile[];
}

export class QaRun extends QaScreen {
  static override properties = {
    ...QaScreen.properties,
    step: { state: true },
    choice: { state: true },
    preview: { state: true },
    job: { state: true },
  };
  declare step: 1 | 2 | 3;
  declare choice: Choice | null;
  declare preview: { readonly key: string; readonly value: Preview | null; readonly error?: unknown } | null;
  declare job: JobsGetOutput | null;
  #cmd = new InstCommand(this);
  #timer: ReturnType<typeof setTimeout> | undefined;
  #remade = new Map<string, Remade>();
  #data = new InstLoad(this, async ctx => {
    const [setup, exports] = await Promise.all([loadQaSetup(ctx), ctx.ops.reportListQaExports({ tenantId: ctx.tenant.id })]);
    const asked = typeof ctx.query['template'] === 'string' ? ctx.query['template'] : '';
    // a template asked for by the address (the catalogue's "Export with it") opens on the steps
    if (asked) {
      this.view = 'steps';
      keepView('qa.run', 'steps');
    }
    if (!this.choice) this.choice = this.#first(ctx, setup);
    else if (asked && asked !== this.choice.templateId && setup.templates.some(t => t.id === asked)) {
      this.choice = { ...this.choice, templateId: asked };
      this.step = 1;
      this.job = null;
    }
    return { setup, exports: [...exports.exports].sort((a, b) => b.requestedAt.localeCompare(a.requestedAt)) };
  });

  constructor() {
    super();
    this.step = 1;
    this.choice = null;
    this.preview = null;
    this.job = null;
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    clearTimeout(this.#timer);
  }

  /** the first choice: a template asked for by the address, the first programme, every term so far, today */
  #first(ctx: InstContext, s: QaSetup): Choice {
    const asked = typeof ctx.query['template'] === 'string' ? ctx.query['template'] : '';
    return {
      templateId: s.templates.some(t => t.id === asked) ? asked : (s.templates[0]?.id ?? ''),
      programmeId: s.programmes[0]?.id ?? '',
      termIds: s.terms.filter(t => t.startsOn <= s.today).map(t => t.id),
      asOf: s.today,
    };
  }

  #key(c: Choice): string {
    return JSON.stringify([c.templateId, c.programmeId, [...c.termIds].sort(), c.asOf]);
  }

  #input(ctx: InstContext, c: Choice) {
    return { tenantId: ctx.tenant.id, templateId: c.templateId, programmeId: c.programmeId, termIds: [...c.termIds], asOf: c.asOf };
  }

  #set(patch: Partial<Choice>): void {
    if (!this.choice) return;
    this.choice = { ...this.choice, ...patch };
    this.#cmd.clear();
    if (this.step !== 1 && this.view !== 'preview') this.step = 1;
    this.job = null;
  }

  /** the pack as it would be, the gaps first; on the preview view each change reads it again */
  async #check(ctx: InstContext, c: Choice): Promise<boolean> {
    const key = this.#key(c);
    if (this.preview?.key === key && this.preview.value) return true;
    this.preview = { key, value: null };
    try {
      const value = await ctx.ops.reportPreviewQaPack(this.#input(ctx, c));
      if (this.preview.key === key) this.preview = { key, value };
      return true;
    } catch (error) {
      if (this.preview.key === key) this.preview = { key, value: null, error };
      return false;
    }
  }

  async #export(ctx: InstContext, c: Choice): Promise<void> {
    const input = this.#input(ctx, c);
    const r = await this.#cmd.run('export', input, key => ctx.ops.reportExportQaPack(input, { idempotencyKey: key }), this.explain);
    if (!r) return;
    this.step = 3;
    this.job = { id: r.id, operation: 'report.export_qa_pack', state: r.state === 'running' ? 'running' : 'queued' };
    await this.#poll(ctx, r.id);
  }

  /** reads the job, and again while it is queued or running: after 1 s, 2 s, 4 s … at most 15 s apart */
  async #poll(ctx: InstContext, id: string, wait = 1000): Promise<void> {
    clearTimeout(this.#timer);
    try {
      this.job = await ctx.ops.jobsGet({ id });
    } catch (e) {
      this.#cmd.fail('export', this.explain(e), e);
      return;
    }
    if (this.ctx !== ctx) return;
    if (this.job.state === 'queued' || this.job.state === 'running')
      this.#timer = setTimeout(() => void this.#poll(ctx, id, Math.min(wait * 2, 15_000)), wait);
    else if (this.job.state === 'done') void this.#data.reload();
  }

  async #remake(ctx: InstContext, x: Export): Promise<void> {
    const input = { tenantId: ctx.tenant.id, exportId: x.id };
    const r = await this.#cmd.run('remake:' + x.id, input, () => ctx.ops.integGetExport(input), this.explain);
    if (!r) return;
    this.#remade.set(x.id, { same: r.same === true, files: packFiles(r) });
    this.requestUpdate();
  }

  /** an export run again: its choice back in the steps */
  #again(x: Export): void {
    this.choice = { templateId: x.templateId, programmeId: x.programmeId, termIds: [...x.termIds], asOf: x.asOf };
    this.preview = null;
    this.job = null;
    this.step = 1;
    this.view = 'steps';
    keepView('qa.run', 'steps');
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    return html`<section class="ia-page ia-p5 qa-run">
      <div class="ia-head">
        <h1>${this.w('run.title')}</h1>
        <a class="ia-btn qa-templates-link" href=${c.href('qa.templates')}>${icon('cards')}<span>${this.w('run.templates')}</span></a>
      </div>
      ${this.#data.render(this.i18n, ({ setup, exports }) => {
        const missing = this.#missing(c, setup);
        return html`${this.views('qa.run', [
          { key: 'steps', label: this.w('view.steps'), icon: 'list' },
          { key: 'preview', label: this.w('view.preview'), icon: 'eye' },
          { key: 'history', label: this.w('view.history'), icon: 'vault' },
        ])}
        ${
          this.view === 'history'
            ? this.#history(c, setup, exports)
            : missing
              ? missing
              : this.view === 'preview'
                ? this.#previewView(c, setup, exports)
                : this.#steps(c, setup)
        }`;
      })}
    </section>`;
  }

  /** what has to exist before a pack: a template, a programme, a term */
  #missing(ctx: InstContext, s: QaSetup): TemplateResult | null {
    if (!s.programmes.length)
      return html`<p class="ia-muted qa-missing">
        ${this.w('missing.programme')} <a href=${ctx.href('prog.programmes')}>${this.w('missing.programmeLink')}</a>
      </p>`;
    if (!s.terms.length)
      return html`<p class="ia-muted qa-missing">
        ${this.w('missing.terms')} <a href=${ctx.href('school.calendar')}>${this.w('missing.termsLink')}</a>
      </p>`;
    return null;
  }

  // —— the choice ——

  #form(s: QaSetup, c: Choice): TemplateResult {
    const t = s.templates.find(x => x.id === c.templateId);
    return html`<div class="p5-form qa-form">
      <div class="p5-cols">
        <div class="ia-field">
          <label for="qa-template">${this.w('choose.template')}</label>
          <select
            id="qa-template"
            @change=${(e: Event) => {
              this.#set({ templateId: (e.target as HTMLSelectElement).value });
            }}
          >
            ${s.templates.map(x => html`<option value=${x.id} ?selected=${x.id === c.templateId}>${this.templateName(x, x.id)}</option>`)}
          </select>
          ${t ? html`<span class="ia-muted qa-template-title">${this.local(t.title)}</span>` : nothing}
        </div>
        <div class="ia-field">
          <label for="qa-programme">${this.w('choose.programme')}</label>
          <select
            id="qa-programme"
            @change=${(e: Event) => {
              this.#set({ programmeId: (e.target as HTMLSelectElement).value });
            }}
          >
            ${s.programmes.map(p => html`<option value=${p.id} ?selected=${p.id === c.programmeId}>${p.code} · ${p.name}</option>`)}
          </select>
        </div>
      </div>
      <fieldset class="p5-chks qa-terms">
        <legend>${this.w('choose.terms')}</legend>
        ${s.terms.map(
          term =>
            html`<label class="p5-chk-row" data-term=${term.id}>
              <input
                type="checkbox"
                .checked=${c.termIds.includes(term.id)}
                @change=${(e: Event) => {
                  const on = (e.target as HTMLInputElement).checked;
                  this.#set({ termIds: on ? [...c.termIds, term.id] : c.termIds.filter(x => x !== term.id) });
                }}
              /><span>${term.name}</span><span class="ia-muted">${this.day(term.startsOn)} – ${this.day(term.endsOn)}</span>
            </label>`,
        )}
      </fieldset>
      <div class="ia-field qa-asof">
        <span class="ia-row"
          ><label for="qa-asof">${this.w('choose.asOf')}</label>${instTip(k => this.t(k), this.w('choose.asOfTip'))}</span
        >
        <input
          id="qa-asof"
          type="date"
          max=${s.today}
          .value=${c.asOf}
          @change=${(e: Event) => {
            this.#set({ asOf: (e.target as HTMLInputElement).value });
          }}
        />
      </div>
    </div>`;
  }

  // —— C: steps with a gap check (default) ——

  #steps(ctx: InstContext, s: QaSetup): TemplateResult {
    const c = this.choice;
    if (!c) return html``;
    const p = this.preview?.key === this.#key(c) ? this.preview : null;
    const names = [this.w('step.choose'), this.w('step.check'), this.w('step.export')];
    return html`<ol class="p5-steps qa-steps" aria-label=${this.w('step.label')}>
        ${names.map((n, i) => {
          const k = (i + 1) as 1 | 2 | 3;
          const reachable = k === 1 || (k === 2 && !!p?.value) || (k === 3 && !!this.job);
          return html`<li>
            <button
              type="button"
              data-step=${k}
              aria-current=${this.step === k ? 'step' : 'false'}
              ?disabled=${!reachable}
              @click=${() => {
                this.step = k;
              }}
            >
              ${this.w('step.n', { n: k, name: n })}
            </button>
          </li>`;
        })}
      </ol>
      ${this.step === 1 ? this.#stepChoose(ctx, s, c, p) : this.step === 2 && p?.value ? this.#stepCheck(ctx, s, c, p.value) : this.#stepExport(ctx, s)}`;
  }

  #stepChoose(ctx: InstContext, s: QaSetup, c: Choice, p: QaRun['preview']): TemplateResult {
    const ready = !!c.templateId && !!c.programmeId && c.termIds.length > 0 && !!c.asOf;
    return html`${this.#form(s, c)} ${!c.termIds.length ? html`<p class="ia-muted">${this.w('choose.pickTerm')}</p>` : nothing}
      ${p?.error ? html`<p class="ia-err" role="alert">${this.explain(p.error)}</p>` : nothing}
      <div class="ia-row qa-actions">
        ${this.btn(
          'qa-check',
          'search',
          p && !p.value && !p.error ? this.t('inst.state.loading') : this.w('check.run'),
          () => {
            void this.#check(ctx, c).then(okd => {
              if (okd) this.step = 2;
            });
          },
          { main: true, disabled: !ready || (!!p && !p.value && !p.error) },
        )}
      </div>`;
  }

  #counts(v: Preview): TemplateResult {
    const n = v.manifest.counts;
    return html`<div class="ia-row qa-counts" role="status">
      <span class="p5-chip p5-ok">${this.w('count.ok', { n: n.ok })}</span>
      ${n.suppressed ? html`<span class="p5-chip p5-warn">${this.w('count.suppressed', { n: n.suppressed })}</span>` : nothing}
      ${n.gaps ? html`<span class="p5-chip p5-bad">${this.w('count.gaps', { n: n.gaps })}</span>` : nothing}
      <span class="ia-muted">${this.w('count.fields', { n: n.fields })}</span>
    </div>`;
  }

  #stepCheck(ctx: InstContext, s: QaSetup, c: Choice, v: Preview): TemplateResult {
    const t = s.templates.find(x => x.id === c.templateId);
    const gaps = [...v.manifest.gaps].sort((a, b) => Number(b.required) - Number(a.required));
    const required = gaps.filter(g => g.required).length;
    const fields = new Map(v.fields.map(f => [f.key, f]));
    return html`${this.#counts(v)}
      ${
        gaps.length
          ? html`<p class="p5-sub">
                ${required ? this.w('check.required', { n: required }) : this.w('check.optionalOnly')}
                ${instTip(k => this.t(k), this.w('check.gapsTip', { n: v.manifest.minGroup }))}
              </p>
              <ul class="ia-list qa-gaps">
                ${gaps.map(g => {
                  const f = fields.get(g.key);
                  return html`<li class="ia-item qa-gap" data-key=${g.key} data-reason=${g.reason}>
                    <span class="ia-row p5-split"
                      ><b>${f ? this.fieldName(f) : g.key}</b
                      ><span class="p5-chip ${g.required ? 'p5-bad' : ''}"
                        >${this.w(g.required ? 'gap.required' : 'gap.optional')}</span
                      ></span
                    >
                    <span class="ia-muted">${this.section(t, g.section)}</span>
                    <span>${this.reason(g.reason)} · ${this.source(g.source)} ${this.fixLink(ctx, g)}</span>
                  </li>`;
                })}
              </ul>`
          : html`<p class="p5-sub ia-row qa-nogaps">${icon('check')}<span>${this.w('check.none')}</span></p>`
      }
      ${this.#cmd.failure('export')}
      <div class="ia-row qa-actions">
        ${this.btn('qa-back', 'back', this.w('step.back'), () => {
          this.step = 1;
        })}
        ${this.btn(
          'qa-export',
          'download',
          this.#cmd.busy === 'export' ? this.t('inst.state.loading') : this.w(required ? 'export.anyway' : 'export.run'),
          () => void this.#export(ctx, c),
          { main: true, disabled: !!this.#cmd.busy },
        )}
      </div>`;
  }

  #stepExport(ctx: InstContext, s: QaSetup): TemplateResult {
    const j = this.job;
    if (!j) return html`<p class="ia-muted">${this.w('export.none')}</p>`;
    if (j.state === 'queued' || j.state === 'running')
      return html`<p class="ia-muted ia-row qa-job" role="status">${icon('regenerate')}<span>${this.w('export.' + j.state)}</span></p>`;
    if (j.state !== 'done')
      return html`<p class="ia-err qa-job" role="alert">${j.error ? this.explain(j.error) : this.w('export.failed')}</p>
        ${this.btn('qa-retry', 'regenerate', this.w('export.retry'), () => {
          this.step = 2;
        })}`;
    const r = j.result ?? {};
    const sum = typeof r['checksum'] === 'string' ? r['checksum'] : '';
    const files = packFiles(r);
    return html`<div class="p5-block qa-done" role="status">
        <p class="p5-h ia-row">${icon('done')}<span>${this.w('export.done')}</span></p>
        <dl class="p5-facts">
          <div>
            <dt>${this.w('export.checksum')} ${instTip(k => this.t(k), this.w('export.checksumTip'))}</dt>
            <dd class="p5-hash qa-sum">${sum}</dd>
          </div>
        </dl>
      </div>
      ${this.#files(files)}
      <div class="ia-row qa-actions">
        ${this.btn('qa-new', 'plus', this.w('export.another'), () => {
          this.step = 1;
          this.job = null;
          this.preview = null;
          this.choice = this.#first(ctx, s);
        })}
      </div>`;
  }

  #files(files: readonly PackFile[]): TemplateResult {
    if (!files.length) return html``;
    return html`<ul class="ia-list qa-files" aria-label=${this.w('export.files')}>
      ${files.map(
        f =>
          html`<li class="ia-row p5-split qa-file">
            <span class="ia-row">${icon('doc')}<b>${f.name}</b></span>
            ${this.btn('qa-save', 'download', this.w('export.save', { name: f.name }), () => {
              saveText(this.ownerDocument, f);
            })}
          </li>`,
      )}
    </ul>`;
  }

  // —— A: run with a preview ——

  #previewView(ctx: InstContext, s: QaSetup, exports: readonly Export[]): TemplateResult {
    const c = this.choice;
    if (!c) return html``;
    const key = this.#key(c);
    const ready = c.termIds.length > 0 && !!c.asOf;
    if (ready && this.preview?.key !== key) void this.#check(ctx, c);
    const p = this.preview?.key === key ? this.preview : null;
    const t = s.templates.find(x => x.id === c.templateId);
    const sections = t?.sections ?? [];
    const job = this.job;
    return html`<div class="qa-preview">
        ${this.#form(s, c)}
        <div class="qa-figures">
          ${
            !ready
              ? html`<p class="ia-muted">${this.w('choose.pickTerm')}</p>`
              : !p || (!p.value && !p.error)
                ? html`<p class="ia-muted" role="status">${this.t('inst.state.loading')}</p>`
                : p.error || !p.value
                  ? html`<p class="ia-err" role="alert">${this.explain(p.error)}</p>`
                  : html`${this.#counts(p.value)}
                      <table class="p5-table qa-fields">
                        <thead>
                          <tr>
                            <th scope="col">${this.w('field.name')}</th>
                            <th scope="col">${this.w('field.value')}</th>
                            <th scope="col">${this.w('field.state')}</th>
                          </tr>
                        </thead>
                        ${sections.map(sec => {
                          const rows = p.value?.fields.filter(f => f.section === sec.id) ?? [];
                          return rows.length
                            ? html`<tbody>
                                <tr class="qa-section">
                                  <th scope="rowgroup" colspan="3">${sec.id} · ${this.local(sec.title)}</th>
                                </tr>
                                ${rows.map(
                                  f =>
                                    html`<tr data-key=${f.key} data-status=${f.status}>
                                      <th scope="row">${this.fieldName(f)}</th>
                                      <td data-label=${this.w('field.value')}>${this.value(f)}</td>
                                      <td data-label=${this.w('field.state')}>
                                        ${this.statusChip(f.status)}${f.status === 'gap' && f.reason ? this.fixLink(ctx, { source: f.source, reason: f.reason }) : nothing}
                                      </td>
                                    </tr>`,
                                )}
                              </tbody>`
                            : nothing;
                        })}
                      </table>
                      <p class="ia-muted qa-sum-line">${this.w('preview.checksum')} ${this.hash(p.value.checksum)}</p>
                      ${this.#cmd.failure('export')}
                      ${
                        job && (job.state === 'queued' || job.state === 'running')
                          ? html`<p class="ia-muted ia-row qa-job" role="status">
                              ${icon('regenerate')}<span>${this.w('export.' + job.state)}</span>
                            </p>`
                          : job?.state === 'done'
                            ? html`<p class="ia-row qa-job" role="status">${icon('done')}<span>${this.w('export.done')}</span></p>
                                ${this.#files(packFiles(job.result))}`
                            : html`<div class="ia-row qa-actions">
                                ${this.btn(
                                  'qa-export',
                                  'download',
                                  this.w(p.value.manifest.gaps.some(g => g.required) ? 'export.anyway' : 'export.run'),
                                  () => void this.#export(ctx, c),
                                  { main: true, disabled: !!this.#cmd.busy },
                                )}
                              </div>`
                      }`
          }
        </div>
      </div>
      ${
        exports.length
          ? html`<h2 class="p5-h">${this.w('history.recent')}</h2>
              ${this.#historyTable(ctx, s, exports.slice(0, 3))}`
          : nothing
      }`;
  }

  // —— B: history with checksums ——

  #history(ctx: InstContext, s: QaSetup, exports: readonly Export[]): TemplateResult {
    return exports.length
      ? html`<p class="p5-sub">${this.w('history.lead')} ${instTip(k => this.t(k), this.w('history.tip'))}</p>
          ${this.#historyTable(ctx, s, exports)}`
      : html`<p class="ia-muted qa-history-none">${this.w('history.none')}</p>`;
  }

  #historyTable(ctx: InstContext, s: QaSetup, exports: readonly Export[]): TemplateResult {
    const tpl = (id: string): Template | undefined => s.templates.find(t => t.id === id);
    const prog = (id: string): string => {
      const p = s.programmes.find(x => x.id === id);
      return p ? p.code : id;
    };
    const terms = (ids: readonly string[]): string => this.i18n.format.list(ids.map(id => s.terms.find(t => t.id === id)?.name ?? id));
    return html`<table class="p5-table qa-history">
      <thead>
        <tr>
          <th scope="col">${this.w('history.when')}</th>
          <th scope="col">${this.w('history.what')}</th>
          <th scope="col">${this.w('export.checksum')}</th>
          <th scope="col"><span class="ia-vh">${this.w('history.actions')}</span></th>
        </tr>
      </thead>
      <tbody>
        ${exports.map(x => {
          const again = this.#remade.get(x.id);
          return html`<tr data-export=${x.id}>
            <th scope="row">${this.day(x.requestedAt)}</th>
            <td data-label=${this.w('history.what')}>
              <b>${this.templateName(tpl(x.templateId), x.templateId)}</b> · ${prog(x.programmeId)}<br /><span class="ia-muted"
                >${terms(x.termIds)} · ${this.w('history.asOf', { day: this.day(x.asOf) })} ·
                ${this.w('count.fields', { n: x.fields })}</span
              >
            </td>
            <td data-label=${this.w('export.checksum')}>
              ${this.hash(x.checksum)}
              ${
                again
                  ? html`<span class="p5-chip ${again.same ? 'p5-ok' : 'p5-warn'} qa-same" role="status"
                      >${this.w(again.same ? 'history.same' : 'history.changed')}</span
                    >`
                  : nothing
              }
            </td>
            <td>
              <div class="ia-row qa-row-actions">
                ${this.btn(
                  'qa-remake',
                  'regenerate',
                  this.#cmd.busy === 'remake:' + x.id ? this.t('inst.state.loading') : this.w('history.remake'),
                  () => void this.#remake(ctx, x),
                  { disabled: !!this.#cmd.busy },
                )}
                ${this.btn('qa-again', 'redo', this.w('history.again'), () => {
                  this.#again(x);
                })}
              </div>
              ${this.#cmd.failure('remake:' + x.id)} ${again ? this.#files(again.files) : nothing}
            </td>
          </tr>`;
        })}
      </tbody>
    </table>`;
  }
}
