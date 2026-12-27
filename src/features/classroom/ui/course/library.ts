/**
 * #/inst/course/library — the school library and its approvals (docs/adr/078; the owner's choice A: a list with status).
 * Every item the person may use (library.search), their own with the version on its way (search mine, library.get_item)
 * and their queue (library.list_reviews), one row each with its version and status; a filter (All, Waiting, Published,
 * Draft). On a waiting version the person may decide on: Approve and Send back (a note, library.reject); on an approved
 * one: Publish; on their own draft: Send for approval; in the ⋮ menu: Use in a {classWord} (library.use_item, a course
 * template with plan.copy_course_to_term), New version (library.save_version) and Archive. Add makes an item from what the
 * school already has — a class's whole course, its Roadmap, a lesson plan, an assignment (library.create_item).
 */
import { html, nothing, type TemplateResult } from 'lit';
import type { ClassListSpacesOutput, OrgGetCalendarOutput } from '../../../../contracts/generated/ops-sdk.ts';
import { InstLoad, instMenu, personName, type InstMenuItem } from '../../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../../ui/screens/inst/registry.ts';
import { btn, field, muted, row } from '../inst-base.ts';
import { CourseScreen, overlay, pill, type Tone } from './base.ts';
import { libraryRows, rowFits, ROW_FILTERS, type LibraryRow, type RowFilter, type RowStatus } from './model.ts';

const TONE: Readonly<Record<RowStatus, Tone>> = { published: 'ok', submitted: 'warn', approved: '', draft: 'plain', returned: 'bad' };
const KINDS = ['course', 'roadmap', 'lesson_plan', 'assignment'] as const;
type Kind = (typeof KINDS)[number];
type Space = ClassListSpacesOutput['spaces'][number];
type Term = OrgGetCalendarOutput['periods'][number];
type Dlg = { readonly kind: 'add' } | { readonly kind: 'version' | 'back' | 'use'; readonly row: LibraryRow } | null;

