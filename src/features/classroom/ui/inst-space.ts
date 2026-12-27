/**
 * #/inst/class/<classId> — a class (docs/adr/018 C4-SPACE): its stream (class.get_stream: pinned posts first, then the
 * newest, a page at a time), a post for its teachers and the tenant's managers (class.post), its material (the shared
 * Roadmaps attached to it, class.get_space; class.attach_roadmap for its teachers) and, for its teachers and managers,
 * its people (members by role; the server gives the caller alone to anyone else) and the ways to invite and to see the
 * class picture.
 *
 * The owner's layout (phase 2 choices, "B · Tabs, writing box folded"): Stream, Material and People as tabs (noema-tabs);
 * "Write to the class…" unfolds the writing box and "Attach a Roadmap" the attach form only when needed; Invite people and
 * Class picture sit under the title's ⋮ menu.
 *
 * Phase 4 (docs/adr/078, 080, 081): a row of links under the title to the class's course screens (src/features/classroom/
 * ui/course: syllabus, live lesson, attendance — "My attendance" for a learner — and, for whoever runs the class, groups);
 * "Copy to a new term" joins the ⋮ menu.
 */
import { html, nothing, type TemplateResult } from 'lit';
import type { ClassGetSpaceOutput, ClassGetStreamOutput } from '../../../contracts/generated/ops-sdk.ts';
import { icon } from '../../../ui/kit/icons.ts';
import { instError, InstLoad, personName } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import { btn, ClassScreen, field, linkBtn, muted, row } from './inst-base.ts';

type Post = ClassGetStreamOutput['posts'][number];
const ROLES = ['teacher', 'learner', 'guardian', 'staff'] as const;

/**
 * The code of a shared Roadmap from what was pasted: the code itself, or a share link that holds it as one of its parts
 * (path, hash or query value), so nobody copies a code out of a link by hand (S3-18). '' when there is none.
 */
