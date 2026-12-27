/**
 * #/inst/comm/announce — announcements (docs/adr/082; the owner's choice A, with B and C as views):
 *   staff  A (default)  one form — title, text, who gets it (the school, a unit, a class; staff, learners, guardians),
 *                       now or at a set time — with the sent and scheduled ones listed below it;
 *          B            the list first with a filter (all, sent, scheduled, cancelled); "New" unfolds the form;
 *          C            a feed of cards, newest first: how many it reached, a ⋮ to edit or cancel a scheduled one, or
 *                       to send one again; "New announcement" unfolds the form.
 *   learners and guardians: what reached them, newest first.
 * A scheduled announcement can be changed or cancelled until it goes (comm.schedule_announcement with its revision).
 */
import { html, nothing, type TemplateResult } from 'lit';
import type { CommListAnnouncementsOutput } from '../../../contracts/generated/ops-sdk.ts';
import { icon } from '../../../ui/kit/icons.ts';
import { InstLoad, instMenu, instTip, personName } from '../../../ui/screens/inst/kit.ts';
import { CommScreen } from './inst-comm-kit.ts';
import { ANN_FILTERS, filterAnnouncements, laterOk, localIn, targetOf, targetValue, viewOf, type AnnFilter } from './inst-comm-model.ts';

type Ann = CommListAnnouncementsOutput['announcements'][number];
const VIEWS = ['a', 'b', 'c'] as const;
const AUD = ['staff', 'learners', 'guardians'] as const;

interface Draft {
  title: string;
  body: string;
  target: string;
  audience: Set<string>;
  later: boolean;
  at: string;
  editing: { id: string; revision: number } | null;
}

interface Data {
  readonly list: readonly Ann[];
  readonly next?: string;
  readonly classes: ReadonlyMap<string, string>;
  readonly units: ReadonlyMap<string, string>;
}

