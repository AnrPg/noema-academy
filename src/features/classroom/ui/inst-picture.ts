/**
 * #/inst/class/<classId>/picture — the class picture for its teachers and the tenant's managers (docs/adr/047): what the
 * class knows, where it gets stuck, who needs help (a list by id, never ranked) and what to teach again
 * (report.get_class_insight), the misconception map with the options' tags from the packs on this device
 * (report.get_class_misconception_map; inst-tags.ts), and the lessons planned to teach again (plan.add_reteach).
 * Every share comes with its 95 % range; cells over fewer than 5 learners are never shown (the server holds them back
 * and says how many): this screen shows only what the server returns and computes no number of its own.
 *
 * The owner's layout (phase 2 choices, "C · One table of exercises"): every exercise once (inst-model.ts pictureRows), with
 * its share right as a bar and its range, its wrong options (the most given first) and Plan a lesson where the class gets
 * stuck or a group still gives one wrong option; on a phone each row is a card. Who may need help, the courses, the
 * misconceptions and kinds of mistake and the planned lessons fold below; the filter unfolds from the title's row.
 */
import { html, nothing, type TemplateResult } from 'lit';
import { icon } from '../../../ui/kit/icons.ts';
import { InstLoad, personName } from '../../../ui/screens/inst/kit.ts';
import { btn, ClassScreen, field, muted, row } from './inst-base.ts';
import { pct, pctRange, pictureRows, unranked, type PicRow, type PicWrong } from './inst-model.ts';
import { requestOptionTags } from './inst-tags.ts';

/** what a planned lesson answers (filled from a row of the picture, or nothing: the whole class, any topic) */
/** a place in the class picture: a subject, an item of it, and its title when the server names it (agreed contract) */
interface Where {
  readonly subject: string;
  readonly item?: string | null;
  readonly title?: unknown;
}

