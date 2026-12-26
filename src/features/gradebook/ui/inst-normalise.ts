/**
 * #/inst/grades/class/:classId/normalise — normalisation of one assessment's grades (docs/adr/091, UI-4 "Normalisation",
 * the owner's choice B: the table of raw and adjusted grades, the method above it). The assessment is a category of the
 * gradebook over a span of days (one grade each); the method a z or T score, the percentile rank, a curve (add, scale the
 * best to a top, root) or IRT (Rasch's partial credit or 2PL over an exam's item responses). Preview first
 * (grade.preview_normalisation keeps nothing), Apply (grade.apply_normalisation), and every run stays in the history below,
 * where it is undone with a reason (grade.revert_normalisation). Raw grades never change.
 */
import { html, nothing, type TemplateResult } from 'lit';
import { icon } from '../../../ui/kit/icons.ts';
import { adoptInstCss, InstLoad, instTip } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import type { NormMethod, NormParams } from '../../../contracts/grades.ts';
import { P4_CSS } from '../../analytics/ui/inst-p4.ts';
import { classTitles, GradesScreen } from './inst-common.ts';

const DAY = 86_400_000;
/** the choices of the method's list: a method and the part of its parameters the choice fixes */
export const METHOD_CHOICES: readonly { readonly key: string; readonly method: NormMethod; readonly params: NormParams }[] = [
  { key: 't', method: 't', params: {} },
  { key: 'z', method: 'z', params: {} },
  { key: 'percentile', method: 'percentile', params: {} },
  { key: 'curve_add', method: 'curve', params: { curve: 'add' } },
  { key: 'curve_top', method: 'curve', params: { curve: 'top' } },
  { key: 'curve_root', method: 'curve', params: { curve: 'root' } },
  { key: 'irt_rasch', method: 'irt', params: { model: 'rasch' } },
  { key: 'irt_2pl', method: 'irt', params: { model: '2pl' } },
];

/** the parameters of a choice with the form's numbers (percent of full marks → basis points) */
export function paramsOf(
  choice: string,
  f: { mean?: string; spread?: string; points?: string; top?: string; exam?: string },
): NormParams | null {
  const c = METHOD_CHOICES.find(x => x.key === choice);
  if (!c) return null;
  const bp = (v: string | undefined): number | undefined => {
    const n = Number(v);
    return v && Number.isFinite(n) && n > 0 ? Math.round(n * 100) : undefined;
  };
  const out: Record<string, unknown> = { ...c.params };
  if (c.method === 'z' || c.method === 't') {
    const m = bp(f.mean),
      s = bp(f.spread);
    if (m !== undefined) out['mean'] = m;
    if (s !== undefined) out['spread'] = s;
  }
  if (choice === 'curve_add') out['points'] = bp(f.points) ?? 500;
  if (choice === 'curve_top') out['top'] = bp(f.top) ?? 10_000;
  if (c.method === 'irt') {
    if (!f.exam) return null;
    out['examId'] = f.exam;
  }
  return out;
}

interface Mark {
  readonly entryId: string;
  readonly learnerId: string;
  readonly raw: number;
  readonly adjusted: number;
  readonly rawLabel?: string;
  readonly adjustedLabel?: string;
}
interface Run {
  readonly id: string;
  readonly scope: { readonly category: string; readonly from?: string; readonly to?: string };
  readonly method: NormMethod;
  readonly params: NormParams;
  readonly summary: { readonly n: number };
  readonly status: 'active' | 'reverted';
  readonly appliedBy: string;
  readonly appliedAt: string;
  readonly revertedAt?: string;
}
interface Preview {
  readonly input: Parameters<InstContext['ops']['gradePreviewNormalisation']>[0];
  readonly marks: readonly Mark[];
  readonly summary: { readonly n?: number; readonly mean?: number; readonly adjustedMean?: number; readonly warnings?: readonly string[] };
  readonly already: number;
}

