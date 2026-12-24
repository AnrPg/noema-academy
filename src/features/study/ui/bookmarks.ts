/**
 * 🔖 Bookmarks in the study pages (docs/BOOKMARKS.md): the 🔖 of a whole thing — a theory block, a video or an animation, a
 * section, a chapter, an exercise — and of a piece of text the learner selects in the theory. Keeping one shows a small
 * popover (a note, a colour for a highlight, take it away, all bookmarks); a kept text is drawn as a highlight in its block,
 * and tapping it opens the same popover. The bookmarks are the account's (a:bookmarks, synced: StudyHost.bookmarks); the
 * page that lists them is #/bookmarks (src/features/bookmarks/ui).
 */
import {
  bookmarks,
  COLORS,
  compact,
  contextOf,
  edit,
  find,
  firstWords,
  locateScored,
  newId,
  parseStore,
  put,
  remove,
  type Bookmark,
  type BookmarkColor,
  type BookmarkKind,
  type BookmarkStore,
} from '../../bookmarks/domain/bookmarks.ts';
import type { Chapter, Exercise, Section } from '../domain/pack.ts';
import type { StudyApp } from './app.ts';
import type { ChatBookmarkPort, ExplainWhat } from './parts.ts';
import { mathRanges } from './text.ts';
import { icon } from '../../../ui/kit/icons.ts';
import { html, nothing, render, StudyElement, tag, type TemplateResult } from './lit/base.ts';

/** What a 🔖 keeps. */
export interface BmTarget {
  readonly kind: Exclude<BookmarkKind, 'text'>;
  readonly key: string;
  readonly h: string;
  readonly title: string;
  readonly path?: readonly string[];
  readonly sec?: string;
  readonly bid?: string;
}

/* ---------- the account's bookmarks, as this subject's pages use them ---------- */
class Keeper {
  readonly #app: StudyApp;
  readonly #fns = new Set<() => void>();
  constructor(app: StudyApp) {
    this.#app = app;
    app.host.bookmarks?.onChange(() => {
      this.#emit();
    });
  }
  get on(): boolean {
    return !!this.#app.host.bookmarks;
  }
  #now(): string {
    return new Date(this.#app.clock.now()).toISOString();
  }
  store(): BookmarkStore {
    return parseStore(this.#app.host.bookmarks?.read() ?? null);
  }
  #save(st: BookmarkStore): void {
    this.#app.host.bookmarks?.write(JSON.stringify(compact(st, this.#app.clock.now())));
    this.#emit();
  }
  #emit(): void {
    for (const f of this.#fns) f();
  }
  subscribe(fn: () => void): () => void {
    this.#fns.add(fn);
    return () => this.#fns.delete(fn);
  }
  find(key: string): Bookmark | null {
    return find(this.store(), this.#app.host.subject.id, key);
  }
  get(id: string): Bookmark | null {
    return bookmarks(this.store()).find(b => b.id === id) ?? null;
  }
  /** the text bookmarks of a section */
  texts(sec: string): Bookmark[] {
    return this.textsWhere(b => b.sec === sec);
  }
  /** this subject's text bookmarks that pass a test */
  textsWhere(ok: (b: Bookmark) => boolean): Bookmark[] {
    const sj = this.#app.host.subject.id;
    return bookmarks(this.store()).filter(b => b.kind === 'text' && b.sj === sj && ok(b));
  }
  keep(t: Omit<Bookmark, 'id' | 'sj' | 'sjTitle' | 'at' | 'upd'>): Bookmark {
    const app = this.#app,
      now = this.#now();
    const b: Bookmark = {
      ...t,
      id: newId(Math.random, app.clock.now()),
      sj: app.host.subject.id,
      sjTitle: app.host.subject.title,
      at: now,
      upd: now,
    };
    this.#save(put(this.store(), b, now));
    return b;
  }
  edit(id: string, patch: { readonly note?: string; readonly color?: BookmarkColor }): void {
    this.#save(edit(this.store(), id, patch, this.#now()));
  }
  remove(id: string): void {
    this.#save(remove(this.store(), id, this.#now()));
  }
}
const KEEPERS = new WeakMap<StudyApp, Keeper>();
export function keeper(app: StudyApp): Keeper {
  let k = KEEPERS.get(app);
  if (!k) {
    k = new Keeper(app);
    KEEPERS.set(app, k);
  }
  return k;
}

/* ---------- the popover ---------- */
let openPop: { el: HTMLElement; close: () => void } | null = null;
/** closes the popover on screen (if any) */
export function closePopover(): void {
  openPop?.close();
}
/** a small popover next to a place on the page (an element or a rectangle): Escape, a tap elsewhere or a scroll closes it.
    docked: at the foot of the screen instead (a touch screen's selection, whose own system menu sits by the text) */
function popover(at: Element | DOMRect, body: (close: () => void) => TemplateResult, label: string, docked = false): void {
  closePopover();
  const el = document.createElement('div');
  el.className = docked ? 'bm-pop lb-dock' : 'bm-pop';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', label);
  document.body.append(el);
  const close = (): void => {
    const f = document.activeElement;
    if (f instanceof HTMLElement && el.contains(f)) f.blur(); // a note being edited is saved by its blur handler before it goes
    el.remove();
    document.removeEventListener('pointerdown', outside, true);
    document.removeEventListener('keydown', esc, true);
    if (!docked) removeEventListener('scroll', place, true);
    if (openPop?.el === el) openPop = null;
  };
  const outside = (e: Event): void => {
    if (!el.contains(e.target as Node)) close();
  };
  const esc = (e: KeyboardEvent): void => {
    if (e.key !== 'Escape') return;
    // Escape closes the popover only: not the tutor's drawer it may sit over, nor a dialog under it
    e.stopPropagation();
    close();
  };
  const place = (): void => {
    const r = at instanceof Element ? at.getBoundingClientRect() : at;
    const w = el.offsetWidth,
      h = el.offsetHeight;
    const left = Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2));
    const above = r.top - h - 10;
    el.style.left = `${String(left + scrollX)}px`;
    el.style.top = `${String((above > 8 ? above : r.bottom + 10) + scrollY)}px`;
    el.classList.toggle('below', above <= 8);
  };
  render(body(close), el);
  if (!docked) place();
  setTimeout(() => {
    document.addEventListener('pointerdown', outside, true);
  }, 0);
  document.addEventListener('keydown', esc, true);
  if (!docked) addEventListener('scroll', place, true);
  openPop = { el, close };
  // a docked bar does not take the focus: it would end the selection the learner is still making
  if (!docked) el.querySelector<HTMLElement>('[autofocus], button')?.focus({ preventScroll: true });
}

