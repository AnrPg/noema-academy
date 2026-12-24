/**
 * One term of the pedagogy catalogue (UI-3, docs/adr/055). The owner's layouts (phase 3 choices):
 *  · "One term · B · Tabs": the name with its axis (a link), sub-axis and evidence, then Summary · Needs · Used by · Names
 *    as tabs (`?tab=` opens one, and a tab chosen writes it there); Suggest a correction and Copy link under the title's ⋮;
 *  · "Propose a correction · A · Form under the term, my proposals": "Suggest a correction" folds open at the end of the
 *    term (the ⋮ entry and `?fix=1` open it), and "My proposals" lists the person's proposals with where each stands.
 * Data: pedagogy.get_term, pedagogy.list_axes (the axis's and the field's names), pedagogy.list_my_corrections (and a
 * term's name for a proposal on another term, pedagogy.get_term), pedagogy.propose_correction.
 */
import { html, nothing, type TemplateResult } from 'lit';
import type {
  PedagogyGetTermOutput,
  PedagogyListAxesOutput,
  PedagogyListMyCorrectionsOutput,
  PedagogyProposeCorrectionInput,
} from '../../../contracts/generated/ops-sdk.ts';
import { icon } from '../../../ui/kit/icons.ts';
import { instLoading, InstLoad, instMenu, instTip } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import { btn, CatalogScreen, type CatTexts } from './inst-base.ts';

type Proposal = PedagogyListMyCorrectionsOutput['items'][number];
type Field = PedagogyProposeCorrectionInput['field'];
type Lang = NonNullable<PedagogyProposeCorrectionInput['lang']>;

const TABS = ['summary', 'needs', 'used', 'names'] as const;
/** what a person may correct on a term (src/contracts/pedagogy.ts CORRECTION_FIELDS_OF.term) */
export const TERM_FIELDS: readonly Field[] = [
  'summary',
  'name',
  'aliases',
  'axis',
  'sub_axis',
  'field',
  'evidence',
  'item_dimensions',
  'other',
];
const LANGS: readonly Lang[] = ['en', 'el', 'ru', 'de', 'fr'];
/** the fields whose text is in one language */
const IN_A_LANGUAGE: ReadonlySet<Field> = new Set(['summary', 'name']);
/** the most other terms whose names the list of proposals reads */
const NAMES_MAX = 30;

interface TermData {
  readonly term: PedagogyGetTermOutput;
  readonly axes: PedagogyListAxesOutput;
}

