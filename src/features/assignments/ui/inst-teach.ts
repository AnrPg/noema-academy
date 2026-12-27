/**
 * The teacher's screens of the area "assign" (docs/adr/035, 037, 039, 040, 041):
 *   AssignClasses  #/inst/assign?class=<id>          every class's assignments in one table with hand-in progress, a
 *                  filter by class (none: all classes), New (in the class chosen, else it asks which class)
 *   AssignNew      #/inst/assign/new/:classId         a new draft: from items of a bank or a study pack, due time, points, late policy
 *   AssignItem     #/inst/assign/c/:classId/:assignmentId   one assignment: Claude's draft to review, publish (a person's
 *                  publish approves an AI draft), the rubric, the late policy, groups, peer review, the hand-ins;
 *                  Publish on top, then the tabs Details · Rubric · Rules (late, groups, peer review) · Hand-ins
 */
import { html, nothing, type PropertyValues, type TemplateResult } from 'lit';
import { icon } from '../../../ui/kit/icons.ts';
import { InstLoad, instWord, personName } from '../../../ui/screens/inst/kit.ts';
import type { AssignCheckWorkloadOutput, AssignFormGroupsOutput } from '../../../contracts/generated/ops-sdk.ts';
import { AsgScreen, localIn, maybe, toIso, type Assignment, type Rubric } from './inst-kit.ts';

type Policy = Assignment['latePolicy'];
const DAY = 86_400_000;

/** how many hand-in lists are read at once (one assign.list_submissions per published assignment) */
const POOL = 6;

/** each item through `fn`, at most POOL at a time, in order */
async function pooled<T, R>(items: readonly T[], fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array<R>(items.length);
  let next = 0;
  const run = async (): Promise<void> => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i] as T);
    }
  };
  await Promise.all(Array.from({ length: Math.min(POOL, items.length) }, run));
  return out;
}

/** an assignment of the table with its class and its hand-ins (handed in of all not excused; null: not published or not read) */
interface Row {
  readonly a: Assignment;
  readonly cls: string;
  readonly handed: { readonly n: number; readonly all: number } | null;
}

