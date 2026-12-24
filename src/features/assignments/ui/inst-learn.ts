/**
 * The learner's screens of the area "assign" (docs/adr/035–041):
 *   AssignMine    #/inst/assign/mine                           my assignments, hand-ins waiting on this device, reviews to write
 *   AssignDo      #/inst/assign/mine/:assignmentId             one assignment: the hand-in (text, parts with a resumable
 *                 upload and its progress, kept in the device's outbox and sent with its key when back online), the
 *                 versions, the feedback (its grade appended to the learner's own log when their share contract allows,
 *                 ADR 041), the peer reviews received
 *   AssignReview  #/inst/assign/mine/:assignmentId/review/:reviewId   a classmate's work to review (never one's own,
 *                 anonymous by default, never a grade: ADR 040)
 */
import { html, nothing, type PropertyValues, type TemplateResult } from 'lit';
import { icon } from '../../../ui/kit/icons.ts';
import { errorText, InstLoad, personName } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import type { AssignUploadPartOutput } from '../../../contracts/generated/ops-sdk.ts';
import { consentVersion } from '../../../ui/screens/inst/consent-text.ts';
import { ASSIGN_DEVICE, HandInOutbox, newClientKey, type HandIn } from './inst-device.ts';
import { AsgScreen, localIn, maybe, ruleOf, type Choice } from './inst-kit.ts';

const outboxOf = (ctx: InstContext): HandInOutbox => new HandInOutbox(ASSIGN_DEVICE.store(), ctx.person);

/** a learner's screen that sends the waiting hand-ins when the device is back online */
class LearnerScreen extends AsgScreen {
  #online = (): void => {
    void this.flush();
  };

  override connectedCallback(): void {
    super.connectedCallback();
    this.ownerDocument.defaultView?.addEventListener('online', this.#online);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.ownerDocument.defaultView?.removeEventListener('online', this.#online);
  }

  /** sends what waits; reloads when something went */
  async flush(): Promise<void> {
    const c = this.ctx;
    if (!c) return;
    const sent = await outboxOf(c).flush(c.ops, c.tenant.id);
    if (sent) {
      c.toast(this.t('inst.assign.outbox.sent', { n: sent }));
      this.reload();
    }
    this.requestUpdate();
  }

  protected reload(): void {
    this.requestUpdate();
  }
}

export class AssignMine extends LearnerScreen {
  #data = new InstLoad(this, async ctx => {
    if (ASSIGN_DEVICE.online()) await outboxOf(ctx).flush(ctx.ops, ctx.tenant.id);
    const [due, pending] = await Promise.all([
      ctx.ops.assignGetDueFor({ tenantId: ctx.tenant.id, includeClosed: true }),
      ctx.ops.reportGetPendingWork({ tenantId: ctx.tenant.id }).catch(() => null),
    ]);
    return { list: due.assignments, reviews: pending?.own.reviews ?? [] };
  });

  protected override reload(): void {
    void this.#data.reload();
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const waiting = outboxOf(c)
      .list()
      .filter(h => h.tenantId === c.tenant.id);
    return html`<section class="ia-page ia-asg">
      <h1>${this.t('inst.assign.mine.title')}</h1>
      ${
        waiting.length
          ? html`<div class="ia-card" role="status">
              <p><b>${this.t('inst.assign.outbox.waiting', { n: waiting.length })}</b></p>
              <p class="ia-muted">${this.i18n.format.list(waiting.map(h => h.title))}</p>
              <div class="ia-actions">
                ${this.btn('flush', this.t('inst.assign.outbox.send'), () => void this.flush(), { icon: 'send' })}
              </div>
            </div>`
          : nothing
      }
      ${this.#data.render(
        this.i18n,
        d =>
          html`${
            d.reviews.length
              ? html`<h2>${this.t('inst.assign.peer.toWrite')}</h2>
                  <ul class="ia-list">
                    ${d.reviews.map(
                      r =>
                        html`<li>
                          <a class="ia-item" href=${c.href('assign.review', { assignmentId: r.assignmentId, reviewId: r.reviewId })}
                            ><b>${r.title}</b><span class="ia-muted">${this.t('inst.assign.peer.write')}</span></a
                          >
                        </li>`,
                    )}
                  </ul>`
              : nothing
          }
          ${
            d.list.length
              ? html`<ul class="ia-list">
                  ${[...d.list]
                    .sort((a, b) => a.dueAt.localeCompare(b.dueAt))
                    .map(
                      a =>
                        html`<li>
                          <a class="ia-item" href=${c.href('assign.do', { assignmentId: a.id })}
                            ><b>${a.title}</b
                            ><span class="ia-row"
                              >${this.pills(a)}<span class="ia-muted"
                                >${this.t('inst.assign.due', { when: this.when(a.dueAt) })}</span
                              ></span
                            ></a
                          >
                        </li>`,
                    )}
                </ul>`
              : html`<p class="ia-muted ia-state">${this.t('inst.assign.mine.empty')}</p>`
          }`,
      )}
    </section>`;
  }
}

