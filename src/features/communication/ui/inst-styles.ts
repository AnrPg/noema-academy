/** The notify screens' own sheet (every rule under .ia-notify): pale, wrapping, nothing wider than 320 px. */
import { css } from 'lit';

export const NOTIFY_CSS = css`
  .ia-notify .ia-vh {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
    white-space: nowrap;
  }
  .ia-notify .ia-btn.ia-small {
    min-height: 44px;
    padding: 4px 10px;
    font-size: 0.9rem;
  }
  .ia-notify a.ia-btn {
    text-decoration: none;
  }
  .ia-notify .nt-warn,
  .ia-notify .nt-failing {
    color: var(--bad-text, #a3251f);
  }
  .ia-notify .nt-warn svg,
  .ia-notify .nt-failing svg {
    width: 1em;
    height: 1em;
    vertical-align: -0.125em;
  }
  .ia-notify .ia-btn[aria-pressed='true'] {
    border-color: var(--ia-acc);
    background: var(--ia-soft);
    color: var(--ia-acc);
  }
  .ia-notify .ia-btn:disabled {
    opacity: 0.55;
    cursor: default;
  }
  .ia-notify .nt-stack {
    display: grid;
    gap: 14px;
    min-width: 0;
  }
  .ia-notify fieldset.nt-plain {
    margin: 0;
    padding: 0;
    border: 0;
  }
  .ia-notify .nt-day {
    display: grid;
    gap: 6px;
    min-width: 0;
  }
  .ia-notify .nt-dayname {
    color: var(--ia-ink2);
    font-size: 0.85rem;
    font-weight: 500;
  }
  .ia-notify .nt-list {
    margin: 0;
    padding: 0;
    list-style: none;
    border: 1px solid var(--ia-line);
    border-radius: 12px;
    background: var(--ia-paper);
  }
  .ia-notify .nt-item {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    align-items: start;
    column-gap: 10px;
    padding: 8px 6px 8px 12px;
  }
  .ia-notify .nt-item + .nt-item {
    border-block-start: 1px solid var(--ia-line);
  }
  .ia-notify .nt-meta {
    gap: 2px 8px;
    font-size: 0.85rem;
  }
  .ia-notify .nt-plain-btn {
    padding: 0;
    border: 0;
    background: none;
    color: inherit;
    font: inherit;
    text-align: start;
    text-decoration: underline;
    text-decoration-color: var(--ia-line);
    text-underline-offset: 3px;
    cursor: pointer;
  }
  .ia-notify .nt-plain-btn:focus-visible {
    outline: 2px solid var(--ia-acc);
    outline-offset: 2px;
  }
  .ia-notify .ia-btn.nt-read {
    justify-content: center;
    width: 44px;
    padding: 0;
    border-color: transparent;
    background: none;
    color: var(--ia-acc);
  }
  .ia-notify .nt-item > div {
    display: grid;
    gap: 4px;
    min-width: 0;
  }
  .ia-notify .nt-dot {
    width: 8px;
    height: 8px;
    margin-block-start: 0.45em;
    border-radius: 50%;
    background: transparent;
  }
  .ia-notify .nt-unread .nt-dot {
    background: var(--ia-acc);
  }
  .ia-notify .nt-unread .nt-title {
    font-weight: 600;
  }
  .ia-notify .nt-open {
    color: inherit;
    text-decoration-color: var(--ia-line);
    text-underline-offset: 3px;
  }
  .ia-notify .nt-open:hover {
    text-decoration-color: currentColor;
  }
  .ia-notify .nt-headrow {
    flex-wrap: nowrap;
    align-items: flex-start;
  }
  .ia-notify .nt-headrow > .ia-row {
    flex: 1 1 auto;
  }
  .ia-notify .nt-open:focus-visible {
    outline: 2px solid var(--ia-acc);
    outline-offset: 2px;
  }
  .ia-notify .nt-about {
    color: var(--ia-ink);
  }
  .ia-notify .nt-kinds {
    display: grid;
    gap: 0;
    margin: 0;
    padding: 0;
    list-style: none;
    border: 1px solid var(--ia-line);
    border-radius: 12px;
    background: var(--ia-paper);
  }
  .ia-notify .nt-kinds > li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 4px 14px;
    padding: 8px 14px;
  }
  .ia-notify .nt-kinds > li + li {
    border-block-start: 1px solid var(--ia-line);
  }
  .ia-notify .nt-checks {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 14px;
  }
  .ia-notify label.nt-check {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 44px;
    cursor: pointer;
  }
  .ia-notify input[type='checkbox'] {
    width: 18px;
    height: 18px;
    accent-color: var(--ia-acc);
  }
  .ia-notify .nt-field {
    display: grid;
    gap: 4px;
    min-width: 0;
  }
  .ia-notify .nt-field input,
  .ia-notify .nt-field select {
    min-height: 44px;
    max-width: 100%;
    min-width: 0;
    padding: 4px 10px;
    border: 1px solid var(--ia-line);
    border-radius: 10px;
    background: var(--ia-paper);
    color: var(--ia-ink);
    font: inherit;
  }
  .ia-notify .nt-field input:focus-visible,
  .ia-notify .nt-field select:focus-visible,
  .ia-notify input[type='checkbox']:focus-visible {
    outline: 2px solid var(--ia-acc);
    outline-offset: 2px;
  }
  .ia-notify .nt-fields {
    display: flex;
    flex-wrap: wrap;
    gap: 10px 14px;
  }
  .ia-notify .nt-events {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 230px), 1fr));
    gap: 0 12px;
    max-height: 260px;
    overflow-y: auto;
    padding: 4px 10px;
    border: 1px solid var(--ia-line);
    border-radius: 10px;
  }
  .ia-notify code {
    font-size: 0.85rem;
    overflow-wrap: anywhere;
  }
  .ia-notify .nt-secret {
    display: block;
    padding: 8px 10px;
    border-radius: 8px;
    background: var(--ia-soft);
    user-select: all;
  }
  .ia-notify details > summary {
    min-height: 44px;
    display: flex;
    align-items: center;
    cursor: pointer;
    color: var(--ia-ink2);
  }
  .ia-notify details > summary:focus-visible {
    outline: 2px solid var(--ia-acc);
    outline-offset: 2px;
  }
  .ia-notify .nt-bad {
    color: var(--danger-text, #a12a2a);
  }
`;
