/**
 * The glossary in the lessons (docs/GLOSSARY.md): a card (the term, an acronym's expansion and each of its parts, the summary,
 * the whole explanation, what it is confused with, its place in the ontology, where the lessons use it), the 📖 terms button at
 * the start of a lesson and of a chapter (the sheet of its terms and acronyms), and the first use of each term in a lesson's text
 * as a link to its card, whose card shows in a popover on hover or focus (a first tap on a touch screen), scrollable.
 */
import { sectionText } from '../domain/as-text.ts';
import type { Chapter, Section } from '../domain/pack.ts';
import { entriesIn, firstIn, labelOf, relationsOf, RELATIONS, type GlossaryEntry } from '../../content/domain/glossary_model.ts';
import type { StudyApp } from './app.ts';
import { F, html, nothing, render, type TemplateResult } from './lit/base.ts';
import { maskMath } from './text.ts';

/* ---------- where each card is used ---------- */
interface TermIndex {
  /** a section → the cards it uses, in the order of their first use */
  readonly bySection: ReadonlyMap<string, readonly GlossaryEntry[]>;
  /** a card → the sections that use it */
  readonly byEntry: ReadonlyMap<string, readonly string[]>;
}
const INDEX = new WeakMap<object, { readonly course: unknown; readonly index: TermIndex }>();
/** which sections use which cards (once per course and glossary) */
export function termIndex(app: StudyApp): TermIndex {
  const done = INDEX.get(app.lexicon);
  if (done?.course === app.course) return done.index;
  const bySection = new Map<string, GlossaryEntry[]>(),
    byEntry = new Map<string, string[]>();
  for (const c of app.course.chapters)
    for (const s of c.sections) {
      const text = sectionText(s, app.host.media, b => app.host.activities.asText(b));
      const es = entriesIn(app.lexicon, text);
      bySection.set(s.id, es);
      for (const e of es) byEntry.set(e.id, [...(byEntry.get(e.id) ?? []), s.id]);
    }
  const index = { bySection, byEntry };
  INDEX.set(app.lexicon, { course: app.course, index });
  return index;
}
export const sectionTerms = (app: StudyApp, sid: string): readonly GlossaryEntry[] => termIndex(app).bySection.get(sid) ?? [];
export function chapterTerms(app: StudyApp, c: Chapter): GlossaryEntry[] {
  const seen = new Set<string>(),
    out: GlossaryEntry[] = [];
  for (const s of c.sections)
    for (const e of sectionTerms(app, s.id))
      if (!seen.has(e.id)) {
        seen.add(e.id);
        out.push(e);
      }
  return out;
}

/* ---------- a card ---------- */
const KIND_IC: Readonly<Record<string, string>> = { acronym: '🔤', term: '📖', symbol: '∑' };
export const kindIcon = (e: GlossaryEntry): string => KIND_IC[e.kind] ?? '📖';
/** the five dots of a card's mastery (its long-term memory after the drills) */
export function dotsT(app: StudyApp, id: string): TemplateResult {
  const b = app.termBox(id);
  // drilled, but not held yet (the last drill needed several tries): not "never drilled"
  const tip = b === 0 && !app.termNew(id) ? app.t('engine.gl.masteryWeak') : app.t('engine.gl.mastery', { n: b });
  return html`<span class="gldots" role="img" title=${tip} aria-label=${tip}
    >${[1, 2, 3, 4, 5].map(i => html`<i class=${i <= b ? 'on' : ''}></i>`)}</span
  >`;
}
/** how a relation reads, in the interface's language: from → to (back: to ← from); an unknown kind as it is written */
export const relWords = (app: StudyApp, rel: string, back = false): string =>
  rel in RELATIONS ? app.t(`engine.onto.${back ? 'relb' : 'rel'}.${rel}`) : rel.replace(/_/g, ' ');
/** a link to another card (its popover too) */
const cardLink = (app: StudyApp, id: string, label?: string): TemplateResult => {
  const e = app.lexicon.byId.get(id);
  return e
    ? html`<a class="glink" href=${`#/glossary/${encodeURIComponent(id)}`} data-gl=${id}>${label ?? e.term}</a>`
    : html`<span class="glnode">${label ?? labelOf(app.lexicon, id)}</span>`;
};

