/**
 * #/inst/reports/exports — exports and the learning record store (docs/adr/095, 097; UI-4 "Exports and learning record
 * store": A, two cards, is the default; B, the list of past exports, and C, the LRS's setup in steps, are its other views,
 * ?view=cards|list|lrs). For the school's managers.
 *
 *   exports  integ.export_report (a tab of the reports as CSV), integ.export_oneroster_results (a class's results as
 *            OneRoster 1.2), integ.export_xapi (a class's learning over a term as xAPI statements): each keeps a receipt
 *            and is downloaded at once; integ.list_exports and integ.get_export make one again and say if it came out the same
 *   the LRS  integ.get_lrs_status (where to, what is sent, the record of the last 30 days), integ.set_lrs_sending (pause,
 *            resume), integ.retry_lrs_statements, integ.remove_lrs, integ.configure_lrs (the key and secret sealed: never
 *            shown again)
 */
import { html, nothing, type TemplateResult } from 'lit';
import { icon } from '../../../ui/kit/icons.ts';
import { InstLoad, instMenu, instTip } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import { download, field, viewOf, viewSwitch } from './inst-p4.ts';
import { ReportsScreen, unitsAndTerms } from './inst-base.ts';

export const EXPORT_VIEWS = ['cards', 'list', 'lrs'] as const;
const WHAT = ['attendance', 'results', 'homework', 'exams', 'workload', 'programme_learning', 'oneroster', 'xapi'] as const;
const LRS_KINDS = ['submitted', 'attended', 'scored'] as const;

/** a file's name and content from an export's answer (CSV, the spreadsheet rows or OneRoster's files, xAPI as JSON) */
export function fileOf(
  kind: string,
  at: string,
  r: { content?: string; sheet?: unknown; files?: readonly { name: string; content: string }[]; mediaType?: string },
): { name: string; mime: string; content: string } {
  const day = at.slice(0, 10);
  if (r.files?.length)
    return { name: `${kind}-${day}.csv`, mime: 'text/csv', content: r.files.map(f => `# ${f.name}\n${f.content}`).join('\n') };
  if (r.sheet !== undefined) return { name: `${kind}-${day}.json`, mime: 'application/json', content: JSON.stringify(r.sheet, null, 2) };
  const json = r.mediaType === 'application/json';
  return { name: `${kind}-${day}.${json ? 'json' : 'csv'}`, mime: json ? 'application/json' : 'text/csv', content: r.content ?? '' };
}

async function load(ctx: InstContext) {
  const t = ctx.tenant.id;
  const [base, lrs, list, classes] = await Promise.all([
    unitsAndTerms(ctx),
    ctx.ops.integGetLrsStatus({ tenantId: t }).catch(() => null),
    ctx.ops.integListExports({ tenantId: t, limit: 50 }),
    ctx.ops.classListSpaces({ tenantId: t }).then(
      r => r.spaces,
      () => [],
    ),
  ]);
  await ctx.people.load(list.exports.map(x => x.requestedBy));
  return { base, lrs, list: list.exports, classes };
}

export class ReportsExports extends ReportsScreen {
  #what: (typeof WHAT)[number] = 'attendance';
  #step = 0;
  #data = new InstLoad(this, load);

