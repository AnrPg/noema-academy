/**
 * The pieces the observation and practice-group screens share (UI-6, docs/adr/100): their own sheet, the small "View"
 * switch of a screen with a second way to show it (the owner's choice is the default; no memory, as no other screen
 * keeps one), the pill that names the two people who read an observation, the rubric's four levels as buttons and as a
 * drawn bar, the words of a lesson observed, and the observer's draft kept on the device until it is sent.
 *
 * Words only: a level is its name and the rubric's descriptor, never a number to add up; there is no overall score.
 */
import { css, html, type TemplateResult } from 'lit';
import { icon } from '../../../ui/kit/icons.ts';
import type { TdevListObservationsOutput } from '../../../contracts/generated/ops-sdk.ts';
import type { LaterStore } from './model.ts';

export type Observation = TdevListObservationsOutput['asked'][number];
export type Rubric = TdevListObservationsOutput['rubric'];
export type Criterion = Rubric['criteria'][number];
type T = (k: string, p?: Record<string, string | number>) => string;

/** the most criteria a request asks to look at (the owner's mockup: "pick up to three"; none: all of them) */
export const FOCUS_MAX = 3;

/** a switch between the ways of showing one screen: a row of pressed buttons, the current one aria-pressed */
export const viewSwitch = <V extends string>(
  t: T,
  views: readonly { readonly id: V; readonly label: string }[],
  current: V,
  pick: (v: V) => void,
): TemplateResult =>
  html`<div class="pr-views" role="group" aria-label=${t('inst.tdev.t6peer.view')}>
    ${views.map(
      v =>
        html`<button
          type="button"
          class="ia-btn it-sm"
          data-view=${v.id}
          aria-pressed=${String(v.id === current)}
          @click=${() => {
            pick(v.id);
          }}
        >
          ${v.label}
        </button>`,
    )}
  </div>`;

/** "Only you and <name>": who reads an observation (nobody else, no manager, no report) */
export const pairPill = (t: T, other: string): TemplateResult =>
  html`<span class="ia-pill it-private" title=${t('inst.tdev.t6peer.pairTip', { name: other })}
    ><span class="ia-ico" aria-hidden="true">${icon('lock')}</span> ${t('inst.tdev.t6peer.pair', { name: other })}</span
  >`;

/** the four levels of a criterion as radio buttons (its number, its name and the rubric's descriptor) */
export const levelPicker = (
  t: T,
  rubric: Rubric,
  c: Criterion,
  name: string,
  value: number | undefined,
  pick: (level: number) => void,
): TemplateResult =>
  html`<div class="pr-levels" role="radiogroup" aria-label=${t('inst.tdev.t6peer.levelOf', { criterion: c.label })}>
    ${c.levels.map((d, i) => {
      const level = i + 1;
      return html`<label class="pr-level">
        <input
          type="radio"
          name=${name}
          value=${String(level)}
          .checked=${value === level}
          @change=${() => {
            pick(level);
          }}
        />
        <span class="pr-no" aria-hidden="true">${level}</span>
        <span><b>${rubric.levels[i] ?? ''}</b> <span class="ia-muted">${d}</span></span>
      </label>`;
    })}
  </div>`;

/** a level drawn as four marks, its words read ("Level 3 of 4: Secure") */
export const levelBar = (t: T, level: number, name: string): TemplateResult =>
  html`<span class="pr-bar" role="img" aria-label=${t('inst.tdev.t6peer.levelIs', { level, name })}
    >${[1, 2, 3, 4].map(i => html`<i class=${i <= level ? 'on' : ''}></i>`)}</span
  >`;

