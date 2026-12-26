/**
 * The teacher's look at the hand-ins (docs/adr/036–039):
 *   AssignWork   #/inst/assign/c/:classId/:assignmentId/work            every learner's state (none, started, handed in),
 *                version, late, offline (the device's time counted), group
 *   AssignGrade  #/inst/assign/c/:classId/:assignmentId/work/:learnerId one piece of work: its text, results and parts,
 *                inline comments on a stretch of the text, a grade with the rubric (the points are worked out by the
 *                server, never typed), the earlier versions, asking for it again, an extension
 */
import { html, nothing, type PropertyValues, type TemplateResult } from 'lit';
import { icon } from '../../../ui/kit/icons.ts';
import { InstLoad, personName } from '../../../ui/screens/inst/kit.ts';
import { AsgScreen, localIn, maybe, toIso, type Choice } from './inst-kit.ts';

const DAY = 86_400_000;

export class AssignWork extends AsgScreen {
  #data = new InstLoad(this, async ctx => {
    const d = await ctx.ops.assignListSubmissions({ tenantId: ctx.tenant.id, assignmentId: ctx.params['assignmentId'] ?? '' });
    await ctx.people.load(d.submissions.map(s => s.learnerId));
    return d;
  });

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    return html`<section class="ia-page ia-asg">
      <h1>${this.t('inst.assign.work.title')}</h1>
      ${this.#data.render(
        this.i18n,
        d => {
          // a learner excused from it (ADR 045/046, `excused` in the agreed output) is not counted as missing
          const excused = (s: object): boolean => (s as { excused?: unknown }).excused === true;
          const handed = d.submissions.filter(s => s.status === 'submitted').length;
          const due = d.submissions.filter(s => !excused(s)).length;
          return html`<p class="ia-muted">${this.t('inst.assign.work.count', { n: handed, all: due })}</p>
            <ul class="ia-list">
              ${d.submissions.map(
                s =>
                  html`<li>
                    <a class="ia-item" href=${c.href('assign.grade', { ...c.params, learnerId: s.learnerId })}
                      ><b>${personName(c, this.t.bind(this), s.learnerId)}</b
                      ><span class="ia-row"
                        >${
                          excused(s) && s.status !== 'submitted'
                            ? html`<span class="ia-pill asg-excused">${this.t('inst.assign.excused')}</span>`
                            : html`<span class="ia-pill asg-${s.status}">${this.t('inst.assign.state.' + s.status)}</span>`
                        }${
                          s.version && s.version > 1
                            ? html`<span class="ia-pill">${this.t('inst.assign.version', { n: s.version })}</span>`
                            : nothing
                        }${s.late ? html`<span class="ia-pill asg-late">${this.t('inst.assign.late.pill')}</span>` : nothing}${
                          s.offline ? html`<span class="ia-pill asg-offline">${this.t('inst.assign.offline')}</span>` : nothing
                        }${s.groupId ? html`<span class="ia-pill">${this.t('inst.assign.groups.member')}</span>` : nothing}${
                          s.submittedAt ? html`<span class="ia-muted">${this.when(s.submittedAt)}</span>` : nothing
                        }</span
                      ></a
                    >
                  </li>`,
              )}
            </ul>`;
        },
        { when: d => !d.submissions.length, text: this.t('inst.assign.work.empty') },
      )}
    </section>`;
  }
}