  async #make(e: Event): Promise<void> {
    e.preventDefault();
    const c = this.ctx;
    if (!c) return;
    const f = new FormData(e.target as HTMLFormElement);
    const termId = field(f, 'term'),
      classId = field(f, 'class');
    const t = c.tenant.id;
    const w = this.#what;
    await this.run('export', async () => {
      const r =
        w === 'oneroster'
          ? await c.ops.integExportOnerosterResults({ tenantId: t, classId })
          : w === 'xapi'
            ? await c.ops.integExportXapi({ tenantId: t, classId, termId })
            : await c.ops.integExportReport({ tenantId: t, termId, report: w, format: 'csv' });
      const file = fileOf(w, r.receipt.requestedAt, r);
      download(this.ownerDocument, file.name, file.mime, file.content);
      c.toast(this.r('exports.made', { n: r.receipt.rows }));
      await this.#data.reload();
    });
  }

  async #again(id: string, kind: string): Promise<void> {
    const c = this.ctx;
    if (!c) return;
    await this.run('again', async () => {
      const r = await c.ops.integGetExport({ tenantId: c.tenant.id, exportId: id });
      const file = fileOf(kind, r.receipt.requestedAt, r);
      download(this.ownerDocument, file.name, file.mime, file.content);
      c.toast(this.t(r.same === false ? 'inst.reports.export.changed' : 'inst.reports.export.same'));
    });
  }

  async #lrs(what: 'pause' | 'resume' | 'retry' | 'remove', revision: number): Promise<void> {
    const c = this.ctx;
    if (!c) return;
    const t = c.tenant.id;
    const ok = await this.run('lrs', async () => {
      if (what === 'retry') await c.ops.integRetryLrsStatements({ tenantId: t, cancelled: true });
      else if (what === 'remove') await c.ops.integRemoveLrs({ tenantId: t });
      else await c.ops.integSetLrsSending({ tenantId: t, sending: what === 'resume', revision });
    });
    if (ok) {
      c.toast(this.r('lrs.done.' + what));
      await this.#data.reload();
    }
  }

  async #configure(e: Event, revision: number, isNew: boolean): Promise<void> {
    e.preventDefault();
    const c = this.ctx;
    if (!c) return;
    const form = e.target as HTMLFormElement;
    if (this.#step < 2) {
      if (form.reportValidity()) {
        this.#step++;
        this.requestUpdate();
      }
      return;
    }
    const f = new FormData(form);
    const key = field(f, 'key').trim(),
      secret = field(f, 'secret').trim();
    const ok = await this.run('configure', async () => {
      await c.ops.integConfigureLrs({
        tenantId: c.tenant.id,
        endpoint: field(f, 'endpoint').trim(),
        version: field(f, 'version') === '1.0.3' ? '1.0.3' : '2.0.0',
        ...(key || isNew ? { key } : {}),
        ...(secret || isNew ? { secret } : {}),
        kinds: f.getAll('kinds').map(String) as (typeof LRS_KINDS)[number][],
        actor: field(f, 'actor') === 'roster_id' ? 'roster_id' : 'pseudonym',
        basis: field(f, 'basis') === 'consent' ? 'consent' : 'school',
        revision,
      });
    });
    if (ok) {
      c.toast(this.r('lrs.saved'));
      this.#step = 0;
      c.go(c.href('reports.exports'));
      await this.#data.reload();
    }
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const view = viewOf(c.query, EXPORT_VIEWS);
    return html`<section class="ia-page ia-p4 ia-reports rp-exports">
      <div class="ia-head"><h1>${this.r('exports.title')}</h1></div>
      ${viewSwitch(
        this.r('exports.views'),
        EXPORT_VIEWS.map(v => ({ key: v, label: this.r('exports.view.' + v) })),
        view,
        v => {
          this.#step = 0;
          c.go(c.href('reports.exports', {}, v === 'cards' ? {} : { view: v }));
        },
      )}
      ${this.#data.render(this.i18n, d =>
        view === 'list'
          ? this.#list(d.list)
          : view === 'lrs'
            ? this.#setup(d.lrs)
            : html`<div class="rp-cards">${this.#newCard(d)}${this.#lrsCard(d.lrs)}</div>`,
      )}
    </section>`;
  }

  #newCard(d: Awaited<ReturnType<typeof load>>): TemplateResult {
    const w = this.#what;
    const needsClass = w === 'oneroster' || w === 'xapi';
    const needsTerm = w !== 'oneroster';
    return html`<form
      class="ia-card p4-form rp-newexport"
      @submit=${(e: Event) => void this.#make(e)}
      @change=${() => {
        this.changed();
      }}
    >
      <h2>${this.r('exports.new')}</h2>
      <div class="p4-field">
        <label for="rp-xw">${this.r('exports.what')}</label>
        <select
          id="rp-xw"
          name="what"
          @change=${(e: Event) => {
            this.#what = (e.target as HTMLSelectElement).value as typeof w;
            this.requestUpdate();
          }}
        >
          ${WHAT.map(k => html`<option value=${k} ?selected=${k === w}>${this.r('exports.whatKind.' + k)}</option>`)}
        </select>
      </div>
      ${
        needsTerm
          ? html`<div class="p4-field">
              <label for="rp-xt">${this.r('term')}</label
              ><select id="rp-xt" name="term" required>
                ${d.base.terms.map(x => html`<option value=${x.id} ?selected=${x.id === d.base.current}>${x.name}</option>`)}
              </select>
            </div>`
          : nothing
      }
      ${
        needsClass
          ? html`<div class="p4-field">
              <label for="rp-xc">${this.word('class')}</label
              ><select id="rp-xc" name="class" required>
                ${d.classes.map(x => html`<option value=${x.id}>${x.title}</option>`)}
              </select>
            </div>`
          : nothing
      }
      ${this.failure('export')}
      <div class="ia-actions">
        <button
          class="ia-btn rp-primary"
          type="submit"
          data-act="export"
          ?disabled=${!!this.cmd.busy || (needsTerm && !d.base.terms.length)}
        >
          ${icon('download')}<span>${this.r('exports.make')}</span>
        </button>
        ${instTip(k => this.t(k), this.r('exports.receiptTip'))}
      </div>
    </form>`;
  }

  #lrsCard(s: Awaited<ReturnType<typeof load>>['lrs']): TemplateResult {
    const c = this.ctx;
    const cfg = s?.config;
    return html`<div class="ia-card p4-sec rp-lrs" data-configured=${s?.configured ? 'yes' : 'no'}>
      <span class="ia-row"
        ><b>${this.t('inst.lrs.card.title')}</b>${
          cfg
            ? html`<span class="ia-pill ${cfg.status === 'active' ? 'p4-ok' : 'p4-warn'}">${this.t('inst.lrs.status.' + cfg.status)}</span>`
            : html`<span class="ia-pill p4-plain">${this.r('lrs.notSet')}</span>`
        }</span
      >
      ${
        cfg
          ? html`<span class="ia-muted">${cfg.endpoint}</span>
              <span class="ia-muted"
                >${this.r('lrs.counts', { sent: s.counts.sent, pending: s.counts.pending, failed: s.counts.failed })}</span
              >
              <span class="ia-muted"
                >${cfg.lastError ? this.r('lrs.lastError', { when: this.date(cfg.lastErrorAt ?? s.at) }) : this.r('lrs.noError')}</span
              >
              <span class="ia-muted"
                >${this.r('lrs.sends', { what: this.i18n.format.list(cfg.kinds.map(k => this.t('inst.lrs.kind.' + k))) })}</span
              >
              ${this.failure('lrs')}
              <div class="ia-actions">
                <button
                  type="button"
                  class="ia-btn"
                  data-act=${cfg.status === 'active' ? 'pause' : 'resume'}
                  @click=${() => void this.#lrs(cfg.status === 'active' ? 'pause' : 'resume', cfg.revision)}
                >
                  ${icon(cfg.status === 'active' ? 'stop' : 'play')}<span
                    >${this.r(cfg.status === 'active' ? 'lrs.pause' : 'lrs.resume')}</span
                  >
                </button>
                ${instMenu(this.r('more'), [
                  { label: this.r('lrs.setup'), icon: 'settings', href: c?.href('reports.exports', {}, { view: 'lrs' }) ?? '#' },
                  ...(s.counts.failed || s.counts.cancelled
                    ? [{ label: this.r('lrs.retry'), icon: 'regenerate' as const, run: () => void this.#lrs('retry', cfg.revision) }]
                    : []),
                  { label: this.r('lrs.remove'), icon: 'trash', cls: 'rp-lrs-remove', run: () => void this.#lrs('remove', cfg.revision) },
                ])}
              </div>`
          : html`<span class="ia-muted">${this.r(s ? 'lrs.intro' : 'lrs.managersOnly')}</span> ${
                s
                  ? html`<div class="ia-actions">
                      <a class="ia-btn" href=${c?.href('reports.exports', {}, { view: 'lrs' }) ?? '#'} data-act="setup"
                        >${icon('settings')}<span>${this.r('lrs.setup')}</span></a
                      >
                    </div>`
                  : nothing
              }`
      }
    </div>`;
  }

  #list(list: Awaited<ReturnType<typeof load>>['list']): TemplateResult {
    if (!list.length) return html`<p class="ia-muted">${this.r('exports.none')}</p>`;
    return html`${this.failure('again')}
      <ul class="ia-list rp-xlist">
        ${list.map(x => {
          const report = typeof x.params['report'] === 'string' ? x.params['report'] : '';
          return html`<li class="ia-item" data-export=${x.id}>
            <span class="ia-row"
              ><b
                >${this.t('inst.reports.export.kind.' + x.kind)}${report && this.i18n.has('inst.reports.kind.' + report) ? ' · ' + this.t('inst.reports.kind.' + report) : ''}</b
              >
              <button type="button" class="ia-btn" data-act="again" @click=${() => void this.#again(x.id, report || x.kind)}>
                ${icon('download')}<span>${this.r('exports.download')}</span>
              </button></span
            >
            <span class="ia-muted"
              >${this.who(x.requestedBy)} · ${this.date(x.requestedAt)} · ${this.r('exports.rows', { n: x.rows })}</span
            >
          </li>`;
        })}
      </ul>`;
  }

  #setup(s: Awaited<ReturnType<typeof load>>['lrs']): TemplateResult {
    if (!s) return html`<p class="ia-muted">${this.r('lrs.managersOnly')}</p>`;
    const cfg = s.config;
    const steps = ['address', 'key', 'what'];
    const at = this.#step;
    const hide = (i: number): boolean => i !== at;
    return html`<ol class="rp-steps ia-row" aria-label=${this.r('lrs.steps')}>
        ${steps.map((k, i) => html`<li class="ia-pill ${i === at ? '' : 'p4-plain'}" aria-current=${i === at ? 'step' : nothing}>${i + 1}. ${this.r('lrs.step.' + k)}</li>`)}
      </ol>
      <form
        class="ia-card p4-form rp-lrsform"
        @submit=${(e: Event) => void this.#configure(e, cfg?.revision ?? 0, !cfg)}
        @input=${() => {
          this.changed();
        }}
      >
        <div class="p4-sec" ?hidden=${hide(0)}>
          <div class="p4-field">
            <label for="rp-le">${this.r('lrs.endpoint')}</label
            ><input
              id="rp-le"
              name="endpoint"
              type="url"
              pattern="https://.*"
              required
              placeholder="https://lrs.example.org/xapi"
              .value=${cfg?.endpoint ?? ''}
            />
          </div>
          <div class="p4-field">
            <label for="rp-lv">${this.r('lrs.version')}</label
            ><select id="rp-lv" name="version">
              <option value="2.0.0" ?selected=${cfg?.version !== '1.0.3'}>xAPI 2.0</option>
              <option value="1.0.3" ?selected=${cfg?.version === '1.0.3'}>xAPI 1.0.3</option>
            </select>
          </div>
        </div>
        <div class="p4-sec" ?hidden=${hide(1)}>
          ${cfg ? html`<p class="ia-muted">${this.r('lrs.keyHint', { hint: cfg.keyHint })} · ${this.t('inst.lrs.secret_hidden')}</p>` : nothing}
          <div class="p4-field">
            <label for="rp-lk">${this.r('lrs.key')}</label><input id="rp-lk" name="key" autocomplete="off" ?required=${!cfg && at === 1} />
          </div>
          <div class="p4-field">
            <label for="rp-ls">${this.r('lrs.secret')}</label
            ><input id="rp-ls" name="secret" type="password" autocomplete="new-password" ?required=${!cfg && at === 1} />
          </div>
        </div>
        <div class="p4-sec" ?hidden=${hide(2)}>
          <fieldset class="p4-fs">
            <legend>${this.r('lrs.whatSent')}</legend>
            ${LRS_KINDS.map(k => html`<label class="p4-check"><input type="checkbox" name="kinds" value=${k} ?checked=${cfg ? cfg.kinds.includes(k) : k !== 'scored'} /><span>${this.t('inst.lrs.kind.' + k)}</span></label>`)}
          </fieldset>
          <fieldset class="p4-fs">
            <legend>${this.r('lrs.actor')}</legend>
            ${(['pseudonym', 'roster_id'] as const).map(k => html`<label class="p4-check"><input type="radio" name="actor" value=${k} ?checked=${(cfg?.actor ?? 'pseudonym') === k} /><span>${this.t('inst.lrs.actor.' + k)}</span></label>`)}
          </fieldset>
          <fieldset class="p4-fs">
            <legend>${this.r('lrs.basis')}</legend>
            ${(['school', 'consent'] as const).map(k => html`<label class="p4-check"><input type="radio" name="basis" value=${k} ?checked=${(cfg?.basis ?? 'school') === k} /><span>${this.t('inst.lrs.basis.' + k)}</span></label>`)}
          </fieldset>
        </div>
        ${this.failure('configure')}
        <div class="ia-actions">
          ${
            at > 0
              ? html`<button
                  type="button"
                  class="ia-btn"
                  @click=${() => {
                    this.#step--;
                    this.requestUpdate();
                  }}
                >
                  ${icon('back')}<span>${this.r('lrs.back')}</span>
                </button>`
              : nothing
          }
          <button class="ia-btn rp-primary" type="submit" data-act=${at < 2 ? 'next' : 'save'} ?disabled=${!!this.cmd.busy}>
            ${icon(at < 2 ? 'forward' : 'check')}<span>${this.r(at < 2 ? 'lrs.next' : 'lrs.save')}</span>
          </button>
        </div>
      </form>`;
  }
}
