/**
 * The sheet of the phase-6 simulation screens (UI-6: a virtual class, a practicum, a difficult conversation), under
 * `.ia-training` like the training sheet (./inst-css.ts), on the area's tokens. Pale, wrapping, nothing wider than 320 px;
 * 44 px targets (a learner's seat 32 px, with its table's button beside it); the only motion (a seat changing) stops under
 * reduced motion.
 */
import { css } from 'lit';

export const T6SIM_CSS = css`
  /* the View control */
  .ia-training .t6-views {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
  }
  .ia-training .t6-views .ia-muted {
    font-size: 0.85rem;
  }
  .ia-training .t6-view {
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
    text-decoration: none;
    font-size: 0.92rem;
  }
  .ia-training .t6-view[aria-pressed='true'] {
    border-color: var(--ia-acc);
    background: var(--ia-soft);
    color: var(--ia-acc);
    font-weight: 600;
  }
  /* tabs */
  .ia-training .t6-tabset {
    display: grid;
    gap: 10px;
    min-width: 0;
  }
  .ia-training .t6-tabs {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    border-bottom: 1px solid var(--ia-line);
  }
  .ia-training .t6-tabs [role='tab'] {
    min-height: 44px;
    padding: 0 12px;
    border: 0;
    border-bottom: 2px solid transparent;
    background: none;
    color: var(--ia-ink2);
    font: inherit;
    cursor: pointer;
  }
  .ia-training .t6-tabs [role='tab'][aria-selected='true'] {
    border-bottom-color: var(--ia-acc);
    color: var(--ia-acc);
    font-weight: 600;
  }
  .ia-training .t6-view:focus-visible,
  .ia-training .t6-tabs [role='tab']:focus-visible,
  .ia-training .t6-panel:focus-visible,
  .ia-training .t6-seat:focus-visible,
  .ia-training .t6-tlab:focus-visible,
  .ia-training .t6-chips a:focus-visible,
  .ia-training .t6-cell:focus-visible {
    outline: 2px solid var(--ia-acc);
    outline-offset: 2px;
  }
  .ia-training .t6-panel {
    display: grid;
    gap: 10px;
    min-width: 0;
  }
  /* a criterion in words */
  .ia-training ul.t6-levels {
    display: grid;
    gap: 6px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .ia-training .t6-levels li {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 4px 10px;
    align-items: center;
  }
  .ia-training .t6-level {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    color: var(--ia-ink2);
    font-size: 0.92rem;
  }
  .ia-training .t6-arrow svg.i {
    width: 14px;
    height: 14px;
  }
  .ia-training .t6-dots {
    display: inline-flex;
    gap: 3px;
  }
  .ia-training .t6-dots i {
    width: 9px;
    height: 9px;
    border-radius: 50%;
    border: 1px solid var(--ia-acc);
  }
  .ia-training .t6-low i:nth-child(1),
  .ia-training .t6-mid i:nth-child(-n + 2),
  .ia-training .t6-high i {
    background: var(--ia-acc);
    opacity: 0.6;
  }
  .ia-training .t6-terms {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 10px;
    font-size: 0.9rem;
  }
  .ia-training a.t6-term {
    display: inline-flex;
    align-items: center;
    min-height: 24px;
    color: var(--ia-acc);
  }
  .ia-training .t6-sr {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
    white-space: nowrap;
  }
  /* the virtual class: a board, tables of four, a seat per learner */
  .ia-training .t6-room {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 136px), 1fr));
    gap: 8px;
  }
  .ia-training .t6-board {
    grid-column: 1 / -1;
    padding: 3px;
    border: 1px solid var(--ia-line);
    border-radius: 8px;
    color: var(--ia-ink2);
    font-size: 0.8rem;
    text-align: center;
  }
  .ia-training .t6-table {
    display: grid;
    gap: 4px;
    padding: 2px 6px 8px;
    border: 1px solid var(--ia-line);
    border-radius: 10px;
    background: var(--ia-paper);
  }
  .ia-training .t6-table.t6-on {
    border-color: var(--ia-acc);
    box-shadow: 0 0 0 2px var(--ia-soft);
  }
  .ia-training .t6-tlab {
    min-height: 32px;
    padding: 0;
    border: 0;
    background: none;
    color: var(--ia-ink2);
    font: inherit;
    font-size: 0.8rem;
    text-align: start;
    cursor: pointer;
  }
  .ia-training .t6-tlab[aria-pressed='true'] {
    color: var(--ia-acc);
    font-weight: 600;
  }
  .ia-training .t6-seats {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 6px;
  }
  .ia-training .t6-seat {
    position: relative;
    display: grid;
    place-items: center;
    width: 100%;
    min-width: 24px;
    max-width: 40px;
    aspect-ratio: 1;
    padding: 0;
    border: 1.5px solid var(--ia-acc);
    border-radius: 50%;
    background: var(--ia-soft);
    color: var(--ia-acc);
    font: 600 0.72rem/1 inherit;
    cursor: pointer;
    transition:
      background 0.3s,
      border-color 0.3s;
  }
  .ia-training .t6-seat.t6-off {
    border-style: dashed;
    border-color: var(--ia-ink2);
    background: var(--ia-paper);
    color: var(--ia-ink2);
  }
  .ia-training .t6-seat[aria-pressed='true'] {
    outline: 2px solid var(--ia-ink);
    outline-offset: 1px;
  }
  .ia-training .t6-seat.t6-marked {
    border-color: transparent;
    background: var(--warn-soft, #fbf0dc);
    color: var(--warn-text, #7a4b00);
  }
  .ia-training .t6-seat i {
    position: absolute;
    display: grid;
    place-items: center;
    min-width: 13px;
    height: 13px;
    padding: 0 2px;
    border: 1px solid var(--ia-paper);
    border-radius: 7px;
    font: 700 0.6rem/1 inherit;
    font-style: normal;
  }
  .ia-training .t6-seat .t6-hand {
    top: -5px;
    right: -5px;
    background: var(--ok-soft, #e3f4e8);
    color: var(--ok-text, #1d6b39);
  }
  .ia-training .t6-seat .t6-talk {
    bottom: -6px;
    left: -6px;
    background: var(--ia-line);
    color: var(--ia-ink);
  }
  .ia-training .t6-seat .t6-ans {
    bottom: -6px;
    right: -6px;
    background: var(--ia-paper);
    border-color: var(--ia-line);
    color: var(--ia-ink);
  }
  .ia-training .t6-seat .t6-ans.t6-wrong {
    background: var(--warn-soft, #fbf0dc);
    color: var(--warn-text, #7a4b00);
  }
  @media (prefers-reduced-motion: reduce) {
    .ia-training .t6-seat {
      transition: none;
    }
  }
  .ia-training .t6-key {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 12px;
    color: var(--ia-ink2);
    font-size: 0.8rem;
  }
  .ia-training .t6-see {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 14px;
    align-items: center;
  }
  .ia-training .t6-noise {
    display: inline-flex;
    gap: 2px;
    align-items: flex-end;
    height: 16px;
    vertical-align: middle;
  }
  .ia-training .t6-noise i {
    display: block;
    width: 4px;
    border-radius: 2px;
    background: var(--ia-line);
  }
  .ia-training .t6-noise i.t6-lit {
    background: var(--warn-text, #7a4b00);
    opacity: 0.6;
  }
  .ia-training ul.t6-plain {
    display: grid;
    gap: 4px;
    margin: 0;
    padding-inline-start: 1.1em;
  }
  /* the moves (below the room, on every width) */
  .ia-training .t6-moves {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 170px), 1fr));
    gap: 6px;
  }
  .ia-training .t6-moves .ia-btn {
    justify-content: flex-start;
    width: 100%;
    text-align: start;
  }
  .ia-training .ia-btn[aria-pressed='true'] {
    border-color: var(--ia-acc);
    background: var(--ia-soft);
    color: var(--ia-acc);
    font-weight: 600;
  }
  .ia-training ol.t6-timeline {
    display: grid;
    gap: 4px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .ia-training .t6-timeline li {
    display: grid;
    grid-template-columns: 26px minmax(0, 1fr);
    gap: 8px;
    color: var(--ia-ink2);
  }
  .ia-training .t6-timeline li.t6-now {
    color: var(--ia-ink);
    font-weight: 600;
  }
  .ia-training .t6-timeline .t6-no {
    display: grid;
    place-items: center;
    width: 24px;
    height: 24px;
    border: 1px solid var(--ia-line);
    border-radius: 50%;
    font-size: 0.8rem;
  }
  .ia-training .t6-timeline li.t6-now .t6-no {
    border-color: var(--ia-acc);
    background: var(--ia-acc);
    color: var(--ia-paper);
  }
  /* a strip of weeks or segments */
  .ia-training ol.t6-strip {
    display: grid;
    grid-template-columns: repeat(var(--n, 12), minmax(0, 1fr));
    gap: 3px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .ia-training .t6-strip li {
    display: grid;
    place-items: center;
    min-height: 28px;
    border: 1px solid var(--ia-line);
    border-radius: 6px;
    color: var(--ia-ink2);
    font-size: 0.75rem;
  }
  .ia-training .t6-strip li.t6-done {
    border-color: transparent;
    background: var(--ok-soft, #e3f4e8);
    color: var(--ok-text, #1d6b39);
  }
  .ia-training .t6-strip li.t6-now {
    border-color: var(--ia-acc);
    background: var(--ia-acc);
    color: var(--ia-paper);
    font-weight: 600;
  }
  /* the practicum's plan */
  .ia-training .t6-seg {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .ia-training .t6-seg .ia-btn {
    min-height: 44px;
  }
  .ia-training .t6-load.t6-over {
    color: var(--bad-text, #a3251f);
  }
  .ia-training .t6-arrived {
    display: grid;
    gap: 2px;
    padding: 8px 12px;
    border-inline-start: 3px solid var(--warn-text, #7a4b00);
    border-radius: 0 10px 10px 0;
    background: var(--warn-soft, #fbf0dc);
  }
  .ia-training .t6-grid {
    display: grid;
    grid-template-columns: minmax(64px, auto) repeat(4, minmax(0, 1fr));
    gap: 4px;
    align-items: stretch;
  }
  .ia-training .t6-grid .t6-h {
    color: var(--ia-ink2);
    font-size: 0.8rem;
    text-align: center;
  }
  .ia-training .t6-grid .t6-name {
    align-self: center;
    font-weight: 600;
    overflow-wrap: anywhere;
    font-size: 0.85rem;
  }
  .ia-training .t6-cell {
    position: relative;
    display: grid;
    gap: 1px;
    place-items: center;
    min-height: 44px;
    padding: 2px;
    border: 1px solid var(--ia-line);
    border-radius: 8px;
    background: var(--ia-paper);
    color: var(--ia-ink);
    font: inherit;
    font-size: 0.75rem;
    cursor: pointer;
  }
  .ia-training .t6-cell[aria-pressed='true'] {
    border-color: var(--ia-acc);
    background: var(--ia-soft);
    color: var(--ia-acc);
    font-weight: 600;
  }
  .ia-training .t6-cell[disabled] {
    cursor: default;
    color: var(--ia-ink2);
  }
  /* a memory chart */
  .ia-training svg.t6-chart {
    width: 100%;
    max-width: 420px;
    height: auto;
  }
  .ia-training .t6-chart text {
    fill: var(--ia-ink2);
    font-size: 9px;
  }
  .ia-training .t6-chart line {
    stroke: var(--ia-line);
  }
  .ia-training .t6-chart .t6-ok {
    fill: var(--ia-acc);
  }
  .ia-training .t6-chart .t6-no {
    fill: var(--ia-paper);
    stroke: var(--warn-text, #7a4b00);
    stroke-width: 1.5;
  }
  .ia-training .t6-chart .t6-bar {
    fill: var(--ia-acc);
    opacity: 0.5;
  }
  /* a conversation */
  .ia-training .t6-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .ia-training .t6-chips a {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    padding: 0 14px;
    border: 1px solid var(--ia-line);
    border-radius: 999px;
    color: var(--ia-ink);
    text-decoration: none;
  }
  .ia-training .t6-chips a[aria-current='page'] {
    border-color: var(--ia-acc);
    background: var(--ia-soft);
    color: var(--ia-acc);
    font-weight: 600;
  }
  .ia-training .t6-chat {
    display: grid;
    gap: 8px;
  }
  .ia-training .t6-bub {
    max-width: min(88%, 560px);
    padding: 8px 12px;
    border-radius: 14px;
    border: 1px solid var(--ia-line);
    background: var(--ia-paper);
  }
  .ia-training .t6-bub.t6-they {
    justify-self: start;
    border-end-start-radius: 4px;
  }
  .ia-training .t6-bub.t6-me {
    justify-self: end;
    border-color: transparent;
    border-end-end-radius: 4px;
    background: var(--ia-soft);
  }
  .ia-training .t6-bub small {
    display: block;
    color: var(--ia-ink2);
    font-size: 0.78rem;
  }
  .ia-training .t6-react {
    justify-self: end;
    max-width: min(88%, 560px);
    color: var(--ia-ink2);
    font-size: 0.88rem;
    font-style: italic;
  }
  .ia-training ol.t6-steps {
    display: flex;
    flex-wrap: wrap;
    gap: 6px 14px;
    margin: 0;
    padding: 0;
    list-style: none;
    color: var(--ia-ink2);
  }
  .ia-training .t6-steps li {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }
  .ia-training .t6-steps b {
    display: grid;
    place-items: center;
    width: 24px;
    height: 24px;
    border: 1px solid var(--ia-line);
    border-radius: 50%;
    font-size: 0.8rem;
  }
  .ia-training .t6-steps li[aria-current='step'] {
    color: var(--ia-ink);
    font-weight: 600;
  }
  .ia-training .t6-steps li[aria-current='step'] b {
    border-color: var(--ia-acc);
    background: var(--ia-acc);
    color: var(--ia-paper);
  }
  .ia-training .t6-steps li.t6-done b {
    border-color: transparent;
    background: var(--ok-soft, #e3f4e8);
    color: var(--ok-text, #1d6b39);
  }
  .ia-training .t6-who {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 200px), 1fr));
    gap: 8px;
  }
  .ia-training .t6-branch {
    display: grid;
    gap: 2px;
    padding: 8px 10px;
    border: 1px solid var(--ia-line);
    border-radius: 10px;
  }
  .ia-training .t6-branch.t6-mine {
    border-color: var(--ia-acc);
  }
  .ia-training .t6-ind {
    color: var(--ia-ink2);
    font-size: 0.85rem;
  }
`;
