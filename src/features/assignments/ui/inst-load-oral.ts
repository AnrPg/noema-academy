/**
 * Authenticity: a short oral check (docs/adr/086; the owner's choice C, with B as well). No proctoring, camera or AI
 * detection: a talk about the work, and the teacher's own judgement with its reason.
 *   #/inst/load/oral                    C (default): each check as a card with its state — to schedule (when, how long,
 *                                       where), scheduled (after the talk: notes, the judgement and its reason), done;
 *                                       Call off under the ⋮. B: the list of the open checks.
 *   #/inst/load/history/:submissionId   how a hand-in came together (started, files, hand-ins, asked again: facts only),
 *                                       then "Ask for a short oral check" with the reason, which only staff see.
 */
import { html, nothing, type TemplateResult } from 'lit';
import type { AssignListOralChecksOutput } from '../../../contracts/generated/ops-sdk.ts';
import { icon } from '../../../ui/kit/icons.ts';
import { InstLoad, instMenu, instTip, personName } from '../../../ui/screens/inst/kit.ts';
import { localIn, viewOf } from '../../communication/ui/inst-comm-model.ts';
import { LoadScreen } from './inst-load-week.ts';

type Check = AssignListOralChecksOutput['oralChecks'][number];
const VIEWS = ['c', 'b'] as const;
const OUTCOMES = ['explained', 'partly', 'not_explained'] as const;

interface Draft {
  at: string;
  minutes: number;
  place: string;
  notes: string;
  outcome: string;
  why: string;
}

