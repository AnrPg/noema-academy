/**
 * #/inst/class — my classes (class.list_spaces: a teacher's and a manager's every class of the tenant, a learner's own),
 * with a field to open an invitation's code; #/inst/class/new — a new class (class.create_space; a manager or a teacher);
 * #/inst/class/join/<code> — an invitation before joining (enrol.get_invitation), then Join (enrol.accept_invitation).
 */
import { html, nothing, type TemplateResult } from 'lit';
import { InstLoad } from '../../../ui/screens/inst/kit.ts';
import { btn, ClassScreen, field, linkBtn, muted, row } from './inst-base.ts';
import { cleanCode } from './inst-model.ts';

export class ClassList extends ClassScreen {
  #data = new InstLoad(this, ctx => ctx.ops.classListSpaces({ tenantId: ctx.tenant.id }));

  #open(e: Event): void {
    e.preventDefault();
    const code = cleanCode(ClassScreen.field(e.target as HTMLFormElement, 'code'));
    if (code.length >= 8 && this.ctx) this.ctx.go(this.ctx.href('class.join', { code }));
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const makes = c.can('owner', 'admin', 'teacher');
    const list = this.#data.render(
      this.i18n,
      d =>
        html`<ul class="ia-list">
          ${d.spaces.map(
            s =>
              html`<li>
                <a class="ia-item" href=${c.href('class.space', { classId: s.id })}
                  ><span class="ia-row"
                    ><b>${s.title}</b>${s.teacher ? html`<span class="ia-pill">${this.t('inst.class.list.teach')}</span>` : nothing}</span
                  >${muted(this.t('inst.class.list.since', { date: this.day(s.createdAt) }))}</a
                >
              </li>`,
          )}
        </ul>`,
      { when: d => !d.spaces.length, text: this.t(makes ? 'inst.class.list.emptyTeacher' : 'inst.class.list.empty') },
    );
    return html`<section class="ia-page ia-class ic-list">
      <div class="ia-head">
        <h1>${this.t('inst.class.list.title')}</h1>
        ${makes ? linkBtn(this.t('inst.class.new.title'), 'plus', c.href('class.new'), true) : nothing}
      </div>
      ${list}
      <form
        class="ia-card"
        @submit=${(e: Event) => {
          this.#open(e);
        }}
      >
        ${field(this.t('inst.class.join.code'), html`<input name="code" autocomplete="off" spellcheck="false" maxlength="16" required />`)}
        ${row(btn(this.t('inst.class.join.open'), 'forward'))}
      </form>
    </section>`;
  }
}

export class ClassNew extends ClassScreen {
  async #create(e: Event): Promise<void> {
    e.preventDefault();
    const c = this.ctx;
    const title = ClassScreen.field(e.target as HTMLFormElement, 'title');
    if (!c || !title) return;
    const made = await this.run('create', title, idempotencyKey =>
      c.ops.classCreateSpace({ tenantId: c.tenant.id, title }, { idempotencyKey }),
    );
    if (made) {
      c.toast(this.t('inst.class.new.done', { title: made.title }));
      c.go(c.href('class.space', { classId: made.id }));
    }
  }

  override render(): TemplateResult {
    if (!this.ctx) return html``;
    return html`<section class="ia-page ia-class ic-new">
      <h1>${this.t('inst.class.new.title')}</h1>
      <form class="ia-card" @submit=${(e: Event) => void this.#create(e)}>
        ${field(this.t('inst.class.new.name'), html`<input name="title" maxlength="200" required autocomplete="off" />`)}
        ${muted(this.t('inst.class.new.hint'))} ${this.failure('create')}
        ${row(btn(this.t('inst.class.new.make'), 'check', undefined, { main: true, off: !!this.busy }))}
      </form>
    </section>`;
  }
}

export class ClassJoin extends ClassScreen {
  #data = new InstLoad(this, ctx => ctx.ops.enrolGetInvitation({ code: cleanCode(ctx.params['code'] ?? '') }));

  /**
   * Join: the person's name in that institution goes with it (iam display name, S3-02); then the area reads the
   * memberships again, chooses the institution joined, and opens the class (or the overview).
   */
  async #accept(e: Event, classId: string | undefined, p: Readonly<Record<string, string>>): Promise<void> {
    e.preventDefault();
    const c = this.ctx;
    if (!c) return;
    const form = e.target as HTMLFormElement;
    const box = form.elements.namedItem('underAge');
    const underAge = box instanceof HTMLInputElement && box.checked;
    const displayName = ClassScreen.field(form, 'displayName');
    const code = cleanCode(c.params['code'] ?? '');
    const input = { code, ...(underAge ? { underAge: true } : {}), ...(displayName ? { displayName } : {}) };
    const done = await this.run('accept', input, idempotencyKey => c.ops.enrolAcceptInvitation(input, { idempotencyKey }));
    if (!done) return;
    c.toast(
      [
        this.t(done.already ? 'inst.class.join.already' : 'inst.class.join.joined', p),
        done.guardianNeeded ? this.t('inst.class.join.guardian') : '',
      ]
        .filter(Boolean)
        .join(' '),
    );
    await c.refresh(done.tenantId);
    c.go(classId && done.role !== 'guardian' ? c.href('class.space', { classId }) : '#/inst');
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const body = this.#data.render(this.i18n, inv => {
      const p = { where: inv.tenantName ?? this.t('inst.class.join.someone'), role: this.t('inst.role.' + inv.role) };
      if (inv.state !== 'active') return html`<p class="ia-card">${this.t('inst.class.join.state.' + inv.state)}</p>`;
      return html`<form class="ia-card" @submit=${(e: Event) => void this.#accept(e, inv.classId, p)}>
        <p>${this.t(inv.classId ? 'inst.class.join.leadClass' : 'inst.class.join.lead', p)}</p>
        ${inv.expiresAt ? muted(this.t('inst.class.join.until', { date: this.day(inv.expiresAt) })) : nothing}
        <span class="ia-row"
          >${field(this.t('inst.class.join.name'), html`<input name="displayName" maxlength="80" autocomplete="name" required />`)}<noema-tip
            topic=${this.t('inst.class.join.name')}
            >${this.t('inst.class.join.nameTip')}</noema-tip
          ></span
        >
        ${
          inv.role === 'learner'
            ? html`${muted(this.t('inst.class.join.share'))}
                <span class="ia-row"
                  ><label class="ic-check"><input type="checkbox" name="underAge" />${this.t('inst.class.join.underAge')}</label
                  ><noema-tip topic=${this.t('inst.class.join.underAge')}>${this.t('inst.class.join.underAgeTip')}</noema-tip></span
                >`
            : nothing
        }
        ${this.failure('accept')} ${row(btn(this.t('inst.class.join.accept'), 'check', undefined, { main: true, off: !!this.busy }))}
      </form>`;
    });
    return html`<section class="ia-page ia-class ic-join">
      <h1>${this.t('inst.class.join.title')}</h1>
      ${body}
    </section>`;
  }
}