/** what an observation is about, in words: the class and when, the plan, or "a lesson" */
export function aboutText(t: T, date: (iso: string) => string, o: Pick<Observation, 'classTitle' | 'lessonAt' | 'planTitle'>): string {
  const parts: string[] = [];
  if (o.classTitle && o.lessonAt) parts.push(t('inst.tdev.t6peer.lessonOf', { cls: o.classTitle, when: date(o.lessonAt) }));
  else if (o.lessonAt) parts.push(date(o.lessonAt));
  if (o.planTitle) parts.push(t('inst.tdev.t6peer.planOf', { title: o.planTitle }));
  return parts.length ? parts.join(' · ') : t('inst.tdev.t6peer.anyLesson');
}

/** the other person of an observation, by name (never an id) */
export const otherName = (t: T, o: Observation): string =>
  (o.role === 'observed' ? o.observerName : o.personName) ?? t('inst.person.unnamed');

/* ── the observer's draft, on this device until it is sent or declined ────────────────────────────────────────────── */

export interface TimedNote {
  /** when it was written (ms) */
  readonly at: number;
  readonly text: string;
  /** the criterion it was sorted under ('' while not sorted) */
  readonly criterion: string;
}
export interface ObserverDraft {
  readonly levels: Readonly<Record<string, number>>;
  readonly evidence: Readonly<Record<string, string>>;
  readonly comment: string;
  readonly notes: readonly TimedNote[];
}
export const EMPTY_DRAFT: ObserverDraft = { levels: {}, evidence: {}, comment: '', notes: [] };

const draftKey = (person: string, tenant: string, id: string): string => `noema-inst:tdev-obs:${person}:${tenant}:${id}`;

/** the draft kept for this observation (a broken one reads as none) */
export function readDraft(store: LaterStore | null, person: string, tenant: string, id: string): ObserverDraft {
  try {
    const raw = store?.getItem(draftKey(person, tenant, id));
    if (!raw) return EMPTY_DRAFT;
    const d = JSON.parse(raw) as Partial<ObserverDraft>;
    const rec = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
    return {
      levels: rec(d.levels)
        ? Object.fromEntries(
            Object.entries(d.levels).filter((e): e is [string, number] => Number.isInteger(e[1]) && e[1] >= 1 && e[1] <= 4),
          )
        : {},
      evidence: rec(d.evidence)
        ? Object.fromEntries(Object.entries(d.evidence).filter((e): e is [string, string] => typeof e[1] === 'string'))
        : {},
      comment: typeof d.comment === 'string' ? d.comment : '',
      notes: Array.isArray(d.notes)
        ? d.notes.filter(
            (n): n is TimedNote =>
              rec(n) && typeof n['at'] === 'number' && typeof n['text'] === 'string' && typeof n['criterion'] === 'string',
          )
        : [],
    };
  } catch {
    return EMPTY_DRAFT;
  }
}
export function keepDraft(store: LaterStore | null, person: string, tenant: string, id: string, d: ObserverDraft): boolean {
  try {
    store?.setItem(draftKey(person, tenant, id), JSON.stringify(d));
    return !!store;
  } catch {
    return false;
  }
}
export function forgetDraft(store: LaterStore | null, person: string, tenant: string, id: string): boolean {
  try {
    store?.removeItem?.(draftKey(person, tenant, id));
    return !!store;
  } catch {
    return false;
  }
}

/** the evidence of a criterion from the notes sorted under it ("11:03 Whiteboards up…", one a line) */
export const notesEvidence = (notes: readonly TimedNote[], criterion: string, clock: (at: number) => string): string =>
  notes
    .filter(n => n.criterion === criterion)
    .map(n => `${clock(n.at)} ${n.text}`)
    .join('\n');

/** the observer's answer from a draft: one note per criterion of the focus, a level and what was seen; null: not complete */
export function answerOf(
  d: ObserverDraft,
  focus: readonly string[],
): { notes: { criterion: string; level: number; evidence: string }[]; comment?: string } | null {
  const notes = focus.map(c => ({ criterion: c, level: d.levels[c] ?? 0, evidence: (d.evidence[c] ?? '').trim() }));
  if (notes.some(n => !n.level || !n.evidence)) return null;
  const comment = d.comment.trim();
  return { notes, ...(comment ? { comment } : {}) };
}

