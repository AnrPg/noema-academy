/**
 * #/inst/cred/micro/<id>/award — awarding a micro-credential (docs/adr/104, 103). The owner chose Automatic, with review
 * (C: award as soon as the criteria are met, or hold each for a person to confirm; the awards waiting, Check now, a log of
 * each award) and asked for all three: Who meets it (A: who meets the criteria, ticked and awarded at once; who nearly
 * does, with what is missing) and One student's evidence (B: per criterion, what the gradebook, the exams and the courses
 * show; award it, or not yet).
 *
 * Review 2 S2-R2-07: the candidates come a page of learners at a time — the first pages at once, then "Check more" while
 * more are left, with how many were checked; the sweep goes on page after page while the page is open, saying how far it
 * got, and names the whole at the end. B finds the learner by name (S2-R2-09).
 */
import { html, nothing, type TemplateResult } from 'lit';
import type { CredListMicroOutput } from '../../../contracts/generated/ops-sdk.ts';
import { icon } from '../../../ui/kit/icons.ts';
import { InstCommand, InstLoad } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import { CRED_LIMITS } from '../../../contracts/credentials.ts';
import {
  candidatePages,
  CredScreen,
  LearnerFinder,
  loadCredCatalogue,
  type Award,
  type Candidate,
  type CredCatalogue,
  type Micro,
} from './cred-kit.ts';

/** candidates read at a time (pages of CRED_LIMITS.pageSize learners): the first ones at once, then on request */
const PAGES = 5;

type Evidence = NonNullable<CredListMicroOutput['evidence']>;

