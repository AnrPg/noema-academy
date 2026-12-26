/**
 * Conversations of a school (docs/adr/082; the owner's choice A, with B as a view):
 *   #/inst/comm/messages           the person's conversations, newest first — A (default): one list, each with the rule in
 *                                  force in a word; B: grouped by who is on the other side (learners, guardians, staff).
 *                                  "New message": pick a person, the rule between you is shown before you write (B's
 *                                  "rule at send time"), then the first message starts the conversation.
 *   #/inst/comm/messages/:id       one conversation with the rule on top (who else reads it, who set it, any hour), its
 *                                  messages oldest first, and the answer box when the person may write.
 * Every member of the school has them: staff, learners, guardians (a guardian also reads their ward's, "watching").
 */
import { html, nothing, type TemplateResult } from 'lit';
import type { CommGetConversationOutput, CommListConversationsOutput } from '../../../contracts/generated/ops-sdk.ts';
import { icon } from '../../../ui/kit/icons.ts';
import { InstLoad, instTip, peopleSelect, personName, type Member } from '../../../ui/screens/inst/kit.ts';
import { CommScreen } from './inst-comm-kit.ts';
import { groupConversations, oldestFirst, viewOf } from './inst-comm-model.ts';
import { contacts } from './inst-comm-people.ts';

type Conv = CommListConversationsOutput['conversations'][number];
type Rule = CommGetConversationOutput['rule'];
const VIEWS = ['a', 'b'] as const;

/** the rule in force, as the line on top of a conversation (and before the first message) */
function ruleNote(
  t: (k: string, p?: Record<string, unknown>) => string,
  terms: Record<string, string>,
  rule: Rule,
  watching: boolean,
  names: string[],
): TemplateResult {
  const lines = [t('inst.comm.rule.' + rule.code)];
  if (rule.contact) lines.push(t('inst.comm.rule.contact.' + rule.contact));
  if (rule.by) lines.push(t('inst.comm.rule.by.' + rule.by));
  return html`<div class="cm-note cm-rule" role="note">
    <span class="cm-ico" aria-hidden="true">${icon(rule.guardianSees || watching ? 'eye' : 'info')}</span>
    <div>
      <p>
        ${
          watching
            ? t('inst.comm.rule.watching')
            : rule.guardianSees && names.length
              ? t('inst.comm.conv.observers', { names: names.join(', '), n: names.length })
              : rule.guardianSees
                ? t('inst.comm.rule.guardianSees')
                : lines[0]
        }${instTip(k => t(k), [...lines, t('inst.comm.rule.anyHour')].join(' '))}
      </p>
      ${!rule.allowed && rule.rule ? html`<p class="ia-muted">${t('inst.comm.problem.' + rule.rule, terms)}</p>` : nothing}
    </div>
  </div>`;
}