/** A card: everything the glossary knows of a term. compact: for the popover (no "where it is used") */
export function cardT(app: StudyApp, e: GlossaryEntry, o: { readonly compact?: boolean } = {}): TemplateResult {
  const lex = app.lexicon;
  const rels = relationsOf(lex.ontology, e.id);
  const where = o.compact ? [] : (termIndex(app).byEntry.get(e.id) ?? []);
  return html`<article class="glcard" data-gl-card=${e.id}>
    <header>
      <span class="glkind">${kindIcon(e)} ${app.t(`engine.gl.kind_${e.kind}`)}</span>
      ${e.category ? html`<span class="glcat">${e.category}</span>` : nothing} ${dotsT(app, e.id)}
    </header>
    <h3 class="glterm">${e.term}${e.aliases?.length ? html` <small>(${e.aliases.join(', ')})</small>` : nothing}</h3>
    ${e.expansion ? html`<p class="glexp"><span aria-hidden="true">=</span> ${F(e.expansion)}</p>` : nothing}
    ${
      e.parts?.length
        ? html`<table class="glparts">
            <caption>
              ${app.t('engine.gl.parts', { term: e.term })}
            </caption>
            <tbody>
              ${e.parts.map(
                p =>
                  html`<tr>
                    <th scope="row">${p.part}</th>
                    <td>${p.ref ? cardLink(app, p.ref, p.stands) : html`<b>${p.stands}</b>`}</td>
                    <td>${p.what ? F(p.what) : p.ref ? F(lex.byId.get(p.ref)?.short ?? '') : nothing}</td>
                  </tr>`,
              )}
            </tbody>
          </table>`
        : nothing
    }
    ${e.short ? html`<p class="glshort">${F(e.short)}</p>` : nothing}
    ${e.explain && e.explain !== e.short ? html`<div class="glexplain">${F(e.explain)}</div>` : nothing}
    ${e.mnemonic ? html`<p class="glmnem">🧠 ${F(e.mnemonic)}</p>` : nothing}
    ${
      e.confusedWith?.length
        ? html`<div class="glconf">
            <b>⚠️ ${app.t('engine.gl.confused')}</b>
            <ul>
              ${e.confusedWith.map(c => html`<li>${cardLink(app, c.id)} — ${F(c.why)}</li>`)}
            </ul>
          </div>`
        : nothing
    }
    ${
      rels.length
        ? html`<div class="glrels">
            <b>🕸️ ${app.t('engine.gl.inField')}</b>
            <ul>
              ${rels.map(
                r =>
                  html`<li>
                    <span class="glrel">${relWords(app, r.rel, !r.out)}</span>
                    ${cardLink(app, r.other)}
                  </li>`,
              )}
            </ul>
          </div>`
        : nothing
    }
    ${
      e.related?.length
        ? html`<p class="glsee">${app.t('engine.gl.see')} ${e.related.map((id, i) => html`${i ? ', ' : ''}${cardLink(app, id)}`)}</p>`
        : nothing
    }
    ${
      where.length
        ? html`<p class="glwhere">
            📍 ${app.t('engine.gl.usedIn')}
            ${where.slice(0, 12).map((sid, i) => {
              const s = app.course.section(sid);
              return html`${i ? ' · ' : ''}<a href=${`#/s/${sid}`}>${s?.title ?? sid}</a>`;
            })}
          </p>`
        : nothing
    }
    ${
      !o.compact && e.refs?.length
        ? html`<p class="glrefs tiny">
            📚 ${app.t('engine.gl.refs')}
            ${e.refs.map(
              (r, i) =>
                html`${i ? ' · ' : ''}${
                  r.url && /^https?:\/\//.test(r.url)
                    ? html`<a href=${r.url} target="_blank" rel="noopener noreferrer">${r.title}</a>`
                    : r.title
                }`,
            )}
          </p>`
        : nothing
    }
    ${e.derived ? html`<p class="tiny glderived">${app.t('engine.gl.derivedCard')}</p>` : nothing}
  </article>`;
}

