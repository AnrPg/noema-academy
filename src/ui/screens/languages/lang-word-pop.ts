/**
 * The card of a word over the page (a word of a run, a word of the list of new words: the course runtime opens it,
 * CoursePort.openWord): its translation first, then everything about it (noema-lang-wordcard). A modal dialog on the
 * page's overlay stack (src/ui/core/overlays.ts): Escape or ✕ or a press beside the card closes it, and so does a new address
 * (back, a link of the card or under it); focus goes to ✕ when it opens, Tab stays inside the card, and the focus goes back
 * to what had it when it closes. One card at a time.
 */
import { openOverlay } from '../../core/overlays.ts';
import type { WordsPort } from '../../../ports/lang-screens/words.ts';
import type { CoursePort } from './course-port.ts';

export interface WordPop {
  readonly words: WordsPort;
  readonly course: CoursePort;
  readonly code: string;
  readonly lex: string;
  /** what the word means (the card's title) */
  readonly title: string;
  /** the words of ✕ for a screen reader */
  readonly closeLabel: string;
}

/** What can take the focus inside the card (Tab goes round them). */
const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

/** Keeps Tab inside `box`: from its last focusable to its first and back (Shift+Tab). */
function trapTab(e: KeyboardEvent, box: HTMLElement): void {
  if (e.key !== 'Tab') return;
  const all = [...box.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(x => !x.closest('[hidden]'));
  const first = all[0],
    last = all.at(-1);
  if (!first || !last) return;
  const at = box.ownerDocument.activeElement;
  if (e.shiftKey ? at === first || !box.contains(at) : at === last || !box.contains(at)) {
    e.preventDefault();
    (e.shiftKey ? last : first).focus();
  }
}

/** Opens the card of a word over the page; → the card (its box is .lx-pop). */
export function openWordCard(doc: Document, o: WordPop): HTMLElement {
  doc.querySelector<HTMLElement & { closeCard?(): void }>('.lx-pop')?.closeCard?.();
  doc.querySelector('.lx-pop')?.remove();
  const had = doc.activeElement,
    back = had && had !== doc.body && 'focus' in had ? (had as HTMLElement) : null;
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string): HTMLElementTagNameMap[K] =>
    Object.assign(doc.createElement(tag), { className: cls });
  const pop: HTMLDivElement & { closeCard?: () => void } = el('div', 'lx-pop');
  pop.setAttribute('role', 'dialog');
  pop.setAttribute('aria-modal', 'true');
  pop.setAttribute('aria-label', o.title);
  const box = el('div', 'lx-popbox'),
    row = el('div', 'row'),
    title = doc.createElement('b'),
    x = el('button', 'btn ghost small');
  title.textContent = o.title;
  x.type = 'button';
  x.textContent = '✕';
  x.setAttribute('aria-label', o.closeLabel);
  const card = Object.assign(doc.createElement('noema-lang-wordcard'), {
    words: o.words,
    port: o.course,
    code: o.code,
    lex: o.lex,
    concept: '',
  });
  row.append(title, x);
  box.append(row, card);
  pop.append(box);
  let off: (() => void) | null = null;
  const win = doc.defaultView;
  const close = (): void => {
    if (!pop.isConnected) return;
    off?.();
    win?.removeEventListener('hashchange', close);
    pop.remove();
    if (back?.isConnected) back.focus();
  };
  pop.closeCard = close;
  pop.addEventListener('keydown', e => {
    trapTab(e, box);
  });
  win?.addEventListener('hashchange', close); // the course's address changed (back, a link): the card is no longer about the page
  x.addEventListener('click', close);
  pop.addEventListener('click', e => {
    if (e.target === pop) close();
  });
  doc.body.append(pop);
  off = openOverlay({ host: pop, lightDismiss: false, close });
  x.focus();
  return pop;
}