export const kindWord = (app: StudyApp, k: BookmarkKind): string => app.L(`bm_k_${k}`);

/** the popover of a kept bookmark: what it is, a note, a colour (text), take it away, all bookmarks */
export function bookmarkPopover(app: StudyApp, at: Element | DOMRect, b: Bookmark, fresh = false): void {
  const K = keeper(app);
  let note = b.note ?? '';
  const saveNote = (): void => {
    if (note.trim() !== (K.get(b.id)?.note ?? '')) K.edit(b.id, { note });
  };
  popover(
    at,
    close =>
      html`<div class="bm-pophd">
          <span aria-hidden="true">🔖</span><b>${fresh ? app.L('bm_saved') : kindWord(app, b.kind)}</b>
          <button
            type="button"
            class="bm-popx"
            aria-label=${app.L('bm_close')}
            @click=${() => {
              saveNote();
              close();
            }}
          >
            ✕
          </button>
        </div>
        <div class="bm-popt">${b.kind === 'text' ? html`<q>${firstWords(b.quote ?? '', 160)}</q>` : b.title}</div>
        <textarea
          class="bm-note"
          rows="2"
          maxlength="2000"
          placeholder=${app.L('bm_notePh')}
          aria-label=${app.L('bm_note')}
          .value=${note}
          @input=${(e: Event) => {
            note = (e.currentTarget as HTMLTextAreaElement).value;
          }}
          @blur=${saveNote}
        ></textarea>
        ${
          b.kind === 'text'
            ? html`<div class="bm-colors" role="group" aria-label=${app.L('bm_color')}>
                ${COLORS.map(
                  c =>
                    html`<button
                      type="button"
                      class=${`bm-sw bm-${c}${(K.get(b.id)?.color ?? 'yellow') === c ? ' on' : ''}`}
                      aria-label=${app.L(`bm_c_${c}`)}
                      @click=${(e: Event) => {
                        K.edit(b.id, { color: c });
                        (e.currentTarget as HTMLElement).parentElement?.querySelectorAll('.bm-sw').forEach(x => {
                          x.classList.toggle('on', x === e.currentTarget);
                        });
                      }}
                    ></button>`,
                )}
              </div>`
            : nothing
        }
        <div class="bm-popbtns">
          <button
            type="button"
            class="btn small ghost"
            @click=${() => {
              K.remove(b.id);
              close();
              app.toast(`🔖 ${app.L('bm_removed')}`, 2500);
            }}
          >
            ${app.L('bm_remove')}
          </button>
          <button
            type="button"
            class="btn small"
            @click=${() => {
              saveNote();
              close();
              app.go('#/bookmarks');
            }}
          >
            ${app.L('bm_all')} →
          </button>
        </div>`,
    app.L('bm_title'),
  );
}

