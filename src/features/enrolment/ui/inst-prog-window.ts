/**
 * #/inst/prog/window — the registration window and what a full section does (docs/adr/094, 103). The owner chose One form
 * (A) and asked for the Rules as sentences (C) as another view: the same rules read as sentences, their fields inside
 * them (one message per sentence, so each language orders its words and fields itself), and the exceptions a programme
 * or a section has, added and taken away there. Everything saves through enrol.set_registration_setting.
 *
 * Saving checks the order of the days first (opens ≤ closes ≤ last day to drop); each setting changed is its own command
 * with its own idempotency key (a retry runs each once), and a failure says what was saved and what was not (review 1
 * S2-15). The page names the term the window registers for (review 1 S2-02).
 */
import { html, nothing, type TemplateResult } from 'lit';
import type { EnrolGetRegistrationSettingsOutput } from '../../../contracts/generated/ops-sdk.ts';
import { icon } from '../../../ui/kit/icons.ts';
import { InstCommand, InstLoad, instTip } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import { defaultTerm, ProgScreen, type Programme, type Section, type Term } from './inst-prog-kit.ts';

type Settings = EnrolGetRegistrationSettingsOutput;
type Row = Settings['settings'][number];
type Policy = Settings['effective']['policy'];
type Key = Row['key'];
const POLICIES: readonly Policy[] = ['waitlist', 'hard', 'overbook_percent'];
const KEYS: readonly Key[] = ['enrolment.window', 'enrolment.capacity_policy', 'enrolment.overbook_percent'];
interface Form {
  opens: string;
  closes: string;
  dropUntil: string;
  policy: Policy;
  percent: number;
}
/** an exception being added: for a programme or a section, one setting, its value */
interface Exception extends Form {
  target: string;
  key: Key;
}
interface Data {
  readonly s: Settings;
  readonly programmes: readonly Programme[];
  readonly sections: readonly Section[];
  readonly terms: readonly Term[];
  /** the term the window registers for */
  readonly term: Term | null;
}

/** the days in order: opens ≤ closes ≤ the last day to drop (when given); days are YYYY-MM-DD */
export const windowInOrder = (f: Pick<Form, 'opens' | 'closes' | 'dropUntil'>): boolean =>
  !!f.opens && !!f.closes && f.opens <= f.closes && (!f.dropUntil || f.closes <= f.dropUntil);

