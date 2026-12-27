/**
 * #/inst/grad — a programme's graduation rules (docs/adr/101, 103). The owner chose Nested blocks (A: all-of and any-of
 * blocks with their conditions inside, a condition or a block added anywhere) and asked for the Table and versions (C: the
 * requirements in a table, the versions as a timeline with "compare with the one before") as another view. One version per
 * intake year; publishing freezes the draft for the learners admitted from that year on.
 */
import { html, nothing, type TemplateResult } from 'lit';
import type { CredGetRuleOutput } from '../../../contracts/generated/ops-sdk.ts';
import type { CourseSet, NodeKind, RuleNode } from '../../../contracts/graduation.ts';
import { icon } from '../../../ui/kit/icons.ts';
import { InstCommand, InstLoad, instTip } from '../../../ui/screens/inst/kit.ts';
import {
  GradScreen,
  GROUP_KINDS,
  isGroupKind,
  LEAF_KINDS,
  loadGradCatalogue,
  SCALES,
  type EditNode,
  type GradCatalogue,
  type Programme,
} from './grad-kit.ts';

type Rule = NonNullable<CredGetRuleOutput['rule']>;
type Change = { change: 'added' | 'removed' | 'changed' | 'moved'; id: string; node?: RuleNode; before?: RuleNode; after?: RuleNode };
type SetChoice = 'all' | 'compulsory' | 'elective' | 'level' | 'prefix';

const copy = (n: EditNode): EditNode => JSON.parse(JSON.stringify(n)) as EditNode;
const at = (root: EditNode, path: readonly number[]): EditNode | undefined =>
  path.reduce<EditNode | undefined>((n, i) => n?.children?.[i], root);

/** a node as the server takes it: only the fields of its kind */
function clean(n: EditNode): Record<string, unknown> {
  const o: Record<string, unknown> = { kind: n.kind };
  if (n.id) o['id'] = n.id;
  if (n.label?.trim()) o['label'] = n.label.trim();
  const set = (s: CourseSet | undefined) => (s && Object.keys(s).length ? s : undefined);
  switch (n.kind) {
    case 'all_of':
    case 'any_of':
      o['children'] = (n.children ?? []).map(clean);
      break;
    case 'at_least':
      o['n'] = n.n ?? 1;
      o['children'] = (n.children ?? []).map(clean);
      break;
    case 'course_passed':
      o['courseId'] = n.courseId;
      break;
    case 'course_grade':
      Object.assign(o, { courseId: n.courseId, min: String(n.min ?? ''), scale: n.scale ?? 'gr10' });
      break;
    case 'all_passed':
      o['from'] = n.from ?? {};
      break;
    case 'min_ects':
      o['min'] = Number(n.min ?? 0);
      if (set(n.from)) o['from'] = n.from;
      break;
    case 'max_ects':
      Object.assign(o, { max: n.max ?? 0, from: n.from ?? {} });
      break;
    case 'min_average':
      Object.assign(o, { min: String(n.min ?? ''), scale: n.scale ?? 'gr10', weighting: n.weighting ?? 'ects' });
      if (set(n.from)) o['from'] = n.from;
      break;
    case 'in_programme':
      o['programmeId'] = n.programmeId;
      break;
  }
  return o;
}

function fresh(kind: NodeKind, p: Programme | undefined): EditNode {
  if (isGroupKind(kind)) return { kind, children: [], ...(kind === 'at_least' ? { n: 1 } : {}) };
  const from: CourseSet = p ? { programmeId: p.id, kind: 'compulsory' } : {};
  const first = p?.courses[0]?.courseId;
  switch (kind) {
    case 'course_passed':
      return { kind, ...(first ? { courseId: first } : {}) };
    case 'course_grade':
      return { kind, ...(first ? { courseId: first } : {}), min: '5', scale: 'gr10' };
    case 'all_passed':
      return { kind, from };
    case 'min_ects':
      return { kind, min: p?.ects ?? 30 };
    case 'max_ects':
      return { kind, max: 30, from: p ? { programmeId: p.id, kind: 'elective' } : {} };
    case 'min_average':
      return { kind, min: '5', scale: 'gr10', weighting: 'ects' };
    default:
      return { kind, ...(p ? { programmeId: p.id } : {}) };
  }
}

