/**
 * #/inst/enrol/learners and #/inst/enrol/learner/:personId — the institution's learners, and one learner's "Student record"
 * (the owner's choice A: tabs; docs/adr/077). Details, Guardians, Support and History as tabs; each part shows only to the
 * people it is for (the server says which: `readable`, `writable`), and Support says who sees it — it is sealed. The
 * record's head offers "Change enrolment" (#/inst/enrol/learner/:personId/change, steps).
 */
import { html, nothing, type TemplateResult } from 'lit';
import { icon } from '../../../ui/kit/icons.ts';
import { InstLoad, instTip, personName } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import type { EnrolGetRecordOutput, EnrolGetHistoryOutput } from '../../../contracts/generated/ops-sdk.ts';
import { ACCOMMODATION_KINDS, GUARDIAN_RELATIONSHIPS } from '../../../contracts/enrolment.ts';
import { field, formValues, pill, SchoolScreen, tenantMembers, type Member } from '../../org/ui/school-kit.ts';

type Record_ = EnrolGetRecordOutput;
type Accommodation = NonNullable<Record_['accommodations']>['value'][number];
type Enrolment = EnrolGetHistoryOutput['enrolments'][number];

/** the enrolment a record is about now: the newest that has not been archived, else the newest */
export const currentEnrolment = (list: readonly Enrolment[]): Enrolment | undefined => {
  const sorted = [...list].sort((a, b) => b.from.localeCompare(a.from));
  return sorted.find(e => e.state !== 'archived') ?? sorted[0];
};

interface Rec {
  readonly record: Record_;
  readonly history: EnrolGetHistoryOutput;
  readonly classes: ReadonlyMap<string, string>;
}

export const loadRecord = async (ctx: InstContext): Promise<Rec> => {
  const personId = ctx.params['personId'] ?? '';
  const [record, history, classes] = await Promise.all([
    ctx.ops.enrolGetRecord({ tenantId: ctx.tenant.id, personId }),
    ctx.ops.enrolGetHistory({ tenantId: ctx.tenant.id, personId }),
    ctx.ops.classListSpaces({ tenantId: ctx.tenant.id }).then(
      r => new Map(r.spaces.map(s => [s.id, s.title] as const)),
      () => new Map<string, string>(),
    ),
  ]);
  await ctx.people.load([personId, ...history.changes.map(c => c.changedBy)]);
  return { record, history, classes };
};

export class EnrolLearners extends SchoolScreen {
  static override properties = { ...SchoolScreen.properties, q: { state: true } };
  declare q: string;
  #data = new InstLoad<readonly Member[]>(this, ctx => tenantMembers(ctx, 'learner'));

  constructor() {
    super();
    this.q = '';
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    return html`<section class="ia-page ia-admin sc-page el-page">
      <div class="ia-head"><h1 tabindex="-1">${this.word('learners')}</h1></div>
      ${this.#data.render(
        this.i18n,
        all => {
          const q = this.q.trim().toLocaleLowerCase();
          const list = q ? all.filter(m => (m.name ?? '').toLocaleLowerCase().includes(q)) : all;
          return html`<div class="ia-field am-filter">
              <label for="el-q">${this.t('inst.enrol.ui.learners.search')}</label>
              <input id="el-q" type="search" .value=${this.q} @input=${(e: Event) => (this.q = (e.target as HTMLInputElement).value)} />
            </div>
            <ul class="ia-list el-list">
              ${list.map(
                m =>
                  html`<li>
                    <a class="sc-link" href=${c.href('enrol.record', { personId: m.id })} data-person=${m.id}>
                      <span class="as-split"><b>${m.name ?? this.t('inst.person.unnamed')}</b>${icon('forward')}</span>
                    </a>
                  </li>`,
              )}
            </ul>
            ${list.length ? nothing : html`<p class="ia-muted">${this.t('inst.enrol.ui.learners.none')}</p>`}`;
        },
        { when: all => !all.length, text: this.t('inst.enrol.ui.learners.empty', this.words4) },
      )}
    </section>`;
  }
}

