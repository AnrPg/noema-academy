/**
 * ⚙️ How a Roadmap is prepared (ahead, the limit, the AI, review, pause), the AI keys, many steps ahead in the Claude app
 * (<noema-roadmap-prepare-ahead>), re-planning every step not prepared yet, export, delete (a member: leave).
 *
 *   NoemaRoadmapSettings.open(port, account, c, { onGone })   onGone: the Roadmap was deleted or left
 */
import { html, nothing, type TemplateResult } from 'lit';
import { applySettings, PREFETCH_CHOICES, replanCounts, replanHow } from '../../domain/dialogs.ts';
import type { Roadmap } from '../../domain/model.ts';
import { aheadOptions, RoadmapDialog } from './base.ts';
import { openIn } from './open.ts';
import type { DialogsPort } from './port.ts';

/** ⬇️ The Roadmap as a file (curriculum-<id>.json). */
export function exportRoadmap(port: DialogsPort, c: Roadmap | null, cid: string): void {
  port.download(new Blob([JSON.stringify(c, null, 1)], { type: 'application/json' }), `curriculum-${cid}.json`);
}

export class NoemaRoadmapSettings extends RoadmapDialog {
  static override properties = { ...RoadmapDialog.properties, replanLog: { state: true }, replanning: { state: true } };
  declare replanLog: string;
  declare replanning: boolean;
  cid = '';
  onGone: () => void = () => undefined;

  static open(port: DialogsPort, account: string, c: Roadmap | null, o: { onGone?: () => void } = {}): void {
    if (!c) return;
    openIn(port, Object.assign(new NoemaRoadmapSettings(), { account, cid: c.id, ...(o.onGone ? { onGone: o.onGone } : {}) }), [
      'cm-settings',
    ]);
  }

  constructor() {
    super();
    this.replanLog = '';
    this.replanning = false;
  }

