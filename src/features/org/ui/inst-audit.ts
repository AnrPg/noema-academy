/**
 * #/inst/admin/audit — the audit log (plan X1-AUD, docs/adr/023): who did what (a person by name, an agent, the
 * service), to which id, with what outcome (the log itself keeps ids and reason codes, never names: the names are read
 * for the screen), filtered by person (picked by name), operation and outcome, a page at a time; and a check that its
 * hash chain holds, with the last anchor verified or not. An entry says its action in words (inst.admin.audit.op.<op>, the
 * codes in an ⓘ) and what it was about by name — a person, the institution, a class — never an id: one with no name to
 * show reads "a record", with a button that copies its reference (R2-S3-07). The check runs once at a time (R2-S3-13).
 * The owner's design (phase 2 screens, B): a timeline by day, each entry a line in words (time · who · what → about what),
 * the codes in an ⓘ; the outcome as chips (All · Refused · Failed · Waiting), person and operation in a fold; the check's
 * result as a pill beside the heading.
 */
import { html, nothing, type TemplateResult } from 'lit';
import { icon } from '../../../ui/kit/icons.ts';
import { instError, instLoading, instEmpty, peopleSelect, personName, tenantMembers, type Member } from '../../../ui/screens/inst/kit.ts';
import type { AuditSearchInput, AuditSearchOutput, AuditVerifyChainOutput } from '../../../contracts/generated/ops-sdk.ts';
import { AdminScreen, field, formValues, when } from './inst-admin-kit.ts';

const OUTCOMES = ['ok', 'failed', 'denied', 'queued'] as const;
/** the outcome chips: every entry, then those that did not simply run */
const CHIPS = ['', 'denied', 'failed', 'queued'] as const;
/** the operations the log names in words (inst.admin.audit.op.<op>), offered by the filter */
export const AUDIT_OPS: readonly string[] = [
  'assign.assign_peer_reviews',
  'assign.comment_inline',
  'assign.create_from_bank',
  'assign.create_from_pack',
  'assign.draft_from_lesson',
  'assign.form_groups',
  'assign.grade_with_rubric',
  'assign.grant_extension',
  'assign.publish',
  'assign.request_resubmission',
  'assign.set_late_policy',
  'assign.set_rubric',
  'assign.set_variant_for',
  'assign.start_submission',
  'assign.submit',
  'assign.submit_peer_review',
  'assign.upload_part',
  'audit.decide_oversight',
  'audit.request_erasure',
  'audit.request_export',
  'audit.resume_erasure',
  'audit.set_retention',
  'audit.sign_dpa',
  'class.attach_roadmap',
  'class.create_space',
  'class.post',
  'comm.set_preferences',
  'enrol.accept_invitation',
  'enrol.create_invitation',
  'enrol.export_my_learning',
  'enrol.revoke_invitation',
  'grade.define_categories',
  'grade.define_scale',
  'grade.lock_period',
  'grade.record',
  'hooks.replay',
  'hooks.subscribe',
  'hooks.unsubscribe',
  'iam.add_relation',
  'iam.create_service_principal',
  'iam.disable_service_principal',
  'iam.issue_grant',
  'iam.record_consent',
  'iam.remove_member',
  'iam.remove_relation',
  'iam.request_guardian_consent',
  'iam.set_display_name',
  'iam.set_member_role',
  'iam.switch_membership',
  'iam.withdraw_consent',
  'org.create_tenant',
  'org.update_settings',
  'org.update_tenant',
  'oversight.decide',
  'tutor.add_client',
  'tutor.add_package',
  'tutor.book',
  'tutor.cancel',
  'tutor.note',
  'tutor.preview_progress_report',
  'tutor.record_charge',
  'tutor.record_payment',
  'tutor.refund',
  'tutor.send_progress_report',
  'tutor.set_availability',
];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const AUDIT_PAGE = 50;