export class EnrolRecord extends SchoolScreen {
  static override properties = { ...SchoolScreen.properties, tab: { state: true } };
  declare tab: string;
  #data = new InstLoad<Rec>(this, loadRecord);

  constructor() {
    super();
    this.tab = 'details';
  }

  #day(d: string | undefined): string {
    return d
      ? this.i18n.format.date(d.length === 10 ? d + 'T00:00:00Z' : d, {
          dateStyle: 'medium',
          ...(d.length === 10 ? { timeZone: 'UTC' } : {}),
        })
      : '—';
  }

  /** an accommodation in words: its kind with its amount */
  accommodation(a: Accommodation): string {
    const base = this.t('inst.enrol.accommodation.' + a.kind, {
      percent: a.extraTimePercent ?? a.textScalePercent ?? 0,
      minutes: a.breakMinutesPerHour ?? 0,
    });
    return a.tool || a.description ? `${base}: ${a.tool ?? a.description ?? ''}` : base;
  }

  async #saveDetails(e: Event, c: InstContext, r: Record_): Promise<void> {
    const v = formValues(e);
    const keep = (k: string): Record<string, string> => (v[k] ? { [k]: v[k] } : {});
    const input = {
      tenantId: c.tenant.id,
      personId: r.personId,
      part: 'details' as const,
      revision: r.details?.revision ?? 0,
      details: {
        ...keep('legalName'),
        ...keep('preferredName'),
        ...keep('dateOfBirth'),
        ...keep('studentNumber'),
        ...keep('email'),
        ...keep('phone'),
        ...keep('address'),
      },
    };
    const ok = await this.act('details', input, key => c.ops.enrolUpdateRecord(input, { idempotencyKey: key }));
    if (ok) {
      this.toast('inst.enrol.ui.record.saved');
      await this.#data.reload();
    }
  }

  async #link(e: Event, c: InstContext, r: Record_): Promise<void> {
    const v = formValues(e);
    const rel = (GUARDIAN_RELATIONSHIPS as readonly string[]).includes(v['relationship'] ?? '')
      ? (v['relationship'] as (typeof GUARDIAN_RELATIONSHIPS)[number])
      : 'parent';
    const input = {
      tenantId: c.tenant.id,
      learnerId: r.personId,
      relationship: rel,
      contact: { name: v['name'] ?? '', ...(v['email'] ? { email: v['email'] } : {}), ...(v['phone'] ? { phone: v['phone'] } : {}) },
      receivesReports: v['reports'] === 'on',
    };
    const ok = await this.act('link', input, key => c.ops.enrolLinkGuardian(input, { idempotencyKey: key }));
    if (ok) {
      this.toast('inst.enrol.ui.record.linked');
      await this.#data.reload();
    }
  }

  async #accommodate(e: Event, c: InstContext, r: Record_): Promise<void> {
    const v = formValues(e);
    const kind = (ACCOMMODATION_KINDS as readonly string[]).includes(v['kind'] ?? '') ? (v['kind'] as Accommodation['kind']) : 'other';
    const n = Number(v['amount']) || 0;
    const accommodation: Accommodation = {
      kind,
      ...(kind === 'extra_time' ? { extraTimePercent: n || 25 } : {}),
      ...(kind === 'larger_text' ? { textScalePercent: n || 150 } : {}),
      ...(kind === 'rest_breaks' ? { breakMinutesPerHour: n || 5 } : {}),
      ...(v['note'] ? { description: v['note'] } : {}),
      appliesTo: ['exams', 'classwork'],
    };
    const input = { tenantId: c.tenant.id, personId: r.personId, accommodation, revision: r.accommodations?.revision ?? 0 };
    const ok = await this.act('accommodate', input, key => c.ops.enrolSetAccommodation(input, { idempotencyKey: key }));
    if (ok) {
      this.toast('inst.enrol.ui.record.accommodated');
      await this.#data.reload();
    }
  }

  #locked(): TemplateResult {
    return html`<p class="sc-note">${icon('lock')}<span>${this.t('inst.enrol.ui.record.notForYou')}</span></p>`;
  }

  #details(c: InstContext, r: Record_): TemplateResult {
    if (!r.readable.includes('details')) return this.#locked();
    const d = r.details?.value ?? {};
    const rows: [string, string][] = [
      ['legalName', d.legalName ?? '—'],
      ['preferredName', d.preferredName ?? '—'],
      ['dateOfBirth', this.#day(d.dateOfBirth)],
      ['studentNumber', d.studentNumber ?? '—'],
      ['email', d.email ?? '—'],
      ['phone', d.phone ?? '—'],
    ];
    return html`<dl class="sc-facts er-details">
        ${rows.map(
          ([k, v]) =>
            html`<div>
              <dt>${this.t('inst.enrol.ui.record.f.' + k)}</dt>
              <dd>${v}</dd>
            </div>`,
        )}
      </dl>
      ${
        r.writable.includes('details')
          ? html`<details class="ad-fold er-edit">
              <summary>${icon('edit')}<span>${this.t('inst.enrol.ui.record.edit')}</span></summary>
              <form @submit=${(e: Event) => void this.#saveDetails(e, c, r)} novalidate>
                <div class="sc-two">
                  ${(['legalName', 'preferredName', 'dateOfBirth', 'studentNumber', 'email', 'phone', 'address'] as const).map(k =>
                    field(
                      'er-' + k,
                      this.t('inst.enrol.ui.record.f.' + k),
                      html`<input
                        id=${'er-' + k}
                        name=${k}
                        type=${k === 'dateOfBirth' ? 'date' : k === 'email' ? 'email' : 'text'}
                        .value=${(d as Record<string, string | undefined>)[k] ?? ''}
                      />`,
                    ),
                  )}
                </div>
                ${this.failed('details')}
                <div class="ia-actions">
                  <button type="submit" class="ia-btn ia-main" ?disabled=${!!this.busy}>
                    ${icon('check')}<span>${this.t('inst.enrol.ui.record.save')}</span>
                  </button>
                </div>
              </form>
            </details>`
          : nothing
      }`;
  }

  #guardians(c: InstContext, r: Record_): TemplateResult {
    if (!r.readable.includes('guardians')) return this.#locked();
    return html`${
      r.guardians?.length
        ? html`<ul class="ia-list er-guardians">
            ${r.guardians.map(
              g =>
                html`<li class="ia-item">
                  <b>${g.contact.name}</b>
                  <span class="ia-muted"
                    >${[
                      this.t('inst.enrol.relationship.' + g.relationship),
                      g.receivesReports ? this.t('inst.enrol.ui.record.reports') : '',
                      g.emergency ? this.t('inst.enrol.ui.record.emergency') : '',
                    ]
                      .filter(Boolean)
                      .join(' · ')}</span
                  >
                </li>`,
            )}
          </ul>`
        : html`<p class="ia-muted">${this.t('inst.enrol.ui.record.noGuardians')}</p>`
    }
    ${
      r.writable.includes('guardians')
        ? html`<details class="ad-fold er-link">
            <summary>${icon('plus')}<span>${this.t('inst.enrol.ui.record.link')}</span></summary>
            <form @submit=${(e: Event) => void this.#link(e, c, r)} novalidate>
              <div class="sc-two">
                ${field('eg-name', this.t('inst.enrol.ui.record.gName'), html`<input id="eg-name" name="name" required maxlength="120" />`)}
                ${field(
                  'eg-rel',
                  this.t('inst.enrol.ui.record.gRel'),
                  html`<select id="eg-rel" name="relationship">
                    ${GUARDIAN_RELATIONSHIPS.map(x => html`<option value=${x}>${this.t('inst.enrol.relationship.' + x)}</option>`)}
                  </select>`,
                )}
                ${field('eg-email', this.t('inst.enrol.ui.record.f.email'), html`<input id="eg-email" name="email" type="email" />`)}
                ${field('eg-phone', this.t('inst.enrol.ui.record.f.phone'), html`<input id="eg-phone" name="phone" />`)}
              </div>
              <label class="ia-check"><input type="checkbox" name="reports" checked />${this.t('inst.enrol.ui.record.reports')}</label>
              ${this.failed('link')}
              <div class="ia-actions">
                <button type="submit" class="ia-btn ia-main" ?disabled=${!!this.busy}>
                  ${icon('check')}<span>${this.t('inst.enrol.ui.record.linkGo')}</span>
                </button>
              </div>
            </form>
          </details>`
        : nothing
    }`;
  }

  #support(c: InstContext, r: Record_): TemplateResult {
    const acc = r.readable.includes('accommodations');
    const plan = r.readable.includes('plan');
    if (!acc && !plan) return this.#locked();
    const list = r.accommodations?.value ?? [];
    const p = r.plan;
    return html`<p class="sc-note er-sealed">${icon('lock')}<span>${this.t('inst.enrol.ui.record.sealed')}</span></p>
      ${
        acc
          ? html`<h3>${this.t('inst.enrol.part.accommodations')}</h3>
              ${
                list.length
                  ? html`<ul class="ia-list er-acc">
                      ${list.map(
                        a =>
                          html`<li class="ia-item">
                            <b>${this.accommodation(a)}</b>
                            ${a.alters?.length ? html`<span class="ia-muted">${this.t('inst.enrol.alters', { constructs: this.i18n.format.list(a.alters.map(x => this.t('inst.enrol.construct.' + x))) })}</span>` : nothing}
                          </li>`,
                      )}
                    </ul>`
                  : html`<p class="ia-muted">${this.t('inst.enrol.ui.record.noAcc')}</p>`
              }`
          : nothing
      }
      ${
        plan
          ? html`<h3>${this.t('inst.enrol.part.plan')}</h3>
              ${
                p
                  ? html`<div class="ia-item">
                      <b>${this.t('inst.enrol.plan.' + p.value.kind)}</b>
                      <span class="ia-muted">${p.value.needs}</span>
                      <span class="ia-muted"
                        >${this.t('inst.enrol.audience.' + p.audience)}${p.value.reviewOn ? ' · ' + this.t('inst.enrol.ui.record.review', { day: this.#day(p.value.reviewOn) }) : ''}</span
                      >
                    </div>`
                  : html`<p class="ia-muted">${this.t('inst.enrol.ui.record.noPlan')}</p>`
              }`
          : nothing
      }
      ${
        r.writable.includes('accommodations')
          ? html`<details class="ad-fold er-addacc">
              <summary>${icon('plus')}<span>${this.t('inst.enrol.ui.record.addAcc')}</span></summary>
              <form @submit=${(e: Event) => void this.#accommodate(e, c, r)} novalidate>
                <div class="sc-two">
                  ${field(
                    'ea-kind',
                    this.t('inst.enrol.ui.record.accKind'),
                    html`<select id="ea-kind" name="kind">
                      ${ACCOMMODATION_KINDS.map(k => html`<option value=${k}>${this.t('inst.enrol.accommodation.' + k, { percent: '…', minutes: 0 }).replace(/\s*\(.*\)$/, '')}</option>`)}
                    </select>`,
                  )}
                  ${field('ea-amount', this.t('inst.enrol.ui.record.amount'), html`<input id="ea-amount" name="amount" type="number" min="1" inputmode="numeric" />`, this.t('inst.enrol.ui.record.amountTip'))}
                  ${field('ea-note', this.t('inst.enrol.ui.record.note'), html`<input id="ea-note" name="note" maxlength="500" />`)}
                </div>
                ${this.failed('accommodate')}
                <div class="ia-actions">
                  <button type="submit" class="ia-btn ia-main" ?disabled=${!!this.busy}>
                    ${icon('check')}<span>${this.t('inst.enrol.ui.record.addAccGo')}</span>
                  </button>
                </div>
              </form>
            </details>`
          : nothing
      }`;
  }

  #history(c: InstContext, d: Rec): TemplateResult {
    const list = [...d.history.changes].sort((a, b) => b.changedAt.localeCompare(a.changedAt));
    const cls = (id?: string): string => (id ? (d.classes.get(id) ?? this.word('class')) : '');
    if (!list.length)
      return html`<ul class="ia-list er-history">
        ${d.history.enrolments.map(
          e =>
            html`<li class="ia-item">
              <b>${this.#day(e.from)} · ${this.t('inst.enrol.action.enrol')}</b><span class="ia-muted">${cls(e.classId)}</span>
            </li>`,
        )}
      </ul>`;
    return html`<ul class="ia-list er-history">
      ${list.map(
        ch =>
          html`<li class="ia-item">
            <span class="as-split"
              ><b>${this.#day(ch.changedAt)} · ${this.t('inst.enrol.action.' + ch.action, this.words4)}</b
              >${pill(this.t('inst.enrol.state.' + ch.toState, this.words4))}</span
            >
            ${ch.fromClassId || ch.toClassId ? html`<span class="ia-muted">${[cls(ch.fromClassId), cls(ch.toClassId)].filter(Boolean).join(' → ')}</span>` : nothing}
            ${ch.destination ? html`<span class="ia-muted">${ch.destination}</span>` : nothing}
            ${ch.reason ? html`<span class="ia-muted">${this.i18n.has('inst.enrol.history.reason.' + ch.reason) ? this.t('inst.enrol.history.reason.' + ch.reason) : ch.reason}</span>` : nothing}
            <span class="ia-muted">${this.t('inst.enrol.ui.record.by', { name: personName(c, this.t.bind(this), ch.changedBy) })}</span>
          </li>`,
      )}
    </ul>`;
  }

  #page(c: InstContext, d: Rec): TemplateResult {
    const now = currentEnrolment(d.history.enrolments);
    const name = personName(c, this.t.bind(this), d.record.personId);
    return html`<div class="ia-head">
        <span class="ia-row"
          ><h1 tabindex="-1">${name}</h1>
          ${instTip(this.t.bind(this), this.t('inst.enrol.ui.record.tip'))}
          ${now?.classId ? pill(d.classes.get(now.classId) ?? this.word('class')) : nothing}
          ${now ? pill(this.t('inst.enrol.state.' + now.state, this.words4), now.state === 'active' ? 'ok' : 'warn') : nothing}</span
        >
        ${
          now
            ? html`<a class="ia-btn er-change" href=${c.href('enrol.change', { personId: d.record.personId })}
                >${icon('forward')}<span>${this.t('inst.enrol.ui.change.title')}</span></a
              >`
            : nothing
        }
      </div>
      <noema-tabs
        label=${name}
        .tabs=${[
          { id: 'details', label: this.t('inst.enrol.part.details') },
          { id: 'guardians', label: this.t('inst.enrol.part.guardians') },
          { id: 'support', label: this.t('inst.enrol.ui.record.support'), icon: 'lock' },
          { id: 'history', label: this.t('inst.enrol.ui.record.history') },
        ]}
        selected=${this.tab}
        @noema-change=${(e: CustomEvent<{ id: string }>) => {
          this.tab = e.detail.id;
        }}
      >
        <div slot="details" class="ad-fold">${this.#details(c, d.record)}</div>
        <div slot="guardians" class="ad-fold">${this.#guardians(c, d.record)}</div>
        <div slot="support" class="ad-fold">${this.#support(c, d.record)}</div>
        <div slot="history" class="ad-fold">${this.#history(c, d)}</div>
      </noema-tabs>`;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    return html`<section class="ia-page ia-admin sc-page er-page">${this.#data.render(this.i18n, d => this.#page(c, d))}</section>`;
  }
}