/** a tag of the packs (a misconception, a failure kind) in words: `adds_numerators` → "adds numerators" */
export const readable = (code: string): string => code.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim() || code;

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
  /** the filter unfolded */
  #filtering = false;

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

  /** a lesson's default name: the item's title, else its code */
  #short(at: Where): string {
    return typeof at.title === 'string' && at.title.trim() ? at.title.trim() : (at.item ?? at.subject);
  }

  /** the words for a place in the picture: its title, else subject · item; a tag (misconception, failure) in words */
  #where(at: Where | string): string {
    if (typeof at === 'string') return readable(at);
    const title = typeof at.title === 'string' && at.title.trim() ? at.title.trim() : '';
    if (title) return title;
    return at.item ? `${at.subject} · ${at.item}` : at.subject;
  }

  /** an option's letter (the learning log keeps its index from 0) */
  #letter(choice: string): string {
    const i = /^\d+$/.test(choice) ? Number(choice) : NaN;
    return i >= 0 && i < 26 ? String.fromCharCode(65 + i) : choice;
  }

  #option(choice: string, label?: unknown): string {
    const words = typeof label === 'string' && label.trim() ? `${this.#letter(choice)} (${label.trim()})` : this.#letter(choice);
    return this.t('inst.class.pic.option', { choice: words });
  }

  /** a folded part of the picture: its title with how many rows, its ⓘ, then its rows (or "nothing yet") */
  #fold(id: string, title: string, rows: readonly TemplateResult[], tip?: string, extra: unknown = nothing): TemplateResult {
    return html`<details class="ic-fold" id=${'ic-' + id}>
      <summary>${this.t('inst.class.pic.withCount', { title, n: rows.length })}</summary>
      <div class="ic-form">
        ${tip ? html`<p class="ia-row ia-muted">${tip}</p>` : nothing}
        ${
          rows.length
            ? html`<ul class="ia-list">
                ${rows}
              </ul>`
            : muted(this.t('inst.class.pic.nothing'))
        }
        ${extra}
      </div>
    </details>`;
  }

  /** a line of a folded list: where, then its lines */
  #line(head: string, ...lines: unknown[]): TemplateResult {
    return html`<li class="ia-item"><b>${head}</b>${lines}</li>`;
  }

  /** a wrong option in words: "Option B (2/8) · 5 learners · adds denominators" */
  #wrong(w: PicWrong): string {
    return [
      this.#option(w.choice, w.label),
      this.t('inst.class.pic.learners', { n: w.learners }),
      ...(w.misconception ? [readable(w.misconception)] : []),
      ...(w.failure ? [readable(w.failure)] : []),
    ].join(' · ');
  }

  /** the table of exercises (a table on a wide screen, a card per exercise on a phone) */
  #table(rows: readonly PicRow[], tagged: boolean): TemplateResult {
    const H = {
      ex: this.t('inst.class.pic.exercise'),
      right: this.t('inst.class.pic.right'),
      wrong: this.t('inst.class.pic.wrong'),
      lesson: this.t('inst.class.pic.lesson'),
    };
    if (!rows.length) return muted(this.t('inst.class.pic.nothing'));
    return html`<table class="ic-table" id="ic-table">
      <thead>
        <tr>
          <th scope="col">${H.ex}</th>
          <th scope="col">
            <span class="ia-row">${H.right}<noema-tip topic=${H.right}>${this.t('inst.class.pic.rightTip')}</noema-tip></span>
          </th>
          <th scope="col">
            <span class="ia-row"
              >${H.wrong}<noema-tip topic=${H.wrong}
                >${this.t(tagged ? 'inst.class.pic.mapTip' : 'inst.class.pic.mapNoTags')}</noema-tip
              ></span
            >
          </th>
          <th scope="col"><span class="ic-vh">${H.lesson}</span></th>
        </tr>
      </thead>
      <tbody>
        ${rows.map(r => {
          const at = { subject: r.subject, item: r.item, title: r.title };
          const plan = r.again
            ? this.#planBtn({ subject: r.subject, item: r.item, choice: r.again.choice }, this.#short(at), r.again.learners)
            : r.band === 'stuck'
              ? this.#planBtn({ subject: r.subject, item: r.item, ...(r.wrong[0] ? { choice: r.wrong[0].choice } : {}) }, this.#short(at))
              : nothing;
          return html`<tr class=${r.band ? 'ic-' + r.band : ''}>
            <th scope="row">
              <span class="ic-id">${this.#where(at)}</span>
              ${muted(
                r.answers !== undefined
                  ? this.t('inst.class.pic.answers', { n: r.answers, learners: r.learners })
                  : this.t('inst.class.pic.learners', { n: r.learners }),
              )}
            </th>
            <td data-l=${H.right}>
              ${
                r.right !== undefined
                  ? html`<span class="ic-meter" aria-hidden="true"><i style=${`width:${String(Math.round(r.right / 100))}%`}></i></span
                      ><span>${pctRange(this.i18n, r.right, r.range ?? [])}</span>`
                  : html`<span class="ia-muted">—</span>`
              }
            </td>
            <td data-l=${H.wrong}>
              ${
                r.wrong.length
                  ? html`<ul class="ic-wrong">
                      ${r.wrong.map(w => html`<li>${this.#wrong(w)}</li>`)}
                    </ul>`
                  : html`<span class="ia-muted">—</span>`
              }
              ${
                r.again && r.again.choice !== r.wrong[0]?.choice
                  ? muted(this.t('inst.class.pic.againLine', { choice: this.#letter(r.again.choice), n: r.again.learners.length }))
                  : nothing
              }
            </td>
            <td data-l=${H.lesson}>${plan}</td>
          </tr>`;
        })}
      </tbody>
    </table>`;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const body = this.#data.render(this.i18n, ({ title, insight: d, map, tagged, courses }) => {
      const hidden = Math.max(d.hidden, map.hidden);
      const filtered = !!(this.#filter.subject || this.#filter.from);
      const A = (n: number, learners: number) => muted(this.t('inst.class.pic.answers', { n, learners }));
      return html`<div class="ia-head">
          <h1>${this.t('inst.class.pic.lead', { title })}</h1>
          <button
            type="button"
            class=${filtered ? 'ia-btn ic-main' : 'ia-btn'}
            aria-expanded=${String(this.#filtering)}
            aria-controls="ic-filter"
            @click=${() => {
              this.#filtering = !this.#filtering;
              this.requestUpdate();
            }}
          >
            ${icon('filter')}<span>${this.t('inst.class.pic.filter')}</span>
          </button>
        </div>
        ${
          this.#filtering
            ? html`<form
                class="ia-card ic-two"
                id="ic-filter"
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
                ${field(
                  this.t('inst.class.pic.filterFrom'),
                  html`<input name="from" type="date" .value=${this.#filter.from?.slice(0, 10) ?? ''} />`,
                )}
                ${row(btn(this.t('inst.class.pic.apply'), 'filter'))}
              </form>`
            : nothing
        }
        <p class="ia-row ia-muted">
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
        ${this.#table(pictureRows(d, map), tagged)}
        ${this.#fold(
          'help',
          this.t('inst.class.pic.help'),
          unranked(d.needHelp).map(h =>
            this.#line(
              personName(c, this.t.bind(this), h.learnerId),
              muted(this.t('inst.class.pic.helpLine.' + h.basis, { share: pct(this.i18n, h.right), n: h.n })),
            ),
          ),
          this.t('inst.class.pic.helpTip'),
        )}
        ${this.#fold(
          'knows',
          this.t('inst.class.pic.knows'),
          d.knows.subjects.map(s =>
            this.#line(
              this.#where({ subject: s.subject }),
              html`<span>${pctRange(this.i18n, s.right, s.range)}</span>`,
              A(s.answers, s.learners),
            ),
          ),
          this.t('inst.class.pic.knowsTip'),
        )}
        ${
          map.misconceptions.length
            ? this.#fold(
                'misconceptions',
                this.t('inst.class.pic.byMisconception'),
                map.misconceptions.map(x =>
                  this.#line(
                    readable(x.misconception),
                    A(x.answers, x.learners),
                    x.hiddenOptions ? muted(this.t('inst.class.pic.hiddenOptions', { n: x.hiddenOptions })) : nothing,
                    this.#planBtn({ misconception: x.misconception }, readable(x.misconception)),
                  ),
                ),
              )
            : nothing
        }
        ${
          map.failures.length
            ? this.#fold(
                'failures',
                this.t('inst.class.pic.byFailure'),
                map.failures.map(x => this.#line(readable(x.failure), A(x.answers, x.learners))),
              )
            : nothing
        }
        ${this.#fold(
          'planned',
          this.t('inst.class.pic.plannedTitle'),
          d.planned.map(p =>
            this.#line(p.title, muted(this.#for(p.learners.length) + (p.plannedFor ? ' · ' + this.day(p.plannedFor) : ''))),
          ),
          undefined,
          this.#planBtn({}, ''),
        )}`;
    });
    return html`<div class="ia-page ia-class ic-picture">${body}</div>`;
  }
}