  #gone(): void {
    this.close();
    this.onGone();
  }

  #save(): void {
    const cur = this.data.roadmap(this.account, this.cid);
    if (!cur) return;
    const v = (n: string): string => this.field(`[name=${n}]`)?.value ?? '',
      review = this.field('[name=review]'); // a member has none: the owner decides
    applySettings(cur, {
      prefetch: Number(v('prefetch')),
      nodeBudget: Number(v('budget')),
      provider: v('provider'),
      review: review ? review.checked : !cur['autoApprove'],
    });
    this.dlg.save(this.account, cur);
    this.dlg.setPaused(!!this.field('[name=pause]')?.checked);
    this.close();
    this.dlg.kick();
  }

  async #replanAll(todo: number, fixed: number, how: string): Promise<void> {
    const t = this.t.bind(this);
    if (
      !this.dlg.confirm(
        t('roadmap.map.set.replanConfirm', { n: todo, how }) +
          (fixed ? '\n' + t('roadmap.map.set.replanFixed', { n: fixed }) : '') +
          '\n' +
          t('roadmap.map.set.replanReview'),
      )
    )
      return;
    this.replanning = true;
    this.replanLog = '⏳ …';
    try {
      const r = await this.dlg.edit.replanAll(this.account, this.cid, {
        instruction: (this.field('[name=wish]')?.value ?? '').trim(),
        onLog: m => {
          this.replanLog = m;
        },
      });
      if (r.error) this.replanLog = '⚠️ ' + this.i18n.err(r.error);
      else if (r.queued) {
        this.replanLog = '💬 ' + t('roadmap.map.set.queued', { n: r.count ?? 0 });
        this.dlg.push(this.account);
      } else this.replanLog = '✅ ' + t('roadmap.map.set.replanned', { n: r.count ?? 0 });
    } catch (e) {
      this.replanLog = '⚠️ ' + this.i18n.err(e);
    }
    this.replanning = false;
  }

  async #delete(member: boolean, c: Roadmap): Promise<void> {
    const acc = this.account,
      cid = this.cid;
    if (member) {
      if (!this.dlg.confirm(this.t('roadmap.map.set.leaveConfirm', { title: c.title || c.goal || '' }))) return;
      await this.dlg.leave(acc, cid);
      this.#gone();
      return;
    }
    const sh = this.data.roadmap(acc, cid)?.shared,
      owner = !!sh && !sh.ended && sh.role === 'owner';
    if (!this.dlg.confirm(this.t('roadmap.map.set.deleteConfirm') + (owner ? '\n' + this.t('roadmap.map.set.deleteShared') : ''))) return;
    if (owner)
      await this.data.share.unpublish(acc, cid).catch((e: unknown) => {
        this.toast('⚠️ ' + this.i18n.err(e), 5000);
      });
    this.dlg.remove(acc, cid);
    this.#gone();
  }

  protected override render(): TemplateResult {
    const c = this.data.roadmap(this.account, this.cid);
    if (!c) return html``;
    const acc = this.account,
      member = this.data.isMember(c),
      prov = c.provider || 'auto';
    // ✨ re-plan every step not prepared yet, with the Roadmap's own AI
    const { todo, fixed } = replanCounts(c),
      how = replanHow(c.provider, this.dlg.pick(acc, c.provider ?? ''));
    const provOpt = (v: string, label: string): TemplateResult => html`<option value=${v} ?selected=${v === prov}>${label}</option>`;
    return html`${this.head(
        '⚙️ ' + (c.title || c.goal || ''),
        this.t('roadmap.map.set.sub', {
          n: Object.keys(c.nodes).length,
          date: c.created ? this.i18n.format.date(c.created, { year: 'numeric', month: 'numeric', day: 'numeric' }) : '',
        }),
        this.t('roadmap.map.set.dialogName', { title: c.title || c.goal || '' }),
      )}
      <div class="noema-form">
        <label class="cg-field"
          >${this.t('roadmap.map.new.prepAhead')}<select class="noema-input" name="prefetch">
            ${aheadOptions(this.t.bind(this), 'roadmap.map.set.ahead', PREFETCH_CHOICES, Number(c['prefetch'] ?? 3))}
          </select></label
        ><label class="cg-field"
          >${this.t('roadmap.map.set.limit')}<input
            class="noema-input cg-budget"
            name="budget"
            type="number"
            min="1"
            .value=${String((c['nodeBudget'] as number | undefined) || 8)} /></label
        ><label class="cg-field"
          >${this.t('roadmap.map.set.aiNew')}<select class="noema-input" name="provider">
            ${provOpt('claudeapp', '💬 ' + this.t('roadmap.map.set.app'))}${provOpt('auto', this.t('roadmap.map.set.auto'))}${provOpt(
              'claude',
              this.t('roadmap.map.ai.claude'),
            )}${provOpt('gemini', 'Gemini' /* i18n-ignore (a product name) */)}
          </select></label
        >
        ${
          member
            ? html`<p class="tiny">
                ${'👥 ' + this.t('roadmap.map.set.member', { who: c.shared?.ownerName || this.t('roadmap.map.lib.itsOwner') })}
              </p>`
            : html`<label class="tiny"
                ><input type="checkbox" name="review" .checked=${!c['autoApprove']} />${' ' + this.t('roadmap.map.set.review')}</label
              >`
        }
        <label class="tiny"
          ><input type="checkbox" name="pause" .checked=${this.dlg.paused()} />${' ' + this.t('roadmap.map.set.pause')}</label
        >
        <noema-roadmap-keys .account=${acc}></noema-roadmap-keys>
        <details class="cg-faq cm-ahead">
          <summary>${'💬 ' + this.t('roadmap.map.q.title')}</summary>
          <noema-roadmap-prepare-ahead .account=${acc} .roadmapId=${c.id}></noema-roadmap-prepare-ahead>
        </details>
        ${
          member
            ? nothing
            : html`<details class="cg-faq">
                <summary>${'✨ ' + this.t('roadmap.map.set.replanWhole')}</summary>
                <p class="tiny">
                  ${
                    this.t('roadmap.map.set.replanWhat', { how }) +
                    ' ' +
                    (fixed ? this.t('roadmap.map.set.replanKeep', { n: fixed }) + ' ' : '') +
                    this.t('roadmap.map.set.replanAgain')
                  }
                </p>
                <input
                  class="noema-input"
                  name="wish"
                  placeholder=${this.t('roadmap.map.set.wishPh')}
                  aria-label=${this.t('roadmap.map.ed.wishLabel')}
                />
                <div class="row">
                  <button
                    class="btn small cm-replanall"
                    ?disabled=${!todo || this.replanning}
                    @click=${() => void this.#replanAll(todo, fixed, how)}
                  >
                    ${'✨ ' + this.t('roadmap.map.set.replanAll', { n: todo })}
                  </button>
                </div>
                <div class="tiny cm-replanlog">${this.replanLog}</div>
              </details>`
        }
      </div>
      <div class="row noema-ovfoot">
        <button
          class="btn primary cm-savesettings"
          @click=${() => {
            this.#save();
          }}
        >
          ${this.t('roadmap.map.ed.save')}</button
        ><button
          class="btn small"
          @click=${() => {
            exportRoadmap(this.dlg, this.data.roadmap(acc, this.cid), this.cid);
          }}
        >
          ${'⬇️ ' + this.t('roadmap.map.set.export')}</button
        >${
          member
            ? html`<button class="btn small ghost cm-leave" @click=${() => void this.#delete(true, c)}>
                ${'↩ ' + this.t('roadmap.map.set.leave')}
              </button>`
            : html`<button class="btn small ghost" @click=${() => void this.#delete(false, c)}>
                ${'🗑 ' + this.t('roadmap.map.delete')}
              </button>`
        }${this.closeButton()}
      </div>`;
  }
}
