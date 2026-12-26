/**
 * The base of the reports area's screens (UI-4: docs/adr/095, 096, 097): the kit's InstScreen with the shared sheet of
 * "Grades & reports" (inst-p4.ts) and the area's own, the screen's commands (one idempotency key per action and input),
 * the refusals in the area's words (inst.reports.problem.<rule> and the rules of programme learning, the LRS and the
 * wellbeing alerts), the school's words for its classes and units, and the school's units and terms for the pickers.
 */
import { css, html, nothing, type TemplateResult } from 'lit';
import type { MessageParams } from '../../../ports/i18n.ts';
import { adoptInstCss, errorText, InstCommand, InstScreen, personName } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import { termWord } from '../../../ui/screens/inst/spaces.ts';
import { P4_CSS } from './inst-p4.ts';

const RULE_PREFIXES = [
  'inst.reports.problem.',
  'inst.programme.problem.',
  'inst.lrs.problem.',
  'inst.wellbeing.problem.',
  'inst.grades.problem.',
];

export interface Unit {
  readonly id: string;
  readonly name: string;
  readonly kind: string;
  readonly depth: number;
}
export interface Term {
  readonly id: string;
  readonly name: string;
  readonly startsOn: string;
  readonly endsOn: string;
}

/** the school's units (indented by depth, classes left out) and its terms, the current one first; empty when it has no tree */
export async function unitsAndTerms(ctx: InstContext): Promise<{ units: Unit[]; terms: Term[]; current: string | undefined }> {
  const tree = await ctx.ops.orgGetTree({ tenantId: ctx.tenant.id }).catch(() => null);
  const units = (tree?.units ?? [])
    .filter(u => u.kind !== 'class' && u.status === 'active')
    .map(u => ({ id: u.id, name: u.name, kind: u.kind, depth: u.depth ?? 0 }));
  if (!tree?.rootId) return { units, terms: [], current: undefined };
  const cal = await ctx.ops.orgGetCalendar({ tenantId: ctx.tenant.id, unitId: tree.rootId }).catch(() => null);
  const terms = (cal?.periods ?? [])
    .filter(p => p.kind === 'term')
    .map(p => ({ id: p.id, name: p.name, startsOn: p.startsOn, endsOn: p.endsOn }))
    .sort((a, b) => b.startsOn.localeCompare(a.startsOn));
  return { units, terms, current: cal?.currentTerm ?? terms[0]?.id };
}

// prettier-ignore
export const REPORTS_CSS = css`
.ia-reports .rp-pick{display:flex;flex-wrap:wrap;gap:10px;align-items:end;min-width:0}
.ia-reports .rp-pick .p4-field{flex:1 1 160px}
.ia-reports .rp-primary{border-color:var(--ia-acc);color:var(--ia-acc)}
.ia-reports .ia-btn[disabled]{opacity:.55;cursor:default}
.ia-reports a.ia-btn{text-decoration:none}
.ia-reports .ia-btn svg.i,.ia-reports .ia-muted svg.i{width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
.ia-reports .rp-cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,280px),1fr));gap:12px}
.ia-reports .rp-signals{margin:0;padding-inline-start:18px;display:grid;gap:4px}
.ia-reports .rp-linkish{padding:0;border:0;background:none;color:var(--ia-acc);font:inherit;text-align:start;cursor:pointer;min-height:24px}
.ia-reports .rp-linkish:focus-visible{outline:2px solid var(--ia-acc);outline-offset:2px}
.ia-reports dl.rp-facts{display:flex;flex-wrap:wrap;gap:8px 20px;margin:0}
.ia-reports dl.rp-facts div{display:grid}
.ia-reports dl.rp-facts dt{color:var(--ia-ink2);font-size:.85rem}
.ia-reports dl.rp-facts dd{margin:0;font-weight:600}
.ia-reports ol.rp-steps{margin:0;padding:0;list-style:none;flex-wrap:wrap}
`;