export class AssignClasses extends AsgScreen {
  #data = new InstLoad(this, async ctx => {
    const tenantId = ctx.tenant.id;
    const { spaces } = await ctx.ops.classListSpaces({ tenantId });
    const cls = spaces.find(s => s.id === ctx.query['class']) ?? null;
    const lists = await Promise.all(
      (cls ? [cls] : spaces).map(async s =>
        (await ctx.ops.assignListForClass({ tenantId, classId: s.id })).assignments.map(a => ({ a, cls: s.title })),
      ),
    );
    const all = lists.flat().sort((x, y) => y.a.createdAt.localeCompare(x.a.createdAt));
    // the hand-ins of each published assignment (a learner excused from it is not counted, ADR 054); a list that cannot be read shows "—"
    const rows: Row[] = await pooled(all, async r => {
      if (r.a.status !== 'published') return { ...r, handed: null };
      try {
        const { submissions } = await ctx.ops.assignListSubmissions({ tenantId, assignmentId: r.a.id });
        return {
          ...r,
          handed: {
            n: submissions.filter(s => s.status === 'submitted').length,
            all: submissions.filter(s => !s.excused || s.status === 'submitted').length,
          },
        };
      } catch {
        return { ...r, handed: null };
      }
    });
    return { spaces, cls, rows };
  });

  #new(spaces: readonly { id: string; title: string }[], cls: { id: string } | null): TemplateResult | typeof nothing {
    const c = this.ctx;
    if (!c || !spaces.length) return nothing;
    const one = cls ?? (spaces.length === 1 ? spaces[0] : undefined);
    const label = html`${icon('plus')}<span>${this.t('inst.assign.classes.newShort')}</span>`;
    if (one)
      return html`<a
        class="ia-btn asg-main"
        aria-label=${this.t('inst.assign.classes.new')}
        href=${c.href('assign.new', { classId: one.id })}
        >${label}</a
      >`;
    // every class at once: New asks which class first
    return html`<details class="asg-menu">
      <summary class="ia-btn asg-main" aria-label=${this.t('inst.assign.classes.new')}>${label}</summary>
      <div class="asg-pop">
        <p class="ia-muted">${this.t('inst.assign.classes.pickClass')}</p>
        <ul class="ia-list">
          ${spaces.map(s => html`<li><a class="ia-item" href=${c.href('assign.new', { classId: s.id })}>${s.title}</a></li>`)}
        </ul>
      </div>
    </details>`;
  }

  #table(rows: readonly Row[], many: boolean): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const h = {
      title: this.t('inst.assign.classes.colTitle'),
      phase: this.t('inst.assign.classes.colPhase'),
      due: this.t('inst.assign.classes.colDue'),
      handed: this.t('inst.assign.classes.colHanded'),
    };
    return html`<table class="asg-t">
      <thead>
        <tr>
          <th scope="col">${h.title}</th>
          <th scope="col">${h.phase}</th>
          <th scope="col">${h.due}</th>
          <th scope="col">
            <span class="ia-row">${h.handed}<noema-tip topic=${h.handed}>${this.t('inst.assign.classes.handedTip')}</noema-tip></span>
          </th>
        </tr>
      </thead>
      <tbody>
        ${rows.map(({ a, cls, handed }) => {
          const pct = handed && handed.all ? Math.round((handed.n / handed.all) * 100) : 0;
          return html`<tr>
            <th scope="row">
              <a href=${c.href('assign.item', { classId: a.classId, assignmentId: a.id })}>${a.title}</a
              >${many ? html`<span class="ia-muted">${cls}</span>` : nothing}
            </th>
            <td data-l=${h.phase}><span class="ia-row">${this.pills(a)}</span></td>
            <td data-l=${h.due}>${this.when(a.dueAt)}</td>
            <td data-l=${h.handed}>
              ${
                handed
                  ? html`<span class="asg-prog"
                      ><span class="asg-meter" aria-hidden="true"><i style="inline-size:${pct}%"></i></span
                      ><span aria-label=${this.t('inst.assign.work.count', { n: handed.n, all: handed.all })}
                        >${this.t('inst.assign.classes.handed', { n: handed.n, all: handed.all })}</span
                      ></span
                    >`
                  : html`<span class="ia-muted" aria-label=${this.t('inst.assign.classes.noHanded')}>—</span>`
              }
            </td>
          </tr>`;
        })}
      </tbody>
    </table>`;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const d = this.#data.value;
    return html`<section class="ia-page ia-asg">
      <div class="ia-head">
        <h1>${this.t('inst.assign.classes.title')}</h1>
        ${
          d?.spaces.length
            ? html`<div class="ia-actions">
                <select
                  class="asg-filter"
                  aria-label=${instWord(this.i18n, c, 'class')}
                  @change=${(e: Event) => {
                    const v = (e.target as HTMLSelectElement).value;
                    c.go(c.href('assign.classes', {}, v ? { class: v } : {}));
                  }}
                >
                  <option value="" ?selected=${!d.cls}>${this.t('inst.assign.classes.all')}</option>
                  ${d.spaces.map(s => html`<option value=${s.id} ?selected=${s.id === d.cls?.id}>${s.title}</option>`)}
                </select>
                ${this.#new(d.spaces, d.cls)}
              </div>`
            : nothing
        }
      </div>
      ${this.#data.render(
        this.i18n,
        v =>
          v.rows.length
            ? this.#table(v.rows, !v.cls && v.spaces.length > 1)
            : html`<p class="ia-muted ia-state">${this.t(v.cls ? 'inst.assign.classes.empty' : 'inst.assign.classes.emptyAll')}</p>`,
        { when: v => !v.spaces.length, text: this.t('inst.assign.classes.noClass') },
      )}
    </section>`;
  }
}

export class AssignNew extends AsgScreen {
  policyOf: Policy = { kind: 'accept' };
  #src: 'bank' | 'pack' = 'bank';
  #v: Record<string, string> = {};

  protected override willUpdate(ch: PropertyValues): void {
    if (ch.has('ctx')) {
      this.fresh();
      this.policyOf = { kind: 'accept' };
      this.#v = { due: localIn(Date.now() + 7 * DAY) };
    }
  }

