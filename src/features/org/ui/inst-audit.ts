/**
 * #/inst/admin/audit — the audit log (plan X1-AUD, docs/adr/023): who did what (a person by name, an agent, the
 * service), to which id, with what outcome (the log itself keeps ids and reason codes, never names: the names are read
 * for the screen), filtered by person (picked by name), operation and outcome, a page at a time; and a check that its
 * hash chain holds, with the last anchor verified or not.
 */
import { html, nothing, type TemplateResult } from 'lit';
import { icon } from '../../../ui/kit/icons.ts';
import { instError, instLoading, instEmpty, peopleSelect, personName, tenantMembers, type Member } from '../../../ui/screens/inst/kit.ts';
import type { AuditSearchInput, AuditSearchOutput, AuditVerifyChainOutput } from '../../../contracts/generated/ops-sdk.ts';
import { AdminScreen, field, formValues, when } from './inst-admin-kit.ts';

const OUTCOMES = ['ok', 'failed', 'denied', 'queued'] as const;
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

export class AdminAudit extends AdminScreen {
  static override properties = { ...AdminScreen.properties, page: { state: true }, chain: { state: true }, members: { state: true } };
  /** the members, for the person filter */
  declare members: readonly Member[];
  declare page: { kind: 'loading' } | { kind: 'error'; error: unknown } | { kind: 'ready'; value: AuditSearchOutput } | null;
  declare chain: AuditVerifyChainOutput | null;
  #filter: Record<string, string> = {};
  #rows: AuditSearchOutput['entries'] = [];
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
      void this.#search({});
      const c = this.ctx;
      void tenantMembers(c).then(m => {
        if (this.ctx === c) this.members = m;
      });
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
      await c.people.load(r.entries.filter(e => e.actorKind === 'person').map(e => e.actorId));
      this.#rows = [...this.#rows, ...r.entries];
      this.page = { kind: 'ready', value: r };
    } catch (error) {
      this.page = { kind: 'error', error };
    }
  }

  async #verify(): Promise<void> {
    const c = this.ctx;
    if (!c) return;
    try {
      this.failure = null;
      this.chain = await c.ops.auditVerifyChain({ tenantId: c.tenant.id });
    } catch (e) {
      this.failure = e;
    }
  }

  #list(): TemplateResult | typeof nothing {
    const p = this.page;
    if (!p) return nothing;
    if (p.kind === 'error') return instError(this.i18n, p.error, () => void this.#search(this.#filter));
    const rows = this.#rows;
    return html`${
      rows.length
        ? html`<ul class="ia-list">
            ${rows.map(
              e =>
                html`<li class="ia-item">
                  <span class="ia-row"
                    ><code>${e.action}</code><span class="ia-pill">${this.t('inst.admin.audit.outcome.' + e.outcome)}</span
                    ><span class="ia-muted">#${e.seq} · ${when(this.i18n, e.at)}</span></span
                  >
                  <span class="ia-muted"
                    >${this.t('inst.admin.audit.by.' + e.actorKind)}${
                      e.actorKind === 'person' && this.ctx ? html` <b>${personName(this.ctx, this.t.bind(this), e.actorId)}</b>` : nothing
                    }${
                      e.target ? html` → <code>${e.target}</code>` : nothing
                    }${e.reasons.length ? html` · <code>${e.reasons.join(', ')}</code>` : nothing}</span
                  >
                </li>`,
            )}
          </ul>`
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

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const ch = this.chain;
    return html`<section class="ia-page ia-admin">
      <div class="ia-head">
        <h1>${this.t('inst.admin.audit.title')}</h1>
        <button class="ia-btn" type="button" @click=${() => void this.#verify()}>
          ${icon('lock')}<span>${this.t('inst.admin.audit.verify')}</span>
        </button>
      </div>
      ${
        ch
          ? html`<p role="status" class=${ch.ok ? 'ia-done' : 'ia-err'}>
                ${
                  ch.ok
                    ? this.t('inst.admin.audit.intact', { n: ch.checked })
                    : this.t('inst.admin.audit.broken', {
                        seq: ch.broken?.seq ?? 0,
                        problem: this.t('inst.admin.audit.problem.' + (ch.broken?.problem ?? 'hash')),
                      })
                }
              </p>
              ${
                ch.anchor
                  ? html`<p class="ia-muted">
                      ${this.t(ch.anchor.ok ? 'inst.admin.audit.anchorOk' : 'inst.admin.audit.anchorBad', {
                        seq: ch.anchor.seq,
                        when: when(this.i18n, ch.anchor.at),
                      })}
                      <noema-tip topic=${this.t('inst.admin.audit.anchor')}>${this.t('inst.admin.audit.anchorTip')}</noema-tip>
                    </p>`
                  : html`<p class="ia-muted">${this.t('inst.admin.audit.noAnchor')}</p>`
              }`
          : nothing
      }
      ${this.failed()}
      <form class="ia-card" @submit=${(e: Event) => void this.#search(formValues(e))}>
        <div class="ia-grid">
          ${field(
            'aa-actor',
            this.t('inst.admin.audit.actor'),
            peopleSelect('aa-actor', 'actor', this.members, k => this.t(k), { required: false }),
          )}
          ${field('aa-action', this.t('inst.admin.audit.action'), html`<input id="aa-action" name="action" autocomplete="off" />`, this.t('inst.admin.audit.actionTip'))}
          ${field(
            'aa-outcome',
            this.t('inst.admin.audit.outcome'),
            html`<select id="aa-outcome" name="outcome">
              <option value="">${this.t('inst.admin.audit.any')}</option>
              ${OUTCOMES.map(o => html`<option value=${o}>${this.t('inst.admin.audit.outcome.' + o)}</option>`)}
            </select>`,
          )}
        </div>
        <div class="ia-actions">
          <button class="ia-btn ia-main" type="submit">${icon('filter')}<span>${this.t('inst.admin.audit.search')}</span></button>
        </div>
      </form>
      ${this.#list()}
    </section>`;
  }
}
