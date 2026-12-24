/**
 * #/inst/class/<classId>/picture — the class picture for its teachers and the tenant's managers (docs/adr/047): what the
 * class knows, where it gets stuck, who needs help (a list by id, never ranked) and what to teach again
 * (report.get_class_insight), the misconception map with the options' tags from the packs on this device
 * (report.get_class_misconception_map; inst-tags.ts), and the lessons planned to teach again (plan.add_reteach).
 * Every share comes with its 95 % range; cells over fewer than 5 learners are never shown (the server holds them back
 * and says how many): this screen shows only what the server returns and computes no number of its own.
 */
import { html, nothing, type TemplateResult } from 'lit';
import type { ReportGetClassInsightOutput, ReportGetClassMisconceptionMapOutput } from '../../../contracts/generated/ops-sdk.ts';
import { InstLoad, personName } from '../../../ui/screens/inst/kit.ts';
import { btn, ClassScreen, field, muted, part, row } from './inst-base.ts';
import { pct, pctRange, unranked } from './inst-model.ts';
import { requestOptionTags } from './inst-tags.ts';

/** what a planned lesson answers (filled from a row of the picture, or nothing: the whole class, any topic) */
interface Plan {
  readonly about: { readonly subject?: string; readonly item?: string; readonly choice?: string; readonly misconception?: string };
  readonly learners?: readonly string[];
  readonly title: string;
}

export class ClassPicture extends ClassScreen {
  #filter: { subject?: string; from?: string } = {};
  #data = new InstLoad(this, async ctx => {
    const q = { tenantId: ctx.tenant.id, classId: ctx.params['classId'] ?? '', ...this.#filter };
    const [space, insight] = await Promise.all([
      ctx.ops.classGetSpace({ tenantId: q.tenantId, classId: q.classId }),
      ctx.ops.reportGetClassInsight(q),
    ]);
    const subjects = [...new Set([...insight.knows.subjects, ...insight.stuck].map(s => s.subject))];
    const tags = await requestOptionTags(this, this.#filter.subject ? [this.#filter.subject] : subjects);
    const map = await ctx.ops.reportGetClassMisconceptionMap({ ...q, ...(tags.length ? { tags: [...tags] } : {}) });
    await ctx.people.load(insight.needHelp.map(h => h.learnerId));
    // the course filter offers the class's material and the courses its answers come from (S3-18)
    const courses = [
      ...space.roadmaps.map(r => ({ value: r.roadmapId, label: r.title })),
      ...subjects.filter(x => !space.roadmaps.some(r => r.roadmapId === x)).map(x => ({ value: x, label: x })),
    ];
    return { title: space.space.title, insight, map, tagged: tags.length > 0, courses };
  });
  #plan: Plan | null = null;