export function roadmapCode(text: string): string {
  const parts = text
    .trim()
    .toLowerCase()
    .split(/[/?#=&\s]+/);
  for (const p of parts.reverse()) if (/^c[a-z0-9]{2,30}$/.test(p)) return p;
  return '';
}

export class ClassSpace extends ClassScreen {
  #data = new InstLoad(this, async ctx => {
    const q = { tenantId: ctx.tenant.id, classId: ctx.params['classId'] ?? '' };
    const [space, stream] = await Promise.all([ctx.ops.classGetSpace(q), ctx.ops.classGetStream(q)]);
    await ctx.people.load([...space.members.map(m => m.personId), ...stream.posts.map(p => p.authorId)]);
    this.#more = [];
    this.#next = stream.next ?? null;
    return { space, stream };
  });
  /** linked to a course on a learning platform (docs/adr/103): its menu leads to the class list from there */
  #linked = new InstLoad(this, ctx =>
    ctx.can('owner', 'admin', 'teacher')
      ? ctx.ops.integLtiClassStatus({ tenantId: ctx.tenant.id, classId: ctx.params['classId'] ?? '' }).then(
          s => s.linked,
          () => false, // not this person's to read: no entry
        )
      : Promise.resolve(false),
  );
  #more: Post[] = [];
  #next: string | null = null;
  #moreError: unknown = null;

  /** a form's command: `fn(form, key)`; the form is emptied and the class read again when it worked */
  async #send(
    e: Event,
    what: string,
    fn: (c: InstContext, f: HTMLFormElement, idempotencyKey: string) => Promise<unknown> | null,
  ): Promise<void> {
    e.preventDefault();
    const c = this.ctx,
      form = e.target as HTMLFormElement;
    if (!c) return;
    const input = [...new FormData(form).entries()].map(([k, v]) => [k, typeof v === 'string' ? v : v.name]);
    if (await this.run(what, input, k => fn(c, form, k) ?? Promise.reject(new Error('empty')))) {
      form.reset();
      this.#open = '';
      void this.#data.reload();
    }
  }

  #post = (c: InstContext, f: HTMLFormElement, idempotencyKey: string): Promise<unknown> | null => {
    const body = ClassScreen.field(f, 'body');
    const pin = f.elements.namedItem('pinned');
    const pinned = pin instanceof HTMLInputElement && pin.checked;
    return body
      ? c.ops
          .classPost({ tenantId: c.tenant.id, classId: c.params['classId'] ?? '', body, ...(pinned ? { pinned } : {}) }, { idempotencyKey })
          .then(p => {
            c.toast(this.t('inst.class.space.posted'));
            return p;
          })
      : null;
  };

  #attach = (c: InstContext, f: HTMLFormElement, idempotencyKey: string): Promise<unknown> | null => {
    const roadmapId = roadmapCode(ClassScreen.field(f, 'roadmapId')),
      title = ClassScreen.field(f, 'title');
    return roadmapId && title
      ? c.ops.classAttachRoadmap({ tenantId: c.tenant.id, classId: c.params['classId'] ?? '', roadmapId, title }, { idempotencyKey })
      : null;
  };

  async #loadMore(): Promise<void> {
    const c = this.ctx;
    if (!c || !this.#next) return;
    try {
      const page = await c.ops.classGetStream({ tenantId: c.tenant.id, classId: c.params['classId'] ?? '', cursor: this.#next });
      await c.people.load(page.posts.map(p => p.authorId));
      this.#more = [...this.#more, ...page.posts];
      this.#next = page.next ?? null;
      this.#moreError = null;
    } catch (e) {
      this.#moreError = e;
    }
    this.requestUpdate();
  }

  #postView(c: InstContext, p: Post): TemplateResult {
    return html`<li class="ia-item">
      <span class="ia-row ia-muted"
        >${p.pinned ? html`<span class="ia-pill"><span class="ia-ico" aria-hidden="true">${icon('pushpin')}</span> ${this.t('inst.class.space.pinned')}</span>` : nothing}
        ${this.i18n.format.date(p.createdAt, { dateStyle: 'medium', timeStyle: 'short' })} ·
        ${personName(c, this.t.bind(this), p.authorId)}</span
      >
      <p class="ic-body">${p.body}</p>
      ${
        p.attachments.length
          ? html`<ul class="ic-pills">
              ${p.attachments.map(
                a =>
                  html`<li class="ia-pill">
                    ${a.kind === 'link' && /^https:\/\//i.test(a.ref) ? html`<a href=${a.ref} target="_blank" rel="noopener noreferrer">${a.title}</a>` : a.title}
                  </li>`,
              )}
            </ul>`
          : nothing
      }
    </li>`;
  }

  #people(c: InstContext, d: ClassGetSpaceOutput): TemplateResult {
    const of = (r: string) => d.members.filter(m => m.role === r);
    return html`${ROLES.filter(r => of(r).length).map(
      r =>
        html`<details ?open=${r !== 'learner' || d.members.length < 40}>
          <summary>${this.t('inst.role.' + r)} · ${this.i18n.format.number(of(r).length)}</summary>
          <ul class="ia-list">
            ${of(r).map(
              m =>
                html`<li class="ia-item">
                  <span class="ia-row"
                    ><b>${personName(c, this.t.bind(this), m.personId)}</b
                    >${m.personId === c.person ? html`<span class="ia-pill">${this.t('inst.class.space.you')}</span>` : nothing}</span
                  >${muted(this.t('inst.class.space.since', { date: this.day(m.since) }))}
                </li>`,
            )}
          </ul>
        </details>`,
    )}`;
  }

  /** the tab shown, and the forms unfolded ('write': the writing box, 'attach': attaching a Roadmap) */
  #tab = 'stream';
  #open = '';

  #fold(which: string, focus: string): void {
    this.#open = this.#open === which ? '' : which;
    this.requestUpdate();
    if (this.#open) void this.updateComplete.then(() => this.querySelector<HTMLElement>(focus)?.focus());
  }

  /** a button that unfolds a form (its state told to assistive technology) */
  #unfold(which: string, label: string, focus: string, cls = 'ia-btn'): TemplateResult {
    return html`<button
      type="button"
      class=${cls}
      aria-expanded=${String(this.#open === which)}
      @click=${() => {
        this.#fold(which, focus);
      }}
    >
      ${cls === 'ia-btn' ? icon('attach') : nothing}<span>${label}</span>
    </button>`;
  }

  #stream(c: InstContext, runs: boolean, posts: readonly Post[], off: boolean): TemplateResult {
    return html`${
      runs ? this.#unfold('write', this.t('inst.class.space.writeOpen'), '.ic-space textarea[name="body"]', 'ia-item ic-write') : nothing
    }
    ${
      runs && this.#open === 'write'
        ? html`<form class="ia-card" @submit=${(e: Event) => void this.#send(e, 'post', this.#post)}>
            ${field(this.t('inst.class.space.write'), html`<textarea name="body" maxlength="10000" required></textarea>`)}
            <label class="ic-check"><input type="checkbox" name="pinned" />${this.t('inst.class.space.pin')}</label>
            ${this.failure('post')}
            ${row(
              btn(this.t('inst.class.space.post'), 'send', undefined, { main: true, off }),
              btn(this.t('inst.class.pic.cancel'), 'close', () => {
                this.#fold('write', '.ic-write');
              }),
            )}
          </form>`
        : nothing
    }
    ${
      posts.length
        ? html`<ul class="ia-list">
            ${posts.map(p => this.#postView(c, p))}
          </ul>`
        : muted(this.t('inst.class.space.noPosts'))
    }
    ${this.#moreError ? instError(this.i18n, this.#moreError, () => void this.#loadMore()) : nothing}
    ${this.#next ? row(btn(this.t('inst.class.space.more'), 'down', () => void this.#loadMore())) : nothing}`;
  }

  #material(d: ClassGetSpaceOutput, runs: boolean, off: boolean): TemplateResult {
    const tip = html`<noema-tip topic=${this.t('inst.class.space.material')}>${this.t('inst.class.space.materialTip')}</noema-tip>`;
    return html`${
      d.roadmaps.length
        ? html`<ul class="ia-list">
            ${d.roadmaps.map(
              r =>
                html`<li class="ia-item">
                  <span class="ia-row"><span class="ia-ico" aria-hidden="true">${icon('map')}</span><b>${r.title}</b></span>
                  ${muted(this.t('inst.class.space.attached', { date: this.day(r.attachedAt) }))}
                </li>`,
            )}
          </ul>`
        : muted(this.t('inst.class.space.noMaterial'))
    }
    ${runs ? row(this.#unfold('attach', this.t('inst.class.space.attachOpen'), '.ic-space input[name="roadmapId"]'), tip) : row(tip)}
    ${
      runs && this.#open === 'attach'
        ? html`<form class="ia-card" @submit=${(e: Event) => void this.#send(e, 'attach', this.#attach)}>
            <div class="ic-two">
              ${field(
                this.t('inst.class.space.roadmapId'),
                html`<input
                  name="roadmapId"
                  required
                  maxlength="2000"
                  autocomplete="off"
                  spellcheck="false"
                  @input=${(e: Event) => {
                    const x = e.target as HTMLInputElement;
                    x.setCustomValidity(roadmapCode(x.value) ? '' : this.t('inst.class.space.roadmapHint'));
                  }}
                />`,
              )}
              ${field(this.t('inst.class.space.roadmapTitle'), html`<input name="title" required maxlength="200" autocomplete="off" />`)}
            </div>
            ${muted(this.t('inst.class.space.roadmapHint'))} ${this.failure('attach')}
            ${row(btn(this.t('inst.class.space.attach'), 'attach', undefined, { main: true, off }))}
          </form>`
        : nothing
    }`;
  }

  /** the class's course screens (phase 4, docs/adr/080, 081): its syllabus, live lesson, attendance and, for those who run it, its groups */
  #course(c: InstContext, classId: string, runs: boolean): TemplateResult {
    const go = (id: string, key: string, ic: Parameters<typeof linkBtn>[1]): TemplateResult =>
      linkBtn(this.t(key), ic, c.href(id, { classId }));
    return html`<nav class="ia-actions ic-course" aria-label=${this.t('inst.course.nav.class')}>
      ${go('course.syllabus', 'inst.course.syl.title', 'list')} ${go('course.live', 'inst.course.live.title', 'play')}
      ${go('course.attendance', runs ? 'inst.course.att.title' : 'inst.course.att.mineNav', 'check')}
      ${runs ? go('course.groups', 'inst.course.grp.title', 'people') : nothing}
    </nav>`;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const body = this.#data.render(this.i18n, ({ space: d, stream }) => {
      const runs = d.space.teacher || c.can('owner', 'admin');
      const seen = new Set<string>();
      const posts = [...(stream.pinned ?? []), ...stream.posts, ...this.#more].filter(p => !seen.has(p.id) && !!seen.add(p.id));
      const off = !!this.busy;
      const tabs = [
        { id: 'stream', label: this.t('inst.class.space.stream') },
        { id: 'material', label: this.t('inst.class.space.material') },
        ...(runs ? [{ id: 'people', label: this.t('inst.class.space.people', { n: d.members.length }) }] : []),
      ];
      return html`<div class="ia-head">
          <h1>${d.space.title}</h1>
          ${
            runs
              ? html`<noema-menu label=${this.t('inst.class.space.actions')}>
                  <noema-menu-item icon="people" href=${c.href('class.invite', { classId: d.space.id })}
                    >${this.t('inst.class.invite.title')}</noema-menu-item
                  >
                  <noema-menu-item icon="report" href=${c.href('class.picture', { classId: d.space.id })}
                    >${this.t('inst.class.pic.title')}</noema-menu-item
                  >
                  <noema-menu-item icon="copy" href=${c.href('course.copy', { classId: d.space.id })}
                    >${this.t('inst.course.copy.title')}</noema-menu-item
                  >
                  ${
                    this.#linked.value
                      ? html`<noema-menu-item icon="link" href=${c.href('lms.classlist', { classId: d.space.id })}
                          >${this.t('inst.lms.roster.title')}</noema-menu-item
                        >`
                      : nothing
                  }
                </noema-menu>`
              : nothing
          }
        </div>
        ${this.#course(c, d.space.id, runs)}
        <noema-tabs
          .tabs=${tabs}
          selected=${this.#tab}
          label=${d.space.title}
          @noema-change=${(e: CustomEvent<{ id: string }>) => {
            this.#tab = e.detail.id;
          }}
        >
          <div slot="stream" id="ic-stream" class="ic-panel">${this.#stream(c, runs, posts, off)}</div>
          <div slot="material" id="ic-material" class="ic-panel">${this.#material(d, runs, off)}</div>
          ${runs ? html`<div slot="people" id="ic-people" class="ic-panel">${this.#people(c, d)}</div>` : nothing}
        </noema-tabs>`;
    });
    return html`<div class="ia-page ia-class ic-space">${body}</div>`;
  }
}