export class CourseLibrary extends CourseScreen {
  #data = new InstLoad(this, async ctx => {
    const tenantId = ctx.tenant.id;
    // ?q=: what to look for; ?misconception=: the lesson plans that teach the outcomes where it was seen (a misconception's
    // "See suggested activities" in School-wide learning: S3-04, round 2 S3-R2-06 — the diagnosis maps, not words)
    const q = ctx.query['q']?.trim();
    const mis = ctx.query['misconception']?.trim();
    const find = mis ? { misconception: mis } : q ? { q } : {};
    const [pub, mine, queue] = await Promise.all([
      ctx.ops.librarySearch({ tenantId, limit: 100, ...find }),
      mis ? Promise.resolve({ items: [] }) : ctx.ops.librarySearch({ tenantId, mine: true, limit: 100, ...find }),
      ctx.ops.libraryListReviews({ tenantId }).catch(() => ({ reviews: [] })),
    ]);
    const own = await Promise.all(
      mine.items.map(async item => ({ item, versions: (await ctx.ops.libraryGetItem({ tenantId, itemId: item.id })).versions })),
    );
    const rows = libraryRows(pub.items, own, queue.reviews, ctx.person);
    await ctx.people.load([...rows.map(r => r.item.createdBy), ...queue.reviews.map(r => r.version.madeBy)]);
    return rows;
  });
  #filter: RowFilter = 'all';
  #dlg: Dlg = null;
  /** what the overlays read: the person's classes, the source's choices, the terms of the calendar */
  #classes: readonly Space[] = [];
  #kind: Kind = 'course';
  #from = '';
  #sources: readonly { readonly id: string; readonly title: string }[] = [];
  #terms: readonly Term[] = [];

  #open(d: Dlg): void {
    this.#dlg = d;
    this.requestUpdate();
    const c = this.ctx;
    if (!c || !d) return;
    if (!this.#classes.length)
      void c.ops.classListSpaces({ tenantId: c.tenant.id }).then(r => {
        this.#classes = r.spaces.filter(s => s.teacher || c.can('owner', 'admin'));
        if (!this.#from) this.#from = this.#classes[0]?.id ?? '';
        void this.#loadSources();
      });
    else void this.#loadSources();
    if (d.kind === 'use' && d.row.item.kind === 'course' && !this.#terms.length)
      void c.ops.orgGetCalendar({ tenantId: c.tenant.id }).then(
        r => {
          this.#terms = r.periods.filter(p => p.kind === 'term' && p.status !== 'closed');
          this.requestUpdate();
        },
        () => undefined,
      );
  }

  /** the source items of the chosen kind in the chosen class */
  async #loadSources(): Promise<void> {
    const c = this.ctx,
      classId = this.#from;
    const kind = this.#dlg?.kind === 'version' ? this.#dlg.row.item.kind : this.#kind;
    this.#sources = [];
    this.requestUpdate();
    if (!c || !classId || kind === 'course') return;
    const tenantId = c.tenant.id;
    try {
      this.#sources =
        kind === 'roadmap'
          ? (await c.ops.classGetSpace({ tenantId, classId })).roadmaps.map(r => ({ id: r.roadmapId, title: r.title }))
          : kind === 'lesson_plan'
            ? (await c.ops.planListLessonPlans({ tenantId, classId, status: 'published' })).plans.map(p => ({ id: p.id, title: p.title }))
            : (await c.ops.assignListForClass({ tenantId, classId })).assignments.map(a => ({ id: a.id, title: a.title }));
    } catch {
      this.#sources = [];
    }
    this.requestUpdate();
  }

  /** a command on a row, then the list again */
  async #act(what: string, input: unknown, done: string, fn: (c: InstContext, key: string) => Promise<unknown>): Promise<void> {
    const c = this.ctx;
    if (!c) return;
    if ((await this.cmd(what, input, k => fn(c, k))) !== null) {
      c.toast(done);
      this.#dlg = null;
      void this.#data.reload();
    }
  }

  #fromOf(kind: Kind, f: HTMLFormElement): Record<string, string> {
    const classId = CourseScreen.field(f, 'classId'),
      src = CourseScreen.field(f, 'source');
    return kind === 'course'
      ? { classId }
      : kind === 'roadmap'
        ? { classId, roadmapId: src }
        : kind === 'lesson_plan'
          ? { planId: src }
          : { assignmentId: src };
  }

  async #submit(e: Event): Promise<void> {
    e.preventDefault();
    const c = this.ctx,
      d = this.#dlg,
      f = e.target as HTMLFormElement;
    if (!c || !d) return;
    const t = c.tenant.id;
    const note = CourseScreen.field(f, 'note');
    if (d.kind === 'add') {
      const title = CourseScreen.field(f, 'title'),
        summary = CourseScreen.field(f, 'summary');
      const input = { tenantId: t, title, ...(summary ? { summary } : {}), ...(note ? { note } : {}), from: this.#fromOf(this.#kind, f) };
      await this.#act('add', input, this.t('inst.course.lib.added', { title }), (x, k) =>
        x.ops.libraryCreateItem(input, { idempotencyKey: k }),
      );
    } else if (d.kind === 'version') {
      const input = { tenantId: t, itemId: d.row.item.id, ...(note ? { note } : {}), from: this.#fromOf(d.row.item.kind, f) };
      await this.#act('version', input, this.t('inst.course.lib.saved'), (x, k) => x.ops.librarySaveVersion(input, { idempotencyKey: k }));
    } else if (d.kind === 'back') {
      const input = { tenantId: t, itemId: d.row.item.id, version: d.row.version, note };
      await this.#act('back', input, this.t('inst.course.lib.sentBack'), (x, k) => x.ops.libraryReject(input, { idempotencyKey: k }));
    } else if (d.row.item.kind === 'course') {
      const input = {
        tenantId: t,
        itemId: d.row.item.id,
        toClassId: CourseScreen.field(f, 'classId'),
        toTermId: CourseScreen.field(f, 'termId'),
      };
      await this.#act('use', input, this.t('inst.course.copy.done'), (x, k) => x.ops.planCopyCourseToTerm(input, { idempotencyKey: k }));
    } else {
      const due = CourseScreen.field(f, 'due');
      const input = {
        tenantId: t,
        itemId: d.row.item.id,
        classId: CourseScreen.field(f, 'classId'),
        ...(due ? { dueAt: new Date(due).toISOString() } : {}),
      };
      await this.#act('use', input, this.t('inst.course.lib.used'), (x, k) => x.ops.libraryUseItem(input, { idempotencyKey: k }));
    }
  }

  #row(c: InstContext, r: LibraryRow): TemplateResult {
    const i = r.item,
      t = c.tenant.id;
    const off = !!this.busy;
    const menu: InstMenuItem[] = [];
    if (i.publishedVersion)
      menu.push({
        label: this.t('inst.course.lib.use', this.termWords),
        icon: 'forward',
        run: () => {
          this.#open({ kind: 'use', row: r });
        },
      });
    if (i.createdBy === c.person && r.status !== 'draft' && r.status !== 'submitted' && r.status !== 'approved')
      menu.push({
        label: this.t('inst.course.lib.newVersion'),
        icon: 'regenerate',
        run: () => {
          this.#open({ kind: 'version', row: r });
        },
      });
    if (i.createdBy === c.person || r.decide)
      menu.push({
        label: this.t('inst.course.lib.archive'),
        icon: 'trash',
        run: () =>
          void this.#act('archive', i.id, this.t('inst.course.lib.archived'), (x, k) =>
            x.ops.libraryArchiveItem({ tenantId: t, itemId: i.id, revision: i.revision }, { idempotencyKey: k }),
          ),
      });
    const acts = [
      ...(r.decide
        ? [
            btn(
              this.t('inst.course.lib.approve'),
              'check',
              () =>
                void this.#act('approve', [i.id, r.version], this.t('inst.course.lib.approved'), (x, k) =>
                  x.ops.libraryApprove({ tenantId: t, itemId: i.id, version: r.version }, { idempotencyKey: k }),
                ),
              { main: true, off },
            ),
            btn(this.t('inst.course.lib.sendBack'), 'undo', () => {
              this.#open({ kind: 'back', row: r });
            }),
          ]
        : []),
      ...(r.publish
        ? [
            btn(
              this.t('inst.course.lib.publish'),
              'check',
              () =>
                void this.#act('publish', [i.id, r.version], this.t('inst.course.lib.published'), (x, k) =>
                  x.ops.libraryPublish({ tenantId: t, itemId: i.id, version: r.version }, { idempotencyKey: k }),
                ),
              { main: true, off },
            ),
          ]
        : []),
      ...(r.mine && r.status === 'draft'
        ? [
            btn(
              this.t('inst.course.lib.submit'),
              'send',
              () =>
                void this.#act('submit', [i.id, r.version], this.t('inst.course.lib.submitted'), (x, k) =>
                  x.ops.librarySubmitForApproval({ tenantId: t, itemId: i.id, version: r.version }, { idempotencyKey: k }),
                ),
              { off },
            ),
          ]
        : []),
    ];
    return html`<li class="ia-item" data-item=${i.id} data-status=${r.status}>
      <span class="co-split"
        ><b>${i.title}</b
        ><span class="ia-row"
          >${pill(this.t('inst.library.status.' + r.status), TONE[r.status])}${
            menu.length ? instMenu(this.t('inst.course.lib.more', { title: i.title }), menu) : nothing
          }</span
        ></span
      >
      <span class="ia-muted"
        >${this.t('inst.library.kind.' + i.kind)} · ${this.t('inst.course.lib.version', { n: r.version })} ·
        ${personName(c, this.t.bind(this), i.createdBy)}${i.unitName ? ` · ${i.unitName}` : ''}</span
      >
      ${r.note ? html`<p class="ia-muted">“${r.note}”</p>` : nothing} ${acts.length ? row(...acts) : nothing}
    </li>`;
  }

  #sourceFields(kind: Kind): TemplateResult {
    return html`${field(
      this.t('inst.course.lib.fromClass', this.termWords),
      html`<select
        name="classId"
        required
        @change=${(e: Event) => {
          this.#from = (e.target as HTMLSelectElement).value;
          void this.#loadSources();
        }}
      >
        ${this.#classes.map(s => html`<option value=${s.id} ?selected=${s.id === this.#from}>${s.title}</option>`)}
      </select>`,
    )}
    ${
      kind === 'course'
        ? muted(this.t('inst.course.lib.courseHint', this.termWords))
        : field(
            this.t('inst.course.lib.source.' + kind),
            html`<select name="source" required>
              ${this.#sources.map(s => html`<option value=${s.id}>${s.title}</option>`)}
            </select>`,
          )
    }`;
  }

  #dialog(): TemplateResult {
    const d = this.#dlg;
    const close = (): void => {
      this.#dlg = null;
      this.requestUpdate();
    };
    const off = !!this.busy;
    const submit = (label: string, what: string): TemplateResult =>
      html`${this.failure(what)} ${row(btn(label, 'check', undefined, { main: true, off }))}`;
    const heading = !d
      ? ''
      : d.kind === 'add'
        ? this.t('inst.course.lib.add')
        : d.kind === 'version'
          ? this.t('inst.course.lib.newVersion')
          : d.kind === 'back'
            ? this.t('inst.course.lib.sendBack')
            : this.t('inst.course.lib.use', this.termWords);
    let body: TemplateResult = html``;
    if (d?.kind === 'add')
      body = html`${field(
        this.t('inst.course.lib.what'),
        html`<select
          name="kind"
          @change=${(e: Event) => {
            this.#kind = (e.target as HTMLSelectElement).value as Kind;
            void this.#loadSources();
          }}
        >
          ${KINDS.map(k => html`<option value=${k} ?selected=${k === this.#kind}>${this.t('inst.library.kind.' + k)}</option>`)}
        </select>`,
      )}
      ${this.#sourceFields(this.#kind)}
      ${field(this.t('inst.course.lib.name'), html`<input name="title" required maxlength="120" autocomplete="off" />`)}
      ${field(this.t('inst.course.lib.summary'), html`<textarea name="summary" maxlength="2000"></textarea>`)}
      ${submit(this.t('inst.course.lib.addDo'), 'add')}`;
    else if (d?.kind === 'version')
      body = html`${this.#sourceFields(d.row.item.kind)}
      ${field(this.t('inst.course.lib.note'), html`<textarea name="note" maxlength="2000"></textarea>`)}
      ${submit(this.t('inst.course.lib.save'), 'version')}`;
    else if (d?.kind === 'back')
      body = html`<p>${d.row.item.title} · ${this.t('inst.course.lib.version', { n: d.row.version })}</p>
        ${field(this.t('inst.course.lib.backNote'), html`<textarea name="note" required maxlength="2000" autofocus></textarea>`)}
        ${submit(this.t('inst.course.lib.sendBack'), 'back')}`;
    else if (d?.kind === 'use')
      body = html`${field(
        this.t('inst.course.lib.toClass', this.termWords),
        html`<select name="classId" required>
          ${this.#classes.map(s => html`<option value=${s.id}>${s.title}</option>`)}
        </select>`,
      )}
      ${
        d.row.item.kind === 'course'
          ? field(
              this.t('inst.course.copy.toTerm'),
              html`<select name="termId" required>
                ${this.#terms.map(p => html`<option value=${p.id}>${p.name}</option>`)}
              </select>`,
            )
          : d.row.item.kind === 'assignment'
            ? field(this.t('inst.course.lib.due'), html`<input type="datetime-local" name="due" required />`)
            : nothing
      }
      ${muted(this.t('inst.course.lib.useHint'))} ${submit(this.t('inst.course.lib.useDo'), 'use')}`;
    return overlay(
      heading,
      !!d,
      close,
      html`<form class="ia-class ia-course co-form" @submit=${(e: Event) => void this.#submit(e)}>${body}</form>`,
    );
  }

  /** what ?q= looks for, or the misconception whose activities these are, with the way back to the whole library */
  #looking(c: InstContext): TemplateResult | typeof nothing {
    const q = c.query['q']?.trim();
    const mis = c.query['misconception']?.trim();
    if (!q && !mis) return nothing;
    // a code in words ("decimal_longer_bigger" → "Decimal longer bigger"), as School-wide learning names it
    const words = (code: string): string => {
      const w = code.replace(/[_.-]+/g, ' ').trim();
      return w.charAt(0).toUpperCase() + w.slice(1);
    };
    return html`<p class="ia-row co-looking" data-q=${q ?? nothing} data-misconception=${mis ?? nothing}>
      <span
        >${mis ? this.t('inst.course.lib.forMisconception', { what: words(mis) }) : this.t('inst.course.lib.lookingFor', { q: q ?? '' })}</span
      >${mis ? html`<noema-tip topic=${words(mis)}>${this.t('inst.course.lib.forMisconceptionTip')}</noema-tip>` : nothing}
      <a href=${c.href('course.library')}>${this.t('inst.course.lib.showAll')}</a>
    </p>`;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const list = this.#data.render(
      this.i18n,
      rows => {
        const shown = rows.filter(r => rowFits(r, this.#filter));
        return html`<div class="co-chips" role="group" aria-label=${this.t('inst.course.lib.filter')}>
            ${ROW_FILTERS.map(
              f =>
                html`<button
                  type="button"
                  class="co-chip"
                  data-filter=${f}
                  aria-pressed=${String(f === this.#filter)}
                  @click=${() => {
                    this.#filter = f;
                    this.requestUpdate();
                  }}
                >
                  ${this.t('inst.course.lib.f.' + f)}
                </button>`,
            )}
          </div>
          ${
            shown.length
              ? html`<ul class="ia-list">
                  ${shown.map(r => this.#row(c, r))}
                </ul>`
              : muted(this.t('inst.course.lib.none'))
          }`;
      },
      {
        when: rows => !rows.length,
        text: this.t(c.query['misconception'] ? 'inst.course.lib.noneForMisconception' : 'inst.course.lib.empty'),
      },
    );
    return html`<section class="ia-page ia-class ia-course co-library">
      <div class="ia-head">
        <span class="ia-row"
          ><h1>${this.t('inst.course.lib.title')}</h1>
          <noema-tip topic=${this.t('inst.course.lib.title')}>${this.t('inst.course.lib.tip')}</noema-tip></span
        >
        ${
          c.can('owner', 'admin', 'teacher')
            ? btn(this.t('inst.course.lib.add'), 'plus', () => {
                this.#open({ kind: 'add' });
              })
            : nothing
        }
      </div>
      ${this.#looking(c)} ${list} ${this.#dialog()}
    </section>`;
  }
}
