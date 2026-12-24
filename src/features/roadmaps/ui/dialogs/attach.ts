/**
 * 📦 Subjects the learner already has, on steps (docs/CURRICULUM.md §9):
 *   NoemaRoadmapAttach.open(port, account, { cid, nid })    which of my subjects teaches this step?
 *   NoemaRoadmapAttach.open(port, account, { subject })     "Put on a map…": which Roadmap, which step?
 *   NoemaRoadmapAttachMany.open(port, account, cid)         many steps at once (while a map is created, or any time)
 * Only the step a subject is attached to is re-planned (application/attach.ts).
 */
import { html, nothing, type PropertyValues, type TemplateResult } from 'lit';
import { order } from '../../domain/graph.ts';
import {
  attachable,
  attachWarning,
  bestStepFor,
  placeOf,
  roadmapsWithSteps,
  searchSubjects,
  suggestAttachments,
  type SubjectChoice,
} from '../../domain/dialogs.ts';
import type { Roadmap } from '../../domain/model.ts';
import { iconOf, RoadmapDialog } from './base.ts';
import { NoemaRoadmapNew } from './new-roadmap.ts';
import { openIn, stepAttach } from './open.ts';
import type { DialogsPort } from './port.ts';

export interface AttachDone {
  readonly cid: string;
  readonly nid: string;
  readonly subjectId: string;
}

/** The base of both: the warning before a subject is attached. */
abstract class AttachBase extends RoadmapDialog {
  /** where a subject is now: on a step, on several, on the Shelf */
  protected whereOf(id: string): string {
    const p = placeOf(this.dlg.stepsOf(this.account, id));
    return p.kind === 'shelf'
      ? '📚 ' + this.t('roadmap.map.att.onShelf')
      : p.kind === 'step'
        ? this.t('roadmap.map.att.onStep', { title: p.title })
        : this.t('roadmap.map.att.onSteps', { n: p.n });
  }

  protected warning(c: Roadmap | null, nid: string | null): TemplateResult | typeof nothing {
    const w = c && nid ? attachWarning(c, nid) : null;
    if (!w) return nothing;
    return html`<div class="cm-attachwarn" role="note">
      <b>${'⚠️ ' + this.t('roadmap.map.att.wOnly') + ' '}</b>${
        (w.redesign ? this.t('roadmap.map.att.wRedesign') : this.t('roadmap.map.att.wPlanned')) +
        ' ' +
        (w.shelf ? this.t('roadmap.map.att.wShelf') + ' ' : '') +
        (w.kids ? this.t('roadmap.map.att.wKids', { n: w.kids }) + ' ' : '') +
        this.t('roadmap.map.att.wSubject')
      }${w.shared ? html`<div class="cm-attachshared">${'👥 ' + this.t('roadmap.map.att.wShared')}</div>` : nothing}
    </div>`;
  }
}

export class NoemaRoadmapAttach extends AttachBase {
  static override properties = {
    ...RoadmapDialog.properties,
    pickS: { state: true },
    pickC: { state: true },
    pickN: { state: true },
    term: { state: true },
    busy: { state: true },
  };
  declare pickS: string | null;
  declare pickC: string | null;
  declare pickN: string | null;
  declare term: string;
  declare busy: boolean;
  cid: string | null = null;
  nid: string | null = null;
  subject: SubjectChoice | null = null;
  subs: SubjectChoice[] = [];
  onDone: (d: AttachDone) => void = () => undefined;
  #own: Roadmap[] = [];

  static async open(
    port: DialogsPort,
    account: string,
    o: { cid?: string | null; nid?: string | null; subject?: SubjectChoice | null; onDone?: (d: AttachDone) => void } = {},
  ): Promise<NoemaRoadmapAttach> {
    const subs = o.subject ? [] : attachable(await port.subjects(account));
    const el = Object.assign(new NoemaRoadmapAttach(), {
      account,
      cid: o.cid ?? null,
      nid: o.nid ?? null,
      subject: o.subject ?? null,
      subs,
      ...(o.onDone ? { onDone: o.onDone } : {}),
    });
    return openIn(port, el, ['cg-box', 'cm-attach']);
  }