  #apply(e: Event): void {
    e.preventDefault();
    const form = e.target as HTMLFormElement;
    const subject = ClassScreen.field(form, 'subject'),
      day = ClassScreen.field(form, 'from');
    this.#filter = { ...(subject ? { subject } : {}), ...(day ? { from: `${day}T00:00:00Z` } : {}) };
    void this.#data.reload();
  }

  #open(p: Plan | null): void {
    this.#plan = p;
    this.requestUpdate();
    if (p) void this.updateComplete.then(() => this.querySelector<HTMLInputElement>('.ic-plan input')?.focus());
  }

  async #save(e: Event): Promise<void> {
    e.preventDefault();
    const c = this.ctx,
      p = this.#plan,
      form = e.target as HTMLFormElement;
    const title = ClassScreen.field(form, 'title'),
      day = ClassScreen.field(form, 'day');
    if (!c || !p || !title) return;
    const input = {
      tenantId: c.tenant.id,
      classId: c.params['classId'] ?? '',
      title,
      ...p.about,
      ...(p.learners?.length ? { learners: [...p.learners] } : {}),
      ...(day ? { plannedFor: `${day}T09:00:00Z` } : {}),
    };
    if (await this.run('plan', input, idempotencyKey => c.ops.planAddReteach(input, { idempotencyKey }))) {
      this.#plan = null;
      c.toast(this.t('inst.class.pic.planned'));
      void this.#data.reload();
    }
  }

  #planBtn(about: Plan['about'], item: string, learners?: readonly string[]): TemplateResult {
    const title = item ? this.t('inst.class.pic.defaultTitle', { item }) : '';
    return row(
      btn(this.t('inst.class.pic.plan'), 'plus', () => {
        this.#open({ about, title, ...(learners ? { learners } : {}) });
      }),
    );
  }

  #for(n: number): string {
    return n ? this.t('inst.class.pic.forGroup', { n }) : this.t('inst.class.pic.forClass');
  }

  #planForm(p: Plan): TemplateResult {
    return html`<form class="ia-card ic-plan" @submit=${(e: Event) => void this.#save(e)}>
      <h2>${this.t('inst.class.pic.planTitle')}</h2>
      ${muted(this.#for(p.learners?.length ?? 0))}
      <div class="ic-two">
        ${field(this.t('inst.class.pic.lessonName'), html`<input name="title" required maxlength="120" .value=${p.title} />`)}
        ${field(this.t('inst.class.pic.when'), html`<input name="day" type="date" />`)}
      </div>
      ${this.failure('plan')}
      ${row(
        btn(this.t('inst.class.pic.save'), 'check', undefined, { main: true, off: !!this.busy }),
        btn(this.t('inst.class.pic.cancel'), 'close', () => {
          this.#open(null);
        }),
      )}
    </form>`;
  }

  /** a row of the picture: where, then its lines */
  #cell(subject: string, item: string | null, ...lines: unknown[]): TemplateResult {
    return html`<li class="ia-item"><span class="ic-id">${item ? `${subject} · ${item}` : subject}</span>${lines}</li>`;
  }

  /** an option's letter (the learning log keeps its index from 0) */
  #letter(choice: string): string {
    const i = /^\d+$/.test(choice) ? Number(choice) : NaN;
    return i >= 0 && i < 26 ? String.fromCharCode(65 + i) : choice;
  }

  #option(choice: string): string {
    return this.t('inst.class.pic.option', { choice: this.#letter(choice) });
  }

  /** a row of a learner: their name (never an id), then its lines */
  #name(name: string, ...lines: unknown[]): TemplateResult {
    return html`<li class="ia-item"><b>${name}</b>${lines}</li>`;
  }

  /** a section of the picture: its rows, or "nothing yet" */
  #part(id: string, rows: readonly TemplateResult[], tip = 'inst.class.pic.' + id + 'Tip'): TemplateResult {
    return part(
      'ic-' + id,
      this.t('inst.class.pic.' + id),
      rows.length
        ? html`<ul class="ia-list">
            ${rows}
          </ul>`
        : muted(this.t('inst.class.pic.nothing')),
      this.t(tip),
    );
  }

  #four(d: ReportGetClassInsightOutput): TemplateResult {
    const c = this.ctx;
    const share = (bp: number, range: readonly number[]) => html`<span>${pctRange(this.i18n, bp, range)}</span>`;
    const L = (n: number) => muted(this.t('inst.class.pic.learners', { n }));
    return html`${this.#part('knows', [
      ...d.knows.subjects.map(s =>
        this.#cell(
          s.subject,
          null,
          share(s.right, s.range),
          muted(this.t('inst.class.pic.answers', { n: s.answers, learners: s.learners })),
        ),
      ),
      ...d.knows.items.map(s => this.#cell(s.subject, s.item, share(s.right, s.range), L(s.learners))),
    ])}
    ${this.#part(
      'stuck',
      d.stuck.map(s =>
        this.#cell(
          s.subject,
          s.item,
          share(s.right, s.range),
          L(s.learners),
          s.commonWrong
            ? muted(this.t('inst.class.pic.commonWrong', { choice: this.#letter(s.commonWrong.choice), n: s.commonWrong.learners }))
            : nothing,
          this.#planBtn({ subject: s.subject, item: s.item, ...(s.commonWrong ? { choice: s.commonWrong.choice } : {}) }, s.item),
        ),
      ),
    )}
    ${this.#part(
      'help',
      unranked(d.needHelp).map(h =>
        this.#name(
          c ? personName(c, this.t.bind(this), h.learnerId) : '',
          muted(this.t('inst.class.pic.helpLine.' + h.basis, { share: pct(this.i18n, h.right), n: h.n })),
        ),
      ),
    )}
    ${this.#part(
      'again',
      d.reteach.map(r =>
        this.#cell(
          r.subject,
          r.item,
          muted(this.t('inst.class.pic.againLine', { choice: this.#letter(r.choice), n: r.learners.length })),
          this.#planBtn({ subject: r.subject, item: r.item, choice: r.choice }, r.item, r.learners),
        ),
      ),
    )}`;
  }

  #map(m: ReportGetClassMisconceptionMapOutput, tagged: boolean): TemplateResult {
    const A = (n: number, learners: number) => muted(this.t('inst.class.pic.answers', { n, learners }));
    const sub = (key: string, rows: readonly TemplateResult[]) =>
      rows.length
        ? html`<h3>${this.t(key)}</h3>
            <ul class="ia-list">
              ${rows}
            </ul>`
        : nothing;
    return html`${this.#part(
      'map',
      m.items.map(it =>
        this.#cell(
          it.subject,
          it.item,
          A(it.answers, it.learners),
          html`<ul class="ic-pills">
            ${it.wrong.map(
              w =>
                html`<li class="ia-pill">
                  ${this.#option(w.choice)} ·
                  ${this.t('inst.class.pic.learners', { n: w.learners })}${
                    w.misconception ? ` · ${w.misconception}` : ''
                  }${w.failure ? ` · ${w.failure}` : ''}
                </li>`,
            )}
          </ul>`,
        ),
      ),
      tagged ? 'inst.class.pic.mapTip' : 'inst.class.pic.mapNoTags',
    )}
    ${sub(
      'inst.class.pic.byMisconception',
      m.misconceptions.map(x =>
        this.#cell(
          x.misconception,
          null,
          A(x.answers, x.learners),
          x.hiddenOptions ? muted(this.t('inst.class.pic.hiddenOptions', { n: x.hiddenOptions })) : nothing,
          this.#planBtn({ misconception: x.misconception }, x.misconception),
        ),
      ),
    )}
    ${sub(
      'inst.class.pic.byFailure',
      m.failures.map(x => this.#cell(x.failure, null, A(x.answers, x.learners))),
    )}`;
  }

  override render(): TemplateResult {
    if (!this.ctx) return html``;
    const body = this.#data.render(this.i18n, ({ title, insight: d, map, tagged, courses }) => {
      const hidden = Math.max(d.hidden, map.hidden);
      return html`<h1>${this.t('inst.class.pic.lead', { title })}</h1>
        <form
          class="ia-card ic-two"
          @submit=${(e: Event) => {
            this.#apply(e);
          }}
        >
          ${field(
            this.t('inst.class.pic.filterSubject'),
            html`<select name="subject">
              <option value="" ?selected=${!this.#filter.subject}>${this.t('inst.class.pic.allCourses')}</option>
              ${courses.map(o => html`<option value=${o.value} ?selected=${o.value === this.#filter.subject}>${o.label}</option>`)}
            </select>`,
          )}
          ${field(this.t('inst.class.pic.filterFrom'), html`<input name="from" type="date" .value=${this.#filter.from?.slice(0, 10) ?? ''} />`)}
          ${row(btn(this.t('inst.class.pic.apply'), 'filter'))}
        </form>
        <p>
          ${this.t('inst.class.pic.sharing', { sharing: d.sharing, learners: d.learners })}
          <noema-tip topic=${this.t('inst.class.pic.privacy')}>${this.t('inst.class.pic.privacyTip')}</noema-tip>
        </p>
        ${
          hidden
            ? html`<p class="ia-row ia-muted">
                ${this.t('inst.class.pic.hidden', { n: hidden })}
                <noema-tip topic=${this.t('inst.class.pic.privacy')}>${this.t('inst.class.pic.hiddenTip')}</noema-tip>
              </p>`
            : nothing
        }
        ${d.cut || map.cut ? muted(this.t('inst.class.pic.cut')) : nothing} ${this.#plan ? this.#planForm(this.#plan) : nothing}
        ${this.#four(d)} ${this.#map(map, tagged)}
        ${part(
          'ic-planned',
          this.t('inst.class.pic.plannedTitle'),
          html`${
            d.planned.length
              ? html`<ul class="ia-list">
                  ${d.planned.map(
                    p =>
                      html`<li class="ia-item">
                        <b>${p.title}</b>${muted(this.#for(p.learners.length) + (p.plannedFor ? ' · ' + this.day(p.plannedFor) : ''))}
                      </li>`,
                  )}
                </ul>`
              : muted(this.t('inst.class.pic.noPlanned'))
          }
          ${this.#planBtn({}, '')}`,
        )}`;
    });
    return html`<div class="ia-page ia-class ic-picture">${body}</div>`;
  }
}
