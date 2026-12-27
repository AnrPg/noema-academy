/**
 * What the grades area's screens share (docs/adr/045, 046, 051): the area's stylesheet (every rule under .ia-grades),
 * the gradebook's errors in its own words, the classes' titles, a dashboard tile (a number that opens its source, a pale
 * bar for a share, "hidden" with ⓘ for fewer than five learners) and a share as a thin bar.
 */
import { css, html, nothing, type TemplateResult } from 'lit';
import { styleMap } from 'lit/directives/style-map.js';
import { icon, type IconName } from '../../../ui/kit/icons.ts';
import type { I18n } from '../../../ports/i18n.ts';
import { adoptInstCss, errorText, InstCommand, InstScreen, personName } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import type { ScaleDef } from '../../../contracts/gradebook.ts';
import { toLabel } from '../domain/scales.ts';
import { IN_SCALE, sourceScreen, tileLabel, tileShow, type Tile } from './inst-view.ts';

export type { ScaleDef };

/** The gradebook's rules in the area's words, else the area's general text for the code. */
export function gradeError(i18n: I18n, e: unknown): string {
  const o = typeof e === 'object' && e !== null ? (e as { code?: unknown; params?: { rule?: unknown } }) : {};
  const rule = o.code === 'input.constraint' && typeof o.params?.rule === 'string' ? o.params.rule : '';
  if (rule && i18n.has('inst.grades.err.' + rule)) return i18n.t('inst.grades.err.' + rule);
  return errorText(i18n, e);
}

/** a class's gradebook (narrowed to a learner) with the titles of the classes; the learners' names are loaded too */
export async function bookAndTitles(ctx: InstContext, learnerId?: string) {
  const classId = ctx.params['classId'] ?? '';
  const [book, titles] = await Promise.all([
    ctx.ops.gradeGetGradebook(learnerId ? { tenantId: ctx.tenant.id, classId, learnerId } : { tenantId: ctx.tenant.id, classId }),
    classTitles(ctx),
  ]);
  await ctx.people.load([...book.learners.map(l => l.learnerId), ...(learnerId ? [learnerId] : [])]);
  return { book, titles };
}

/**
 * The titles of the classes the person may list. A guardian lists none: their wards' classes come with their titles in
 * the pending work and the dashboard (`more`), and a class with no known title is "a class", never its id (S3-02).
 */

export async function classTitles(ctx: InstContext): Promise<ReadonlyMap<string, string>> {
  const listed = await ctx.ops.classListSpaces({ tenantId: ctx.tenant.id }).then(
    out => out.spaces.map(x => [x.id, x.title] as const),
    () => [] as const,
  );
  if (!ctx.can('guardian')) return new Map(listed);
  // a guardian lists no classes: the dashboard names their wards' classes (and the person's own) — R2-S3-08
  const named = await ctx.ops.reportGetDashboard({ tenantId: ctx.tenant.id }).then(
    d => [...d.own, ...d.teaching, ...d.wards.flatMap(w => w.classes)].flatMap(k => (k.title ? [[k.classId, k.title] as const] : [])),
    () => [] as const,
  );
  return new Map([...named, ...listed]);
}

/** a link that looks like a button: a line icon and its words */
export const linkBtn = (href: string, ico: IconName, label: string): TemplateResult =>
  html`<a class="ia-btn" href=${href}>${icon(ico)}<span>${label}</span></a>`;

/** a form field: its label, a hint (the control names it with aria-describedby=<id>-h) and the control */
export const field = (id: string, label: string, control: TemplateResult, hint?: string): TemplateResult =>
  html`<div class="gr-field">
    <label for=${id}>${label}</label>${hint ? html`<span class="ia-muted" id=${id + '-h'}>${hint}</span>` : nothing}${control}
  </div>`;

export const isStaff = (ctx: InstContext): boolean => ctx.can('owner', 'admin', 'teacher');

/** A share 0–1 as a thin pale bar (decoration: the number beside it says it). */
export const bar = (ratio: number): TemplateResult =>
  html`<span class="gr-bar" aria-hidden="true"><i style=${styleMap({ '--gr-w': `${Math.round(ratio * 100)}%` })}></i></span>`;

