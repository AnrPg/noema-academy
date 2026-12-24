/**
 * #/inst/class/<classId> — a class (docs/adr/018 C4-SPACE): its stream (class.get_stream: pinned posts first, then the
 * newest, a page at a time), a post for its teachers and the tenant's managers (class.post), its material (the shared
 * Roadmaps attached to it, class.get_space; class.attach_roadmap for its teachers) and, for its teachers and managers,
 * its people (members by role; the server gives the caller alone to anyone else) and the ways to invite and to see the
 * class picture.
 */
import { html, nothing, type TemplateResult } from 'lit';
import type { ClassGetSpaceOutput, ClassGetStreamOutput } from '../../../contracts/generated/ops-sdk.ts';
import { icon } from '../../../ui/kit/icons.ts';
import { instError, InstLoad, personName } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import { btn, ClassScreen, field, linkBtn, muted, part, row } from './inst-base.ts';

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
    return part(
      'ic-people',
      this.t('inst.class.space.people', { n: d.members.length }),
      ROLES.filter(r => of(r).length).map(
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
      ),
    );
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const body = this.#data.render(this.i18n, ({ space: d, stream }) => {
      const runs = d.space.teacher || c.can('owner', 'admin');
      const seen = new Set<string>();
      const posts = [...(stream.pinned ?? []), ...stream.posts, ...this.#more].filter(p => !seen.has(p.id) && !!seen.add(p.id));
      const off = !!this.busy;
      return html`<div class="ia-head">
          <h1>${d.space.title}</h1>
          ${
            runs
              ? row(
                  linkBtn(this.t('inst.class.invite.title'), 'people', c.href('class.invite', { classId: d.space.id })),
                  linkBtn(this.t('inst.class.pic.title'), 'report', c.href('class.picture', { classId: d.space.id })),
                )
              : nothing
          }
        </div>
        ${part(
          'ic-stream',
          this.t('inst.class.space.stream'),
          html`${
            runs
              ? html`<form class="ia-card" @submit=${(e: Event) => void this.#send(e, 'post', this.#post)}>
                  ${field(this.t('inst.class.space.write'), html`<textarea name="body" maxlength="10000" required></textarea>`)}
                  <label class="ic-check"><input type="checkbox" name="pinned" />${this.t('inst.class.space.pin')}</label>
                  ${this.failure('post')} ${row(btn(this.t('inst.class.space.post'), 'send', undefined, { main: true, off }))}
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
          ${this.#next ? row(btn(this.t('inst.class.space.more'), 'down', () => void this.#loadMore())) : nothing}`,
        )}
        ${part(
          'ic-material',
          this.t('inst.class.space.material'),
          html`${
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
          ${
            runs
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
                  ${row(btn(this.t('inst.class.space.attach'), 'attach', undefined, { off }))}
                </form>`
              : nothing
          }`,
          this.t('inst.class.space.materialTip'),
        )}
        ${runs ? this.#people(c, d) : nothing}`;
    });
    return html`<div class="ia-page ia-class ic-space">${body}</div>`;
  }
}
