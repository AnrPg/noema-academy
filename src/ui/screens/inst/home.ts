/**
 * #/inst — the area's home (docs/adr/054): the tenant now chosen, the person's roles in it, and what is waiting for them
 * there — the nav's badges (unread notifications), the work to grade or to hand in (report.get_pending_work), and the
 * next private lesson in a tutoring practice or centre (tutor.list_bookings for a tutor, tutor.list_my_clients for a
 * learner or guardian). Each line opens the screen it comes from; the sections themselves are in the nav.
 */
import { html, nothing, type TemplateResult } from 'lit';
import type { Role } from '../../../contracts/tenancy.ts';
import { icon, type IconName } from '../../kit/icons.ts';
import { instEmpty, InstLoad, InstScreen } from './kit.ts';
import type { InstContext, InstScreenDef } from './registry.ts';

const DAY = 86_400_000;

interface Waiting {
  readonly toGrade: number;
  readonly due: number;
  readonly late: number;
  readonly next: string | null;
}

/** what the overview reads; a part the person may not read is left out (its screen says why) */
async function waiting(ctx: InstContext): Promise<Waiting> {
  const tenantId = ctx.tenant.id;
  const tutoring = ctx.tenant.kind === 'tutor' || ctx.tenant.kind === 'centre';
  const work = ctx.can('owner', 'admin', 'teacher', 'learner')
    ? ctx.ops.reportGetPendingWork({ tenantId }).catch(() => null)
    : Promise.resolve(null);
  const now = Date.now();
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
  const [w, next] = await Promise.all([work, lesson]);
  const sum = (k: 'toGrade' | 'open' | 'late'): number => (w?.teaching ?? []).reduce((n, c) => n + c.counts[k], 0);
  return {
    toGrade: sum('toGrade'),
    due: (w?.own.counts.open ?? 0) + (w?.own.reviews.length ?? 0),
    late: (w?.own.counts.late ?? 0) + (w?.own.counts.missing ?? 0),
    next,
  };
}

export class NoemaInstHome extends InstScreen {
  static override properties = { ...InstScreen.properties, entries: { attribute: false }, badges: { attribute: false } };
  /** the nav entries the person sees, and their badges' numbers (the area sets them) */
  declare entries: readonly InstScreenDef[];
  declare badges: ReadonlyMap<string, number>;
  #data = new InstLoad(this, waiting);

  constructor() {
    super();
    this.entries = [];
    this.badges = new Map();
  }

  #line(ic: IconName, text: string, href: string | null): TemplateResult {
    const body = html`<span class="ia-row"><span class="ia-ico" aria-hidden="true">${icon(ic)}</span><b>${text}</b></span>`;
    return html`<li>${href ? html`<a class="ia-item" href=${href}>${body}</a>` : html`<span class="ia-item">${body}</span>`}</li>`;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const roles: readonly Role[] = c.tenant.roles;
    const has = (id: string): boolean => this.entries.some(e => e.id === id);
    const board = has('grades.board') ? c.href('grades.board') : null;
    const body = this.#data.render(this.i18n, w => {
      const lines: TemplateResult[] = [];
      for (const e of this.entries) {
        const n = this.badges.get(e.id) ?? 0;
        if (n > 0 && e.nav?.badge) lines.push(this.#line(e.nav.icon, this.t(e.nav.badge.label, { n }), c.href(e.id)));
      }
      if (w.next)
        lines.push(
          this.#line(
            'today',
            this.t('inst.home.next', { when: this.i18n.format.date(w.next, { dateStyle: 'medium', timeStyle: 'short' }) }),
            has('tutor.calendar') ? c.href('tutor.calendar') : has('tutor.mine') ? c.href('tutor.mine') : null,
          ),
        );
      if (w.toGrade) lines.push(this.#line('check', this.t('inst.home.toGrade', { n: w.toGrade }), board));
      if (w.due) lines.push(this.#line('doc', this.t('inst.home.due', { n: w.due }), has('assign.mine') ? c.href('assign.mine') : board));
      if (w.late) lines.push(this.#line('alert', this.t('inst.home.late', { n: w.late }), board));
      return lines.length
        ? html`<ul class="ia-list">
            ${lines}
          </ul>`
        : instEmpty(this.t('inst.home.calm'));
    });
    return html`<section class="ia-page ia-home">
      <div class="ia-head">
        <h1>${c.tenant.name}</h1>
        <span class="ia-row"
          >${c.tenant.kind ? html`<span class="ia-pill ia-kind">${this.t('inst.kind.' + c.tenant.kind)}</span>` : nothing}${roles.map(
            r => html`<span class="ia-pill ia-role">${this.t('inst.role.' + r)}</span>`,
          )}</span
        >
      </div>
      <h2>${this.t('inst.home.lead')}</h2>
      ${body}
    </section>`;
  }
}
