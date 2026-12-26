/**
 * The sheet of phase 6's training home, advisor, reflection, insights, progress and badges (UI-6), on the area's tokens and
 * under `.ia-training` like the training sheet (./inst-css.ts): pale, wrapping, nothing wider than 320 px, 44 px targets.
 */
import { css } from 'lit';

export const HOME6_CSS = css`
  /* the home's tiles: an icon, a name, a short status */
  .ia-training .it6-tile {
    display: grid;
    grid-template-columns: auto 1fr;
    align-items: start;
    align-content: start;
    column-gap: 10px;
    row-gap: 2px;
    height: 100%;
    min-height: 64px;
    padding: 10px 12px;
    border: 1px solid var(--ia-line);
    border-radius: 12px;
    background: var(--ia-paper);
    color: inherit;
    text-decoration: none;
  }
  .ia-training .it6-tile .ia-ico {
    grid-row: span 2;
    color: var(--ia-acc);
  }
  .ia-training .it6-tile b {
    font-weight: 600;
    line-height: 1.25;
  }
  .ia-training .it6-tile span:last-child {
    color: var(--ia-ink2);
    font-size: 0.85rem;
  }
  .ia-training .it6-tile.it6-due {
    border-color: var(--ia-acc);
  }
  .ia-training a.it6-tile:hover,
  .ia-training a.it6-tile:focus-visible {
    border-color: var(--ia-acc);
  }
  .ia-training .it6-tiles {
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 190px), 1fr));
  }
  .ia-training.it6 h2 {
    margin: 6px 0 0;
    font-size: 1.05rem;
  }
  /* a card: the advisor's, the reviews due */
  .ia-training .it6-card {
    display: grid;
    gap: 8px;
    min-width: 0;
    padding: 12px 14px;
    border: 1px solid var(--ia-line);
    border-radius: 12px;
    background: var(--ia-paper);
  }
  .ia-training .it6-card.it6-adv {
    border-color: var(--ia-acc);
  }
  .ia-training .it6-card h2 {
    margin: 0;
  }
  .ia-training .it6-kicker {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    color: var(--ia-acc);
    font-size: 0.85rem;
    font-weight: 600;
  }
  .ia-training .it6-kicker svg.i,
  .ia-training .it6-tile svg.i {
    width: 18px;
    height: 18px;
  }
  .ia-training .it6-links {
    display: grid;
    gap: 6px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .ia-training .it6-link {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 44px;
    padding: 6px 10px;
    border: 1px solid var(--ia-line);
    border-radius: 10px;
    color: inherit;
    text-decoration: none;
  }
  .ia-training .it6-link svg.i {
    width: 18px;
    height: 18px;
    flex: none;
  }
  .ia-training .it6-link.ia-btn {
    width: 100%;
    justify-content: flex-start;
    text-align: start;
    font-weight: inherit;
    background: var(--ia-paper);
  }
  .ia-training .it6-link > span:nth-child(2) {
    display: grid;
    flex: 1;
    min-width: 0;
  }
  .ia-training .it6-link small {
    color: var(--ia-ink2);
  }
  .ia-training a.it6-link:hover,
  .ia-training a.it6-link:focus-visible {
    border-color: var(--ia-acc);
  }
  .ia-training .it6-soft {
    background: var(--ia-soft);
    border-color: transparent;
  }
  /* the View switch */
  .ia-training .it6-views {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
  }
  .ia-training .it6-views .ia-btn[aria-pressed='true'] {
    border-color: var(--ia-acc);
    background: var(--ia-soft);
    color: var(--ia-acc);
    font-weight: 600;
  }
  /* the two taps of a reflection: radios drawn as buttons */
  .ia-training .it6-taps {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .ia-training .it6-taps label {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    padding: 0 14px;
    border: 1px solid var(--ia-line);
    border-radius: 999px;
    cursor: pointer;
  }
  .ia-training .it6-taps input {
    position: absolute;
    opacity: 0;
    width: 1px;
    height: 1px;
  }
  .ia-training .it6-taps label:has(input:checked) {
    border-color: var(--ia-acc);
    background: var(--ia-soft);
    color: var(--ia-acc);
    font-weight: 600;
  }
  .ia-training .it6-taps label:has(input:focus-visible) {
    outline: 2px solid var(--ia-acc);
    outline-offset: 2px;
  }
  .ia-training.it6 textarea,
  .ia-training.it6 input[type='date'] {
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
  .ia-training.it6 textarea {
    min-height: 88px;
    resize: vertical;
  }
  .ia-training .it6-lesson {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 6px 10px;
  }
  .ia-training .it6-lesson > span {
    display: grid;
    min-width: 0;
  }
  .ia-training .it6-sheet {
    display: grid;
    gap: 12px;
  }
  /* insights: a cell that says nothing clear is grey */
  .ia-training .it6-unclear {
    color: var(--ia-ink2);
  }
  .ia-training .it6-cell b {
    font-variant-numeric: tabular-nums;
  }
  /* progress: four marks and the review ladder */
  .ia-training .it6-marks,
  .ia-training .it6-ladder {
    display: inline-flex;
    gap: 4px;
    vertical-align: middle;
  }
  .ia-training .it6-marks i {
    width: 14px;
    height: 14px;
    border: 1.5px solid var(--ia-line);
    border-radius: 50%;
  }
  .ia-training .it6-marks i.it6-on {
    border-color: var(--ia-acc);
    background: var(--ia-acc);
    opacity: 0.7;
  }
  .ia-training .it6-ladder i {
    min-width: 24px;
    padding: 1px 4px;
    border: 1px solid var(--ia-line);
    border-radius: 6px;
    font-size: 0.75rem;
    font-style: normal;
    text-align: center;
    color: var(--ia-ink2);
  }
  .ia-training .it6-ladder i.it6-on {
    border-color: var(--ia-acc);
    background: var(--ia-soft);
    color: var(--ia-acc);
  }
  .ia-training .it6-ladder i.it6-now {
    border-color: var(--warn-text, #7a4b00);
    color: var(--warn-text, #7a4b00);
  }
  .ia-training th button.it6-sort {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    min-height: 44px;
    padding: 0 4px;
    border: 0;
    background: none;
    color: inherit;
    font: inherit;
    font-weight: 600;
    cursor: pointer;
  }
  .ia-training th button.it6-sort:focus-visible {
    outline: 2px solid var(--ia-acc);
    outline-offset: 2px;
  }
  .ia-training th button.it6-sort svg.i {
    width: 14px;
    height: 14px;
  }
  @media (max-width: 600px) {
    /* the progress table as cards keeps its column names as the sort buttons, in a row above them */
    .ia-training .it6-sortable thead {
      position: static;
      width: auto;
      height: auto;
      overflow: visible;
      clip: auto;
    }
    .ia-training .it6-sortable thead tr {
      display: flex;
      flex-wrap: wrap;
      gap: 0 8px;
      padding: 0;
      border: 0;
    }
    .ia-training .it6-sortable thead th {
      padding: 0;
      border: 0;
    }
  }
  /* badges */
  .ia-training .it6-bgrid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 130px), 1fr));
    gap: 8px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .ia-training .it6-badge {
    display: grid;
    justify-items: center;
    gap: 4px;
    width: 100%;
    height: 100%;
    min-height: 44px;
    padding: 12px 8px;
    border: 1px solid var(--ia-line);
    border-radius: 12px;
    background: var(--ia-paper);
    color: inherit;
    font: inherit;
    text-align: center;
    cursor: pointer;
  }
  .ia-training .it6-badge .it6-medal {
    display: grid;
    place-items: center;
    width: 44px;
    height: 44px;
    border-radius: 50%;
    background: var(--ia-soft);
    color: var(--ia-acc);
  }
  .ia-training .it6-badge.it6-todo {
    border-style: dashed;
  }
  .ia-training .it6-badge.it6-todo .it6-medal {
    background: none;
    border: 1.5px dashed var(--ia-line);
    color: var(--ia-ink2);
  }
  .ia-training .it6-badge small {
    color: var(--ia-ink2);
  }
  .ia-training button.it6-badge:hover,
  .ia-training button.it6-badge:focus-visible {
    border-color: var(--ia-acc);
  }
  .ia-training button.it6-badge:focus-visible {
    outline: 2px solid var(--ia-acc);
    outline-offset: 2px;
  }
  .ia-training .it6-check {
    display: grid;
    gap: 6px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .ia-training .it6-check li {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .ia-training .it6-check li.it6-no {
    color: var(--ia-ink2);
  }
  .ia-training .it6-check svg.i {
    width: 18px;
    height: 18px;
    flex: none;
  }
  .ia-training .it6-linkbtn {
    min-height: 44px;
    padding: 0;
    border: 0;
    background: none;
    color: var(--ia-acc);
    font: inherit;
    font-weight: 600;
    text-align: start;
    text-decoration: underline;
    cursor: pointer;
  }
  .ia-training .it6-linkbtn:focus-visible {
    outline: 2px solid var(--ia-acc);
    outline-offset: 2px;
  }
  .ia-training .it6-sr {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
    white-space: nowrap;
  }
  .ia-training pre.it6-code {
    margin: 0;
    padding: 10px;
    border-radius: 8px;
    background: var(--ia-soft);
    font-size: 0.8rem;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
`;