/** One tile of a dashboard: its label, its number as a link to its source, and ⓘ saying where the number comes from. */
export function tileView(
  t: I18n['t'],
  i18n: I18n,
  ctx: InstContext,
  tile: Tile,
  how: { readonly mine?: boolean; readonly scale?: ScaleDef | undefined } = {},
): TemplateResult {
  const label = tileLabel(tile.key, how.mine);
  const name = t(label.key, label.params);
  const show = tileShow(tile);
  const to = sourceScreen(tile.source);
  const href = to ? ctx.href(to.screen, to.params, to.query) : null;
  const scale = show.kind === 'ratio' && IN_SCALE.has(tile.key) ? how.scale : undefined;
  const graded = scale !== undefined && tile.value !== undefined;
  const value =
    scale !== undefined && tile.value !== undefined
      ? toLabel(scale, tile.value)
      : show.kind === 'ratio'
        ? i18n.format.percent(show.ratio, { maximumFractionDigits: 0 })
        : show.kind === 'count'
          ? show.of === undefined
            ? i18n.format.number(show.n)
            : t('inst.grades.tile.of', { n: show.n, of: show.of })
          : t(show.kind === 'small_cell' ? 'inst.grades.tile.hidden' : 'inst.grades.tile.noData');
  const about =
    show.kind === 'small_cell'
      ? t('inst.grades.tile.smallCell')
      : t('inst.grades.tile.source', { formula: t('inst.grades.formula.' + tile.source.formula), records: tile.source.records });
  const quiet = show.kind === 'small_cell' || show.kind === 'no_data';
  return html`<li class="gr-tile" data-key=${tile.key}>
    <span class="gr-tile-head"><span class="ia-muted">${name}</span><noema-tip topic=${name}>${about}</noema-tip></span>
    ${
      href && !quiet
        ? html`<a class="gr-num" href=${href} aria-label=${t('inst.grades.tile.link', { name, value })}>${value}</a>`
        : html`<span class=${quiet ? 'gr-num gr-quiet' : 'gr-num'}>${value}</span>`
    }
    ${show.kind === 'ratio' && !graded ? bar(show.ratio) : nothing}
  </li>`;
}

// prettier-ignore
export const GRADES_CSS = css`
.ia-grades .gr-tiles{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,164px),1fr));gap:8px;margin:0;padding:0;list-style:none}
/* a tile's name keeps its words whole (el "Βαθμολογημένοι", "Εκπρόθεσμες" were cut at 124 px: round 2 S3-R2-08) */
.ia-grades .gr-tile-head>.ia-muted{min-width:0;overflow-wrap:normal;word-break:normal}
.ia-grades .gr-tile{display:grid;align-content:start;gap:4px;min-width:0;padding:10px 12px;border:1px solid var(--ia-line);border-radius:12px;background:var(--ia-paper)}
.ia-grades .gr-tile-head{display:flex;align-items:flex-start;justify-content:space-between;gap:4px;min-width:0}
.ia-grades .gr-num{font-size:1.3rem;font-weight:600;color:var(--ia-ink);text-decoration:none}
.ia-grades a.gr-num{color:var(--ia-acc);min-height:24px}
.ia-grades a.gr-num:hover{text-decoration:underline}
.ia-grades .gr-quiet{font-size:.95rem;font-weight:400;color:var(--ia-ink2)}
.ia-grades .gr-bar{display:block;block-size:4px;border-radius:2px;background:var(--ia-line);overflow:hidden}
.ia-grades .gr-bar i{display:block;block-size:100%;inline-size:var(--gr-w,0%);background:var(--ia-acc);opacity:.45}
.ia-grades a:focus-visible,.ia-grades .gr-field :focus-visible{outline:2px solid var(--ia-acc);outline-offset:2px}
.ia-grades .gr-sec{display:grid;gap:10px}
.ia-grades a.ia-btn{text-decoration:none}
.ia-grades .gr-form{display:grid;gap:12px;max-width:560px}
.ia-grades .gr-known{border:1px solid var(--ia-line);border-radius:10px;padding:8px 12px;display:flex;flex-wrap:wrap;gap:4px 16px;min-width:0}
.ia-grades .gr-known legend{padding:0 4px}
.ia-grades .gr-check{display:inline-flex;align-items:center;gap:6px;min-height:24px;overflow-wrap:anywhere}
.ia-grades .gr-field{display:grid;gap:4px;min-width:0}
.ia-grades .gr-field input,.ia-grades .gr-field select,.ia-grades .gr-field textarea{min-height:44px;max-width:100%;min-width:0;padding:6px 10px;border:1px solid var(--ia-line);border-radius:10px;background:var(--ia-paper);color:var(--ia-ink);font:inherit}
.ia-grades .gr-cats{display:grid;gap:8px;margin:0;padding:0;list-style:none}
.ia-grades .gr-cat{display:grid;grid-template-columns:minmax(0,1fr) 88px auto;gap:8px;align-items:end}
.ia-grades .gr-err{color:var(--err-text,#a3262f)}
.ia-grades .ia-btn.gr-primary{border-color:var(--ia-acc);color:var(--ia-acc)}
.ia-grades .ia-btn[disabled]{opacity:.55;cursor:default}
.ia-grades .gr-book{container-type:inline-size}
.ia-grades .gr-book table{inline-size:100%;border-collapse:collapse}
.ia-grades .gr-book th,.ia-grades .gr-book td{padding:8px 6px;border-block-end:1px solid var(--ia-line);text-align:start;vertical-align:top}
.ia-grades .gr-book thead th{color:var(--ia-ink2);font-weight:500;font-size:.85rem}
@container (max-width:560px){
.ia-grades .gr-book thead{display:none}
.ia-grades .gr-book tr{display:grid;gap:2px;margin-block-end:8px;padding:10px 12px;border:1px solid var(--ia-line);border-radius:12px}
.ia-grades .gr-book td,.ia-grades .gr-book tbody th{display:flex;flex-wrap:wrap;justify-content:space-between;gap:6px;padding:2px 0;border:0}
.ia-grades .gr-book td[data-label]::before{content:attr(data-label);color:var(--ia-ink2)}}
.ia-grades .gr-ok{background:var(--ok-soft,#e7f4ec);color:var(--ok-text,#1d6b3c)}
.ia-grades .gr-warn{background:var(--warn-soft,#fbf0dc);color:var(--warn-text,#7a4b00)}
.ia-grades button.gr-wpill{min-height:32px;border:1px solid transparent;font:inherit;font-size:.8rem;cursor:pointer}
.ia-grades button.gr-wpill[aria-expanded='true']{border-color:currentColor}
.ia-grades button.gr-wpill:focus-visible{outline:2px solid var(--ia-acc);outline-offset:2px}
.ia-grades .gr-wpanel{gap:10px;background:var(--bg,#f6f4ef)}
.ia-grades .gr-reasons{margin:0;padding-inline-start:18px;display:grid;gap:4px}
.ia-grades .gr-wcol{white-space:nowrap}
.ia-grades .gr-linkish{padding:0;border:0;background:none;color:var(--ia-acc);font:inherit;text-align:start;cursor:pointer;min-height:24px;overflow-wrap:anywhere}
.ia-grades .gr-linkish:focus-visible{outline:2px solid var(--ia-acc);outline-offset:2px}
.ia-grades dl.gr-facts{display:flex;flex-wrap:wrap;gap:8px 20px;margin:0}
.ia-grades dl.gr-facts div{display:grid;min-width:0}
.ia-grades dl.gr-facts dt{color:var(--ia-ink2);font-size:.85rem}
.ia-grades dl.gr-facts dd{margin:0;font-weight:600}
.ia-grades .gr-side{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr));gap:12px;min-width:0}
.ia-grades .gr-only svg.i{inline-size:14px;block-size:14px;vertical-align:-2px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
`;