export class ReportsScreen extends InstScreen {
  override connectedCallback(): void {
    super.connectedCallback();
    adoptInstCss(this.ownerDocument, 'inst-p4', P4_CSS);
    adoptInstCss(this.ownerDocument, 'inst-reports', REPORTS_CSS);
  }

  protected cmd = new InstCommand(this);
  #form = 0;

  /** a command: one key while the person retries the same thing; the error in the area's words */
  protected async run(what: string, call: (idempotencyKey: string) => Promise<void>): Promise<boolean> {
    const r = await this.cmd.attempt(what, this.#form, call, e => this.problem(e));
    return r.ok;
  }

  /** the form changed: another command, and the last error goes */
  protected changed(): void {
    this.#form++;
    this.cmd.clear();
  }

  protected failure(...what: string[]): TemplateResult | typeof nothing {
    return this.cmd.failure(...what);
  }

  /** a refusal's words: its rule in the words of the area it belongs to, else the kit's */
  protected problem(e: unknown): string {
    const o = typeof e === 'object' && e !== null ? (e as { code?: unknown; params?: Record<string, unknown> }) : {};
    const rule = o.code === 'input.constraint' && typeof o.params?.['rule'] === 'string' ? o.params['rule'] : '';
    const params: MessageParams = {
      min: 5,
      maxDays: 60,
      classWord: this.word('class').toLowerCase(),
      unitWord: this.word('unit').toLowerCase(),
      ...Object.fromEntries(Object.entries(o.params ?? {}).filter(([, v]) => typeof v === 'string' || typeof v === 'number')),
    };
    if (rule) for (const p of RULE_PREFIXES) if (this.i18n.has(p + rule)) return this.t(p + rule, params);
    return errorText(this.i18n, e);
  }

  /** the school's word for a term (class, classes, unit …) */
  protected word(term: string): string {
    return termWord(this.i18n, term, this.ctx?.tenant.kind, this.i18n.locale());
  }

  /** a word of the area: r('school.title') is inst.reports.school.title */
  protected r(key: string, params?: MessageParams): string {
    return this.t('inst.reports.' + key, { classWord: this.word('classes'), unitWord: this.word('unit'), ...params });
  }

  protected date(x: string): string {
    return this.i18n.format.date(x, { dateStyle: 'medium' });
  }

  protected pct(ratio: number): string {
    return this.i18n.format.percent(ratio, { maximumFractionDigits: 0 });
  }

  protected who(id: string | null | undefined): string {
    return this.ctx ? personName(this.ctx, this.t.bind(this), id) : '';
  }

  /** the unit and term pickers (absent: the school has no tree or no term) */
  protected pickers(
    d: { units: readonly Unit[]; terms: readonly Term[] },
    unit: string,
    term: string,
    pick: (unit: string, term: string) => void,
  ): TemplateResult {
    return html`<div class="rp-pick">
      ${
        d.units.length
          ? html`<div class="p4-field">
              <label for="rp-unit">${this.word('unit')}</label>
              <select
                id="rp-unit"
                @change=${(e: Event) => {
                  pick((e.target as HTMLSelectElement).value, term);
                }}
              >
                ${d.units.map(u => html`<option value=${u.id} ?selected=${u.id === unit}>${'\u2003'.repeat(Math.min(u.depth, 4))}${u.name}</option>`)}
              </select>
            </div>`
          : nothing
      }
      ${
        d.terms.length
          ? html`<div class="p4-field">
              <label for="rp-term">${this.r('term')}</label>
              <select
                id="rp-term"
                @change=${(e: Event) => {
                  pick(unit, (e.target as HTMLSelectElement).value);
                }}
              >
                ${d.terms.map(x => html`<option value=${x.id} ?selected=${x.id === term}>${x.name}</option>`)}
              </select>
            </div>`
          : nothing
      }
    </div>`;
  }
}
