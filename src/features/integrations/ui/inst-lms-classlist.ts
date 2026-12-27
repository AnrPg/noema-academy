/**
 * #/inst/lms/class/:classId — a class's list from its course on the learning platform (docs/adr/103). The owner asked
 * for all three of the mockups' ways, as views of one page:
 *
 *   compare    what would change, then Apply (A): integ.lti_apply_members with dryRun, then without
 *   automatic  the list follows the platform by itself, with its log (B): integ.set_lti_roster_sync, the log of
 *              integ.lti_class_status
 *   people     everyone with where they come from (C), with Sync now: the class's members (class.get_space) beside the
 *              platform's (integ.lti_members) — both; added here (they stay); left the platform (they leave at the next
 *              sync: the dry run of integ.lti_apply_members names them); on the platform and not yet in Noema
 */
import { html, nothing, type TemplateResult } from 'lit';
import type {
  ClassGetSpaceOutput,
  IntegLtiApplyMembersOutput,
  IntegLtiClassStatusOutput,
  IntegLtiMembersOutput,
} from '../../../contracts/generated/ops-sdk.ts';
import { icon } from '../../../ui/kit/icons.ts';
import { InstCommand, InstLoad, instEmpty, instTip, instViews, keepView, keptView, personName } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import { LmsScreen } from './inst-lms-kit.ts';

const VIEWS = ['compare', 'auto', 'people'] as const;
type View = (typeof VIEWS)[number];
const PAGE = 'lms.classlist';
type Status = IntegLtiClassStatusOutput;
type Preview = IntegLtiApplyMembersOutput;
interface People {
  readonly space: ClassGetSpaceOutput;
  readonly lms: IntegLtiMembersOutput | null;
  readonly lmsError: unknown;
  /** who leaves at the next sync (the platform's list says they left): the dry run's, else the list's own word */
  readonly leaving: ReadonlySet<string>;
}
type Source = 'both' | 'here' | 'left';