/* ---------- the 🔖 of a whole thing ---------- */
/** 🔖 on a block, a section, a chapter, an exercise: keeps it (then its popover), or opens the popover of the one kept */
export class StudyBm extends StudyElement {
  readonly #app: StudyApp;
  readonly #t: () => BmTarget;
  #off: (() => void) | null = null;
  constructor(app: StudyApp, t: () => BmTarget, cls = '') {
    super();
    this.#app = app;
    this.#t = t;
    this.className = 'bm-host' + (cls ? ' ' + cls : '');
  }
  override connectedCallback(): void {
    super.connectedCallback();
    this.#off = keeper(this.#app).subscribe(() => {
      this.redraw();
    });
  }
  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#off?.();
  }
  override render(): TemplateResult {
    const app = this.#app,
      K = keeper(app);
    if (!K.on) return html``;
    const t = this.#t();
    const b = K.find(t.key);
    const label = b ? app.L('bm_kept', { what: kindWord(app, t.kind) }) : app.L('bm_keep', { what: kindWord(app, t.kind) });
    return html`<button
      type="button"
      class=${'bmbtn' + (b ? ' on' : '')}
      title=${label}
      aria-label=${label}
      aria-pressed=${String(!!b)}
      @click=${(e: Event) => {
        e.stopPropagation();
        e.preventDefault();
        const kept = K.find(t.key);
        if (kept) bookmarkPopover(app, this, kept);
        else {
          const nb = K.keep({ ...t });
          bookmarkPopover(app, this, nb, true);
        }
      }}
    >
      ${icon('bookmark')}
    </button>`;
  }
}
tag('study-bm', StudyBm);

/** the 🔖 of a thing, drawn */
export const bmButton = (app: StudyApp, t: () => BmTarget, cls = ''): HTMLElement => new StudyBm(app, t, cls).redraw();

const plain = (t: string): string =>
  t
    .replace(/<[^>]+>/g, ' ')
    .replace(/[*_`#>]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
/** the path of a section: chapter › section */
export const secPath = (c: Chapter, s: Section): string[] => [`${String(c.num)}. ${c.title}`, s.title];
/** a theory block's 🔖 target */
export function blockTarget(app: StudyApp, el: HTMLElement, s: Section, c: Chapter, label: string, media: boolean): BmTarget {
  const bid = el.dataset['bid'] ?? '';
  return {
    kind: media ? 'media' : 'block',
    key: `block:${s.id}/${bid}`,
    h: `#/s/${s.id}/${bid}`,
    title: firstWords(plain(label), 90) || s.title,
    path: secPath(c, s),
    sec: s.id,
    bid,
  };
}

