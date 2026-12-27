/**
 * #/inst/school/sign-in — "Sign-in: single sign-on and children's cards" (the owner's choice A: two tabs; the children's
 * cards tab looks like option C, the class's cards as they print; docs/adr/079). Single sign-on: each connection with its
 * state and domains (the DNS record of one not proved yet), a test that lists its checks, and a fold to add one (Google,
 * Microsoft, SAML, OpenID Connect; SCIM gives a token once). Children's cards: a class, its cards — a name, the picture
 * code, the QR card — each with Reset, Give cards to the ones who have none, and Print.
 */
import { html, nothing, type TemplateResult } from 'lit';
import { icon } from '../../../ui/kit/icons.ts';
import { InstLoad, instTip } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import { sharedRead } from '../../../ui/screens/inst/shared-read.ts';
import type {
  IamGetSsoStatusOutput,
  IamPrintLoginCardsOutput,
  IamTestSsoOutput,
  IamConfigureSsoInput,
} from '../../../contracts/generated/ops-sdk.ts';
import { SSO_KINDS, SSO_ROLES } from '../../../contracts/sso.ts';
import { field, formValues, pill, SchoolScreen } from './school-kit.ts';

type Connection = IamGetSsoStatusOutput['connections'][number];
type Card = IamPrintLoginCardsOutput['cards'][number];

interface Cards {
  readonly classId: string;
  /** the class's learners with a name (a card carries a name) and how many have none yet */
  readonly learners: readonly string[];
  readonly unnamed: number;
  readonly print: IamPrintLoginCardsOutput | null;
}

/** the configure input a form asks for (a kind's own fields only) */
export function ssoInput(tenantId: string, v: Readonly<Record<string, string>>): IamConfigureSsoInput {
  const kind = ((SSO_KINDS as readonly string[]).includes(v['kind'] ?? '') ? v['kind'] : 'google') as IamConfigureSsoInput['kind'];
  const domains = (v['domains'] ?? '')
    .split(/[\s,;]+/)
    .map(d => d.trim().toLowerCase())
    .filter(Boolean);
  const role = ((SSO_ROLES as readonly string[]).includes(v['role'] ?? '') ? v['role'] : 'learner') as NonNullable<
    IamConfigureSsoInput['defaultRole']
  >;
  return {
    tenantId,
    kind,
    name: v['name'] || kind,
    domains,
    defaultRole: role,
    ...(kind === 'saml' && v['metadata'] ? { saml: { metadataUrl: v['metadata'] } } : {}),
    ...(kind === 'oidc'
      ? { oidc: { issuer: v['issuer'] ?? '', clientId: v['clientId'] ?? '', ...(v['secret'] ? { clientSecret: v['secret'] } : {}) } }
      : {}),
    ...(kind === 'google' && domains[0] ? { google: { hostedDomain: domains[0] } } : {}),
    ...(kind === 'microsoft' && v['directory'] ? { microsoft: { directoryTenant: v['directory'] } } : {}),
    ...(v['scim'] === 'on' ? { scim: 'issue' as const } : {}),
  };
}

/** single sign-on and its connections are the managers'; a teacher reaches the children's cards of their classes */
const managing = (c: InstContext): boolean => c.can('owner', 'admin');

export class SchoolSignin extends SchoolScreen {
  static override properties = {
    ...SchoolScreen.properties,
    tab: { state: true },
    kind: { state: true },
    classId: { state: true },
    token: { state: true },
  };
  declare tab: string;
  declare kind: string;
  declare classId: string;
  /** a SCIM token just issued, shown once */
  declare token: string;
  #tests = new Map<string, IamTestSsoOutput>();

