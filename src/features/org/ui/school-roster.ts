/**
 * #/inst/school/import — "Import learners and staff" (the owner's choice C: sources that keep in sync, with option B's
 * preview; docs/adr/079). Each source — the school's CSV, OneRoster files or OneRoster over the network, Google
 * Classroom, Microsoft School Data Sync, SCIM from the school's sign-in — with its last sync and what waits for a person.
 * Sync now (a source read over the network) or a file (a CSV source) makes a preview: every change as a row, filtered by
 * New, Changed, Leaves or Problem, then Apply. Nothing changes before a person saw it; the same file again changes nothing.
 */
import { html, nothing, type TemplateResult } from 'lit';
import { icon } from '../../../ui/kit/icons.ts';
import { InstLoad, instTip } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import type {
  IntegGetSyncStatusOutput,
  IntegPreviewRosterImportOutput,
  IntegConnectRosterSourceInput,
} from '../../../contracts/generated/ops-sdk.ts';
import { REMOTE_ROSTER_KINDS, ROSTER_KINDS } from '../../../contracts/roster.ts';
import { field, formValues, pill, SchoolScreen, viewPick } from './school-kit.ts';

type Source = IntegGetSyncStatusOutput['sources'][number];
type Run = IntegPreviewRosterImportOutput;
type Change = NonNullable<Run['changes']>[number];
const FILTERS = ['all', 'add', 'update', 'remove', 'problem'] as const;
type Filter = (typeof FILTERS)[number];

/** the changes a filter keeps ('problem' keeps none: the problems are their own list) */
export const changesOf = (run: Pick<Run, 'changes'>, f: Filter): readonly Change[] =>
  f === 'problem' ? [] : (run.changes ?? []).filter(c => f === 'all' || c.action === f || (f === 'add' && c.action === 'restore'));

/** how many changes Apply makes */
export const changeCount = (run: Pick<Run, 'counts'>): number =>
  run.counts.add + run.counts.update + run.counts.remove + run.counts.restore;

/**
 * What a source needs from a manager (phase-4 review S1-R2-04; the notification roster.attention tells the same): the
 * manager it syncs as left (a manager's change makes it theirs), the worker paused it after failures in a row, a manager
 * paused it, or its syncs fail (it keeps trying, less often); null when it is fine.
 */
export type Attention = 'manager_left' | 'paused_failures' | 'paused' | 'failing' | null;
export const attentionOf = (s: Pick<Source, 'status' | 'lastError' | 'pausedBy' | 'failures'>): Attention =>
  s.lastError === 'manager_left'
    ? 'manager_left'
    : s.status === 'paused'
      ? s.pausedBy === 'failures'
        ? 'paused_failures'
        : 'paused'
      : (s.failures ?? 0) > 0 || s.lastError
        ? 'failing'
        : null;

export class SchoolRoster extends SchoolScreen {
  static override properties = { ...SchoolScreen.properties, run: { state: true }, filter: { state: true }, kind: { state: true } };
  /** the preview open now */
  declare run: Run | null;
  declare filter: Filter;
  declare kind: string;
  #data = new InstLoad(this, ctx => ctx.ops.integGetSyncStatus({ tenantId: ctx.tenant.id }));

  constructor() {
    super();
    this.run = null;
    this.filter = 'all';
    this.kind = 'csv';
  }