export class CommAnnounce extends CommScreen {
  static override properties = { ...CommScreen.properties };
  #draft: Draft = this.#empty('');
  #open = false;
  #filter: AnnFilter = 'all';
  #more: Ann[] = [];
  #data = new InstLoad(this, async (ctx): Promise<Data> => {
    const staff = ctx.can('owner', 'admin', 'teacher', 'staff');
    const tenantId = ctx.tenant.id;
    const [out, spaces, tree] = await Promise.all([
      ctx.ops.commListAnnouncements({ tenantId, ...(staff ? { managed: true } : { received: true }), limit: 50 }),
      ctx.ops.classListSpaces({ tenantId }).catch(() => ({ spaces: [] })),
      staff ? ctx.ops.orgGetTree({ tenantId }).catch(() => ({ units: [] })) : Promise.resolve({ units: [] }),
    ]);
    this.#more = [];
    const classes = new Map(spaces.spaces.filter(s => !staff || s.teacher || ctx.can('owner', 'admin')).map(s => [s.id, s.title] as const));
    const units = new Map(tree.units.filter(u => u.kind !== 'class' && u.status === 'active').map(u => [u.id, u.name] as const));
    if (!this.#draft.target) this.#draft = this.#empty(this.#firstTarget(classes, units));
    await ctx.people.load(out.announcements.map(a => a.createdBy));
    return { list: out.announcements, ...(out.next ? { next: out.next } : {}), classes, units };
  });

  #empty(target: string): Draft {
    return { title: '', body: '', target, audience: new Set(['learners']), later: false, at: '', editing: null };
  }

  #firstTarget(classes: ReadonlyMap<string, string>, units: ReadonlyMap<string, string>): string {
    const cls = [...classes.keys()][0];
    if (cls) return 'class:' + cls;
    const unit = [...units.keys()][0];
    if (unit) return 'unit:' + unit;
    return this.ctx?.can('owner', 'admin') ? 'school' : '';
  }

  get #view(): (typeof VIEWS)[number] {
    return viewOf(VIEWS, this.ctx?.query['view']);
  }

  #where(a: Pick<Ann, 'scope' | 'classId' | 'unitId'>, d: Data): string {
    if (a.scope === 'class') return d.classes.get(a.classId ?? '') ?? this.t('inst.comm.scope.class', this.terms);
    if (a.scope === 'unit') return d.units.get(a.unitId ?? '') ?? this.t('inst.comm.scope.unit', this.terms);
    return this.t('inst.comm.scope.school');
  }

  #who(a: Pick<Ann, 'audience'>): string {
    return this.i18n.format.list(
      a.audience.map(x => this.t('inst.comm.audience.' + x)),
      { type: 'conjunction' },
    );
  }

  async #send(): Promise<void> {
    const c = this.ctx;
    const d = this.#draft;
    if (!c) return;
    const target = targetOf(d.target);
    if (!d.title.trim() || !d.body.trim() || !target || !d.audience.size) {
      this.cmd.fail('send', this.t('inst.comm.ann.incomplete'));
      return;
    }
    const now = this.services.clock.now();
    const at = d.later && d.at ? new Date(d.at).toISOString() : '';
    if ((d.later || d.editing) && !laterOk(at, now)) {
      this.cmd.fail('send', this.t('inst.comm.ann.tooSoon'));
      return;
    }
    const input = {
      tenantId: c.tenant.id,
      ...target,
      audience: [...d.audience].filter((x): x is (typeof AUD)[number] => (AUD as readonly string[]).includes(x)),
      title: d.title.trim(),
      body: d.body.trim(),
    };
    const out = at
      ? await this.act(
          'send',
          { ...input, at, e: d.editing },
          key =>
            c.ops.commScheduleAnnouncement(
              { ...input, sendAt: at, ...(d.editing ? { announcementId: d.editing.id, revision: d.editing.revision } : {}) },
              { idempotencyKey: key },
            ),
          this.t('inst.comm.ann.scheduled', { when: this.when(at) }),
        )
      : await this.act('send', input, key => c.ops.commAnnounce(input, { idempotencyKey: key }), '');
    if (!out) return;
    if (!at) c.toast(this.t('inst.comm.ann.sent', { n: out.recipients }));
    this.#draft = this.#empty(d.target);
    this.#open = false;
    void this.#data.reload();
  }

  async #cancel(a: Ann): Promise<void> {
    const c = this.ctx;
    if (!c) return;
    const out = await this.act(
      'cancel',
      a.id,
      key => c.ops.commCancelAnnouncement({ tenantId: c.tenant.id, announcementId: a.id }, { idempotencyKey: key }),
      this.t('inst.comm.ann.cancelled'),
    );
    if (out) void this.#data.reload();
  }

  /** the form filled with an announcement: to change a scheduled one, or to send it again */
  #fill(a: Ann, edit: boolean): void {
    this.#draft = {
      title: a.title,
      body: a.body,
      target: targetValue(a),
      audience: new Set(a.audience),
      later: edit,
      at: edit ? localIn(Date.parse(a.sendAt)) : '',
      editing: edit ? { id: a.id, revision: a.revision } : null,
    };
    this.#open = true;
    this.cmd.clear();
    this.requestUpdate();
    void this.updateComplete.then(() => this.querySelector<HTMLInputElement>('#cm-ann-title')?.focus());
  }

  async #showMore(next: string): Promise<void> {
    const c = this.ctx;
    if (!c) return;
    const out = await this.cmd.run('more', next, () =>
      c.ops.commListAnnouncements({
        tenantId: c.tenant.id,
        ...(this.staff ? { managed: true } : { received: true }),
        cursor: next,
        limit: 50,
      }),
    );
    if (out) {
      this.#more = [...this.#more, ...out.announcements];
      this.requestUpdate();
    }
  }

  #form(d: Data): TemplateResult {
    const f = this.#draft;
    const set = (k: 'title' | 'body' | 'at') => (e: Event) => {
      f[k] = (e.target as HTMLInputElement).value;
      this.cmd.clear();
    };
    const canSchool = !!this.ctx?.can('owner', 'admin');
    return html`<form
      class="ia-card cm-form cm-ann-form"
      @submit=${(e: Event) => {
        e.preventDefault();
        void this.#send();
      }}
    >
      ${f.editing ? html`<p class="ia-pill">${this.t('inst.comm.ann.editing')}</p>` : nothing}
      ${this.field('cm-ann-title', this.t('inst.comm.ann.titleField'), html`<input id="cm-ann-title" maxlength="200" .value=${f.title} @input=${set('title')} />`)}
      ${this.field('cm-ann-body', this.t('inst.comm.ann.body'), html`<textarea id="cm-ann-body" .value=${f.body} @input=${set('body')}></textarea>`)}
      <div class="cm-two">
        ${this.field(
          'cm-ann-to',
          this.t('inst.comm.ann.to'),
          html`<select
            id="cm-ann-to"
            @change=${(e: Event) => {
              f.target = (e.target as HTMLSelectElement).value;
            }}
          >
            ${canSchool ? html`<option value="school" ?selected=${f.target === 'school'}>${this.t('inst.comm.scope.school')}</option>` : nothing}
            ${[...d.units].map(([id, name]) => html`<option value=${'unit:' + id} ?selected=${f.target === 'unit:' + id}>${name}</option>`)}
            ${[...d.classes].map(([id, name]) => html`<option value=${'class:' + id} ?selected=${f.target === 'class:' + id}>${name}</option>`)}
          </select>`,
        )}
        <fieldset>
          <legend>${this.t('inst.comm.ann.who')}</legend>
          ${AUD.map(
            a =>
              html`<label class="cm-chk"
                ><input
                  type="checkbox"
                  class="cm-aud"
                  value=${a}
                  .checked=${f.audience.has(a)}
                  @change=${(e: Event) => {
                    if ((e.target as HTMLInputElement).checked) f.audience.add(a);
                    else f.audience.delete(a);
                  }}
                />${this.t('inst.comm.audience.' + a)}</label
              >`,
          )}
        </fieldset>
      </div>
      <div class="cm-two">
        ${this.field(
          'cm-ann-when',
          this.t('inst.comm.ann.when'),
          html`<select
            id="cm-ann-when"
            ?disabled=${!!f.editing}
            @change=${(e: Event) => {
              f.later = (e.target as HTMLSelectElement).value === 'later';
              this.requestUpdate();
            }}
          >
            <option value="now" ?selected=${!f.later}>${this.t('inst.comm.ann.now')}</option>
            <option value="later" ?selected=${f.later}>${this.t('inst.comm.ann.later')}</option>
          </select>`,
        )}
        ${
          f.later
            ? this.field(
                'cm-ann-at',
                this.t('inst.comm.ann.at'),
                html`<input id="cm-ann-at" type="datetime-local" .value=${f.at} @input=${set('at')} />`,
              )
            : nothing
        }
      </div>
      ${this.cmd.failure('send')}
      <div class="cm-acts">
        <button type="submit" class="ia-btn cm-main cm-send" ?disabled=${this.busy}>
          ${icon(f.later ? 'today' : 'send')}<span
            >${this.t(f.editing ? 'inst.comm.ann.save' : f.later ? 'inst.comm.ann.schedule' : 'inst.comm.ann.send')}</span
          >
        </button>
        ${
          f.editing || this.#view !== 'a'
            ? this.btn(this.t('inst.comm.cancel'), () => {
                this.#draft = this.#empty(f.target);
                this.#open = false;
                this.requestUpdate();
              })
            : nothing
        }
      </div>
    </form>`;
  }

  #status(a: Ann): TemplateResult {
    const cls = a.status === 'published' ? 'cm-pill-ok' : a.status === 'scheduled' ? '' : 'cm-pill-warn';
    return html`<span class="ia-pill ${cls}">${this.t('inst.comm.status.' + a.status)}</span>`;
  }

  #line(a: Ann, d: Data): string {
    const when =
      a.status === 'scheduled' ? this.t('inst.comm.ann.goes', { when: this.when(a.sendAt) }) : this.when(a.publishedAt ?? a.sendAt);
    return `${this.#where(a, d)} · ${this.#who(a)} · ${when}`;
  }

  #menu(a: Ann): TemplateResult {
    const items = [
      ...(a.editable && a.status === 'scheduled'
        ? [
            {
              label: this.t('inst.comm.ann.edit'),
              icon: 'edit' as const,
              cls: 'cm-edit',
              run: () => {
                this.#fill(a, true);
              },
            },
            { label: this.t('inst.comm.ann.cancel'), icon: 'close' as const, cls: 'cm-cancel', run: () => void this.#cancel(a) },
          ]
        : []),
      {
        label: this.t('inst.comm.ann.again'),
        icon: 'send' as const,
        cls: 'cm-again',
        run: () => {
          this.#fill(a, false);
        },
      },
    ];
    return instMenu(this.t('inst.comm.ann.actions', { title: a.title }), items);
  }

  /** the announcement the address names (?ann=…: a notification of one sent, or of one that missed its time) */
  #asked(a: Ann): boolean {
    return !!a.id && a.id === this.ctx?.query['ann'];
  }

  #scrolled = '';
  override updated(changed: Map<string, unknown>): void {
    super.updated(changed);
    const id = this.ctx?.query['ann'] ?? '';
    if (!id || id === this.#scrolled) return;
    const el = this.querySelector<HTMLElement>(`.cm-ann[data-id="${CSS.escape(id)}"]`);
    if (!el) return;
    this.#scrolled = id;
    el.scrollIntoView({ block: 'center' });
  }

  #row(a: Ann, d: Data): TemplateResult {
    return html`<li
      class="ia-item cm-ann ${this.#asked(a) ? 'cm-focus' : ''}"
      data-id=${a.id}
      data-status=${a.status}
      aria-current=${this.#asked(a) ? 'true' : nothing}
    >
      <span class="cm-split"><b>${a.title}</b><span class="ia-row">${this.#status(a)}${this.staff ? this.#menu(a) : nothing}</span></span>
      <span class="ia-muted">${this.#line(a, d)}</span>
    </li>`;
  }

  #card(a: Ann, d: Data): TemplateResult {
    return html`<article
      class="ia-card cm-ann ${this.#asked(a) ? 'cm-focus' : ''}"
      data-id=${a.id}
      data-status=${a.status}
      aria-current=${this.#asked(a) ? 'true' : nothing}
    >
      <div class="cm-split">
        <h2>${a.title}</h2>
        ${this.staff ? this.#menu(a) : nothing}
      </div>
      <p class="ia-muted">${this.#line(a, d)}</p>
      <p>${a.body}</p>
      ${
        this.staff
          ? a.status === 'published'
            ? html`<p class="ia-muted cm-reach">
                ${this.t('inst.comm.ann.reached', { n: a.recipients })}${instTip(k => this.t(k), this.t('inst.comm.ann.reachedTip'))}
              </p>`
            : this.#status(a)
          : html`<p class="ia-muted">${this.ctx ? personName(this.ctx, k => this.t(k), a.createdBy) : ''}</p>`
      }
    </article>`;
  }

  #more$(d: Data): TemplateResult | typeof nothing {
    return d.next && !this.#more.length
      ? html`<div class="cm-acts">${this.btn(this.t('inst.comm.more'), () => void this.#showMore(d.next ?? ''), { icon: 'down' })}</div>`
      : nothing;
  }

  #staff(d: Data): TemplateResult {
    const all = [...d.list, ...this.#more];
    const v = this.#view;
    const head = html`<div class="ia-head">
        <h1>${this.t('inst.comm.ann.title')}</h1>
        ${
          v === 'b' && !this.#open
            ? this.btn(
                this.t('inst.comm.ann.new'),
                () => {
                  this.#open = true;
                  this.requestUpdate();
                },
                {
                  icon: 'plus',
                  main: true,
                  cls: 'cm-new',
                },
              )
            : nothing
        }
      </div>
      ${this.views('comm.announce', VIEWS, v, x => this.t('inst.comm.ann.view.' + x))}`;
    if (v === 'a')
      return html`${head}${this.#form(d)}${this.cmd.failure('cancel', 'more')}
        <h2>${this.t('inst.comm.ann.list')}</h2>
        ${
          all.length
            ? html`<ul class="ia-list">
                ${all.map(a => this.#row(a, d))}
              </ul>`
            : html`<p class="ia-muted">${this.t('inst.comm.ann.none')}</p>`
        }
        ${this.#more$(d)}`;
    if (v === 'b') {
      const shown = filterAnnouncements(all, this.#filter);
      return html`${head}${this.#open ? this.#form(d) : nothing}${this.cmd.failure('cancel', 'more')}
        <div class="cm-views" role="group" aria-label=${this.t('inst.comm.ann.filter')}>
          ${ANN_FILTERS.map(
            f =>
              html`<button
                type="button"
                class="ia-btn cm-sm cm-filter"
                aria-pressed=${f === this.#filter ? 'true' : 'false'}
                @click=${() => {
                  this.#filter = f;
                  this.requestUpdate();
                }}
              >
                ${this.t('inst.comm.ann.f.' + f)}
              </button>`,
          )}
        </div>
        ${
          shown.length
            ? html`<ul class="ia-list">
                ${shown.map(a => this.#row(a, d))}
              </ul>`
            : html`<p class="ia-muted">${this.t('inst.comm.ann.none')}</p>`
        }
        ${this.#more$(d)}`;
    }
    return html`${head}${this.#open ? this.#form(d) : nothing}${this.cmd.failure('cancel', 'more')}
    ${all.length ? all.map(a => this.#card(a, d)) : html`<p class="ia-muted">${this.t('inst.comm.ann.none')}</p>`} ${this.#more$(d)}
    ${
      this.#open
        ? nothing
        : html`<div class="cm-acts">
            ${this.btn(
              this.t('inst.comm.ann.newLong'),
              () => {
                this.#open = true;
                this.requestUpdate();
              },
              { icon: 'plus', main: true, cls: 'cm-new' },
            )}
          </div>`
    }`;
  }

  override render(): TemplateResult {
    if (!this.ctx) return html``;
    return html`<section class="ia-page ia-comm">
      ${this.#data.render(this.i18n, d =>
        this.staff
          ? this.#staff(d)
          : html`<div class="ia-head"><h1>${this.t('inst.comm.ann.title')}</h1></div>
              ${d.list.length ? [...d.list, ...this.#more].map(a => this.#card(a, d)) : html`<p class="ia-muted">${this.t('inst.comm.ann.noneReceived')}</p>`}
              ${this.#more$(d)}`,
      )}
    </section>`;
  }
}
