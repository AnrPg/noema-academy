/**
 * The teacher's screens of the area "assign" (docs/adr/035, 037, 039, 040, 041):
 *   AssignClasses  #/inst/assign?class=<id>          a class's assignments (the class chosen in a list), New
 *   AssignNew      #/inst/assign/new/:classId         a new draft: from items of a bank or a study pack, due time, points, late policy
 *   AssignItem     #/inst/assign/c/:classId/:assignmentId   one assignment: Claude's draft to review, publish (a person's
 *                  publish approves an AI draft), the rubric, the late policy, groups, peer review, the hand-ins
 */
import { html, nothing, type PropertyValues, type TemplateResult } from 'lit';
import { icon } from '../../../ui/kit/icons.ts';
import { InstLoad, personName } from '../../../ui/screens/inst/kit.ts';
import type { AssignFormGroupsOutput } from '../../../contracts/generated/ops-sdk.ts';
import { AsgScreen, localIn, maybe, toIso, type Assignment, type Rubric } from './inst-kit.ts';

type Policy = Assignment['latePolicy'];
const DAY = 86_400_000;

export class AssignClasses extends AsgScreen {
  #data = new InstLoad(this, async ctx => {
    const { spaces } = await ctx.ops.classListSpaces({ tenantId: ctx.tenant.id });
    const cls = spaces.find(s => s.id === ctx.query['class']) ?? spaces[0];
    const list = cls ? (await ctx.ops.assignListForClass({ tenantId: ctx.tenant.id, classId: cls.id })).assignments : [];
    return { spaces, cls, list: [...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt)) };
  });

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    return html`<section class="ia-page ia-asg">
      <h1>${this.t('inst.assign.classes.title')}</h1>
      ${this.#data.render(
        this.i18n,
        d =>
          html`<div class="ia-head">
              ${this.field(
                'asg-class',
                this.t('inst.assign.classes.class'),
                html`<select
                  id="asg-class"
                  @change=${(e: Event) => {
                    c.go(c.href('assign.classes', {}, { class: (e.target as HTMLSelectElement).value }));
                  }}
                >
                  ${d.spaces.map(s => html`<option value=${s.id} ?selected=${s.id === d.cls?.id}>${s.title}</option>`)}
                </select>`,
              )}
              ${d.cls ? html`<a class="ia-btn asg-main" href=${c.href('assign.new', { classId: d.cls.id })}>${icon('plus')}<span>${this.t('inst.assign.classes.new')}</span></a>` : nothing}
            </div>
            ${
              d.list.length
                ? html`<ul class="ia-list">
                    ${d.list.map(
                      a =>
                        html`<li>
                          <a class="ia-item" href=${c.href('assign.item', { classId: a.classId, assignmentId: a.id })}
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
                : html`<p class="ia-muted ia-state">${this.t('inst.assign.classes.empty')}</p>`
            }`,
        { when: d => !d.spaces.length, text: this.t('inst.assign.classes.noClass') },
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
    return { a, rubric };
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

  async #publish(): Promise<void> {
    const c = this.ctx;
    if (!c) return;
    const r = await this.act('publish', key => c.ops.assignPublish(this.#input(), { idempotencyKey: key }), 'inst.assign.item.published');
    if (r) void this.#data.reload();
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

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    return html`<section class="ia-page ia-asg">
      ${this.#data.render(this.i18n, ({ a, rubric }) => {
        const draft = a.status === 'draft';
        const ai = !!a.aiDraft && !a.aiDraft.approvedAt;
        return html`<div class="ia-head">
            <h1>${a.title}</h1>
            <span class="ia-row">${this.pills(a)}</span>
          </div>
          ${
            ai
              ? html`<div class="ia-card asg-aicard" role="note">
                  <p><b>${this.t('inst.assign.ai.title')}</b></p>
                  <p class="ia-muted">${this.t('inst.assign.ai.lead')}</p>
                </div>`
              : nothing
          }
          <div class="ia-card">
            <p>${this.t('inst.assign.due', { when: this.when(a.dueAt) })}</p>
            ${a.points ? html`<p class="ia-muted">${this.t('inst.assign.points', { n: a.points })}</p>` : nothing}
            <p class="ia-muted">${this.t('inst.assign.item.items', { n: a.source.items.length })}</p>
            ${a.instructions ? html`<p class="asg-quote">${a.instructions}</p>` : nothing}
            <div class="ia-actions">
              ${draft ? this.btn('publish', this.t(ai ? 'inst.assign.ai.approve' : 'inst.assign.item.publish'), () => void this.#publish(), { icon: 'send', main: true }) : nothing}
              ${
                draft
                  ? nothing
                  : html`<a class="ia-btn" href=${c.href('assign.work', { classId: a.classId, assignmentId: a.id })}
                      >${icon('list')}<span>${this.t('inst.assign.item.work')}</span></a
                    >`
              }
            </div>
            ${this.errOf('publish')}
          </div>
          ${this.#rubric(rubric)}
          <div class="ia-card">
            <h2>${this.t('inst.assign.late.title')}</h2>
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
          </div>
          <div class="ia-card">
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
          </div>
          ${
            draft
              ? nothing
              : html`<div class="ia-card">
                  <div class="ia-head">
                    <h2>${this.t('inst.assign.peer.title')}</h2>
                    <noema-tip topic=${this.t('inst.assign.peer.title')}>${this.t('inst.assign.peer.tip')}</noema-tip>
                  </div>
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
                            c.ops.assignAssignPeerReviews(
                              { ...this.#input(), perWork: this.#per, anonymous: this.#anon },
                              { idempotencyKey: key },
                            ),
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
                </div>`
          }`;
      })}
    </section>`;
  }
}