  #show(run: Run): void {
    this.run = run;
    this.filter = 'all';
    void this.updateComplete.then(() => this.querySelector<HTMLElement>('.sy-preview h2')?.focus());
  }

  async #sync(c: InstContext, s: Source): Promise<void> {
    const input = { tenantId: c.tenant.id, sourceId: s.id };
    const r = await this.act('sync:' + s.id, input, key => c.ops.integSyncRoster(input, { idempotencyKey: key }));
    if (r) {
      if (r.status === 'applied') this.toast('inst.sso.imp.applied', { n: changeCount(r) });
      else this.#show(r);
      await this.#data.reload();
    }
  }

  async #file(e: Event, c: InstContext, s: Source): Promise<void> {
    const f = (e.target as HTMLInputElement).files?.[0];
    if (!f) return;
    const csv = await f.text();
    const input = { tenantId: c.tenant.id, sourceId: s.id, csv };
    const r = await this.act('file:' + s.id, input, key => c.ops.integPreviewRosterImport(input, { idempotencyKey: key }));
    (e.target as HTMLInputElement).value = '';
    if (r) {
      this.#show(r);
      await this.#data.reload();
    }
  }

  async #open(c: InstContext, run: Run): Promise<void> {
    if (run.changes) {
      this.#show(run);
      return;
    }
    const r = await this.act('open', run.id, () => c.ops.integGetImportReport({ tenantId: c.tenant.id, runId: run.id }));
    if (r) this.#show(r);
  }

  async #apply(c: InstContext, run: Run): Promise<void> {
    const input = { tenantId: c.tenant.id, runId: run.id, digest: run.digest };
    const r = await this.act('apply', input, key => c.ops.integApplyRosterImport(input, { idempotencyKey: key }));
    if (r) {
      this.run = null;
      this.toast('inst.sso.imp.applied', { n: changeCount(r) });
      await this.#data.reload();
    }
  }

  /** a person the school took out is readmitted (S1-06): the preview is planned again from the source */
  async #readmit(c: InstContext, run: Run, ch: Change): Promise<void> {
    const input = { tenantId: c.tenant.id, sourceId: run.sourceId, externalId: ch.externalId };
    const r = await this.act('readmit', input, key => c.ops.integReadmitRosterPerson(input, { idempotencyKey: key }));
    if (r) {
      this.run = null;
      this.toast('inst.sso.imp.readmitted', { name: ch.label });
      await this.#data.reload();
    }
  }

  async #connect(e: Event, c: InstContext): Promise<void> {
    const v = formValues(e);
    const kind = (ROSTER_KINDS.filter(k => k !== 'scim') as readonly string[]).includes(v['kind'] ?? '')
      ? (v['kind'] as IntegConnectRosterSourceInput['kind'])
      : 'csv';
    const remote = REMOTE_ROSTER_KINDS.includes(kind);
    const input: IntegConnectRosterSourceInput = {
      tenantId: c.tenant.id,
      kind,
      name: v['name'] || this.t('inst.sso.source.' + kind),
      ...(v['baseUrl'] ? { baseUrl: v['baseUrl'] } : {}),
      ...(v['tokenUrl'] ? { tokenUrl: v['tokenUrl'] } : {}),
      ...(v['clientId'] ? { clientId: v['clientId'] } : {}),
      ...(v['directory'] ? { directoryTenant: v['directory'] } : {}),
      ...(v['domain'] ? { domain: v['domain'] } : {}),
      ...(v['secret'] ? { secret: v['secret'] } : {}),
      ...(remote && Number(v['every']) > 0 ? { everyHours: Number(v['every']) } : {}),
      ...(remote ? { autoApply: v['auto'] === 'on' } : {}),
    };
    const r = await this.act('connect', input, key => c.ops.integConnectRosterSource(input, { idempotencyKey: key }));
    if (r) {
      (e.target as HTMLFormElement).reset();
      this.toast('inst.sso.imp.connected', { name: r.name });
      await this.#data.reload();
    }
  }

  #when(iso: string): string {
    return this.i18n.format.date(iso, { dateStyle: 'medium', timeStyle: 'short' });
  }

  /** a manager's change that makes the source theirs and active again (failures counted from zero; S1-R2-04) */
  async #resume(c: InstContext, s: Source): Promise<void> {
    if (s.kind === 'scim') return;
    const input = { tenantId: c.tenant.id, sourceId: s.id, revision: s.revision, kind: s.kind, name: s.name, status: 'active' as const };
    const r = await this.act('resume:' + s.id, input, key => c.ops.integConnectRosterSource(input, { idempotencyKey: key }));
    if (r) {
      this.toast('inst.sso.imp.resumed', { name: r.name });
      await this.#data.reload();
    }
  }

  /** what the source needs, said plainly, with the change that fixes it (S1-R2-04) */
  #attention(c: InstContext, s: Source): TemplateResult | typeof nothing {
    const a = attentionOf(s);
    if (!a) return nothing;
    const text =
      a === 'failing'
        ? this.t('inst.sso.imp.att.failing', { n: Math.max(1, s.failures ?? 0) }) +
          (s.nextSyncAt && s.status === 'active' ? ' ' + this.t('inst.sso.imp.att.nextTry', { when: this.#when(s.nextSyncAt) }) : '')
        : this.t('inst.sso.imp.att.' + a);
    const fix = a !== 'failing' && s.kind !== 'scim';
    return html`<div class="as-split ia-warn sy-attention" role="status" data-attention=${a}>
      <span>${icon('alert')} ${text}</span>
      ${
        fix
          ? html`<button type="button" class="ia-btn sy-resume" ?disabled=${!!this.busy} @click=${() => void this.#resume(c, s)}>
              ${icon('check')}<span>${this.t(a === 'manager_left' ? 'inst.sso.imp.takeOver' : 'inst.sso.imp.resume')}</span>
            </button>`
          : nothing
      }
    </div>`;
  }

  #state(s: Source): TemplateResult {
    const a = attentionOf(s);
    if (a === 'manager_left') return pill(this.t('inst.sso.imp.state.noManager'), 'bad');
    if (a === 'paused_failures') return pill(this.t('inst.sso.imp.state.pausedFailures'), 'bad');
    if (a === 'paused') return pill(this.t('inst.sso.imp.state.paused'));
    const waiting = s.waiting?.length ?? 0;
    if (waiting) return pill(this.t('inst.sso.imp.waiting', { n: waiting }), 'warn');
    if (s.lastError) return pill(this.t('inst.sso.run.failed'), 'bad');
    const r = s.lastRun;
    if (!r) return pill(this.t('inst.sso.imp.never'));
    if (r.counts.problems) return pill(this.t('inst.sso.imp.problems', { n: r.counts.problems }), 'warn');
    return pill(this.t('inst.sso.run.' + r.status), r.status === 'applied' ? 'ok' : '');
  }

  #source(c: InstContext, s: Source): TemplateResult {
    const remote = REMOTE_ROSTER_KINDS.includes(s.kind);
    const file = s.kind === 'csv' || s.kind === 'oneroster_csv';
    const line = [
      this.t('inst.sso.source.' + s.kind),
      s.lastSyncAt
        ? this.t('inst.sso.imp.last', { when: this.#when(s.lastSyncAt) })
        : s.lastRun
          ? this.t('inst.sso.imp.last', { when: this.#when(s.lastRun.createdAt) })
          : '',
      s.everyHours ? this.t('inst.sso.imp.every', { n: s.everyHours }) : '',
    ].filter(Boolean);
    const fid = 'sy-file-' + s.id;
    return html`<li class="ia-item sy-source" data-source=${s.id}>
      <span class="as-split"><b>${s.name}</b>${this.#state(s)}</span>
      <span class="ia-muted">${line.join(' · ')}</span>
      ${this.#attention(c, s)}
      ${(s.waiting ?? []).map(
        w =>
          html`<span class="as-split sy-wait">
            <span
              >${w.heldFor && this.i18n.has('inst.sso.held.' + w.heldFor) ? this.t('inst.sso.held.' + w.heldFor) : this.t('inst.sso.imp.ready', { n: changeCount(w) })}</span
            >
            <button type="button" class="ia-btn sy-open" @click=${() => void this.#open(c, w)}>
              ${icon('eye')}<span>${this.t('inst.sso.imp.check')}</span>
            </button>
          </span>`,
      )}
      ${this.failed('sync:' + s.id, 'file:' + s.id, 'resume:' + s.id)}
      <div class="ia-actions">
        ${
          remote
            ? html`<button type="button" class="ia-btn sy-sync" ?disabled=${!!this.busy} @click=${() => void this.#sync(c, s)}>
                ${icon('regenerate')}<span>${this.t('inst.sso.imp.syncNow')}</span>
              </button>`
            : nothing
        }
        ${
          file
            ? html`<button
                  type="button"
                  class="ia-btn sy-upload"
                  ?disabled=${!!this.busy}
                  @click=${() => this.querySelector<HTMLInputElement>('#' + CSS.escape(fid))?.click()}
                >
                  ${icon('upload')}<span>${this.t('inst.sso.imp.file')}</span>
                </button>
                <input
                  id=${fid}
                  hidden
                  type="file"
                  accept=".csv,text/csv"
                  aria-label=${this.t('inst.sso.imp.file')}
                  @change=${(e: Event) => void this.#file(e, c, s)}
                />`
            : nothing
        }
      </div>
    </li>`;
  }

  #preview(c: InstContext, run: Run): TemplateResult {
    const list = changesOf(run, this.filter);
    const n = changeCount(run);
    const tone: Record<string, '' | 'ok' | 'warn' | 'bad'> = { add: 'ok', update: '', remove: 'warn', restore: 'ok', held: 'warn' };
    const label = (f: Filter): string => {
      const k = f === 'all' ? n : f === 'problem' ? run.counts.problems : f === 'add' ? run.counts.add + run.counts.restore : run.counts[f];
      return this.t('inst.sso.imp.filter.' + f, { n: k });
    };
    return html`<section class="ia-card sy-preview" aria-labelledby="sy-ph">
      <h2 id="sy-ph" tabindex="-1">${this.t('inst.sso.imp.previewTitle')}</h2>
      <dl class="sc-facts">
        <div>
          <dt>${this.t('inst.sso.change.add')}</dt>
          <dd>${this.i18n.format.number(run.counts.add + run.counts.restore)}</dd>
        </div>
        <div>
          <dt>${this.t('inst.sso.change.update')}</dt>
          <dd>${this.i18n.format.number(run.counts.update)}</dd>
        </div>
        <div>
          <dt>${this.t('inst.sso.change.remove')}</dt>
          <dd>${this.i18n.format.number(run.counts.remove)}</dd>
        </div>
        ${
          run.counts.held
            ? html`<div>
                <dt>${this.t('inst.sso.change.held')}</dt>
                <dd>${this.i18n.format.number(run.counts.held)}</dd>
              </div>`
            : nothing
        }
        <div>
          <dt>${this.t('inst.sso.imp.unchanged')}</dt>
          <dd>${this.i18n.format.number(run.counts.unchanged)}</dd>
        </div>
      </dl>
      ${viewPick(
        this.t('inst.sso.imp.filterBy'),
        FILTERS.map(f => ({ id: f, label: label(f) })),
        this.filter,
        f => {
          this.filter = (FILTERS as readonly string[]).includes(f) ? (f as Filter) : 'all';
        },
        'sy-filter',
      )}
      ${
        this.filter === 'problem' || (this.filter === 'all' && run.problems.length)
          ? html`<ul class="ia-list sy-problems">
              ${run.problems.map(
                p =>
                  html`<li class="ia-item" data-kind="problem">
                    <span class="as-split"><b>${p.at}</b>${pill(this.t('inst.sso.imp.problem'), 'bad')}</span>
                    <span class="ia-muted"
                      >${this.i18n.has('inst.sso.roster.problem.' + p.code) ? this.t('inst.sso.roster.problem.' + p.code, { field: p.field ?? '', ...this.words4 }) : p.code}</span
                    >
                  </li>`,
              )}
            </ul>`
          : nothing
      }
      ${
        list.length
          ? html`<ul class="ia-list sy-changes">
              ${list.map(
                ch =>
                  html`<li class="ia-item" data-kind=${ch.action}>
                    <span class="as-split"><b>${ch.label}</b>${pill(this.t('inst.sso.change.' + ch.action), tone[ch.action] ?? '')}</span>
                    <span class="ia-muted">${this.t('inst.sso.imp.kind.' + ch.kind, this.words4)}</span>
                    ${
                      ch.action === 'held' && ch.kind === 'person'
                        ? html`<span class="ia-muted">${this.t('inst.sso.imp.heldWhy')}</span>
                            <button
                              type="button"
                              class="ia-btn sy-readmit"
                              ?disabled=${!!this.busy}
                              @click=${() => void this.#readmit(c, run, ch)}
                            >
                              ${icon('check')}<span>${this.t('inst.sso.imp.readmit')}</span>
                            </button>`
                        : nothing
                    }
                  </li>`,
              )}
            </ul>`
          : this.filter === 'problem'
            ? nothing
            : html`<p class="ia-muted">${this.t('inst.sso.imp.nothing')}</p>`
      }
      ${this.failed('apply', 'open')} ${this.failed('readmit', 'open')}
      <div class="ia-actions">
        <button type="button" class="ia-btn ia-main sy-apply" ?disabled=${!!this.busy || !n} @click=${() => void this.#apply(c, run)}>
          ${icon('check')}<span>${this.t('inst.sso.imp.apply', { n })}</span>
        </button>
        <button type="button" class="ia-btn" @click=${() => (this.run = null)}>
          ${icon('close')}<span>${this.t('inst.sso.imp.later')}</span>
        </button>
      </div>
    </section>`;
  }

  #add(c: InstContext, none: boolean): TemplateResult {
    const k = this.kind;
    const remote = (REMOTE_ROSTER_KINDS as readonly string[]).includes(k);
    return html`<details class="ad-fold sy-add" ?open=${none}>
      <summary>${icon('plus')}<span>${this.t('inst.sso.imp.add')}</span></summary>
      <form @submit=${(e: Event) => void this.#connect(e, c)} novalidate>
        <div class="sc-two">
          ${field(
            'sy-kind',
            this.t('inst.sso.imp.sourceKind'),
            html`<select id="sy-kind" name="kind" @change=${(e: Event) => (this.kind = (e.target as HTMLSelectElement).value)}>
              ${ROSTER_KINDS.filter(x => x !== 'scim').map(x => html`<option value=${x} ?selected=${x === k}>${this.t('inst.sso.source.' + x)}</option>`)}
            </select>`,
          )}
          ${field('sy-name', this.t('inst.sso.ui.name'), html`<input id="sy-name" name="name" maxlength="120" />`)}
          ${k === 'oneroster_rest' ? field('sy-base', this.t('inst.sso.imp.baseUrl'), html`<input id="sy-base" name="baseUrl" type="url" placeholder="https://" />`) : nothing}
          ${k === 'oneroster_rest' ? field('sy-token', this.t('inst.sso.imp.tokenUrl'), html`<input id="sy-token" name="tokenUrl" type="url" placeholder="https://" />`) : nothing}
          ${k === 'oneroster_rest' || k === 'ms_sds' ? field('sy-client', this.t('inst.sso.ui.clientId'), html`<input id="sy-client" name="clientId" autocomplete="off" />`) : nothing}
          ${k === 'ms_sds' ? field('sy-dir', this.t('inst.sso.ui.directory'), html`<input id="sy-dir" name="directory" autocomplete="off" />`) : nothing}
          ${k === 'google_classroom' ? field('sy-domain', this.t('inst.sso.imp.domain'), html`<input id="sy-domain" name="domain" autocomplete="off" />`) : nothing}
          ${remote ? field('sy-secret', this.t('inst.sso.ui.secret'), html`<input id="sy-secret" name="secret" type="password" autocomplete="off" />`, this.t('inst.sso.imp.secretTip')) : nothing}
          ${remote ? field('sy-every', this.t('inst.sso.imp.everyLabel'), html`<input id="sy-every" name="every" type="number" min="1" max="168" value="24" inputmode="numeric" />`) : nothing}
        </div>
        ${remote ? html`<label class="ia-check"><input type="checkbox" name="auto" checked />${this.t('inst.sso.imp.auto')}</label>` : nothing}
        ${this.failed('connect')}
        <div class="ia-actions">
          <button type="submit" class="ia-btn ia-main" ?disabled=${!!this.busy}>
            ${icon('check')}<span>${this.t('inst.sso.imp.connect')}</span>
          </button>
        </div>
      </form>
    </details>`;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    return html`<section class="ia-page ia-admin sc-page sy-page">
      <div class="ia-head">
        <span class="ia-row"
          ><h1 tabindex="-1">${this.t('inst.sso.imp.title')}</h1>
          ${instTip(this.t.bind(this), this.t('inst.sso.imp.tip'))}</span
        >
      </div>
      ${this.#data.render(
        this.i18n,
        d =>
          html`${
            d.sources.length
              ? html`<ul class="ia-list sy-sources">
                  ${d.sources.map(s => this.#source(c, s))}
                </ul>`
              : html`<p class="ia-muted">${this.t('inst.sso.imp.none')}</p>`
          }
          ${this.run ? this.#preview(c, this.run) : nothing} ${this.#add(c, !d.sources.length)}`,
      )}
    </section>`;
  }
}
