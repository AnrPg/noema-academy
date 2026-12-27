/**
 * What the phase-4 screens of a school's setup and of enrolment share (areas "school" and "enrol", docs/adr/075–079):
 * SchoolScreen (an InstScreen that runs commands once with an idempotency key and words a refusal by its rule in the
 * area's own words — inst.school.problem.<rule>, inst.enrol.problem.<rule>, inst.sso.problem.<rule> — with the
 * institution's words for a class and a unit), a row of view buttons (the owner's "user picks the view"), numbered steps,
 * and the look of these screens (every rule under .sc-page, on the admin area's form rules, .ia-admin).
 */
import { css, html, nothing, type TemplateResult } from 'lit';
import { icon } from '../../../ui/kit/icons.ts';
import { adoptInstCss, InstCommand, InstScreen, instPick, instWord, instWords, problemText } from '../../../ui/screens/inst/kit.ts';
import type { Term } from '../../../ui/screens/inst/spaces.ts';
import { ADMIN_CSS } from './inst-admin-kit.ts';

export { field, formValues, peopleSelect, tenantMembers, type Member } from './inst-admin-kit.ts';

/** the families of a refusal's words, by the rule's area */
const PROBLEMS = ['inst.school.problem.', 'inst.enrol.problem.', 'inst.sso.problem.'];

export class SchoolScreen extends InstScreen {
  #cmd = new InstCommand(this);

  override connectedCallback(): void {
    super.connectedCallback();
    adoptInstCss(this.ownerDocument, 'inst-admin', ADMIN_CSS);
    adoptInstCss(this.ownerDocument, 'inst-school', SCHOOL_CSS);
  }

  /** the institution's word for a term, as a name (capitalised: a heading, a label): the shared kit's, from the area */
  word(term: Term): string {
    return instWord(this.i18n, this.ctx, term);
  }

  /** the same inside a sentence (lower case, but German keeps its nouns' capital) */
  low(term: Term): string {
    return instWord(this.i18n, this.ctx, term, true);
  }

  /** the words every message of these areas may name */
  get words4(): Record<string, string> {
    return instWords(this.i18n, this.ctx);
  }

  /** a refusal in the area's words (its rule), else the area's general words */
  explain(e: unknown): string {
    return problemText(this.i18n, e, PROBLEMS, this.words4);
  }

  get busy(): string {
    return this.#cmd.busy;
  }

  /** runs a command once at a time with its idempotency key; → its answer, or undefined (the failure shows in failed()) */
  protected async act<T>(name: string, input: unknown, run: (key: string) => Promise<T>): Promise<T | undefined> {
    const r = await this.#cmd.attempt(name, input, run, e => this.explain(e));
    return r.ok ? r.value : undefined;
  }

  /** a failure the screen finds itself, shown like a command's */
  protected refuse(name: string, text: string): void {
    this.#cmd.fail(name, text);
  }

  protected forget(): void {
    this.#cmd.clear();
  }

  protected failed(...of: readonly string[]): TemplateResult | typeof nothing {
    return this.#cmd.failure(...of);
  }

  protected toast(key: string, params?: Record<string, string | number>): void {
    this.ctx?.toast(this.t(key, { ...this.words4, ...params }));
  }
}

/** a row of buttons that pick one of a choice (aria-pressed); `label` names the group: the shared kit's instPick */
export const viewPick = (
  label: string,
  views: readonly { readonly id: string; readonly label: string; readonly icon?: Parameters<typeof icon>[0] }[],
  current: string,
  pick: (id: string) => void,
  cls = '',
): TemplateResult =>
  instPick(
    label,
    views.map(v => ({ key: v.id, label: v.label, ...(v.icon ? { icon: v.icon } : {}) })),
    current,
    pick,
    'sc-views ' + cls,
  );

/** numbered steps, the current one marked (aria-current step) */
export const stepList = (label: string, names: readonly string[], at: number): TemplateResult =>
  html`<ol class="sc-steps" aria-label=${label}>
    ${names.map(
      (n, i) =>
        html`<li class=${i < at ? 'sc-done' : i === at ? 'sc-on' : ''} aria-current=${i === at ? 'step' : nothing}>
          <b>${i < at ? icon('check') : String(i + 1)}</b><span>${n}</span>
        </li>`,
    )}
  </ol>`;

/** a short state as a pill: tone ok, warn, bad or none */
export const pill = (text: string, tone: '' | 'ok' | 'warn' | 'bad' = ''): TemplateResult =>
  html`<span class="ia-pill ${tone ? 'ia-' + tone : ''}">${text}</span>`;

