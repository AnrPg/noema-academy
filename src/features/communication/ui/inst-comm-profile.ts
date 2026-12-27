/**
 * A member of the staff's public profile (docs/adr/088; the owner's choice A, with B enriched as a view):
 *   #/inst/comm/profile        A (default): the page as an audience sees it (the school, families too, anyone with the
 *                              link), a switch beside each part for that audience, and one switch that shares the page by
 *                              its link (with the link to copy, a new link under the ⋮); B: the form of every part
 *                              (headline, subjects, about, e-mail, phone, qualifications, languages), then its preview.
 *                              Every part is hidden until its person shows it, except their name and role to the school.
 *   #/inst/comm/staff/:personId   a member of the staff's profile as the reader may see it (from the office hours).
 *   #/inst/comm/p/:token       the page its link opens: only its public parts.
 */
import { html, nothing, type TemplateResult } from 'lit';
import type { TutorPublishProfileInput, TutorPublishProfileOutput } from '../../../contracts/generated/ops-sdk.ts';
import { icon } from '../../../ui/kit/icons.ts';
import { InstLoad, instMenu } from '../../../ui/screens/inst/kit.ts';
import { CommScreen } from './inst-comm-kit.ts';
import { AUDIENCES, flipLevel, reaches, splitList, viewOf, type Audience, type Level } from './inst-comm-model.ts';

type Own = Pick<TutorPublishProfileOutput, 'levels' | 'values' | 'revision'> & { readonly link?: string };
const PARTS = [
  'name',
  'role',
  'subjects',
  'bio',
  'officeHours',
  'contact',
  'email',
  'phone',
  'qualifications',
  'languages',
  'classes',
] as const;
type Part = (typeof PARTS)[number];
const VIEWS = ['a', 'b'] as const;
const notFound = (e: unknown): boolean => typeof e === 'object' && e !== null && (e as { code?: unknown }).code === 'state.not_found';
const DEFAULT: Own = { levels: { name: 'school', role: 'school' }, values: {}, revision: 0 };

const asList = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
const asText = (v: unknown): string => (typeof v === 'string' ? v : '');

/** a part's value in words ('' when it has none) */
function valueOf(t: (k: string, p?: Record<string, unknown>) => string, list: (xs: string[]) => string, part: string, v: unknown): string {
  if (part === 'role') {
    const r = (v ?? {}) as { title?: unknown; roles?: unknown };
    return asText(r.title) || list(asList(r.roles).map(x => t('inst.role.' + x)));
  }
  if (part === 'classes') {
    const c = (v ?? {}) as { list?: unknown };
    return list((Array.isArray(c.list) ? (c.list as { title?: unknown }[]) : []).map(x => asText(x.title)).filter(Boolean));
  }
  if (part === 'officeHours') return v ? t('inst.comm.profile.hoursShown') : '';
  if (part === 'contact') return v ? t('inst.comm.profile.contactShown') : '';
  if (Array.isArray(v)) return list(asList(v));
  return asText(v);
}

/** a profile as its reader sees it (the parts the server gave), name on top */
export function profileCard(
  t: (k: string, p?: Record<string, unknown>) => string,
  list: (xs: string[]) => string,
  p: Readonly<Record<string, unknown>>,
): TemplateResult {
  const rows = PARTS.filter(x => x !== 'name' && x !== 'role')
    .map(x => [x, valueOf(t, list, x, p[x])] as const)
    .filter(([, v]) => v);
  return html`<article class="ia-card cm-profile">
    <div class="cm-card-head">
      <h2>${asText(p['name']) || t('inst.person.unnamed')}</h2>
      ${p['role'] ? html`<span class="ia-muted">${valueOf(t, list, 'role', p['role'])}</span>` : nothing}
    </div>
    ${
      rows.length
        ? html`<dl class="cm-parts">
            ${rows.map(
              ([k, v]) =>
                html`<div>
                  <dt class="ia-muted">${t('inst.comm.office.part.' + k)}</dt>
                  <dd>${v}</dd>
                </div>`,
            )}
          </dl>`
        : nothing
    }
  </article>`;
}

