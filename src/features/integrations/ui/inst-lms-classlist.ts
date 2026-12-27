/**
 * #/inst/lms/class/:classId — a class's list from its course on the learning platform (docs/adr/103). The owner asked
 * for all three of the mockups' ways, as views of one page:
 *
 *   compare    what would change, then Apply (A): integ.lti_apply_members with dryRun, then without
 *   automatic  the list follows the platform by itself, with its log (B): integ.set_lti_roster_sync, the log of
 *              integ.lti_class_status
 *   people     everyone with where they come from (C), with Sync now: the class's members (class.get_space) beside one
 *              dry run of integ.lti_apply_members (one read of the platform, review 2 S2-R2-17) — in both (kept); added
 *              here (they stay); left the platform (they leave at the next sync); joining; on the platform and not yet in
 *              Noema (waiting). Sync now applies what the view shows, and names it.
 *
 * Apply and Sync now send the digest of the plan shown (expectedPlan): when the platform's list moved since, nothing
 * changes and the new plan is shown with a line saying so (plan_changed; review 2 S2-R2-02 / S1-R2-03).
 */
import { html, nothing, type TemplateResult } from 'lit';
import type { ClassGetSpaceOutput, IntegLtiApplyMembersOutput, IntegLtiClassStatusOutput } from '../../../contracts/generated/ops-sdk.ts';
import { icon } from '../../../ui/kit/icons.ts';
import { InstCommand, InstLoad, instEmpty, instTip, keptView, personName } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import { LmsScreen } from './inst-lms-kit.ts';

const VIEWS = ['compare', 'auto', 'people'] as const;
const PAGE = 'lms.classlist';
type Status = IntegLtiClassStatusOutput;
type Preview = IntegLtiApplyMembersOutput;
interface People {
  readonly space: ClassGetSpaceOutput;
  /** the dry run: who joins, leaves, stays and waits (null: the platform's list could not be read) */
  readonly plan: Preview | null;
  readonly lmsError: unknown;
}
type Source = 'both' | 'here' | 'left';

/** the platform's list moved since the plan shown (integ.lti_apply_members' refusal plan_changed) */
const planChanged = (e: unknown): boolean =>
  typeof e === 'object' && e !== null && (e as { params?: { rule?: unknown } }).params?.rule === 'plan_changed';

