/**
 * The course's texts as the learner reads them (docs/language-packs.md §2.2–§2.3, R1, R2), as Lit templates for the
 * screens of the words (formerly engine/lang/46_notes.js): a text with runs of another script (each run in its language:
 * a word of the course with its font, direction and card), a text in the Markdown subset (paragraphs, lists, → examples,
 * bold, italic — never HTML), and the comparison notes of a place in three sections — “From your languages”, “Among the
 * languages you are learning” and, folded, “From other languages”. And the frame's calm style for them: chrome without
 * pictographs (`plain`), lists that show their first items then More (`MoreList`).
 */
import { html, nothing, type TemplateResult } from 'lit';
import type { WordPort } from '../../../ports/lang-screens/course.ts';
import type { Md, MdInline, MdLine, NoteGroup, NotesModel, Rich } from '../../../ports/lang-screens/words.ts';

type T = (key: string, params?: Record<string, string | number | boolean | null | undefined>) => string;
/** What the notes need of the screen: its messages, its numbers, and opening an address of the course. */
export interface NotesUi {
  readonly t: T;
  readonly num: (n: number) => string;
  readonly go: (href: string) => void;
}

/** Pictographs as the frame drops them from chrome text (engine/lang/99z_frame.js FRAME_EMO; arrows, ✓ and ✕ stay). */
const FRAME_EMO =
  /(?![\u00A9\u00AE\u2122\u2190-\u21FF\u25A0-\u25FF\u2713\u2715])\p{Extended_Pictographic}(?:\uFE0F|\u20E3|[\u{1F3FB}-\u{1F3FF}]|\u200D\p{Extended_Pictographic})*\uFE0F?[ \u00A0]?/gu;
/** Chrome text (titles, buttons, summaries) without pictographs, as main's frame shows it. */
export const plain = (t: string): string =>
  t
    .replace(FRAME_EMO, '')
    .replace(/\u25B6\s*/g, '')
    .replace(/[ \u00A0]{2,}/g, ' ')
    .trim();

/** A text with its foreign runs. inline: a run inside prose (no 🔊 of its own). */
export function rich(P: WordPort, parts: Rich, inline = false): (TemplateResult | string)[] {
  return parts.map(p =>
    typeof p === 'string'
      ? p
      : p.course
        ? html`<noema-lang-word
            .port=${P}
            code=${p.lang}
            text=${p.run}
            .sub=${false}
            data-inline=${inline ? '1' : nothing}
          ></noema-lang-word>`
        : html`<span lang=${p.lang} dir=${p.dir}>${p.run}</span>`,
  );
}

const inl = (P: WordPort, list: readonly MdInline[]): (TemplateResult | string)[] =>
  list.flatMap(x =>
    x.t === 'text' ? rich(P, x.runs, true) : [x.t === 'b' ? html`<strong>${inl(P, x.c)}</strong>` : html`<em>${inl(P, x.c)}</em>`],
  );
const lines = (P: WordPort, ls: readonly MdLine[]): (TemplateResult | string)[] =>
  ls.flatMap((l, i) => (i ? [html`<br />`, ...inl(P, l)] : inl(P, l)));
const ex = (P: WordPort, l: MdLine): TemplateResult =>
  html`<div class="lx-md-ex"><span class="lx-md-arrow" aria-hidden="true">→</span><span>${inl(P, l)}</span></div>`;

/** A text in the Markdown subset. inline: one plain paragraph comes as a span (inside a list item, after an icon …). */
export function md(P: WordPort, m: Md, { inline = false, cls = '' }: { inline?: boolean; cls?: string } = {}): TemplateResult {
  const b = m.blocks,
    k = 'lx-md' + (cls ? ' ' + cls : '');
  const first = b[0];
  if (inline && b.length <= 1 && (!first || first.t === 'p')) return html`<span class=${k}>${first ? lines(P, first.lines) : ''}</span>`;
  return html`<div class=${k}>
    ${b.map(x =>
      x.t === 'p'
        ? html`<p>${lines(P, x.lines)}</p>`
        : x.t === 'ex'
          ? ex(P, x.inl)
          : x.t === 'ul'
            ? html`<ul class="lx-md-list">
                ${x.items.map(it => html`<li>${lines(P, it.lines)}${it.ex.map(e => ex(P, e))}</li>`)}
              </ul>`
            : html`<ol class="lx-md-list" start=${x.start !== 1 ? x.start : nothing}>
                ${x.items.map(it => html`<li>${lines(P, it.lines)}${it.ex.map(e => ex(P, e))}</li>`)}
              </ol>`,
    )}
  </div>`;
}

const REL_SIGN: Readonly<Record<string, string>> = { same: '=', similar: '≈', different: '≠', new: '✨', trap: '⚠️' };