/* ---------- the popover of a link ---------- */
let pop: HTMLElement | null = null;
let popFor: HTMLElement | null = null;
let hideTimer = 0,
  showTimer = 0;
/** the term whose focus comes back from the popover (Escape): it does not open the popover again */
let quiet: HTMLElement | null = null;
/** Escape, from the popover or from its term: closed, the focus back on the term */
function escapePop(): void {
  const back = popFor;
  hidePop();
  if (back) {
    quiet = back;
    back.focus();
    quiet = null;
  }
}
function hidePop(): void {
  clearTimeout(showTimer);
  if (pop) pop.hidden = true;
  popFor?.setAttribute('aria-expanded', 'false');
  popFor = null;
}
const laterHide = (): void => {
  clearTimeout(hideTimer);
  hideTimer = window.setTimeout(hidePop, 280);
};
function place(p: HTMLElement, at: HTMLElement): void {
  const r = at.getBoundingClientRect();
  const w = Math.min(420, innerWidth - 16);
  p.style.width = `${String(w)}px`;
  p.style.left = `${String(Math.max(8, Math.min(r.left, innerWidth - w - 8)))}px`;
  const below = innerHeight - r.bottom,
    above = r.top;
  const maxH = Math.max(160, Math.min(460, Math.max(below, above) - 20));
  p.style.maxHeight = `${String(maxH)}px`;
  if (below >= Math.min(maxH, 260) || below >= above) {
    p.style.top = `${String(r.bottom + 6)}px`;
    p.style.bottom = '';
  } else {
    p.style.top = '';
    p.style.bottom = `${String(innerHeight - r.top + 6)}px`;
  }
}
/** shows a card's popover at a link */
export function showPop(app: StudyApp, link: HTMLElement, id: string): void {
  const e = app.lexicon.byId.get(id);
  if (!e) return;
  clearTimeout(hideTimer);
  if (!pop) {
    pop = document.createElement('div');
    pop.className = 'glpop';
    pop.setAttribute('role', 'dialog');
    pop.tabIndex = -1;
    pop.addEventListener('mouseenter', () => {
      clearTimeout(hideTimer);
    });
    pop.addEventListener('mouseleave', laterHide);
    pop.addEventListener('keydown', ev => {
      if (ev.key === 'Escape') escapePop();
    });
    // the page scrolled: the popover would float away from its term (scrolling the card itself keeps it)
    document.addEventListener(
      'scroll',
      ev => {
        if (!(ev.target instanceof Node && pop?.contains(ev.target))) hidePop();
      },
      { passive: true, capture: true },
    );
    addEventListener('hashchange', hidePop);
    document.body.append(pop);
  }
  pop.setAttribute('aria-label', e.term);
  if (pop.dataset['gl'] !== id) {
    pop.dataset['gl'] = id;
    render(
      html`${cardT(app, e, { compact: true })}
        <div class="glpopfoot">
          <a class="btn small" href=${`#/glossary/${encodeURIComponent(id)}`}>📖 ${app.t('engine.gl.openCard')}</a>
          <button
            class="btn small ghost"
            type="button"
            @click=${() => {
              app.termPicks.clear();
              app.termPicks.add(id);
              hidePop();
              app.go('#/termdrill');
            }}
          >
            🎯 ${app.t('engine.gl.drillThis')}
          </button>
        </div>`,
      pop,
    );
    pop.scrollTop = 0;
  }
  popFor?.setAttribute('aria-expanded', 'false');
  popFor = link;
  link.setAttribute('aria-expanded', 'true');
  pop.hidden = false;
  place(pop, link);
}
/** a link's popover: on hover (after a moment) and focus; a first tap on a touch screen shows it instead of leaving the page */
export function wirePop(app: StudyApp, root: HTMLElement): void {
  if (root.dataset['glWired']) return;
  root.dataset['glWired'] = '1';
  const linkOf = (t: EventTarget | null): HTMLElement | null =>
    t instanceof Element ? (t.closest<HTMLElement>('a.glink[data-gl]') ?? null) : null;
  root.addEventListener('mouseover', ev => {
    const a = linkOf(ev.target);
    if (!a) return;
    clearTimeout(showTimer);
    clearTimeout(hideTimer);
    showTimer = window.setTimeout(() => {
      showPop(app, a, a.dataset['gl'] ?? '');
    }, 220);
  });
  root.addEventListener('mouseout', ev => {
    const a = linkOf(ev.target);
    if (!a || (ev.relatedTarget instanceof Node && a.contains(ev.relatedTarget))) return;
    clearTimeout(showTimer);
    laterHide();
  });
  root.addEventListener('focusin', ev => {
    const a = linkOf(ev.target);
    if (a && a !== quiet) showPop(app, a, a.dataset['gl'] ?? '');
  });
  root.addEventListener('keydown', ev => {
    const a = linkOf(ev.target);
    if (a && ev.key === 'Escape' && popFor === a && pop && !pop.hidden) {
      ev.preventDefault();
      escapePop();
    }
  });
  root.addEventListener('focusout', ev => {
    if (linkOf(ev.target) && !(ev.relatedTarget instanceof Node && pop?.contains(ev.relatedTarget))) laterHide();
  });
  let touch = false;
  /** was this link's popover open when the finger came down? (the tap's focus opens it before the click comes) */
  let wasOpen = false;
  root.addEventListener('pointerdown', ev => {
    touch = ev.pointerType === 'touch' || ev.pointerType === 'pen';
    const a = linkOf(ev.target);
    wasOpen = !!a && popFor === a && !!pop && !pop.hidden;
  });
  root.addEventListener('click', ev => {
    const a = linkOf(ev.target);
    if (!a || !touch) return;
    if (!wasOpen) {
      ev.preventDefault();
      showPop(app, a, a.dataset['gl'] ?? '');
    }
  });
}

/* ---------- the first use of each term in a lesson, a link to its card ---------- */
const SKIP_TAGS = new Set(['A', 'BUTTON', 'CODE', 'PRE', 'KBD', 'SCRIPT', 'STYLE', 'SVG', 'TEXTAREA', 'INPUT', 'SELECT', 'H1']);
const LINKABLE = new Set(['p', 'list', 'callout', 'compare', 'flow', 'reveal', 'ask', 'terms', 'table']);
/** Links, in the blocks given, the first use of each card of the lesson that is not linked yet (linked: the cards already
    linked on this page, kept across calls as more of the lesson is shown). */
export function linkFirstUses(app: StudyApp, blocks: readonly HTMLElement[], cards: readonly GlossaryEntry[], linked: Set<string>): void {
  if (!cards.length) return;
  for (const blk of blocks) {
    if (blk.dataset['gld']) continue;
    blk.dataset['gld'] = '1';
    const t = /\bb-(\w+)\b/.exec(blk.className)?.[1] ?? '';
    if (!LINKABLE.has(t)) continue;
    const walker = document.createTreeWalker(blk, NodeFilter.SHOW_TEXT, {
      acceptNode: n => {
        for (let p = n.parentElement; p && p !== blk; p = p.parentElement)
          if (SKIP_TAGS.has(p.tagName.toUpperCase()) || p.classList.contains('katex') || p.classList.contains('newtag'))
            return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      },
    });
    const nodes: Text[] = [];
    for (let n = walker.nextNode(); n; n = walker.nextNode()) nodes.push(n as Text);
    for (const node of nodes) {
      let cur: Text = node;
      for (;;) {
        // a formula KaTeX has not drawn yet is still TeX here: a link inside it would cut it in two (the learner saw the TeX)
        const text: string = maskMath(cur.data);
        let best: { e: GlossaryEntry; at: readonly [number, number] } | null = null;
        for (const e of cards) {
          if (linked.has(e.id)) continue;
          const at = firstIn(e, text);
          if (at && (!best || at[0] < best.at[0] || (at[0] === best.at[0] && at[1] > best.at[1]))) best = { e, at };
        }
        if (!best) break;
        linked.add(best.e.id);
        // every other card found at the same place is linked by this one too (an alias of two cards)
        const mid = cur.splitText(best.at[0]);
        const rest = mid.splitText(best.at[1] - best.at[0]);
        const a = document.createElement('a');
        a.className = 'glink first';
        a.href = `#/glossary/${encodeURIComponent(best.e.id)}`;
        a.dataset['gl'] = best.e.id;
        a.setAttribute('aria-haspopup', 'dialog');
        a.setAttribute('aria-expanded', 'false');
        mid.replaceWith(a);
        a.append(mid);
        cur = rest;
      }
    }
  }
}