export class CredAward extends CredScreen {
  #cmd = new InstCommand(this);
  #picked = new Set<string>();
  #person = '';
  #finder = new LearnerFinder(this);
  #evidence: { person: string; e: Evidence | null; error?: unknown } | null = null;
  /** candidates read after the first pages ("Check more"), and the cursor of the rest */
  #more: Candidate[] = [];
  #next: string | undefined;
  #reading = false;
  /** the sweep under way or just done: pages of learners checked, awarded, held; done when every page was swept */
  #sweep: { pages: number; issued: number; held: number; done: boolean } | null = null;
  #data = new InstLoad(this, async ctx => {
    const id = ctx.params['microId'] ?? '';
    const [cat, r, first] = await Promise.all([
      loadCredCatalogue(ctx, this.t('inst.person.unnamed')),
      ctx.ops.credListMicro({ tenantId: ctx.tenant.id, microId: id }),
      candidatePages(ctx, id, undefined, PAGES),
    ]);
    const m = r.micros.find(x => x.id === id) ?? null;
    this.#more = [];
    this.#next = first.next;
    this.#picked = new Set(first.candidates.filter(x => x.met && !this.#open(x)).map(x => x.personId));
    if (!this.#person) this.#person = first.candidates[0]?.personId ?? '';
    this.#evidence = null;
    return { cat, m, candidates: first.candidates, held: first.awards };
  });

  /** every candidate read so far, who meets it first (each page comes sorted, the pages together are sorted again) */
  #all(first: readonly Candidate[]): Candidate[] {
    return [...first, ...this.#more].sort(
      (a, b) => Number(b.met) - Number(a.met) || Number(b.nearly) - Number(a.nearly) || b.metCount - a.metCount,
    );
  }

  async #readMore(ctx: InstContext, m: Micro): Promise<void> {
    if (this.#reading || !this.#next) return;
    this.#reading = true;
    this.requestUpdate();
    try {
      const r = await candidatePages(ctx, m.id, this.#next, PAGES);
      this.#more = [...this.#more, ...r.candidates];
      for (const x of r.candidates) if (x.met && !this.#open(x)) this.#picked.add(x.personId);
      this.#next = r.next;
    } catch (e) {
      this.#cmd.fail('more', this.explain(e), e);
    } finally {
      this.#reading = false;
      this.requestUpdate();
    }
  }

  /** how many learners were checked, and Check more while some are left */
  #checked(ctx: InstContext, m: Micro, n: number): TemplateResult | typeof nothing {
    if (!this.#next) return nothing;
    return html`<p class="ia-muted ia-row cr-checked">
        <span>${this.w('award.checkedSoFar', { n })}</span>
        ${this.btn('cr-check-more', 'down', this.w('award.checkMore'), () => void this.#readMore(ctx, m), { disabled: this.#reading })}
      </p>
      ${this.#cmd.failure('more')}`;
  }

  /**
   * Check now: the sweep, page after page of learners while the page is open (cred.award_micro sweep, then `next`), its
   * progress shown as it goes and the whole named at the end
   */
  async #sweepAll(ctx: InstContext, m: Micro): Promise<void> {
    if (this.#sweep && !this.#sweep.done) return;
    const run = { pages: 0, issued: 0, held: 0, done: false };
    this.#sweep = run;
    let after: string | undefined;
    do {
      const input = { tenantId: ctx.tenant.id, microId: m.id, action: 'sweep' as const, ...(after ? { after } : {}) };
      const r = await this.#cmd.run('sweep', input, key => ctx.ops.credAwardMicro(input, { idempotencyKey: key }), this.explain);
      if (!r) break; // the refusal is shown; what was swept stays swept
      run.pages++;
      run.issued += r.credentials.length;
      run.held += r.awards.filter(a => a.state === 'held').length;
      after = r.next;
      this.requestUpdate();
    } while (after && this.isConnected);
    run.done = true;
    if (!this.#cmd.failed) ctx.toast(this.w('award.swept', { issued: run.issued, held: run.held }));
    this.requestUpdate();
    await this.#data.reload();
  }

  /** an award still open (held or issued) */
  #open(c: Candidate): boolean {
    return !!c.award && c.award.state !== 'declined';
  }

  #name(x: { readonly personId: string; readonly name?: string | undefined }): string {
    return x.name ?? this.ctx?.people.name(x.personId) ?? this.t('inst.person.unnamed');
  }

  async #act(ctx: InstContext, m: Micro, action: 'award' | 'confirm' | 'decline', ids: readonly string[] = [], note = ''): Promise<void> {
    const input = {
      tenantId: ctx.tenant.id,
      microId: m.id,
      action,
      ...(action === 'award' ? { personIds: [...ids] } : {}),
      ...(action === 'confirm' || action === 'decline' ? { awardIds: [...ids] } : {}),
      ...(note ? { note } : {}),
    };
    const r = await this.#cmd.run(action, input, key => ctx.ops.credAwardMicro(input, { idempotencyKey: key }), this.explain);
    if (!r) return;
    const held = r.awards.filter(a => a.state === 'held').length;
    ctx.toast(
      action === 'decline'
        ? this.w('award.declined', { n: r.awards.length })
        : held && !r.credentials.length
          ? this.w('award.heldNow', { n: held })
          : this.w('award.issued', { n: r.credentials.length }),
    );
    if (r.skipped.length) this.#cmd.fail(action, this.w('award.skipped', { n: r.skipped.length }));
    await this.#data.reload();
  }

  /** the micro-credential's mode changed: auto, review (a person confirms) or manual */
  async #mode(ctx: InstContext, m: Micro, mode: Micro['awardMode']): Promise<void> {
    const input = {
      tenantId: ctx.tenant.id,
      microId: m.id,
      revision: m.revision,
      name: m.name,
      ...(m.description ? { description: m.description } : {}),
      source: m.source,
      criteria: [...m.criteria],
      awardMode: mode,
      ...(m.ects ? { ects: m.ects } : {}),
      ...(m.eqfLevel ? { eqfLevel: m.eqfLevel } : {}),
      language: m.language,
      formats: [...m.formats],
      status: m.status,
    };
    const r = await this.#cmd.run('mode', input, key => ctx.ops.credDefineMicro(input, { idempotencyKey: key }), this.explain);
    if (!r) return;
    ctx.toast(this.w('mode.now', { mode: this.w('mode.' + mode) }));
    await this.#data.reload();
  }

  async #loadEvidence(ctx: InstContext, microId: string, person: string): Promise<void> {
    this.#evidence = { person, e: null };
    this.requestUpdate();
    try {
      const r = await ctx.ops.credListMicro({ tenantId: ctx.tenant.id, microId, personId: person });
      if (this.#evidence.person === person) this.#evidence = { person, e: r.evidence ?? null };
    } catch (error) {
      this.#evidence = { person, e: null, error };
    }
    this.requestUpdate();
  }

  override updated(): void {
    const c = this.ctx;
    const v = this.#data.value;
    if (c && v?.m && this.view === 'evidence' && this.#person && this.#evidence?.person !== this.#person)
      void this.#loadEvidence(c, v.m.id, this.#person);
  }

  /* ---------- C · automatic, with review ---------- */

  #review(ctx: InstContext, cat: CredCatalogue, m: Micro, candidates: readonly Candidate[], held: readonly Award[]): TemplateResult {
    const auto = m.awardMode !== 'manual';
    const log = candidates
      .flatMap(c => (c.award ? [{ ...c.award, name: c.award.name ?? c.name }] : []))
      .sort((a, b) => (b.decidedAt ?? b.createdAt).localeCompare(a.decidedAt ?? a.createdAt));
    return html`<div class="ia-card ia-row p5-split cr-auto">
        <span id="cr-auto-l"><b>${this.w('award.auto')}</b><br /><span class="ia-muted">${this.w('award.autoSub')}</span></span>
        <button
          type="button"
          class="p5-switch cr-auto-switch"
          role="switch"
          aria-checked=${auto ? 'true' : 'false'}
          aria-labelledby="cr-auto-l"
          @click=${() => void this.#mode(ctx, m, auto ? 'manual' : 'review')}
        >
          <i aria-hidden="true"></i>
        </button>
      </div>
      ${
        auto
          ? html`<label class="p5-chk cr-confirm"
              ><input
                type="checkbox"
                .checked=${m.awardMode === 'review'}
                @change=${(e: Event) => void this.#mode(ctx, m, (e.target as HTMLInputElement).checked ? 'review' : 'auto')}
              /><span>${this.w('award.confirmFirst')}</span></label
            >`
          : nothing
      }
      <div class="ia-actions">
        ${this.btn('cr-sweep', 'regenerate', this.w('award.sweep'), () => void this.#sweepAll(ctx, m), {
          disabled: !auto || (!!this.#sweep && !this.#sweep.done),
        })}
      </div>
      ${
        this.#sweep && !this.#sweep.done
          ? html`<p class="ia-muted cr-sweeping" role="status">
              ${this.w('award.sweeping', { n: this.#sweep.pages * CRED_LIMITS.pageSize })}
            </p>`
          : nothing
      }
      ${this.#cmd.failure('sweep', 'mode', 'confirm', 'decline')}
      <h2 class="p5-h">${this.w('award.waiting', { n: held.length })}</h2>
      ${
        held.length
          ? html`<ul class="ia-list cr-held">
              ${held.map(
                a =>
                  html`<li class="ia-item" data-award=${a.id}>
                    <span class="ia-row p5-split"><b>${this.#name(a)}</b><span class="ia-muted">${this.day(a.createdAt)}</span></span>
                    <span class="ia-muted"
                      >${a.results.map(r => `${this.criterionName(cat, r.criterion, m.outcomes)}: ${this.w('state.' + r.state)}`).join(' · ')}</span
                    >
                    <span class="ia-actions">
                      ${this.btn('cr-confirm-one', 'check', this.w('award.confirm'), () => void this.#act(ctx, m, 'confirm', [a.id]), { main: true })}
                      ${this.btn('cr-decline-one', 'close', this.w('award.notYet'), () => void this.#act(ctx, m, 'decline', [a.id]))}
                    </span>
                  </li>`,
              )}
            </ul>`
          : html`<p class="ia-muted">${this.w('award.noneWaiting')}</p>`
      }
      <h2 class="p5-h">${this.w('award.log')}</h2>
      ${
        log.length
          ? html`<ol class="p5-tl cr-log">
              ${log.map(
                a =>
                  html`<li data-state=${a.state}>
                    <b>${this.day(a.decidedAt ?? a.createdAt)} · ${this.#name(a)}</b>
                    <span class="ia-muted">${this.w('log.' + a.state + '.' + a.by)}${a.note ? ` · ${a.note}` : ''}</span>
                  </li>`,
              )}
            </ol>`
          : html`<p class="ia-muted">${this.w('award.noLog')}</p>`
      }`;
  }

  /* ---------- A · who meets it ---------- */

  #meets(ctx: InstContext, cat: CredCatalogue, m: Micro, candidates: readonly Candidate[]): TemplateResult {
    const ready = candidates.filter(c => c.met && !this.#open(c));
    const done = candidates.filter(c => this.#open(c));
    const nearly = candidates.filter(c => !c.met && c.nearly && !this.#open(c));
    const picked = ready.filter(c => this.#picked.has(c.personId));
    return html`<h2 class="p5-h">${this.w('award.meet', { n: ready.length })}</h2>
      ${
        ready.length
          ? html`<ul class="ia-list cr-ready">
                ${ready.map(
                  c =>
                    html`<li class="ia-item" data-person=${c.personId}>
                      <label class="p5-chk"
                        ><input
                          type="checkbox"
                          .checked=${this.#picked.has(c.personId)}
                          @change=${(e: Event) => {
                            if ((e.target as HTMLInputElement).checked) this.#picked.add(c.personId);
                            else this.#picked.delete(c.personId);
                            this.requestUpdate();
                          }}
                        /><span>${this.#name(c)}</span></label
                      >
                    </li>`,
                )}
              </ul>
              <div class="ia-actions">
                ${this.btn(
                  'cr-award-all',
                  'star',
                  this.w('award.awardN', { n: picked.length }),
                  () =>
                    void this.#act(
                      ctx,
                      m,
                      'award',
                      picked.map(c => c.personId),
                    ),
                  { main: true, disabled: !picked.length },
                )}
              </div>
              ${this.#cmd.failure()}`
          : html`<p class="ia-muted">${this.w('award.nobodyReady')}</p>`
      }
      ${
        nearly.length
          ? html`<details class="cr-nearly" open>
              <summary>${this.w('award.nearly', { n: nearly.length })}</summary>
              <ul class="ia-list">
                ${nearly.map(
                  c =>
                    html`<li class="ia-item">
                      <b>${this.#name(c)}</b>
                      <span class="ia-muted"
                        >${c.results
                          .filter(r => !r.met)
                          .map(r => `${this.criterionName(cat, r.criterion, m.outcomes)}: ${this.w('state.' + r.state)}`)
                          .join(' · ')}</span
                      >
                    </li>`,
                )}
              </ul>
            </details>`
          : nothing
      }
      ${
        done.length
          ? html`<details>
              <summary>${this.w('award.already', { n: done.length })}</summary>
              <ul class="ia-list">
                ${done.map(
                  c =>
                    html`<li class="ia-item ia-row p5-split">
                      <span>${this.#name(c)}</span
                      ><span class="ia-pill ${c.award?.state === 'issued' ? 'p5-ok' : 'p5-warn'}"
                        >${this.w('awardState.' + (c.award?.state ?? 'held'))}</span
                      >
                    </li>`,
                )}
              </ul>
            </details>`
          : nothing
      }`;
  }

  /* ---------- B · one student's evidence ---------- */

  #one(ctx: InstContext, cat: CredCatalogue, m: Micro): TemplateResult {
    const ev = this.#evidence?.person === this.#person ? this.#evidence : null;
    const e = ev?.e;
    const held = e?.award?.state === 'held' ? e.award : null;
    return html`${this.#finder.render(this, ctx, {
      id: 'cr-person',
      label: this.w('award.learner'),
      picked: id => id === this.#person,
      pick: p => {
        this.#person = p.id;
        this.requestUpdate();
      },
    })}
    ${
      !this.#person
        ? nothing
        : html`<h2 class="p5-h cr-evidence-of">${this.ctx?.people.name(this.#person) ?? this.t('inst.person.unnamed')}</h2>`
    }
    ${
      !this.#person
        ? nothing
        : ev?.error
          ? html`<p class="ia-err" role="alert">${this.explain(ev.error)}</p>`
          : !e
            ? html`<p class="ia-muted" role="status">${this.t('inst.state.loading')}</p>`
            : html`<ul class="ia-list cr-evidence">
                  ${e.results.map(
                    r =>
                      html`<li class="ia-item" data-index=${r.index}>
                        <span class="ia-row p5-split"><b>${this.criterion(cat, r.criterion, m.outcomes)}</b>${this.statePill(r)}</span>
                        <span class="ia-muted">${this.evidenceWords(r)}</span>
                      </li>`,
                  )}
                </ul>
                <div class="ia-actions">
                  ${
                    held
                      ? html`${this.btn(
                          'cr-one-confirm',
                          'check',
                          this.w('award.confirm'),
                          () => void this.#act(ctx, m, 'confirm', [held.id]),
                          {
                            main: true,
                          },
                        )}
                        ${this.btn('cr-one-decline', 'close', this.w('award.notYet'), () => void this.#act(ctx, m, 'decline', [held.id]))}`
                      : e.award && e.award.state === 'issued'
                        ? html`<span class="ia-pill p5-ok">${this.w('awardState.issued')}</span>`
                        : this.btn('cr-one-award', 'star', this.w('award.award'), () => void this.#act(ctx, m, 'award', [e.personId]), {
                            main: true,
                            disabled: !e.met,
                          })
                  }
                </div>
                ${this.#cmd.failure()}`
    }`;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    return html`<section class="ia-page ia-p5 cr-award">
      ${this.#data.render(this.i18n, ({ cat, m, candidates, held }) => {
        if (!m)
          return html`${this.failedHead()}
            <p class="ia-muted">${this.t('inst.state.notFound')}</p>`;
        const all = this.#all(candidates);
        return html`<div class="ia-head">
            <h1>${m.name}</h1>
            <a class="ia-btn cr-define" href=${c.href('cred.micro', { microId: m.id })}
              >${icon('edit')}<span>${this.w('award.define')}</span></a
            >
          </div>
          <p class="ia-muted">${m.criteria.map(x => this.criterion(cat, x, m.outcomes)).join(' · ')}</p>
          ${this.views('cred.award', [
            { key: 'review', label: this.w('view.review'), icon: 'regenerate' },
            { key: 'meets', label: this.w('view.meets'), icon: 'people' },
            { key: 'evidence', label: this.w('view.evidence'), icon: 'user' },
          ])}
          ${
            this.view === 'meets'
              ? this.#meets(c, cat, m, all)
              : this.view === 'evidence'
                ? this.#one(c, cat, m)
                : this.#review(c, cat, m, all, held)
          }
          ${this.view === 'evidence' ? nothing : this.#checked(c, m, all.length)}`;
      })}
    </section>`;
  }
}