export class AssignGrade extends AsgScreen {
  #chosen = new Map<string, Choice>();
  #comment = '';
  #note = '';
  #sel: { start: number; end: number } | null = null;
  #reason = '';
  #again = '';
  #ext = '';
  #data = new InstLoad(this, async ctx => {
    const q = { tenantId: ctx.tenant.id, assignmentId: ctx.params['assignmentId'] ?? '' };
    const learnerId = ctx.params['learnerId'] ?? '';
    void ctx.people.load([learnerId]).then(() => {
      this.requestUpdate();
    });
    const [sub, rubric, fb] = await Promise.all([
      maybe(ctx.ops.assignGetSubmission({ ...q, learnerId })),
      maybe(ctx.ops.assignGetRubric(q)),
      maybe(ctx.ops.assignGetFeedback({ ...q, learnerId })),
    ]);
    this.#chosen = new Map(
      (fb?.grade?.choices ?? []).map(x => [
        x.criterion,
        { criterion: x.criterion, level: x.level, ...(x.comment ? { comment: x.comment } : {}) },
      ]),
    );
    this.#comment = fb?.grade?.comment ?? '';
    return { sub, rubric, fb };
  });

  protected override willUpdate(ch: PropertyValues): void {
    if (ch.has('ctx')) {
      this.fresh();
      this.#sel = null;
      this.#note = this.#reason = '';
      this.#again = this.#ext = localIn(Date.now() + 3 * DAY);
    }
  }

  #input(): { tenantId: string; assignmentId: string; learnerId: string } {
    const p = this.ctx?.params ?? {};
    return { tenantId: this.ctx?.tenant.id ?? '', assignmentId: p['assignmentId'] ?? '', learnerId: p['learnerId'] ?? '' };
  }

  /** the stretch of the work's text the teacher selected (characters from its start) */
  #select(): void {
    const box = this.querySelector('.asg-work');
    const s = this.ownerDocument.getSelection();
    if (!box || !s || s.rangeCount === 0 || s.isCollapsed) return;
    const r = s.getRangeAt(0);
    if (!box.contains(r.startContainer) || !box.contains(r.endContainer)) return;
    const before = this.ownerDocument.createRange();
    before.selectNodeContents(box);
    before.setEnd(r.startContainer, r.startOffset);
    const start = before.toString().length;
    this.#sel = { start, end: start + r.toString().length };
    this.requestUpdate();
  }

  async #grade(): Promise<void> {
    const c = this.ctx;
    if (!c) return;
    const choices = [...this.#chosen.values()].filter(x => x.level);
    const r = await this.act(
      'grade',
      key =>
        c.ops.assignGradeWithRubric(
          { ...this.#input(), choices, ...(this.#comment ? { comment: this.#comment } : {}) },
          { idempotencyKey: key },
        ),
      'inst.assign.grade.saved',
      { choices, comment: this.#comment },
    );
    if (r) void this.#data.reload();
  }

  async #commentOn(text: string, version: number): Promise<void> {
    const c = this.ctx,
      body = this.#note.trim();
    if (!c || !body) return;
    const sel = this.#sel ?? { start: 0, end: text.length };
    const r = await this.act(
      'comment',
      key => c.ops.assignCommentInline({ ...this.#input(), anchor: { kind: 'text', ...sel }, body, version }, { idempotencyKey: key }),
      'inst.assign.saved',
      { sel, body, version },
    );
    if (r) {
      this.#note = '';
      this.#sel = null;
      void this.#data.reload();
    }
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const learner = c.params['learnerId'] ?? '';
    return html`<section class="ia-page ia-asg">
      <div class="ia-head">
        <h1>${this.t('inst.assign.grade.title')}</h1>
        <span class="ia-pill">${personName(c, this.t.bind(this), learner)}</span>
      </div>
      ${this.#data.render(this.i18n, ({ sub, rubric, fb }) => {
        if (!sub) return html`<p class="ia-muted ia-state">${this.t('inst.assign.grade.nothing')}</p>`;
        const handed = sub.status === 'submitted';
        const right = sub.results.filter(x => x.correct).length;
        return html`<div class="ia-card">
            <div class="ia-row">
              <span class="ia-pill asg-${sub.status}">${this.t('inst.assign.state.' + sub.status)}</span>
              <span class="ia-pill">${this.t('inst.assign.version', { n: sub.version })}</span>
              ${sub.late ? html`<span class="ia-pill asg-late">${this.t('inst.assign.late.pill')}</span>` : nothing}
              ${
                sub.offline
                  ? html`<span class="ia-pill asg-offline">${this.t('inst.assign.offline')}</span
                      ><noema-tip topic=${this.t('inst.assign.offline')}
                        >${this.t('inst.assign.clockTip', { clock: this.t('inst.assign.clock.' + (sub.timeSource ?? 'server')) })}</noema-tip
                      >`
                  : nothing
              }
            </div>
            ${sub.submittedAt ? html`<p class="ia-muted">${this.t('inst.assign.handedAt', { when: this.when(sub.submittedAt) })}</p>` : nothing}
            ${
              handed
                ? html`<a class="ia-btn asg-history" href=${c.href('load.history', { submissionId: sub.id })}
                    >${icon('list')}<span>${this.t('inst.assign.oral.history')}</span></a
                  >`
                : nothing
            }
            ${sub.results.length ? html`<p>${this.t('inst.assign.grade.results', { right, all: sub.results.length })}</p>` : nothing}
            ${
              sub.text
                ? html`<p class="ia-muted">${this.t('inst.assign.grade.selectTip')}</p>
                    <pre
                      class="asg-work"
                      tabindex="0"
                      aria-label=${this.t('inst.assign.grade.text')}
                      @mouseup=${() => {
                        this.#select();
                      }}
                      @keyup=${() => {
                        this.#select();
                      }}
                    >
${sub.text}</pre>`
                : nothing
            }
            ${this.parts(sub.parts)}
          </div>
          <div class="ia-card">
            <h2>${this.t('inst.assign.comments.title')}</h2>
            ${
              fb?.comments.length
                ? html`<ul class="ia-list">
                    ${fb.comments.map(
                      m =>
                        html`<li>
                          ${m.anchor.kind === 'text' && m.version === sub.version && m.anchor.end ? html`<mark>${sub.text.slice(m.anchor.start ?? 0, m.anchor.end)}</mark> ` : nothing}<span
                            >${m.body}</span
                          >
                          <span class="ia-muted">${this.t('inst.assign.version', { n: m.version })}</span>
                        </li>`,
                    )}
                  </ul>`
                : nothing
            }
            ${
              sub.text
                ? html`<p class="ia-muted" aria-live="polite">
                      ${this.#sel ? html`${this.t('inst.assign.comments.on')} <mark>${sub.text.slice(this.#sel.start, this.#sel.end)}</mark>` : this.t('inst.assign.comments.whole')}
                    </p>
                    ${this.field(
                      'asg-note',
                      this.t('inst.assign.comments.add'),
                      html`<textarea
                        id="asg-note"
                        maxlength="4000"
                        .value=${this.#note}
                        @input=${(e: Event) => (this.#note = (e.target as HTMLTextAreaElement).value)}
                      ></textarea>`,
                    )}
                    <div class="ia-actions">
                      ${this.btn('comment', this.t('inst.assign.comments.send'), () => void this.#commentOn(sub.text, sub.version), { icon: 'chat' })}
                    </div>
                    ${this.errOf('comment')}`
                : nothing
            }
          </div>
          <div class="ia-card">
            <h2>${this.t('inst.assign.grade.heading')}</h2>
            ${
              fb?.grade
                ? html`<p class="asg-graded ia-pill">
                      ${this.t('inst.assign.grade.final', { n: fb.grade.final, max: fb.grade.maxPoints })}
                    </p>
                    ${fb.grade.penalty ? html` <p class="ia-muted">${this.t('inst.assign.grade.penalty', { n: fb.grade.penalty })}</p>` : nothing}`
                : nothing
            }
            ${
              !handed
                ? html`<p class="ia-muted">${this.t('inst.assign.grade.notHanded')}</p>`
                : rubric
                  ? html`${this.pick('asg-g', rubric, this.#chosen, () => {
                        this.requestUpdate();
                      })}
                      ${this.field(
                        'asg-gc',
                        this.t('inst.assign.grade.comment'),
                        html`<textarea
                          id="asg-gc"
                          maxlength="4000"
                          .value=${this.#comment}
                          @input=${(e: Event) => (this.#comment = (e.target as HTMLTextAreaElement).value)}
                        ></textarea>`,
                      )}
                      <div class="ia-actions">
                        ${this.btn('grade', this.t('inst.assign.grade.save'), () => void this.#grade(), {
                          icon: 'check',
                          main: true,
                          off: rubric.criteria.some(k => !this.#chosen.get(k.id)?.level),
                        })}
                      </div>
                      ${this.errOf('grade')}`
                  : html`<p class="ia-muted">${this.t('inst.assign.grade.noRubric')}</p>
                      <a class="ia-btn" href=${c.href('assign.item', c.params)}
                        >${icon('edit')}<span>${this.t('inst.assign.rubric.add')}</span></a
                      >`
            }
          </div>
          ${
            handed
              ? html`<div class="ia-card">
                  <h2>${this.t('inst.assign.again.title')}</h2>
                  ${this.field(
                    'asg-reason',
                    this.t('inst.assign.again.reason'),
                    html`<textarea
                      id="asg-reason"
                      maxlength="2000"
                      .value=${this.#reason}
                      @input=${(e: Event) => (this.#reason = (e.target as HTMLTextAreaElement).value)}
                    ></textarea>`,
                  )}
                  ${this.field(
                    'asg-again',
                    this.t('inst.assign.again.due'),
                    html`<input
                      id="asg-again"
                      type="datetime-local"
                      .value=${this.#again}
                      @input=${(e: Event) => (this.#again = (e.target as HTMLInputElement).value)}
                    />`,
                  )}
                  <div class="ia-actions">
                    ${this.btn(
                      'again',
                      this.t('inst.assign.again.send'),
                      async () => {
                        const r = await this.act(
                          'again',
                          key =>
                            c.ops.assignRequestResubmission(
                              {
                                ...this.#input(),
                                ...(this.#reason.trim() ? { reason: this.#reason.trim() } : {}),
                                ...(this.#again ? { dueAt: toIso(this.#again) } : {}),
                              },
                              { idempotencyKey: key },
                            ),
                          'inst.assign.again.done',
                          [this.#reason, this.#again],
                        );
                        if (r) void this.#data.reload();
                      },
                      { icon: 'undo' },
                    )}
                  </div>
                  ${this.errOf('again')}
                </div>`
              : nothing
          }
          <div class="ia-card">
            <h2>${this.t('inst.assign.ext.title')}</h2>
            ${this.field(
              'asg-ext',
              this.t('inst.assign.ext.due'),
              html`<input
                id="asg-ext"
                type="datetime-local"
                .value=${this.#ext}
                @input=${(e: Event) => (this.#ext = (e.target as HTMLInputElement).value)}
              />`,
              this.t('inst.assign.ext.tip'),
            )}
            <div class="ia-actions">
              ${this.btn(
                'ext',
                this.t('inst.assign.ext.grant'),
                () =>
                  void this.act(
                    'ext',
                    key => c.ops.assignGrantExtension({ ...this.#input(), dueAt: toIso(this.#ext) }, { idempotencyKey: key }),
                    'inst.assign.saved',
                    this.#ext,
                  ),
              )}
            </div>
            ${this.errOf('ext')}
          </div>
          ${this.versions(sub.versions)}`;
      })}
    </section>`;
  }
}
