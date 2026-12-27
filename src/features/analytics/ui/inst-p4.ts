/**
 * What the screens of "Grades & reports" (UI-4: the grades area's warnings, reports, normalisation and portfolio, and the
 * reports area) share, on top of the institutions kit (src/ui/screens/inst/kit.ts): a switch between the views of one
 * screen (the owner's "all options built": the chosen one first, the others a press away), a file the browser downloads,
 * a share as a pale bar with its number, the "hidden: fewer than 5" state of an aggregate, and the sheet of these classes
 * (every rule under .ia-p4). Bundled into each area's piece that uses it.
 */
import { css, html, nothing, type TemplateResult } from 'lit';
import { styleMap } from 'lit/directives/style-map.js';
import { hiddenCell, instPick, instViewOf } from '../../../ui/screens/inst/kit.ts';

/** a view of a screen: its key (the address's ?view=) and its words */
export interface P4View {
  readonly key: string;
  readonly label: string;
}

/**
 * The views of a screen as a row of pressed / not pressed buttons (a group named by `label`); the first is the default.
 * `pick` gets the key of the one pressed (it goes to ?view=). The shared kit's row (S3-23).
 */
export const viewSwitch = (label: string, views: readonly P4View[], current: string, pick: (key: string) => void): TemplateResult =>
  instPick(label, views, current, pick, 'p4-views');

/** the view named by the address (?view=), else the first */
export const viewOf = instViewOf;

/** the browser saves `content` as a file named `name` */
export function download(doc: Document, name: string, mime: string, content: string): void {
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const a = doc.createElement('a');
  a.href = url;
  a.download = name;
  a.rel = 'noopener';
  doc.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1000);
}

/** a share 0–1 as a pale bar beside its words (the number is in the words; the bar is decoration) */
export const shareBar = (label: string | TemplateResult, ratio: number | null, value: string): TemplateResult =>
  html`<div class="p4-bar">
    <span class="p4-bar-l">${label}</span><b>${value}</b>
    ${
      ratio === null
        ? nothing
        : html`<span class="p4-bar-t" aria-hidden="true"
            ><i style=${styleMap({ '--p4-w': `${Math.round(Math.max(0, Math.min(1, ratio)) * 100)}%` })}></i
          ></span>`
    }
  </div>`;

/** "Hidden" with a lock and ⓘ saying why: the shared kit's */
export { hiddenCell };

/** a pill of a state: ok (pale green), warn (pale amber), or the accent */
export const pill = (text: string, tone: 'ok' | 'warn' | 'acc' | 'plain' = 'acc', attrs = ''): TemplateResult =>
  html`<span class="ia-pill p4-${tone}" data-pill=${attrs || nothing}>${text}</span>`;

