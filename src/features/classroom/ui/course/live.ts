/**
 * #/inst/class/<classId>/live — a live lesson (docs/adr/081; the owner's choice A: question and answer bars — A, B and C
 * all built, each in its place):
 *
 *   the teacher's control (A)   the question on the board with bars filling as answers come, Show answers to the class,
 *                               Next question (the composer: one option of 2–8, a number, a short text), End; a toggle to
 *                               the learner grid (B: answered, thinking, not joined — no answer shown) and a link to the
 *                               projector's board
 *   the start (C)               before a session: the join code comes with Start, and the video link for learners at home
 *                               (an outside meeting app; the app records nothing)
 *   the learner's view          Join, the question, their answer (changeable until it closes), the counts and the right
 *                               answer once revealed; the meeting link for those at home
 *
 * #/inst/class/<classId>/live/board — the projector's board: the join code and its QR, the question, how many answered,
 * the bars once revealed; no names. Every device polls the one shared state with its version (class.get_live_board
 * `since`, `pollMs`): no socket per device.
 */
import { backoff, Poller, retryAfterOf } from './poller.ts';
import { html, nothing, svg, type TemplateResult } from 'lit';
import { styleMap } from 'lit/directives/style-map.js';
import type {
  ClassGetJoinInfoOutput,
  ClassGetLiveBoardOutput,
  ClassListVideoLinksOutput,
} from '../../../../contracts/generated/ops-sdk.ts';
import { icon } from '../../../../ui/kit/icons.ts';
import { InstLoad, instTip, personName } from '../../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../../ui/screens/inst/registry.ts';
import { btn, field, muted, row } from '../inst-base.ts';
import { chip, CourseScreen, pill } from './base.ts';
import { barsOf } from './model.ts';
import { qrModules, qrPath } from './qr.ts';

type Board = ClassGetLiveBoardOutput;

/** a QR of a text, as an image with its words for screen readers */
export const qrImage = (text: string, label: string): TemplateResult => {
  const m = qrModules(text);
  const n = m.length + 8;
  return html`<svg class="co-qr-img" viewBox="0 0 ${n} ${n}" role="img" aria-label=${label} shape-rendering="crispEdges">
    ${svg`<rect width=${n} height=${n} fill="#fff"></rect><path d=${qrPath(m)} fill="#000"></path>`}
  </svg>`;
};

/** the app's own address of a screen, for a QR another device opens */
export const appLink = (hash: string): string => location.origin + location.pathname + hash;