  #in(name: string, label: string, o: { type?: string; tip?: string; area?: boolean; need?: boolean } = {}): TemplateResult {
    const id = 'asg-new-' + name;
    const set = (e: Event): void => {
      this.#v[name] = (e.target as HTMLInputElement).value;
    };
    return this.field(
      id,
      label,
      o.area
        ? html`<textarea id=${id} maxlength="20000" .value=${this.#v[name] ?? ''} @input=${set}></textarea>`
        : html`<input id=${id} type=${o.type ?? 'text'} ?required=${!!o.need} .value=${this.#v[name] ?? ''} @input=${set} />`,
      o.tip,
    );
  }

  async #save(): Promise<void> {
    const c = this.ctx,
      v = this.#v;
    const classId = c?.params['classId'];
    if (!c || !classId) return;
    const title = (v['title'] ?? '').trim();
    if (!title || !v['due']) {
      this.fail('save', this.t('inst.assign.new.missing'));
      return;
    }
    const points = Number(v['points']);
    const base = {
      tenantId: c.tenant.id,
      classId,
      title,
      dueAt: toIso(v['due']),
      latePolicy: this.policyOf,
      ...(v['instructions']?.trim() ? { instructions: v['instructions'].trim() } : {}),
      ...(points > 0 ? { points } : {}),
    };
    const list = (s: string | undefined): string[] =>
      (s ?? '')
        .split(/[\s,]+/)
        .map(x => x.trim())
        .filter(Boolean);
    const made = await this.act(
      'save',
      key =>
        this.#src === 'bank'
          ? c.ops.assignCreateFromBank({ ...base, items: list(v['items']) }, { idempotencyKey: key })
          : c.ops.assignCreateFromPack(
              {
                ...base,
                packId: (v['pack'] ?? '').trim(),
                ...(Number(v['chapter']) > 0 ? { chapter: Number(v['chapter']) } : {}),
                ...(v['section']?.trim() ? { section: v['section'].trim() } : {}),
              },
              { idempotencyKey: key },
            ),
      undefined,
      [this.#src, v],
    );
    if (made) c.go(c.href('assign.item', { classId, assignmentId: made.id }));
  }

  override render(): TemplateResult {
    if (!this.ctx) return html``;
    return html`<section class="ia-page ia-asg">
      <h1>${this.t('inst.assign.new.title')}</h1>
      <p class="ia-muted">${this.t('inst.assign.new.lead')}</p>
      <div class="ia-card">
        ${this.#in('title', this.t('inst.assign.new.name'), { need: true })}
        ${this.#in('instructions', this.t('inst.assign.new.instructions'), { area: true })}
        <div class="asg-grid">
          ${this.#in('due', this.t('inst.assign.new.due'), { type: 'datetime-local', need: true })}
          ${this.#in('points', this.t('inst.assign.new.points'), { type: 'number', tip: this.t('inst.assign.new.pointsTip') })}
        </div>
        ${this.lateFields('asg-new-late', this.policyOf, p => {
          this.policyOf = p;
          this.requestUpdate();
        })}
        ${this.field(
          'asg-new-src',
          this.t('inst.assign.new.source'),
          html`<select
            id="asg-new-src"
            @change=${(e: Event) => {
              this.#src = (e.target as HTMLSelectElement).value === 'pack' ? 'pack' : 'bank';
              this.requestUpdate();
            }}
          >
            <option value="bank" ?selected=${this.#src === 'bank'}>${this.t('inst.assign.new.bank')}</option>
            <option value="pack" ?selected=${this.#src === 'pack'}>${this.t('inst.assign.new.pack')}</option>
          </select>`,
        )}
        ${
          this.#src === 'bank'
            ? this.#in('items', this.t('inst.assign.new.items'), { tip: this.t('inst.assign.new.itemsTip') })
            : html`<div class="asg-grid">
                ${this.#in('pack', this.t('inst.assign.new.packId'))}
                ${this.#in('chapter', this.t('inst.assign.new.chapter'), { type: 'number' })}
                ${this.#in('section', this.t('inst.assign.new.section'))}
              </div>`
        }
        <div class="ia-actions">
          ${this.btn('save', this.t('inst.assign.new.save'), () => void this.#save(), { icon: 'check', main: true })}
        </div>
        ${this.errOf('save')}
      </div>
    </section>`;
  }
}

interface Item {
  readonly a: Assignment;
  readonly rubric: Rubric | null;
  readonly handed: { readonly n: number; readonly all: number } | null;
}
type Crit = { id: string; title: string; levels: { id: string; label: string; points: number }[] };

export class AssignItem extends AsgScreen {
  policyOf: Policy = { kind: 'accept' };
  #edit: Crit[] | null = null;
  #groups: AssignFormGroupsOutput['groups'] | null = null;
  #size = 3;
  #per = 2;
  #anon = true;
  #reviews: number | null = null;
  #tab = 'details';
  /** the load warning shown after Publish (null: none) */
  #over: { check: AssignCheckWorkloadOutput; others: ReadonlyMap<string, { title: string; minutes?: number; kind: string }[]> } | null =
    null;
  #estimate = '';
  #kind: 'homework' | 'test' = 'homework';
  #editEstimate = false;
  #data = new InstLoad(this, async (ctx): Promise<Item> => {
    const id = ctx.params['assignmentId'] ?? '',
      classId = ctx.params['classId'] ?? '';
    const [{ assignments }, rubric] = await Promise.all([
      ctx.ops.assignListForClass({ tenantId: ctx.tenant.id, classId }),
      maybe(ctx.ops.assignGetRubric({ tenantId: ctx.tenant.id, assignmentId: id })),
    ]);
    const a = assignments.find(x => x.id === id);
    if (!a) throw Object.assign(new Error('not found'), { code: 'state.not_found', params: { entity: 'assignment' } });
    this.policyOf = a.latePolicy;
    // the Hand-ins tab's count (a learner excused from it is not counted); not read: the tab only links to the list
    const handed =
      a.status === 'published'
        ? await ctx.ops.assignListSubmissions({ tenantId: ctx.tenant.id, assignmentId: id }).then(
            ({ submissions }) => ({
              n: submissions.filter(s => s.status === 'submitted').length,
              all: submissions.filter(s => !s.excused || s.status === 'submitted').length,
            }),
            () => null,
          )
        : null;
    return { a, rubric, handed };
  });

  protected override willUpdate(ch: PropertyValues): void {
    if (ch.has('ctx')) {
      this.fresh();
      this.#edit = null;
      this.#groups = null;
      this.#reviews = null;
    }
  }

  #input(): { tenantId: string; assignmentId: string } {
    return { tenantId: this.ctx?.tenant.id ?? '', assignmentId: this.ctx?.params['assignmentId'] ?? '' };
  }

  /**
   * Publish (the owner's choice A of the homework load, docs/adr/086): the load is checked first; over a limit, the
   * warning shows which days and what else is due then, with Publish anyway (acknowledged, recorded) or a shorter
   * estimate; otherwise it is published at once.
   */
  async #publish(anyway = false): Promise<void> {
    const c = this.ctx;
    if (!c) return;
    if (!anyway) {
      const check = await this.act('publish', () => c.ops.assignCheckWorkload(this.#input()));
      if (!check) return;
      if (check.overLimit || check.needsAcknowledgement) return this.#warn(check);
    }
    const r = await this.act(
      'publish',
      key => c.ops.assignPublish({ ...this.#input(), ...(anyway ? { acknowledgeOverLimit: true } : {}) }, { idempotencyKey: key }),
      anyway ? 'inst.assign.load.publishedAnyway' : 'inst.assign.item.published',
      { anyway },
    );
    if (r) {
      this.#over = null;
      void this.#data.reload();
    } else if (!anyway) {
      // refused over a limit that came after the check: check again and warn
      const again = await this.act('publish', () => c.ops.assignCheckWorkload(this.#input()));
      if (again?.overLimit) void this.#warn(again);
    }
  }

  /** the warning: the days over a limit and the other work due then (from the class's load calendar) */
  async #warn(check: AssignCheckWorkloadOutput): Promise<void> {
    const c = this.ctx;
    if (!c) return;
    const days = [...check.days].sort();
    const first = days[0];
    let others = new Map<string, { title: string; minutes?: number; kind: string }[]>();
    if (first) {
      const span = Math.min(42, Math.max(1, (Date.parse(days[days.length - 1] ?? first) - Date.parse(first)) / 86_400_000 + 1));
      const load = await c.ops
        .assignGetClassLoad({ tenantId: c.tenant.id, classId: c.params['classId'] ?? '', from: first, days: span })
        .catch(() => null);
      const id = c.params['assignmentId'];
      others = new Map(
        days.map(day => {
          const seen = new Map<string, { title: string; minutes?: number; kind: string }>();
          for (const l of load?.learners ?? [])
            for (const d of l.days)
              if (d.day === day)
                for (const i of d.items)
                  if (i.assignmentId !== id)
                    seen.set(i.assignmentId ?? i.classId + i.kind + String(i.minutes), {
                      title: i.title ?? this.t('inst.assign.load.otherWork', { classWord: instWord(this.i18n, this.ctx, 'class', true) }),
                      kind: i.kind,
                      ...(i.minutes ? { minutes: i.minutes } : {}),
                    });
          return [day, [...seen.values()]] as const;
        }),
      );
    }
    this.#over = { check, others };
    this.#estimate = check.estimatedMinutes ? String(check.estimatedMinutes) : '';
    this.requestUpdate();
    void this.updateComplete.then(() => this.querySelector<HTMLElement>('.asg-loadwarn')?.focus());
  }

  async #saveEstimate(recheck: boolean): Promise<void> {
    const c = this.ctx;
    if (!c) return;
    const n = Math.round(Number(this.#estimate));
    const minutes = this.#estimate.trim() && n > 0 ? n : null;
    const r = await this.act(
      'estimate',
      key => c.ops.assignSetEstimate({ ...this.#input(), estimatedMinutes: minutes, workKind: this.#kind }, { idempotencyKey: key }),
      'inst.assign.saved',
      { minutes, kind: this.#kind },
    );
    if (!r) return;
    if (recheck) {
      this.#over = null;
      await this.#publish();
    } else void this.#data.reload();
  }

  #warning(): TemplateResult | typeof nothing {
    const o = this.#over;
    if (!o) return nothing;
    const k = o.check;
    const day = (d: string): string =>
      this.i18n.format.date(d + 'T12:00:00Z', { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'UTC' });
    const min = (n: number): string => this.t('inst.assign.load.min', { n });
    return html`<div class="ia-card asg-loadwarn" role="alert" tabindex="-1">
      <p><b>${icon('alert')} ${this.t('inst.assign.load.warning', { learners: k.learnersOver, days: k.days.length })}</b></p>
      <p class="ia-muted">
        ${this.i18n.format.list(
          k.measures.map(m => this.t('inst.assign.load.measure.' + m)),
          { type: 'unit' },
        )}
      </p>
      <ul class="asg-loaddays">
        ${[...k.days].sort().map(d => {
          const worst = k.conflicts.filter(x => x.day === d).sort((a, b) => b.value - b.limit - (a.value - a.limit))[0];
          const others = o.others.get(d) ?? [];
          return html`<li>
            <b>${day(d)}</b
            >${worst && worst.measure.startsWith('minutes') ? html` · ${this.t('inst.assign.load.wouldBe', { n: worst.value, limit: worst.limit })}` : nothing}
            ${
              others.length
                ? html`<ul>
                    ${others.map(x => html`<li>${x.title} · ${this.t('inst.assign.load.kind.' + x.kind)} · ${x.minutes ? min(x.minutes) : this.t('inst.assign.load.noEstimate')}</li>`)}
                    <li>
                      ${this.t('inst.assign.load.thisOne')} ·
                      ${k.estimatedMinutes ? min(k.estimatedMinutes) : this.t('inst.assign.load.noEstimate')}
                    </li>
                  </ul>`
                : nothing
            }
          </li>`;
        })}
      </ul>
      ${this.field(
        'asg-shorter',
        this.t('inst.assign.load.shorten'),
        html`<input
          id="asg-shorter"
          type="number"
          min="1"
          max="1440"
          .value=${this.#estimate}
          @input=${(e: Event) => {
            this.#estimate = (e.target as HTMLInputElement).value;
          }}
        />`,
      )}
      ${this.errOf('estimate')}
      <div class="ia-actions">
        ${this.btn('estimate', this.t('inst.assign.load.saveShorter'), () => void this.#saveEstimate(true), { icon: 'check' })}
        ${this.btn('publish', this.t('inst.assign.load.publishAnyway'), () => void this.#publish(true), { icon: 'send', main: true })}
        ${this.btn(
          'back',
          this.t('inst.assign.load.notNow'),
          () => {
            this.#over = null;
            this.requestUpdate();
          },
          { icon: 'close' },
        )}
      </div>
      <p class="ia-muted">${this.t('inst.assign.load.recorded')}</p>
    </div>`;
  }

  /** the expected time and the kind of work (what the homework load counts), in the Details tab */
  #estimateField(a: Assignment): TemplateResult {
    const now = a.estimatedMinutes ? this.t('inst.assign.load.min', { n: a.estimatedMinutes }) : this.t('inst.assign.load.noEstimate');
    if (!this.#editEstimate)
      return html`<p class="ia-row">
        <span class="ia-muted"
          >${this.t('inst.assign.load.expected')}: ${now} · ${this.t('inst.assign.load.kind.' + (a.workKind ?? 'homework'))}</span
        >
        ${this.btn(
          'estimate',
          this.t('inst.assign.load.change'),
          () => {
            this.#editEstimate = true;
            this.#estimate = a.estimatedMinutes ? String(a.estimatedMinutes) : '';
            this.#kind = a.workKind ?? 'homework';
          },
          { icon: 'edit' },
        )}
      </p>`;
    return html`<div class="asg-stack asg-estimate">
      ${this.field(
        'asg-est',
        this.t('inst.assign.load.expected'),
        html`<input
          id="asg-est"
          type="number"
          min="1"
          max="1440"
          .value=${this.#estimate}
          @input=${(e: Event) => (this.#estimate = (e.target as HTMLInputElement).value)}
        />`,
      )}
      ${this.field(
        'asg-kind',
        this.t('inst.assign.load.kindLabel'),
        html`<select id="asg-kind" @change=${(e: Event) => (this.#kind = (e.target as HTMLSelectElement).value as 'homework' | 'test')}>
          ${(['homework', 'test'] as const).map(x => html`<option value=${x} ?selected=${x === this.#kind}>${this.t('inst.assign.load.kind.' + x)}</option>`)}
        </select>`,
      )}
      ${this.errOf('estimate')}
      <div class="ia-actions">
        ${this.btn('estimate', this.t('inst.assign.save'), () => void this.#saveEstimate(false).then(() => (this.#editEstimate = false)), { icon: 'check', main: true })}
      </div>
    </div>`;
  }

  async #saveRubric(): Promise<void> {
    const c = this.ctx,
      e = this.#edit;
    if (!c || !e) return;
    const r = await this.act(
      'rubric',
      key => c.ops.assignSetRubric({ ...this.#input(), criteria: e }, { idempotencyKey: key }),
      'inst.assign.saved',
      e,
    );
    if (r) {
      this.#edit = null;
      void this.#data.reload();
    }
  }

  #rubricEditor(): TemplateResult {
    const e = this.#edit ?? [];
    const up = (): void => {
      this.requestUpdate();
    };
    const val = (ev: Event): string => (ev.target as HTMLInputElement).value;
    let n = 0;
    const next = (p: string, list: readonly { id: string }[]): string => {
      while (list.some(x => x.id === p + String(++n)));
      return p + String(n);
    };
    return html`${e.map(
        (cr, i) =>
          html`<fieldset class="asg-crit">
            <legend>${this.t('inst.assign.rubric.criterion', { n: i + 1 })}</legend>
            ${this.field(
              `asg-cr-${String(i)}`,
              this.t('inst.assign.rubric.critTitle'),
              html`<input id="asg-cr-${String(i)}" maxlength="200" .value=${cr.title} @input=${(ev: Event) => (cr.title = val(ev))} />`,
            )}
            ${cr.levels.map(
              (l, j) =>
                html`<div class="asg-grid">
                  ${this.field(
                    `asg-lv-${String(i)}-${String(j)}`,
                    this.t('inst.assign.rubric.level', { n: j + 1 }),
                    html`<input
                      id="asg-lv-${String(i)}-${String(j)}"
                      maxlength="120"
                      .value=${l.label}
                      @input=${(ev: Event) => (l.label = val(ev))}
                    />`,
                  )}
                  ${this.field(
                    `asg-pt-${String(i)}-${String(j)}`,
                    this.t('inst.assign.rubric.levelPoints'),
                    html`<input
                      id="asg-pt-${String(i)}-${String(j)}"
                      type="number"
                      min="0"
                      step="0.5"
                      .value=${String(l.points)}
                      @input=${(ev: Event) => (l.points = Math.max(0, Math.round(Number(val(ev)) * 2) / 2 || 0))}
                    />`,
                  )}
                </div>`,
            )}
            <div class="ia-actions">
              ${this.btn(
                '',
                this.t('inst.assign.rubric.addLevel'),
                () => {
                  cr.levels.push({ id: next('l', cr.levels), label: '', points: 0 });
                  up();
                },
                { icon: 'plus', off: cr.levels.length >= 10 },
              )}
              ${this.btn(
                '',
                this.t('inst.assign.rubric.removeLevel'),
                () => {
                  cr.levels.pop();
                  up();
                },
                { icon: 'minus', off: cr.levels.length <= 2 },
              )}
              ${this.btn(
                '',
                this.t('inst.assign.rubric.removeCriterion'),
                () => {
                  e.splice(i, 1);
                  up();
                },
                { icon: 'trash' },
              )}
            </div>
          </fieldset>`,
      )}
      <div class="ia-actions">
        ${this.btn(
          '',
          this.t('inst.assign.rubric.addCriterion'),
          () => {
            e.push({
              id: next('c', e),
              title: '',
              levels: [
                { id: 'l1', label: '', points: 0 },
                { id: 'l2', label: '', points: 1 },
              ],
            });
            up();
          },
          { icon: 'plus', off: e.length >= 30 },
        )}
        ${this.btn('rubric', this.t('inst.assign.rubric.save'), () => void this.#saveRubric(), { icon: 'check', main: true, off: !e.length })}
        ${this.btn('', this.t('inst.assign.cancel'), () => {
          this.#edit = null;
          up();
        })}
      </div>
      ${this.errOf('rubric')}`;
  }

  #rubric(r: Rubric | null): TemplateResult {
    return html`<div class="ia-card">
      <div class="ia-head">
        <h2>${this.t('inst.assign.rubric.title')}</h2>
        ${
          this.#edit
            ? nothing
            : this.btn(
                '',
                this.t(r ? 'inst.assign.rubric.edit' : 'inst.assign.rubric.add'),
                () => {
                  this.#edit = r
                    ? r.criteria.map(c => ({
                        id: c.id,
                        title: c.title,
                        levels: c.levels.map(l => ({ id: l.id, label: l.label, points: l.points })),
                      }))
                    : [
                        {
                          id: 'c1',
                          title: '',
                          levels: [
                            { id: 'l1', label: '', points: 0 },
                            { id: 'l2', label: '', points: 1 },
                          ],
                        },
                      ];
                  this.requestUpdate();
                },
                { icon: 'edit' },
              )
        }
      </div>
      ${
        this.#edit
          ? this.#rubricEditor()
          : r
            ? html`<p class="ia-muted">${this.t('inst.assign.rubric.max', { n: r.maxPoints })}</p>
                <ul class="ia-list">
                  ${r.criteria.map(c => html`<li><b>${c.title}</b> <span class="ia-muted">${this.i18n.format.list(c.levels.map(l => `${l.label} (${String(l.points)})`))}</span></li>`)}
                </ul>`
            : html`<p class="ia-muted">${this.t('inst.assign.rubric.none')}</p>`
      }
    </div>`;
  }

  #late(c: NonNullable<AssignItem['ctx']>): TemplateResult {
    return html`<div class="ia-card">
      <div class="ia-head">
        <h2>${this.t('inst.assign.late.title')}</h2>
      </div>
      ${this.lateFields('asg-late', this.policyOf, p => {
        this.policyOf = p;
        this.requestUpdate();
      })}
      <div class="ia-actions">
        ${this.btn(
          'late',
          this.t('inst.assign.save'),
          () =>
            void this.act(
              'late',
              key => c.ops.assignSetLatePolicy({ ...this.#input(), policy: this.policyOf }, { idempotencyKey: key }),
              'inst.assign.saved',
              this.policyOf,
            ),
        )}
      </div>
      ${this.errOf('late')}
    </div>`;
  }

  #groupsCard(c: NonNullable<AssignItem['ctx']>): TemplateResult {
    return html`<div class="ia-card">
      <div class="ia-head">
        <h2>${this.t('inst.assign.groups.title')}</h2>
        <noema-tip topic=${this.t('inst.assign.groups.title')}>${this.t('inst.assign.groups.tip')}</noema-tip>
      </div>
      ${this.field(
        'asg-size',
        this.t('inst.assign.groups.size'),
        html`<input
          id="asg-size"
          type="number"
          min="1"
          max="10"
          .value=${String(this.#size)}
          @change=${(e: Event) => {
            this.#size = Math.max(1, Math.min(10, Math.round(Number((e.target as HTMLInputElement).value) || 1)));
          }}
        />`,
      )}
      <div class="ia-actions">
        ${this.btn(
          'groups',
          this.t('inst.assign.groups.form'),
          async () => {
            const r = await this.act(
              'groups',
              key => c.ops.assignFormGroups({ ...this.#input(), size: this.#size }, { idempotencyKey: key }),
              'inst.assign.saved',
              this.#size,
            );
            if (r) {
              await c.people.load(r.groups.flatMap(g => g.members));
              this.#groups = r.groups;
            }
          },
          { icon: 'people' },
        )}
        ${this.btn('ungroup', this.t('inst.assign.groups.end'), async () => {
          const r = await this.act(
            'ungroup',
            key => c.ops.assignFormGroups({ ...this.#input(), groups: [] }, { idempotencyKey: key }),
            'inst.assign.saved',
          );
          if (r) this.#groups = r.groups;
        })}
      </div>
      ${this.errOf('groups')}${this.errOf('ungroup')}
      ${
        this.#groups
          ? html`<ul class="ia-list">
              ${this.#groups.map(g => html`<li class="ia-muted"><b>${g.name ?? this.t('inst.assign.groups.n', { n: g.number })}</b> ${this.i18n.format.list(g.members.map(m => personName(c, this.t.bind(this), m)))}</li>`)}
            </ul>`
          : nothing
      }
    </div>`;
  }

  #peer(c: NonNullable<AssignItem['ctx']>, draft: boolean): TemplateResult {
    const head = html`<div class="ia-head">
      <h2>${this.t('inst.assign.peer.title')}</h2>
      <noema-tip topic=${this.t('inst.assign.peer.title')}>${this.t('inst.assign.peer.tip')}</noema-tip>
    </div>`;
    // peer reviews are assigned among hand-ins: only once the assignment is published
    if (draft)
      return html`<div class="ia-card">
        ${head}
        <p class="ia-muted">${this.t('inst.assign.peer.later')}</p>
      </div>`;
    return html`<div class="ia-card">
      ${head}
      <div class="asg-grid">
        ${this.field(
          'asg-per',
          this.t('inst.assign.peer.perWork'),
          html`<select id="asg-per" @change=${(e: Event) => (this.#per = Number((e.target as HTMLSelectElement).value))}>
            ${[1, 2, 3, 4, 5].map(n => html`<option value=${n} ?selected=${n === this.#per}>${this.i18n.format.number(n)}</option>`)}
          </select>`,
        )}
        <label class="asg-check"
          ><input
            type="checkbox"
            .checked=${this.#anon}
            @change=${(e: Event) => (this.#anon = (e.target as HTMLInputElement).checked)}
          />${this.t('inst.assign.peer.anonymous')}</label
        >
      </div>
      <div class="ia-actions">
        ${this.btn(
          'peer',
          this.t('inst.assign.peer.assign'),
          async () => {
            const r = await this.act(
              'peer',
              key =>
                c.ops.assignAssignPeerReviews({ ...this.#input(), perWork: this.#per, anonymous: this.#anon }, { idempotencyKey: key }),
              undefined,
              [this.#per, this.#anon],
            );
            if (r) this.#reviews = r.reviews;
          },
          { icon: 'people' },
        )}
      </div>
      ${this.errOf('peer')}
      ${this.#reviews !== null ? html`<p role="status">${this.t('inst.assign.peer.done', { n: this.#reviews })}</p>` : nothing}
    </div>`;
  }

  #work(c: NonNullable<AssignItem['ctx']>, a: Assignment, handed: Item['handed']): TemplateResult {
    if (a.status === 'draft') return html`<p class="ia-muted ia-state">${this.t('inst.assign.item.workLater')}</p>`;
    const pct = handed && handed.all ? Math.round((handed.n / handed.all) * 100) : 0;
    return html`<div class="ia-card">
      ${
        handed
          ? html`<p class="asg-prog">
              <span class="asg-meter" aria-hidden="true"><i style="inline-size:${pct}%"></i></span
              ><span>${this.t('inst.assign.work.count', { n: handed.n, all: handed.all })}</span>
            </p>`
          : nothing
      }
      <div class="ia-actions">
        <a class="ia-btn asg-main" href=${c.href('assign.work', { classId: a.classId, assignmentId: a.id })}
          >${icon('list')}<span>${this.t('inst.assign.item.openWork')}</span></a
        >
      </div>
    </div>`;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    return html`<section class="ia-page ia-asg">
      ${this.#data.render(this.i18n, ({ a, rubric, handed }) => {
        const draft = a.status === 'draft';
        const ai = !!a.aiDraft && !a.aiDraft.approvedAt;
        const tabs = [
          { id: 'details', label: this.t('inst.assign.item.tabDetails') },
          { id: 'rubric', label: this.t('inst.assign.rubric.title') },
          { id: 'rules', label: this.t('inst.assign.item.tabRules') },
          { id: 'work', label: this.t('inst.assign.item.work') },
        ];
        return html`<div class="ia-head">
            <div class="asg-title">
              <h1>${a.title}</h1>
              <span class="ia-row">${this.pills(a)}</span>
            </div>
            ${draft ? this.btn('publish', this.t(ai ? 'inst.assign.ai.approve' : 'inst.assign.item.publish'), () => void this.#publish(), { icon: 'send', main: true }) : nothing}
          </div>
          ${this.errOf('publish')} ${this.#warning()}
          ${
            ai
              ? html`<div class="ia-card asg-aicard" role="note">
                  <p><b>${this.t('inst.assign.ai.title')}</b></p>
                  <p class="ia-muted">${this.t('inst.assign.ai.lead')}</p>
                </div>`
              : nothing
          }
          <noema-tabs
            class="asg-tabs"
            label=${this.t('inst.assign.item.tabs')}
            .tabs=${tabs}
            selected=${this.#tab}
            @noema-change=${(e: CustomEvent<{ id: string }>) => {
              this.#tab = e.detail.id;
            }}
          >
            <div slot="details" class="ia-card">
              <p>${this.t('inst.assign.due', { when: this.when(a.dueAt) })}</p>
              ${a.points ? html`<p class="ia-muted">${this.t('inst.assign.points', { n: a.points })}</p>` : nothing}
              <p class="ia-muted">${this.t('inst.assign.item.items', { n: a.source.items.length })}</p>
              ${a.instructions ? html`<p class="asg-quote">${a.instructions}</p>` : nothing} ${this.#estimateField(a)}
            </div>
            <div slot="rubric">${this.#rubric(rubric)}</div>
            <div slot="rules" class="asg-stack">${this.#late(c)}${this.#groupsCard(c)}${this.#peer(c, draft)}</div>
            <div slot="work">${this.#work(c, a, handed)}</div>
          </noema-tabs>`;
      })}
    </section>`;
  }
}