function relChip(t: T, rel: string | null): TemplateResult | typeof nothing {
  if (!rel) return nothing;
  const sign = REL_SIGN[rel];
  return html`<span class=${'lx-rel r-' + (sign ? rel : 'other')}>${sign ? sign + ' ' + t('lang.gram.rel.' + rel) : rel}</span>`;
}
const aiBadge = (t: T, ai: boolean | undefined): TemplateResult | typeof nothing =>
  ai ? html`<span class="lx-badge reg">${t('lang.gram.aiBadge')}</span>` : nothing;

function group(P: WordPort, t: T, g: NoteGroup, go: (href: string) => void): TemplateResult {
  const n0 = g.notes[0];
  return html`<div class="lx-cgroup" data-lang=${g.for} data-kind=${g.kind}>
    <div class="lx-cg-head">
      ${g.flag ? html`<span class="lx-cg-flag" aria-hidden="true">${g.flag}</span>` : nothing}<b
        class="lx-cg-name"
        lang=${g.lang ?? nothing}
        dir="auto"
        >${g.name}</b
      >${g.sub ? html`<span class="lx-cg-sub">${g.sub}</span>` : nothing}${g.level ? html`<span class="lx-cg-lvl">${g.level}</span>` : nothing}${relChip(
        t,
        n0?.rel ?? null,
      )}${aiBadge(t, n0?.ai)}
    </div>
    ${g.notes.map(
      (n, i) =>
        html`<div class="lx-cg-note" data-for=${n.for}>
          ${i ? html`<div class="lx-cg-more">${relChip(t, n.rel)}${aiBadge(t, n.ai)}</div>` : nothing}${md(P, n.text)}
        </div>`,
    )}
    ${
      g.seeAlso
        ? html`<ul class="lx-cg-also">
            ${g.seeAlso.map(
              x =>
                html`<li>
                  ${
                    x.href
                      ? html`<button
                          class="btn ghost small"
                          type="button"
                          @click=${() => {
                            go(x.href ?? '');
                          }}
                        >
                          ${x.title}
                        </button>`
                      : html`<span class="tiny">🔗 ${x.title}</span>`
                  }${x.note ? md(P, x.note, { inline: true }) : nothing}
                </li>`,
            )}
          </ul>`
        : nothing
    }
  </div>`;
}

/** The sections of the notes of one place (none when empty). compact: inside a block or a phenomenon; cls: one more class;
    tail: an element at the end of “From your languages” (the grammar page's ✨ button), which shows that section even empty. */
export function notes(
  P: WordPort,
  ui: NotesUi,
  m: NotesModel,
  { compact = false, cls = '', tail = null }: { compact?: boolean; cls?: string; tail?: Node | null } = {},
): TemplateResult[] {
  const { t, go } = ui;
  const k0 = `lx-notesbox lx-cmp${compact ? ' compact' : ''}${cls ? ' ' + cls : ''}`;
  const box = (k: string, groups: readonly NoteGroup[], title: string, extra: Node | null = null): TemplateResult[] =>
    groups.length || extra
      ? [
          html`<section class=${`${k0} k-${k}`} data-cmp=${k}>
            <div class="lx-cmp-title">${title}</div>
            ${groups.map(g => group(P, t, g, go))}${extra ?? nothing}
          </section>`,
        ]
      : [];
  return [
    ...box('yours', m.yours, '🧭 ' + t('lang.gram.fromYours'), tail),
    ...box('learning', m.learning, '🌐 ' + t('lang.gram.amongLearning')),
    ...(m.others.length
      ? [
          html`<details class=${`${k0} k-others`} data-cmp="others">
            <summary class="lx-cmp-title">${t('lang.gram.fromOthers')}<span class="lx-cmp-n">${ui.num(m.others.length)}</span></summary>
            ${m.others.map(g => group(P, t, g, go))}
          </details>`,
        ]
      : []),
  ];
}

/**
 * A list that shows its first n items then More (the frame's calm style: lists 5, sentences 3, compare 8, field maps 24).
 * One per list, kept by the screen: `items(list, n)` gives each item its hidden flag, `button()` the quiet More under it.
 */
export class MoreList {
  #open = false;
  readonly #redraw: () => void;
  readonly #t: T;
  constructor(t: T, redraw: () => void) {
    this.#t = t;
    this.#redraw = redraw;
  }
  /** Is the i-th item of a list of `total` hidden (n shown)? */
  hidden(i: number, total: number, n: number): boolean {
    return !this.#open && total > n + 1 && i >= n;
  }
  /** The More button under a list of `total` items (n shown), or nothing. */
  button(total: number, n: number, what: 'examples' | 'items' | 'more'): TemplateResult | typeof nothing {
    if (this.#open || total <= n + 1) return nothing;
    return html`<button
      class="btn ghost small lx-fmorebtn"
      type="button"
      @click=${(e: Event) => {
        e.stopPropagation();
        this.#open = true;
        this.#redraw();
      }}
    >
      ${this.#t('lang.frame.more', { n: total - n, what })}
    </button>`;
  }
}