  constructor() {
    super();
    this.pickS = null;
    this.pickC = null;
    this.pickN = null;
    this.term = '';
    this.busy = false;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.#own = roadmapsWithSteps(this.data.list(this.account));
    const on = this.cid && this.nid ? this.data.roadmap(this.account, this.cid)?.nodes[this.nid]?.pack?.id : null;
    if (on) this.subs = this.subs.filter(s => s.id !== on); // not the subject on this step already
    this.pickS = this.subject?.id ?? null;
    this.pickC = this.cid ?? this.#own[0]?.id ?? null;
    this.pickN = this.nid;
    if (this.subject && this.pickC) this.#fill(this.pickC);
  }

  /** a Roadmap chosen: its step that the subject most likely teaches */
  #fill(cid: string): void {
    this.pickC = cid;
    const c = this.data.roadmap(this.account, cid);
    this.pickN = c && this.subject ? bestStepFor(c, this.subject.title) : null;
  }

  protected override updated(changed: PropertyValues<this>): void {
    super.updated(changed);
    const sel = this.querySelector<HTMLSelectElement>('select[name=step]');
    if (sel) sel.value = this.pickN ?? ''; // the step proposed for the Roadmap chosen
  }

  async #go(): Promise<void> {
    const { pickC, pickN, pickS } = this;
    if (!pickC || !pickN || !pickS) return;
    this.busy = true;
    const ok = await stepAttach(this.data, this.i18n).attach(this.account, pickC, pickN, pickS);
    if (ok) {
      this.close();
      this.onDone({ cid: pickC, nid: pickN, subjectId: pickS });
    } else this.busy = false;
  }

  /** which of my subjects teaches this step? */
  #chips(): TemplateResult {
    const items = searchSubjects(this.subs, this.term);
    return html`<div>
      <input
        class="noema-input noema-search"
        placeholder=${'🔎 ' + this.t('roadmap.map.att.search')}
        aria-label=${this.t('roadmap.map.att.search')}
        @input=${(e: Event) => {
          this.term = (e.target as HTMLInputElement).value;
        }}
      />
      <div class="noema-chips cm-attachchips">
        ${items.map(
          s =>
            html`<button
              class=${'noema-chip cm-attachchip' + (this.pickS === s.id ? ' on' : '')}
              aria-pressed=${String(this.pickS === s.id)}
              data-id=${s.id}
              title=${s.description ?? ''}
              @click=${() => {
                this.pickS = s.id;
              }}
            >
              <span class="e">${s.emoji || '📘'}</span><span class="t">${s.title}</span><span class="o tiny">${this.whereOf(s.id)}</span>
            </button>`,
        )}
        ${
          items.length
            ? nothing
            : html`<p class="tiny">${this.subs.length ? this.t('roadmap.map.att.noMatch') : this.t('roadmap.map.att.noOther')}</p>`
        }
      </div>
    </div>`;
  }

  /** which Roadmap, which step? */
  #where(subject: SubjectChoice): TemplateResult {
    if (!this.#own.length)
      return html`<div class="empty">
        <p>${this.t('roadmap.map.att.noRoadmap')}</p>
        <button
          class="btn"
          @click=${() => {
            this.close();
            NoemaRoadmapNew.open(this.dlg, this.account);
          }}
        >
          ${'➕ ' + this.t('roadmap.map.lib.new')}
        </button>
      </div>`;
    const c = this.pickC ? this.data.roadmap(this.account, this.pickC) : null;
    const step = (id: string): TemplateResult => {
      const n = c?.nodes[id],
        pk = n?.pack ?? {};
      const suffix = pk.assigned
        ? ` — 📦 ${pk.title || pk.id || ''}`
        : pk.status === 'ready'
          ? ' — ⚡ ' + this.t('roadmap.map.st.prepared')
          : pk.status === 'generating'
            ? ' — ⏳ ' + this.t('roadmap.map.st.beingPrepared')
            : '';
      return html`<option
        value=${id}
        ?disabled=${pk.status === 'generating' || (!!pk.assigned && pk.id === subject.id)}
        ?selected=${this.pickN === id}
      >
        ${`${iconOf(n?.role)} ${n?.title ?? id}${suffix}`}
      </option>`;
    };
    return html`<div class="noema-form">
      <label class="cg-field"
        >${this.t('roadmap.map.att.roadmap')}<select
          class="noema-input"
          aria-label=${this.t('roadmap.map.att.roadmap')}
          @change=${(e: Event) => {
            this.#fill((e.target as HTMLSelectElement).value);
          }}
        >
          ${this.#own.map(
            x =>
              html`<option value=${x.id} ?selected=${x.id === this.pickC}>
                ${(x.shared && !x.shared.ended ? '👥 ' : '🧭 ') + (x.title || x.goal || '')}
              </option>`,
          )}
        </select></label
      ><label class="cg-field"
        >${this.t('roadmap.map.att.step')}<select
          class="noema-input"
          name="step"
          aria-label=${this.t('roadmap.map.att.step')}
          @change=${(e: Event) => {
            this.pickN = (e.target as HTMLSelectElement).value || null;
          }}
        >
          <option value="" ?selected=${!this.pickN}>${'— ' + this.t('roadmap.map.att.chooseStep') + ' —'}</option>
          ${c ? order(c).map(step) : nothing}
        </select></label
      >
    </div>`;
  }

  protected override render(): TemplateResult {
    const subject = this.subject,
      n0 = this.cid && this.nid ? this.data.roadmap(this.account, this.cid)?.nodes[this.nid] : null;
    const c = this.pickC ? this.data.roadmap(this.account, this.pickC) : null;
    return html`${this.head(
        '📦 ' +
          (subject
            ? this.t('roadmap.map.att.putTitle', { title: subject.title })
            : this.t('roadmap.map.att.forTitle', { title: n0?.title ?? '' })),
        subject ? this.t('roadmap.map.att.putLead') : this.t('roadmap.map.att.forLead'),
      )}${subject ? this.#where(subject) : this.#chips()}
      <div>${this.warning(c, this.pickN)}</div>
      <div class="tiny cg-kstat bad"></div>
      <div class="row noema-ovfoot">
        <button
          class="btn primary cm-attachgo"
          ?disabled=${this.busy || !(this.pickS && this.pickC && this.pickN)}
          @click=${() => void this.#go()}
        >
          ${'📦 ' + this.t('roadmap.map.att.go')}</button
        >${this.closeButton('roadmap.map.cancel')}
      </div>`;
  }
}

