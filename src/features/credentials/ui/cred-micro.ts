/**
 * #/inst/cred/micro/<id|new> — a micro-credential's definition (docs/adr/104, 103). The owner chose Form from outcomes (A:
 * the name, the outcomes it certifies ticked with the level each needs, the ECTS, the formats) and asked for the other two
 * as views: Badge preview beside (B: the badge as the learner will see it next to the form) and From a module or Roadmap
 * (C: pick a module or a Roadmap; its outcomes fill in — cred.list_micro suggest — and you trim). How it is awarded,
 * Save, Award and Retire are the same in every view.
 */
import { html, nothing, type TemplateResult } from 'lit';
import { AWARD_MODES, type AwardMode } from '../../../contracts/credentials.ts';
import { TRANSCRIPT_LANGUAGES, type TranscriptLanguage } from '../../../contracts/graduation.ts';
import { icon } from '../../../ui/kit/icons.ts';
import { InstCommand, InstLoad, instTip } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import { CredScreen, loadCredCatalogue, type CredCatalogue, type Criterion, type Micro, type Outcome } from './cred-kit.ts';

type Source = Micro['source'];
type Format = 'pdf' | 'ob3' | 'edc';
interface Draft {
  name: string;
  description: string;
  source: Source;
  criteria: Criterion[];
  awardMode: AwardMode;
  ects: string;
  eqfLevel: string;
  language: TranscriptLanguage;
  formats: Format[];
}
interface Roadmap {
  readonly id: string;
  readonly title: string;
}

const blank = (lang: TranscriptLanguage): Draft => ({
  name: '',
  description: '',
  source: { kind: 'outcomes' },
  criteria: [],
  awardMode: 'review',
  ects: '',
  eqfLevel: '',
  language: lang,
  formats: ['ob3', 'pdf'],
});

