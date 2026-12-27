/**
 * #/inst/grad/whatif — what if (docs/adr/101, 103): the learner tries a change before making it — another programme, a
 * specialisation, courses planned — and nothing changes until they ask. The owner chose Change and compare (A: the change
 * on top, now and after side by side) and asked for Saved scenarios (B: a card each, to keep two or three and compare) as
 * another view.
 */
import { html, nothing, type TemplateResult } from 'lit';
import type { CredListScenariosOutput, CredWhatIfOutput } from '../../../contracts/generated/ops-sdk.ts';
import type { Explained } from '../../../contracts/graduation.ts';
import { icon } from '../../../ui/kit/icons.ts';
import { InstCommand, InstLoad } from '../../../ui/screens/inst/kit.ts';
import { GradScreen, loadGradCatalogue, type GradCatalogue } from './grad-kit.ts';

type Changes = CredListScenariosOutput['scenarios'][number]['changes'];
type Scenario = CredListScenariosOutput['scenarios'][number];

const flat = (e: Explained | undefined, out = new Map<string, Explained>()): Map<string, Explained> => {
  if (!e) return out;
  out.set(e.id, e);
  for (const k of e.children ?? []) flat(k, out);
  return out;
};

export class GradWhatIf extends GradScreen {
  #cmd = new InstCommand(this);
  #programme = '';
  #add = '';
  #planned = new Set<string>();
  #result: CredWhatIfOutput | null = null;
  #name = '';
  #data = new InstLoad(this, async ctx => {
    const tenantId = ctx.tenant.id;
    const [cat, audit, sc] = await Promise.all([
      loadGradCatalogue(ctx),
      ctx.ops.credCheckProgress({ tenantId }),
      ctx.ops.credListScenarios({ tenantId, evaluate: true }),
    ]);
    const mine = audit.audits[0]?.programmeId ?? '';
    if (!this.#programme) this.#programme = mine;
    return { cat, audit, mine, scenarios: sc.scenarios };
  });

  #changes(mine: string): Changes {
    return {
      ...(this.#programme && this.#programme !== mine ? { programmeId: this.#programme } : {}),
      ...(this.#add ? { addProgrammes: [this.#add] } : {}),
      ...(this.#planned.size ? { planned: [...this.#planned].map(courseId => ({ courseId })) } : {}),
    };
  }

  async #try(mine: string): Promise<void> {
    const c = this.ctx;
    if (!c) return;
    const changes = this.#changes(mine);
    const r = await this.#cmd.run('try', changes, () => c.ops.credWhatIf({ tenantId: c.tenant.id, changes }), this.explain);
    this.#result = r;
    this.requestUpdate();
  }

  #use(s: Changes, mine: string): void {
    this.#programme = s.programmeId ?? mine;
    this.#add = s.addProgrammes?.[0] ?? '';
    this.#planned = new Set((s.planned ?? []).map(x => x.courseId));
    this.view = 'compare';
    void this.#try(mine);
  }

  async #save(mine: string): Promise<void> {
    const c = this.ctx;
    const name = this.#name.trim();
    if (!c) return;
    if (!name) {
      this.#cmd.fail('save', this.w('whatif.needName'));
      return;
    }
    const changes = this.#changes(mine);
    const ok = await this.#cmd.run(
      'save',
      { name, changes },
      key => c.ops.credSaveScenario({ tenantId: c.tenant.id, name, changes }, { idempotencyKey: key }),
      this.explain,
    );
    if (ok) {
      c.toast(this.w('whatif.saved', { name }));
      this.#name = '';
      await this.#data.reload();
    }
  }

  async #delete(s: Scenario): Promise<void> {
    const c = this.ctx;
    if (!c) return;
    const ok = await this.#cmd.run(
      'delete',
      s.id,
      key =>
        c.ops.credSaveScenario({ tenantId: c.tenant.id, scenarioId: s.id, revision: s.revision, delete: true }, { idempotencyKey: key }),
      this.explain,
    );
    if (ok) await this.#data.reload();
  }

  #column(title: string, a: CredWhatIfOutput['now'], cls: string): TemplateResult {
    return html`<div class="ia-card ${cls}">
      <h3>${title}</h3>
      ${
        a.unavailable
          ? html`<span class="ia-muted">${this.w('audit.' + a.unavailable)}</span>`
          : html`<b>${a.met ? this.w('audit.met') : this.w('audit.left', { n: this.num(a.ectsLeft ?? 0) })}</b>
              <span class="ia-muted">${this.w('whatif.progress', { n: Math.round(a.progress / 100) })}</span>`
      }
    </div>`;
  }

  #compare(cat: GradCatalogue, mine: string, completed: ReadonlySet<string>): TemplateResult {
    const prog = cat.programmes.find(p => p.id === this.#programme) ?? cat.programmes.find(p => p.id === mine);
    const open = (prog?.courses ?? []).filter(x => !completed.has(x.courseId));
    const changed = () => {
      this.#cmd.clear();
      void this.#try(mine);
    };
    const r = this.#result;
    const after = flat(r?.after.tree as unknown as Explained | undefined);
    return html`<div class="p5-form gr-change">
        <div class="p5-cols">
          <div class="ia-field">
            <label for="gw-prog">${this.w('whatif.programme')}</label>
            <select
              id="gw-prog"
              @change=${(e: Event) => {
                this.#programme = (e.target as HTMLSelectElement).value;
                this.#planned.clear();
                changed();
              }}
            >
              ${cat.programmes.map(p => html`<option value=${p.id} ?selected=${p.id === this.#programme}>${p.name}${p.id === mine ? ' · ' + this.w('whatif.mine') : ''}</option>`)}
            </select>
          </div>
          <div class="ia-field">
            <label for="gw-add">${this.w('whatif.also')}</label>
            <select
              id="gw-add"
              @change=${(e: Event) => {
                this.#add = (e.target as HTMLSelectElement).value;
                changed();
              }}
            >
              <option value="">${this.w('whatif.none')}</option>
              ${cat.programmes.filter(p => p.id !== this.#programme).map(p => html`<option value=${p.id} ?selected=${p.id === this.#add}>${p.name}</option>`)}
            </select>
          </div>
        </div>
        ${
          open.length
            ? html`<fieldset class="gw-planned">
                <legend>${this.w('whatif.planned')}</legend>
                <div class="ia-row">
                  ${open.map(x => {
                    const c = cat.courses.get(x.courseId);
                    const on = this.#planned.has(x.courseId);
                    return html`<button
                      type="button"
                      class="ia-btn ia-view gw-course"
                      data-course=${c?.code ?? ''}
                      aria-pressed=${on ? 'true' : 'false'}
                      @click=${() => {
                        if (on) this.#planned.delete(x.courseId);
                        else this.#planned.add(x.courseId);
                        changed();
                      }}
                    >
                      ${icon(on ? 'check' : 'plus')}<span>${c?.code ?? '?'}</span>
                    </button>`;
                  })}
                </div>
              </fieldset>`
            : nothing
        }
      </div>
      ${this.#cmd.failure('try')}
      ${
        r
          ? html`<div class="p5-cols gw-result" aria-live="polite">
                ${this.#column(this.w('whatif.now'), r.now, 'gw-now')} ${this.#column(this.w('whatif.after'), r.after, 'gw-after')}
              </div>
              ${(() => {
                const ch = r.compare.filter(
                  x => x.changed && after.has(x.id) && x.id !== (r.after.tree as { id?: string } | undefined)?.id,
                );
                return ch.length
                  ? html`<ul class="ia-list gw-changed">
                      ${ch.map(x => {
                        const e = after.get(x.id);
                        return e
                          ? html`<li class="ia-item">
                              <b>${this.auditName(cat, e)}</b
                              ><span class="ia-muted">${e.met ? this.w('audit.done') : this.measureWords(e)}</span>
                            </li>`
                          : nothing;
                      })}
                    </ul>`
                  : html`<p class="ia-muted">${this.w('whatif.noChange')}</p>`;
              })()}
              <div class="ia-row gw-save">
                <label class="ia-vh" for="gw-name">${this.w('whatif.name')}</label>
                <input
                  id="gw-name"
                  maxlength="120"
                  placeholder=${this.w('whatif.name')}
                  .value=${this.#name}
                  @input=${(e: Event) => {
                    this.#name = (e.target as HTMLInputElement).value;
                    this.#cmd.clear();
                  }}
                />
                ${this.btn('gw-keep', 'bookmark', this.w('whatif.keep'), () => void this.#save(mine), { disabled: !!this.#cmd.busy })}
              </div>
              ${this.#cmd.failure('save')}`
          : this.#cmd.busy === 'try'
            ? html`<p class="ia-muted" role="status">${this.t('inst.state.loading')}</p>`
            : nothing
      }`;
  }

  #scenarios(
    cat: GradCatalogue,
    mine: string,
    scenarios: readonly Scenario[],
    now: { met: boolean; ectsLeft?: number; progress: number } | undefined,
  ): TemplateResult {
    const words = (s: Changes): string => {
      const parts: string[] = [];
      if (s.programmeId && s.programmeId !== mine) parts.push(cat.programmes.find(p => p.id === s.programmeId)?.name ?? '');
      for (const a of s.addProgrammes ?? []) parts.push('+ ' + (cat.programmes.find(p => p.id === a)?.name ?? ''));
      for (const x of s.planned ?? []) parts.push(cat.courses.get(x.courseId)?.code ?? '');
      return parts.filter(Boolean).join(' · ');
    };
    return html`<div class="p5-tiles gw-cards">
        ${
          now
            ? html`<div class="p5-tile gw-asnow">
                <b>${this.w('whatif.asNow')}</b
                ><span>${now.met ? this.w('audit.met') : this.w('audit.left', { n: this.num(now.ectsLeft ?? 0) })}</span>
              </div>`
            : nothing
        }
        ${scenarios.map(
          s =>
            html`<div class="p5-tile gw-card" data-scenario=${s.name}>
              <b>${s.name}</b>
              ${s.result ? html`<span>${s.result.met ? this.w('audit.met') : this.w('audit.left', { n: this.num(s.result.ectsLeft) })}</span>` : nothing}
              <span class="ia-muted">${words(s.changes) || this.w('whatif.noChanges')}</span>
              <span class="ia-row">
                ${this.btn('gw-open', 'forward', this.w('whatif.open'), () => {
                  this.#use(s.changes, mine);
                })}
                <button
                  type="button"
                  class="ia-btn p5-icon gw-delete"
                  aria-label=${this.w('whatif.delete', { name: s.name })}
                  @click=${() => void this.#delete(s)}
                >
                  ${icon('trash')}
                </button>
              </span>
            </div>`,
        )}
      </div>
      ${scenarios.length ? nothing : html`<p class="ia-muted">${this.w('whatif.noScenarios')}</p>`} ${this.#cmd.failure('delete')}
      ${this.btn('gw-new', 'plus', this.w('whatif.new'), () => {
        this.#use({}, mine);
      })}`;
  }

  override updated(): void {
    const v = this.#data.value;
    // the first look: the audit now, and after the change (none yet) — side by side once it answers
    if (v?.mine && !this.#result && !this.#cmd.busy && !this.#cmd.failed) void this.#try(v.mine);
  }

  override render(): TemplateResult {
    if (!this.ctx) return html``;
    return html`<section class="ia-page ia-p5 gr-whatif">
      <div class="ia-head"><h1>${this.w('whatif.title')}</h1></div>
      <p class="ia-muted">${this.w('whatif.lead')}</p>
      ${this.#data.render(
        this.i18n,
        ({ cat, audit, mine, scenarios }) => {
          const completed = new Set(audit.courses.filter(c => c.completed).map(c => c.courseId));
          return html`${this.views('grad.whatif', [
              { key: 'compare', label: this.w('view.compare'), icon: 'regenerate' },
              { key: 'scenarios', label: this.w('view.scenarios'), icon: 'cards' },
            ])}
            <div class="gw-view" data-view=${this.view}>
              ${this.view === 'scenarios' ? this.#scenarios(cat, mine, scenarios, audit.audits[0]) : this.#compare(cat, mine, completed)}
            </div>`;
        },
        { when: v => !v.mine, text: this.w('audit.noProgramme') },
      )}
    </section>`;
  }
}