/* ---------- a piece of text: the selection's popover, the highlights ---------- */
const SKIP = '.xbtn, study-bm, .bm-host, .newtag, .copy, button, .nb-gloss, noema-bridge-prep, .lessonchips';
/** the text nodes of a block that are the lesson's words (not its buttons) */
function textNodes(root: Element): Text[] {
  const out: Text[] = [];
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: n => (n.parentElement?.closest(SKIP) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  for (let n = w.nextNode(); n; n = w.nextNode()) out.push(n as Text);
  return out;
}
/** the position of (node, offset) in the joined text of the nodes (-1: not one of them) */
function offsetIn(nodes: readonly Text[], node: Node, off: number): number {
  let at = 0;
  for (const t of nodes) {
    if (t === node) return at + off;
    at += t.data.length;
  }
  // an element boundary: the text before its off-th child
  if (node.nodeType === Node.ELEMENT_NODE) {
    const child = node.childNodes[off] ?? null;
    let n = 0;
    for (const t of nodes) {
      if (child && (child === t || child.contains(t) || child.compareDocumentPosition(t) & Node.DOCUMENT_POSITION_FOLLOWING)) return n;
      n += t.data.length;
    }
    return n;
  }
  return -1;
}
/** wraps [start, end) of the block's text in <mark> elements (one per text node it crosses) */
function wrap(root: Element, start: number, end: number, make: () => HTMLElement): HTMLElement[] {
  const marks: HTMLElement[] = [];
  let at = 0;
  for (const t of textNodes(root)) {
    const a = at,
      b = at + t.data.length;
    at = b;
    if (b <= start || a >= end) continue;
    let node = t;
    const s0 = Math.max(0, start - a),
      e0 = Math.min(t.data.length, end - a);
    if (s0 > 0) node = node.splitText(s0);
    if (e0 - s0 < node.data.length) node.splitText(e0 - s0);
    if (!node.data.trim()) continue;
    const m = make();
    node.replaceWith(m);
    m.append(node);
    marks.push(m);
  }
  return marks;
}
/** takes the highlights out of a block (its text as it was) */
function unwrap(root: Element): void {
  root.querySelectorAll('mark.bm-hl').forEach(m => {
    const p = m.parentNode;
    if (!p) return;
    while (m.firstChild) p.insertBefore(m.firstChild, m);
    m.remove();
    p.normalize();
  });
}

/** Where a text bookmark can be kept: the parts of a page (its "units": a theory block, a field of an exercise) whose words
    are the subject's, how each is named, and what a kept selection in one of them is. */
interface TextPlace {
  /** the units on the page now */
  units(): HTMLElement[];
  /** the unit an element is in (null: not one of them) */
  unitOf(el: Element): HTMLElement | null;
  /** a unit's id (the bookmark's bid) */
  bidOf(unit: HTMLElement): string;
  /** this place's text bookmarks */
  kept(): Bookmark[];
  /** a bookmark whose own unit lost it may be drawn in another unit (theory: a block's id comes from its content, so an
      edited block has a new one). An exercise's fields keep their names: its bookmark waits for its own field (the
      explanation only shows once answered) */
  readonly fallback: boolean;
  /** what a selection kept here is: its key, address and path */
  target(bid: string, at: number): { key: string; h: string; title?: string; path: string[]; sec?: string };
  /** the 💡 of a selection here */
  explain(quote: string, text: string, bid: string): ExplainWhat;
}

/** the joined text of a unit (its words, not its buttons) */
const textOf = (el: HTMLElement): string =>
  textNodes(el)
    .map(t => t.data)
    .join('');

/** draws a place's text bookmarks as highlights in its units (again after every change of the bookmarks) */
function drawPlace(app: StudyApp, P: TextPlace): void {
  const K = keeper(app);
  const units = P.units();
  for (const u of units) unwrap(u);
  if (!K.on) return;
  for (const b of P.kept()) {
    // its unit by id; when the unit was edited (a block's id comes from its content), the quote is looked for in every unit
    const own = units.find(x => P.bidOf(x) === b.bid);
    let hit: { el: HTMLElement; r: [number, number]; score: number } | null = null;
    const ownHit = own ? locateScored(textOf(own), b.quote ?? '', b.pre, b.post) : null;
    if (ownHit) hit = { el: own as HTMLElement, r: ownHit.at, score: ownHit.score };
    // only when its own unit lost it: the place whose saved context matches best, across the page
    else if (P.fallback)
      for (const el of units) {
        const x = locateScored(textOf(el), b.quote ?? '', b.pre, b.post);
        if (x && (!hit || x.score > hit.score)) hit = { el, r: x.at, score: x.score };
      }
    if (!hit) continue;
    // a formula not typeset yet ($…$ still as written): a mark inside it would split it, so it waits (drawn again once the
    // formula is typeset: watchExerciseText's observer)
    const [a0, b0] = hit.r;
    if (mathRanges(textOf(hit.el)).some(([ma, mb]) => a0 < mb && b0 > ma)) continue;
    wrap(hit.el, hit.r[0], hit.r[1], () => {
      const m = document.createElement('mark');
      m.className = `bm-hl bm-${b.color ?? 'yellow'}`;
      m.dataset['bm'] = b.id;
      m.tabIndex = 0;
      m.title = b.note ? `🔖 ${b.note}` : app.L('bm_hlTip');
      return m;
    });
  }
}

/** a section's theory blocks as a place for text bookmarks */
function sectionPlace(app: StudyApp, body: HTMLElement, s: Section, c: Chapter | null): TextPlace {
  return {
    units: () => [...body.querySelectorAll<HTMLElement>(':scope > .blk')],
    unitOf: el => {
      const blk = el.closest<HTMLElement>('.blk');
      return blk && body.contains(blk) ? blk : null;
    },
    bidOf: u => u.dataset['bid'] ?? '',
    fallback: true,
    kept: () => keeper(app).texts(s.id),
    target: (bid, at) => ({
      key: `text:${s.id}/${bid}/${String(at)}`,
      h: `#/s/${s.id}/${bid}`,
      path: c ? secPath(c, s) : [s.title],
      sec: s.id,
    }),
    explain: (quote, text, bid) => ({ label: quote, text: `${quote}\n\n(In: ${text.slice(0, 1500)})`, sec: s, what: 'passage', bid }),
  };
}

/** draws the section's text bookmarks as highlights in its blocks (again after every change of the bookmarks) */
export function drawHighlights(app: StudyApp, body: HTMLElement, s: Section): void {
  drawPlace(app, sectionPlace(app, body, s, null));
}

/** the exercise fields a selection can be kept in: its parts with the pack's own words (data-nf), not inside a control */
const EX_UNIT = '[data-nf]';
/** an exercise card as a place for text bookmarks: its question, code, explanation, fix… (docs/BOOKMARKS.md §1) */
function exercisePlace(app: StudyApp, card: HTMLElement, ex: Exercise): TextPlace {
  const own = (u: Element): boolean => !u.closest('button') && u.closest('study-ex-card') === card;
  const pre = `ex:${ex.id}/`;
  return {
    // the outermost field: a field inside another (a "why" in an option) is part of it
    units: () => [...card.querySelectorAll<HTMLElement>(EX_UNIT)].filter(u => own(u) && !u.parentElement?.closest(EX_UNIT)),
    unitOf: el => {
      let u = el.closest<HTMLElement>(EX_UNIT);
      for (let up = u?.parentElement?.closest<HTMLElement>(EX_UNIT); up; up = up.parentElement?.closest<HTMLElement>(EX_UNIT)) u = up;
      return u && card.contains(u) && own(u) ? u : null;
    },
    bidOf: u => pre + (u.dataset['nf'] ?? ''),
    fallback: false,
    kept: () => keeper(app).textsWhere(b => !b.sec && (b.bid ?? '').startsWith(pre)),
    target: (bid, at) => {
      const ch = app.course.chapterOf(ex);
      const sec = app.course.section(ex.section);
      return {
        key: `text:${bid}/${String(at)}`,
        h: `#/ex/${ex.id}`,
        path: ch ? [`${String(ch.num)}. ${ch.title}`, ...(sec ? [sec.title] : [])] : [],
      };
    },
    explain: (quote, text, bid) => {
      const sec = app.course.section(ex.section);
      return { label: quote, text: `${quote}\n\n(In: ${text.slice(0, 1500)})`, ...(sec ? { sec } : {}), what: 'passage', bid };
    },
  };
}

/** the address of a reply in the tutor's chat: the subject opens the drawer on that conversation, at that turn */
const talkAddress = (cv: string, turn: string): string => `#/talk/${encodeURIComponent(cv)}/${encodeURIComponent(turn)}`;
/** the tutor's replies in a conversation as a place for text bookmarks: each reply is a unit (.msg.ai[data-turn]) */
function chatPlace(app: StudyApp, box: HTMLElement, cv: () => { readonly id: string; readonly title: string } | null): TextPlace {
  const pre = (): string => `chat:${cv()?.id ?? ''}/`;
  return {
    units: () => [...box.querySelectorAll<HTMLElement>(':scope > .msg.ai[data-turn]')],
    unitOf: el => {
      const u = el.closest<HTMLElement>('.msg.ai[data-turn]');
      return u?.parentElement === box ? u : null;
    },
    bidOf: u => pre() + (u.dataset['turn'] ?? ''),
    fallback: false,
    kept: () => {
      const p = pre();
      return cv() ? keeper(app).textsWhere(b => !b.sec && (b.bid ?? '').startsWith(p)) : [];
    },
    target: (bid, at) => {
      const c = cv();
      return {
        key: `text:${bid}/${String(at)}`,
        h: talkAddress(c?.id ?? '', bid.slice(pre().length)),
        path: [app.L('bm_chat', { name: app.host.frame.character().name }), ...(c?.title ? [c.title] : [])],
      };
    },
    // a reply is the tutor's own words: Explain asks about the passage in the subject's tutor
    explain: (quote, text, bid) => ({ label: quote, text: `${quote}\n\n(In: ${text.slice(0, 1500)})`, what: 'passage', bid }),
  };
}
/** 🔖 in the tutor's chat: a reply kept whole, a text selected in a reply (docs/BOOKMARKS.md §1) */
export function chatBookmarks(app: StudyApp): ChatBookmarkPort {
  return {
    replyButton: r =>
      bmButton(
        app,
        () => ({
          kind: 'reply',
          key: `reply:${r.cv}/${r.turn}`,
          h: talkAddress(r.cv, r.turn),
          title: firstWords(plain(r.text), 90) || r.convo,
          path: [app.L('bm_chat', { name: app.host.frame.character().name }), ...(r.convo ? [r.convo] : [])],
        }),
        'bm-reply',
      ),
    watch: (box, cv) => {
      const P = chatPlace(app, box, cv);
      return {
        draw: () => {
          drawPlace(app, P);
        },
        stop: watchPlace(app, box, P),
      };
    },
  };
}

/** how long a touch screen's selection stays still before its bar comes (its handles are still being dragged until then) */
export const SETTLE_MS = 1500;

/** Watches the learner's selections in a section's blocks: a popover offers 🔖 (and 💡 Explain); a tap on a highlight opens
    its popover. → stop watching. */
export function watchSelection(app: StudyApp, body: HTMLElement, s: Section, c: Chapter): () => void {
  return watchPlace(app, body, sectionPlace(app, body, s, c));
}

/** The same in an exercise card (its question, code, explanation, fix): the highlights drawn again whenever the card is.
    → { draw: draws the highlights, stop: stop watching }. */
export function watchExerciseText(app: StudyApp, card: HTMLElement, ex: Exercise): { draw: () => void; stop: () => void } {
  const P = exercisePlace(app, card, ex);
  const draw = (): void => {
    drawPlace(app, P);
  };
  // a field's words change after the card is drawn (the formulas are typeset a moment later, src/adapters/browser/math-typeset.ts): drawn
  // again then. Only new elements count: a highlight drawn or taken away adds only marks and plain text, so it never loops.
  let later: ReturnType<typeof setTimeout> | null = null;
  const mo = new MutationObserver(ms => {
    const grown = ms.some(m => [...m.addedNodes].some(n => n instanceof Element && !n.matches('mark.bm-hl')));
    if (!grown) return;
    if (later) clearTimeout(later);
    later = setTimeout(draw, 60);
  });
  mo.observe(card, { childList: true, subtree: true });
  const stop = watchPlace(app, card, P);
  return {
    draw,
    stop: () => {
      mo.disconnect();
      if (later) clearTimeout(later);
      stop();
    },
  };
}

function watchPlace(app: StudyApp, body: HTMLElement, P: TextPlace): () => void {
  const K = keeper(app);
  if (!K.on) return () => undefined;
  let timer: ReturnType<typeof setTimeout> | null = null;
  /** a touch screen: the bar waits until the selection has stayed still for a moment, then docks at the foot of the screen */
  const touch = (): boolean => matchMedia('(hover: none)').matches;
  let mine: HTMLElement | null = null;
  const offer = (): void => {
    const sel = getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return;
    const range = sel.getRangeAt(0);
    const startEl = range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement;
    const endEl = range.endContainer instanceof Element ? range.endContainer : range.endContainer.parentElement;
    const blk = startEl ? P.unitOf(startEl) : null;
    if (!blk || !body.contains(blk) || (endEl ? P.unitOf(endEl) : null) !== blk) return;
    const nodes = textNodes(blk);
    const text = nodes.map(t => t.data).join('');
    const a = offsetIn(nodes, range.startContainer, range.startOffset),
      e = offsetIn(nodes, range.endContainer, range.endOffset);
    if (a < 0 || e <= a) return;
    const quote = text.slice(a, e).replace(/\s+/g, ' ').trim();
    if (quote.length < 2) return;
    const rect = range.getBoundingClientRect();
    const bid = P.bidOf(blk);
    popover(
      rect,
      close =>
        html`<div class="bm-selbar">
          <button
            type="button"
            class="btn small primary"
            @click=${() => {
              const ctx = contextOf(text, a, e);
              const t = P.target(bid, a);
              const b = K.keep({
                kind: 'text',
                key: t.key,
                h: t.h,
                title: firstWords(quote, 90),
                path: t.path,
                quote: quote.slice(0, 1200),
                pre: ctx.pre,
                post: ctx.post,
                bid,
                ...(t.sec ? { sec: t.sec } : {}),
                color: 'yellow',
              });
              close();
              getSelection()?.removeAllRanges();
              const m = body.querySelector(`mark[data-bm="${CSS.escape(b.id)}"]`);
              bookmarkPopover(app, m ?? rect, b, true);
            }}
          >
            ${icon('bookmark')} ${app.L('bm_keepText')}
          </button>
          <button
            type="button"
            class="btn small ghost"
            @click=${() => {
              close();
              const tmp = document.createElement('div');
              app.tutor.explainable(tmp, () => P.explain(quote, text, bid));
              tmp.querySelector<HTMLButtonElement>('.xbtn')?.click();
            }}
          >
            ${icon('bulb')} ${app.L('bm_explain')}
          </button>
        </div>`,
      app.L('bm_selection'),
      touch(),
    );
    mine = document.querySelector<HTMLElement>('.bm-pop:has(.bm-selbar)');
  };
  const later = (ms = 260): void => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(offer, ms);
  };
  const onUp = (e: Event): void => {
    if (!touch() && body.contains(e.target as Node)) later();
  };
  /** a touch screen's selection: offered 1.5 s after it last changed; gone with it */
  const onSelChange = (): void => {
    if (!touch()) return;
    const sel = getSelection();
    const inBody = !!sel && sel.rangeCount > 0 && body.contains(sel.getRangeAt(0).commonAncestorContainer);
    if (!sel || sel.isCollapsed || !inBody) {
      if (timer) clearTimeout(timer);
      if (mine?.isConnected && openPop?.el === mine) closePopover();
      return;
    }
    if (mine?.isConnected && openPop?.el === mine) closePopover();
    later(SETTLE_MS);
  };
  const onKey = (e: KeyboardEvent): void => {
    if (e.shiftKey && body.contains(document.activeElement ?? null)) later();
  };
  const onMark = (e: Event): void => {
    const m = (e.target instanceof Element ? e.target : null)?.closest('mark.bm-hl');
    if (!(m instanceof HTMLElement) || !body.contains(m)) return;
    const sel = getSelection();
    if (sel && !sel.isCollapsed) return;
    const b = K.get(m.dataset['bm'] ?? '');
    if (b) bookmarkPopover(app, m, b);
  };
  const onMarkKey = (e: KeyboardEvent): void => {
    if (e.key === 'Enter') onMark(e);
  };
  document.addEventListener('pointerup', onUp);
  document.addEventListener('selectionchange', onSelChange);
  document.addEventListener('keyup', onKey);
  body.addEventListener('click', onMark);
  body.addEventListener('keydown', onMarkKey);
  const off = K.subscribe(() => {
    drawPlace(app, P);
  });
  return () => {
    if (timer) clearTimeout(timer);
    document.removeEventListener('pointerup', onUp);
    document.removeEventListener('selectionchange', onSelChange);
    document.removeEventListener('keyup', onKey);
    body.removeEventListener('click', onMark);
    body.removeEventListener('keydown', onMarkKey);
    off();
  };
}