export class CredMicro extends CredScreen {
  static override properties = { ...CredScreen.properties, d: { state: true } };
  declare d: Draft | null;
  #cmd = new InstCommand(this);
  #micro: Micro | null = null;
  #known: Outcome[] = [];
  #roadmaps: Roadmap[] | null = null;
  #data = new InstLoad(this, async ctx => {
    const id = ctx.params['microId'] ?? 'new';
    const [cat, list] = await Promise.all([
      loadCredCatalogue(ctx, this.t('inst.person.unnamed'), { outcomes: true }),
      id === 'new' ? Promise.resolve(null) : ctx.ops.credListMicro({ tenantId: ctx.tenant.id, microId: id }),
    ]);
    this.#micro = list?.micros.find(m => m.id === id) ?? null;
    this.#known = [...(this.#micro?.outcomes ?? [])];
    const m = this.#micro;
    this.d = m
      ? {
          name: m.name,
          description: m.description ?? '',
          source: m.source,
          criteria: [...m.criteria],
          awardMode: m.awardMode,
          ects: m.ects ? String(m.ects) : '',
          eqfLevel: m.eqfLevel ? String(m.eqfLevel) : '',
          language: m.language,
          formats: [...m.formats],
        }
      : blank(this.#lang());
    return { cat, missing: id !== 'new' && !m };
  });

  constructor() {
    super();
    this.d = null;
  }

  #lang(): TranscriptLanguage {
    const l = this.i18n.locale().split('-')[0] ?? 'en';
    return (TRANSCRIPT_LANGUAGES as readonly string[]).includes(l) ? (l as TranscriptLanguage) : 'en';
  }

  #set(p: Partial<Draft>): void {
    if (this.d) this.d = { ...this.d, ...p };
  }

  #has(outcomeId: string): Criterion | undefined {
    return this.d?.criteria.find(c => c.kind === 'outcome' && c.outcomeId === outcomeId);
  }

  #toggle(outcomeId: string, on: boolean): void {
    const d = this.d;
    if (!d) return;
    const rest = d.criteria.filter(c => !(c.kind === 'outcome' && c.outcomeId === outcomeId));
    this.#set({ criteria: on ? [...rest, { kind: 'outcome', outcomeId, min: 'mastered' }] : rest });
  }

  #level(outcomeId: string, min: 'mastered' | 'developing'): void {
    const d = this.d;
    if (!d) return;
    this.#set({ criteria: d.criteria.map(c => (c.kind === 'outcome' && c.outcomeId === outcomeId ? { ...c, min } : c)) });
  }

  async #save(ctx: InstContext, status?: 'active' | 'retired'): Promise<void> {
    const d = this.d;
    if (!d) return;
    const m = this.#micro;
    const ects = Number(d.ects);
    const eqf = Number(d.eqfLevel);
    const input = {
      tenantId: ctx.tenant.id,
      ...(m ? { microId: m.id, revision: m.revision } : {}),
      name: d.name.trim(),
      ...(d.description.trim() ? { description: d.description.trim() } : {}),
      source: d.source,
      criteria: d.criteria,
      awardMode: d.awardMode,
      ...(d.ects && ects > 0 ? { ects } : {}),
      ...(d.eqfLevel && eqf >= 1 ? { eqfLevel: eqf } : {}),
      language: d.language,
      formats: d.formats,
      ...(status ? { status } : m ? { status: m.status } : {}),
    };
    if (!input.name) {
      this.#cmd.fail('save', this.w('def.nameNeeded'));
      return;
    }
    const r = await this.#cmd.run('save', input, key => ctx.ops.credDefineMicro(input, { idempotencyKey: key }), this.explain);
    if (!r) return;
    ctx.toast(this.w(status === 'retired' ? 'def.retired' : 'def.saved', { name: r.name }));
    if (!m) ctx.go(ctx.href('cred.micro', { microId: r.id }));
    else await this.#data.reload();
  }

  async #suggest(ctx: InstContext, source: Source): Promise<void> {
    const r = await this.#cmd.run(
      'suggest',
      source,
      () => ctx.ops.credListMicro({ tenantId: ctx.tenant.id, suggest: source }),
      this.explain,
    );
    const s = r?.suggestion;
    if (!s) return;
    this.#known = [...this.#known, ...s.outcomes];
    this.#set({ source, criteria: [...s.criteria] });
  }

  async #loadRoadmaps(ctx: InstContext): Promise<void> {
    if (this.#roadmaps) return;
    this.#roadmaps = [];
    try {
      const spaces = (await ctx.ops.classListSpaces({ tenantId: ctx.tenant.id })).spaces.slice(0, 30);
      const all = await Promise.all(spaces.map(s => ctx.ops.classGetSpace({ tenantId: ctx.tenant.id, classId: s.id })));
      const seen = new Map<string, Roadmap>();
      for (const g of all) for (const r of g.roadmaps) seen.set(r.roadmapId, { id: r.roadmapId, title: r.title });
      this.#roadmaps = [...seen.values()];
    } catch (e) {
      this.#cmd.fail('roadmaps', this.explain(e));
    }
    this.requestUpdate();
  }

  override updated(): void {
    const c = this.ctx;
    if (c && this.view === 'source' && this.#data.value && !this.#roadmaps) void this.#loadRoadmaps(c);
  }

  /* ---------- the parts ---------- */

  #name(d: Draft): TemplateResult {
    return html`<div class="ia-field">
      <label for="cm-name">${this.w('def.name')}</label>
      <input
        id="cm-name"
        .value=${d.name}
        maxlength="200"
        required
        @input=${(e: Event) => {
          this.#set({ name: (e.target as HTMLInputElement).value });
        }}
      />
    </div>`;
  }

  #description(d: Draft): TemplateResult {
    return html`<div class="ia-field">
      <label for="cm-desc">${this.w('def.description')}</label>
      <textarea
        id="cm-desc"
        rows="2"
        .value=${d.description}
        @input=${(e: Event) => {
          this.#set({ description: (e.target as HTMLTextAreaElement).value });
        }}
      ></textarea>
    </div>`;
  }

  /** the outcomes, by subject, each ticked with the level it needs */
  #outcomes(cat: CredCatalogue, list: readonly Outcome[]): TemplateResult {
    if (!list.length) return html`<p class="ia-muted">${this.w('def.noOutcomes')}</p>`;
    const subjects = [...new Set(list.map(o => o.subject ?? ''))];
    return html`<fieldset class="cm-outcomes">
      <legend>${this.w('def.outcomes')} ${instTip(k => this.t(k), this.w('def.outcomesTip'))}</legend>
      ${subjects.map(
        s =>
          html`${subjects.length > 1 ? html`<p class="ia-muted p5-sub">${this.#subject(cat, s)}</p>` : nothing}
          ${list
            .filter(o => (o.subject ?? '') === s)
            .map(o => {
              const c = this.#has(o.id);
              return html`<div class="p5-chk-row" data-outcome=${o.id}>
                <label class="p5-chk"
                  ><input
                    type="checkbox"
                    .checked=${!!c}
                    @change=${(e: Event) => {
                      this.#toggle(o.id, (e.target as HTMLInputElement).checked);
                    }}
                  /><span>${o.code ? html`<b>${o.code}</b> · ` : nothing}${o.text}</span></label
                >
                ${
                  c
                    ? html`<select
                        aria-label=${this.w('def.levelOf', { what: o.code ?? o.text })}
                        @change=${(e: Event) => {
                          this.#level(o.id, (e.target as HTMLSelectElement).value as 'mastered' | 'developing');
                        }}
                      >
                        ${(['mastered', 'developing'] as const).map(
                          l => html`<option value=${l} ?selected=${(c.min ?? 'mastered') === l}>${this.w('def.level.' + l)}</option>`,
                        )}
                      </select>`
                    : nothing
                }
              </div>`;
            })}`,
      )}
    </fieldset>`;
  }

  #subject(cat: CredCatalogue, s: string): string {
    const course = [...cat.courses.values()].find(c => c.code === s);
    return course ? `${course.code} ${course.title}` : s || this.w('def.otherOutcomes');
  }

  /** a course's criteria kept from a module (shown, removable) */
  #courses(cat: CredCatalogue, d: Draft): TemplateResult | typeof nothing {
    const list = d.criteria.filter(c => c.kind === 'course');
    if (!list.length) return nothing;
    return html`<ul class="ia-list cm-courses">
      ${list.map(
        c =>
          html`<li class="ia-item ia-row p5-split">
            <span>${this.criterion(cat, c)}</span>
            <button
              type="button"
              class="ia-btn cm-course-remove"
              aria-label=${this.w('def.remove', { what: this.course(cat, c.courseId) })}
              @click=${() => {
                this.#set({ criteria: d.criteria.filter(x => x !== c) });
              }}
            >
              ${icon('trash')}
            </button>
          </li>`,
      )}
    </ul>`;
  }

  #facts(d: Draft): TemplateResult {
    return html`<div class="p5-cols">
      <div class="ia-field">
        <label for="cm-ects">${this.w('def.ects')}</label>
        <input
          id="cm-ects"
          type="number"
          min="0.1"
          step="0.5"
          inputmode="decimal"
          .value=${d.ects}
          @input=${(e: Event) => {
            this.#set({ ects: (e.target as HTMLInputElement).value });
          }}
        />
      </div>
      <div class="ia-field">
        <label for="cm-eqf">${this.w('def.eqf')} ${instTip(k => this.t(k), this.w('def.eqfTip'))}</label>
        <select
          id="cm-eqf"
          @change=${(e: Event) => {
            this.#set({ eqfLevel: (e.target as HTMLSelectElement).value });
          }}
        >
          <option value="" ?selected=${!d.eqfLevel}>${this.w('def.none')}</option>
          ${[1, 2, 3, 4, 5, 6, 7, 8].map(n => html`<option value=${n} ?selected=${d.eqfLevel === String(n)}>${n}</option>`)}
        </select>
      </div>
      <div class="ia-field">
        <label for="cm-lang">${this.w('def.language')}</label>
        <select
          id="cm-lang"
          @change=${(e: Event) => {
            this.#set({ language: (e.target as HTMLSelectElement).value as TranscriptLanguage });
          }}
        >
          ${TRANSCRIPT_LANGUAGES.map(l => html`<option value=${l} ?selected=${l === d.language}>${this.i18n.format.language(l)}</option>`)}
        </select>
      </div>
    </div>`;
  }

  #formats(d: Draft): TemplateResult {
    const box = (f: Format, fixed = false) =>
      html`<label class="p5-chk"
        ><input
          type="checkbox"
          name="cm-format"
          value=${f}
          .checked=${d.formats.includes(f)}
          ?disabled=${fixed}
          @change=${(e: Event) => {
            const on = (e.target as HTMLInputElement).checked;
            this.#set({ formats: on ? [...new Set([...d.formats, f])] : d.formats.filter(x => x !== f) });
          }}
        /><span>${this.w('format.' + f)}</span></label
      >`;
    return html`<fieldset>
      <legend>${this.w('def.formats')} ${instTip(k => this.t(k), this.w('def.formatsTip'))}</legend>
      <div class="p5-chks">${box('ob3', true)} ${box('pdf')} ${box('edc')}</div>
    </fieldset>`;
  }

  #mode(d: Draft): TemplateResult {
    return html`<fieldset class="cm-mode">
      <legend>${this.w('def.mode')}</legend>
      ${AWARD_MODES.map(
        m =>
          html`<label class="p5-chk"
            ><input
              type="radio"
              name="cm-mode"
              value=${m}
              .checked=${d.awardMode === m}
              @change=${() => {
                this.#set({ awardMode: m });
              }}
            /><span>${this.w('mode.' + m)} <span class="ia-muted">· ${this.w('mode.' + m + 'Sub')}</span></span></label
          >`,
      )}
    </fieldset>`;
  }

  /** the badge as the learner will see it */
  #badge(cat: CredCatalogue, d: Draft): TemplateResult {
    const c = this.ctx;
    const outs = d.criteria.filter(x => x.kind === 'outcome');
    return html`<div class="ia-card p5-badge" aria-label=${this.w('def.badgePreview')} role="group">
      <span class="p5-medal p5-big" aria-hidden="true">${icon('star')}</span>
      <b>${d.name || this.w('def.untitled')}</b>
      <span class="ia-muted">${[c?.tenant.name ?? '', d.ects ? this.w('ects', { n: d.ects }) : ''].filter(Boolean).join(' · ')}</span>
      ${d.description ? html`<p>${d.description}</p>` : nothing}
      ${
        outs.length
          ? html`<ul class="p5-outs">
              ${outs.map(o => html`<li>${this.criterion(cat, o, this.#known)}</li>`)}
            </ul>`
          : nothing
      }
    </div>`;
  }

  /** where the criteria come from: a module (its outcomes) or a Roadmap (its subjects' outcomes) */
  #sources(ctx: InstContext, cat: CredCatalogue, d: Draft): TemplateResult {
    const bySubject = new Set(cat.outcomes.map(o => o.subject ?? ''));
    const modules = [...cat.courses.values()].filter(c => bySubject.has(c.code));
    const codes = new Set(modules.map(m => m.code));
    const subjects = [...bySubject].filter(s => s && !codes.has(s) && ![...cat.courses.values()].some(c => c.code === s));
    const src = d.source;
    return html`<h2 class="p5-h">${this.w('def.fromModule')}</h2>
      <div class="p5-tiles">
        ${modules.map(
          m =>
            html`<button
              type="button"
              class="p5-tile cm-module"
              data-course=${m.id}
              aria-pressed=${src.kind === 'course' && src.courseId === m.id ? 'true' : 'false'}
              @click=${() => void this.#suggest(ctx, { kind: 'course', courseId: m.id })}
            >
              <b>${m.code}</b><span>${m.title}</span>
            </button>`,
        )}
      </div>
      ${modules.length ? nothing : html`<p class="ia-muted">${this.w('def.noModules')}</p>`}
      <h2 class="p5-h">${this.w('def.fromRoadmap')} ${instTip(k => this.t(k), this.w('def.roadmapTip'))}</h2>
      ${
        this.#roadmaps === null
          ? html`<p class="ia-muted" role="status">${this.t('inst.state.loading')}</p>`
          : this.#roadmaps.length
            ? html`<div class="p5-form">
                <div class="ia-field">
                  <label for="cm-roadmap">${this.w('def.roadmap')}</label>
                  <select id="cm-roadmap">
                    ${this.#roadmaps.map(
                      r => html`<option value=${r.id} ?selected=${src.kind === 'roadmap' && src.roadmapId === r.id}>${r.title}</option>`,
                    )}
                  </select>
                </div>
                <fieldset>
                  <legend>${this.w('def.subjects')}</legend>
                  <div class="p5-chks">
                    ${subjects.map(
                      s =>
                        html`<label class="p5-chk"
                          ><input
                            type="checkbox"
                            name="cm-subject"
                            value=${s}
                            .checked=${src.kind === 'roadmap' && (src.subjects ?? []).includes(s)}
                          /><span>${s}</span></label
                        >`,
                    )}
                  </div>
                </fieldset>
                ${this.btn('cm-fill', 'download', this.w('def.fill'), () => {
                  const root = this.renderRoot as HTMLElement;
                  const roadmapId = root.querySelector<HTMLSelectElement>('#cm-roadmap')?.value ?? '';
                  const picked = [...root.querySelectorAll<HTMLInputElement>('input[name="cm-subject"]:checked')].map(x => x.value);
                  void this.#suggest(ctx, { kind: 'roadmap', roadmapId, subjects: picked });
                })}
              </div>`
            : html`<p class="ia-muted">${this.w('def.noRoadmaps')}</p>`
      }
      ${
        d.criteria.length
          ? html`<h2 class="p5-h">${this.w('def.trim', { n: d.criteria.length })}</h2>
              ${this.#outcomes(cat, this.#chosenOutcomes(cat, d))} ${this.#courses(cat, d)}`
          : nothing
      }`;
  }

  /** the outcomes a suggestion brought (and the ones ticked), to trim */
  #chosenOutcomes(cat: CredCatalogue, d: Draft): Outcome[] {
    const ids = new Set(d.criteria.flatMap(c => (c.kind === 'outcome' && c.outcomeId ? [c.outcomeId] : [])));
    const all = [...this.#known, ...cat.outcomes];
    return [...ids].map(id => all.find(o => o.id === id)).filter((o): o is Outcome => !!o);
  }

  #actions(ctx: InstContext): TemplateResult {
    const m = this.#micro;
    return html`<div class="ia-actions">
        ${this.btn('cm-save', 'check', m ? this.w('def.save') : this.w('def.create'), () => void this.#save(ctx), { main: true })}
        ${
          m
            ? html`<a class="ia-btn cm-award" href=${ctx.href('cred.award', { microId: m.id })}
                >${icon('star')}<span>${this.w('def.award')}</span></a
              >`
            : nothing
        }
        ${
          m && m.status === 'active'
            ? this.btn('cm-retire', 'stop', this.w('def.retire'), () => void this.#save(ctx, 'retired'))
            : m
              ? this.btn('cm-restore', 'undo', this.w('def.restore'), () => void this.#save(ctx, 'active'))
              : nothing
        }
      </div>
      ${this.#cmd.failure()}`;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    return html`<section class="ia-page ia-p5 cr-micro">
      ${this.#data.render(this.i18n, ({ cat, missing }) => {
        const d = this.d;
        if (missing || !d)
          return html`${this.failedHead()}
            <p class="ia-muted">${this.t('inst.state.notFound')}</p>`;
        const m = this.#micro;
        return html`<div class="ia-head">
            <h1>${m ? m.name : this.micro('def.newTitle')}</h1>
            ${m?.status === 'retired' ? html`<span class="ia-pill">${this.w('def.isRetired')}</span>` : nothing}
          </div>
          ${this.views('cred.micro', [
            { key: 'form', label: this.w('view.form'), icon: 'list' },
            { key: 'badge', label: this.w('view.badge'), icon: 'star' },
            { key: 'source', label: this.w('view.source'), icon: 'book' },
          ])}
          ${
            this.view === 'badge'
              ? html`<div class="p5-two">
                  <div class="p5-form">
                    ${this.#name(d)} ${this.#description(d)} ${this.#outcomes(cat, cat.outcomes)} ${this.#formats(d)}
                  </div>
                  ${this.#badge(cat, d)}
                </div>`
              : this.view === 'source'
                ? html`<div class="p5-form">${this.#name(d)} ${this.#sources(c, cat, d)}</div>`
                : html`<div class="p5-form">
                    ${this.#name(d)} ${this.#outcomes(cat, cat.outcomes)} ${this.#courses(cat, d)} ${this.#facts(d)} ${this.#formats(d)}
                  </div>`
          }
          <div class="p5-form">${this.#mode(d)}</div>
          ${this.#actions(c)}`;
      })}
    </section>`;
  }
}