export class CommMessages extends CommScreen {
  static override properties = { ...CommScreen.properties };
  #composing = false;
  #to = '';
  #body = '';
  #people: readonly Member[] | null = null;
  #rule: CommGetConversationOutput | null = null;
  #data = new InstLoad(this, async ctx => {
    const out = await ctx.ops.commListConversations({ tenantId: ctx.tenant.id, limit: 100 });
    await ctx.people.load(out.conversations.flatMap(c => [c.with, ...c.parties]));
    return out;
  });

  get #view(): (typeof VIEWS)[number] {
    return viewOf(VIEWS, this.ctx?.query['view']);
  }

  async #compose(): Promise<void> {
    const c = this.ctx;
    if (!c) return;
    this.#composing = true;
    this.requestUpdate();
    if (!this.#people) this.#people = await this.cmd.run('people', null, () => contacts(c));
    this.requestUpdate();
  }

  async #pick(id: string): Promise<void> {
    const c = this.ctx;
    this.#to = id;
    this.#rule = null;
    this.requestUpdate();
    if (!c || !id) return;
    this.#rule = await this.cmd.run('rule', id, () => c.ops.commGetConversation({ tenantId: c.tenant.id, with: id, limit: 1 }));
    this.requestUpdate();
  }

  async #send(): Promise<void> {
    const c = this.ctx;
    if (!c || !this.#to || !this.#body.trim()) return;
    const input = { tenantId: c.tenant.id, to: this.#to, body: this.#body.trim() };
    const out = await this.act('send', input, key => c.ops.commSendMessage(input, { idempotencyKey: key }), this.t('inst.comm.conv.sent'));
    if (!out) return;
    this.#body = '';
    c.go(c.href('comm.conversation', { conversationId: out.conversation.id }));
  }

  #newPanel(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const r = this.#rule;
    return html`<div class="ia-card cm-form cm-new-msg">
      <div class="cm-split">
        <h2>${this.t('inst.comm.conv.new')}</h2>
        ${this.btn(
          this.t('inst.comm.cancel'),
          () => {
            this.#composing = false;
            this.#to = '';
            this.#rule = null;
            this.requestUpdate();
          },
          {
            small: true,
          },
        )}
      </div>
      ${
        this.#people
          ? this.#people.length
            ? html`<div class="ia-field cm-f">
                <label for="cm-to">${this.t('inst.comm.conv.to')}</label>
                <span
                  @change=${(e: Event) => {
                    void this.#pick((e.target as HTMLSelectElement).value);
                  }}
                  >${peopleSelect('cm-to', 'to', this.#people, (k, p) => this.t(k, p), { value: this.#to })}</span
                >
              </div>`
            : html`<p class="ia-muted">${this.t('inst.comm.conv.nobody')}</p>`
          : this.cmd.failure('people')
      }
      ${
        r
          ? html`${ruleNote(
              (k, p) => this.t(k, p as never),
              this.terms,
              r.rule,
              false,
              r.rule.observers.map(id => personName(c, k => this.t(k), id)),
            )}
            ${
              r.conversation
                ? html`<a class="ia-btn cm-sm" href=${c.href('comm.conversation', { conversationId: r.conversation.id })}
                    >${icon('chat')}<span>${this.t('inst.comm.conv.openExisting')}</span></a
                  >`
                : nothing
            }
            ${
              r.rule.allowed
                ? html`<form
                    class="cm-form"
                    @submit=${(e: Event) => {
                      e.preventDefault();
                      void this.#send();
                    }}
                  >
                    ${this.field(
                      'cm-first',
                      this.t('inst.comm.conv.message'),
                      html`<textarea
                        id="cm-first"
                        maxlength="4000"
                        .value=${this.#body}
                        @input=${(e: Event) => {
                          this.#body = (e.target as HTMLTextAreaElement).value;
                        }}
                      ></textarea>`,
                    )}
                    <div class="cm-acts">
                      <button type="submit" class="ia-btn cm-main cm-send" ?disabled=${this.busy}>
                        ${icon('send')}<span>${this.t('inst.comm.conv.send')}</span>
                      </button>
                    </div>
                  </form>`
                : nothing
            }`
          : this.cmd.failure('rule')
      }
      ${this.cmd.failure('send')}
    </div>`;
  }

  #item(cv: Conv): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const name = personName(c, k => this.t(k), cv.with);
    const ward = cv.watching ? cv.parties.find(p => p !== cv.with) : undefined;
    return html`<li>
      <a class="ia-item cm-conv" href=${c.href('comm.conversation', { conversationId: cv.id })}>
        <span class="cm-split"
          ><b>${name}</b
          >${cv.unread ? html`<span class="ia-pill">${this.t('inst.comm.conv.unread', { n: cv.unread })}</span>` : nothing}</span
        >
        <span class="ia-muted"
          >${ward ? this.t('inst.comm.conv.forWard', { name: personName(c, k => this.t(k), ward) }) + ' · ' : ''}${this.t(
            'inst.comm.rule.' + cv.rule.code,
          )}
          · ${this.when(cv.lastMessageAt)}</span
        >
      </a>
    </li>`;
  }

  #list(out: CommListConversationsOutput): TemplateResult {
    const list = out.conversations;
    if (!list.length) return html`<p class="ia-muted">${this.t('inst.comm.conv.none')}</p>`;
    if (this.#view === 'a')
      return html`<ul class="ia-list">
        ${list.map(cv => this.#item(cv))}
      </ul>`;
    return html`${groupConversations(list).map(
      g =>
        html`<section class="cm-group" aria-label=${this.t('inst.comm.conv.group.' + g.group)}>
          <h2>${this.t('inst.comm.conv.group.' + g.group)}</h2>
          <ul class="ia-list">
            ${g.items.map(cv => this.#item(cv))}
          </ul>
        </section>`,
    )}`;
  }

  override render(): TemplateResult {
    if (!this.ctx) return html``;
    return html`<section class="ia-page ia-comm">
      <div class="ia-head">
        <h1>${this.t('inst.comm.conv.title')}</h1>
        ${this.#composing ? nothing : this.btn(this.t('inst.comm.conv.new'), () => void this.#compose(), { icon: 'plus', main: true, cls: 'cm-new' })}
      </div>
      ${this.views('comm.messages', VIEWS, this.#view, v => this.t('inst.comm.conv.view.' + v))}
      ${this.#composing ? this.#newPanel() : nothing} ${this.#data.render(this.i18n, out => this.#list(out))}
    </section>`;
  }
}

export class CommConversation extends CommScreen {
  static override properties = { ...CommScreen.properties };
  #body = '';
  #older: CommGetConversationOutput['messages'] = [];
  #data = new InstLoad(this, async ctx => {
    const out = await ctx.ops.commGetConversation({
      tenantId: ctx.tenant.id,
      conversationId: ctx.params['conversationId'] ?? '',
      limit: 50,
    });
    this.#older = [];
    await ctx.people.load([...(out.conversation?.parties ?? []), ...out.rule.observers]);
    if (out.conversation?.unread)
      void ctx.ops
        .commMarkConversationRead({ tenantId: ctx.tenant.id, conversationId: out.conversation.id }, { idempotencyKey: crypto.randomUUID() })
        .catch(() => undefined);
    return out;
  });

  async #send(): Promise<void> {
    const c = this.ctx;
    const id = c?.params['conversationId'];
    if (!c || !id || !this.#body.trim()) return;
    const input = { tenantId: c.tenant.id, conversationId: id, body: this.#body.trim() };
    const out = await this.act('send', input, key => c.ops.commSendMessage(input, { idempotencyKey: key }));
    if (!out) return;
    this.#body = '';
    void this.#data.reload();
  }

  async #more(cursor: string): Promise<void> {
    const c = this.ctx;
    if (!c) return;
    const out = await this.cmd.run('more', cursor, () =>
      c.ops.commGetConversation({ tenantId: c.tenant.id, conversationId: c.params['conversationId'] ?? '', cursor, limit: 50 }),
    );
    if (out) {
      this.#older = [...this.#older, ...out.messages];
      this.requestUpdate();
    }
  }

  #page(out: CommGetConversationOutput): TemplateResult {
    const c = this.ctx;
    const cv = out.conversation;
    if (!c || !cv) return html``;
    const name = (id: string): string => personName(c, k => this.t(k), id);
    const ward = cv.watching ? cv.parties.find(p => p !== cv.with) : undefined;
    const msgs = oldestFirst([...out.messages, ...this.#older]);
    return html`<div class="ia-head">
        <div class="cm-card-head">
          <h1>${name(cv.with)}</h1>
          ${ward ? html`<span class="ia-muted">${this.t('inst.comm.conv.forWard', { name: name(ward) })}</span>` : nothing}
        </div>
      </div>
      ${ruleNote((k, p) => this.t(k, p as never), this.terms, out.rule, cv.watching, out.rule.observers.filter(o => o !== c.person).map(name))}
      ${out.next && !this.#older.length ? html`<div class="cm-acts">${this.btn(this.t('inst.comm.conv.older'), () => void this.#more(out.next ?? ''), { icon: 'up', small: true })}</div>` : nothing}
      ${
        msgs.length
          ? html`<ol class="cm-bubbles" aria-label=${this.t('inst.comm.conv.messages')}>
              ${msgs.map(
                m =>
                  html`<li class="cm-bub ${m.mine ? 'cm-me' : ''}">
                    <span class="cm-vh">${m.mine ? this.t('inst.person.you') : name(m.authorId)}: </span>${m.body}
                    <time datetime=${m.createdAt}
                      >${m.mine || cv.parties.length < 2 ? '' : name(m.authorId) + ' · '}${this.when(m.createdAt)}</time
                    >
                  </li>`,
              )}
            </ol>`
          : html`<p class="ia-muted">${this.t('inst.comm.conv.empty')}</p>`
      }
      ${
        out.rule.allowed && !cv.watching
          ? html`<form
              class="cm-form cm-answer"
              @submit=${(e: Event) => {
                e.preventDefault();
                void this.#send();
              }}
            >
              ${this.field(
                'cm-msg',
                this.t('inst.comm.conv.message'),
                html`<textarea
                  id="cm-msg"
                  maxlength="4000"
                  .value=${this.#body}
                  @input=${(e: Event) => {
                    this.#body = (e.target as HTMLTextAreaElement).value;
                  }}
                ></textarea>`,
              )}
              ${this.cmd.failure('send')}
              <div class="cm-acts">
                <button type="submit" class="ia-btn cm-main cm-send" ?disabled=${this.busy}>
                  ${icon('send')}<span>${this.t('inst.comm.conv.send')}</span>
                </button>
              </div>
            </form>`
          : html`<p class="ia-muted">${this.t('inst.comm.conv.readOnly')}</p>`
      }`;
  }

  override render(): TemplateResult {
    if (!this.ctx) return html``;
    return html`<section class="ia-page ia-comm">${this.#data.render(this.i18n, out => this.#page(out))}</section>`;
  }
}
