/**
 * The training screens' own sheet (docs/adr/062 §The screens): every rule under `.ia-training`, on the area's tokens
 * (kit.ts INST_CSS). Pale, wrapping, nothing wider than 320 px; 44 px targets with a visible focus ring; the only motion
 * (a bar growing) stops under reduced motion.
 */
import { css } from 'lit';

export const TRAINING_CSS = css`
  /* the View control of a screen with a second way to show itself (inst-base.ts viewSwitch) */
  .ia-training .it-views {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
  }
  .ia-training .it-views .ia-muted {
    font-size: 0.85rem;
  }
  .ia-training .it-view {
    display: inline-flex;
    font: inherit;
    cursor: pointer;
    align-items: center;
    min-height: 44px;
    padding: 0 14px;
    border: 1px solid var(--ia-line);
    border-radius: 999px;
    background: var(--ia-paper);
    color: var(--ia-ink);
    font-size: 0.92rem;
  }
  .ia-training .it-view[aria-pressed='true'] {
    border-color: var(--ia-acc);
    background: var(--ia-soft);
    color: var(--ia-acc);
    font-weight: 600;
  }
  .ia-training .it-view:focus-visible {
    outline: 2px solid var(--ia-acc);
    outline-offset: 2px;
  }
  .ia-training section,
  .ia-training form,
  .ia-training fieldset {
    display: grid;
    gap: 10px;
    min-width: 0;
  }
  .ia-training fieldset {
    margin: 0;
    padding: 12px 14px;
    border: 1px solid var(--ia-line);
    border-radius: 12px;
  }
  .ia-training legend {
    padding-inline: 4px;
    font-weight: 600;
  }
  .ia-training a.ia-btn {
    text-decoration: none;
  }
  .ia-training .ia-btn.it-main {
    border-color: var(--ia-acc);
    background: var(--ia-soft);
    color: var(--ia-acc);
    font-weight: 600;
  }
  .ia-training .ia-btn[disabled] {
    opacity: 0.55;
    cursor: default;
  }
  .ia-training .ia-btn.it-sm {
    min-height: 44px;
    padding: 4px 10px;
    font-size: 0.9rem;
  }
  .ia-training .it-split {
    justify-content: space-between;
  }
  .ia-training .it-private {
    display: inline-flex;
    align-items: center;
    gap: 4px;
  }
  .ia-training .it-private .ia-ico svg.i {
    width: 14px;
    height: 14px;
  }
  .ia-training .it-tiles {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 132px), 1fr));
    gap: 8px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .ia-training .it-tile {
    display: grid;
    gap: 2px;
    height: 100%;
    min-height: 76px;
    padding: 10px 12px;
    border: 1px solid var(--ia-line);
    border-radius: 12px;
    background: var(--ia-paper);
    color: inherit;
    text-decoration: none;
  }
  .ia-training .it-tile b {
    font-size: 1.35rem;
    font-weight: 600;
    line-height: 1.2;
  }
  .ia-training .it-tile span {
    color: var(--ia-ink2);
    font-size: 0.85rem;
  }
  .ia-training a.it-tile:hover,
  .ia-training a.it-tile:focus-visible,
  .ia-training a.it-cont:hover,
  .ia-training a.it-cont:focus-visible {
    border-color: var(--ia-acc);
  }
  .ia-training a:focus-visible,
  .ia-training summary:focus-visible,
  .ia-training input:focus-visible,
  .ia-training select:focus-visible,
  .ia-training textarea:focus-visible {
    outline: 2px solid var(--ia-acc);
    outline-offset: 2px;
  }
  .ia-training .it-cont {
    border-color: var(--ia-acc);
  }
  .ia-training .it-bar {
    display: grid;
    gap: 4px;
    min-width: 0;
  }
  .ia-training .it-val {
    color: var(--ia-ink2);
    font-size: 0.9rem;
    margin-inline-start: auto;
  }
  .ia-training .it-meter {
    display: block;
    width: 100%;
    height: 8px;
    border: 1px solid var(--ia-line);
    border-radius: 9px;
    overflow: hidden;
  }
  .ia-training .it-meter i {
    display: block;
    height: 100%;
    background: var(--ia-acc);
    opacity: 0.55;
    transition: width 0.3s ease;
  }
  .ia-training .it-weak .it-meter i {
    opacity: 0.85;
  }
  @media (prefers-reduced-motion: reduce) {
    .ia-training .it-meter i {
      transition: none;
    }
  }
  /* the phases of a rehearsal: numbered buttons, any one at any time */
  .ia-training ol.it-steps {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .ia-training .it-steps button {
    min-width: 44px;
    min-height: 44px;
    border: 1px solid var(--ia-line);
    border-radius: 999px;
    background: var(--ia-paper);
    color: var(--ia-ink);
    font: inherit;
    font-weight: 600;
    cursor: pointer;
  }
  .ia-training .it-steps button[aria-current='step'] {
    border-color: var(--ia-acc);
    background: var(--ia-soft);
    color: var(--ia-acc);
  }
  .ia-training .it-steps button.it-seen:not([aria-current='step']) {
    border-color: var(--ia-acc);
  }
  .ia-training .it-steps button:focus-visible {
    outline: 2px solid var(--ia-acc);
    outline-offset: 2px;
  }
  .ia-training .it-clock {
    font-size: 1.6rem;
    font-variant-numeric: tabular-nums;
    font-weight: 600;
  }
  .ia-training .it-over {
    color: var(--bad-text, #a3251f);
  }
  .ia-training .it-text {
    white-space: pre-wrap;
  }
  .ia-training .it-quote {
    margin: 0;
    padding: 10px 14px;
    border-inline-start: 3px solid var(--ia-acc);
    background: var(--ia-soft);
    border-radius: 0 10px 10px 0;
  }
  .ia-training .it-choices {
    display: grid;
    gap: 8px;
  }
  .ia-training .it-choices .ia-btn {
    justify-content: flex-start;
    width: 100%;
    text-align: start;
  }
  /* a table that becomes cards under 600 px */
  .ia-training table.it-table {
    width: 100%;
    border-collapse: collapse;
  }
  .ia-training .it-table th,
  .ia-training .it-table td {
    padding: 8px 6px;
    border-bottom: 1px solid var(--ia-line);
    text-align: start;
  }
  @media (max-width: 600px) {
    .ia-training .it-table thead {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip: rect(0 0 0 0);
    }
    .ia-training .it-table tr {
      display: grid;
      gap: 2px;
      margin-block-end: 8px;
      padding: 10px 12px;
      border: 1px solid var(--ia-line);
      border-radius: 12px;
    }
    .ia-training .it-table td {
      padding: 0;
      border: 0;
    }
    .ia-training .it-table td[data-label]::before {
      content: attr(data-label) ': ';
      color: var(--ia-ink2);
    }
  }
  .ia-training .it-map li {
    padding-block: 2px;
  }
  .ia-training .it-map details.it-branch {
    display: grid;
    gap: 6px;
    padding: 0;
    border: 0;
  }
  .ia-training .it-map summary {
    display: block;
    padding-block: 10px;
  }
  .ia-training .it-map summary .it-split {
    display: inline-flex;
    width: calc(100% - 1.5em);
    vertical-align: middle;
  }
  .ia-training .it-map li > .it-replay {
    justify-self: start;
    align-self: flex-start;
    margin-block-end: 8px;
  }
  .ia-training .it-fail {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }
  .ia-training .it-fail .ia-err {
    margin: 0;
  }
  .ia-training .it-lead {
    font-size: 0.85em;
    color: var(--ia-ink2);
  }
  .ia-training .it-map li.it-mine {
    border-color: var(--ia-acc);
  }
  .ia-training .it-tone-best {
    background: var(--ok-soft, #e3f4e8);
    color: var(--ok-text, #1d6b39);
  }
  .ia-training .it-tone-weak {
    background: var(--warn-soft, #fbf0dc);
    color: var(--warn-text, #7a4b00);
  }
  .ia-training label.it-check {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 44px;
  }
  .ia-training input[type='radio'],
  .ia-training input[type='checkbox'] {
    width: 22px;
    height: 22px;
    flex: none;
    accent-color: var(--ia-acc);
  }
  .ia-training select,
  .ia-training input[type='text'],
  .ia-training input[type='search'] {
    width: 100%;
    min-width: 0;
    min-height: 44px;
    padding: 8px 10px;
    border: 1px solid var(--ia-line);
    border-radius: 10px;
    background: var(--ia-paper);
    color: var(--ia-ink);
    font: inherit;
  }
  .ia-training label.it-field {
    display: grid;
    gap: 4px;
    min-width: 0;
    font-weight: 600;
  }
  .ia-training .it-opts {
    display: block;
  }
  .ia-training .it-answer {
    font-weight: 600;
  }
  .ia-training details {
    padding: 0 12px;
    border: 1px solid var(--ia-line);
    border-radius: 12px;
  }
  .ia-training details[open] {
    padding-block-end: 12px;
  }
  .ia-training summary {
    min-height: 44px;
    display: flex;
    align-items: center;
    cursor: pointer;
  }
`;