export class NoemaRoadmapAttachMany extends AttachBase {
  static override properties = { ...RoadmapDialog.properties, picks: { state: true }, msg: { state: true }, busy: { state: true } };
  /** step id → the subject chosen for it ('' none) */
  declare picks: Record<string, string>;
  declare msg: string;
  declare busy: boolean;
  cid = '';
  subs: SubjectChoice[] = [];
  onDone: (attached: number) => void = () => undefined;

  static async open(port: DialogsPort, account: string, cid: string, o: { onDone?: (attached: number) => void } = {}): Promise<void> {
    const subs = attachable(await port.subjects(account));
    const el = Object.assign(new NoemaRoadmapAttachMany(), { account, cid, subs, ...(o.onDone ? { onDone: o.onDone } : {}) });
    openIn(port, el, ['cg-box', 'cm-attachmany']);
  }

  constructor() {
    super();
    this.picks = {};
    this.msg = '';
    this.busy = false;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    const c = this.data.roadmap(this.account, this.cid);
    if (c)
      this.picks = Object.fromEntries(
        order(c).map(id => {
          const pk = c.nodes[id]?.pack;
          return [id, pk?.assigned ? (pk.id ?? '') : ''];
        }),
      );
  }

  #rows(c: Roadmap): { id: string; text: string; value: string; disabled: boolean }[] {
    return order(c).map(id => {
      const n = c.nodes[id];
      return {
        id,
        text: n ? n.title + ' ' + (n.summary ?? '') : id,
        value: this.picks[id] ?? '',
        disabled: n?.pack?.status === 'generating',
      };
    });
  }

  #suggest(c: Roadmap): void {
    const got = suggestAttachments(this.#rows(c), this.subs);
    this.picks = { ...this.picks, ...Object.fromEntries(got) };
    this.msg = got.size ? '✨ ' + this.t('roadmap.map.att.suggested', { n: got.size }) : this.t('roadmap.map.att.noSuggest');
  }

  async #go(c: Roadmap): Promise<void> {
    this.busy = true;
    const acc = this.account,
      A = stepAttach(this.data, this.i18n);
    let k = 0;
    for (const r of this.#rows(c)) {
      const cur = this.data.roadmap(acc, this.cid)?.nodes[r.id];
      if (!cur || r.disabled) continue;
      const want = r.value;
      if (want && !(cur.pack?.assigned && cur.pack.id === want)) {
        if (await A.attach(acc, this.cid, r.id, want, { quiet: true })) k++;
      } else if (!want && cur.pack?.assigned) this.dlg.edit.detach(acc, this.cid, r.id);
    }
    this.close();
    if (k) this.toast('📦 ' + this.t('roadmap.map.att.manyDone', { n: k }), 4000);
    this.onDone(k);
  }

  protected override render(): TemplateResult {
    const c = this.data.roadmap(this.account, this.cid);
    if (!c) return html``;
    return html`${this.head('📦 ' + this.t('roadmap.map.new.useHave'), this.t('roadmap.map.att.manyLead'))}
      <div class="cm-attachwarn tiny" role="note">${'⚠️ ' + this.t('roadmap.map.att.manyWarn')}</div>
      ${
        this.subs.length
          ? html`<div class="row">
              <button
                class="btn small"
                @click=${() => {
                  this.#suggest(c);
                }}
              >
                ${'✨ ' + this.t('roadmap.map.att.suggest')}</button
              ><span class="tiny">${this.msg}</span>
            </div>`
          : html`<p class="tiny">${this.t('roadmap.map.att.noSubjects')}</p>`
      }
      <ol class="cm-attachlist">
        ${order(c).map(id => {
          const n = c.nodes[id],
            gen = n?.pack?.status === 'generating',
            v = this.picks[id] ?? '';
          return html`<li>
            <span class="cm-attachstep">${`${iconOf(n?.role)} ${n?.title ?? id}`}</span
            ><select
              class="noema-input"
              aria-label=${this.t('roadmap.map.att.subjectFor', { title: n?.title ?? id })}
              ?disabled=${gen}
              @change=${(e: Event) => {
                this.picks = { ...this.picks, [id]: (e.target as HTMLSelectElement).value };
              }}
            >
              <option value="" ?selected=${!v}>
                ${n?.pack?.status === 'ready' && !n.pack.assigned ? '⚡ ' + this.t('roadmap.map.att.ownPrepared') : '— ' + this.t('roadmap.map.att.none') + ' —'}
              </option>
              ${this.subs.map(s => html`<option value=${s.id} ?selected=${v === s.id}>${`${s.emoji || '📘'} ${s.title}`}</option>`)}
            </select>
          </li>`;
        })}
      </ol>
      <div class="row noema-ovfoot">
        <button class="btn primary cm-attachmanygo" ?disabled=${this.busy} @click=${() => void this.#go(c)}>
          ${'📦 ' + this.t('roadmap.map.att.manyGo')}</button
        >${this.closeButton('roadmap.map.cancel')}
      </div>`;
  }
}