  /** single sign-on is the managers' (a teacher, told a child's card locked, opens the children's cards alone) */
  #sso = new InstLoad(this, ctx => (managing(ctx) ? ctx.ops.iamGetSsoStatus({ tenantId: ctx.tenant.id }) : Promise.resolve(null)));
  #for: InstContext | null = null;
  /** one read of the classes per context, shared by the picker and the cards (phase-4 review S3-26); a failed one is read
      again by Try again (round 2 S3-R2-04) */
  #spaces = sharedRead((ctx: InstContext) => ctx.ops.classListSpaces({ tenantId: ctx.tenant.id }).then(r => r.spaces));
  #classes = new InstLoad(this, ctx => this.#spaces(ctx));
  #cards = new InstLoad<Cards | null>(this, async ctx => {
    const id = this.classId || (await this.#spaces(ctx))[0]?.id || '';
    if (!id) return null;
    const space = await ctx.ops.classGetSpace({ tenantId: ctx.tenant.id, classId: id });
    const all = space.members.filter(m => m.role === 'learner').map(m => m.personId);
    await ctx.people.load(all);
    const learners = all.filter(p => !!ctx.people.name(p));
    let print: IamPrintLoginCardsOutput | null = null;
    if (learners.length)
      print = await ctx.ops.iamPrintLoginCards({ tenantId: ctx.tenant.id, classId: id, personIds: learners }).catch((e: unknown) => {
        if ((e as { code?: string }).code === 'state.not_found') return null; // no cards in this class yet
        throw e;
      });
    return { classId: id, learners, unnamed: all.length - learners.length, print };
  });

  constructor() {
    super();
    this.tab = 'sso';
    this.kind = 'google';
    this.classId = '';
    this.token = '';
  }

  override willUpdate(): void {
    const c = this.ctx;
    if (!c || c === this.#for) return;
    // the address opens a tab and a class (a notification of a locked card or a paused page: ?tab=cards&class=…)
    const tab = c.query['tab'] ?? '';
    if (tab !== (this.#for?.query['tab'] ?? '') && (tab === 'sso' || tab === 'cards')) this.tab = tab;
    if (!managing(c)) this.tab = 'cards';
    const cls = c.query['class'] ?? '';
    if (cls && cls !== (this.#for?.query['class'] ?? '')) this.classId = cls;
    this.#for = c;
  }

  async #configure(e: Event, c: InstContext): Promise<void> {
    const input = ssoInput(c.tenant.id, formValues(e));
    const r = await this.act('configure', input, key => c.ops.iamConfigureSso(input, { idempotencyKey: key }));
    if (r) {
      (e.target as HTMLFormElement).reset();
      this.token = r.scim.token ?? '';
      this.toast('inst.sso.ui.saved', { name: r.name });
      await this.#sso.reload();
    }
  }

  async #test(c: InstContext, x: Connection): Promise<void> {
    const input = { tenantId: c.tenant.id, connectionId: x.id };
    const r = await this.act('test:' + x.id, input, key => c.ops.iamTestSso(input, { idempotencyKey: key }));
    if (r) {
      this.#tests.set(x.id, r);
      this.toast(r.ok ? 'inst.sso.ui.testOk' : 'inst.sso.ui.testBad');
      this.requestUpdate();
    }
  }

  async #issue(c: InstContext, d: Cards): Promise<void> {
    const input = { tenantId: c.tenant.id, classId: d.classId, personIds: [...d.learners] };
    const r = await this.act('issue', input, key => c.ops.iamIssueChildCredentials(input, { idempotencyKey: key }));
    if (r) {
      this.toast('inst.sso.ui.issued', { n: r.issued.length });
      await this.#cards.reload();
    }
  }

  async #reset(c: InstContext, d: Cards, card: Card): Promise<void> {
    const input = { tenantId: c.tenant.id, classId: d.classId, personId: card.personId, what: 'both' as const };
    const r = await this.act('reset', input, key => c.ops.iamResetChildCredential(input, { idempotencyKey: key }));
    if (r) {
      this.toast('inst.sso.ui.reset', { name: r.cardName });
      await this.#cards.reload();
    }
  }

  #check(ch: IamTestSsoOutput['checks'][number]): TemplateResult {
    const key = 'inst.sso.check.' + ch.code;
    const words = this.i18n.has(key) ? this.t(key, ch.params ?? {}) : ch.code;
    const tone = ch.status === 'ok' ? 'ok' : ch.status === 'warning' ? 'warn' : 'bad';
    return html`<li class="ss-check"><span class="ia-pill ia-${tone}">${this.t('inst.sso.ui.check.' + ch.status)}</span> ${words}</li>`;
  }

  #connection(c: InstContext, x: Connection): TemplateResult {
    const test = this.#tests.get(x.id) ?? x.lastTest;
    const state =
      x.status === 'disabled'
        ? pill(this.t('inst.sso.ui.off'))
        : test
          ? test.ok
            ? pill(this.t('inst.sso.ui.works'), 'ok')
            : pill(this.t('inst.sso.ui.fails'), 'bad')
          : pill(this.t('inst.sso.ui.untested'), 'warn');
    return html`<li class="ia-item ss-conn" data-conn=${x.id}>
      <span class="as-split"><b>${x.name}</b>${state}</span>
      <span class="ia-muted">${this.t('inst.sso.kind.' + x.kind)} · ${this.t('inst.sso.ui.role.' + x.defaultRole)}</span>
      <ul class="ia-list ss-domains">
        ${x.domains.map(
          d =>
            html`<li>
              <span class="as-split"
                ><span>${d.domain}</span
                >${d.verified ? pill(this.t('inst.sso.ui.proved'), 'ok') : pill(this.t('inst.sso.ui.notProved'), 'warn')}</span
              >
              ${d.verified ? nothing : html`<div class="sc-code">${d.record.type} ${d.record.name} → ${d.record.value}</div>`}
            </li>`,
        )}
      </ul>
      ${
        test
          ? html`<ul class="ia-list ss-checks">
              ${test.checks.map(ch => this.#check(ch))}
            </ul>`
          : nothing
      }
      ${this.failed('test:' + x.id)}
      <div class="ia-actions">
        <button type="button" class="ia-btn ss-test" ?disabled=${!!this.busy} @click=${() => void this.#test(c, x)}>
          ${icon('play')}<span>${this.t('inst.sso.ui.test')}</span>
        </button>
      </div>
    </li>`;
  }

  #ssoTab(c: InstContext): TemplateResult {
    return html`${this.#sso.render(
        this.i18n,
        s =>
          !s
            ? html``
            : html`<ul class="ia-list">
                ${s.connections.map(x => this.#connection(c, x))}
              </ul>`,
        { when: s => !!s && !s.connections.length, text: this.t('inst.sso.ui.none') },
      )}
      ${this.token ? html`<div class="sc-warnbox ss-token" role="status"><b>${this.t('inst.sso.scim.token_once')}</b><span class="sc-code">${this.token}</span></div>` : nothing}
      <details class="ad-fold ss-add" ?open=${this.#sso.value?.connections.length === 0}>
        <summary>${icon('plus')}<span>${this.t('inst.sso.ui.add')}</span></summary>
        <form @submit=${(e: Event) => void this.#configure(e, c)} novalidate>
          <div class="sc-two">
            ${field(
              'ss-kind',
              this.t('inst.sso.ui.provider'),
              html`<select id="ss-kind" name="kind" @change=${(e: Event) => (this.kind = (e.target as HTMLSelectElement).value)}>
                ${SSO_KINDS.map(k => html`<option value=${k} ?selected=${k === this.kind}>${this.t('inst.sso.kind.' + k)}</option>`)}
              </select>`,
            )}
            ${field('ss-name', this.t('inst.sso.ui.name'), html`<input id="ss-name" name="name" maxlength="80" .value=${this.t('inst.sso.kind.' + this.kind)} />`)}
            ${field('ss-domains', this.t('inst.sso.ui.domains'), html`<input id="ss-domains" name="domains" placeholder="school.example" autocomplete="off" />`, this.t('inst.sso.ui.domainsTip'))}
            ${field(
              'ss-role',
              this.t('inst.sso.ui.defaultRole'),
              html`<select id="ss-role" name="role">
                ${SSO_ROLES.map(r => html`<option value=${r}>${this.t('inst.sso.ui.role.' + r)}</option>`)}
              </select>`,
            )}
            ${this.kind === 'saml' ? field('ss-meta', this.t('inst.sso.ui.metadata'), html`<input id="ss-meta" name="metadata" type="url" placeholder="https://" />`) : nothing}
            ${
              this.kind === 'oidc'
                ? html`${field('ss-issuer', this.t('inst.sso.ui.issuer'), html`<input id="ss-issuer" name="issuer" type="url" placeholder="https://" />`)}
                  ${field('ss-client', this.t('inst.sso.ui.clientId'), html`<input id="ss-client" name="clientId" autocomplete="off" />`)}
                  ${field('ss-secret', this.t('inst.sso.ui.secret'), html`<input id="ss-secret" name="secret" type="password" autocomplete="off" />`)}`
                : nothing
            }
            ${this.kind === 'microsoft' ? field('ss-dir', this.t('inst.sso.ui.directory'), html`<input id="ss-dir" name="directory" autocomplete="off" />`) : nothing}
          </div>
          <label class="ia-check"><input type="checkbox" name="scim" />${this.t('inst.sso.ui.scim')}</label>
          ${this.failed('configure')}
          <div class="ia-actions">
            <button type="submit" class="ia-btn ia-main" ?disabled=${!!this.busy}>
              ${icon('check')}<span>${this.t('inst.sso.ui.save')}</span>
            </button>
          </div>
        </form>
      </details>`;
  }

  #cardTile(c: InstContext, d: Cards, card: Card): TemplateResult {
    const pics = (card.pictures ?? []).map(p => this.t('inst.sso.picture.' + p)).join(', ');
    return html`<li class="ss-card" data-person=${card.personId}>
      <b class="ss-cardname">${card.cardName}</b>
      <span>${this.t('inst.sso.ui.code', { pictures: pics })}</span>
      <span class="ia-row ia-muted"
        >${icon('cards')}${this.t('inst.sso.ui.qr')}${card.locked ? html` · ${pill(this.t('inst.sso.ui.locked'), 'warn')}` : nothing}</span
      >
      <button type="button" class="ia-btn ss-reset" ?disabled=${!!this.busy} @click=${() => void this.#reset(c, d, card)}>
        ${icon('regenerate')}<span>${this.t('inst.sso.ui.resetGo')}</span><span class="ia-vh"> ${card.cardName}</span>
      </button>
    </li>`;
  }

  #cardsTab(c: InstContext): TemplateResult {
    return this.#classes.render(
      this.i18n,
      classes =>
        html`${field(
          'ss-class',
          this.word('class'),
          html`<select
            id="ss-class"
            @change=${(e: Event) => {
              this.classId = (e.target as HTMLSelectElement).value;
              void this.#cards.reload();
            }}
          >
            ${classes.map(x => html`<option value=${x.id} ?selected=${x.id === (this.classId || classes[0]?.id)}>${x.title}</option>`)}
          </select>`,
        )}
        ${this.#cards.render(this.i18n, d => {
          if (!d) return html``;
          const cards = d.print?.cards ?? [];
          const missing = d.learners.length - cards.length;
          return html`${d.print ? html`<p class="ia-muted ss-page">${this.t('inst.sso.ui.classCode', { code: d.print.code })}</p>` : nothing}
            ${
              cards.length
                ? html`<ul class="ss-cards">
                    ${cards.map(x => this.#cardTile(c, d, x))}
                  </ul>`
                : html`<p class="ia-muted">${this.t('inst.sso.ui.noCards')}</p>`
            }
            ${d.unnamed ? html`<p class="sc-note">${icon('info')}<span>${this.t('inst.sso.ui.unnamed', { n: d.unnamed })}</span></p>` : nothing}
            ${this.failed('issue', 'reset')}
            <div class="ia-actions">
              ${
                cards.length
                  ? html`<button
                      type="button"
                      class="ia-btn ia-main ss-print"
                      @click=${() => {
                        window.print();
                      }}
                    >
                      ${icon('download')}<span>${this.t('inst.sso.ui.print', { n: cards.length })}</span>
                    </button>`
                  : nothing
              }
              ${
                missing > 0 || !d.print
                  ? html`<button
                      type="button"
                      class="ia-btn ${cards.length ? '' : 'ia-main'} ss-issue"
                      ?disabled=${!!this.busy || !d.learners.length}
                      @click=${() => void this.#issue(c, d)}
                    >
                      ${icon('plus')}<span>${this.t('inst.sso.ui.issue', { n: Math.max(missing, 0) || d.learners.length })}</span>
                    </button>`
                  : nothing
              }
            </div>`;
        })}`,
      { when: classes => !classes.length, text: this.t('inst.sso.ui.noClasses', this.words4) },
    );
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    return html`<section class="ia-page ia-admin sc-page ss-page">
      <div class="ia-head">
        <span class="ia-row"
          ><h1 tabindex="-1">${this.t('inst.sso.ui.title')}</h1>
          ${instTip(this.t.bind(this), this.t('inst.sso.ui.tip'))}</span
        >
      </div>
      <noema-tabs
        label=${this.t('inst.sso.ui.title')}
        .tabs=${[
          ...(managing(c) ? [{ id: 'sso', label: this.t('inst.sso.ui.tabSso') }] : []),
          { id: 'cards', label: this.t('inst.sso.ui.tabCards') },
        ]}
        selected=${this.tab}
        @noema-change=${(e: CustomEvent<{ id: string }>) => {
          this.tab = e.detail.id;
        }}
      >
        ${managing(c) ? html`<div slot="sso" class="ad-fold">${this.#ssoTab(c)}</div>` : nothing}
        <div slot="cards" class="ad-fold">${this.#cardsTab(c)}</div>
      </noema-tabs>
    </section>`;
  }
}