/** The base of the area's screens: the kit's InstScreen with the area's own sheet. */
export class GradesScreen extends InstScreen {
  override connectedCallback(): void {
    super.connectedCallback();
    adoptInstCss(this.ownerDocument, 'inst-grades', GRADES_CSS);
  }

  /**
   * the screen's commands through the kit's InstCommand (R2-S3-05): the form's state is the command's input — a change of
   * the form (changed()) is another input, so another key; the same form sent again after a lost answer keeps its key
   */
  #cmd = new InstCommand(this);
  #form = 0;

  /** a command of the screen: one idempotency key while the person retries the same thing, forgotten on success or a change */
  protected async command(run: (idempotencyKey: string) => Promise<void>): Promise<void> {
    await this.#cmd.run('save', this.#form, run, e => gradeError(this.i18n, e));
  }

  /** the person changed the form: another command (a new key), and the last error goes */
  protected changed(): void {
    this.#form++;
    this.#cmd.clear();
  }

  protected fail(text: string): void {
    this.#cmd.fail('save', text);
  }

  protected get busy(): boolean {
    return !!this.#cmd.busy;
  }

  /** the command's error, in the area's words */
  protected errorView(): TemplateResult | typeof nothing {
    const f = this.#cmd.failed;
    return f ? html`<p class="ia-err gr-err" role="alert">${f.text}</p>` : nothing;
  }

  /** a word of the area: g('board.title') is inst.grades.board.title */
  protected g(key: string, params?: Record<string, string | number>): string {
    return this.t('inst.grades.' + key, params);
  }

  protected date(x: string): string {
    return this.i18n.format.date(x, { dateStyle: 'medium' });
  }

  protected passPill(passes: boolean | undefined): TemplateResult | typeof nothing {
    return passes === undefined
      ? nothing
      : html`<span class=${passes ? 'ia-pill gr-ok' : 'ia-pill gr-warn'}>${this.g(passes ? 'passes' : 'fails')}</span>`;
  }

  /** a class's title (the one the server sent with it, else the listed one), else "a class" — never its id */
  protected classTitle(titles: ReadonlyMap<string, string> | undefined, classId: string, title?: string): string {
    return title || titles?.get(classId) || this.g('aClass');
  }

  /** a person's name, "you", or "unnamed" — never an id */
  protected who(id: string | null | undefined): string {
    return this.ctx ? personName(this.ctx, this.t.bind(this), id) : '';
  }
}