async function load(ctx: InstContext) {
  const classId = ctx.params['classId'] ?? '';
  const t = ctx.tenant.id;
  const [book, titles, runs, exams] = await Promise.all([
    ctx.ops.gradeGetGradebook({ tenantId: t, classId }),
    classTitles(ctx),
    ctx.ops.gradeGetNormalisation({ tenantId: t, classId }).then(
      r => (r.runs ?? []) as unknown as Run[],
      () => [] as Run[],
    ),
    ctx.ops.assessList({ tenantId: t, classId }).then(
      r => r.exams.filter(x => x.status !== 'cancelled'),
      () => [],
    ),
  ]);
  await ctx.people.load([...book.learners.map(l => l.learnerId), ...runs.map(r => r.appliedBy)]);
  return { book, titles, runs, exams };
}

export class GradesNormalise extends GradesScreen {
  #data = new InstLoad(this, load);
  #choice = 't';
  #preview: Preview | null = null;
  #reverting = '';

  override connectedCallback(): void {
    super.connectedCallback();
    adoptInstCss(this.ownerDocument, 'inst-p4', P4_CSS);
  }

  async #run(e: Event): Promise<void> {
    e.preventDefault();
    const c = this.ctx;
    if (!c) return;
    const f = e.target as HTMLFormElement;
    const v = (n: string): string => (f.elements.namedItem(n) as HTMLInputElement | null)?.value.trim() ?? '';
    const params = paramsOf(this.#choice, { mean: v('mean'), spread: v('spread'), points: v('points'), top: v('top'), exam: v('exam') });
    const method = METHOD_CHOICES.find(x => x.key === this.#choice)?.method ?? 't';
    const from = Date.parse(v('from') + 'T00:00:00Z'),
      to = Date.parse(v('to') + 'T00:00:00Z') + DAY;
    if (!params || !(to > from)) {
      this.fail(this.t(params ? 'inst.grades.problem.scope' : 'inst.grades.problem.params'));
      return;
    }
    const input = {
      tenantId: c.tenant.id,
      scope: {
        classIds: [c.params['classId'] ?? ''],
        category: v('category'),
        from: new Date(from).toISOString(),
        to: new Date(to).toISOString(),
      },
      method,
      params,
    };
    await this.command(async () => {
      const r = await c.ops.gradePreviewNormalisation(input);
      this.#preview = {
        input,
        marks: r.marks as unknown as Mark[],
        summary: r.summary,
        already: r.alreadyNormalised.length,
      };
    });
  }

