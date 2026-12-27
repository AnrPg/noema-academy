/**
 * #/inst/exams/:examId/marking — blind marking (docs/adr/089; the owner's choice A "Queue by question", with B and C built):
 * queue — one question across every script, one code at a time, the points as buttons (assess.mark), the next script; a
 * name shown early only with a reason, kept in the audit (⋮, assess.reveal_identities); reconcile — where two markers
 * differ by more than the threshold, one agreed mark with a reason (assess.reconcile_marks); lock — three steps: lock the
 * marks (finalise_marks), show the names (reveal_identities), release the results to learners and families
 * (release_results, a person's action, into a category of the gradebook).
 */
import { html, nothing, type TemplateResult } from 'lit';
import { icon } from '../../../ui/kit/icons.ts';
import { InstLoad, instMenu } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import { ExamScreen, field, pill, table } from './inst-common.ts';
import { lockable, markingStep, namesHidden, pickView, VIEWS, type Progress, type Setup } from './inst-view.ts';

type Row = Readonly<Record<string, unknown>>;
const str = (x: unknown): string => (typeof x === 'string' ? x : '');
const num = (x: unknown): number => (typeof x === 'number' ? x : 0);

async function load(ctx: InstContext) {
  const tenantId = ctx.tenant.id,
    examId = ctx.params['examId'] ?? '';
  const got = await ctx.ops.assessGet({ tenantId, examId });
  const q = await ctx.ops.assessGetMarkingQueue({ tenantId, examId, view: 'questions' }).catch((e: unknown) => {
    if ((e as { params?: { rule?: string } }).params?.rule === 'not_set_up') return null;
    throw e;
  });
  const questions = (q?.questions ?? []) as Row[];
  // the disagreements of every question (the staff read both marks)
  const disputed: Row[] = [];
  if (q && q.progress.disagreements > 0)
    for (const x of questions.filter(y => num(y['disagreements']) > 0))
      disputed.push(
        ...((await ctx.ops.assessGetMarkingQueue({ tenantId, examId, view: 'question', itemId: str(x['itemId']), state: 'disagreement' }))
          .responses ?? []),
      );
  // once the marks are locked the results are read; while a blind marking's names are hidden they carry no codes and no
  // learners (S2-R2-01), and the screen says so instead of listing them
  const locked = q?.setup.status === 'released' || q?.setup.status === 'finalised';
  const results = locked ? (await ctx.ops.assessGetResults({ tenantId, examId })).results : [];
  const categories =
    q?.setup.status === 'finalised' && got.exam.classId
      ? await ctx.ops.gradeGetGradebook({ tenantId, classId: got.exam.classId }).then(
          b => b.gradebook?.categories ?? [],
          () => [],
        )
      : [];
  await ctx.people.load(results.map(r => r.learnerId));
  return { exam: got.exam, setup: q?.setup ?? null, progress: q?.progress ?? null, questions, disputed, results, categories };
}

export class ExamMarking extends ExamScreen {
  static override properties = {
    ...ExamScreen.properties,
    item: { state: true },
    due: { state: true },
    at: { state: true },
    revealing: { state: true },
  };
  declare item: string;
  declare due: Row[] | null;
  declare at: number;
  declare revealing: boolean;
  #data = new InstLoad(this, load);
  #asked = '';

  constructor() {
    super();
    this.item = '';
    this.due = null;
    this.at = 0;
    this.revealing = false;
  }

