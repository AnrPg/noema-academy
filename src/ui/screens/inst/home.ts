/**
 * #/inst — the area's overview (docs/adr/054): the tenant now chosen and the person's roles in it, then what waits for
 * them there as tiles, each a count that opens its list — the nav's badges (unread notifications), the work to grade, to
 * hand in or late (report.get_pending_work), the assistant's actions to approve (audit.list_oversight, for the people who
 * decide them) and the next private lesson in a tutoring practice or centre (tutor.list_bookings for a tutor,
 * tutor.list_my_clients for a learner or guardian). A tile of nothing is left out. Every section the person sees is
 * folded below ("All sections"). Between them, the features' own parts of Today (screens marked `today`, which the area
 * hands over as `parts`, docs/adr/073 §Today): the lessons a teacher taught today, to reflect on (docs/adr/099).
 */
import { css, html, nothing, type TemplateResult } from 'lit';
import { icon } from '../../kit/icons.ts';
import { adoptInstCss, instEmpty, InstLoad, InstScreen } from './kit.ts';
import type { InstContext, InstScreenDef } from './registry.ts';

const DAY = 86_400_000;

interface Waiting {
  readonly toGrade: number;
  readonly due: number;
  readonly late: number;
  readonly approve: number;
  readonly next: string | null;
}

/** what the overview reads; a part the person may not read is left out (its screen says why) */
async function waiting(ctx: InstContext, now: number, oversight: boolean): Promise<Waiting> {
  const tenantId = ctx.tenant.id;
  const tutoring = ctx.tenant.kind === 'tutor' || ctx.tenant.kind === 'centre';
  const work = ctx.can('owner', 'admin', 'teacher', 'learner')
    ? ctx.ops.reportGetPendingWork({ tenantId }).catch(() => null)
    : Promise.resolve(null);
  const approve = oversight
    ? ctx.ops.auditListOversight({ tenantId }).then(
        r => r.items.length,
        () => 0,
      )
    : Promise.resolve(0);
  const lesson: Promise<string | null> = !tutoring
    ? Promise.resolve(null)
    : ctx.can('owner', 'admin', 'teacher')
      ? ctx.ops
          .tutorListBookings({ tenantId, from: new Date(now).toISOString(), to: new Date(now + 14 * DAY).toISOString() })
          .then(
            r =>
              r.items
                .filter(b => b.status === 'confirmed')
                .map(b => b.startsAt)
                .sort()[0] ?? null,
          )
          .catch(() => null)
      : ctx.ops
          .tutorListMyClients({ tenantId })
          .then(
            r =>
              r.items
                .map(c => c.nextBooking?.startsAt)
                .filter((x): x is string => !!x)
                .sort()[0] ?? null,
          )
          .catch(() => null);
  const [w, next, toApprove] = await Promise.all([work, lesson, approve]);
  const sum = (k: 'toGrade' | 'open' | 'late'): number => (w?.teaching ?? []).reduce((n, c) => n + c.counts[k], 0);
  return {
    toGrade: sum('toGrade'),
    due: (w?.own.counts.open ?? 0) + (w?.own.reviews.length ?? 0),
    late: (w?.own.counts.late ?? 0) + (w?.own.counts.missing ?? 0),
    approve: toApprove,
    next,
  };
}

const HOME_CSS = css`
  .ia-home .ia-tiles {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 132px), 1fr));
    gap: 8px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .ia-home .ia-tile {
    display: grid;
    gap: 2px;
    height: 100%;
    min-height: 76px;
    padding: 10px 12px;
    border: 1px solid var(--ia-line);
    border-radius: 12px;
    background: var(--ia-paper);
    color: inherit;
    text-decoration: none;
  }
  .ia-home a.ia-tile:hover,
  .ia-home a.ia-tile:focus-visible {
    border-color: var(--ia-acc);
  }
  .ia-home a.ia-tile:focus-visible,
  .ia-home summary:focus-visible,
  .ia-home .ia-sections a:focus-visible {
    outline: 2px solid var(--ia-acc);
    outline-offset: 2px;
  }
  .ia-home .ia-tile b {
    font-size: 1.35rem;
    font-weight: 600;
    line-height: 1.2;
  }
  .ia-home .ia-tile span {
    color: var(--ia-ink2);
    font-size: 0.85rem;
  }
  .ia-home details {
    padding: 0 12px;
    border: 1px solid var(--ia-line);
    border-radius: 12px;
  }
  .ia-home details[open] {
    padding-block-end: 12px;
  }
  .ia-home summary {
    display: flex;
    align-items: center;
    gap: 6px;
    min-height: 44px;
    color: var(--ia-acc);
    cursor: pointer;
  }
  .ia-home .ia-sections {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .ia-home .ia-sections a {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 44px;
    padding: 0 12px;
    border-radius: 999px;
    color: var(--ia-ink2);
    text-decoration: none;
  }
  .ia-home .ia-sections a:hover {
    background: var(--ia-soft);
    color: var(--ia-acc);
  }
`;

