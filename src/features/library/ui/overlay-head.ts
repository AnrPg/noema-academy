/**
 * The head of a classic dialog (.noema-ovhead: a title and a quiet line under it), as the app's overlays draw it.
 */
import { html, nothing, type TemplateResult } from 'lit';

export const overlayHead = (title: string, sub?: string | null): TemplateResult =>
  html`<div class="noema-ovhead">
    <div>
      <h1>${title}</h1>
      ${sub ? html`<p class="muted">${sub}</p>` : nothing}
    </div>
  </div>`;