/** the search a filter form asks for */
export function auditQuery(tenantId: string, v: Readonly<Record<string, string>>, afterSeq?: number): AuditSearchInput {
  const outcome = OUTCOMES.find(o => o === v['outcome']);
  return {
    tenantId,
    limit: AUDIT_PAGE,
    ...(v['actor'] ? { actorId: v['actor'] } : {}),
    ...(v['action'] ? { action: v['action'] } : {}),
    ...(outcome ? { outcome } : {}),
    ...(afterSeq !== undefined ? { afterSeq } : {}),
  };
}

/** the entries by local day (in the order read), each day with its date */
export function auditDays<E extends { readonly at: string }>(entries: readonly E[]): { readonly day: string; readonly entries: E[] }[] {
  const out: { day: string; entries: E[] }[] = [];
  for (const e of entries) {
    const d = new Date(e.at);
    const day = `${String(d.getFullYear())}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const last = out.at(-1);
    if (last?.day === day) last.entries.push(e);
    else out.push({ day, entries: [e] });
  }
  return out;
}

export class AdminAudit extends AdminScreen {
  static override properties = { ...AdminScreen.properties, page: { state: true }, chain: { state: true }, members: { state: true } };
  /** the members, for the person filter */
  declare members: readonly Member[];
  declare page: { kind: 'loading' } | { kind: 'error'; error: unknown } | { kind: 'ready'; value: AuditSearchOutput } | null;
  declare chain: AuditVerifyChainOutput | null;
  #filter: Record<string, string> = {};
  #rows: AuditSearchOutput['entries'] = [];
  #classes: ReadonlyMap<string, string> | null = null;
  #for: unknown = null;

  constructor() {
    super();
    this.page = null;
    this.chain = null;
    this.members = [];
  }

  override willUpdate(): void {
    if (this.ctx && this.ctx !== this.#for) {
      this.#for = this.ctx;
      this.chain = null;
      this.#classes = null;
      void this.#search({});
      const c = this.ctx;
      void tenantMembers(c).then(
        m => {
          if (this.ctx === c) this.members = m;
        },
        () => undefined, // the filter by person stays empty: the log itself still loads
      );
    }
  }

  async #search(filter: Record<string, string>, more?: number): Promise<void> {
    const c = this.ctx;
    if (!c) return;
    this.#filter = filter;
    if (more === undefined) this.#rows = [];
    this.page = { kind: 'loading' };
    try {
      const r = await c.ops.auditSearch(auditQuery(c.tenant.id, filter, more));
      const targets = r.entries.map(e => e.target).filter((t): t is string => !!t && UUID.test(t));
      await c.people.load([...r.entries.filter(e => e.actorKind === 'person').map(e => e.actorId), ...targets]);
      if (!this.#classes && r.entries.some(e => e.target && !c.people.name(e.target))) {
        // the classes' titles, for an entry about a class (a person who may not list them sees "a record")
        this.#classes = await c.ops.classListSpaces({ tenantId: c.tenant.id }).then(
          x => new Map(x.spaces.map(sp => [sp.id, sp.title])),
          () => new Map<string, string>(),
        );
      }
      this.#rows = [...this.#rows, ...r.entries];
      this.page = { kind: 'ready', value: r };
    } catch (error) {
      this.page = { kind: 'error', error };
    }
  }

  async #verify(): Promise<void> {
    const c = this.ctx;
    if (!c) return;
    // a query, run as the area's commands are: once at a time, the button busy meanwhile (R2-S3-13)
    const r = await this.act('verify', null, () => c.ops.auditVerifyChain({ tenantId: c.tenant.id }));
    if (r) this.chain = r;
  }

  /** what an entry was about, in words: a person's name, this institution, a class's title, else "a record" */
  #target(target: string): TemplateResult {
    const c = this.ctx;
    const name = !c
      ? null
      : target === c.tenant.id
        ? this.t('inst.admin.audit.target.tenant')
        : (c.people.name(target) ?? this.#classes?.get(target) ?? c.tenants.find(x => x.id === target)?.name ?? null);
    if (name) return html` → <b>${name}</b>`;
    return html` → ${this.t('inst.admin.audit.target.record')}
      <button
        class="ia-btn aa-copy"
        type="button"
        aria-label=${this.t('inst.admin.audit.copy')}
        title=${this.t('inst.admin.audit.copy')}
        data-ref=${target}
        @click=${() => {
          void (navigator as unknown as { clipboard?: Clipboard }).clipboard?.writeText(target).then(
            () => {
              this.toast('inst.admin.audit.copied');
            },
            () => undefined,
          );
        }}
      >
        ${icon('copy')}
      </button>`;
  }

  /** the action in words (the code itself in the ⓘ) */
  #action(e: AuditSearchOutput['entries'][number]): TemplateResult {
    const own = 'inst.admin.audit.op.' + e.action;
    const words = this.i18n.has(own) ? this.t(own) : this.t('inst.admin.audit.op.other');
    const codes = [e.action, ...e.reasons].join(' · ');
    return html`<span>${words}</span><noema-tip topic=${this.t('inst.admin.audit.code')}>${codes} · #${e.seq}</noema-tip>`;
  }

  /** a day's heading: Today, Yesterday, else its date */
  #day(day: string): string {
    const d = new Date(),
      key = (x: Date): string =>
        `${String(x.getFullYear())}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
    if (day === key(d)) return this.t('inst.admin.audit.today');
    d.setDate(d.getDate() - 1);
    if (day === key(d)) return this.t('inst.admin.audit.yesterday');
    return this.i18n.format.date(day + 'T12:00:00', { dateStyle: 'medium' });
  }

  /** who did it: a person by name, an AI agent, the service */
  #who(e: AuditSearchOutput['entries'][number]): string {
    if (e.actorKind === 'person' && this.ctx) return personName(this.ctx, this.t.bind(this), e.actorId);
    return this.t('inst.admin.audit.who.' + e.actorKind);
  }

  #list(): TemplateResult | typeof nothing {
    const p = this.page;
    if (!p) return nothing;
    if (p.kind === 'error') return instError(this.i18n, p.error, () => void this.#search(this.#filter));
    const rows = this.#rows;
    return html`${
      rows.length
        ? auditDays(rows).map(
            d =>
              html`<h2 class="ad-day">${this.#day(d.day)}</h2>
                <ul class="ia-list">
                  ${d.entries.map(
                    e =>
                      html`<li class="ia-item" data-seq=${e.seq}>
                        <span
                          ><span class="ad-when">${this.i18n.format.date(e.at, { timeStyle: 'short' })}</span> · <b>${this.#who(e)}</b> ·
                          ${this.#action(e)}${e.target ? this.#target(e.target) : nothing}
                          ${
                            e.outcome === 'ok'
                              ? nothing
                              : html`<span class="ia-pill ${e.outcome === 'queued' ? '' : 'ia-bad'}"
                                  >${this.t('inst.admin.audit.outcome.' + e.outcome)}</span
                                >`
                          }</span
                        >
                      </li>`,
                  )}
                </ul>`,
          )
        : p.kind === 'ready'
          ? instEmpty(this.t('inst.admin.audit.none'))
          : nothing
    }
    ${p.kind === 'loading' ? instLoading((k, x) => this.t(k, x)) : nothing}
    ${
      p.kind === 'ready' && p.value.next !== undefined
        ? html`<div class="ia-actions">
            <button class="ia-btn" type="button" @click=${() => void this.#search(this.#filter, p.value.next)}>
              ${icon('down')}<span>${this.t('inst.admin.audit.more')}</span>
            </button>
          </div>`
        : nothing
    }`;
  }

  /** the check's result: a pill beside the heading, the details in its ⓘ (and said once to a screen reader) */
  #chain(): TemplateResult {
    const ch = this.chain;
    if (!ch)
      return html`<button
        class="ia-btn"
        type="button"
        ?disabled=${this.busy === 'verify'}
        aria-busy=${this.busy === 'verify' ? 'true' : 'false'}
        @click=${() => void this.#verify()}
      >
        ${
          this.busy === 'verify'
            ? html`<span class="ia-spin" aria-hidden="true"></span><span>${this.t('inst.admin.audit.checking')}</span>`
            : html`${icon('lock')}<span>${this.t('inst.admin.audit.verify')}</span>`
        }
      </button>`;
    const said = ch.ok
      ? this.t('inst.admin.audit.intact', { n: ch.checked })
      : this.t('inst.admin.audit.broken', {
          seq: ch.broken?.seq ?? 0,
          problem: this.t('inst.admin.audit.problem.' + (ch.broken?.problem ?? 'hash')),
        });
    const anchor = ch.anchor
      ? this.t(ch.anchor.ok ? 'inst.admin.audit.anchorOk' : 'inst.admin.audit.anchorBad', {
          seq: ch.anchor.seq,
          when: when(this.i18n, ch.anchor.at),
        })
      : this.t('inst.admin.audit.noAnchor');
    return html`<span class="ia-row ad-chain" role="status">
      <span class="ia-pill ${ch.ok ? 'ia-ok' : 'ia-bad'}"
        >${icon(ch.ok ? 'check' : 'alert')} ${this.t(ch.ok ? 'inst.admin.audit.intactPill' : 'inst.admin.audit.brokenPill')}</span
      ><noema-tip topic=${this.t('inst.admin.audit.verify')}>${said} ${anchor} ${this.t('inst.admin.audit.anchorTip')}</noema-tip>
      <span class="ia-vh">${said}</span>
    </span>`;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const ch = this.chain;
    const outcome = this.#filter['outcome'] ?? '';
    return html`<section class="ia-page ia-admin">
      <div class="ia-head">
        <h1>${this.t('inst.admin.audit.title')}</h1>
        ${this.#chain()}
      </div>
      ${ch && !ch.ok ? html`<p class="ia-err">${this.t('inst.admin.audit.broken', { seq: ch.broken?.seq ?? 0, problem: this.t('inst.admin.audit.problem.' + (ch.broken?.problem ?? 'hash')) })}</p>` : nothing}
      ${this.failed()}
      <div class="ad-chips" role="group" aria-label=${this.t('inst.admin.audit.outcome')}>
        ${CHIPS.map(
          o =>
            html`<button
              class="ia-btn"
              type="button"
              aria-pressed=${String(outcome === o)}
              @click=${() => void this.#search({ ...this.#filter, outcome: o })}
            >
              ${o ? this.t('inst.admin.audit.outcome.' + o) : this.t('inst.admin.audit.all')}
            </button>`,
        )}
      </div>
      <details class="ad-fold" ?open=${!!(this.#filter['actor'] || this.#filter['action'])}>
        <summary>
          <span class="ia-row">${icon('filter')}<span>${this.t('inst.admin.audit.moreFilters')}</span></span>
        </summary>
        <form class="ia-card" @submit=${(e: Event) => void this.#search({ ...formValues(e), outcome })}>
          <div class="ia-grid">
            ${field(
              'aa-actor',
              this.t('inst.admin.audit.actor'),
              peopleSelect('aa-actor', 'actor', this.members, k => this.t(k), { required: false, value: this.#filter['actor'] ?? '' }),
            )}
            ${field(
              'aa-action',
              this.t('inst.admin.audit.action'),
              html`<select id="aa-action" name="action">
                <option value="">${this.t('inst.admin.audit.any')}</option>
                ${AUDIT_OPS.map(o => html`<option value=${o} ?selected=${o === this.#filter['action']}>${this.t('inst.admin.audit.op.' + o)}</option>`)}
              </select>`,
              this.t('inst.admin.audit.actionTip'),
            )}
          </div>
          <div class="ia-actions">
            <button class="ia-btn ia-main" type="submit">${icon('filter')}<span>${this.t('inst.admin.audit.search')}</span></button>
          </div>
        </form>
      </details>
      ${this.#list()}
    </section>`;
  }
}