/** the observation screens' own sheet, under `.ia-training` (pale, wrapping, 44 px targets, nothing wider than 320 px) */
export const PEERS_CSS = css`
  .ia-training .pr-views {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .ia-training .pr-views .ia-btn[aria-pressed='true'],
  .ia-training .pr-chips .ia-btn[aria-pressed='true'] {
    border-color: var(--ia-acc);
    background: var(--ia-soft);
    color: var(--ia-acc);
    font-weight: 600;
  }
  .ia-training .pr-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .ia-training .pr-levels {
    display: grid;
    gap: 6px;
  }
  .ia-training label.pr-level {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    min-height: 44px;
    padding: 8px 10px;
    border: 1px solid var(--ia-line);
    border-radius: 10px;
    cursor: pointer;
  }
  .ia-training label.pr-level:has(input:checked) {
    border-color: var(--ia-acc);
    background: var(--ia-soft);
  }
  .ia-training label.pr-level input {
    position: absolute;
    opacity: 0;
    width: 1px;
    height: 1px;
  }
  .ia-training label.pr-level:has(input:focus-visible) {
    outline: 2px solid var(--ia-acc);
    outline-offset: 2px;
  }
  .ia-training .pr-no {
    display: inline-grid;
    place-items: center;
    flex: none;
    width: 26px;
    height: 26px;
    border: 1px solid var(--ia-line);
    border-radius: 50%;
    font-size: 0.85rem;
    font-weight: 600;
  }
  .ia-training label.pr-level:has(input:checked) .pr-no {
    border-color: var(--ia-acc);
    color: var(--ia-acc);
  }
  .ia-training .pr-bar {
    display: inline-flex;
    gap: 3px;
  }
  .ia-training .pr-bar i {
    display: block;
    width: 22px;
    height: 8px;
    border: 1px solid var(--ia-line);
    border-radius: 4px;
  }
  .ia-training .pr-bar i.on {
    border-color: var(--ia-acc);
    background: var(--ia-acc);
    opacity: 0.6;
  }
  .ia-training textarea {
    width: 100%;
    min-width: 0;
    min-height: 88px;
    padding: 8px 10px;
    border: 1px solid var(--ia-line);
    border-radius: 10px;
    background: var(--ia-paper);
    color: var(--ia-ink);
    font: inherit;
    resize: vertical;
  }
  .ia-training .pr-who {
    display: grid;
    gap: 6px;
  }
  .ia-training label.pr-person {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    min-height: 44px;
    padding: 6px 10px;
    border: 1px solid var(--ia-line);
    border-radius: 10px;
    cursor: pointer;
  }
  .ia-training label.pr-person:has(input:checked) {
    border-color: var(--ia-acc);
    background: var(--ia-soft);
  }
  .ia-training .pr-find {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    align-items: end;
  }
  .ia-training .pr-find label {
    flex: 1 1 160px;
  }
  .ia-training .pr-note {
    display: flex;
    gap: 10px;
    align-items: baseline;
  }
  .ia-training .pr-note time {
    flex: none;
    color: var(--ia-ink2);
    font-variant-numeric: tabular-nums;
    font-size: 0.9rem;
  }
  .ia-training .pr-lesson {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 12px;
  }
  .ia-training .pr-lesson time {
    min-width: 3.2em;
    color: var(--ia-ink2);
    font-variant-numeric: tabular-nums;
  }
  .ia-training .pr-lesson .pr-grow {
    flex: 1 1 140px;
    min-width: 0;
  }
  .ia-training .pr-sheet {
    border-color: var(--ia-acc);
  }
  .ia-training .pr-label {
    font-weight: 600;
  }
  .ia-training .pr-day {
    margin-block-start: 6px;
    color: var(--ia-ink2);
    font-size: 0.9rem;
    font-weight: 600;
  }
  .ia-training a.pr-link {
    color: var(--ia-acc);
  }
`;
