/**
 * The course screens' own sheet (phase 4): every rule under `.ia-course`, on the area's tokens (kit.ts INST_CSS) and the
 * class area's form rules (`.ia-class`, inst-css.ts). Pale, few animations, wrapping down to 320 px: the week stacks its
 * days, tables become cards, the bars and the QR shrink with their box.
 */
import { css } from 'lit';

export const COURSE_CSS = css`
  .ia-course .co-seg {
    display: inline-flex;
    flex-wrap: wrap;
    gap: 4px;
    padding: 3px;
    border: 1px solid var(--ia-line);
    border-radius: 12px;
    background: var(--ia-paper);
  }
  .ia-course .co-seg button {
    min-height: 40px;
    padding: 4px 12px;
    border: 0;
    border-radius: 9px;
    background: none;
    color: var(--ia-ink);
    font: inherit;
    cursor: pointer;
  }
  .ia-course .co-seg button[aria-pressed='true'] {
    background: var(--ia-soft);
    color: var(--ia-acc);
    font-weight: 600;
  }
  .ia-course .co-seg button:focus-visible,
  .ia-course .co-chip:focus-visible {
    outline: 2px solid var(--ia-acc);
    outline-offset: 2px;
  }
  .ia-course .co-split {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 6px 10px;
    min-width: 0;
  }
  .ia-course .co-pill-ok {
    background: var(--ok-soft, #e3f4ea);
    color: var(--ok-text, #1d6b3f);
  }
  .ia-course .co-pill-warn {
    background: var(--warn-soft, #fdf0d9);
    color: var(--warn-text, #7a4b00);
  }
  .ia-course .co-pill-bad {
    background: var(--bad-soft, #fbe6e4);
    color: var(--bad-text, #a3251f);
  }
  .ia-course .co-pill-plain {
    background: var(--bg, #f6f4ef);
    color: var(--ia-ink2);
  }
  .ia-course .co-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .ia-course .co-chip {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 40px;
    padding: 4px 12px;
    border: 1px solid var(--ia-line);
    border-radius: 999px;
    background: var(--ia-paper);
    color: var(--ia-ink);
    font: inherit;
    text-decoration: none;
    cursor: pointer;
  }
  .ia-course .co-chip[aria-pressed='true'],
  .ia-course .co-chip[aria-current='page'] {
    border-color: var(--ia-acc);
    background: var(--ia-soft);
    color: var(--ia-acc);
  }
  .ia-course .co-chip svg.i {
    width: 16px;
    height: 16px;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.8;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .ia-course .co-week {
    display: grid;
    grid-template-columns: repeat(7, minmax(0, 1fr));
    gap: 6px;
  }
  .ia-course .co-day {
    display: grid;
    align-content: start;
    gap: 4px;
    min-width: 0;
    padding: 8px;
    border: 1px solid var(--ia-line);
    border-radius: 10px;
    background: var(--ia-paper);
  }
  .ia-course .co-day[data-today] {
    border-color: var(--ia-acc);
  }
  .ia-course .co-ev {
    display: grid;
    padding: 4px 6px;
    border-radius: 8px;
    background: var(--ia-soft);
    color: var(--ia-acc);
    font-size: 0.85rem;
  }
  @media (max-width: 760px) {
    .ia-course .co-week {
      grid-template-columns: 1fr;
    }
  }
  .ia-course .co-code {
    display: block;
    padding: 8px 10px;
    border: 1px solid var(--ia-line);
    border-radius: 8px;
    background: var(--bg, #f6f4ef);
    font-family: ui-monospace, monospace;
    font-size: 0.85rem;
    word-break: break-all;
  }
  .ia-course .co-bar {
    display: grid;
    gap: 3px;
  }
  .ia-course .co-track {
    height: 12px;
    border-radius: 6px;
    background: var(--bg, #f1eee6);
    overflow: hidden;
  }
  .ia-course .co-fill {
    height: 100%;
    border-radius: 6px;
    background: var(--ia-acc);
    opacity: 0.55;
  }
  .ia-course .co-bar[data-right] .co-fill {
    background: var(--ok-text, #1d6b3f);
  }
  .ia-course .co-tiles {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 130px), 1fr));
    gap: 8px;
  }
  .ia-course .co-tile {
    display: grid;
    gap: 2px;
    padding: 10px;
    border: 1px solid var(--ia-line);
    border-radius: 10px;
    background: var(--ia-paper);
  }
  .ia-course .co-tile[data-state='answered'] {
    border-color: var(--ok-text, #1d6b3f);
  }
  .ia-course .co-qr {
    display: grid;
    justify-items: center;
    gap: 6px;
    text-align: center;
  }
  .ia-course .co-qr .co-qr-img {
    width: min(100%, 240px);
    height: auto;
    background: #fff;
    border-radius: 8px;
  }
  .ia-course .co-big {
    font-family: ui-monospace, monospace;
    font-size: clamp(1.6rem, 8vw, 3rem);
    font-weight: 700;
    letter-spacing: 0.14em;
  }
  .ia-course .co-board {
    max-width: 1100px;
    font-size: 1.1rem;
  }
  .ia-course .co-board .co-prompt {
    font-size: clamp(1.2rem, 4vw, 2rem);
    font-weight: 700;
  }
  .ia-course table.co-table {
    width: 100%;
    border-collapse: collapse;
  }
  .ia-course .co-table th,
  .ia-course .co-table td {
    padding: 8px;
    border-bottom: 1px solid var(--ia-line);
    text-align: start;
    vertical-align: middle;
  }
  .ia-course .co-table input,
  .ia-course .co-table select {
    min-width: 0;
  }
  @media (max-width: 640px) {
    .ia-course .co-table thead {
      display: none;
    }
    .ia-course .co-table,
    .ia-course .co-table tbody,
    .ia-course .co-table tr,
    .ia-course .co-table td,
    .ia-course .co-table th {
      display: block;
      width: 100%;
    }
    .ia-course .co-table tr {
      margin-bottom: 8px;
      padding: 8px;
      border: 1px solid var(--ia-line);
      border-radius: 10px;
    }
    .ia-course .co-table td,
    .ia-course .co-table th {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      gap: 6px;
      border: 0;
      padding: 4px 0;
    }
    .ia-course .co-table td[data-label]::before {
      content: attr(data-label);
      color: var(--ia-ink2);
    }
  }
  .ia-course .co-lock {
    color: var(--ia-ink2);
  }
  .ia-course .co-lock svg.i {
    width: 16px;
    height: 16px;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.8;
  }
  .ia-course .co-cols {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 200px), 1fr));
    gap: 10px;
  }
  .ia-course .co-col {
    display: grid;
    align-content: start;
    gap: 6px;
    padding: 8px;
    border: 1px solid var(--ia-line);
    border-radius: 10px;
  }
  .ia-course .co-col h3 {
    display: flex;
    justify-content: space-between;
    font-size: 0.95rem;
  }
  .ia-course .co-name {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    min-height: 44px;
    padding: 4px 4px 4px 10px;
    border: 1px solid var(--ia-line);
    border-radius: 8px;
    background: var(--ia-paper);
  }
  .ia-course .co-name .ia-btn {
    min-width: 44px;
    justify-content: center;
    padding: 4px;
  }
  .ia-course .co-marks {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .ia-course .co-marks .ia-btn[aria-pressed='true'] {
    border-color: var(--ia-acc);
    background: var(--ia-soft);
    color: var(--ia-acc);
  }
  .ia-course .co-why {
    margin: 0;
    padding-inline-start: 1.2em;
  }
  .ia-course .co-panel {
    display: grid;
    gap: 10px;
    min-width: 0;
    padding-top: 10px;
  }
  .ia-course .co-sr {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
    white-space: nowrap;
  }
  .ia-course .co-ok-ico {
    color: var(--ok-text, #1d6b3f);
  }
`;
