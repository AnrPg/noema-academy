/**
 * #/inst/grades/class/:classId/setup — a class's gradebook set up by its teachers or the managers (docs/adr/045):
 * grade.define_categories (categories with relative whole-number weights, the scale, the mastery threshold 75–95 %) and
 * grade.define_scale (a tenant's own scale: numbers from a minimum to a maximum, or bands of labels). A category with
 * grades cannot be dropped (the server says so); a tenant's scale is never changed once made.
 */
import { html, nothing, type TemplateResult } from 'lit';
import type { GradeDefineScaleInput, GradeGetGradebookOutput } from '../../../contracts/generated/ops-sdk.ts';
import { DEFAULT_MASTERY, MAX_MASTERY, MIN_MASTERY } from '../../../contracts/gradebook.ts';
import { icon } from '../../../ui/kit/icons.ts';
import { InstLoad } from '../../../ui/screens/inst/kit.ts';
import { BUILTIN_SCALES } from '../domain/scales.ts';
import { bookAndTitles, field, GradesScreen } from './inst-common.ts';
import { categoryKey, parseBands } from './inst-view.ts';

interface Cat {
  key: string;
  name: string;
  weight: number;
}
type ScaleOut = NonNullable<GradeGetGradebookOutput['scale']>;
const clamp = (n: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, n));

export class GradesSetup extends GradesScreen {
  #cats: Cat[] = [];
  #scale = 'gr20';
  #mastery = DEFAULT_MASTERY / 100;
  #own: ScaleOut[] = [];
  #for: unknown = null;
  #kind: 'numeric' | 'bands' = 'numeric';
  /** which form the last command came from (where its error shows) */
  #last: 'book' | 'scale' = 'book';
  #data = new InstLoad(this, ctx => bookAndTitles(ctx));

  /** the form starts from what the server holds, once per load */
  #seed(b: GradeGetGradebookOutput): void {
    if (this.#for === b) return;
    this.#for = b;
    const g = b.gradebook;
    const t = (k: string): string => this.g('setup.' + k);
    this.#cats = g
      ? g.categories.map(k => ({ ...k }))
      : [
          { key: 'homework', name: t('defHomework'), weight: 30 },
          { key: 'tests', name: t('defTests'), weight: 70 },
        ];
    this.#scale = g?.scale ?? 'gr20';
    this.#mastery = Math.round((g?.mastery ?? DEFAULT_MASTERY) / 100);
    if (b.scale && !b.scale.builtin && !this.#own.some(s => s.id === b.scale?.id)) this.#own.push(b.scale);
  }

  #edit(): void {
    this.#last = 'book';
    this.changed();
    this.requestUpdate();
  }