export class GradRules extends GradScreen {
  static override properties = { ...GradScreen.properties, shown: { state: true }, editing: { state: true } };
  /** the draft (0) or a published version's number */
  declare shown: number;
  /** the condition open for editing (its path, dot-separated) */
  declare editing: string | null;
  #cmd = new InstCommand(this);
  #tree: EditNode | null = null;
  #dirty = false;
  #programme = '';
  #version: { n: number; tree: EditNode } | null = null;
  #compare: { label: string; changes: readonly Change[] } | null = null;
  #year = 0;
  #note = '';
  #data = new InstLoad(this, async ctx => {
    const cat = await loadGradCatalogue(ctx);
    const want = ctx.query['programme'] ?? this.#programme;
    const p = cat.programmes.find(x => x.id === want) ?? cat.programmes[0];
    this.#programme = p?.id ?? '';
    const r = p ? await ctx.ops.credGetRule({ tenantId: ctx.tenant.id, programmeId: p.id }) : {};
    const rule = r.rule ?? null;
    this.#tree = rule ? copy(rule.draft as unknown as EditNode) : null;
    this.#dirty = false;
    this.#version = null;
    this.#compare = null;
    this.shown = 0;
    this.editing = null;
    const last = rule?.versions.reduce((a, v) => Math.max(a, v.intakeYear), 0) ?? 0;
    this.#year = last ? last + 1 : new Date().getFullYear();
    return { cat, p, rule };
  });

  constructor() {
    super();
    this.shown = 0;
    this.editing = null;
  }

  #change(f: (t: EditNode) => void): void {
    if (!this.#tree) return;
    const t = copy(this.#tree);
    f(t);
    this.#tree = t;
    this.#dirty = true;
    this.#cmd.clear();
    this.requestUpdate();
  }

  async #start(p: Programme): Promise<void> {
    const c = this.ctx;
    if (!c) return;
    const tree = {
      kind: 'all_of',
      children: [
        { kind: 'all_passed', from: { programmeId: p.id, kind: 'compulsory' } },
        { kind: 'min_ects', min: p.ects },
      ],
    };
    const ok = await this.#cmd.run(
      'start',
      p.id,
      key => c.ops.credDefineRule({ tenantId: c.tenant.id, programmeId: p.id, name: p.name, tree }, { idempotencyKey: key }),
      this.explain,
    );
    if (ok) await this.#data.reload();
  }

  async #save(rule: Rule): Promise<Rule | null> {
    const c = this.ctx;
    if (!c || !this.#tree) return null;
    const tree = clean(this.#tree);
    const out = await this.#cmd.run(
      'save',
      tree,
      key =>
        c.ops.credDefineRule(
          { tenantId: c.tenant.id, ruleId: rule.id, revision: rule.revision, programmeId: rule.programmeId, name: rule.name, tree },
          { idempotencyKey: key },
        ),
      this.explain,
    );
    if (!out) return null;
    this.#dirty = false;
    return out;
  }

  async #publish(rule: Rule): Promise<void> {
    const c = this.ctx;
    if (!c) return;
    const saved = this.#dirty ? await this.#save(rule) : rule;
    if (!saved) return;
    const input = {
      tenantId: c.tenant.id,
      ruleId: saved.id,
      revision: saved.revision,
      intakeYear: this.#year,
      ...(this.#note.trim() ? { note: this.#note.trim() } : {}),
    };
    const ok = await this.#cmd.run('publish', input, key => c.ops.credPublishRuleVersion(input, { idempotencyKey: key }), this.explain);
    if (ok) {
      c.toast(this.w('rules.published', { year: this.#year }));
      this.#note = '';
      await this.#data.reload();
    }
  }

  async #show(rule: Rule, n: number): Promise<void> {
    const c = this.ctx;
    if (!c) return;
    this.shown = n;
    this.editing = null;
    this.#version = null;
    if (!n) return;
    const r = await this.#cmd.run(
      'version',
      n,
      () => c.ops.credGetRule({ tenantId: c.tenant.id, ruleId: rule.id, version: n }),
      this.explain,
    );
    if (r?.version && this.shown === n) {
      this.#version = { n, tree: r.version.tree as unknown as EditNode };
      this.requestUpdate();
    }
  }

  async #compareWith(rule: Rule, from: number, to: number, label: string): Promise<void> {
    const c = this.ctx;
    if (!c) return;
    const r = await this.#cmd.run(
      'compare',
      [from, to],
      () => c.ops.credGetRule({ tenantId: c.tenant.id, ruleId: rule.id, compareFrom: from, compareTo: to }),
      this.explain,
    );
    if (r?.compare) {
      this.#compare = { label, changes: r.compare.changes as unknown as Change[] };
      this.requestUpdate();
    }
  }

  /* ---------- the leaf's editor ---------- */

  #setChoice(s: CourseSet | undefined): SetChoice {
    if (s?.level) return 'level';
    if (s?.codePrefixes?.length) return 'prefix';
    if (s?.kind === 'compulsory' || s?.kind === 'elective') return s.kind;
    return 'all';
  }

  #setEditor(id: string, n: EditNode, p: Programme | undefined, path: number[], none = true): TemplateResult {
    const choice = this.#setChoice(n.from);
    const set = (from: CourseSet): void => {
      this.#change(t => {
        const x = at(t, path);
        if (x) x.from = from;
      });
    };
    const choices: SetChoice[] = none
      ? ['all', 'compulsory', 'elective', 'level', 'prefix']
      : ['compulsory', 'elective', 'level', 'prefix'];
    return html`<div class="ia-field">
        <label for=${id + '-set'}>${this.w('edit.from')}</label>
        <select
          id=${id + '-set'}
          @change=${(e: Event) => {
            const v = (e.target as HTMLSelectElement).value as SetChoice;
            set(
              v === 'all'
                ? {}
                : v === 'level'
                  ? { level: 1 }
                  : v === 'prefix'
                    ? { codePrefixes: [p?.code.split('-')[0] ?? 'A'] }
                    : { ...(p ? { programmeId: p.id } : {}), kind: v },
            );
          }}
        >
          ${choices.map(c => html`<option value=${c} ?selected=${c === choice}>${this.w('edit.set.' + c)}</option>`)}
        </select>
      </div>
      ${
        choice === 'level'
          ? html`<div class="ia-field">
              <label for=${id + '-lvl'}>${this.w('edit.level')}</label>
              <input
                id=${id + '-lvl'}
                type="number"
                min="1"
                max="9"
                .value=${String(n.from?.level ?? 1)}
                @change=${(e: Event) => {
                  set({ level: Math.max(1, Math.min(9, Math.round(Number((e.target as HTMLInputElement).value) || 1))) });
                }}
              />
            </div>`
          : choice === 'prefix'
            ? html`<div class="ia-field">
                <label for=${id + '-pre'}>${this.w('edit.prefix')}</label>
                <input
                  id=${id + '-pre'}
                  .value=${(n.from?.codePrefixes ?? []).join(', ')}
                  @change=${(e: Event) => {
                    const list = (e.target as HTMLInputElement).value
                      .split(/[,\s]+/)
                      .filter(Boolean)
                      .slice(0, 20);
                    set(list.length ? { codePrefixes: list } : {});
                  }}
                />
              </div>`
            : nothing
      }`;
  }

  #leafEditor(cat: GradCatalogue, p: Programme | undefined, n: EditNode, path: number[]): TemplateResult {
    const id = 'gr-e-' + path.join('-');
    const upd = (f: (x: EditNode) => void) => {
      this.#change(t => {
        const x = at(t, path);
        if (x) f(x);
      });
    };
    const courses = [...cat.courses.values()].filter(c => c.status !== 'retired' || c.id === n.courseId);
    const courseSel = html`<div class="ia-field">
      <label for=${id + '-c'}>${this.w('edit.course')}</label>
      <select
        id=${id + '-c'}
        @change=${(e: Event) => {
          upd(x => {
            x.courseId = (e.target as HTMLSelectElement).value;
          });
        }}
      >
        ${courses.map(c => html`<option value=${c.id} ?selected=${c.id === n.courseId}>${c.code} · ${c.title}</option>`)}
      </select>
    </div>`;
    const scaleSel = html`<div class="ia-field">
      <label for=${id + '-s'}>${this.w('edit.scale')}</label>
      <select
        id=${id + '-s'}
        @change=${(e: Event) => {
          upd(x => {
            x.scale = (e.target as HTMLSelectElement).value;
          });
        }}
      >
        ${SCALES.map(s => html`<option value=${s} ?selected=${s === n.scale}>${this.w('scale.' + s)}</option>`)}
      </select>
    </div>`;
    const numField = (key: 'min' | 'max', label: string, asText = false) =>
      html`<div class="ia-field">
        <label for=${id + '-' + key}>${label}</label>
        <input
          id=${id + '-' + key}
          type=${asText ? 'text' : 'number'}
          min="0"
          step="0.5"
          .value=${String(n[key] ?? '')}
          @change=${(e: Event) => {
            const v = (e.target as HTMLInputElement).value;
            upd(x => {
              if (key === 'max') x.max = Number(v) || 0;
              else x.min = asText ? v : Number(v) || 0;
            });
          }}
        />
      </div>`;
    let fields: TemplateResult | typeof nothing = nothing;
    switch (n.kind) {
      case 'course_passed':
        fields = courseSel;
        break;
      case 'course_grade':
        fields = html`${courseSel}${numField('min', this.w('edit.minGrade'), true)}${scaleSel}`;
        break;
      case 'all_passed':
        fields = this.#setEditor(id, n, p, path, false);
        break;
      case 'min_ects':
        fields = html`${numField('min', this.w('edit.minEcts'))}${this.#setEditor(id, n, p, path)}`;
        break;
      case 'max_ects':
        fields = html`${numField('max', this.w('edit.maxEcts'))}${this.#setEditor(id, n, p, path, false)}`;
        break;
      case 'min_average':
        fields = html`${numField('min', this.w('edit.minGrade'), true)}${scaleSel}
          <div class="ia-field">
            <label for=${id + '-wt'}>${this.w('edit.weighting')}</label>
            <select
              id=${id + '-wt'}
              @change=${(e: Event) => {
                upd(x => {
                  x.weighting = (e.target as HTMLSelectElement).value as 'ects' | 'plain';
                });
              }}
            >
              ${(['ects', 'plain'] as const).map(v => html`<option value=${v} ?selected=${v === (n.weighting ?? 'ects')}>${this.w('edit.weight.' + v)}</option>`)}
            </select>
          </div>
          ${this.#setEditor(id, n, p, path)}`;
        break;
      case 'in_programme':
        fields = html`<div class="ia-field">
          <label for=${id + '-p'}>${this.w('edit.programme')}</label>
          <select
            id=${id + '-p'}
            @change=${(e: Event) => {
              upd(x => {
                x.programmeId = (e.target as HTMLSelectElement).value;
              });
            }}
          >
            ${cat.programmes.map(x => html`<option value=${x.id} ?selected=${x.id === n.programmeId}>${x.name}</option>`)}
          </select>
        </div>`;
        break;
    }
    return html`<div class="p5-form gr-editor">
      ${fields}
      <div class="ia-field">
        <label for=${id + '-l'}>${this.w('edit.label')}</label>
        <input
          id=${id + '-l'}
          .value=${n.label ?? ''}
          maxlength="120"
          @change=${(e: Event) => {
            upd(x => {
              x.label = (e.target as HTMLInputElement).value;
            });
          }}
        />
      </div>
      <div class="ia-actions">
        ${this.btn('gr-done', 'check', this.w('edit.done'), () => {
          this.editing = null;
        })}
      </div>
    </div>`;
  }

  /* ---------- A · nested blocks ---------- */

  #addMenu(path: number[], p: Programme | undefined): TemplateResult {
    const id = 'gr-add-' + path.join('-');
    return html`<span class="ia-row gr-add">
      <label class="ia-vh" for=${id}>${this.w('rules.addWhat')}</label>
      <select
        id=${id}
        class="gr-add-sel"
        @change=${(e: Event) => {
          const s = e.target as HTMLSelectElement;
          const kind = s.value;
          s.value = '';
          if (!(LEAF_KINDS as readonly string[]).includes(kind) && !(GROUP_KINDS as readonly string[]).includes(kind)) return;
          this.#change(t => {
            const g = at(t, path);
            if (!g) return;
            g.children = [...(g.children ?? []), fresh(kind as NodeKind, p)];
            if (!isGroupKind(kind as NodeKind)) this.editing = [...path, g.children.length - 1].join('.');
          });
        }}
      >
        <option value="">${this.w('rules.add')}</option>
        <optgroup label=${this.w('rules.conditions')}>
          ${LEAF_KINDS.map(k => html`<option value=${k}>${this.w('kind.' + k)}</option>`)}
        </optgroup>
        <optgroup label=${this.w('rules.blocks')}>
          ${GROUP_KINDS.map(k => html`<option value=${k}>${this.w('kind.' + k)}</option>`)}
        </optgroup>
      </select>
    </span>`;
  }

  #node(cat: GradCatalogue, p: Programme | undefined, n: EditNode, path: number[], edit: boolean): TemplateResult {
    const key = path.join('.');
    const remove =
      path.length && edit
        ? html`<button
            type="button"
            class="ia-btn p5-icon gr-remove"
            aria-label=${this.w('rules.remove', { what: this.reqName(cat, n) })}
            @click=${() => {
              this.#change(t => {
                const parent = at(t, path.slice(0, -1));
                parent?.children?.splice(path[path.length - 1] ?? 0, 1);
              });
              this.editing = null;
            }}
          >
            ${icon('trash')}
          </button>`
        : nothing;
    if (isGroupKind(n.kind)) {
      const kids = n.children ?? [];
      return html`<div class="p5-block ${n.kind === 'all_of' ? '' : 'p5-any'}" data-node=${n.id ?? key}>
        <div class="ia-row p5-split">
          ${
            edit
              ? html`<span class="ia-row">
                  <label class="ia-vh" for=${'gr-k-' + key}>${this.w('rules.blockKind')}</label>
                  <select
                    id=${'gr-k-' + key}
                    class="gr-kind"
                    @change=${(e: Event) => {
                      const k = (e.target as HTMLSelectElement).value as NodeKind;
                      this.#change(t => {
                        const x = at(t, path);
                        if (x) {
                          x.kind = k;
                          if (k === 'at_least') x.n = x.n ?? 1;
                        }
                      });
                    }}
                  >
                    ${GROUP_KINDS.map(k => html`<option value=${k} ?selected=${k === n.kind}>${this.w('kind.' + k)}</option>`)}
                  </select>
                  ${
                    n.kind === 'at_least'
                      ? html`<label class="ia-vh" for=${'gr-n-' + key}>${this.w('rules.howMany')}</label
                          ><input
                            id=${'gr-n-' + key}
                            type="number"
                            min="1"
                            max=${Math.max(1, kids.length)}
                            style="inline-size:4.5em"
                            .value=${String(n.n ?? 1)}
                            @change=${(e: Event) => {
                              this.#change(t => {
                                const x = at(t, path);
                                if (x) x.n = Math.max(1, Math.round(Number((e.target as HTMLInputElement).value) || 1));
                              });
                            }}
                          />`
                      : nothing
                  }
                  ${n.label ? html`<b>${n.label}</b>` : nothing}
                </span>`
              : html`<b>${this.reqName(cat, n)}</b>`
          }
          <span class="ia-row">${edit ? this.#addMenu(path, p) : nothing}${remove}</span>
        </div>
        ${kids.length ? kids.map((k, i) => this.#node(cat, p, k, [...path, i], edit)) : html`<p class="ia-muted">${this.w('rules.emptyBlock')}</p>`}
      </div>`;
    }
    const open = edit && this.editing === key;
    return html`<div class="p5-cond" data-node=${n.id ?? key}>
      <span>${n.label ? html`<b>${n.label}</b> · ` : nothing}${this.sentence(cat, n)}</span>
      ${
        edit
          ? html`<span class="ia-row">
              <button
                type="button"
                class="ia-btn p5-icon gr-edit"
                aria-expanded=${open ? 'true' : 'false'}
                aria-label=${this.w('rules.edit', { what: this.reqName(cat, n) })}
                @click=${() => {
                  this.editing = open ? null : key;
                }}
              >
                ${icon('edit')}
              </button>
              ${remove}
            </span>`
          : nothing
      }
      ${open ? this.#leafEditor(cat, p, n, path) : nothing}
    </div>`;
  }

  /* ---------- C · table and versions ---------- */

  #rows(cat: GradCatalogue, n: EditNode, depth = 0): TemplateResult[] {
    const name = n.label?.trim() || this.w('kind.' + n.kind);
    const row = html`<tr>
      <th scope="row" style=${`padding-inline-start:${String(6 + depth * 14)}px`}>${name}</th>
      <td data-label=${this.w('table.kind')}>${this.w('kind.' + n.kind)}</td>
      <td data-label=${this.w('table.value')}>
        ${isGroupKind(n.kind) ? this.w('table.parts', { n: n.children?.length ?? 0 }) : this.sentence(cat, n)}
      </td>
    </tr>`;
    return [row, ...(n.children ?? []).flatMap(k => this.#rows(cat, k, depth + 1))];
  }

  #changeWords(cat: GradCatalogue, c: Change): string {
    const nm = (x: RuleNode | undefined) => (x ? this.reqName(cat, x as unknown as EditNode) : c.id);
    if (c.change === 'changed') return this.w('compare.changed', { before: nm(c.before), after: nm(c.after) });
    return this.w('compare.' + c.change, { what: nm(c.node ?? c.after) });
  }

  #table(cat: GradCatalogue, rule: Rule, tree: EditNode): TemplateResult {
    const versions = [...rule.versions].sort((a, b) => b.version - a.version);
    const last = versions[0];
    return html`<table class="p5-table gr-table">
        <thead>
          <tr>
            <th scope="col">${this.w('table.requirement')}</th>
            <th scope="col">${this.w('table.kind')}</th>
            <th scope="col">${this.w('table.value')}</th>
          </tr>
        </thead>
        <tbody>
          ${this.#rows(cat, tree)}
        </tbody>
      </table>
      <h2>${this.w('versions.title')}</h2>
      <ol class="p5-tl gr-versions">
        <li data-version="0">
          <b>${this.w('versions.draft')}</b>
          <span class="ia-muted">${rule.draftChanged || this.#dirty ? this.w('versions.draftChanged') : this.w('versions.draftSame')}</span>
          ${last ? html`<span>${this.btn('gr-compare', 'list', this.w('versions.compareWith', { year: last.intakeYear }), () => void this.#compareWith(rule, last.version, 0, this.w('versions.draft')))}</span>` : nothing}
        </li>
        ${versions.map((v, i) => {
          const prev = versions[i + 1];
          return html`<li data-version=${v.version}>
            <b>${this.w('versions.intake', { year: v.intakeYear })}</b>
            <span class="ia-muted"
              >${this.w('versions.published', { date: this.day(v.publishedAt) })}${v.learners !== undefined ? ' · ' + this.w('versions.learners', { n: v.learners }) : ''}</span
            >
            ${v.note ? html`<span>${v.note}</span>` : nothing}
            ${prev ? html`<span>${this.btn('gr-compare', 'list', this.w('versions.compareWith', { year: prev.intakeYear }), () => void this.#compareWith(rule, prev.version, v.version, this.w('versions.intake', { year: v.intakeYear })))}</span>` : nothing}
          </li>`;
        })}
      </ol>
      ${
        this.#compare
          ? html`<section class="ia-card gr-changes" aria-live="polite">
              <h3>${this.w('compare.title', { what: this.#compare.label, n: this.#compare.changes.length })}</h3>
              ${
                this.#compare.changes.length
                  ? html`<ul class="ia-list">
                      ${this.#compare.changes.map(c => html`<li>${this.#changeWords(cat, c)}</li>`)}
                    </ul>`
                  : html`<p class="ia-muted">${this.w('compare.none')}</p>`
              }
            </section>`
          : nothing
      }`;
  }

  /* ---------- the page ---------- */

  #bar(rule: Rule): TemplateResult {
    const versions = [...rule.versions].sort((a, b) => b.version - a.version);
    const edit = this.shown === 0;
    return html`<div class="ia-row p5-split gr-bar">
        <span class="ia-row">
          <label class="ia-vh" for="gr-ver">${this.w('versions.which')}</label>
          <select id="gr-ver" @change=${(e: Event) => void this.#show(rule, Number((e.target as HTMLSelectElement).value))}>
            <option value="0" ?selected=${this.shown === 0}>${this.w('versions.draft')}</option>
            ${versions.map(v => html`<option value=${v.version} ?selected=${this.shown === v.version}>${this.w('versions.intakePublished', { year: v.intakeYear })}</option>`)}
          </select>
          ${instTip(k => this.t(k), this.w('rules.tip'))}
        </span>
        ${edit ? this.btn('gr-save', 'check', this.w('rules.save'), () => void this.#save(rule).then(r => r && this.#data.reload()), { disabled: !this.#dirty || !!this.#cmd.busy }) : nothing}
      </div>
      ${
        edit
          ? html`<details class="gr-publish">
              <summary>${this.w('publish.title')}</summary>
              <div class="p5-form">
                <div class="ia-field">
                  <label for="gr-year">${this.w('publish.year')}</label>
                  <input
                    id="gr-year"
                    type="number"
                    min="1950"
                    max="2200"
                    .value=${String(this.#year)}
                    @change=${(e: Event) => {
                      this.#year = Math.round(Number((e.target as HTMLInputElement).value)) || this.#year;
                      this.requestUpdate();
                    }}
                  />
                </div>
                <div class="ia-field">
                  <label for="gr-note">${this.w('publish.note')}</label>
                  <input
                    id="gr-note"
                    maxlength="500"
                    .value=${this.#note}
                    @input=${(e: Event) => {
                      this.#note = (e.target as HTMLInputElement).value;
                    }}
                  />
                </div>
                <div class="ia-actions">
                  ${this.btn('gr-publish-go', 'upload', this.w('publish.go', { year: this.#year }), () => void this.#publish(rule), { main: true, disabled: !!this.#cmd.busy })}
                </div>
              </div>
            </details>`
          : html`<p class="ia-muted">${this.w('versions.frozen')}</p>`
      }
      ${this.#cmd.failure()}`;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    return html`<section class="ia-page ia-p5 gr-rules">
      <div class="ia-head"><h1>${this.w('rules.title')}</h1></div>
      ${this.#data.render(
        this.i18n,
        ({ cat, p, rule }) =>
          html` <div class="ia-field">
              <label for="gr-prog">${this.w('rules.programme')}</label>
              <select
                id="gr-prog"
                @change=${(e: Event) => {
                  this.#programme = (e.target as HTMLSelectElement).value;
                  void this.#data.reload();
                }}
              >
                ${cat.programmes.map(x => html`<option value=${x.id} ?selected=${x.id === p?.id}>${x.code} · ${x.name}</option>`)}
              </select>
            </div>
            ${
              !rule || !this.#tree
                ? html`<div class="ia-state ia-empty">
                    <p>${this.w('rules.none')}</p>
                    ${p ? this.btn('gr-start', 'plus', this.w('rules.start'), () => void this.#start(p), { main: true }) : nothing}
                    ${this.#cmd.failure('start')}
                  </div>`
                : html`${this.#bar(rule)}
                    ${this.views('grad.rules', [
                      { key: 'blocks', label: this.w('view.blocks'), icon: 'list' },
                      { key: 'table', label: this.w('view.table'), icon: 'doc' },
                    ])}
                    <div class="gr-view" data-view=${this.view}>
                      ${(() => {
                        const tree = this.shown ? this.#version?.tree : this.#tree;
                        if (!tree) return html`<p class="ia-muted" role="status">${this.t('inst.state.loading')}</p>`;
                        return this.view === 'table'
                          ? this.#table(cat, rule, tree)
                          : html`<div class="gr-tree">${this.#node(cat, p, tree, [], this.shown === 0)}</div>`;
                      })()}
                    </div>`
            }`,
        { when: v => !v.cat.programmes.length, text: this.w('rules.noProgrammes') },
      )}
    </section>`;
  }
}