export class CommProfile extends CommScreen {
  static override properties = { ...CommScreen.properties };
  #aud: Audience = 'families';
  #step: 'form' | 'preview' = 'form';
  #form: Record<string, string> = {};
  #own: Own | null = null;
  #data = new InstLoad(this, async (ctx): Promise<Own> => {
    const tenantId = ctx.tenant.id;
    // one's own profile answers every part's level and value, the link and the revision (`own`); none yet: the defaults
    const own = await ctx.ops.tutorGetPublicProfile({ tenantId, personId: ctx.person, as: 'school' }).then(
      r => r.own ?? DEFAULT,
      (e: unknown) => {
        if (notFound(e)) return DEFAULT;
        throw e;
      },
    );
    this.#own = own;
    this.#fillForm(own);
    return own;
  });

  get #view(): (typeof VIEWS)[number] {
    return viewOf(VIEWS, this.ctx?.query['view']);
  }

  #fillForm(o: Own): void {
    const v = o.values as Record<string, unknown>;
    const role = (v['role'] ?? {}) as { title?: unknown };
    this.#form = {
      name: asText(v['name']),
      title: asText(role.title),
      subjects: asList(v['subjects']).join(', '),
      bio: asText(v['bio']),
      email: asText(v['email']),
      phone: asText(v['phone']),
      qualifications: asList(v['qualifications']).join('\n'),
      languages: asList(v['languages']).join(', '),
    };
  }

  #list = (xs: string[]): string => this.i18n.format.list(xs, { type: 'unit' });
  #tt = (k: string, p?: Record<string, unknown>): string => this.t(k, p as never);

  async #publish(input: Omit<TutorPublishProfileInput, 'tenantId'>, what: string, done?: string): Promise<boolean> {
    const c = this.ctx;
    if (!c) return false;
    const all = { tenantId: c.tenant.id, ...input, ...(this.#own?.revision ? { revision: this.#own.revision } : {}) };
    const out = await this.act(what, all, key => c.ops.tutorPublishProfile(all, { idempotencyKey: key }), done);
    if (!out) return false;
    this.#own = out;
    this.#fillForm(out);
    this.requestUpdate();
    return true;
  }

  #levelOf(part: string): Level {
    return (this.#own?.levels as Record<string, Level | undefined>)[part] ?? 'off';
  }

  #flip(part: Part, on: boolean): void {
    void this.#publish({ levels: { [part]: flipLevel(this.#levelOf(part), this.#aud, on) } }, 'flip');
  }

  get #shared(): boolean {
    return PARTS.some(p => this.#levelOf(p) === 'public');
  }

  #share(on: boolean): void {
    const levels: Record<string, Level> = {};
    if (on) for (const p of ['name', 'role'] as const) levels[p] = 'public';
    else for (const p of PARTS) if (this.#levelOf(p) === 'public') levels[p] = 'families';
    void this.#publish({ levels }, 'share', this.t(on ? 'inst.comm.profile.sharedOn' : 'inst.comm.profile.sharedOff'));
  }

  #linkUrl(token: string): string {
    const loc = this.ownerDocument.defaultView?.location;
    return (loc ? loc.origin + loc.pathname : '') + (this.ctx?.href('comm.card', { token }) ?? '');
  }

  #sw(label: string, on: boolean, run: (on: boolean) => void, cls = ''): TemplateResult {
    return html`<button
      type="button"
      class="cm-sw ${cls}"
      role="switch"
      aria-checked=${String(on)}
      aria-label=${label}
      ?disabled=${this.busy}
      @click=${() => {
        run(!on);
      }}
    ></button>`;
  }

  #preview(o: Own): TemplateResult {
    const v = o.values as Record<string, unknown>;
    return html`<div class="cm-views" role="group" aria-label=${this.t('inst.comm.profile.seenBy')}>
        ${AUDIENCES.map(
          a =>
            html`<button
              type="button"
              class="ia-btn cm-sm cm-aud-b"
              data-aud=${a}
              aria-pressed=${a === this.#aud ? 'true' : 'false'}
              @click=${() => {
                this.#aud = a;
                this.requestUpdate();
              }}
            >
              ${this.t('inst.comm.profile.as.' + a)}
            </button>`,
        )}
      </div>
      <ul class="ia-card cm-parts" aria-label=${this.t('inst.comm.profile.parts')}>
        ${PARTS.map(p => {
          const on = reaches(this.#levelOf(p), this.#aud);
          const value = valueOf(this.#tt, this.#list, p, p === 'officeHours' || p === 'contact' ? true : v[p]);
          const label = this.t('inst.comm.office.part.' + p);
          return html`<li class="cm-part" data-part=${p}>
            <div class="cm-val">
              <b>${label}</b>
              <p class=${on ? '' : 'ia-muted'}>${value || this.t('inst.comm.profile.notSet')}</p>
            </div>
            ${this.#sw(
              this.t('inst.comm.profile.show', { part: label, who: this.t('inst.comm.profile.as.' + this.#aud) }),
              on,
              x => {
                this.#flip(p, x);
              },
              'cm-part-sw',
            )}
          </li>`;
        })}
      </ul>`;
  }

  #formView(): TemplateResult {
    const f = this.#form;
    const inp = (k: string, label: string, o: { area?: boolean; type?: string; hint?: string } = {}): TemplateResult =>
      this.field(
        'cm-p-' + k,
        label,
        o.area
          ? html`<textarea
              id=${'cm-p-' + k}
              .value=${f[k] ?? ''}
              @input=${(e: Event) => (f[k] = (e.target as HTMLTextAreaElement).value)}
            ></textarea>`
          : html`<input
              id=${'cm-p-' + k}
              type=${o.type ?? 'text'}
              .value=${f[k] ?? ''}
              @input=${(e: Event) => (f[k] = (e.target as HTMLInputElement).value)}
            />`,
        o.hint,
      );
    const save = async (): Promise<void> => {
      const ok = await this.#publish(
        {
          ...(f['name']?.trim() ? { name: f['name'].trim() } : {}),
          title: f['title']?.trim() ?? '',
          subjects: splitList(f['subjects'] ?? ''),
          bio: f['bio']?.trim() ?? '',
          email: f['email']?.trim() ?? '',
          phone: f['phone']?.trim() ?? '',
          qualifications: splitList(f['qualifications'] ?? ''),
          languages: splitList(f['languages'] ?? ''),
        },
        'save',
        this.t('inst.comm.profile.saved'),
      );
      if (ok) {
        this.#step = 'preview';
        this.requestUpdate();
      }
    };
    return html`<form
      class="ia-card cm-form cm-profile-form"
      @submit=${(e: Event) => {
        e.preventDefault();
        void save();
      }}
    >
      <div class="cm-two">${inp('name', this.t('inst.comm.office.part.name'))}${inp('title', this.t('inst.comm.profile.headline'))}</div>
      ${inp('subjects', this.t('inst.comm.office.part.subjects'), { hint: this.t('inst.comm.profile.commas') })}
      ${inp('bio', this.t('inst.comm.office.part.bio'), { area: true })}
      <div class="cm-two">
        ${inp('email', this.t('inst.comm.office.part.email'), { type: 'email' })}${inp('phone', this.t('inst.comm.office.part.phone'), { type: 'tel' })}
      </div>
      ${inp('qualifications', this.t('inst.comm.office.part.qualifications'), { area: true, hint: this.t('inst.comm.profile.lines') })}
      ${inp('languages', this.t('inst.comm.office.part.languages'), { hint: this.t('inst.comm.profile.langHint') })}
      <p class="ia-muted">${this.t('inst.comm.profile.privateNote')}</p>
      ${this.cmd.failure('save')}
      <div class="cm-acts">
        <button type="submit" class="ia-btn cm-main cm-save" ?disabled=${this.busy}>
          ${icon('eye')}<span>${this.t('inst.comm.profile.saveAndPreview')}</span>
        </button>
      </div>
    </form>`;
  }

  #page(o: Own): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const v = this.#view;
    const shared = this.#shared;
    const head = html`<div class="ia-head">
        <h1>${this.t('inst.comm.profile.title')}</h1>
        <span class="ia-row">
          ${this.#sw(
            this.t('inst.comm.profile.share'),
            shared,
            x => {
              this.#share(x);
            },
            'cm-share',
          )}
          <span class="ia-muted">${this.t(shared ? 'inst.comm.profile.shared' : 'inst.comm.profile.notShared')}</span>
          ${
            o.link
              ? instMenu(this.t('inst.comm.profile.actions'), [
                  {
                    label: this.t('inst.comm.profile.newLink'),
                    icon: 'regenerate',
                    cls: 'cm-reset',
                    run: () => void this.#publish({ resetLink: true }, 'link', this.t('inst.comm.profile.linkReset')),
                  },
                ])
              : nothing
          }
        </span>
      </div>
      ${
        shared && o.link
          ? html`<p class="cm-note">
              <span class="cm-ico" aria-hidden="true">${icon('link')}</span
              ><span
                >${this.t('inst.comm.profile.linkIs')}
                <a class="cm-link" href=${c.href('comm.card', { token: o.link })}>${this.#linkUrl(o.link)}</a></span
              >
            </p>`
          : nothing
      }
      ${this.views('comm.profile', VIEWS, v, x => this.t('inst.comm.profile.view.' + x))} ${this.cmd.failure('flip', 'share', 'link')}`;
    if (v === 'a') return html`${head}${this.#preview(o)}`;
    if (this.#step === 'form') return html`${head}${this.#formView()}`;
    const shown = Object.fromEntries(
      PARTS.filter(p => reaches(this.#levelOf(p), this.#aud)).map(p => [
        p,
        p === 'officeHours' || p === 'contact' ? true : (o.values as Record<string, unknown>)[p],
      ]),
    );
    return html`${head}
      <div class="cm-views" role="group" aria-label=${this.t('inst.comm.profile.seenBy')}>
        ${AUDIENCES.map(
          a =>
            html`<button
              type="button"
              class="ia-btn cm-sm cm-aud-b"
              aria-pressed=${a === this.#aud ? 'true' : 'false'}
              @click=${() => {
                this.#aud = a;
                this.requestUpdate();
              }}
            >
              ${this.t('inst.comm.profile.as.' + a)}
            </button>`,
        )}
      </div>
      ${profileCard(this.#tt, this.#list, shown)}
      <div class="cm-acts">
        ${this.btn(
          this.t('inst.comm.profile.edit'),
          () => {
            this.#step = 'form';
            this.requestUpdate();
          },
          { icon: 'edit', cls: 'cm-back' },
        )}
      </div>`;
  }

  override render(): TemplateResult {
    if (!this.ctx) return html``;
    return html`<section class="ia-page ia-comm">${this.#data.render(this.i18n, () => this.#page(this.#own ?? DEFAULT))}</section>`;
  }
}

/** a member of the staff's profile as the reader may see it (in the school), or through its link */
export class CommStaffProfile extends CommScreen {
  static override properties = { ...CommScreen.properties };
  protected byLink = false;
  #data = new InstLoad(this, async ctx => {
    const token = ctx.params['token'];
    if (this.byLink && token) return ctx.ops.tutorGetPublicProfile({ token });
    return ctx.ops.tutorGetPublicProfile({ tenantId: ctx.tenant.id, personId: ctx.params['personId'] ?? '' });
  });

  override render(): TemplateResult {
    if (!this.ctx) return html``;
    const s = this.#data.state;
    if (s.kind === 'error' && notFound(s.error))
      return html`<section class="ia-page ia-comm">
        ${this.failedHead()}
        <p class="ia-muted">${this.t('inst.comm.profile.nothing')}</p>
      </section>`;
    return html`<section class="ia-page ia-comm">
      <div class="ia-head"><h1>${this.t('inst.comm.profile.pageTitle')}</h1></div>
      ${this.#data.render(this.i18n, out =>
        profileCard(
          (k, p) => this.t(k, p as never),
          xs => this.i18n.format.list(xs, { type: 'unit' }),
          out.profile,
        ),
      )}
    </section>`;
  }
}

export class CommProfileCard extends CommStaffProfile {
  constructor() {
    super();
    this.byLink = true;
  }
}