export class NoemaInstHome extends InstScreen {
  static override properties = {
    ...InstScreen.properties,
    entries: { attribute: false },
    badges: { attribute: false },
    parts: { attribute: false },
  };
  /** the nav entries the person sees, and their badges' numbers (the area sets them) */
  declare entries: readonly InstScreenDef[];
  declare badges: ReadonlyMap<string, number>;
  /** the features' parts of Today, drawn under the tiles (the area makes them) */
  declare parts: readonly HTMLElement[];
  #data = new InstLoad(this, ctx =>
    waiting(
      ctx,
      this.services.clock.now(),
      this.entries.some(e => e.id === 'admin.oversight'),
    ),
  );

  constructor() {
    super();
    this.entries = [];
    this.badges = new Map();
    this.parts = [];
  }

  override connectedCallback(): void {
    super.connectedCallback();
    adoptInstCss(this.ownerDocument, 'inst-home', HOME_CSS);
  }

  /** a tile: the count (or the time) big, its words below; it opens its list */
  #tile(value: string, words: string, href: string | null, cls: string): TemplateResult {
    const body = html`<b>${value}</b><span>${words}</span>`;
    return html`<li>
      ${href ? html`<a class="ia-tile ${cls}" href=${href}>${body}</a>` : html`<span class="ia-tile ${cls}">${body}</span>`}
    </li>`;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const has = (id: string): boolean => this.entries.some(e => e.id === id);
    const board = has('grades.board') ? c.href('grades.board') : null;
    const n = (x: number): string => this.i18n.format.number(x);
    const body = this.#data.render(this.i18n, w => {
      const tiles: TemplateResult[] = [];
      if (w.next)
        tiles.push(
          this.#tile(
            this.i18n.format.date(w.next, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }),
            this.t('inst.home.tile.next'),
            has('tutor.calendar') ? c.href('tutor.calendar') : has('tutor.mine') ? c.href('tutor.mine') : null,
            'ia-t-next',
          ),
        );
      if (w.toGrade) tiles.push(this.#tile(n(w.toGrade), this.t('inst.home.tile.toGrade', { n: w.toGrade }), board, 'ia-t-grade'));
      if (w.due)
        tiles.push(
          this.#tile(n(w.due), this.t('inst.home.tile.due', { n: w.due }), has('assign.mine') ? c.href('assign.mine') : board, 'ia-t-due'),
        );
      if (w.late) tiles.push(this.#tile(n(w.late), this.t('inst.home.tile.late', { n: w.late }), board, 'ia-t-late'));
      for (const e of this.entries) {
        const k = this.badges.get(e.id) ?? 0;
        const b = e.nav?.badge;
        if (k > 0 && b) tiles.push(this.#tile(n(k), this.t(b.tile ?? e.nav.label, { n: k }), c.href(e.id), 'ia-t-badge'));
      }
      if (w.approve && has('admin.oversight'))
        tiles.push(this.#tile(n(w.approve), this.t('inst.home.tile.approve', { n: w.approve }), c.href('admin.oversight'), 'ia-t-approve'));
      return tiles.length
        ? html`<ul class="ia-tiles" aria-label=${this.t('inst.home.lead')}>
            ${tiles}
          </ul>`
        : instEmpty(this.t('inst.home.calm'));
    });
    const sections = this.entries.filter(e => e.area !== 'home' && e.nav);
    const roles = c.tenant.roles.map(r => this.t('inst.role.' + r)).join(' · ');
    return html`<section class="ia-page ia-home">
      <div class="ia-head">
        <h1>${c.tenant.name}</h1>
        <span class="ia-row"
          >${c.tenant.kind ? html`<span class="ia-pill ia-kind">${this.t('inst.kind.' + c.tenant.kind)}</span>` : nothing}${
            roles ? html`<span class="ia-pill ia-role">${roles}</span>` : nothing
          }</span
        >
      </div>
      ${body} ${this.parts}
      ${
        sections.length
          ? html`<details class="ia-all">
              <summary><span class="ia-ico" aria-hidden="true">${icon('cards')}</span>${this.t('inst.home.sections')}</summary>
              <ul class="ia-sections">
                ${sections.map(
                  e =>
                    html`<li>
                      <a href=${c.href(e.id)} data-screen=${e.id}
                        ><span class="ia-ico" aria-hidden="true">${icon(e.nav?.icon ?? 'forward')}</span
                        ><span>${this.t(e.nav?.label ?? e.title)}</span></a
                      >
                    </li>`,
                )}
              </ul>
            </details>`
          : nothing
      }
    </section>`;
  }
}