  async #apply(): Promise<void> {
    const c = this.ctx,
      p = this.#preview;
    if (!c || !p) return;
    await this.command(async () => {
      await c.ops.gradeApplyNormalisation(p.input);
      c.toast(this.g('norm.applied', { n: p.marks.length }));
      this.#preview = null;
      await this.#data.reload();
    });
  }

  async #revert(e: Event, run: Run): Promise<void> {
    e.preventDefault();
    const c = this.ctx;
    if (!c) return;
    const reason = ((e.target as HTMLFormElement).elements.namedItem('reason') as HTMLInputElement | null)?.value.trim() ?? '';
    await this.command(async () => {
      await c.ops.gradeRevertNormalisation({ tenantId: c.tenant.id, runId: run.id, ...(reason ? { reason } : {}) });
      c.toast(this.g('norm.reverted'));
      this.#reverting = '';
      await this.#data.reload();
    });
  }

  #methodWords(m: NormMethod, p: NormParams): string {
    const k = METHOD_CHOICES.find(
      x => x.method === m && (x.params.curve ?? '') === (p.curve ?? '') && (x.params.model ?? '') === (p.model ?? ''),
    )?.key;
    return k ? this.g('norm.choice.' + k) : this.t('inst.grades.method.' + m);
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const classId = c.params['classId'] ?? '';
    const day = (t: number): string => new Date(t).toISOString().slice(0, 10);
    const now = Date.now();
    return html`<section class="ia-page ia-grades ia-p4 gr-norm">
      ${this.#data.render(this.i18n, ({ book, titles, runs, exams }) => {
        const cats = book.gradebook?.categories ?? [];
        const choice = METHOD_CHOICES.find(x => x.key === this.#choice);
        const p = this.#preview;
        return html`<div class="ia-head">
            <h1>${this.g('norm.title', { class: this.classTitle(titles, classId) })}</h1>
            ${p ? html`<span class="ia-pill gr-warn" data-state="preview">${this.g('norm.preview')}</span>` : nothing}
          </div>
          <p class="p4-note">${icon('lock')}<span>${this.g('norm.rawStays')}</span></p>
          <form
            class="p4-form gr-nform"
            @submit=${(e: Event) => void this.#run(e)}
            @change=${() => {
              this.#preview = null;
              this.changed();
            }}
          >
            <div class="p4-grid2">
              <div class="p4-field">
                <label for="gr-ncat">${this.g('norm.category')}</label>
                <select id="gr-ncat" name="category" required>
                  ${cats.map(k => html`<option value=${k.key}>${k.name}</option>`)}
                </select>
              </div>
              <div class="p4-field">
                <label for="gr-nm">${this.g('norm.method')}</label>
                <select
                  id="gr-nm"
                  name="method"
                  @change=${(e: Event) => {
                    this.#choice = (e.target as HTMLSelectElement).value;
                    this.requestUpdate();
                  }}
                >
                  ${METHOD_CHOICES.map(m => html`<option value=${m.key} ?selected=${m.key === this.#choice}>${this.g('norm.choice.' + m.key)}</option>`)}
                </select>
              </div>
              <div class="p4-field">
                <label for="gr-nf">${this.g('reports.from')}</label
                ><input id="gr-nf" name="from" type="date" required .value=${day(now - 60 * DAY)} />
              </div>
              <div class="p4-field">
                <label for="gr-nt">${this.g('reports.to')}</label><input id="gr-nt" name="to" type="date" required .value=${day(now)} />
              </div>
              ${
                choice?.method === 'z' || choice?.method === 't'
                  ? html`<div class="p4-field">
                        <label for="gr-nmean">${this.g('norm.mean')}</label
                        ><input
                          id="gr-nmean"
                          name="mean"
                          type="number"
                          min="0"
                          max="100"
                          step="0.5"
                          placeholder=${choice.method === 't' ? '50' : '50'}
                        />
                      </div>
                      <div class="p4-field">
                        <label for="gr-nsp">${this.g('norm.spread')}</label
                        ><input id="gr-nsp" name="spread" type="number" min="1" max="50" step="0.5" placeholder="10" />
                      </div>`
                  : choice?.key === 'curve_add'
                    ? html`<div class="p4-field">
                        <label for="gr-npts">${this.g('norm.points')}</label
                        ><input id="gr-npts" name="points" type="number" min="1" max="100" step="0.5" value="5" />
                      </div>`
                    : choice?.key === 'curve_top'
                      ? html`<div class="p4-field">
                          <label for="gr-ntop">${this.g('norm.top')}</label
                          ><input id="gr-ntop" name="top" type="number" min="1" max="100" step="0.5" value="100" />
                        </div>`
                      : choice?.method === 'irt'
                        ? html`<div class="p4-field">
                            <label for="gr-nex">${this.g('norm.exam')}</label>
                            <select id="gr-nex" name="exam" required>
                              <option value="">${this.g('norm.pickExam')}</option>
                              ${exams.map(x => html`<option value=${x.id}>${x.title}</option>`)}
                            </select>
                          </div>`
                        : nothing
              }
            </div>
            ${choice?.method === 'irt' ? html`<p class="ia-muted">${this.g('norm.irtNote')}</p>` : nothing} ${this.errorView()}
            <div class="ia-actions">
              <button class="ia-btn" type="submit" data-act="preview" ?disabled=${this.busy || !cats.length}>
                ${icon('eye')}<span>${this.g('norm.doPreview')}</span>
              </button>
            </div>
          </form>
          ${p ? this.#table(p) : nothing}
          <h2>${this.g('norm.history')}</h2>
          ${
            runs.length
              ? html`<ul class="ia-list gr-runs">
                  ${runs.map(r => this.#runView(r, cats))}
                </ul>`
              : html`<p class="ia-muted">${this.g('norm.noRuns')}</p>`
          }`;
      })}
    </section>`;
  }

  #table(p: Preview): TemplateResult {
    const lab = (x: number, l?: string): string => l ?? this.i18n.format.percent(x / 10_000, { maximumFractionDigits: 1 });
    return html`<div class="p4-sec gr-npreview">
      ${p.already ? html`<p class="ia-err" role="alert">${this.t('inst.grades.problem.already_normalised')}</p>` : nothing}
      <div class="p4-table">
        <table>
          <thead>
            <tr>
              <th scope="col">${this.g('book.learner')}</th>
              <th scope="col">${this.g('norm.raw')}</th>
              <th scope="col">${this.g('norm.adjusted')}</th>
            </tr>
          </thead>
          <tbody>
            ${p.marks.map(
              m =>
                html`<tr data-learner=${m.learnerId}>
                  <th scope="row">${this.who(m.learnerId)}</th>
                  <td data-label=${this.g('norm.raw')}>${lab(m.raw, m.rawLabel)}</td>
                  <td data-label=${this.g('norm.adjusted')}><b>${lab(m.adjusted, m.adjustedLabel)}</b></td>
                </tr>`,
            )}
          </tbody>
        </table>
      </div>
      ${(p.summary.warnings ?? []).length ? html`<p class="ia-muted">${this.g('norm.warnings', { n: (p.summary.warnings ?? []).length })}</p>` : nothing}
      <div class="ia-actions">
        <button
          type="button"
          class="ia-btn gr-primary"
          data-act="apply"
          ?disabled=${this.busy || !!p.already}
          @click=${() => void this.#apply()}
        >
          ${icon('check')}<span>${this.g('norm.apply', { n: p.marks.length })}</span>
        </button>
        <button
          type="button"
          class="ia-btn"
          @click=${() => {
            this.#preview = null;
            this.requestUpdate();
          }}
        >
          ${icon('close')}<span>${this.g('cancel')}</span>
        </button>
        ${instTip(k => this.t(k), this.g('norm.applyTip'))}
      </div>
    </div>`;
  }

  #runView(r: Run, cats: readonly { key: string; name: string }[]): TemplateResult {
    const active = r.status === 'active';
    return html`<li class="ia-item" data-run=${r.id} data-status=${r.status}>
      <span class="ia-row"
        ><b>${this.#methodWords(r.method, r.params)}</b
        ><span class=${active ? 'ia-pill gr-ok' : 'ia-pill'}>${this.g('norm.status.' + r.status)}</span></span
      >
      <span class="ia-muted"
        >${this.g('norm.runLine', { category: cats.find(k => k.key === r.scope.category)?.name ?? r.scope.category, who: this.who(r.appliedBy), when: this.date(r.appliedAt), n: r.summary.n })}</span
      >
      ${
        active
          ? this.#reverting === r.id
            ? html`<form class="p4-form" @submit=${(e: Event) => void this.#revert(e, r)}>
                <div class="p4-field">
                  <label for=${'gr-rr-' + r.id}>${this.g('norm.reason')}</label
                  ><input id=${'gr-rr-' + r.id} name="reason" maxlength="1000" />
                </div>
                ${this.errorView()}
                <div class="ia-actions">
                  <button class="ia-btn gr-primary" type="submit" data-act="revert" ?disabled=${this.busy}>
                    ${icon('undo')}<span>${this.g('norm.revert')}</span>
                  </button>
                  <button
                    class="ia-btn"
                    type="button"
                    @click=${() => {
                      this.#reverting = '';
                      this.requestUpdate();
                    }}
                  >
                    ${this.g('cancel')}
                  </button>
                </div>
              </form>`
            : html`<span class="ia-actions"
                ><button
                  type="button"
                  class="ia-btn"
                  data-act="undo"
                  @click=${() => {
                    this.#reverting = r.id;
                    this.changed();
                    this.requestUpdate();
                  }}
                >
                  ${icon('undo')}<span>${this.g('norm.revert')}</span>
                </button></span
              >`
          : nothing
      }
    </li>`;
  }
}
