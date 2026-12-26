/**
 * #/inst/teaching/training/observe/:observationId — one peer observation (docs/adr/100, UI-6), as one of its two people
 * reads it (tdev.list_observations; the notification tdev.observation opens it):
 *
 *  · The observer, while it is asked: the observer's form. The owner's choice "B · The whole form": every criterion of
 *    the focus with the rubric's four levels (words, never a number to add up) and what was seen, a free comment, Send,
 *    Save for later and Decline; and "C · Notes during, levels after" as a second view: timed notes during the lesson,
 *    then each note sorted under a criterion and the levels picked. Both views share one draft, kept on this device
 *    until it is sent or declined (tdev.submit_observation, from the revision read).
 *  · The teacher observed, once answered: "A · Read, then act": each criterion with its level, the rubric's descriptor
 *    and the evidence, the comment; then Thank or Reply (a message to the observer, comm.send_message) or Make it a goal
 *    (a rehearsal of the criterion's catalogue terms, tdev.start_rehearsal).
 *  · Otherwise its state: waiting, declined (ask someone else), or what you sent.
 * Only the two of them read it: nobody else, no manager, no report. No overall score.
 */
import { html, nothing, type TemplateResult } from 'lit';
import { adoptInstCss, InstLoad, instTip } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import { btn, linkBtn, muted, row, TrainScreen, viewSwitch } from './inst-base.ts';
import { deviceStore } from './model.ts';
import {
  aboutText,
  answerOf,
  EMPTY_DRAFT,
  forgetDraft,
  keepDraft,
  levelBar,
  levelPicker,
  notesEvidence,
  otherName,
  pairPill,
  PEERS_CSS,
  readDraft,
  type Criterion,
  type Observation,
  type ObserverDraft,
  type Rubric,
} from './inst-peers-kit.ts';

type View = 'form' | 'notes';
const VIEWS: readonly View[] = ['form', 'notes'];
const MAX_EVIDENCE = 1000;
const MAX_COMMENT = 2000;