interface Sending {
  readonly file: Blob;
  readonly name: string;
  readonly size: number;
  sent: number;
  state: 'sending' | 'done' | 'failed';
  /** held or refused for want of the media consent (no_consent): sent again once it is given */
  consent?: boolean;
  up?: AssignUploadPartOutput;
}

const kindOf = (mime: string): 'photo' | 'audio' | 'file' =>
  mime.startsWith('image/') ? 'photo' : mime.startsWith('audio/') ? 'audio' : 'file';
/** a photo, a recording or a video: what the consent purpose `media` covers (the server's rule) */
const isMedia = (mime: string): boolean => /^(image|audio|video)\//i.test(mime);
/** the version of the `media` text the card shows, the one My data and the consents page record too (consent-text.ts) */
const MEDIA_TEXT = consentVersion('media');

export class AssignDo extends LearnerScreen {
  #text: string | null = null;
  #files: Sending[] = [];
  #data = new InstLoad(this, async ctx => {
    const q = { tenantId: ctx.tenant.id, assignmentId: ctx.params['assignmentId'] ?? '' };
    if (ASSIGN_DEVICE.online()) await outboxOf(ctx).flush(ctx.ops, ctx.tenant.id);
    const [due, sub, rubric, fb, peer] = await Promise.all([
      ctx.ops.assignGetDueFor({ tenantId: q.tenantId, includeClosed: true }),
      maybe(ctx.ops.assignGetSubmission(q)),
      maybe(ctx.ops.assignGetRubric(q)),
      maybe(ctx.ops.assignGetFeedback(q)),
      maybe(ctx.ops.assignGetPeerFeedback(q)),
    ]);
    await ctx.people.load(peer?.received.map(r => r.reviewerId) ?? []);
    const a = due.assignments.find(x => x.id === q.assignmentId);
    if (!a) throw Object.assign(new Error('not found'), { code: 'state.not_found', params: { entity: 'assignment' } });
    // the grade in the learner's own log (only when the server sends it: their share contract allows it, ADR 041)
    if (fb?.logEvent) {
      const day = fb.grade ? localIn(Date.parse(fb.grade.gradedAt)).slice(0, 10) : undefined;
      void ASSIGN_DEVICE.log({ ...fb.logEvent, ...(day ? { day } : {}) }).catch(() => false);
    }
    return { a, sub, rubric, fb, peer };
  });

  protected override willUpdate(ch: PropertyValues): void {
    if (ch.has('ctx')) {
      this.fresh();
      this.#text = null;
      this.#files = [];
    }
  }

  protected override reload(): void {
    void this.#data.reload();
  }

  async #send(f: Sending): Promise<void> {
    const c = this.ctx;
    if (!c) return;
    f.state = 'sending';
    this.requestUpdate();
    try {
      const mime = (f.file.type || 'application/octet-stream').toLowerCase();
      f.up ??= await c.ops.assignUploadPart(
        {
          tenantId: c.tenant.id,
          assignmentId: c.params['assignmentId'] ?? '',
          kind: kindOf(mime),
          name: f.name.slice(0, 200),
          mime,
          size: f.size,
        },
        { idempotencyKey: crypto.randomUUID() },
      );
      await ASSIGN_DEVICE.upload(f.file, f.up.upload, f.up.part.id, sent => {
        f.sent = sent;
        this.requestUpdate();
      });
      f.state = 'done';
    } catch (e) {
      f.state = 'failed';
      if (ruleOf(e) === 'no_consent') {
        f.consent = true;
        this.#media = { kind: 'ask', then: f };
      } else this.fail('file', errorText(this.i18n, e));
    }
    this.requestUpdate();
  }

  /**
   * photos, recordings and videos need the learner's consent to `media` first (the server refuses them without it,
   * input.constraint no_consent, S2-02): asked here before the first one is sent, once
   */
  #media: { readonly kind: 'ask'; readonly then: Sending | null } | null = null;

  #who(id: string): string {
    return this.ctx ? personName(this.ctx, this.t.bind(this), id) : '';
  }

  async #mediaAllowed(c: InstContext): Promise<boolean> {
    try {
      const mine = await c.ops.iamGetConsents({ tenantId: c.tenant.id, learnerId: c.person });
      return mine.inForce.some(x => x.purpose === 'media' && x.status === 'given');
    } catch {
      return true; // unknown: the server decides, and its refusal asks
    }
  }

  async #giveMedia(): Promise<void> {
    const c = this.ctx,
      ask = this.#media;
    if (!c || !ask) return;
    const input = { tenantId: c.tenant.id, learnerId: c.person, purpose: 'media' as const, textVersion: MEDIA_TEXT };
    const ok = await this.act('media', key => c.ops.iamRecordConsent(input, { idempotencyKey: key }), undefined, input);
    if (!ok) return;
    this.#media = null;
    // only what waited for the consent: a file that failed for another reason (too large) would fail again
    const waiting = this.#files.filter(f => (f.state === 'failed' && f.consent) || f === ask.then);
    for (const f of waiting) {
      f.consent = false;
      f.state = 'sending';
      void this.#send(f);
    }
    this.requestUpdate();
  }

  async #add(e: Event): Promise<void> {
    const input = e.target as HTMLInputElement;
    const c = this.ctx;
    const files = [...(input.files ?? [])];
    input.value = '';
    if (!c || !files.length) return;
    const media = files.some(f => isMedia(f.type));
    const allowed = !media || (await this.#mediaAllowed(c));
    for (const file of files) {
      const f: Sending = { file, name: file.name, size: file.size, sent: 0, state: 'sending' };
      this.#files.push(f);
      if (allowed || !isMedia(file.type)) void this.#send(f);
      else {
        f.state = 'failed';
        f.consent = true;
      }
    }
    if (!allowed) this.#media = { kind: 'ask', then: null };
    this.requestUpdate();
  }

  #mediaCard(): TemplateResult | typeof nothing {
    if (!this.#media) return nothing;
    return html`<div class="ia-card asg-media" role="group" aria-labelledby="asg-media-h">
      <span class="ia-row"
        ><b id="asg-media-h">${this.t('inst.assign.media.ask')}</b
        ><noema-tip topic=${this.t('inst.assign.media.ask')}>${this.t('inst.assign.media.tip')}</noema-tip></span
      >
      <p class="asg-media-text">${this.t('inst.assign.media.text')}</p>
      ${this.errOf('media')}
      <div class="ia-actions">
        ${this.btn('media', this.t('inst.assign.media.give'), () => void this.#giveMedia(), { icon: 'check', main: true })}
        ${this.btn('', this.t('inst.assign.media.not'), () => {
          this.#media = null;
          this.#files = this.#files.filter(f => !(f.state === 'failed' && f.consent));
          this.requestUpdate();
        })}
      </div>
    </div>`;
  }

  async #handIn(title: string, uploaded: readonly string[]): Promise<void> {
    const c = this.ctx;
    if (!c || this.busy) return;
    const box = outboxOf(c);
    const h: HandIn = {
      tenantId: c.tenant.id,
      assignmentId: c.params['assignmentId'] ?? '',
      title,
      clientKey: newClientKey(),
      deviceAt: new Date().toISOString(),
      text: this.#text ?? '',
      partIds: [...uploaded, ...this.#files.flatMap(f => (f.state === 'done' && f.up ? [f.up.part.id] : []))],
    };
    box.put(h); // kept first: a hand-in is never lost, even when the page closes on the way
    await this.#deliver(box, h);
  }

  async #deliver(box: HandInOutbox, h: HandIn): Promise<void> {
    const c = this.ctx;
    if (!c) return;
    this.hold('hand');
    const r = ASSIGN_DEVICE.online() ? await box.send(c.ops, h) : 'waiting';
    this.hold('');
    if (r === 'sent') {
      c.toast(this.t('inst.assign.hand.done'));
      this.#files = [];
      void this.#data.reload();
    } else if (r === 'waiting') c.toast(this.t('inst.assign.outbox.kept'));
    this.requestUpdate();
  }

  #handInCard(
    title: string,
    sub: {
      status: string;
      text: string;
      parts: readonly { id: string; status: string; name: string; size: number; kind: string }[];
    } | null,
    closed: boolean,
  ): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const box = outboxOf(c);
    const waiting = box.of(c.params['assignmentId'] ?? '');
    if (waiting)
      return html`<div class="ia-card" role="status">
        <h2>${this.t('inst.assign.hand.title')}</h2>
        ${
          waiting.refused
            ? html`<p class="ia-err" role="alert">${errorText(this.i18n, { code: waiting.refused })}</p>
                <div class="ia-actions">
                  ${this.btn(
                    '',
                    this.t('inst.assign.outbox.discard'),
                    () => {
                      box.drop(waiting.clientKey);
                      this.requestUpdate();
                    },
                    { icon: 'trash' },
                  )}
                </div>`
            : html`<p>${this.t('inst.assign.outbox.this')}</p>
                <p class="ia-muted">${this.t('inst.assign.outbox.at', { when: this.when(waiting.deviceAt) })}</p>
                <div class="ia-actions">
                  ${this.btn('hand', this.t('inst.assign.outbox.send'), () => void this.#deliver(box, waiting), { icon: 'send', main: true })}
                </div>`
        }
      </div>`;
    if (closed) return html`<p class="ia-muted">${this.t('inst.assign.hand.closed')}</p>`;
    this.#text ??= sub?.text ?? '';
    const uploaded = (sub?.parts ?? []).filter(p => p.status === 'uploaded');
    const sending = this.#files.some(f => f.state === 'sending');
    return html`<div class="ia-card">
      <h2>${this.t('inst.assign.hand.title')}</h2>
      ${this.field(
        'asg-text',
        this.t('inst.assign.hand.text'),
        html`<textarea
          id="asg-text"
          maxlength="100000"
          .value=${this.#text}
          @input=${(e: Event) => (this.#text = (e.target as HTMLTextAreaElement).value)}
        ></textarea>`,
      )}
      ${this.parts(uploaded)}
      <ul class="ia-list">
        ${this.#files.map(
          f =>
            html`<li class="asg-f">
              <span class="ia-row"
                >${icon(f.state === 'done' ? 'done' : f.state === 'failed' ? 'alert' : 'upload')}<span>${f.name}</span></span
              >
              <progress max=${f.size} .value=${f.sent} aria-label=${this.t('inst.assign.hand.progress', { name: f.name })}></progress>
              ${
                f.state === 'failed'
                  ? html`<div class="ia-actions">
                      ${this.btn('', this.t('inst.assign.hand.resume'), () => void this.#send(f), { icon: 'regenerate' })}
                    </div>`
                  : nothing
              }
            </li>`,
        )}
      </ul>
      ${this.errOf('file')} ${this.#mediaCard()}
      <div class="ia-actions">
        <input
          id="asg-file"
          class="asg-hide"
          type="file"
          multiple
          @change=${(e: Event) => {
            void this.#add(e);
          }}
        />
        <label class="ia-btn" for="asg-file">${icon('attach')}<span>${this.t('inst.assign.hand.add')}</span></label>
        ${this.btn(
          'hand',
          this.t('inst.assign.hand.send'),
          () =>
            void this.#handIn(
              title,
              uploaded.map(p => p.id),
            ),
          { icon: 'send', main: true, off: sending },
        )}
      </div>
      <p class="ia-muted">${this.t('inst.assign.hand.tip')}</p>
      <p class="ia-row ia-muted">
        ${this.t('inst.assign.media.exif')}
        <noema-tip topic=${this.t('inst.assign.media.exif')}>${this.t('inst.assign.media.exifTip')}</noema-tip>
      </p>
    </div>`;
  }

  override render(): TemplateResult {
    if (!this.ctx) return html``;
    return html`<section class="ia-page ia-asg">
      ${this.#data.render(this.i18n, ({ a, sub, fb, peer }) => {
        const handed = sub?.status === 'submitted';
        const again = !handed && sub?.versions.length ? sub.versions[sub.versions.length - 1] : undefined;
        const g = fb?.grade;
        return html`<div class="ia-head">
            <h1>${a.title}</h1>
            <span class="ia-row">${this.pills(a)}</span>
          </div>
          <div class="ia-card">
            <p>${this.t('inst.assign.due', { when: this.when(a.dueAt) })}</p>
            ${a.points ? html`<p class="ia-muted">${this.t('inst.assign.points', { n: a.points })}</p>` : nothing}
            <p class="ia-muted">${this.policy(a.latePolicy)}</p>
            ${a.instructions ? html`<p class="asg-quote">${a.instructions}</p>` : nothing}
          </div>
          ${
            again
              ? html`<div class="ia-card" role="note">
                  <p><b>${this.t('inst.assign.again.asked')}</b></p>
                  ${again.reason ? html`<p class="asg-quote">${again.reason}</p>` : nothing}
                </div>`
              : nothing
          }
          ${
            handed
              ? html`<div class="ia-card">
                  <div class="ia-row">
                    <span class="ia-pill asg-submitted">${this.t('inst.assign.state.submitted')}</span>${
                      sub.late ? html`<span class="ia-pill asg-late">${this.t('inst.assign.late.pill')}</span>` : nothing
                    }
                  </div>
                  ${sub.submittedAt ? html`<p class="ia-muted">${this.t('inst.assign.handedAt', { when: this.when(sub.submittedAt) })}</p>` : nothing}
                  ${sub.text ? html`<pre class="asg-work">${sub.text}</pre>` : nothing}${this.parts(sub.parts)}
                </div>`
              : this.#handInCard(a.title, sub, a.phase === 'closed')
          }
          ${
            g
              ? html`<div class="ia-card">
                  <h2>${this.t('inst.assign.feedback.title')}</h2>
                  <p class="ia-pill asg-graded">
                    ${this.t('inst.assign.grade.final', { n: g.scaled ?? g.final, max: g.outOf ?? g.maxPoints })}
                  </p>
                  ${g.penalty ? html`<p class="ia-muted">${this.t('inst.assign.grade.penalty', { n: g.penalty })}</p>` : nothing}
                  ${this.shown(g.choices, g.comment)}
                </div>`
              : nothing
          }
          ${
            fb?.comments.length && sub
              ? html`<div class="ia-card">
                  <h2>${this.t('inst.assign.comments.title')}</h2>
                  <ul class="ia-list">
                    ${fb.comments.map(m => {
                      const text = m.version === sub.version ? sub.text : (sub.versions.find(v => v.version === m.version)?.text ?? '');
                      return html`<li>
                        ${m.anchor.kind === 'text' && m.anchor.end ? html`<mark>${text.slice(m.anchor.start ?? 0, m.anchor.end)}</mark> ` : nothing}<span
                          >${m.body}</span
                        >
                      </li>`;
                    })}
                  </ul>
                </div>`
              : nothing
          }
          ${
            peer && (peer.received.length || peer.toReview.length)
              ? html`<div class="ia-card">
                  <div class="ia-head">
                    <h2>${this.t('inst.assign.peer.received')}</h2>
                    <noema-tip topic=${this.t('inst.assign.peer.received')}>${this.t('inst.assign.peer.never')}</noema-tip>
                  </div>
                  ${peer.received.length ? nothing : html`<p class="ia-muted">${this.t('inst.assign.peer.noneYet')}</p>`}
                  ${peer.received.map(
                    r =>
                      html`<div class="asg-quote">
                        <p><b>${r.anonymous || !r.reviewerId ? this.t('inst.assign.peer.classmate') : this.#who(r.reviewerId)}</b></p>
                        ${this.shown(r.choices, r.comment)}
                      </div>`,
                  )}
                  ${peer.toReview.map(
                    r =>
                      html`<a class="ia-item" href=${this.ctx?.href('assign.review', { assignmentId: a.id, reviewId: r.id }) ?? ''}
                        ><b>${this.t('inst.assign.peer.write')}</b
                        ><span class="ia-muted">${this.t('inst.assign.peer.' + r.status)}</span></a
                      >`,
                  )}
                </div>`
              : nothing
          }
          ${sub ? this.versions(sub.versions) : nothing}`;
      })}
    </section>`;
  }
}

export class AssignReview extends AsgScreen {
  #chosen = new Map<string, Choice>();
  #comment = '';
  #data = new InstLoad(this, async ctx => {
    const q = { tenantId: ctx.tenant.id, assignmentId: ctx.params['assignmentId'] ?? '' };
    const [peer, rubric] = await Promise.all([ctx.ops.assignGetPeerFeedback(q), maybe(ctx.ops.assignGetRubric(q))]);
    const review = peer.toReview.find(r => r.id === ctx.params['reviewId']);
    if (!review) throw Object.assign(new Error('not found'), { code: 'state.not_found', params: { entity: 'review' } });
    return { review, rubric };
  });

  protected override willUpdate(ch: PropertyValues): void {
    if (ch.has('ctx')) {
      this.fresh();
      this.#chosen = new Map();
      this.#comment = '';
    }
  }

  async #submit(): Promise<void> {
    const c = this.ctx;
    if (!c) return;
    const choices = [...this.#chosen.values()].filter(x => x.level);
    const r = await this.act(
      'review',
      key =>
        c.ops.assignSubmitPeerReview(
          {
            tenantId: c.tenant.id,
            assignmentId: c.params['assignmentId'] ?? '',
            reviewId: c.params['reviewId'] ?? '',
            ...(choices.length ? { choices } : {}),
            ...(this.#comment.trim() ? { comment: this.#comment.trim() } : {}),
          },
          { idempotencyKey: key },
        ),
      'inst.assign.peer.sent',
      { choices, comment: this.#comment },
    );
    if (r) void this.#data.reload();
  }

  override render(): TemplateResult {
    if (!this.ctx) return html``;
    return html`<section class="ia-page ia-asg">
      <h1>${this.t('inst.assign.peer.reviewTitle')}</h1>
      <p class="ia-muted">${this.t('inst.assign.peer.lead')}</p>
      ${this.#data.render(this.i18n, ({ review, rubric }) => {
        const w = review.work;
        if (review.status === 'submitted')
          return html`<div class="ia-card">
            <p class="ia-pill asg-submitted">${this.t('inst.assign.peer.submitted')}</p>
            ${this.shown(review.choices, review.comment)}
          </div>`;
        const ready = rubric ? rubric.criteria.every(k => this.#chosen.get(k.id)?.level) : !!this.#comment.trim();
        return html`<div class="ia-card">
            <h2>${this.t('inst.assign.peer.work')}</h2>
            ${w?.text ? html`<pre class="asg-work">${w.text}</pre>` : nothing}${w ? this.parts(w.parts) : nothing}
          </div>
          <div class="ia-card">
            ${
              rubric
                ? this.pick('asg-p', rubric, this.#chosen, () => {
                    this.requestUpdate();
                  })
                : nothing
            }
            ${this.field(
              'asg-pc',
              this.t(rubric ? 'inst.assign.peer.comment' : 'inst.assign.peer.commentNeeded'),
              html`<textarea
                id="asg-pc"
                maxlength="4000"
                .value=${this.#comment}
                @input=${(e: Event) => {
                  this.#comment = (e.target as HTMLTextAreaElement).value;
                  this.requestUpdate();
                }}
              ></textarea>`,
            )}
            <div class="ia-actions">
              ${this.btn('review', this.t('inst.assign.peer.send'), () => void this.#submit(), { icon: 'send', main: true, off: !ready })}
            </div>
            ${this.errOf('review')}
          </div>`;
      })}
    </section>`;
  }
}