  async #open(itemId: string): Promise<void> {
    const c = this.ctx;
    if (!c || !itemId) return;
    this.#asked = itemId;
    this.item = itemId;
    const r = await c.ops
      .assessGetMarkingQueue({ tenantId: c.tenant.id, examId: this.examId, view: 'question', itemId, mine: true })
      .catch(() => null);
    const rows = (r?.responses ?? []) as Row[];
    this.due = rows.filter(x => x['state'] === 'unmarked' || (x['state'] === 'awaiting_second' && !x['mine']));
    this.at = 0;
  }

  #reload(): void {
    this.#asked = '';
    this.due = null;
    void this.#data.reload();
  }

  #give(code: string, position: number, points: number): void {
    const c = this.ctx;
    if (!c) return;
    const input = { tenantId: c.tenant.id, examId: this.examId, marks: [{ code, position, points }] };
    void this.act('mark', input, key => c.ops.assessMark(input, { idempotencyKey: key })).then(r => {
      if (!r) return;
      c.toast(this.x('marking.marked', { code }));
      void this.#open(this.item).then(() => void this.#data.reload());
    });
  }

  #reveal(ev: SubmitEvent | null): void {
    ev?.preventDefault();
    const c = this.ctx;
    if (!c) return;
    const reason = ev ? field(new FormData(ev.currentTarget as HTMLFormElement), 'reason').trim() : '';
    if (ev && !reason) {
      this.fail('reveal', this.t('inst.exam.marking.problem.reason_required'));
      return;
    }
    const input = { tenantId: c.tenant.id, examId: this.examId, ...(reason ? { reason } : {}) };
    void this.act('reveal', input, key => c.ops.assessRevealIdentities(input, { idempotencyKey: key })).then(r => {
      if (!r) return;
      c.toast(this.x(reason ? 'marking.revealedEarly' : 'marking.revealed'));
      this.revealing = false;
      this.#reload();
    });
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const view = pickView(c.query, VIEWS.marking);
    return html`<section class="ia-page ia-exam ex-marking">
      ${this.#data.render(this.i18n, d => {
        if (!d.setup || !d.progress)
          return html`${this.examHead(d.exam, this.x('marking.title'))}
            <p class="ia-state ia-empty">${this.t('inst.exam.marking.problem.not_set_up')}</p>`;
        const hidden = d.setup.blind && !d.setup.revealed;
        const body =
          view === 'reconcile'
            ? this.#reconcile(d.disputed, d.progress, d.setup)
            : view === 'lock'
              ? this.#lock(d.setup, d.progress, d.results, d.categories)
              : this.#queue(d.questions, d.setup);
        return html`${this.examHead(
            d.exam,
            this.x('marking.title'),
            hidden
              ? html`<span class="ia-pill ex-hidden">${icon('lock')} ${this.x('marking.hidden')}</span>`
              : pill(this.t('inst.exam.marking.status.' + d.setup.status)),
          )}
          ${this.views('exam.marking', view, VIEWS.marking)}
          <p class="ia-muted ex-progress">
            ${this.x('marking.progress', { n: d.progress.marked, of: d.progress.responses })} ${this.tip(this.t('inst.exam.marking.blind'))}
          </p>
          ${this.failure()} ${body}`;
      })}
    </section>`;
  }

  #queue(questions: readonly Row[], setup: Setup): TemplateResult {
    if (!questions.length) return html`<p class="ia-state ia-empty">${this.t('inst.exam.marking.problem.no_variants')}</p>`;
    const first = questions.find(q => num(q['mine']) > 0) ?? questions[0];
    const item = this.item || str(first?.['itemId']);
    if (this.#asked !== item) void this.#open(item);
    const n = questions.findIndex(q => q['itemId'] === item) + 1;
    const due = this.due ?? [];
    const r = due[this.at];
    const max = num(r?.['max']);
    const answer = r?.['answer'] as { text?: string; choices?: number[] } | null | undefined;
    const options = (r?.['options'] ?? []) as string[];
    return html`<div class="ex-chips" role="group" aria-label=${this.x('marking.questions')}>
        ${questions.map(
          (q, i) =>
            html`<button
              type="button"
              class="ia-btn ex-q"
              data-item=${str(q['itemId'])}
              aria-pressed=${q['itemId'] === item ? 'true' : 'false'}
              @click=${() => void this.#open(str(q['itemId']))}
            >
              ${this.x('marking.q', { n: i + 1 })}${num(q['mine']) ? html` · ${num(q['mine'])}` : nothing}
            </button>`,
        )}
      </div>
      <h2>${this.x('marking.left', { n: n || 1, left: Math.max(0, due.length - this.at) })}</h2>
      ${
        !r
          ? html`<p class="ia-state ia-empty">${this.x('marking.done')}</p>`
          : html`<div class="ia-card ex-script" data-code=${str(r['code'])}>
                <span class="ia-muted">${this.x('marking.script', { code: str(r['code']) })}</span>
                ${r['stem'] ? html`<span class="ia-muted">${str(r['stem'])}</span>` : nothing}
                <p class="ex-quote">
                  ${answer?.text ?? ((answer?.choices ?? []).map(k => options[k] ?? '').join(', ') || this.x('marking.blank'))}
                </p>
                ${r['key'] ? html`<span class="ia-muted">${this.x('marking.key', { key: str(r['key']) })}</span>` : nothing}
                <div class="ex-chips" role="group" aria-label=${this.x('marking.points')}>
                  ${Array.from(
                    { length: Math.floor(max) + 1 },
                    (_, p) =>
                      html`<button
                        type="button"
                        class="ia-btn ex-pts"
                        ?disabled=${!!this.busy}
                        @click=${() => {
                          this.#give(str(r['code']), num(r['position']), p);
                        }}
                      >
                        ${p}
                      </button>`,
                  )}
                </div>
              </div>
              <div class="ia-actions">
                <button
                  type="button"
                  class="ia-btn ex-main ex-skip"
                  ?disabled=${this.at >= due.length - 1}
                  @click=${() => (this.at = this.at + 1)}
                >
                  ${icon('forward')}<span>${this.x('marking.next')}</span>
                </button>
                ${
                  setup.blind && !setup.revealed
                    ? instMenu(this.x('more'), [
                        { label: this.x('marking.revealNow'), icon: 'eye', cls: 'ex-early', run: () => (this.revealing = true) },
                      ])
                    : nothing
                }
              </div>`
      }
      ${
        this.revealing
          ? html`<form
              class="ia-card ex-form ex-why"
              novalidate
              @submit=${(e: SubmitEvent) => {
                this.#reveal(e);
              }}
            >
              <div class="ex-field">
                <label for="ex-why">${this.x('marking.why')}</label><input id="ex-why" name="reason" required maxlength="500" />
              </div>
              <p class="ia-muted">${this.x('marking.logged')}</p>
              <div class="ia-actions">
                <button type="submit" class="ia-btn ex-main">${icon('eye')}<span>${this.x('marking.revealNow')}</span></button>
                <button type="button" class="ia-btn" @click=${() => (this.revealing = false)}>${this.x('cancel')}</button>
              </div>
            </form>`
          : nothing
      }`;
  }

  #agree(code: string, position: number, points: number): void {
    const c = this.ctx;
    if (!c) return;
    const reason = (this.querySelector<HTMLInputElement>('#ex-agree')?.value ?? '').trim();
    if (!reason) {
      this.fail('agree', this.t('inst.exam.marking.problem.reason_required'));
      return;
    }
    const input = { tenantId: c.tenant.id, examId: this.examId, marks: [{ code, position, points, reason }] };
    void this.act('agree', input, key => c.ops.assessReconcileMarks(input, { idempotencyKey: key })).then(r => {
      if (!r) return;
      c.toast(this.x('marking.agreed', { n: points }));
      this.#reload();
    });
  }

  #finalise(setup: Setup): void {
    const c = this.ctx;
    if (!c) return;
    const input = { tenantId: c.tenant.id, examId: this.examId, revision: setup.revision };
    void this.act('lock', input, key => c.ops.assessFinaliseMarks(input, { idempotencyKey: key })).then(r => {
      if (!r) return;
      c.toast(this.x('marking.locked'));
      this.#reload();
    });
  }

  #lockBtn(setup: Setup, p: Progress): TemplateResult {
    return html`<button
      type="button"
      class="ia-btn ex-main ex-lock"
      ?disabled=${!lockable(p) || !!this.busy}
      @click=${() => {
        this.#finalise(setup);
      }}
    >
      ${icon('lock')}<span>${this.x('marking.lock')}</span>
    </button>`;
  }

  #reconcile(rows: readonly Row[], p: Progress, setup: Setup): TemplateResult {
    return html`${
      rows.length
        ? html`<div class="ex-field">
              <label for="ex-agree">${this.x('marking.agreeWhy')}</label
              ><input
                id="ex-agree"
                maxlength="500"
                @input=${() => {
                  this.clearFail();
                }}
              />
            </div>
            <ul class="ia-list">
              ${rows.map(r => {
                const scores = ((r['scores'] ?? []) as Row[]).filter(s => s['round'] === 'first' || s['round'] === 'second');
                const pts = [...new Set(scores.map(s => num(s['points'])))];
                return html`<li class="ia-card ex-dispute" data-code=${str(r['code'])}>
                  <span class="ex-split"
                    ><b>${this.x('marking.script', { code: str(r['code']) })}</b
                    >${pill(this.t('inst.exam.marking.state.disagreement'), 'warn')}</span
                  >
                  <span class="ia-muted"
                    >${scores.map((s, i) => this.x('marking.markerGave', { n: i + 1, points: num(s['points']) })).join(' · ')}</span
                  >
                  <div class="ia-actions">
                    ${pts.map(
                      x =>
                        html`<button
                          type="button"
                          class="ia-btn ex-use"
                          @click=${() => {
                            this.#agree(str(r['code']), num(r['position']), x);
                          }}
                        >
                          ${this.x('marking.use', { n: x })}
                        </button>`,
                    )}
                  </div>
                </li>`;
              })}
            </ul>`
        : html`<p class="ia-state ia-empty">${this.x('marking.noDisputes')}</p>`
    }
    ${setup.status === 'marking' ? html`<div class="ia-actions">${this.#lockBtn(setup, p)}</div>` : nothing}`;
  }

  #release(ev: SubmitEvent, setup: Setup): void {
    ev.preventDefault();
    const c = this.ctx;
    if (!c) return;
    const category = field(new FormData(ev.currentTarget as HTMLFormElement), 'category');
    const input = { tenantId: c.tenant.id, examId: this.examId, revision: setup.revision, category };
    void this.act('release', input, key => c.ops.assessReleaseResults(input, { idempotencyKey: key })).then(r => {
      if (!r) return;
      c.toast(this.x('marking.releasedToast'));
      this.#reload();
    });
  }

  #lock(
    setup: Setup,
    p: Progress,
    results: readonly { code?: string; learnerId?: string; total?: number; max?: number; comparable: boolean }[],
    categories: readonly { key: string; name: string }[],
  ): TemplateResult {
    const step = markingStep(setup);
    const names = ['lockStep', 'revealStep', 'releaseStep'];
    return html`<ol class="ex-steps">
        ${names.map((n, i) => html`<li class=${i < step ? 'ex-done' : ''} aria-current=${i === step ? 'step' : nothing}>${this.x('marking.' + n)}</li>`)}
      </ol>
      ${
        step === 0
          ? html`<h2>${this.x(lockable(p) ? 'marking.allMarked' : 'marking.notAll', { n: p.responses - p.marked })}</h2>
              <p class="ia-muted">${this.x('marking.lockAbout')}</p>
              <div class="ia-actions">${this.#lockBtn(setup, p)}</div>`
          : step === 1
            ? html`<h2>${this.x('marking.revealTitle')}</h2>
                ${
                  namesHidden(results)
                    ? html`<p class="ex-note ex-names-hidden" role="status">
                        ${icon('lock')}<span>${this.x('marking.namesHidden', { n: results.length })}</span>
                        ${this.tip(this.x('marking.namesHiddenAbout'))}
                      </p>`
                    : nothing
                }
                <div class="ia-actions">
                  <button
                    type="button"
                    class="ia-btn ex-main ex-reveal"
                    ?disabled=${!!this.busy}
                    @click=${() => {
                      this.#reveal(null);
                    }}
                  >
                    ${icon('eye')}<span>${this.x('marking.reveal')}</span>
                  </button>
                </div>`
            : html`${
                step === 2
                  ? html`<form
                      class="ex-form ex-release"
                      @submit=${(e: SubmitEvent) => {
                        this.#release(e, setup);
                      }}
                    >
                      <p class="ia-muted">${this.t('inst.exam.marking.released_by_person')}</p>
                      <div class="ex-field">
                        <label for="ex-cat">${this.x('marking.category')}</label>
                        <select id="ex-cat" name="category" required>
                          ${categories.map(k => html`<option value=${k.key}>${k.name}</option>`)}
                        </select>
                      </div>
                      <div class="ia-actions">
                        <button type="submit" class="ia-btn ex-main" ?disabled=${!!this.busy || !categories.length}>
                          ${icon('send')}<span>${this.x('marking.release')}</span>
                        </button>
                      </div>
                    </form>`
                  : html`<p class="ex-note">
                      ${icon('check')}<span>${this.x('marking.releasedOn', { when: this.when(setup.releasedAt) })}</span>
                    </p>`
              }
              ${table(
                [this.x('marking.col.code'), this.x('marking.col.learner'), this.x('marking.col.score')],
                results.map((r, i) => ({
                  key: r.code ?? r.learnerId ?? String(i),
                  cells: [
                    r.code ?? '—',
                    r.learnerId ? this.who(r.learnerId) : html`<span class="ia-muted">${this.x('marking.nameHidden')}</span>`,
                    html`${this.x('of', { n: r.total ?? 0, of: r.max ?? 0 })}${r.comparable ? nothing : html` ${pill(this.x('accom.notComparable'), 'warn')}`}`,
                  ],
                })),
              )}
              ${setup.revealedEarly ? html`<p class="ia-muted">${this.x('marking.early')} ${this.tip(this.x('marking.logged'))}</p>` : nothing}`
      }`;
  }
}