// prettier-ignore
export const P4_CSS = css`
.ia-p4 [hidden]{display:none !important}
.ia-p4 .p4-views{display:flex;flex-wrap:wrap;gap:6px;min-width:0}
.ia-p4 .p4-view{min-height:36px;padding:4px 12px;font-size:.9rem}
.ia-p4 .p4-view[aria-pressed='true']{border-color:var(--ia-acc);background:var(--ia-soft);color:var(--ia-acc)}
/* Learning (round 2 S3-R2-15): the screen's tabs as an underlined row; "Show as" a smaller segmented control with its label */
.ia-p4 .p4-views.rp-tabs{gap:0 4px;border-bottom:1px solid var(--ia-line)}
.ia-p4 .rp-tabs .ia-view{border:0;border-radius:0;background:none;border-bottom:3px solid transparent;margin-bottom:-1px;min-height:44px;padding:6px 12px;color:var(--ia-ink2);font-weight:600}
.ia-p4 .rp-tabs .ia-view[aria-pressed='true']{background:none;color:var(--ia-acc);border-bottom-color:var(--ia-acc)}
.ia-p4 .rp-showrow{display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px;min-width:0}
.ia-p4 .rp-showrow>.rp-showlb{color:var(--ia-ink2);font-size:.88rem}
.ia-p4 .p4-views.rp-show{display:inline-flex;flex-wrap:wrap;gap:0;border:1px solid var(--ia-line);border-radius:8px;overflow:hidden;max-width:100%}
.ia-p4 .rp-show .ia-view{border:0;border-radius:0;min-height:32px;padding:2px 10px;font-size:.85rem}
.ia-p4 .rp-show .ia-view+.ia-view{border-inline-start:1px solid var(--ia-line)}
.ia-p4 .p4-ok{background:var(--ok-soft,#e7f4ec);color:var(--ok-text,#1d6b3c)}
.ia-p4 .p4-warn{background:var(--warn-soft,#fbf0dc);color:var(--warn-text,#7a4b00)}
.ia-p4 .p4-plain{background:var(--bg,#f6f4ef);color:var(--ia-ink2)}
.ia-p4 .p4-bar{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:2px 10px;align-items:baseline;min-width:0}
.ia-p4 .p4-bar-l{min-width:0}
.ia-p4 .p4-bar-t{grid-column:1/-1;display:block;block-size:6px;border-radius:3px;background:var(--ia-line);overflow:hidden}
.ia-p4 .p4-bar-t i{display:block;block-size:100%;inline-size:var(--p4-w,0%);background:var(--ia-acc);opacity:.4}
.ia-p4 .p4-hidden{display:inline-flex;flex-wrap:wrap;align-items:center;gap:4px;color:var(--ia-ink2);font-size:.9rem}
.ia-p4 .p4-hidden svg.i,.ia-p4 .p4-note svg.i,.ia-p4 .ia-pill svg.i,.ia-p4 p.ia-muted svg.i{flex:none;vertical-align:-2px;width:14px;height:14px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
.ia-p4 .p4-note{display:flex;gap:6px;align-items:flex-start;color:var(--ia-ink2);font-size:.88rem}
.ia-p4 .p4-sec{display:grid;gap:10px;min-width:0}
.ia-p4 .p4-form{display:grid;gap:12px;max-width:600px;min-width:0}
.ia-p4 .p4-grid2{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,180px),1fr));gap:10px;min-width:0}
.ia-p4 .p4-field{display:grid;gap:4px;min-width:0}
.ia-p4 .p4-field input,.ia-p4 .p4-field select,.ia-p4 .p4-field textarea{min-height:44px;width:100%;max-width:100%;min-width:0;padding:6px 10px;border:1px solid var(--ia-line);border-radius:10px;background:var(--ia-paper);color:var(--ia-ink);font:inherit}
.ia-p4 .p4-field textarea{min-height:96px;resize:vertical}
.ia-p4 .p4-check{display:inline-flex;align-items:center;gap:8px;min-height:44px;overflow-wrap:anywhere}
.ia-p4 .p4-check input{inline-size:20px;block-size:20px;margin:0;accent-color:var(--ia-acc)}
.ia-p4 fieldset.p4-fs{display:grid;gap:4px;min-width:0;margin:0;padding:8px 12px;border:1px solid var(--ia-line);border-radius:10px}
.ia-p4 fieldset.p4-fs legend{padding:0 4px}
.ia-p4 .p4-rate{display:flex;flex-wrap:wrap;gap:6px}
.ia-p4 .p4-rate label{display:inline-grid;place-items:center;min-inline-size:44px;min-block-size:44px;border:1px solid var(--ia-line);border-radius:10px;cursor:pointer}
.ia-p4 .p4-rate input{position:absolute;opacity:0;inline-size:1px;block-size:1px}
.ia-p4 .p4-rate input:checked+span{color:var(--ia-acc);font-weight:600}
.ia-p4 .p4-rate label:has(input:checked){border-color:var(--ia-acc);background:var(--ia-soft)}
.ia-p4 .p4-rate label:has(input:focus-visible){outline:2px solid var(--ia-acc);outline-offset:2px}
.ia-p4 .p4-table{container-type:inline-size;min-width:0}
.ia-p4 .p4-table table{inline-size:100%;border-collapse:collapse}
.ia-p4 .p4-table th,.ia-p4 .p4-table td{padding:8px 6px;border-block-end:1px solid var(--ia-line);text-align:start;vertical-align:top}
.ia-p4 .p4-table thead th{color:var(--ia-ink2);font-weight:500;font-size:.85rem;overflow-wrap:normal;word-break:normal;hyphens:manual}
.ia-p4 .p4-table tr.p4-sub th{padding-inline-start:18px;font-weight:400}
.ia-p4 .p4-table tbody th[scope='row']{overflow-wrap:normal;word-break:normal;hyphens:manual;min-inline-size:9rem}
@container (max-width:560px){
.ia-p4 .p4-table thead{display:none}
.ia-p4 .p4-table tr{display:grid;gap:2px;margin-block-end:8px;padding:10px 12px;border:1px solid var(--ia-line);border-radius:12px}
.ia-p4 .p4-table td,.ia-p4 .p4-table tbody th{display:flex;flex-wrap:wrap;justify-content:space-between;gap:6px;padding:2px 0;border:0}
.ia-p4 .p4-table tr.p4-sub th{padding-inline-start:0}
.ia-p4 .p4-table td[data-label]::before{content:attr(data-label);color:var(--ia-ink2)}}
.ia-p4 .p4-soft{background:var(--bg,#f6f4ef)}
.ia-p4 .p4-quote{margin:0;padding:8px 12px;border-inline-start:3px solid var(--ia-line);color:var(--ia-ink)}
.ia-p4 details.p4-fold{border:1px solid var(--ia-line);border-radius:12px;padding:8px 12px;background:var(--ia-paper)}
.ia-p4 details.p4-fold>summary{min-height:32px;cursor:pointer}
.ia-p4 .p4-tabs{display:flex;flex-wrap:wrap;gap:4px;border-block-end:1px solid var(--ia-line)}
.ia-p4 .p4-tabs [role='tab']{min-height:44px;padding:4px 12px;border:0;border-block-end:2px solid transparent;background:none;color:var(--ia-ink2);font:inherit;cursor:pointer}
.ia-p4 .p4-tabs [role='tab'][aria-selected='true']{border-block-end-color:var(--ia-acc);color:var(--ia-acc)}
.ia-p4 .p4-tabs [role='tab']:focus-visible,.ia-p4 .p4-view:focus-visible{outline:2px solid var(--ia-acc);outline-offset:2px}
.ia-p4 .p4-heat{overflow:auto;max-inline-size:100%;border:1px solid var(--ia-line);border-radius:12px}
.ia-p4 .p4-heat table{border-collapse:collapse;font-size:.85rem}
.ia-p4 .p4-heat th,.ia-p4 .p4-heat td{padding:6px 8px;border:1px solid var(--ia-line);text-align:center;min-inline-size:64px}
.ia-p4 .p4-heat th[scope='row']{text-align:start;position:sticky;inset-inline-start:0;background:var(--ia-paper)}
/* a unit's name keeps its words whole ("Mathematics" in 64 px at 320: round 2 S3-R2-08's probe) */
.ia-p4 .p4-heat th[scope='row']{min-inline-size:12ch;overflow-wrap:normal}
.ia-p4 .p4-heat td.p4-h{background:color-mix(in srgb,var(--ia-acc) calc(var(--p4-h,0)*40%),var(--ia-paper))}
`;

/** a text field of a submitted form ('' when absent or a file) */
export const field = (f: FormData, name: string): string => {
  const v = f.get(name);
  return typeof v === 'string' ? v : '';
};