/** The live state of a session, read again as often as the server says (its version unchanged: nothing to draw). */
class LiveScreen extends CourseScreen {
  protected board: Board | null = null;
  protected boardError: unknown = null;
  #session = '';
  #failures = 0;
  /** one loop, paused while hidden, slower after failures (S3-07) */
  #poller = new Poller(() => this.#turn(), {
    set: (fn, ms) => setTimeout(fn, ms),
    clear: h => {
      clearTimeout(h as ReturnType<typeof setTimeout>);
    },
  });
  #shown = (): void => {
    this.#poller.visible(this.ownerDocument.visibilityState !== 'hidden');
  };

  protected follow(sessionId: string): void {
    if (this.#session === sessionId) return;
    this.#session = sessionId;
    this.board = null;
    this.#failures = 0;
    this.#poller.start();
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.ownerDocument.addEventListener('visibilitychange', this.#shown);
  }

  /** one read of the board → the wait before the next (0: the lesson ended or the screen left) */
  async #turn(): Promise<number> {
    const c = this.ctx,
      id = this.#session;
    if (!c || !id || !this.isConnected) return 0;
    try {
      const b = await c.ops.classGetLiveBoard({
        tenantId: c.tenant.id,
        sessionId: id,
        ...(this.board ? { since: this.board.version } : {}),
      });
      if (id !== this.#session) return 0;
      if (!b.unchanged) this.board = b;
      this.boardError = null;
      this.#failures = 0;
      this.requestUpdate();
      return b.status === 'ended' ? 0 : (b.pollMs ?? 3000);
    } catch (e) {
      this.boardError = e;
      this.#failures++;
      this.requestUpdate();
      return backoff(this.#failures, retryAfterOf(e));
    }
  }

  /** a change made: the board read now (not at the next turn), never by a second loop */
  protected seen(b: Board | null): void {
    if (b && !b.unchanged) this.board = b;
    this.#poller.now();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.ownerDocument.removeEventListener('visibilitychange', this.#shown);
    this.#poller.stop();
    this.#session = '';
  }

  protected bars(b: Board): TemplateResult {
    return html`${barsOf(b).map(
      x =>
        html`<div class="co-bar" ?data-right=${x.right === true}>
          <span class="co-split"
            ><span>${x.right ? html`<span class="ia-ico co-ok-ico" aria-hidden="true">${icon('check')}</span> ` : nothing}${x.label}</span
            ><span>${this.i18n.format.number(x.count)} · ${this.i18n.format.number(x.pct)} %</span></span
          >
          <div class="co-track" aria-hidden="true"><div class="co-fill" style=${styleMap({ width: `${String(x.pct)}%` })}></div></div>
        </div>`,
    )}`;
  }

  protected video(info: ClassGetJoinInfoOutput): TemplateResult | typeof nothing {
    const v = info.video;
    return v && /^https:\/\//i.test(v.url)
      ? html`<a class="ia-btn" href=${v.url} target="_blank" rel="noopener noreferrer"
          >${icon('link')}<span>${this.t('inst.course.live.video', { app: this.t('inst.class.video.provider.' + v.provider) })}</span></a
        >`
      : nothing;
  }
}

export class CourseLive extends LiveScreen {
  #data = new InstLoad(
    this,
    async ctx => {
      const q = { tenantId: ctx.tenant.id, classId: this.classId };
      const [space, info] = await Promise.all([ctx.ops.classGetSpace(q), ctx.ops.classGetJoinInfo(q)]);
      const runs = space.space.teacher || ctx.can('owner', 'admin');
      const links: ClassListVideoLinksOutput['links'] = runs
        ? (await ctx.ops.classListVideoLinks(q).catch(() => ({ links: [] }))).links
        : [];
      const learners = space.members.filter(m => m.role === 'learner').map(m => m.personId);
      if (runs) await ctx.people.load(learners);
      if (info.live && info.sessionId && (runs || info.joined)) this.follow(info.sessionId);
      return { space: space.space, info, runs, links, learners };
    },
    { sameOnView: true },
  );
  get #view(): string {
    return this.viewNow(['bars', 'grid']);
  }
  #kind: 'choice' | 'number' | 'text' = 'choice';
  #asking = false;

  async #start(e: Event): Promise<void> {
    e.preventDefault();
    const c = this.ctx,
      f = e.target as HTMLFormElement;
    if (!c) return;
    const t = c.tenant.id;
    const chosen = CourseScreen.field(f, 'videoLinkId'),
      url = CourseScreen.field(f, 'url');
    const done = await this.cmd('start', [chosen, url], async k => {
      let videoLinkId = chosen;
      if (!videoLinkId && url)
        videoLinkId = (await c.ops.classAttachVideoLink({ tenantId: t, classId: this.classId, url }, { idempotencyKey: k + '-v' })).id;
      return c.ops.classStartLive({ tenantId: t, classId: this.classId, ...(videoLinkId ? { videoLinkId } : {}) }, { idempotencyKey: k });
    });
    if (done) {
      c.toast(this.t('inst.course.live.started', { code: done.joinCode ?? '' }));
      void this.#data.reload();
    }
  }

  async #ask(e: Event, sessionId: string): Promise<void> {
    e.preventDefault();
    const c = this.ctx,
      f = e.target as HTMLFormElement;
    if (!c) return;
    const kind = this.#kind;
    const prompt = CourseScreen.field(f, 'prompt');
    const options = CourseScreen.field(f, 'options')
      .split('\n')
      .map(x => x.trim())
      .filter(Boolean);
    const right = CourseScreen.field(f, 'correct');
    const tol = CourseScreen.field(f, 'tolerance');
    const input = {
      tenantId: c.tenant.id,
      sessionId,
      kind,
      prompt,
      ...(kind === 'choice' ? { options } : {}),
      ...(right !== '' && kind !== 'text' ? { correct: kind === 'choice' ? Number(right) - 1 : Number(right) } : {}),
      ...(kind === 'number' && tol !== '' ? { tolerance: Number(tol) } : {}),
    };
    const b = await this.cmd('ask', input, k => c.ops.classPushQuestion(input, { idempotencyKey: k }));
    if (b) {
      this.#asking = false;
      c.toast(this.t('inst.course.live.sent', { n: b.devices ?? 0 }));
      this.seen(b);
    }
  }

  async #step(what: 'reveal' | 'close' | 'end', b: Board): Promise<void> {
    const c = this.ctx;
    if (!c) return;
    const t = c.tenant.id,
      q = b.question;
    const r = await this.cmd(what, [b.sessionId, q?.id], k =>
      what === 'end'
        ? c.ops.classEndLive({ tenantId: t, sessionId: b.sessionId }, { idempotencyKey: k })
        : c.ops.classCloseQuestion(
            { tenantId: t, sessionId: b.sessionId, questionId: q?.id ?? '', state: what === 'reveal' ? 'revealed' : 'closed' },
            { idempotencyKey: k },
          ),
    );
    if (r) {
      if (what === 'end') c.toast(this.t('inst.course.live.ended'));
      this.seen(r);
    }
  }

  async #join(sessionId: string): Promise<void> {
    const c = this.ctx;
    if (!c) return;
    const r = await this.cmd('join', sessionId, k => c.ops.classJoinLive({ tenantId: c.tenant.id, sessionId }, { idempotencyKey: k }));
    if (r) {
      this.follow(sessionId);
      this.seen(r);
    }
  }

  async #answer(e: Event, b: Board, value?: string): Promise<void> {
    e.preventDefault();
    const c = this.ctx,
      q = b.question;
    if (!c || !q) return;
    const answer = value ?? CourseScreen.field(e.target as HTMLFormElement, 'answer');
    if (!answer) return;
    const input = { tenantId: c.tenant.id, sessionId: b.sessionId, questionId: q.id, answer };
    const r = await this.cmd('answer', input, k => c.ops.classSubmitLiveAnswer(input, { idempotencyKey: k }));
    if (r) {
      c.toast(this.t('inst.course.live.answered'));
      this.seen(r);
    }
  }

  #composer(sessionId: string): TemplateResult {
    const k = this.#kind;
    return html`<form class="ia-card" @submit=${(e: Event) => void this.#ask(e, sessionId)}>
      ${field(
        this.t('inst.course.live.kindLabel'),
        html`<select
          @change=${(e: Event) => {
            this.#kind = (e.target as HTMLSelectElement).value as typeof k;
            this.requestUpdate();
          }}
        >
          ${(['choice', 'number', 'text'] as const).map(x => html`<option value=${x} ?selected=${x === k}>${this.t('inst.course.live.kind.' + x)}</option>`)}
        </select>`,
      )}
      ${field(this.t('inst.course.live.prompt'), html`<textarea name="prompt" required maxlength="500" rows="2"></textarea>`)}
      ${k === 'choice' ? field(this.t('inst.course.live.options'), html`<textarea name="options" required rows="4"></textarea>`) : nothing}
      ${
        k === 'choice'
          ? field(this.t('inst.course.live.rightOption'), html`<input type="number" name="correct" min="1" max="8" inputmode="numeric" />`)
          : k === 'number'
            ? html`<div class="ic-two">
                ${field(this.t('inst.course.live.rightNumber'), html`<input type="number" name="correct" step="any" />`)}
                ${field(this.t('inst.course.live.tolerance'), html`<input type="number" name="tolerance" step="any" min="0" />`)}
              </div>`
            : nothing
      }
      ${this.failure('ask')} ${row(btn(this.t('inst.course.live.send'), 'send', undefined, { main: true, off: !!this.busy }))}
    </form>`;
  }

  #grid(c: InstContext, b: Board, learners: readonly string[]): TemplateResult {
    const answered = new Set((b.answers ?? []).map(a => a.learnerId));
    const out = new Set(b.notJoined ?? []);
    return html`<div class="co-tiles">
      ${learners.map(l => {
        const st = answered.has(l) ? 'answered' : out.has(l) ? 'away' : 'thinking';
        return html`<div class="co-tile" data-state=${st}>
          <b>${personName(c, this.t.bind(this), l)}</b><span class="ia-muted">${this.t('inst.course.live.state.' + st)}</span>
        </div>`;
      })}
    </div>`;
  }

  #control(c: InstContext, b: Board, learners: readonly string[], title: string): TemplateResult {
    const q = b.question;
    const off = !!this.busy;
    if (b.status === 'ended')
      return html`<h1>${this.t('inst.course.live.of', { title })}</h1>
        <p role="status">${this.t('inst.course.live.over', { n: b.questions ?? 0 })}</p>
        ${row(btn(this.t('inst.course.live.again'), 'play', () => void this.#data.reload()))}`;
    return html`<div class="ia-head">
        <h1>${this.t('inst.course.live.of', { title })}</h1>
        ${pill(this.t('inst.course.live.joined', { n: b.devices ?? 0, of: learners.length }), 'ok')}
      </div>
      <p class="ia-row">
        ${this.t('inst.course.live.code')} <b class="ic-code">${b.joinCode ?? ''}</b>
        ${chip(this.t('inst.course.board.open'), 'eye', c.href('course.board', { classId: this.classId }))}
      </p>
      ${this.seg(
        this.t('inst.course.live.views'),
        [
          ['bars', this.t('inst.course.live.view.bars')],
          ['grid', this.t('inst.course.live.view.grid')],
        ],
        this.#view,
      )}
      ${
        q
          ? html`<div class="ia-card co-question" data-state=${q.state}>
              <span class="co-split"
                ><b>${q.prompt}</b>${pill(this.t('inst.course.live.q.' + q.state), q.state === 'open' ? 'ok' : 'plain')}</span
              >
              ${muted(this.t('inst.course.live.answeredN', { n: b.answered ?? 0, of: b.devices ?? 0 }))}
              ${this.#view === 'grid' ? this.#grid(c, b, learners) : this.bars(b)}
            </div>`
          : muted(this.t('inst.course.live.noQuestion'))
      }
      ${this.failure('reveal')} ${this.failure('close')} ${this.failure('end')}
      ${row(
        q && q.state !== 'revealed' ? btn(this.t('inst.course.live.reveal'), 'eye', () => void this.#step('reveal', b), { off }) : nothing,
        q?.state === 'open' ? btn(this.t('inst.course.live.close'), 'stop', () => void this.#step('close', b), { off }) : nothing,
        btn(
          this.t(q ? 'inst.course.live.next' : 'inst.course.live.first'),
          'forward',
          () => {
            this.#asking = !this.#asking;
            this.requestUpdate();
          },
          { main: true },
        ),
        btn(this.t('inst.course.live.end'), 'close', () => void this.#step('end', b), { off }),
      )}
      ${this.#asking ? this.#composer(b.sessionId) : nothing}`;
  }

  #startScreen(d: { space: { title: string }; links: ClassListVideoLinksOutput['links'] }): TemplateResult {
    const standing = d.links.filter(l => l.status === 'active');
    return html`<h1>${this.t('inst.course.live.start')}</h1>
      <form class="ia-card" @submit=${(e: Event) => void this.#start(e)}>
        <p class="ia-row">
          ${this.t('inst.course.live.startLead', { title: d.space.title })}
          ${instTip(this.t.bind(this), this.t('inst.course.live.startTip'))}
        </p>
        ${
          standing.length
            ? field(
                this.t('inst.course.live.videoLink'),
                html`<select name="videoLinkId">
                  <option value="">${this.t('inst.course.live.noVideo')}</option>
                  ${standing.map(l => html`<option value=${l.id}>${l.title ?? this.t('inst.class.video.provider.' + l.provider)}</option>`)}
                </select>`,
              )
            : nothing
        }
        ${field(this.t('inst.course.live.videoNew'), html`<input type="url" name="url" placeholder="https://" maxlength="2000" autocomplete="off" />`)}
        ${muted(this.t('inst.course.live.videoHint'))} ${this.failure('start')}
        ${row(btn(this.t('inst.course.live.startDo'), 'play', undefined, { main: true, off: !!this.busy }))}
      </form>`;
  }

  #learner(info: ClassGetJoinInfoOutput, title: string): TemplateResult {
    const b = this.board;
    if (!info.live || !info.sessionId)
      return html`<h1>${this.t('inst.course.live.of', { title })}</h1>
        ${muted(this.t('inst.course.live.notLive'))}
        ${row(btn(this.t('inst.course.live.look'), 'regenerate', () => void this.#data.reload()))}`;
    const sid = info.sessionId;
    if (!b)
      return html`<h1>${this.t('inst.course.live.of', { title })}</h1>
        <p>${this.t('inst.course.live.joinLead', { n: info.devices ?? 0 })}</p>
        ${this.failure('join')}
        ${row(
          btn(this.t('inst.course.live.join'), 'play', () => void this.#join(sid), { main: true, off: !!this.busy }),
          this.video(info),
        )}`;
    const q = b.question;
    const mine = b.myAnswer?.answer;
    const off = !!this.busy;
    return html`<div class="ia-head">
        <h1>${this.t('inst.course.live.of', { title })}</h1>
        ${pill(this.t('inst.course.live.devices', { n: b.devices ?? 0 }))}
      </div>
      ${this.video(info)}
      ${
        b.status === 'ended'
          ? html`<p role="status">${this.t('inst.course.live.endedLearner')}</p>`
          : !q
            ? html`<p role="status">${this.t('inst.course.live.wait')}</p>`
            : html`<div class="ia-card co-question" data-state=${q.state}>
                <b>${q.prompt}</b>
                ${
                  q.state === 'open'
                    ? q.kind === 'choice'
                      ? html`<div class="co-marks" role="group" aria-label=${q.prompt}>
                          ${(q.options ?? []).map(
                            (o, i) =>
                              html`<button
                                type="button"
                                class="ia-btn"
                                aria-pressed=${String(mine === String(i))}
                                ?disabled=${off}
                                @click=${(e: Event) => void this.#answer(e, b, String(i))}
                              >
                                ${o}
                              </button>`,
                          )}
                        </div>`
                      : html`<form @submit=${(e: Event) => void this.#answer(e, b)}>
                          ${field(
                            this.t('inst.course.live.yourAnswer'),
                            html`<input
                              name="answer"
                              required
                              maxlength="200"
                              autocomplete="off"
                              type=${q.kind === 'number' ? 'number' : 'text'}
                              step="any"
                              .value=${mine ?? ''}
                            />`,
                          )}
                          ${row(btn(this.t('inst.course.live.sendAnswer'), 'send', undefined, { main: true, off }))}
                        </form>`
                    : nothing
                }
                ${mine !== undefined ? muted(this.t('inst.course.live.mine', { answer: q.kind === 'choice' ? (q.options?.[Number(mine)] ?? mine) : mine })) : nothing}
                ${q.state === 'revealed' ? this.bars(b) : muted(this.t('inst.course.live.answeredN', { n: b.answered ?? 0, of: b.devices ?? 0 }))}
              </div>`
      }
      ${this.failure('answer')}`;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const body = this.#data.render(this.i18n, d => {
      if (!d.runs) return this.#learner(d.info, d.space.title);
      if (this.board) return this.#control(c, this.board, d.learners, d.space.title);
      if (d.info.live) return html`<div class="ia-state ia-loading" role="status">${this.t('inst.state.loading')}</div>`;
      return this.#startScreen(d);
    });
    return html`<section class="ia-page ia-class ia-course co-live">
      ${body}${this.boardError ? html`<p class="ia-err" role="alert">${this.explain(this.boardError)}</p>` : nothing}
    </section>`;
  }
}