  #save(): void {
    const c = this.ctx;
    if (!c) return;
    this.#last = 'book';
    void this.command(async idempotencyKey => {
      await c.ops.gradeDefineCategories(
        {
          tenantId: c.tenant.id,
          classId: c.params['classId'] ?? '',
          categories: this.#cats.map(k => ({ key: k.key, name: k.name.trim(), weight: k.weight })),
          scale: this.#scale,
          mastery: this.#mastery * 100,
        },
        { idempotencyKey },
      );
      c.toast(this.g('setup.saved'));
      await this.#data.reload();
    });
  }

  #defineScale(ev: SubmitEvent): void {
    ev.preventDefault();
    const c = this.ctx;
    if (!c) return;
    this.#last = 'scale';
    const form = ev.currentTarget as HTMLFormElement;
    const v = (n: string): string => (form.elements.namedItem(n) as HTMLInputElement | null)?.value.trim() ?? '';
    const num = (n: string): number => Number(v(n).replace(',', '.'));
    let def: GradeDefineScaleInput['def'];
    if (this.#kind === 'numeric') def = { kind: 'numeric', min: num('min'), max: num('max'), pass: num('pass'), decimals: num('decimals') };
    else {
      const bands = parseBands(v('bands'));
      if (!bands) {
        this.fail(this.g('err.scale_bands'));
        return;
      }
      def = { kind: 'bands', bands, pass: v('passLabel') };
    }
    void this.command(async idempotencyKey => {
      const s = await c.ops.gradeDefineScale({ tenantId: c.tenant.id, name: v('name'), def }, { idempotencyKey });
      this.#own.push(s);
      this.#scale = s.id;
      form.reset();
      c.toast(this.g('setup.scaleMade', { name: s.name }));
    });
  }

  #catRow(k: Cat, i: number): TemplateResult {
    const t = (key: string, p?: Record<string, string>): string => this.g('setup.' + key, p);
    return html`<li class="gr-cat" data-key=${k.key}>
      ${field(
        `gr-cat${i}n`,
        t('catName'),
        html`<input
          id=${`gr-cat${i}n`}
          maxlength="80"
          .value=${k.name}
          @input=${(e: Event) => {
            k.name = (e.target as HTMLInputElement).value;
            this.#edit();
          }}
        />`,
      )}
      ${field(
        `gr-cat${i}w`,
        t('catWeight'),
        html`<input
          id=${`gr-cat${i}w`}
          type="number"
          min="0"
          max="1000"
          step="1"
          inputmode="numeric"
          .value=${String(k.weight)}
          @input=${(e: Event) => {
            k.weight = clamp(Math.round(Number((e.target as HTMLInputElement).value) || 0), 0, 1000);
            this.#edit();
          }}
        />`,
      )}
      <button
        type="button"
        class="ia-btn"
        aria-label=${t('catRemove', { name: k.name })}
        ?disabled=${this.#cats.length < 2}
        @click=${() => {
          this.#cats = this.#cats.filter(x => x !== k);
          this.#edit();
        }}
      >
        ${icon('trash')}
      </button>
    </li>`;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const classId = c.params['classId'] ?? '';
    const t = (k: string): string => this.g('setup.' + k);
    const pick = (id: string, label: string, options: TemplateResult[], change: (v: string) => void): TemplateResult =>
      field(
        id,
        label,
        html`<select
          id=${id}
          @change=${(e: Event) => {
            change((e.target as HTMLSelectElement).value);
          }}
        >
          ${options}
        </select>`,
      );
    return html`<section class="ia-page ia-grades gr-setup">
      ${this.#data.render(this.i18n, ({ book: b, titles }) => {
        this.#seed(b);
        const scales = [...BUILTIN_SCALES, ...this.#own];
        return html`<div class="ia-head">
            <h1>${t('title')}</h1>
            <a class="ia-btn" href=${c.href('grades.book', { classId })}>${this.classTitle(titles, classId)}</a>
          </div>
          <section class="gr-sec gr-form">
            <h2>${t('categories')}</h2>
            <p class="ia-muted">${t('categoriesHint')}</p>
            <ul class="gr-cats">
              ${this.#cats.map((k, i) => this.#catRow(k, i))}
            </ul>
            <div class="ia-actions">
              <button
                type="button"
                class="ia-btn gr-add"
                ?disabled=${this.#cats.length >= 20}
                @click=${() => {
                  const name = t('newCat');
                  this.#cats = [...this.#cats, { key: categoryKey(name, new Set(this.#cats.map(x => x.key))), name, weight: 10 }];
                  this.#edit();
                }}
              >
                ${icon('plus')}<span>${t('catAdd')}</span>
              </button>
            </div>
            ${pick(
              'gr-scale',
              t('scale'),
              scales.map(s => html`<option value=${s.id} ?selected=${s.id === this.#scale}>${s.name}</option>`),
              v => {
                this.#scale = v;
                this.#edit();
              },
            )}
            ${field(
              'gr-mastery',
              t('mastery'),
              html`<input
                id="gr-mastery"
                type="number"
                min=${MIN_MASTERY / 100}
                max=${MAX_MASTERY / 100}
                step="1"
                inputmode="numeric"
                aria-describedby="gr-mastery-h"
                .value=${String(this.#mastery)}
                @input=${(e: Event) => {
                  const n = Math.round(Number((e.target as HTMLInputElement).value));
                  this.#mastery = clamp(Number.isFinite(n) ? n : DEFAULT_MASTERY / 100, MIN_MASTERY / 100, MAX_MASTERY / 100);
                  this.#edit();
                }}
              />`,
              t('masteryHint'),
            )}
            ${this.#last === 'book' ? this.errorView() : nothing}
            <div class="ia-actions">
              <button
                type="button"
                class="ia-btn gr-primary gr-save"
                ?disabled=${this.busy}
                @click=${() => {
                  this.#save();
                }}
              >
                ${icon('check')}<span>${t('save')}</span>
              </button>
            </div>
          </section>
          <section class="gr-sec">
            <h2>${t('newScale')}</h2>
            <p class="ia-muted">${t('newScaleHint')}</p>
            <form
              class="gr-form gr-scaleform"
              novalidate
              @submit=${(e: SubmitEvent) => {
                this.#defineScale(e);
              }}
              @input=${() => {
                this.changed();
              }}
            >
              ${field('gr-sname', t('scaleName'), html`<input id="gr-sname" name="name" required maxlength="80" autocomplete="off" />`)}
              ${pick(
                'gr-skind',
                t('scaleKind'),
                (['numeric', 'bands'] as const).map(
                  k => html`<option value=${k} ?selected=${k === this.#kind}>${t(k === 'bands' ? 'kindBands' : 'kindNumeric')}</option>`,
                ),
                v => {
                  this.#kind = v === 'bands' ? 'bands' : 'numeric';
                  this.requestUpdate();
                },
              )}
              ${
                this.#kind === 'numeric'
                  ? html`<div class="ia-row">
                      ${(['min', 'max', 'pass', 'decimals'] as const).map(n =>
                        field(
                          'gr-s' + n,
                          t(n),
                          html`<input
                            id=${'gr-s' + n}
                            name=${n}
                            type="number"
                            inputmode="decimal"
                            size="6"
                            .value=${n === 'min' || n === 'decimals' ? '0' : ''}
                          />`,
                        ),
                      )}
                    </div>`
                  : html`${field(
                      'gr-sbands',
                      t('bands'),
                      html`<textarea id="gr-sbands" name="bands" rows="4" aria-describedby="gr-sbands-h"></textarea>`,
                      t('bandsHint'),
                    )}
                    ${field('gr-spass', t('passLabel'), html`<input id="gr-spass" name="passLabel" maxlength="40" autocomplete="off" />`)}`
              }
              ${this.#last === 'scale' ? this.errorView() : nothing}
              <div class="ia-actions">
                <button type="submit" class="ia-btn" ?disabled=${this.busy}>${icon('plus')}<span>${t('makeScale')}</span></button>
              </div>
            </form>
          </section>`;
      })}
    </section>`;
  }
}