export class CatalogTerm extends CatalogScreen {
  #data = new InstLoad<TermData>(this, async ctx => {
    const id = ctx.params['term'] ?? '';
    const [term, axes] = await Promise.all([ctx.ops.pedagogyGetTerm({ term: id }), ctx.ops.pedagogyListAxes({})]);
    this.remember({ id: term.term.id, name: term.term.name });
    return { term, axes };
  });
  #mine = new InstLoad(this, ctx => this.#readMine(ctx));
  /** the names of the other terms the proposals are about, by id */
  #names = new Map<string, CatTexts>();
  #tab: string | null = null;
  #fixOpen: boolean | null = null;
  #mineOpen = false;
  #field: Field = 'summary';
  #lang: Lang | null = null;

  async #readMine(ctx: InstContext): Promise<PedagogyListMyCorrectionsOutput> {
    const r = await ctx.ops.pedagogyListMyCorrections({ limit: 100 });
    const here = ctx.params['term'] ?? '';
    const want = [
      ...new Set(r.items.filter(p => p.target === 'term' && p.targetId !== here && !this.#names.has(p.targetId)).map(p => p.targetId)),
    ];
    // the names of the other terms, six at a time (a term that cannot be read keeps its place, named generally)
    for (let i = 0; i < Math.min(want.length, NAMES_MAX); i += 6)
      await Promise.all(
        want.slice(i, Math.min(i + 6, NAMES_MAX)).map(id =>
          ctx.ops.pedagogyGetTerm({ term: id }).then(
            x => this.#names.set(id, x.term.name),
            () => undefined,
          ),
        ),
      );
    return r;
  }

  /** another address (Back, Forward, a link to another term): the tab and the folds start from it again */
  override willUpdate(changed: Map<PropertyKey, unknown>): void {
    super.willUpdate(changed);
    if (changed.has('ctx')) {
      this.#tab = null;
      this.#fixOpen = null;
    }
  }

  override render(): TemplateResult {
    if (!this.ctx) return html``;
    return html`<section class="ia-page ia-cat pc-term-page">
      ${this.loaded(
        this.#data,
        d => {
          const { body, note } = this.withNote(() => this.#body(d));
          return html`${body}${note}`;
        },
        true,
      )}
    </section>`;
  }

  #body(d: TermData): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const term = d.term.term;
    const axis = d.axes.axes.find(a => a.id === term.axis);
    const sub = axis?.subAxes.find(s => s.id === term.subAxis);
    const asked = c.query['tab'] ?? '';
    const tab = this.#tab ?? ((TABS as readonly string[]).includes(asked) ? asked : 'summary');
    const fixOpen = this.#fixOpen ?? c.query['fix'] === '1';
    const tabs = [
      { id: 'summary', label: this.t('inst.pedagogy.cat.term.tab.summary') },
      { id: 'needs', label: this.t('inst.pedagogy.cat.term.tab.needs'), badge: term.itemDimensions.length },
      { id: 'used', label: this.t('inst.pedagogy.cat.term.tab.used'), badge: d.term.templates.length },
      { id: 'names', label: this.t('inst.pedagogy.cat.term.tab.names') },
    ];
    return html`<div class="ia-head">
        <h1 class="pc-name">${this.tx(term.name)}</h1>
        ${instMenu(this.t('inst.pedagogy.cat.term.more'), [
          {
            label: this.t('inst.pedagogy.cat.fix.open'),
            icon: 'edit',
            cls: 'pc-menu-fix',
            run: () => {
              this.#openFix();
            },
          },
          { label: this.t('inst.pedagogy.cat.term.copy'), icon: 'link', cls: 'pc-menu-copy', run: () => void this.#copy() },
        ])}
      </div>
      <p class="ia-row pc-facts">
        ${
          axis
            ? html`<a class="ia-pill pc-axis-link" href=${c.href('catalog.axis', { axis: axis.id })}>${this.axisLine(axis)}</a>`
            : nothing
        }
        ${sub ? html`<a class="ia-pill" href=${c.href('catalog.axis', { axis: term.axis }, { sub: sub.id })}>${this.tx(sub.name)}</a>` : nothing}
        ${this.evidence(term.evidence, term.axis)}
      </p>
      <noema-tabs
        .tabs=${tabs}
        selected=${tab}
        label=${this.plain(term.name)}
        @noema-change=${(e: CustomEvent<{ id: string }>) => {
          this.#tab = e.detail.id;
          this.keepInAddress('catalog.term', { tab: e.detail.id === 'summary' ? undefined : e.detail.id });
          this.requestUpdate();
        }}
      >
        <div slot="summary" class="pc-tabs-panel pc-tab-summary">${this.#summary(d)}</div>
        <div slot="needs" class="pc-tabs-panel pc-tab-needs">${this.#needs(d)}</div>
        <div slot="used" class="pc-tabs-panel pc-tab-used">${this.#used(d)}</div>
        <div slot="names" class="pc-tabs-panel pc-tab-names">${this.#namesTab(d)}</div>
      </noema-tabs>
      <details
        class="pc-fix"
        ?open=${fixOpen}
        @toggle=${(e: Event) => {
          this.#toggled(e, 'fix');
        }}
      >
        <summary>${icon('edit')}<span>${this.t('inst.pedagogy.cat.fix.open')}</span></summary>
        <div class="pc-body">${this.#form(d)}</div>
      </details>
      <details
        class="pc-mine"
        ?open=${this.#mineOpen}
        @toggle=${(e: Event) => {
          this.#toggled(e, 'mine');
        }}
      >
        <summary>${icon('list')}<span>${this.#mineTitle()}</span></summary>
        <div class="pc-body">${this.#mineList(d)}</div>
      </details>`;
  }

  #toggled(e: Event, which: 'fix' | 'mine'): void {
    const open = (e.currentTarget as HTMLDetailsElement).open;
    if (which === 'fix') this.#fixOpen = open;
    else this.#mineOpen = open;
  }

  #openFix(): void {
    this.#fixOpen = true;
    this.requestUpdate();
    void this.updateComplete.then(() => {
      const d = this.querySelector<HTMLDetailsElement>('.pc-fix');
      if (d) d.open = true;
      this.querySelector<HTMLElement>('.pc-fix select[name="field"]')?.focus();
    });
  }

  async #copy(): Promise<void> {
    const c = this.ctx;
    const w = this.ownerDocument.defaultView;
    if (!c || !w) return;
    const link = w.location.origin + w.location.pathname + c.href('catalog.term', { term: c.params['term'] ?? '' });
    try {
      await w.navigator.clipboard.writeText(link);
      c.toast(this.t('inst.pedagogy.cat.term.copied'));
    } catch {
      c.toast(this.t('inst.pedagogy.cat.term.copyFailed'));
    }
  }

  #summary(d: TermData): TemplateResult {
    const term = d.term.term;
    const field = d.axes.fields.find(f => f.id === term.field);
    return html`${
        this.plain(term.summary)
          ? html`<p class="pc-summary">${this.rich(term.summary)}</p>`
          : this.muted(this.t('inst.pedagogy.cat.term.noSummary'))
      }
      <dl class="pc-dl">
        <div>
          <dt>${this.t('inst.pedagogy.cat.term.evidence')}</dt>
          <dd>${this.evidence(term.evidence, term.axis)}</dd>
        </div>
        <div>
          <dt>${this.t('inst.pedagogy.cat.term.field')}</dt>
          <dd>${field ? this.tx(field.name) : term.field}</dd>
        </div>
        ${
          d.term.binding
            ? html`<div>
                <dt>${this.t('inst.pedagogy.cat.term.app')}</dt>
                <dd>${this.t('inst.pedagogy.standing.' + d.term.binding.coverage)}</dd>
              </div>`
            : nothing
        }
      </dl>`;
  }

  #coverage(u: PedagogyGetTermOutput['term']['itemDimensions'][number]): string {
    const n = u.coverage.min ?? 1;
    return this.t('inst.pedagogy.cat.need.' + u.coverage.rule, { n });
  }

  #needs(d: TermData): TemplateResult {
    const uses = d.term.term.itemDimensions;
    if (!uses.length) return this.muted(this.t('inst.pedagogy.cat.need.none'));
    return html`<ul class="ia-list">
        ${uses.map(u => {
          const dim = d.term.dimensions.find(x => x.id === u.dimension);
          const values = (dim?.values ?? []).filter(v => !u.values || u.values.includes(v.id));
          return html`<li class="ia-item pc-dim">
            <span class="pc-split">
              <b>${dim ? this.tx(dim.name) : u.dimension}</b>
              <span class="ia-pill ${u.required ? '' : 'pc-none'}"
                >${this.t(u.required ? 'inst.pedagogy.cat.need.required' : 'inst.pedagogy.cat.need.optional')}</span
              >
            </span>
            <span class="ia-muted">${this.#coverage(u)}</span>
            ${
              values.length
                ? html`<span class="ia-muted"
                    >${this.i18n.format.list(
                      values.map(v => this.plain(v.name)),
                      { type: 'unit' },
                    )}</span
                  >`
                : nothing
            }
          </li>`;
        })}
      </ul>
      <p class="ia-muted">${this.t('inst.pedagogy.cat.need.lead')} ${instTip(k => this.t(k), this.t('inst.pedagogy.cat.need.tip'))}</p>`;
  }

  #used(d: TermData): TemplateResult {
    const list = d.term.templates;
    if (!list.length) return this.muted(this.t('inst.pedagogy.cat.used.none'));
    return html`<ul class="ia-list">
      ${list.map(
        u =>
          html`<li class="ia-item pc-template">
            <span class="pc-split">
              <b class="pc-name">${this.tx(u.name)}</b>
              <span class="ia-pill ${u.mode === 'locked' ? '' : 'pc-none'}">${this.t('inst.pedagogy.cat.used.' + u.mode)}</span>
            </span>
          </li>`,
      )}
    </ul>`;
  }

  #langName(l: string): string {
    try {
      return new Intl.DisplayNames([this.i18n.locale()], { type: 'language' }).of(l) ?? l;
    } catch {
      return l;
    }
  }

  #namesTab(d: TermData): TemplateResult {
    const term = d.term.term;
    const names = LANGS.filter(l => typeof (term.name as CatTexts)[l] === 'string');
    return html`<dl class="pc-dl">
        ${names.map(
          l =>
            html`<div>
              <dt>${this.#langName(l)}</dt>
              <dd lang=${l}>${(term.name as CatTexts)[l]}</dd>
            </div>`,
        )}
      </dl>
      ${
        term.aliases.length
          ? html`<h2 class="pc-sub">${this.t('inst.pedagogy.cat.term.aliases')}</h2>
              <p class="ia-row">${term.aliases.map(a => html`<span class="ia-pill pc-none">${a}</span>`)}</p>`
          : this.muted(this.t('inst.pedagogy.cat.term.noAliases'))
      }`;
  }

  /** what the form starts from for a field: the term's text now (in the language chosen), else nothing */
  #current(d: TermData, field: Field, lang: Lang): string {
    const term = d.term.term;
    if (field === 'name') return (term.name as CatTexts)[lang] ?? '';
    if (field === 'summary') return (term.summary as CatTexts | undefined)?.[lang] ?? '';
    if (field === 'aliases') return term.aliases.join(', ');
    return '';
  }

  #uiLang(): Lang {
    const l = (this.chain[0] ?? 'en').split('-')[0] as Lang;
    return LANGS.includes(l) ? l : 'en';
  }

  #form(d: TermData): TemplateResult {
    const lang = this.#lang ?? this.#uiLang();
    const field = this.#field;
    const busy = this.cmd.busy === 'propose';
    return html`<form
      class="pc-form"
      novalidate
      @submit=${(e: Event) => this.#propose(e, d)}
      @input=${() => {
        this.cmd.clear();
      }}
    >
      <label class="pc-field">
        <span>${this.t('inst.pedagogy.cat.fix.what')}</span>
        <select
          name="field"
          @change=${(e: Event) => {
            this.#field = (e.currentTarget as HTMLSelectElement).value as Field;
            this.requestUpdate();
          }}
        >
          ${TERM_FIELDS.map(f => html`<option value=${f} ?selected=${f === field}>${this.t('inst.pedagogy.cat.fix.field.' + f)}</option>`)}
        </select>
      </label>
      ${
        IN_A_LANGUAGE.has(field)
          ? html`<label class="pc-field">
              <span>${this.t('inst.pedagogy.cat.fix.lang')}</span>
              <select
                name="lang"
                @change=${(e: Event) => {
                  this.#lang = (e.currentTarget as HTMLSelectElement).value as Lang;
                  this.requestUpdate();
                }}
              >
                ${LANGS.map(l => html`<option value=${l} ?selected=${l === lang}>${this.#langName(l)}</option>`)}
              </select>
            </label>`
          : nothing
      }
      <label class="pc-field">
        <span>${this.t('inst.pedagogy.cat.fix.text')}</span>
        <textarea name="proposed" required maxlength="2000" .value=${this.#current(d, field, lang)}></textarea>
      </label>
      <div class="pc-field">
        <span class="ia-row"
          ><label for="pc-why">${this.t('inst.pedagogy.cat.fix.why')}</label
          >${instTip(k => this.t(k), this.t('inst.pedagogy.cat.fix.whyTip'))}</span
        >
        <textarea id="pc-why" name="reason" required maxlength="2000" placeholder=${this.t('inst.pedagogy.cat.fix.whyHint')}></textarea>
      </div>
      ${this.cmd.failure('propose')}
      <div class="ia-actions">
        ${btn(this.t(busy ? 'inst.pedagogy.cat.fix.sending' : 'inst.pedagogy.cat.fix.send'), 'send', undefined, { main: true, cls: 'pc-send' })}
      </div>
    </form>`;
  }

  async #propose(e: Event, d: TermData): Promise<void> {
    e.preventDefault();
    const c = this.ctx;
    const form = e.currentTarget as HTMLFormElement;
    if (!c) return;
    const val = (n: string): string => {
      const el = form.elements.namedItem(n) as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | null;
      return el ? el.value.trim() : '';
    };
    const field = this.#field;
    const proposed = val('proposed');
    const reason = val('reason');
    if (!proposed || proposed === this.#current(d, field, this.#lang ?? this.#uiLang()).trim()) {
      this.cmd.fail('propose', this.t('inst.pedagogy.cat.fix.needText'));
      form.querySelector<HTMLElement>('[name="proposed"]')?.focus();
      return;
    }
    if (!reason) {
      this.cmd.fail('propose', this.t('inst.pedagogy.cat.fix.needWhy'));
      form.querySelector<HTMLElement>('[name="reason"]')?.focus();
      return;
    }
    const input: PedagogyProposeCorrectionInput = {
      target: 'term',
      id: d.term.term.id,
      field,
      proposed,
      reason,
      release: d.term.release.version,
      ...(IN_A_LANGUAGE.has(field) ? { lang: this.#lang ?? this.#uiLang() } : {}),
    };
    const r = await this.cmd.run(
      'propose',
      input,
      key => c.ops.pedagogyProposeCorrection(input, { idempotencyKey: key }),
      err => {
        const o = err as { code?: string; params?: { rule?: string } };
        return o.code === 'input.constraint' && o.params?.rule === 'max_open' ? this.t('inst.pedagogy.cat.fix.maxOpen') : null;
      },
    );
    if (!r) return;
    form.reset();
    this.#field = 'summary';
    this.#lang = null;
    this.#fixOpen = false;
    this.#mineOpen = true;
    c.toast(this.t('inst.pedagogy.cat.fix.sent'));
    await this.#mine.reload();
    this.querySelector<HTMLElement>('.pc-mine > summary')?.focus();
  }

  #mineTitle(): string {
    const v = this.#mine.value;
    return v ? this.t('inst.pedagogy.cat.mine.titleN', { n: v.items.length }) : this.t('inst.pedagogy.cat.mine.title');
  }

  #mineList(d: TermData): TemplateResult {
    const s = this.#mine.state;
    if (s.kind === 'error') return this.failed(s.error, () => void this.#mine.reload());
    const v = this.#mine.value;
    if (!v) return instLoading((k, p) => this.t(k, p));
    if (!v.items.length) return this.muted(this.t('inst.pedagogy.cat.mine.none'));
    const c = this.ctx;
    return html`<ul class="ia-list pc-mine-list">
      ${v.items.map((p: Proposal) => {
        const name = p.target === 'term' ? (p.targetId === d.term.term.id ? d.term.term.name : this.#names.get(p.targetId)) : undefined;
        const tone = p.status === 'approved' ? 'pc-ok' : p.status === 'rejected' ? 'pc-bad' : 'pc-warn';
        const status =
          p.status === 'approved'
            ? this.t('inst.pedagogy.cat.mine.approved', { version: p.release })
            : this.t('inst.pedagogy.cat.mine.' + p.status);
        const title = name ? this.tx(name) : html`${this.t('inst.pedagogy.cat.mine.entry')}`;
        return html`<li class="ia-item pc-prop" data-status=${p.status}>
          <span class="pc-split">
            ${
              c && p.target === 'term' && p.targetId !== d.term.term.id
                ? html`<a class="pc-name" href=${c.href('catalog.term', { term: p.targetId })}>${title}</a>`
                : html`<b class="pc-name">${title}</b>`
            }
            <span class="ia-pill ${tone}">${status}</span>
          </span>
          <span class="ia-muted"
            >${this.t('inst.pedagogy.cat.fix.field.' + p.field)} · ${this.i18n.format.date(p.proposedAt, { dateStyle: 'medium' })}</span
          >
          <span class="pc-proposed">${p.proposed}</span>
        </li>`;
      })}
    </ul>`;
  }
}
