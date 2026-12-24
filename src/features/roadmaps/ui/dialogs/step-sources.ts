/**
 * 📚 The sources of a step: the learner's own files (at the step's pages) and the sources of the subject prepared for it,
 * each opened in the viewer when its file is on this device.
 *
 *   NoemaRoadmapStepSources.open(port, account, cid, id)
 */
import { html, nothing, type TemplateResult } from 'lit';
import type { I18n } from '../../../../ports/i18n.ts';
import { packSources, type PackSource, type PackWithSources } from '../../domain/dialogs.ts';
import type { MaterialFile, Roadmap } from '../../domain/model.ts';
import { RoadmapDialog } from './base.ts';
import { openIn } from './open.ts';
import type { DialogsPort, SourceAvailability } from './port.ts';

/** 👁 a file of a step's material in the viewer (at its first page). */
export async function openMaterial(port: DialogsPort, i18n: I18n, account: string, c: Roadmap, id: string, f: MaterialFile): Promise<void> {
  const rec = await port.materialFile(account, c, id, f).catch(() => null); // not readable here: said below
  if (!rec?.blob) {
    port.toast('⚠️ ' + i18n.t('roadmap.map.mat.notHere'), 4000);
    return;
  }
  port.view({
    blob: rec.blob,
    name: f.name,
    ...(rec.type ? { type: rec.type } : {}),
    title: f.name,
    subtitle: (c.nodes[id]?.title ?? '') + (f.range ? ' · ' + i18n.t('roadmap.map.mat.pagesRange', { a: f.range[0], b: f.range[1] }) : ''),
    ...(f.range ? { page: f.range[0] } : {}),
  });
}

/** 👁 a source of a prepared subject: its link, or its stored file. */
async function openSource(
  port: DialogsPort,
  i18n: I18n,
  account: string,
  sid: string,
  s: PackSource,
  av: SourceAvailability,
): Promise<void> {
  if (av.url && !av.meta) {
    port.view({ url: av.url, title: s.title, ...(s.subtitle ? { subtitle: s.subtitle } : {}) });
    return;
  }
  const rec = await port.sourceFile(account, sid, s.id).catch(() => null); // not readable here: said below
  if (!rec?.blob) {
    port.toast('⚠️ ' + i18n.t('roadmap.map.mat.notHere'), 4000);
    return;
  }
  port.view({
    blob: rec.blob,
    ...(rec.name ? { name: rec.name } : {}),
    ...(rec.type ? { type: rec.type } : {}),
    title: s.title,
    ...(s.subtitle ? { subtitle: s.subtitle } : {}),
  });
}

export class NoemaRoadmapStepSources extends RoadmapDialog {
  static override properties = { ...RoadmapDialog.properties, pack: { state: true }, loading: { state: true } };
  declare pack: PackWithSources | null;
  declare loading: boolean;
  cid = '';
  stepId = '';

  static open(port: DialogsPort, account: string, cid: string, id: string, c: Roadmap | null): void {
    if (!c?.nodes[id]) return;
    openIn(port, Object.assign(new NoemaRoadmapStepSources(), { account, cid, stepId: id }), ['cg-box', 'cm-srcbox']);
  }

  constructor() {
    super();
    this.pack = null;
    this.loading = false;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    const pk = this.data.roadmap(this.account, this.cid)?.nodes[this.stepId]?.pack;
    if (pk?.id && pk.status === 'ready') {
      this.loading = true;
      void this.dlg
        .loadSubject(this.account, pk.id)
        .catch(() => null) // a subject that does not load: its sources are not listed
        .then(p => {
          this.pack = p;
          this.loading = false;
        });
    }
  }

  #row(ic: string, title: string, sub: string, open: (() => void) | null): TemplateResult {
    return html`<button class="cm-srcrow" ?disabled=${!open} @click=${() => open?.()}>
      <span class="cm-srcic" aria-hidden="true">${ic}</span
      ><span class="grow"><b>${title}</b>${sub ? html`<small>${sub}</small>` : nothing}</span>${
        open ? html`<span class="cm-srceye" aria-hidden="true">👁</span>` : nothing
      }
    </button>`;
  }

  protected override render(): TemplateResult {
    const c = this.data.roadmap(this.account, this.cid),
      n = c?.nodes[this.stepId];
    if (!c || !n) return html``;
    const files = n.material?.files ?? [],
      pk = n.pack ?? {},
      acc = this.account;
    const rows: TemplateResult[] = files.map(f =>
      this.#row('📎', f.name, f.range ? this.t('sh.srcPages', { p: `${String(f.range[0])}–${String(f.range[1])}` }) : '', () => {
        void openMaterial(this.dlg, this.i18n, acc, c, this.stepId, f);
      }),
    );
    if (pk.id && !this.loading)
      for (const { source: s, chapters } of packSources(
        this.pack,
        files.map(f => f.srcId),
      )) {
        const av = this.dlg.sourceAvailable(acc, pk.id, s),
          sid = pk.id;
        rows.push(
          this.#row(
            s.emoji || '📘',
            s.title,
            [s.pages, chapters.join(' · '), av ? '' : this.t('sh.srcNoFile')].filter(Boolean).join(' · '),
            av
              ? () => {
                  void openSource(this.dlg, this.i18n, acc, sid, s, av);
                }
              : null,
          ),
        );
      }
    return html`<div class="row cm-srchead">
        <h3 class="grow" data-dialog-name=${this.t('sh.stepSources')}>${'📚 ' + this.t('sh.stepSources')}</h3>
        <button
          class="btn small ghost"
          aria-label=${this.t('roadmap.map.close')}
          @click=${() => {
            this.close();
          }}
        >
          ✕
        </button>
      </div>
      <p class="tiny">${n.title}</p>
      <div class="cm-srclist">
        ${rows}${this.loading ? html`<p class="tiny">⏳</p>` : rows.length ? nothing : html`<p class="tiny">${this.t('sh.noSources')}</p>`}
      </div>`;
  }
}
