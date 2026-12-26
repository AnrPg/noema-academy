/**
 * #/inst/grades/portfolio (the learner's own) and #/inst/grades/portfolio/:learnerId (a learner's, for the staff who may
 * see them and their guardians) — the portfolio (docs/adr/091, UI-4 "Portfolio", the owner's choice B: a timeline, with
 * the filters of A — kind and starred — and a switch to C, the pieces by goal with the progress on each).
 *
 * The learner curates in their school space (report.add_portfolio_piece, report.update_portfolio_piece: a star, who reads
 * it, remove); the staff comment on pieces shown to the school (report.comment_portfolio_piece); Export saves it as data
 * (report.export_portfolio). Marks are not copied here: an exam piece shows its released result where the reader may.
 */
import { html, nothing, type TemplateResult } from 'lit';
import { icon } from '../../../ui/kit/icons.ts';
import { adoptInstCss, InstLoad, instMenu, type InstMenuItem } from '../../../ui/screens/inst/kit.ts';
import { PIECE_KINDS, PIECE_VISIBILITIES, type PieceKind, type PieceVisibility } from '../../../contracts/grades.ts';
import { download, P4_CSS, shareBar, viewOf, viewSwitch } from '../../analytics/ui/inst-p4.ts';
import { GradesScreen, isStaff } from './inst-common.ts';

export interface WirePiece {
  readonly id: string;
  readonly kind: PieceKind;
  readonly title: string;
  readonly note?: string;
  readonly url?: string | null;
  readonly takenAt: string;
  readonly visibility: PieceVisibility;
  readonly starred: boolean;
  readonly revision: number;
  readonly result?: { readonly total: number; readonly max: number };
  readonly comments?: readonly { readonly id: string; readonly authorId: string; readonly body: string; readonly createdAt: string }[];
}
interface Goal {
  readonly outcome: unknown;
  readonly progress?: { readonly mean: number; readonly mastered: boolean; readonly entries: number };
  readonly pieces: readonly WirePiece[];
}

/** the pieces a filter keeps: a kind (or all), starred only, newest first */
export const filterPieces = (pieces: readonly WirePiece[], kind: string, starred: boolean): WirePiece[] =>
  pieces.filter(p => (!kind || p.kind === kind) && (!starred || p.starred)).sort((a, b) => b.takenAt.localeCompare(a.takenAt));

const outcomeText = (o: unknown): string => {
  if (typeof o === 'string') return o;
  const x = (o ?? {}) as { code?: string; text?: string; id?: string };
  return [x.code, x.text].filter(Boolean).join(' · ') || x.id || '';
};