export const SCHOOL_CSS = css`
  .sc-page .sc-views {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .sc-page .sc-views .ia-btn {
    min-height: 40px;
    padding: 4px 12px;
    border-radius: 999px;
    font-size: 0.9rem;
  }
  .sc-page .sc-views .ia-btn[aria-pressed='true'] {
    border-color: var(--ia-acc);
    background: var(--ia-soft);
    color: var(--ia-acc);
  }
  .sc-page .sc-steps {
    display: flex;
    flex-wrap: wrap;
    gap: 6px 14px;
    margin: 0;
    padding: 0;
    list-style: none;
    color: var(--ia-ink2);
    font-size: 0.9rem;
  }
  .sc-page .sc-steps li {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }
  .sc-page .sc-steps b {
    display: inline-grid;
    place-items: center;
    width: 26px;
    height: 26px;
    border: 1px solid var(--ia-line);
    border-radius: 50%;
    font-size: 0.8rem;
  }
  .sc-page .sc-steps .sc-on {
    color: var(--ia-acc);
    font-weight: 600;
  }
  .sc-page .sc-steps .sc-on b {
    border-color: var(--ia-acc);
    background: var(--ia-soft);
  }
  .sc-page .sc-steps .sc-done b {
    border-color: var(--ok-text, #1d6b3a);
    color: var(--ok-text, #1d6b3a);
  }
  .sc-page .sc-steps svg.i,
  .sc-page .sc-ico svg.i,
  .sc-page .sc-link svg.i,
  .sc-page .ia-item svg.i {
    width: 16px;
    height: 16px;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.8;
    stroke-linecap: round;
    stroke-linejoin: round;
    vertical-align: -3px;
  }
  /* a screen's heading takes the focus when it opens (for screen readers), it is no control: no ring */
  .sc-page h1[tabindex='-1']:focus {
    outline: none;
  }
  .sc-page .sc-two {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 200px), 1fr));
    gap: 10px;
  }
  .sc-page .sc-code {
    padding: 8px 10px;
    border: 1px solid var(--ia-line);
    border-radius: 8px;
    background: var(--bg, #f6f4ef);
    font-family: ui-monospace, monospace;
    font-size: 0.85rem;
    overflow-wrap: anywhere;
  }
  .sc-page .sc-note {
    display: flex;
    gap: 6px;
    align-items: flex-start;
    color: var(--ia-ink2);
    font-size: 0.9rem;
  }
  .sc-page .sc-warnbox {
    display: grid;
    gap: 4px;
    padding: 10px 12px;
    border: 1px solid var(--warn-text, #7a4b00);
    border-radius: 10px;
    background: var(--warn-soft, #fbf0dc);
  }
  .sc-page .sc-link {
    display: grid;
    gap: 2px;
    width: 100%;
    min-height: 44px;
    padding: 10px 14px;
    border: 1px solid var(--ia-line);
    border-radius: 12px;
    background: var(--ia-paper);
    color: inherit;
    font: inherit;
    text-align: start;
    text-decoration: none;
    cursor: pointer;
  }
  .sc-page .sc-link:hover,
  .sc-page .sc-link:focus-visible {
    border-color: var(--ia-acc);
  }
  .sc-page .sc-link:focus-visible {
    outline: 2px solid var(--ia-acc);
    outline-offset: 2px;
  }
  .sc-page .sc-facts {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 140px), 1fr));
    gap: 8px;
    margin: 0;
  }
  .sc-page .sc-facts div {
    display: grid;
    gap: 2px;
    padding: 8px 10px;
    border: 1px solid var(--ia-line);
    border-radius: 10px;
  }
  .sc-page .sc-facts dt {
    color: var(--ia-ink2);
    font-size: 0.8rem;
  }
  .sc-page .sc-facts dd {
    margin: 0;
    font-weight: 500;
  }
  .sc-page .sc-dot {
    display: inline-block;
    width: 12px;
    height: 12px;
    border-radius: 3px;
    vertical-align: -1px;
  }
  /* structure: the breadcrumb, the tree's side panel beside the unit on a wide screen, folded above it on a phone */
  .st-page .st-grid {
    display: grid;
    gap: 14px;
    min-width: 0;
  }
  @media (min-width: 900px) {
    .st-page .st-grid {
      grid-template-columns: minmax(180px, 240px) minmax(0, 1fr);
      align-items: start;
    }
  }
  .st-page .st-main {
    display: grid;
    gap: 12px;
    min-width: 0;
  }
  .st-page .st-side {
    padding: 6px 10px;
    border: 1px solid var(--ia-line);
    border-radius: 12px;
    background: var(--ia-paper);
  }
  .st-page .st-side summary {
    gap: 6px;
  }
  .st-page .st-tree,
  .st-page .st-tree ul {
    margin: 0;
    padding-inline-start: 14px;
    list-style: none;
  }
  .st-page .st-tree {
    padding-inline-start: 0;
  }
  .st-page .st-tree a {
    display: inline-block;
    min-height: 32px;
    padding: 6px 4px;
    color: var(--ia-ink);
    text-decoration: none;
  }
  .st-page .st-tree a[aria-current='page'] {
    color: var(--ia-acc);
    font-weight: 600;
  }
  .st-page .st-crumbs ol {
    display: flex;
    flex-wrap: wrap;
    gap: 2px 6px;
    margin: 0;
    padding: 0;
    list-style: none;
    font-size: 0.9rem;
  }
  .st-page .st-crumbs li + li::before {
    content: '›';
    margin-inline-end: 6px;
    color: var(--ia-ink2);
  }
  .st-page .st-crumbs a {
    display: inline-block;
    min-height: 24px;
    color: var(--ia-acc);
  }
  /* calendar: the table's inputs, the preview's month (7 columns that fit 320 px) and week */
  .sk-page .sk-table td input,
  .sk-page .sk-table th input,
  .sk-page .sk-table select {
    max-width: none;
    min-width: 0;
  }
  /* phase-4 review S3-11: the kind of a period is read whole on a computer */
  /* phase-4 review round 2 S3-R2-01: no column is ever squeezed. The name keeps 14 characters and the kind its words; with
     less than 1100 px of room a period is a card of two lines (colour, name, kind, ⋮ · from, to), and under 560 px one
     field a line, each with its label */
  .sk-page .sk-table input[name='name'] {
    flex: 1 1 14ch;
    min-inline-size: 14ch;
    inline-size: 100%;
  }
  .sk-page .sk-table select.sk-kind {
    min-inline-size: 12ch;
    inline-size: 100%;
  }
  .sk-page .sk-table input[type='date'] {
    min-inline-size: 11ch;
    inline-size: 100%;
  }
  @container (max-width: 1099px) {
    .ia-admin .sk-table thead {
      display: none;
    }
    .ia-admin .sk-table tbody tr {
      display: grid;
      grid-template-columns: auto minmax(14ch, 1fr) minmax(12ch, max-content) auto;
      grid-template-areas: 'c n k m' '. f t .';
      align-items: end;
      gap: 4px 10px;
      padding: 10px 0;
      border-block-end: 1px solid var(--ia-line);
    }
    .ia-admin .sk-table tbody tr > * {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: flex-start;
      gap: 4px 8px;
      min-inline-size: 0;
      padding: 0;
      border: 0;
    }
    .ia-admin .sk-table tbody tr > :first-child::before {
      content: none;
    }
    .ia-admin .sk-table tbody tr > :nth-child(1) {
      grid-area: c;
    }
    .ia-admin .sk-table tbody tr > :nth-child(2) {
      grid-area: n;
    }
    .ia-admin .sk-table tbody tr > :nth-child(3) {
      grid-area: k;
    }
    .ia-admin .sk-table tbody tr > :nth-child(4) {
      grid-area: f;
    }
    .ia-admin .sk-table tbody tr > :nth-child(5) {
      grid-area: t;
    }
    .ia-admin .sk-table tbody tr > :nth-child(6) {
      grid-area: m;
    }
    .ia-admin .sk-table tbody tr > :nth-child(n + 2)[data-label]::before {
      content: attr(data-label);
      flex-basis: 100%;
      color: var(--ia-ink2);
      font-size: 0.85rem;
      font-weight: 400;
    }
  }
  @container (max-width: 560px) {
    .ia-admin .sk-table tbody tr {
      grid-template-columns: auto minmax(0, 1fr) auto;
      grid-template-areas: 'c n m' 'k k k' 'f f f' 't t t';
    }
  }
  .sk-page .sk-table input.sk-colour {
    width: 44px;
    min-width: 44px;
    padding: 2px;
  }
  .sk-page .sk-inherited {
    color: var(--ia-ink2);
  }
  .sk-page .sk-preview {
    gap: 10px;
  }
  .sk-page .sk-nav {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
  }
  .sk-page .sk-nav select,
  .sk-page .sk-nav input {
    flex: 1 1 7em;
    min-width: 0;
  }
  .sk-page .sk-nav .ia-btn {
    justify-content: center;
    width: 44px;
    padding: 0;
  }
  .sk-page .sk-month {
    width: 100%;
    table-layout: fixed;
    border-collapse: separate;
    border-spacing: 2px;
  }
  /* phase-4 review S3-12: a weekday is never broken inside its column; on a phone its narrow name */
  .sk-page .sk-month th {
    overflow-wrap: normal;
    word-break: normal;
  }
  .sk-page .sk-month .sk-wdn {
    display: none;
  }
  @media (max-width: 479px) {
    .sk-page .sk-month .sk-wdn {
      display: inline;
    }
    .sk-page .sk-month .sk-wds {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip: rect(0 0 0 0);
      white-space: nowrap;
    }
  }
  .sk-page .sk-month th {
    color: var(--ia-ink2);
    font-size: 0.75rem;
    font-weight: 500;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .sk-page .sk-month td {
    padding: 0;
    vertical-align: top;
  }
  .sk-page .sk-day {
    position: relative;
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    gap: 4px;
    min-height: 40px;
    padding: 3px;
    border: 1px solid var(--ia-line);
    border-radius: 8px;
    overflow: hidden;
  }
  .sk-page .sk-fill {
    position: absolute;
    inset: 0;
    display: flex;
  }
  .sk-page .sk-fill i {
    flex: 1;
  }
  .sk-page .sk-num {
    position: relative;
    padding: 0 5px;
    border-radius: 999px;
    background: var(--ia-paper);
    color: var(--ia-ink);
    font-size: 0.8rem;
    font-variant-numeric: tabular-nums;
  }
  .sk-page .sk-names {
    position: relative;
    padding: 0 6px;
    border-radius: 6px;
    background: var(--ia-paper);
    color: var(--ia-ink);
    font-size: 0.85rem;
  }
  .sk-page .sk-today {
    border: 2px solid var(--ia-acc);
  }
  .sk-page .sk-week {
    display: grid;
    gap: 4px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .sk-page .sk-week .sk-off .sk-num {
    color: var(--ia-ink2);
  }
  .sk-page .sk-legend {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 12px;
    margin: 0;
    padding: 0;
    list-style: none;
    font-size: 0.85rem;
  }
  .sk-page .sk-legend li {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }
  /* branding */
  .sb-page input.sb-accent {
    width: 88px;
    padding: 2px;
  }
  .sb-page .sb-logoset {
    display: grid;
    gap: 0.4rem;
    align-content: start;
  }
  .sb-page .sb-label {
    font-weight: 600;
  }
  .sb-page .sb-upload {
    position: relative;
    justify-self: start;
    cursor: pointer;
  }
  .sb-page .sb-upload:focus-within {
    outline: 2px solid var(--focus, currentColor);
    outline-offset: 2px;
  }
  .sb-page .sb-file {
    position: absolute;
    inset: 0;
    opacity: 0;
    inline-size: 100%;
    block-size: 100%;
    cursor: pointer;
  }
  .sb-page .sb-logo {
    max-width: 48px;
    max-height: 48px;
  }
  .sb-page .sb-name {
    font-size: 1.15rem;
  }
  .sb-page .sb-btn {
    display: inline-block;
    padding: 8px 14px;
    border-radius: 10px;
    color: #fff;
  }
  /* rooms: the week as day columns on a wide screen, a list of days on a phone; the plan's pins and the blueprint's tiles */
  .sr-page .sr-picker {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    gap: 10px;
  }
  .sr-page .sr-picker > .ia-field {
    flex: 1 1 12em;
  }
  .sr-page .sr-picker > .sr-plan,
  .sr-page .sr-picker > .sr-floor {
    flex-basis: 100%;
  }
  .sr-page .sr-weeknav {
    flex-wrap: nowrap;
  }
  .sr-page .sr-weeknav input {
    flex: 0 1 11em;
    min-width: 0;
    min-height: 44px;
    max-width: 11em;
  }
  .sr-page .sr-weeknav .ia-btn {
    justify-content: center;
    width: 44px;
    padding: 0;
  }
  .sr-page .sr-week {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 110px), 1fr));
    gap: 6px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  /* phase-4 review S3-14: a week is one row from about 700 px (a list below) */
  @media (min-width: 700px) {
    .sr-page .sr-week {
      grid-template-columns: none;
      grid-auto-flow: column;
      grid-auto-columns: minmax(0, 1fr);
    }
  }
  .sr-page .sr-day {
    display: grid;
    align-content: start;
    gap: 4px;
    min-width: 0;
    padding: 8px;
    border: 1px solid var(--ia-line);
    border-radius: 10px;
    background: var(--ia-paper);
  }
  .sr-page .sr-ev {
    display: grid;
    padding: 4px 6px;
    border-radius: 6px;
    background: var(--ia-soft);
    font-size: 0.85rem;
  }
  .sr-page .sr-free {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    min-height: 40px;
    padding: 4px 6px;
    border: 1px dashed var(--ia-line);
    border-radius: 6px;
    background: none;
    color: var(--ia-acc);
    font: inherit;
    font-size: 0.85rem;
    cursor: pointer;
  }
  /* a day too narrow for "+ Book" in every language (ru "Забронировать" in a seventh of the page) shows "+" alone; the
     word stays the button's name and its tip (phase-4 review round 2 S3-R2-14) */
  .sr-page .sr-day {
    container-type: inline-size;
  }
  @container (max-width: 130px) {
    .sr-page .sr-free {
      position: relative;
      justify-content: center;
    }
    .sr-page .sr-free > span:not(.ia-vh) {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip: rect(0 0 0 0);
      white-space: nowrap;
    }
  }
  .sr-page .sr-free svg.i {
    width: 14px;
    height: 14px;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.8;
  }
  .sr-page .sr-planbox {
    position: relative;
    max-width: 100%;
    overflow: hidden;
    border: 1px solid var(--ia-line);
    border-radius: 10px;
  }
  .sr-page .sr-planbox img {
    display: block;
    width: 100%;
    height: auto;
  }
  .sr-page .sr-pin {
    position: absolute;
    transform: translate(-50%, -50%);
    min-height: 32px;
    padding: 2px 8px;
    border: 1px solid var(--ia-acc);
    border-radius: 999px;
    background: var(--ia-paper);
    color: var(--ia-acc);
    font: inherit;
    font-size: 0.8rem;
    cursor: pointer;
  }
  .sr-page .sr-pin[aria-pressed='true'],
  .sr-page .sr-tile[aria-pressed='true'] {
    background: var(--ia-soft);
    border-color: var(--ia-acc);
  }
  .sr-page figure {
    margin: 0;
  }
  .sr-page .sr-tiles {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 130px), 1fr));
    gap: 6px;
    padding: 8px;
    border: 1px dashed var(--ia-line);
    border-radius: 10px;
    background: repeating-linear-gradient(0deg, transparent 0 15px, var(--ia-line) 15px 16px);
  }
  .sr-page .sr-tile {
    display: grid;
    gap: 2px;
    min-height: 56px;
    padding: 6px 8px;
    border: 1px solid var(--ia-line);
    border-radius: 8px;
    background: var(--ia-paper);
    color: var(--ia-ink);
    font: inherit;
    text-align: start;
    cursor: pointer;
  }
  /* sign-in: the children's cards as they print */
  .ss-page .ss-cards {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 180px), 1fr));
    gap: 10px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .ss-page .ss-card {
    display: grid;
    gap: 6px;
    padding: 12px;
    border: 1px dashed var(--ia-ink2);
    border-radius: 12px;
    background: var(--ia-paper);
  }
  .ss-page .ss-cardname {
    font-size: 1.05rem;
  }
  .ss-page .ss-check {
    font-size: 0.9rem;
  }
  .ss-page .ss-domains,
  .ss-page .ss-checks {
    gap: 4px;
  }
  /* enrolment */
  .ea-page fieldset,
  .ec-page fieldset {
    display: grid;
    gap: 2px;
    margin: 0;
    padding: 0;
    border: 0;
  }
  .ea-page legend,
  .ec-page legend {
    padding: 0;
    margin-block-end: 4px;
    font-weight: 600;
  }
  .ea-page .ea-intake {
    min-height: 40px;
    max-width: 100%;
    border-radius: 999px;
  }
  .ec-page .ec-off {
    color: var(--ia-ink2);
  }
  .ec-page .ec-follows {
    margin: 0;
    padding-inline-start: 20px;
  }
  @media print {
    .ss-page > :not(noema-tabs),
    .ss-page .ia-actions,
    .ss-page .ss-reset,
    .ss-page #ss-class {
      display: none;
    }
  }
`;