/* ---------- 📖 the terms of a lesson or a chapter ---------- */
/** the 📖 button at the start of a lesson or a chapter: the sheet of its terms and acronyms (null: none) */
export function termsButtonT(app: StudyApp, cards: readonly GlossaryEntry[], title: string): TemplateResult | typeof nothing {
  if (!cards.length) return nothing;
  const acr = cards.filter(e => e.kind === 'acronym').length;
  return html`<button
    class="btn small glbtn"
    type="button"
    aria-haspopup="dialog"
    @click=${() => {
      termsSheet(app, cards, title);
    }}
  >
    📖
    ${
      acr === 0
        ? app.t('engine.gl.termsOnly', { n: cards.length })
        : acr === cards.length
          ? app.t('engine.gl.acronymsOnly', { a: acr })
          : app.t('engine.gl.termsButton', { n: cards.length - acr, a: acr })
    }
  </button>`;
}
/** the sheet: the acronyms first (each expanded), then the terms; every one opens its card; a drill of all of them */
export function termsSheet(app: StudyApp, cards: readonly GlossaryEntry[], title: string): void {
  app.host.frame.sheet(app.t('engine.gl.termsOf', { title }), (body, close) => {
    body.classList.add('glsheet');
    const group = (kind: 'acronym' | 'other'): readonly GlossaryEntry[] =>
      cards.filter(e => (kind === 'acronym' ? e.kind === 'acronym' : e.kind !== 'acronym'));
    const list = (es: readonly GlossaryEntry[]): TemplateResult =>
      html`${es.map(
        e =>
          html`<details class="glrow">
            <summary>
              <b>${e.term}</b>
              <span class="glsum">${e.kind === 'acronym' && e.expansion ? e.expansion : e.short}</span>
            </summary>
            ${cardT(app, e)}
          </details>`,
      )}`;
    render(
      html`<p class="tiny">${app.t('engine.gl.sheetIntro')}</p>
        ${
          group('acronym').length
            ? html`<h4>🔤 ${app.t('engine.gl.acronyms')}</h4>
                ${list(group('acronym'))}`
            : nothing
        }
        ${
          group('other').length
            ? html`<h4>📖 ${app.t('engine.gl.terms')}</h4>
                ${list(group('other'))}`
            : nothing
        }
        <div class="row" style="margin-top:14px">
          <button
            class="btn primary"
            type="button"
            @click=${() => {
              app.termPicks.clear();
              for (const e of cards) app.termPicks.add(e.id);
              close();
              app.go('#/termdrill');
            }}
          >
            🎯 ${app.t('engine.gl.drillThese', { n: cards.length })}
          </button>
          <a
            class="btn ghost"
            href="#/glossary"
            @click=${() => {
              close();
            }}
            >📖 ${app.t('engine.gl.whole')}</a
          >
        </div>`,
      body,
    );
    wirePop(app, body);
  });
}

/** the lesson's 📖 and its links: after the section reader drew blocks (more may come as the learner reads on) */
export function decorateSection(app: StudyApp, s: Section, body: HTMLElement, linked: Set<string>): void {
  const cards = sectionTerms(app, s.id);
  linkFirstUses(app, [...body.querySelectorAll<HTMLElement>(':scope > .blk')], cards, linked);
  wirePop(app, body);
}