export class GradesPortfolio extends GradesScreen {
  #kind = '';
  #starred = false;
  #adding = false;
  #data = new InstLoad(this, async ctx => {
    const learnerId = ctx.params['learnerId'] || ctx.person;
    const goals = viewOf(ctx.query, ['timeline', 'goals']) === 'goals';
    const r = await ctx.ops.reportGetPortfolio({
      tenantId: ctx.tenant.id,
      ...(learnerId !== ctx.person ? { learnerId } : {}),
      view: goals ? 'goals' : 'timeline',
    });
    const pieces = (r.pieces ?? []) as unknown as WirePiece[];
    const goalsOut = (r.goals ?? []) as unknown as Goal[];
    await ctx.people.load([learnerId, ...pieces.flatMap(p => (p.comments ?? []).map(x => x.authorId))]);
    return { learnerId: r.learnerId || learnerId, pieces, goals: goalsOut };
  });

  override connectedCallback(): void {
    super.connectedCallback();
    adoptInstCss(this.ownerDocument, 'inst-p4', P4_CSS);
  }

  get #own(): boolean {
    const c = this.ctx;
    return !!c && !c.params['learnerId'] && c.can('learner');
  }

  #go(view: string): void {
    const c = this.ctx;
    if (!c) return;
    const l = c.params['learnerId'];
    const q = view === 'goals' ? { view } : {};
    c.go(l ? c.href('grades.portfolio', { learnerId: l }, q) : c.href('grades.myportfolio', {}, q));
  }

  async #export(learnerId: string): Promise<void> {
    const c = this.ctx;
    if (!c) return;
    await this.command(async () => {
      const r = await c.ops.reportExportPortfolio({ tenantId: c.tenant.id, ...(learnerId !== c.person ? { learnerId } : {}) });
      download(this.ownerDocument, `portfolio-${r.exportedAt.slice(0, 10)}.json`, 'application/json', JSON.stringify(r, null, 2));
      c.toast(this.g('pf.exported'));
    });
  }

  async #add(e: Event): Promise<void> {
    e.preventDefault();
    const c = this.ctx;
    if (!c) return;
    const f = e.target as HTMLFormElement;
    const v = (n: string): string => (f.elements.namedItem(n) as HTMLInputElement | null)?.value.trim() ?? '';
    const url = v('url');
    const day = v('when');
    await this.command(async () => {
      await c.ops.reportAddPortfolioPiece({
        tenantId: c.tenant.id,
        kind: v('kind') as PieceKind,
        title: v('title'),
        ...(v('note') ? { note: v('note') } : {}),
        ...(url ? { url } : {}),
        ...(day ? { takenAt: new Date(day + 'T12:00:00Z').toISOString() } : {}),
        visibility: v('visibility') as PieceVisibility,
        starred: (f.elements.namedItem('starred') as HTMLInputElement | null)?.checked ?? false,
      });
      c.toast(this.g('pf.added'));
      this.#adding = false;
      await this.#data.reload();
    });
  }

  async #update(p: WirePiece, change: { starred?: boolean; visibility?: PieceVisibility; remove?: boolean }): Promise<void> {
    const c = this.ctx;
    if (!c) return;
    await this.command(async () => {
      await c.ops.reportUpdatePortfolioPiece({ tenantId: c.tenant.id, pieceId: p.id, revision: p.revision, ...change });
      if (change.remove) c.toast(this.g('pf.removed'));
      await this.#data.reload();
    });
  }

  async #comment(e: Event, p: WirePiece): Promise<void> {
    e.preventDefault();
    const c = this.ctx;
    const ta = (e.target as HTMLFormElement).elements.namedItem('body') as HTMLTextAreaElement | null;
    const body = ta?.value.trim() ?? '';
    if (!c || !body) return;
    await this.command(async () => {
      await c.ops.reportCommentPortfolioPiece({ tenantId: c.tenant.id, pieceId: p.id, body });
      c.toast(this.g('pf.commented'));
      await this.#data.reload();
    });
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const view = viewOf(c.query, ['timeline', 'goals']);
    return html`<section class="ia-page ia-grades ia-p4 gr-portfolio">
      ${this.#data.render(this.i18n, ({ learnerId, pieces, goals }) => {
        const own = this.#own;
        return html`<div class="ia-head">
            <h1>${own ? this.g('pf.mine') : this.g('pf.title', { learner: this.who(learnerId) })}</h1>
            <span class="ia-actions">
              ${
                own
                  ? html`<button
                      type="button"
                      class="ia-btn gr-primary"
                      data-act="add"
                      @click=${() => {
                        this.#adding = !this.#adding;
                        this.changed();
                        this.requestUpdate();
                      }}
                    >
                      ${icon('plus')}<span>${this.g('pf.add')}</span>
                    </button>`
                  : nothing
              }
              <button type="button" class="ia-btn" data-act="export" ?disabled=${this.busy} @click=${() => void this.#export(learnerId)}>
                ${icon('download')}<span>${this.g('pf.export')}</span>
              </button>
            </span>
          </div>
          ${this.#adding && own ? this.#form() : nothing}
          ${viewSwitch(
            this.g('pf.views'),
            [
              { key: 'timeline', label: this.g('pf.view.timeline') },
              { key: 'goals', label: this.g('pf.view.goals') },
            ],
            view,
            v => {
              this.#go(v);
            },
          )}
          ${this.errorView()} ${view === 'goals' ? this.#goals(goals) : this.#timeline(pieces, own)}`;
      })}
    </section>`;
  }

  #form(): TemplateResult {
    return html`<form
      class="ia-card p4-form gr-pform"
      @submit=${(e: Event) => void this.#add(e)}
      @input=${() => {
        this.changed();
      }}
    >
      <div class="p4-grid2">
        <div class="p4-field">
          <label for="pf-kind">${this.g('pf.kind')}</label>
          <select id="pf-kind" name="kind">
            ${PIECE_KINDS.filter(k => k === 'project' || k === 'evidence').map(k => html`<option value=${k}>${this.t('inst.grades.piece.kind.' + k)}</option>`)}
          </select>
        </div>
        <div class="p4-field"><label for="pf-when">${this.g('pf.when')}</label><input id="pf-when" name="when" type="date" /></div>
      </div>
      <div class="p4-field">
        <label for="pf-title">${this.g('pf.pieceTitle')}</label><input id="pf-title" name="title" required maxlength="200" />
      </div>
      <div class="p4-field">
        <label for="pf-note">${this.g('pf.note')}</label><textarea id="pf-note" name="note" maxlength="2000"></textarea>
      </div>
      <div class="p4-field">
        <label for="pf-url">${this.g('pf.url')}</label
        ><input id="pf-url" name="url" type="url" pattern="https://.*" placeholder="https://" />
      </div>
      <div class="p4-field">
        <label for="pf-vis">${this.g('pf.who')}</label>
        <select id="pf-vis" name="visibility">
          ${PIECE_VISIBILITIES.map(v => html`<option value=${v}>${this.t('inst.grades.piece.visibility.' + v)}</option>`)}
        </select>
      </div>
      <label class="p4-check"><input type="checkbox" name="starred" /><span>${this.g('pf.starFirst')}</span></label>
      <div class="ia-actions">
        <button class="ia-btn gr-primary" type="submit" ?disabled=${this.busy}>${icon('check')}<span>${this.g('pf.save')}</span></button>
        <button
          class="ia-btn"
          type="button"
          @click=${() => {
            this.#adding = false;
            this.requestUpdate();
          }}
        >
          ${this.g('cancel')}
        </button>
      </div>
    </form>`;
  }

  #timeline(all: readonly WirePiece[], own: boolean): TemplateResult {
    const pieces = filterPieces(all, this.#kind, this.#starred);
    const chip = (key: string, label: string): TemplateResult =>
      html`<button
        type="button"
        class="ia-btn p4-view"
        data-kind=${key || 'all'}
        aria-pressed=${this.#kind === key ? 'true' : 'false'}
        @click=${() => {
          this.#kind = key;
          this.requestUpdate();
        }}
      >
        ${label}
      </button>`;
    return html`<div class="p4-views" role="group" aria-label=${this.g('pf.filter')}>
        ${chip('', this.g('pf.all'))}${PIECE_KINDS.map(k => chip(k, this.t('inst.grades.piece.kind.' + k)))}
        <button
          type="button"
          class="ia-btn p4-view"
          data-kind="starred"
          aria-pressed=${this.#starred ? 'true' : 'false'}
          @click=${() => {
            this.#starred = !this.#starred;
            this.requestUpdate();
          }}
        >
          ${icon('star')}<span>${this.g('pf.starred')}</span>
        </button>
      </div>
      ${
        pieces.length
          ? html`<ol class="ia-list gr-timeline">
              ${pieces.map(p => this.#piece(p, own))}
            </ol>`
          : html`<p class="ia-muted">${this.g(all.length ? 'pf.noneHere' : own ? 'pf.emptyOwn' : 'pf.empty')}</p>`
      }`;
  }

  #piece(p: WirePiece, own: boolean): TemplateResult {
    const c = this.ctx;
    const staff = !!c && isStaff(c) && !own;
    const menu: InstMenuItem[] = [
      ...PIECE_VISIBILITIES.map(v => ({
        label: this.t('inst.grades.piece.visibility.' + v),
        icon: 'eye' as const,
        current: p.visibility === v,
        run: () => void this.#update(p, { visibility: v }),
      })),
      { label: this.g('pf.remove'), icon: 'trash', cls: 'pf-remove', run: () => void this.#update(p, { remove: true }) },
    ];
    return html`<li class="ia-item" data-piece=${p.id} data-kind=${p.kind}>
      <span class="ia-row">
        ${p.starred ? html`<span class="ia-pill" role="img" aria-label=${this.g('pf.starred')}>${icon('star')}</span>` : nothing}
        <b>${p.title}</b>
        <span class="ia-pill">${this.t('inst.grades.piece.kind.' + p.kind)}</span>
        <span class="ia-muted">${this.date(p.takenAt)}</span>
        ${p.result ? html`<span class="ia-muted">${this.g('pf.result', { total: p.result.total, max: p.result.max })}</span>` : nothing}
      </span>
      ${p.note ? html`<span class="ia-muted">${p.note}</span>` : nothing}
      ${p.url ? html`<a href=${p.url} target="_blank" rel="noopener noreferrer">${this.g('pf.open')}</a>` : nothing}
      ${(p.comments ?? []).map(x => html`<p class="p4-quote gr-pcomment">${x.body} <span class="ia-muted">— ${this.who(x.authorId)}, ${this.date(x.createdAt)}</span></p>`)}
      ${
        own
          ? html`<span class="ia-actions">
              <button
                type="button"
                class="ia-btn"
                data-act="star"
                aria-pressed=${p.starred ? 'true' : 'false'}
                @click=${() => void this.#update(p, { starred: !p.starred })}
              >
                ${icon('star')}<span>${this.g(p.starred ? 'pf.unstar' : 'pf.star')}</span>
              </button>
              <span class="ia-muted">${this.t('inst.grades.piece.visibility.' + p.visibility)}</span>
              ${instMenu(this.g('pf.more'), menu)}
            </span>`
          : nothing
      }
      ${
        staff && p.visibility !== 'self'
          ? html`<form class="gr-cform p4-form" @submit=${(e: Event) => void this.#comment(e, p)}>
              <div class="p4-field">
                <label for=${'pf-c-' + p.id}>${this.g('pf.comment')}</label
                ><textarea id=${'pf-c-' + p.id} name="body" maxlength="2000" required></textarea>
              </div>
              <div class="ia-actions">
                <button class="ia-btn" type="submit" ?disabled=${this.busy}>${icon('send')}<span>${this.g('pf.send')}</span></button>
              </div>
            </form>`
          : nothing
      }
    </li>`;
  }

  #goals(goals: readonly Goal[]): TemplateResult {
    if (!goals.length) return html`<p class="ia-muted">${this.g('pf.noGoals')}</p>`;
    return html`<ul class="ia-list gr-goals">
      ${goals.map(
        g =>
          html`<li class="ia-item">
            ${shareBar(
              outcomeText(g.outcome),
              g.progress ? g.progress.mean / 10_000 : null,
              g.progress ? this.i18n.format.percent(g.progress.mean / 10_000, { maximumFractionDigits: 0 }) : this.g('pf.noProgress'),
            )}
            <span class="ia-muted">${this.g('pf.pieces', { n: g.pieces.length })}</span>
          </li>`,
      )}
    </ul>`;
  }
}

/** the learner's own portfolio, in their school space's Grades */
export class GradesMyPortfolio extends GradesPortfolio {}