export class LoadOral extends LoadScreen {
  static override properties = { ...LoadScreen.properties };
  #drafts = new Map<string, Draft>();
  #data = new InstLoad(this, async ctx => {
    const tenantId = ctx.tenant.id;
    const c = viewOf(VIEWS, ctx.query['view']) === 'c';
    const checks = (await ctx.ops.assignListOralChecks({ tenantId, ...(c ? { states: ['flagged', 'scheduled', 'done'] as const } : {}) }))
      .oralChecks;
    const classes = [...new Set(checks.map(x => x.classId))];
    const lists = await Promise.all(
      classes.map(classId => ctx.ops.assignListForClass({ tenantId, classId }).catch(() => ({ assignments: [] }))),
    );
    const titles = new Map(lists.flatMap(l => l.assignments.map(a => [a.id, a.title] as const)));
    await ctx.people.load(checks.map(x => x.learnerId));
    return { checks, titles };
  });

  get #view(): (typeof VIEWS)[number] {
    return viewOf(VIEWS, this.ctx?.query['view']);
  }

  #draft(x: Check): Draft {
    let d = this.#drafts.get(x.id);
    if (!d) {
      const tomorrow = new Date(this.services.clock.now() + 86_400_000);
      tomorrow.setHours(14, 0, 0, 0);
      d = {
        at: x.scheduledAt ? localIn(Date.parse(x.scheduledAt)) : localIn(tomorrow.getTime()),
        minutes: x.minutes ?? 10,
        place: x.place ?? '',
        notes: x.notes ?? '',
        outcome: x.outcome ?? '',
        why: x.outcomeReason ?? '',
      };
      this.#drafts.set(x.id, d);
    }
    return d;
  }

  async #schedule(x: Check): Promise<void> {
    const c = this.ctx;
    const d = this.#draft(x);
    if (!c) return;
    if (!d.at || !d.place.trim()) {
      this.cmd.fail('schedule:' + x.id, this.t('inst.assign.oral.needWhen'));
      return;
    }
    const input = {
      tenantId: c.tenant.id,
      oralCheckId: x.id,
      expectedRevision: x.revision,
      at: new Date(d.at).toISOString(),
      minutes: d.minutes,
      place: d.place.trim(),
    };
    const out = await this.act(
      'schedule:' + x.id,
      input,
      key => c.ops.assignScheduleOralCheck(input, { idempotencyKey: key }),
      this.t('inst.assign.oral.scheduledToast'),
    );
    if (out) {
      this.#drafts.delete(x.id);
      void this.#data.reload();
    }
  }

  async #record(x: Check): Promise<void> {
    const c = this.ctx;
    const d = this.#draft(x);
    if (!c) return;
    const outcome = OUTCOMES.find(o => o === d.outcome);
    if (!d.notes.trim() || !outcome || !d.why.trim()) {
      this.cmd.fail('record:' + x.id, this.t('inst.assign.oral.needNotes'));
      return;
    }
    const input = {
      tenantId: c.tenant.id,
      oralCheckId: x.id,
      expectedRevision: x.revision,
      notes: d.notes.trim(),
      outcome,
      outcomeReason: d.why.trim(),
    };
    const out = await this.act(
      'record:' + x.id,
      input,
      key => c.ops.assignRecordOralCheck(input, { idempotencyKey: key }),
      this.t('inst.assign.oral.recorded'),
    );
    if (out) {
      this.#drafts.delete(x.id);
      void this.#data.reload();
    }
  }

  async #cancel(x: Check): Promise<void> {
    const c = this.ctx;
    if (!c) return;
    const input = { tenantId: c.tenant.id, oralCheckId: x.id, expectedRevision: x.revision };
    const out = await this.act(
      'cancel:' + x.id,
      input,
      key => c.ops.assignCancelOralCheck(input, { idempotencyKey: key }),
      this.t('inst.assign.oral.cancelled'),
    );
    if (out) void this.#data.reload();
  }

  #pill(x: Check): TemplateResult {
    const cls = x.state === 'done' ? 'cm-pill-ok' : x.state === 'flagged' ? 'cm-pill-warn' : '';
    return html`<span class="ia-pill ${cls}"
      >${x.state === 'scheduled' && x.scheduledAt ? this.when(x.scheduledAt) : this.t('inst.assign.oral.state.' + x.state)}</span
    >`;
  }

  #name(x: Check, titles: ReadonlyMap<string, string>): string {
    const c = this.ctx;
    const who = c ? personName(c, k => this.t(k), x.learnerId) : '';
    return `${who} · ${titles.get(x.assignmentId) ?? this.t('inst.assign.oral.work')}`;
  }

  #menu(x: Check, titles: ReadonlyMap<string, string>): TemplateResult {
    const c = this.ctx;
    const open = x.state === 'flagged' || x.state === 'scheduled';
    return instMenu(this.t('inst.assign.oral.actions', { what: this.#name(x, titles) }), [
      ...(x.submissionId && c
        ? [
            {
              label: this.t('inst.assign.oral.history'),
              icon: 'list' as const,
              href: c.href('load.history', { submissionId: x.submissionId }),
            },
          ]
        : []),
      ...(open
        ? [{ label: this.t('inst.assign.oral.callOff'), icon: 'close' as const, cls: 'ld-cancel', run: () => void this.#cancel(x) }]
        : []),
    ]);
  }

  #card(x: Check, titles: ReadonlyMap<string, string>): TemplateResult {
    const d = this.#draft(x);
    const id = (k: string): string => `ld-${k}-${x.id}`;
    const set = (k: 'at' | 'place' | 'notes' | 'why') => (e: Event) => {
      d[k] = (e.target as HTMLInputElement).value;
      this.cmd.clear();
    };
    let body: TemplateResult;
    if (x.state === 'flagged')
      body = html`<div class="cm-two">
          ${this.field(id('at'), this.t('inst.assign.oral.when'), html`<input id=${id('at')} type="datetime-local" .value=${d.at} @input=${set('at')} />`)}
          ${this.field(
            id('min'),
            this.t('inst.assign.oral.minutes'),
            html`<input
              id=${id('min')}
              type="number"
              min="5"
              max="30"
              .value=${String(d.minutes)}
              @input=${(e: Event) => (d.minutes = Number((e.target as HTMLInputElement).value))}
            />`,
          )}
          ${this.field(id('place'), this.t('inst.assign.oral.place'), html`<input id=${id('place')} maxlength="120" .value=${d.place} @input=${set('place')} />`)}
        </div>
        <p class="cm-note">
          <span class="cm-ico" aria-hidden="true">${icon('info')}</span><span>${this.t('inst.assign.oral.tellThem')}</span>
        </p>
        ${this.cmd.failure('schedule:' + x.id)}
        <div class="cm-acts">
          ${this.btn(this.t('inst.assign.oral.schedule'), () => void this.#schedule(x), { icon: 'today', main: true, cls: 'ld-schedule' })}
        </div>`;
    else if (x.state === 'scheduled' && x.scheduledAt && Date.parse(x.scheduledAt) > this.services.clock.now())
      // the notes are kept after the talk (the server refuses them before it)
      body = html`<p class="ia-muted">
          ${this.t('inst.assign.oral.at', { when: this.when(x.scheduledAt), minutes: x.minutes ?? 10, place: x.place ?? '' })}
        </p>
        <p class="cm-note ld-later">
          <span class="cm-ico" aria-hidden="true">${icon('info')}</span><span>${this.t('inst.assign.oral.afterTalk')}</span>
        </p>`;
    else if (x.state === 'scheduled')
      body = html`<p class="ia-muted">
          ${this.t('inst.assign.oral.at', { when: this.when(x.scheduledAt ?? ''), minutes: x.minutes ?? 10, place: x.place ?? '' })}
        </p>
        ${this.field(id('notes'), this.t('inst.assign.oral.notes'), html`<textarea id=${id('notes')} .value=${d.notes} @input=${set('notes')}></textarea>`)}
        <fieldset>
          <legend>${this.t('inst.assign.oral.judgement')}</legend>
          ${OUTCOMES.map(
            o =>
              html`<label class="cm-chk"
                ><input
                  type="radio"
                  name=${id('outcome')}
                  value=${o}
                  .checked=${d.outcome === o}
                  @change=${() => {
                    d.outcome = o;
                    this.cmd.clear();
                  }}
                />${this.t('inst.assign.oral.outcome.' + o)}</label
              >`,
          )}
        </fieldset>
        ${this.field(id('why'), this.t('inst.assign.oral.why'), html`<input id=${id('why')} maxlength="1000" .value=${d.why} @input=${set('why')} />`)}
        ${this.cmd.failure('record:' + x.id)}
        <div class="cm-acts">
          ${this.btn(this.t('inst.assign.oral.record'), () => void this.#record(x), { icon: 'check', main: true, cls: 'ld-record' })}
        </div>`;
    else
      body = html`<p>
          <b>${this.t('inst.assign.oral.outcome.' + (x.outcome ?? 'explained'))}</b>${x.outcomeReason ? ' · ' + x.outcomeReason : ''}
        </p>
        ${x.notes ? html`<p class="ia-muted">${x.notes}</p>` : nothing}`;
    return html`<article class="ia-card cm-form ld-check" data-state=${x.state}>
      <div class="cm-split">
        <h2>${this.#name(x, titles)}</h2>
        <span class="ia-row">${this.#pill(x)}${this.#menu(x, titles)}</span>
      </div>
      ${x.reason ? html`<p class="ia-muted">${this.t('inst.assign.oral.why2', { reason: x.reason })}</p>` : nothing}
      ${this.cmd.failure('cancel:' + x.id)} ${body}
    </article>`;
  }

  #page(checks: readonly Check[], titles: ReadonlyMap<string, string>): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    if (!checks.length) return html`<p class="ia-muted">${this.t('inst.assign.oral.none')}</p>`;
    if (this.#view === 'c') return html`${checks.map(x => this.#card(x, titles))}`;
    return html`<ul class="ia-list">
      ${checks.map(
        x =>
          html`<li class="ia-item ld-row" data-state=${x.state}>
            <span class="cm-split"
              ><b>${this.#name(x, titles)}</b><span class="ia-row">${this.#pill(x)}${this.#menu(x, titles)}</span></span
            >
            ${x.reason ? html`<span class="ia-muted">${x.reason}</span>` : nothing}
          </li>`,
      )}
    </ul>`;
  }

  override render(): TemplateResult {
    if (!this.ctx) return html``;
    return html`<section class="ia-page ia-comm ia-load">
      <div class="ia-head">
        <h1>${this.t('inst.assign.oral.list')}</h1>
        ${instTip(k => this.t(k), this.t('inst.assign.oral.noProctoring'))}
      </div>
      ${this.views('load.oral', VIEWS, this.#view, v => this.t('inst.assign.oral.view.' + v))}
      ${this.#data.render(this.i18n, ({ checks, titles }) => this.#page(checks, titles))}
    </section>`;
  }
}

export class LoadHistory extends LoadScreen {
  static override properties = { ...LoadScreen.properties };
  #asking = false;
  #reason = '';
  #data = new InstLoad(this, async ctx => {
    const h = await ctx.ops.assignGetWritingHistory({ tenantId: ctx.tenant.id, submissionId: ctx.params['submissionId'] ?? '' });
    await ctx.people.load([h.learnerId]);
    return h;
  });

  async #ask(): Promise<void> {
    const c = this.ctx;
    if (!c) return;
    if (!this.#reason.trim()) {
      this.cmd.fail('ask', this.t('inst.assign.oral.needReason'));
      return;
    }
    const input = { tenantId: c.tenant.id, submissionId: c.params['submissionId'] ?? '', reason: this.#reason.trim() };
    const out = await this.act(
      'ask',
      input,
      key => c.ops.assignRequestOralCheck(input, { idempotencyKey: key }),
      this.t('inst.assign.oral.asked'),
    );
    if (out) c.go(c.href('load.oral'));
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    return html`<section class="ia-page ia-comm ia-load">
      ${this.#data.render(
        this.i18n,
        h =>
          html`<div class="ia-head">
              <h1>${this.t('inst.assign.oral.historyOf', { name: personName(c, k => this.t(k), h.learnerId) })}</h1>
            </div>
            <ol class="ia-list ld-history">
              ${h.events.map(
                e =>
                  html`<li class="ia-item">
                    <span class="cm-split"
                      ><b>${this.when(e.at)}</b
                      >${e.late ? html`<span class="ia-pill cm-pill-warn">${this.t('inst.assign.oral.ev.late')}</span>` : nothing}</span
                    >
                    <span class="ia-muted"
                      >${[
                        this.t('inst.assign.oral.ev.' + e.kind, { n: e.version }),
                        e.characters !== undefined ? this.t('inst.assign.oral.ev.characters', { n: e.characters }) : '',
                        e.partKind ? this.t('inst.assign.oral.ev.part', { kind: e.partKind }) : '',
                        e.offline ? this.t('inst.assign.oral.ev.offline') : '',
                      ]
                        .filter(Boolean)
                        .join(' · ')}</span
                    >
                  </li>`,
              )}
            </ol>
            <p class="ia-row ia-muted">
              ${this.t('inst.assign.oral.factsOnly')}${instTip(k => this.t(k), this.t('inst.assign.oral.noProctoring'))}
            </p>
            ${
              this.#asking
                ? html`<div class="ia-card cm-form">
                    ${this.field(
                      'ld-reason',
                      this.t('inst.assign.oral.reason'),
                      html`<textarea
                        id="ld-reason"
                        maxlength="1000"
                        .value=${this.#reason}
                        @input=${(e: Event) => (this.#reason = (e.target as HTMLTextAreaElement).value)}
                      ></textarea>`,
                      this.t('inst.assign.oral.reasonHint'),
                    )}
                    ${this.cmd.failure('ask')}
                    <div class="cm-acts">
                      ${this.btn(this.t('inst.assign.oral.send'), () => void this.#ask(), { icon: 'send', main: true, cls: 'ld-send' })}
                      ${this.btn(this.t('inst.comm.cancel'), () => {
                        this.#asking = false;
                        this.requestUpdate();
                      })}
                    </div>
                  </div>`
                : html`<div class="cm-acts">
                    ${this.btn(
                      this.t('inst.assign.oral.ask'),
                      () => {
                        this.#asking = true;
                        this.requestUpdate();
                      },
                      { icon: 'chat', main: true, cls: 'ld-ask' },
                    )}
                  </div>`
            }`,
      )}
    </section>`;
  }
}