export class TrainingObservation extends TrainScreen {
  #data = new InstLoad(this, async ctx => {
    const d = await ctx.ops.tdevListObservations({ tenantId: ctx.tenant.id, locale: this.locale });
    const id = ctx.params['observationId'] ?? '';
    const o = [...d.askedOfMe, ...d.asked].find(x => x.id === id);
    if (!o) throw Object.assign(new Error('not found'), { code: 'state.not_found' });
    return { o, rubric: d.rubric };
  });
  /** the view a visit starts in: the notes when the draft on the device has notes and no level yet */
  #start: View = 'form';
  /** the notes view: during the lesson, or sorting after it */
  #after = false;
  #draft: ObserverDraft = EMPTY_DRAFT;
  #draftFor = '';
  #note = '';
  #declining = false;
  #replying = false;
  #reply = '';
  #goal = '';
  #goalOpen = false;
  #conversation = '';

  override connectedCallback(): void {
    super.connectedCallback();
    adoptInstCss(this.ownerDocument, 'inst-training-peers', PEERS_CSS);
  }

  protected override get goneText(): string {
    return this.t('inst.tdev.t6peer.gone');
  }

  protected override reloadData(): void {
    void this.#data.reload();
  }

  #date = (iso: string): string =>
    this.i18n.format.date(iso, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  #clock = (at: number): string => this.i18n.format.date(at, { hour: '2-digit', minute: '2-digit' });

  #load(c: InstContext, o: Observation): void {
    if (this.#draftFor === o.id) return;
    this.#draftFor = o.id;
    this.#draft = readDraft(deviceStore(), c.person, c.tenant.id, o.id);
    this.#start = this.#draft.notes.length && !Object.keys(this.#draft.levels).length ? 'notes' : 'form';
  }

  #set(c: InstContext, o: Observation, d: Partial<ObserverDraft>, redraw = true): void {
    this.#draft = { ...this.#draft, ...d };
    keepDraft(deviceStore(), c.person, c.tenant.id, o.id, this.#draft);
    if (redraw) this.requestUpdate();
  }

  async #answer(c: InstContext, o: Observation, decline: boolean): Promise<void> {
    const answer = decline
      ? null
      : answerOf(
          this.#draft,
          o.focus.map(f => f.criterion),
        );
    if (!decline && !answer) return;
    const input = {
      tenantId: c.tenant.id,
      observationId: o.id,
      expectedRevision: o.revision,
      locale: this.locale,
      ...(decline ? { decline: true } : answer),
    };
    const r = await this.run(
      decline ? 'decline' : 'submit',
      input,
      idempotencyKey => c.ops.tdevSubmitObservation(input, { idempotencyKey }),
      () => void this.#answer(c, o, decline),
    );
    if (!r) return;
    forgetDraft(deviceStore(), c.person, c.tenant.id, o.id);
    c.toast(this.t(decline ? 'inst.tdev.t6peer.declined' : 'inst.tdev.t6peer.submitted', { name: otherName(this.t.bind(this), o) }));
    c.go(c.href('training.observe'));
  }

  /* ── the observer's form ────────────────────────────────────────────────────────────────────────────────────────── */

  #evidence(c: InstContext, o: Observation, k: string, label: string): TemplateResult {
    return html`<label class="it-field"
      >${label}
      <textarea
        maxlength=${MAX_EVIDENCE}
        required
        placeholder=${this.t('inst.tdev.t6peer.evidenceHint')}
        .value=${this.#draft.evidence[k] ?? ''}
        @input=${(e: Event) => {
          this.#set(c, o, { evidence: { ...this.#draft.evidence, [k]: (e.target as HTMLTextAreaElement).value } }, false);
        }}
        @change=${() => {
          this.requestUpdate();
        }}
      ></textarea>
    </label>`;
  }

  #criterion(
    c: InstContext,
    o: Observation,
    rubric: Rubric,
    k: Criterion,
    extra: TemplateResult | typeof nothing = nothing,
  ): TemplateResult {
    return html`<fieldset class="pr-crit" data-criterion=${k.id}>
      <legend>${k.label}</legend>
      ${extra}
      ${levelPicker(this.t.bind(this), rubric, k, 'pr-l-' + k.id, this.#draft.levels[k.id], level => {
        this.#set(c, o, { levels: { ...this.#draft.levels, [k.id]: level } });
      })}
      ${this.#evidence(c, o, k.id, this.t('inst.tdev.obs.evidence'))}
    </fieldset>`;
  }

  #comment(c: InstContext, o: Observation): TemplateResult {
    return html`<label class="it-field"
      >${this.t('inst.tdev.t6peer.commentOpt')}
      <textarea
        maxlength=${MAX_COMMENT}
        .value=${this.#draft.comment}
        @input=${(e: Event) => {
          this.#set(c, o, { comment: (e.target as HTMLTextAreaElement).value }, false);
        }}
      ></textarea>
    </label>`;
  }

  #decline(c: InstContext, o: Observation): TemplateResult | typeof nothing {
    if (!this.#declining) return nothing;
    return html`<div class="ia-card pr-decline" role="group" aria-label=${this.t('inst.tdev.obs.decline')}>
      <p>${this.t('inst.tdev.t6peer.declineWhat', { name: otherName(this.t.bind(this), o) })}</p>
      ${row(
        btn(this.t('inst.tdev.obs.decline'), 'close', () => void this.#answer(c, o, true), { off: !!this.busy, cls: 'pr-decline-go' }),
        btn(this.t('inst.tdev.t6peer.keep'), 'back', () => {
          this.#declining = false;
          this.requestUpdate();
        }),
      )}
      ${this.failure('decline')}
    </div>`;
  }

  #actions(c: InstContext, o: Observation): TemplateResult {
    const ready = !!answerOf(
      this.#draft,
      o.focus.map(f => f.criterion),
    );
    return html`${row(
      btn(this.t('inst.tdev.t6peer.sendTo', { name: otherName(this.t.bind(this), o) }), 'send', () => void this.#answer(c, o, false), {
        main: true,
        off: !!this.busy || !ready,
        cls: 'pr-submit',
      }),
      btn(this.t('inst.tdev.t6peer.later'), 'bookmark', () => {
        keepDraft(deviceStore(), c.person, c.tenant.id, o.id, this.#draft);
        c.toast(this.t('inst.tdev.t6peer.kept'));
      }),
      btn(this.t('inst.tdev.obs.decline'), 'close', () => {
        this.#declining = true;
        this.requestUpdate();
      }),
    )}
    ${ready ? nothing : muted(this.t('inst.tdev.t6peer.needAll'))} ${this.failure('submit')} ${this.#decline(c, o)}`;
  }

  #wholeForm(c: InstContext, o: Observation, rubric: Rubric): TemplateResult {
    const crits = o.focus.map(f => rubric.criteria.find(k => k.id === f.criterion)).filter((k): k is Criterion => !!k);
    return html`${crits.map(k => this.#criterion(c, o, rubric, k))} ${this.#comment(c, o)} ${this.#actions(c, o)}`;
  }

  #notesView(c: InstContext, o: Observation, rubric: Rubric): TemplateResult {
    const crits = o.focus.map(f => rubric.criteria.find(k => k.id === f.criterion)).filter((k): k is Criterion => !!k);
    const notes = this.#draft.notes;
    const noteRow = (n: { at: number; text: string }) =>
      html`<span class="pr-note"><time>${this.#clock(n.at)}</time><span>${n.text}</span></span>`;
    if (!this.#after)
      return html`<form
          class="pr-add"
          @submit=${(e: Event) => {
            e.preventDefault();
            const text = this.#note.trim();
            if (!text) return;
            this.#note = '';
            (e.currentTarget as HTMLFormElement).reset();
            this.#set(c, o, { notes: [...notes, { at: Date.now(), text: text.slice(0, MAX_EVIDENCE), criterion: '' }] });
          }}
        >
          <label class="it-field"
            >${this.t('inst.tdev.t6peer.noteNow', { time: this.#clock(Date.now()) })}
            <input
              type="text"
              maxlength=${MAX_EVIDENCE}
              placeholder=${this.t('inst.tdev.t6peer.evidenceHint')}
              @input=${(e: Event) => {
                this.#note = (e.target as HTMLInputElement).value;
              }}
          /></label>
          ${row(btn(this.t('inst.tdev.t6peer.addNote'), 'plus', undefined, { cls: 'it-sm' }))}
        </form>
        ${
          notes.length
            ? html`<ul class="ia-list">
                ${notes.map(n => html`<li class="ia-item">${noteRow(n)}</li>`)}
              </ul>`
            : muted(this.t('inst.tdev.t6peer.noNotes'))
        }
        ${row(
          btn(
            this.t('inst.tdev.t6peer.lessonOver'),
            'forward',
            () => {
              this.#after = true;
              this.requestUpdate();
            },
            { main: true },
          ),
          btn(this.t('inst.tdev.obs.decline'), 'close', () => {
            this.#declining = true;
            this.requestUpdate();
          }),
        )}
        ${this.#decline(c, o)}`;
    const sortSel = (i: number) => {
      const n = notes[i];
      if (!n) return nothing;
      return html`<li class="ia-item">
        ${noteRow(n)}
        <label class="it-field"
          >${this.t('inst.tdev.t6peer.criterion')}
          <select
            @change=${(e: Event) => {
              const criterion = (e.target as HTMLSelectElement).value;
              const next = notes.map((x, j) => (j === i ? { ...x, criterion } : x));
              // the evidence of each criterion follows its notes until the observer writes their own
              const evidence = { ...this.#draft.evidence };
              for (const k of crits) {
                const before = notesEvidence(notes, k.id, this.#clock);
                if (!evidence[k.id] || evidence[k.id] === before) evidence[k.id] = notesEvidence(next, k.id, this.#clock);
              }
              this.#set(c, o, { notes: next, evidence });
            }}
          >
            <option value="" ?selected=${!n.criterion}>${this.t('inst.tdev.t6peer.unsorted')}</option>
            ${crits.map(k => html`<option value=${k.id} ?selected=${n.criterion === k.id}>${k.label}</option>`)}
          </select>
        </label>
      </li>`;
    };
    return html`${row(
        btn(
          this.t('inst.tdev.t6peer.backToNotes'),
          'back',
          () => {
            this.#after = false;
            this.requestUpdate();
          },
          { cls: 'it-sm' },
        ),
      )}
      <h2>${this.t('inst.tdev.t6peer.sortTitle')}</h2>
      ${
        notes.length
          ? html`<ul class="ia-list">
              ${notes.map((_, i) => sortSel(i))}
            </ul>`
          : muted(this.t('inst.tdev.t6peer.noNotes'))
      }
      ${crits.map(k => this.#criterion(c, o, rubric, k))} ${this.#comment(c, o)} ${this.#actions(c, o)}`;
  }

  #observerForm(c: InstContext, o: Observation, rubric: Rubric): TemplateResult {
    this.#load(c, o);
    const view = this.viewIn(c, VIEWS, this.#start);
    return html`${viewSwitch(
      this.t.bind(this),
      [
        { id: 'form', label: this.t('inst.tdev.t6peer.wholeForm') },
        { id: 'notes', label: this.t('inst.tdev.t6peer.notesFirst') },
      ] as const,
      view,
      v => {
        this.pickView(v);
      },
    )}
    ${view === 'form' ? this.#wholeForm(c, o, rubric) : this.#notesView(c, o, rubric)}`;
  }

  /* ── the teacher observed reads it ──────────────────────────────────────────────────────────────────────────────── */

  async #message(c: InstContext, o: Observation, body: string, what: string): Promise<void> {
    const input = { tenantId: c.tenant.id, to: o.observerId, body };
    const r = await this.run(
      what,
      input,
      () => c.ops.commSendMessage(input),
      () => void this.#message(c, o, body, what),
    );
    if (!r) return;
    this.#conversation = r.conversation.id;
    this.#replying = false;
    this.#reply = '';
    c.toast(this.t('inst.tdev.t6peer.messageSent', { name: otherName(this.t.bind(this), o) }));
    this.requestUpdate();
  }

  async #makeGoal(c: InstContext, o: Observation, rubric: Rubric): Promise<void> {
    const k = rubric.criteria.find(x => x.id === this.#goal);
    if (!k) return;
    const input = { tenantId: c.tenant.id, title: k.label.slice(0, 120), terms: k.terms.slice(0, 20), locale: this.locale };
    const r = await this.run(
      'goal',
      input,
      idempotencyKey => c.ops.tdevStartRehearsal(input, { idempotencyKey }),
      () => void this.#makeGoal(c, o, rubric),
    );
    if (r) c.go(c.href('training.rehearsal', { rehearsalId: r.id }));
  }

  #received(c: InstContext, o: Observation, rubric: Rubric): TemplateResult {
    const t = this.t.bind(this);
    const notes = o.notes ?? [];
    if (!this.#goal) {
      // the criterion seen at the lowest level is the one offered first
      const low = [...notes].sort((a, b) => a.level - b.level)[0];
      this.#goal = low?.criterion ?? o.focus[0]?.criterion ?? '';
    }
    return html`<ul class="ia-list">
        ${notes.map(
          n =>
            html`<li class="ia-card pr-note-card" data-criterion=${n.criterion}>
              <span class="ia-row it-split"
                ><b>${n.label}</b
                >${instTip(t, rubric.criteria.find(k => k.id === n.criterion)?.summary ?? this.t('inst.tdev.t6peer.rubricTip'))}</span
              >
              <span class="ia-row">${levelBar(t, n.level, n.levelName)}<span>${n.levelName}</span></span>
              ${n.descriptor ? html`<span>${n.descriptor}</span>` : nothing}
              <p class="it-quote it-text">${n.evidence}</p>
            </li>`,
        )}
      </ul>
      ${
        o.comment
          ? html`<div class="ia-card">
              <b>${this.t('inst.tdev.obs.comment')}</b>
              <p class="it-text">${o.comment}</p>
            </div>`
          : nothing
      }
      ${muted(this.t('inst.tdev.obs.noScore'))}
      ${row(
        btn(this.t('inst.tdev.t6peer.thank'), 'star', () => void this.#message(c, o, this.t('inst.tdev.t6peer.thanksBody'), 'thank'), {
          off: !!this.busy,
          cls: 'pr-thank',
        }),
        btn(
          this.t('inst.tdev.t6peer.reply'),
          'chat',
          () => {
            this.#replying = !this.#replying;
            this.requestUpdate();
          },
          { pressed: this.#replying, cls: 'pr-reply' },
        ),
        btn(
          this.t('inst.tdev.t6peer.goal'),
          'target',
          () => {
            this.#goalOpen = !this.#goalOpen;
            this.requestUpdate();
          },
          { main: true, pressed: this.#goalOpen, cls: 'pr-goal' },
        ),
      )}
      ${this.failure('thank')}
      ${
        this.#conversation
          ? html`<p>
              <a class="pr-link" href=${'#/inst/comm/messages/' + this.#conversation}>${this.t('inst.tdev.t6peer.openConversation')}</a>
            </p>`
          : nothing
      }
      ${
        this.#replying
          ? html`<form
              class="ia-card"
              @submit=${(e: Event) => {
                e.preventDefault();
                const body = this.#reply.trim();
                if (body) void this.#message(c, o, body, 'reply');
              }}
            >
              <label class="it-field"
                >${this.t('inst.tdev.t6peer.replyTo', { name: otherName(t, o) })}
                <textarea
                  maxlength="4000"
                  required
                  .value=${this.#reply}
                  @input=${(e: Event) => {
                    this.#reply = (e.target as HTMLTextAreaElement).value;
                  }}
                ></textarea>
              </label>
              ${row(btn(this.t('inst.tdev.t6peer.send'), 'send', undefined, { main: true, off: !!this.busy }))} ${this.failure('reply')}
            </form>`
          : nothing
      }
      ${
        this.#goalOpen
          ? html`<section class="ia-card" id="pr-goal" aria-labelledby="pr-goal-h">
              <h2 id="pr-goal-h">${this.t('inst.tdev.t6peer.goal')}</h2>
              ${muted(this.t('inst.tdev.t6peer.goalWhat'))}
              <label class="it-field"
                >${this.t('inst.tdev.t6peer.criterion')}
                <select
                  @change=${(e: Event) => {
                    this.#goal = (e.target as HTMLSelectElement).value;
                  }}
                >
                  ${o.focus.map(f => html`<option value=${f.criterion} ?selected=${this.#goal === f.criterion}>${f.label}</option>`)}
                </select>
              </label>
              ${row(btn(this.t('inst.tdev.t6peer.goalGo'), 'play', () => void this.#makeGoal(c, o, rubric), { main: true, off: !!this.busy, cls: 'pr-goal-go' }))}
              ${this.failure('goal')}
            </section>`
          : nothing
      }`;
  }

  #state(c: InstContext, o: Observation): TemplateResult {
    const name = otherName(this.t.bind(this), o);
    if (o.role === 'observer')
      return html`${muted(this.t(o.status === 'declined' ? 'inst.tdev.t6peer.youDeclined' : 'inst.tdev.t6peer.youSent', { name }))}
      ${
        o.status === 'submitted'
          ? html`<ul class="ia-list">
              ${(o.notes ?? []).map(
                n =>
                  html`<li class="ia-card">
                    <b>${n.label}</b>
                    <span class="ia-row">${levelBar(this.t.bind(this), n.level, n.levelName)}<span>${n.levelName}</span></span>
                    <p class="it-quote it-text">${n.evidence}</p>
                  </li>`,
              )}
            </ul>`
          : nothing
      }`;
    if (o.status === 'declined')
      return html`${muted(this.t('inst.tdev.t6peer.theyDeclined', { name }))}
      ${row(linkBtn(this.t('inst.tdev.t6peer.askSomeone'), 'eye', c.href('training.observe-ask'), true))}`;
    return html`${muted(this.t('inst.tdev.t6peer.waiting', { name }))}
      <ul class="ia-list">
        ${o.focus.map(f => html`<li class="ia-item"><b>${f.label}</b><span class="ia-muted">${f.summary}</span></li>`)}
      </ul>`;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    return html`<section class="ia-page ia-training it-observation">
      ${this.show(
        this.#data,
        ({ o, rubric }) => {
          const t = this.t.bind(this);
          const name = otherName(t, o);
          const title =
            o.role === 'observer'
              ? this.t('inst.tdev.t6peer.observeWho', { name })
              : o.status === 'submitted'
                ? this.t('inst.tdev.t6peer.yours')
                : this.t('inst.tdev.t6peer.askedWho', { name });
          const by = o.role === 'observed' && o.status === 'submitted' ? ' · ' + this.t('inst.tdev.t6peer.byWho', { name }) : '';
          return html`<div class="ia-head">
              <h1>${title}</h1>
              ${pairPill(t, name)}
            </div>
            <p class="ia-muted">
              ${aboutText(t, this.#date, o)}${by} · ${this.t('inst.tdev.obs.kind.' + o.kind)}
              ${instTip(t, this.t('inst.tdev.t6peer.rubricTip'))}
            </p>
            ${
              o.role === 'observer' && o.status === 'requested'
                ? html`${muted(this.t('inst.tdev.t6peer.focusIs', { list: o.focus.map(f => f.label).join(' · ') }))}
                  ${this.#observerForm(c, o, rubric)}`
                : o.role === 'observed' && o.status === 'submitted'
                  ? this.#received(c, o, rubric)
                  : this.#state(c, o)
            }
            ${row(linkBtn(this.t('inst.tdev.obs.title'), 'back', c.href('training.observe')))}`;
        },
        this.t('inst.tdev.t6peer.one.title'),
      )}
    </section>`;
  }
}