export class LmsClassList extends LmsScreen {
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
    const [space, dry] = await Promise.all([
      ctx.ops.classGetSpace({ tenantId: ctx.tenant.id, classId }),
      ctx.ops.integLtiApplyMembers({ tenantId: ctx.tenant.id, classId, dryRun: true }, { idempotencyKey: crypto.randomUUID() }).then(
        r => ({ r, e: null as unknown }),
        (e: unknown) => ({ r: null, e }),
      ),
    ]);
    await ctx.people.load([...space.members.map(m => m.personId), ...(dry.r?.joined ?? []).map(m => m.personId)]);
    return { space, plan: dry.r, lmsError: dry.e };
  });

  constructor() {
    super();
    this.view = keptView(PAGE, VIEWS, 'compare'); // the loads below ask which view is shown
  }

  async #statusOf(ctx: InstContext): Promise<Status> {
    return this.#status.value ?? ctx.ops.integLtiClassStatus({ tenantId: ctx.tenant.id, classId: ctx.params['classId'] ?? '' });
  }

  /** another view pressed: its own reads */
  #pick(v: string): void {
    this.#applied = null;
    this.#cmd.clear();
    if (v === 'compare') void this.#preview.reload();
    if (v === 'people') void this.#people.reload();
  }

  #name(c: InstContext, id: string): string {
    return personName(c, (k, p) => this.t(k, p), id);
  }

  /* ── A · compare, then apply ────────────────────────────────────────────────────────────────────────────────── */
  /** applies the plan shown (its digest): a plan that moved meanwhile is shown again, with a line saying so */
  async #apply(c: InstContext, shown: Preview): Promise<void> {
    const input = { tenantId: c.tenant.id, classId: c.params['classId'] ?? '', expectedPlan: shown.planDigest };
    const r = await this.#cmd.run('apply', input, key => c.ops.integLtiApplyMembers(input, { idempotencyKey: key }), this.explain);
    if (!r) {
      if (planChanged(this.#cmd.failed?.error)) {
        this.#cmd.fail('apply', this.w('roster.changed', { lms: this.platformKind(this.#status.value?.issuer ?? '') }));
        void this.#preview.reload();
        void this.#people.reload();
      }
      return;
    }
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
            ? html`${this.#cmd.failure('apply')}${instEmpty(this.w(this.#applied ? 'roster.appliedNone' : 'roster.nothing'))}`
            : html`${this.#cmd.failure('apply')}${this.#group(c, 'joined', p.joined)}${this.#group(c, 'left', p.left)}
                <div class="ia-actions">
                  <button
                    type="button"
                    class="ia-btn lm-apply"
                    ?disabled=${!!this.#cmd.busy}
                    @click=${() => {
                      void this.#apply(c, p);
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
  #source(c: InstContext, src: Source | 'join', list: readonly { readonly personId: string; readonly role: string }[], lms: string) {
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
              <span>${this.#name(c, r.personId)}</span><span class="ia-pill">${this.w('role.' + r.role)}</span>
            </li>`,
        )}
      </ul>
    </div>`;
  }

  #people_(c: InstContext, st: Status): TemplateResult {
    return this.#people.render(this.i18n, d => {
      if (!d) return html``;
      const lms = this.platformKind(st.issuer ?? '');
      const plan = d.plan;
      const members = d.space.members.filter(m => m.role === 'teacher' || m.role === 'learner');
      if (!plan)
        // the platform's list unread: the class as it is, with no claim about where each one comes from
        return html`<p class="lm-note">
            ${icon('alert')}<span>${this.w('roster.lmsUnread', { lms })}</span>${instTip(k => this.t(k), this.explain(d.lmsError))}
          </p>
          <div class="ia-card lm-card lm-src-class">
            <h2>${this.w('roster.source.class', { n: members.length })}</h2>
            <ul class="ia-list">
              ${members.map(
                m =>
                  html`<li class="ia-item lm-split">
                    <span>${this.#name(c, m.personId)}</span><span class="ia-pill">${this.w('role.' + m.role)}</span>
                  </li>`,
              )}
            </ul>
          </div>`;
      const at = (l: readonly { readonly personId: string; readonly role: string }[]) => new Set(l.map(x => `${x.personId}|${x.role}`));
      const kept = at(plan.kept),
        left = at(plan.left);
      const source = (m: { personId: string; role: string }): Source =>
        kept.has(`${m.personId}|${m.role}`) ? 'both' : left.has(`${m.personId}|${m.role}`) ? 'left' : 'here';
      const changes = plan.joined.length + plan.left.length;
      return html`<div class="ia-actions lm-sync">
          <button
            type="button"
            class="ia-btn lm-sync-now"
            ?disabled=${!!this.#cmd.busy || !changes}
            @click=${() => {
              void this.#apply(c, plan);
            }}
          >
            ${icon('regenerate')}<span
              >${changes ? this.w('roster.syncNowPlan', { lms, joined: plan.joined.length, left: plan.left.length }) : this.w('roster.syncNone', { lms })}</span
            ></button
          >${instTip(k => this.t(k), this.w('roster.syncNowTip', { lms }))}
        </div>
        ${this.#cmd.failure('apply')}
        ${(['both', 'here', 'left'] as const).map(src =>
          this.#source(
            c,
            src,
            members.filter(m => source(m) === src),
            lms,
          ),
        )}
        ${this.#source(c, 'join', plan.joined, lms)}
        ${
          plan.waiting
            ? html`<div class="ia-card lm-card lm-src-lms">
                <h2 class="ia-row">
                  <span>${this.w('roster.source.lms', { n: plan.waiting, lms })}</span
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
          ${this.views(
            PAGE,
            [
              { key: 'compare', label: this.w('roster.view.compare'), icon: 'fit' },
              { key: 'auto', label: this.w('roster.view.auto'), icon: 'regenerate' },
              { key: 'people', label: this.w('roster.view.people'), icon: 'people' },
            ],
            v => {
              this.#pick(v);
            },
          )}
          ${this.view === 'compare' ? this.#compare(c, st) : this.view === 'auto' ? this.#auto(c, st) : this.#people_(c, st)}`;
      })}
    </section>`;
  }
}