export class CourseBoard extends LiveScreen {
  #data = new InstLoad(this, async ctx => {
    const q = { tenantId: ctx.tenant.id, classId: this.classId };
    const [space, info] = await Promise.all([ctx.ops.classGetSpace(q), ctx.ops.classGetJoinInfo(q)]);
    if (info.live && info.sessionId) this.follow(info.sessionId);
    return { title: space.space.title, info };
  });

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const body = this.#data.render(this.i18n, d => {
      const b = this.board,
        q = b?.question;
      if (!d.info.live || b?.status === 'ended')
        return html`<h1>${this.t('inst.course.board.of', { title: d.title })}</h1>
          ${muted(this.t('inst.course.live.notLive'))}`;
      const link = appLink(c.href('course.live', { classId: this.classId }));
      return html`<h1>${this.t('inst.course.board.of', { title: d.title })}</h1>
        <div class="co-cols">
          <div class="ia-card co-qr">
            ${qrImage(link, this.t('inst.course.board.qr'))}
            <span>${this.t('inst.course.live.code')}</span>
            <span class="co-big">${b?.joinCode ?? d.info.joinCode ?? ''}</span>
            ${muted(this.t('inst.course.live.devices', { n: b?.devices ?? d.info.devices ?? 0 }))} ${this.video(d.info)}
          </div>
          <div class="ia-card">
            ${
              b && q
                ? html`<p class="co-prompt">${q.prompt}</p>
                    ${
                      q.kind === 'choice' && q.state !== 'revealed'
                        ? html`<ol>
                            ${(q.options ?? []).map(o => html`<li>${o}</li>`)}
                          </ol>`
                        : nothing
                    }
                    ${q.state === 'revealed' ? this.bars(b) : html`<p>${this.t('inst.course.live.answeredN', { n: b.answered ?? 0, of: b.devices ?? 0 })}</p>`}`
                : html`<p>${this.t('inst.course.live.wait')}</p>`
            }
          </div>
        </div>`;
    });
    return html`<section class="ia-page ia-class ia-course co-board">${body}</section>`;
  }
}