export class LmsClassList extends LmsScreen {
  static override properties = { ...LmsScreen.properties, view: { state: true } };
  declare view: View;
  #cmd = new InstCommand(this);
  #applied: Preview | null = null;
  #status = new InstLoad(this, ctx => ctx.ops.integLtiClassStatus({ tenantId: ctx.tenant.id, classId: ctx.params['classId'] ?? '' }));
  #preview = new InstLoad(this, async (ctx): Promise<Preview | null> => {
    if (this.view !== 'compare') return null;
    const st = await this.#statusOf(ctx);
    if (!st.linked) return null;
    const p = await ctx.ops.integLtiApplyMembers(
      { tenantId: ctx.tenant.id, classId: ctx.params['classId'] ?? '', dryRun: true },
      { idempotencyKey: crypto.randomUUID() },
    );
    await ctx.people.load([...p.joined, ...p.left].map(x => x.personId));
    return p;
  });
  #people = new InstLoad(this, async (ctx): Promise<People | null> => {
    if (this.view !== 'people') return null;
    const classId = ctx.params['classId'] ?? '';
    const [space, lms, dry] = await Promise.all([
      ctx.ops.classGetSpace({ tenantId: ctx.tenant.id, classId }),
      ctx.ops.integLtiMembers({ tenantId: ctx.tenant.id, classId }).then(
        r => ({ r, e: null as unknown }),
        (e: unknown) => ({ r: null, e }),
      ),
      ctx.ops
        .integLtiApplyMembers({ tenantId: ctx.tenant.id, classId, dryRun: true }, { idempotencyKey: crypto.randomUUID() })
        .catch(() => null), // unread: the platform's list says who left
    ]);
    await ctx.people.load(space.members.map(m => m.personId));
    const leaving = new Set(
      dry
        ? dry.left.map(m => m.personId)
        : (lms.r?.members ?? []).filter(m => m.personId && m.status !== 'Active').map(m => m.personId ?? ''),
    );
    return { space, lms: lms.r, lmsError: lms.e, leaving };
  });

  constructor() {
    super();
    this.view = keptView(PAGE, VIEWS, 'compare') as View;
  }

  async #statusOf(ctx: InstContext): Promise<Status> {
    return this.#status.value ?? ctx.ops.integLtiClassStatus({ tenantId: ctx.tenant.id, classId: ctx.params['classId'] ?? '' });
  }

  #pick(v: string): void {
    this.view = v as View;
    keepView(PAGE, v);
    this.#applied = null;
    this.#cmd.clear();
    if (v === 'compare') void this.#preview.reload();
    if (v === 'people') void this.#people.reload();
  }

  #name(c: InstContext, id: string): string {
    return personName(c, (k, p) => this.t(k, p), id);
  }

  /* ── A · compare, then apply ────────────────────────────────────────────────────────────────────────────────── */
  async #apply(c: InstContext): Promise<void> {
    const input = { tenantId: c.tenant.id, classId: c.params['classId'] ?? '' };
    const r = await this.#cmd.run('apply', input, key => c.ops.integLtiApplyMembers(input, { idempotencyKey: key }), this.explain);
    if (!r) return;
    this.#applied = r;
    c.toast(this.w('roster.appliedToast', { joined: r.joined.length, left: r.left.length }));
    void this.#status.reload();
    void this.#preview.reload();
    void this.#people.reload();
  }

  #group(c: InstContext, key: 'joined' | 'left', list: Preview['joined']): TemplateResult | typeof nothing {
    if (!list.length) return nothing;
    return html`<div class="ia-card lm-card lm-${key}">
      <h2 class="ia-row">${icon(key === 'joined' ? 'plus' : 'minus')}<span>${this.w('roster.' + key, { n: list.length })}</span></h2>
      <ul class="ia-list">
        ${list.map(
          m =>
            html`<li class="ia-item lm-split">
              <span>${this.#name(c, m.personId)}</span><span class="ia-pill">${this.w('role.' + m.role)}</span>
            </li>`,
        )}
      </ul>
    </div>`;
  }

  #compare(c: InstContext, st: Status): TemplateResult {
    return this.#preview.render(this.i18n, p => {
      if (!p) return html``;
      const nothingToDo = !p.joined.length && !p.left.length;
      return html`<p class="lm-note">
          ${icon('info')}<span>${this.w('roster.summary', { same: p.same, waiting: p.waiting })}</span>${instTip(
            k => this.t(k),
            this.w('roster.waitingTip', { lms: this.platformKind(st.issuer ?? '') }),
          )}
        </p>
        ${p.complete ? nothing : html`<p class="lm-note">${icon('alert')}<span>${this.w('roster.partial')}</span></p>`}
        ${
          nothingToDo
            ? instEmpty(this.w(this.#applied ? 'roster.appliedNone' : 'roster.nothing'))
            : html`${this.#group(c, 'joined', p.joined)}${this.#group(c, 'left', p.left)} ${this.#cmd.failure('apply')}
                <div class="ia-actions">
                  <button
                    type="button"
                    class="ia-btn lm-apply"
                    ?disabled=${!!this.#cmd.busy}
                    @click=${() => {
                      void this.#apply(c);
                    }}
                  >
                    ${icon('check')}<span>${this.w('roster.apply')}</span>
                  </button>
                </div>`
        }`;
    });
  }

  /* ── B · automatic, with its log ────────────────────────────────────────────────────────────────────────────── */
  async #switch(c: InstContext, on: boolean): Promise<void> {
    const input = { tenantId: c.tenant.id, classId: c.params['classId'] ?? '', on };
    const r = await this.#cmd.run('auto', input, key => c.ops.integSetLtiRosterSync(input, { idempotencyKey: key }), this.explain);
    if (r) {
      c.toast(this.w(r.rosterSync ? 'roster.autoOnToast' : 'roster.autoOffToast'));
      void this.#status.reload();
    }
  }

  #auto(c: InstContext, st: Status): TemplateResult {
    // the status keeps the log newest first (docs/adr/103: at most 20), as the mockup shows it
    const log = st.rosterLog ?? [];
    const on = st.rosterSync === true;
    return html`<div class="ia-card lm-card">
        <label class="lm-switch" for="lm-auto">
          <span>
            <b>${this.w('roster.autoLabel')}</b>
            <span class="ia-muted">${this.w(on ? 'roster.autoOn' : 'roster.autoOff')}</span>
          </span>
          <input
            id="lm-auto"
            type="checkbox"
            role="switch"
            .checked=${on}
            ?disabled=${!!this.#cmd.busy}
            @change=${(e: Event) => {
              void this.#switch(c, (e.target as HTMLInputElement).checked);
            }}
          />
        </label>
        ${this.#cmd.failure('auto')}
      </div>
      <h2>${this.w('roster.logTitle')}</h2>
      ${
        log.length
          ? html`<ol class="lm-log">
              ${log.map(
                e =>
                  html`<li data-at=${e.at}>
                    <span class="ia-row"
                      ><b>${this.when(e.at)}</b><span class="ia-pill">${this.w('roster.trigger.' + e.trigger)}</span>${
                        e.error ? html`<span class="ia-pill lm-warn">${this.w('roster.failed')}</span>` : nothing
                      }</span
                    >
                    <span class="ia-muted"
                      >${e.error ? this.rosterError(e.error) : this.w('roster.logLine', { joined: e.joined, left: e.left, same: e.same, waiting: e.waiting })}</span
                    >
                  </li>`,
              )}
            </ol>`
          : instEmpty(this.w('roster.logEmpty'))
      }`;
  }

  /* ── C · people with their source ───────────────────────────────────────────────────────────────────────────── */
  #people_(c: InstContext, st: Status): TemplateResult {
    return this.#people.render(this.i18n, d => {
      if (!d) return html``;
      const lmsIds = new Set((d.lms?.members ?? []).filter(m => m.personId && m.status === 'Active').map(m => m.personId));
      const rows = d.space.members
        .filter(m => m.role === 'teacher' || m.role === 'learner')
        .map(m => ({
          id: m.personId,
          role: m.role,
          source: (lmsIds.has(m.personId) ? 'both' : d.leaving.has(m.personId) ? 'left' : 'here'),
        }));
      const waiting = (d.lms?.members ?? []).filter(m => m.status === 'Active' && !m.personId).length;
      const lms = this.platformKind(st.issuer ?? '');
      const order: Source[] = ['both', 'here', 'left'];
      return html`<div class="ia-actions lm-sync">
          <button
            type="button"
            class="ia-btn lm-sync-now"
            ?disabled=${!!this.#cmd.busy}
            @click=${() => {
              void this.#apply(c);
            }}
          >
            ${icon('regenerate')}<span>${this.w('roster.syncNow')}</span></button
          >${instTip(k => this.t(k), this.w('roster.syncNowTip', { lms }))}
        </div>
        ${this.#cmd.failure('apply')}
        ${
          d.lms
            ? nothing
            : html`<p class="lm-note">
                ${icon('alert')}<span>${this.w('roster.lmsUnread', { lms })}</span>${instTip(k => this.t(k), this.explain(d.lmsError))}
              </p>`
        }
        ${order.map(src => {
          const list = rows.filter(r => r.source === src);
          if (!list.length) return nothing;
          return html`<div class="ia-card lm-card lm-src-${src}">
            <h2 class="ia-row">
              <span>${this.w('roster.source.' + src, { n: list.length, lms })}</span
              >${instTip(k => this.t(k), this.w('roster.sourceTip.' + src, { lms }))}
            </h2>
            <ul class="ia-list">
              ${list.map(
                r =>
                  html`<li class="ia-item lm-split">
                    <span>${this.#name(c, r.id)}</span><span class="ia-pill">${this.w('role.' + r.role)}</span>
                  </li>`,
              )}
            </ul>
          </div>`;
        })}
        ${
          waiting
            ? html`<div class="ia-card lm-card lm-src-lms">
                <h2 class="ia-row">
                  <span>${this.w('roster.source.lms', { n: waiting, lms })}</span
                  >${instTip(k => this.t(k), this.w('roster.sourceTip.lms', { lms }))}
                </h2>
              </div>`
            : nothing
        }`;
    });
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    return html`<section class="ia-page ia-lms lm-classlist">
      <div class="ia-head"><h1>${this.w('roster.title')}</h1></div>
      ${this.#status.render(this.i18n, st => {
        if (!st.linked) return instEmpty(this.w('roster.notLinked'));
        if (st.roster === false) return instEmpty(this.w('roster.noService', { lms: this.platformKind(st.issuer ?? '') }));
        return html`<p class="ia-muted">${this.w('roster.lead', { lms: this.platformName(st.issuer ?? '') })}</p>
          ${instViews(
            this.w('views.label'),
            [
              { key: 'compare', label: this.w('roster.view.compare'), icon: 'fit' },
              { key: 'auto', label: this.w('roster.view.auto'), icon: 'regenerate' },
              { key: 'people', label: this.w('roster.view.people'), icon: 'people' },
            ],
            this.view,
            v => {
              this.#pick(v);
            },
          )}
          ${this.view === 'compare' ? this.#compare(c, st) : this.view === 'auto' ? this.#auto(c, st) : this.#people_(c, st)}`;
      })}
    </section>`;
  }
}
