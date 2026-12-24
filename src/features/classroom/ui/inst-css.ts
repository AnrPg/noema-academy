/**
 * The class area's own sheet (docs/adr/054): every rule under `.ia-class`, on the area's tokens (kit.ts INST_CSS). Pale,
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
  .ia-class .ic-panel {
    display: grid;
    gap: 10px;
    min-width: 0;
  }
  .ia-class .ic-write {
    min-height: 44px;
    text-align: start;
    font: inherit;
    color: var(--ia-ink2);
    cursor: text;
  }
  .ia-class .ic-write[aria-expanded='true'] {
    display: none;
  }
  .ia-class .ic-link {
    padding: 8px;
    border: 1px solid var(--ia-line);
    border-radius: 8px;
    font-family: ui-monospace, monospace;
    font-size: 0.85rem;
  }
  .ia-class .ic-big {
    font-size: 1.6rem;
    font-weight: 600;
  }
  .ia-class .ic-sw {
    position: relative;
    flex: none;
    width: 46px;
    height: 28px;
    padding: 0;
    border: 1px solid var(--ia-ink2);
    border-radius: 99px;
    background: var(--ia-paper);
    cursor: pointer;
  }
  .ia-class .ic-sw::after {
    content: '';
    position: absolute;
    top: 3px;
    inset-inline-start: 3px;
    width: 20px;
    height: 20px;
    border-radius: 50%;
    background: var(--ia-ink2);
    transition: transform 0.15s;
  }
  .ia-class .ic-sw[aria-checked='true'] {
    border-color: var(--ia-acc);
    background: var(--ia-soft);
  }
  .ia-class .ic-sw[aria-checked='true']::after {
    background: var(--ia-acc);
    transform: translateX(18px);
  }
  .ia-class:dir(rtl) .ic-sw[aria-checked='true']::after {
    transform: translateX(-18px);
  }
  .ia-class .ic-sw:focus-visible,
  .ia-class .ic-write:focus-visible,
  .ia-class .ic-more:focus-visible {
    outline: 2px solid var(--ia-acc);
    outline-offset: 2px;
  }
  @media (prefers-reduced-motion: reduce) {
    .ia-class .ic-sw::after {
      transition: none;
    }
  }
  .ia-class .ic-confirm {
    padding-block-start: 8px;
    border-block-start: 1px solid var(--ia-line);
  }
  .ia-class .ic-more {
    justify-self: start;
    min-height: 44px;
    display: inline-flex;
    align-items: center;
    color: var(--ia-acc);
  }
  .ia-class .ic-vh {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
  .ia-class .ic-table {
    width: 100%;
    border-collapse: collapse;
  }
  .ia-class .ic-table :is(th, td) {
    padding: 8px 6px;
    border-block-end: 1px solid var(--ia-line);
    text-align: start;
    vertical-align: top;
  }
  .ia-class .ic-table :is(th, td) {
    background: none;
  }
  .ia-class .ic-table tbody th {
    display: grid;
    gap: 2px;
    font-weight: 600;
  }
  .ia-class .ic-table thead th {
    color: var(--ia-ink2);
    font-size: 0.9rem;
    font-weight: 600;
  }
  .ia-class .ic-meter {
    display: block;
    width: 100%;
    max-width: 140px;
    height: 6px;
    margin-block: 6px 4px;
    border: 1px solid var(--ia-line);
    border-radius: 9px;
    overflow: hidden;
  }
  .ia-class .ic-meter i {
    display: block;
    height: 100%;
    background: var(--ia-acc);
    opacity: 0.55;
  }
  .ia-class .ic-wrong {
    display: grid;
    gap: 2px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .ia-class .ic-wrong li:first-child {
    font-weight: 600;
  }
  @media (max-width: 640px) {
    .ia-class .ic-table thead {
      display: none;
    }
    .ia-class .ic-table,
    .ia-class .ic-table tbody,
    .ia-class .ic-table tr {
      display: grid;
    }
    .ia-class .ic-table tr {
      gap: 6px;
      padding-block: 10px;
      border-block-end: 1px solid var(--ia-line);
    }
    .ia-class .ic-table :is(th, td) {
      display: grid;
      padding: 0;
      border: 0;
    }
    .ia-class .ic-table td::before {
      content: attr(data-l);
      color: var(--ia-ink2);
      font-size: 0.85rem;
    }
    .ia-class .ic-table td:last-child::before {
      content: none;
    }
  }
`;
