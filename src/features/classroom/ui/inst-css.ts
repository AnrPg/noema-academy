/**
 * The class area's own sheet (docs/adr/053): every rule under `.ia-class`, on the area's tokens (kit.ts INST_CSS). Pale,
 * wrapping, nothing wider than 320 px; native fields at 44 px with a visible focus ring.
 */
import { css } from 'lit';

export const CLASS_CSS = css`
  .ia-class section {
    display: grid;
    gap: 10px;
    min-width: 0;
  }
  .ia-class form,
  .ia-class .ic-form {
    display: grid;
    gap: 10px;
    min-width: 0;
  }
  .ia-class label.ic-field {
    display: grid;
    gap: 4px;
    min-width: 0;
    font-weight: 600;
  }
  .ia-class label.ic-check {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 44px;
  }
  .ia-class input:not([type='checkbox']),
  .ia-class select,
  .ia-class textarea {
    width: 100%;
    min-width: 0;
    min-height: 44px;
    padding: 8px 10px;
    border: 1px solid var(--ia-line);
    border-radius: 10px;
    background: var(--ia-paper);
    color: var(--ia-ink);
    font: inherit;
    font-weight: 400;
  }
  .ia-class input[type='checkbox'] {
    width: 22px;
    height: 22px;
    accent-color: var(--ia-acc);
  }
  .ia-class textarea {
    min-height: 88px;
    resize: vertical;
  }
  .ia-class :is(input, select, textarea):focus-visible {
    outline: 2px solid var(--ia-acc);
    outline-offset: 1px;
  }
  .ia-class .ia-btn.ic-main {
    border-color: var(--ia-acc);
    background: var(--ia-soft);
    color: var(--ia-acc);
  }
  .ia-class a.ia-btn {
    text-decoration: none;
  }
  .ia-class .ic-two {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 180px), 1fr));
    gap: 10px;
  }
  .ia-class .ic-code {
    font-family: ui-monospace, monospace;
    font-size: 1.3rem;
    letter-spacing: 0.12em;
  }
  .ia-class .ic-id {
    font-family: ui-monospace, monospace;
    font-size: 0.85rem;
  }
  .ia-class .ic-body {
    white-space: pre-wrap;
  }
  .ia-class .ic-err {
    color: var(--bad-ink, #9b2c2c);
  }
  .ia-class .ic-terms {
    display: grid;
    gap: 6px;
    margin: 0;
  }
  .ia-class .ic-terms dt {
    color: var(--ia-ink2);
    font-size: 0.9rem;
  }
  .ia-class .ic-terms dd {
    margin: 0 0 6px;
  }
  .ia-class .ic-pills {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .ia-class .ia-ico svg.i {
    width: 16px;
    height: 16px;
  }
  .ia-class details > summary {
    min-height: 44px;
    display: flex;
    align-items: center;
    cursor: pointer;
    font-weight: 600;
  }
  .ia-class details > summary:focus-visible {
    outline: 2px solid var(--ia-acc);
    outline-offset: 2px;
  }
`;