export class ProgWindow extends ProgScreen {
  #cmd = new InstCommand(this);
  #form: Form | null = null;
  /** the exception being added (null: the button only) */
  #adding: Exception | null = null;
  #data = new InstLoad(this, async (ctx): Promise<Data> => {
    const tenantId = ctx.tenant.id;
    const [s, programmes, sections, cal] = await Promise.all([
      ctx.ops.enrolGetRegistrationSettings({ tenantId }),
      ctx.ops.enrolListProgrammes({ tenantId }),
      ctx.ops.enrolListSections({ tenantId }), // every term's: an exception may be for any
      ctx.ops.orgGetCalendar({ tenantId }),
    ]);
    const w = s.effective.window;
    this.#form = {
      opens: w?.opens ?? '',
      closes: w?.closes ?? '',
      dropUntil: w?.dropUntil ?? '',
      policy: s.effective.policy,
      percent: s.effective.overbookPercent,
    };
    const terms = cal.periods
      .filter(x => x.kind === 'term')
      .map(x => ({ id: x.id, name: x.name, startsOn: x.startsOn, endsOn: x.endsOn }))
      .sort((a, b) => a.startsOn.localeCompare(b.startsOn));
    return {
      s,
      programmes: programmes.programmes,
      sections: sections.sections,
      terms,
      term: defaultTerm(terms, cal.today, cal.currentTerm ?? null, w ?? null),
    };
  });

  #set(change: Partial<Form>): void {
    if (!this.#form) return;
    this.#form = { ...this.#form, ...change };
    this.#cmd.clear();
    this.requestUpdate();
  }

  /** sends one setting; null: it failed (the command's failure says why) */
  async #send(c: InstContext, part: string, input: Parameters<InstContext['ops']['enrolSetRegistrationSetting']>[0]): Promise<boolean> {
    const r = await this.#cmd.attempt(part, input, key => c.ops.enrolSetRegistrationSetting(input, { idempotencyKey: key }), this.explain);
    return r.ok;
  }

  async #save(): Promise<void> {
    const c = this.ctx,
      f = this.#form,
      was = this.#data.value?.s;
    if (!c || !f || !was || this.#cmd.busy) return;
    if (!windowInOrder(f)) {
      this.#cmd.fail('save', this.p('window.need'));
      return;
    }
    const tenantId = c.tenant.id;
    const w = was.effective.window;
    const parts: { readonly part: string; readonly input: Parameters<InstContext['ops']['enrolSetRegistrationSetting']>[0] }[] = [];
    if (!w || w.opens !== f.opens || w.closes !== f.closes || (w.dropUntil ?? '') !== f.dropUntil)
      parts.push({
        part: 'window',
        input: {
          tenantId,
          key: 'enrolment.window',
          level: 'tenant',
          value: { opens: f.opens, closes: f.closes, ...(f.dropUntil ? { dropUntil: f.dropUntil } : {}) },
        },
      });
    if (was.effective.policy !== f.policy)
      parts.push({ part: 'policy', input: { tenantId, key: 'enrolment.capacity_policy', level: 'tenant', value: f.policy } });
    if (f.policy === 'overbook_percent' && was.effective.overbookPercent !== f.percent)
      parts.push({ part: 'percent', input: { tenantId, key: 'enrolment.overbook_percent', level: 'tenant', value: f.percent } });
    if (!parts.length) {
      c.toast(this.p('window.unchanged'));
      return;
    }
    const saved: string[] = [];
    for (const { part, input } of parts) {
      if (!(await this.#send(c, part, input))) {
        const why = this.#cmd.failed?.text ?? '';
        const failed = this.p('window.part.' + part);
        this.#cmd.fail(
          'save',
          saved.length
            ? this.p('window.partly', { saved: this.i18n.format.list(saved), failed, why })
            : this.p('window.notSaved', { failed, why }),
        );
        return;
      }
      saved.push(this.p('window.part.' + part));
    }
    c.toast(this.p('window.saved'));
    void this.#data.reload();
  }

  #date(
    id: string,
    key: 'opens' | 'closes' | 'dropUntil',
    label: string,
    f: Form,
    set: (v: Partial<Form>) => void,
    inline = false,
  ): TemplateResult {
    const input = html`<input
      id=${id}
      type="date"
      aria-label=${inline ? label : nothing}
      .value=${f[key]}
      @change=${(e: Event) => {
        set({ [key]: (e.target as HTMLInputElement).value });
      }}
    />`;
    return inline
      ? input
      : html`<div class="ia-field">
          <label for=${id}>${label}</label>
          ${input}
        </div>`;
  }

  #policy(id: string, f: Form, set: (v: Partial<Form>) => void, inline = false): TemplateResult {
    const sel = html`<select
      id=${id}
      aria-label=${inline ? this.p('window.policy') : nothing}
      @change=${(e: Event) => {
        set({ policy: (e.target as HTMLSelectElement).value as Policy });
      }}
    >
      ${POLICIES.map(p => html`<option value=${p} ?selected=${p === f.policy}>${this.p((inline ? 'window.policyIn.' : 'window.policy.') + p)}</option>`)}
    </select>`;
    return inline
      ? sel
      : html`<div class="ia-field">
          <span class="ia-row"
            ><label for=${id}>${this.p('window.policy')}</label>${instTip(k => this.t(k), this.p('window.policyTip'))}</span
          >
          ${sel}
        </div>`;
  }

  /** A share as the person's language writes a percentage. */
  #pctFormat(): Intl.NumberFormat {
    return new Intl.NumberFormat(this.i18n.locale(), { style: 'percent', maximumFractionDigits: 0 });
  }

  #percent(id: string, f: Form, set: (v: Partial<Form>) => void, inline = false): TemplateResult {
    const input = html`<input
      id=${id}
      type="number"
      min="0"
      max="100"
      inputmode="numeric"
      aria-label=${inline ? this.p('window.percent') : nothing}
      .value=${String(f.percent)}
      @change=${(e: Event) => {
        const n = Math.round(Number((e.target as HTMLInputElement).value));
        set({ percent: Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : f.percent });
      }}
    />`;
    // the percent sign where the person's language puts it, with its space or none ("50%", "50 %", "%50"; review 2
    // S2-R2-19): from Intl's own parts of a percentage
    const parts = this.#pctFormat().formatToParts(0.5);
    const at = parts.findIndex(x => x.type === 'percentSign');
    const num = parts.findIndex(x => x.type === 'integer');
    const sign = parts
      .filter((x, i) => (at > num ? i > num : i < num) && x.type !== 'integer')
      .map(x => x.value)
      .join('');
    return inline
      ? at > num
        ? html`<span class="pg-pct">${input}${sign}</span>`
        : html`<span class="pg-pct">${sign}${input}</span>`
      : html`<div class="ia-field">
          <label for=${id}>${this.p('window.percent')}</label>
          ${input}
        </div>`;
  }

  #actions(): TemplateResult {
    return html`${this.#cmd.failure('save', 'window', 'policy', 'percent')}
      <div class="ia-actions">
        <button
          type="button"
          class="ia-btn pg-save"
          ?disabled=${!!this.#cmd.busy}
          @click=${() => {
            void this.#save();
          }}
        >
          ${icon('check')}<span>${this.p('window.save')}</span>
        </button>
      </div>`;
  }

  #formView(f: Form): TemplateResult {
    const set = (v: Partial<Form>): void => {
      this.#set(v);
    };
    return html`<div class="ia-card ia-list">
      <div class="pg-bar">
        ${this.#date('pg-opens', 'opens', this.p('window.opens'), f, set)}
        ${this.#date('pg-closes', 'closes', this.p('window.closes'), f, set)}
        ${this.#date('pg-drop', 'dropUntil', this.p('window.dropUntil'), f, set)}
      </div>
      <div class="pg-bar">
        ${this.#policy('pg-policy', f, set)} ${f.policy === 'overbook_percent' ? this.#percent('pg-pct', f, set) : nothing}
      </div>
      ${this.#actions()}
    </div>`;
  }

  /** where an exception holds: a programme by its name, a section by its title and its term */
  #where(d: Data, row: Pick<Row, 'level' | 'target'>): string {
    if (row.level === 'programme') return d.programmes.find(p => p.id === row.target)?.name ?? '';
    const s = d.sections.find(x => x.classId === row.target);
    if (!s) return '';
    const term = d.terms.find(t => t.id === s.termId)?.name;
    return term ? `${s.title} (${term})` : s.title;
  }

  /** an exception of a programme or a section, as one sentence, with Use the general rule */
  #exception(c: InstContext, d: Data, row: Row): TemplateResult {
    const where = this.#where(d, row);
    const v = row.value;
    const date = (x: string): string => this.i18n.format.date(x, { dateStyle: 'medium' });
    const said =
      row.key === 'enrolment.window' && v && typeof v === 'object'
        ? this.p('window.ex.window', { where, opens: date((v as { opens: string }).opens), closes: date((v as { closes: string }).closes) })
        : row.key === 'enrolment.capacity_policy' && typeof v === 'string'
          ? this.p('window.ex.policy', { where, policy: this.p('window.policyIn.' + v) })
          : this.p('window.ex.percent', { where, pct: this.#pctFormat().format((typeof v === 'number' ? v : 0) / 100) });
    const what = 'clear:' + row.key + ':' + row.target;
    return html`<li class="ia-item pg-split" data-exception=${row.target}>
      <span class="pg-sentence">${said}${row.lock ? html` <span class="ia-pill">${this.p('window.locked')}</span>` : nothing}</span>
      <button
        type="button"
        class="ia-btn pg-ex-clear"
        ?disabled=${!!this.#cmd.busy}
        @click=${async () => {
          const ok = await this.#send(c, what, { tenantId: c.tenant.id, key: row.key, level: row.level, target: row.target, value: null });
          if (ok) {
            c.toast(this.p('window.ex.clearedToast', { where }));
            void this.#data.reload();
          }
        }}
      >
        ${icon('close')}<span>${this.p('window.ex.clear')}</span>
      </button>
      ${this.#cmd.failure(what)}
    </li>`;
  }

  #addForm(c: InstContext, d: Data, a: Exception): TemplateResult {
    const set = (v: Partial<Exception>): void => {
      this.#adding = { ...a, ...v };
      this.#cmd.clear();
      this.requestUpdate();
    };
    const byTerm = d.terms.map(t => ({ t, list: d.sections.filter(s => s.termId === t.id) })).filter(x => x.list.length);
    const loose = d.sections.filter(s => !d.terms.some(t => t.id === s.termId));
    return html`<form
      class="ia-card ia-list pg-ex-form"
      @submit=${async (e: Event) => {
        e.preventDefault();
        const level = d.programmes.some(p => p.id === a.target) ? 'programme' : 'section';
        if (!a.target) {
          this.#cmd.fail('add', this.p('window.ex.needTarget'));
          return;
        }
        if (a.key === 'enrolment.window' && !windowInOrder(a)) {
          this.#cmd.fail('add', this.p('window.need'));
          return;
        }
        const value =
          a.key === 'enrolment.window'
            ? { opens: a.opens, closes: a.closes, ...(a.dropUntil ? { dropUntil: a.dropUntil } : {}) }
            : a.key === 'enrolment.capacity_policy'
              ? a.policy
              : a.percent;
        if (await this.#send(c, 'add', { tenantId: c.tenant.id, key: a.key, level, target: a.target, value })) {
          this.#adding = null;
          c.toast(this.p('window.ex.added'));
          void this.#data.reload();
        }
      }}
    >
      <div class="pg-bar">
        <div class="ia-field">
          <label for="pg-ex-for">${this.p('window.ex.forLabel')}</label>
          <select
            id="pg-ex-for"
            required
            @change=${(e: Event) => {
              set({ target: (e.target as HTMLSelectElement).value });
            }}
          >
            <option value="" ?selected=${!a.target}>${this.p('window.ex.pick')}</option>
            <optgroup label=${this.p('window.ex.programmes')}>
              ${d.programmes.map(p => html`<option value=${p.id} ?selected=${p.id === a.target}>${p.name}</option>`)}
            </optgroup>
            ${byTerm.map(
              ({ t, list }) =>
                html`<optgroup label=${this.p('window.ex.sectionsOf', { term: t.name })}>
                  ${list.map(s => html`<option value=${s.classId} ?selected=${s.classId === a.target}>${s.title}</option>`)}
                </optgroup>`,
            )}
            ${
              loose.length
                ? html`<optgroup label=${this.p('window.ex.sections')}>
                    ${loose.map(s => html`<option value=${s.classId} ?selected=${s.classId === a.target}>${s.title}</option>`)}
                  </optgroup>`
                : nothing
            }
          </select>
        </div>
        <div class="ia-field">
          <label for="pg-ex-key">${this.p('window.ex.what')}</label>
          <select
            id="pg-ex-key"
            @change=${(e: Event) => {
              set({ key: (e.target as HTMLSelectElement).value as Key });
            }}
          >
            ${KEYS.map(k => html`<option value=${k} ?selected=${k === a.key}>${this.p('window.ex.key.' + k.replace('enrolment.', ''))}</option>`)}
          </select>
        </div>
      </div>
      <div class="pg-bar">
        ${
          a.key === 'enrolment.window'
            ? html`${this.#date('pg-ex-opens', 'opens', this.p('window.opens'), a, set)}
              ${this.#date('pg-ex-closes', 'closes', this.p('window.closes'), a, set)}
              ${this.#date('pg-ex-drop', 'dropUntil', this.p('window.dropUntil'), a, set)}`
            : a.key === 'enrolment.capacity_policy'
              ? this.#policy('pg-ex-policy', a, set)
              : this.#percent('pg-ex-pct', a, set)
        }
      </div>
      ${this.#cmd.failure('add')}
      <div class="ia-actions">
        <button type="submit" class="ia-btn pg-ex-save" ?disabled=${!!this.#cmd.busy}>
          ${icon('check')}<span>${this.p('window.ex.save')}</span>
        </button>
        <button
          type="button"
          class="ia-btn"
          @click=${() => {
            this.#adding = null;
            this.#cmd.clear();
            this.requestUpdate();
          }}
        >
          <span>${this.p('window.ex.cancel')}</span>
        </button>
      </div>
    </form>`;
  }

  #sentences(c: InstContext, f: Form, d: Data): TemplateResult {
    const set = (v: Partial<Form>): void => {
      this.#set(v);
    };
    const exceptions = d.s.settings.filter(r => r.level !== 'tenant' && r.value !== null && r.value !== undefined);
    return html`<div class="ia-card ia-list">
        <p class="pg-sentence">
          ${this.sentence('window.s.window', {
            opens: this.#date('pg-s-opens', 'opens', this.p('window.opens'), f, set, true),
            closes: this.#date('pg-s-closes', 'closes', this.p('window.closes'), f, set, true),
          })}
        </p>
        <p class="pg-sentence">
          ${this.sentence('window.s.drop', { dropUntil: this.#date('pg-s-drop', 'dropUntil', this.p('window.dropUntil'), f, set, true) })}
        </p>
        <p class="pg-sentence">${this.sentence('window.s.full', { policy: this.#policy('pg-s-policy', f, set, true) })}</p>
        ${
          f.policy === 'overbook_percent'
            ? html`<p class="pg-sentence">${this.sentence('window.s.overbook', { pct: this.#percent('pg-s-pct', f, set, true) })}</p>`
            : nothing
        }
        ${this.#actions()}
      </div>
      <h2>${this.p('window.exceptions')}</h2>
      ${
        exceptions.length
          ? html`<ul class="ia-list">
              ${exceptions.map(r => this.#exception(c, d, r))}
            </ul>`
          : html`<p class="ia-muted">${this.p('window.noExceptions')}</p>`
      }
      ${
        this.#adding
          ? this.#addForm(c, d, this.#adding)
          : html`<div class="ia-actions">
              <button
                type="button"
                class="ia-btn pg-ex-add"
                @click=${() => {
                  this.#adding = { ...f, target: '', key: 'enrolment.window' };
                  this.#cmd.clear();
                  this.requestUpdate();
                }}
              >
                ${icon('plus')}<span>${this.p('window.ex.add')}</span>
              </button>
            </div>`
      }`;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    return html`<section class="ia-page ia-prog pg-window">
      <div class="ia-head"><h1>${this.p('window.title')}</h1></div>
      ${this.#data.render(this.i18n, d => {
        const f = this.#form;
        if (!f) return html``;
        const w = d.s.effective.window;
        return html`<p class="ia-muted ia-row" role="status">
            <span
              >${w ? this.p('window.now', { opens: this.i18n.format.date(w.opens, { dateStyle: 'medium' }), closes: this.i18n.format.date(w.closes, { dateStyle: 'medium' }) }) : this.p('window.unset')}${
                d.term ? ' · ' + this.p('window.forTerm', { term: d.term.name }) : ''
              }</span
            >${d.term ? instTip(k => this.t(k), this.p('window.forTermTip')) : nothing}
          </p>
          ${this.views('prog.window', [
            { key: 'form', label: this.p('view.form'), icon: 'edit' },
            { key: 'sentences', label: this.p('view.sentences'), icon: 'doc' },
          ])}
          <div class="pg-view" data-view=${this.view}>${this.view === 'sentences' ? this.#sentences(c, f, d) : this.#formView(f)}</div>`;
      })}
    </section>`;
  }
}
