/**
 * #/ontology[/<node>][?view=outline|graph|relations|chapters]: the map of the subject's field (pack.ontology, docs/GLOSSARY.md)
 * in four views — an outline (the tree of kinds, parts, examples and members, the other relations beside each node), a graph
 * (every card and broader idea as a node, every relation an arrow; drag to move, wheel or buttons to zoom, a node shows its
 * card; with a node: its neighbourhood), the relations as sentences, and the cards of each chapter. Every term opens its card
 * in a popover, as in the lessons.
 */
import { labelOf, ontologyNodes, RELATIONS, TREE_RELS, type OntologyRelation } from '../../../content/domain/glossary_model.ts';
import { layoutGraph, neighbourhood, type LayoutNode } from '../../domain/ontology-layout.ts';
import { HOME, type StudyApp } from '../app.ts';
import { cardT, termIndex, wirePop } from '../glossary.ts';
import { html, nothing, show, StudyScreen, svg, tag, type TemplateResult } from '../lit/base.ts';
import { setAccent } from '../parts.ts';

type View = 'outline' | 'graph' | 'relations' | 'chapters';
const VIEWS: readonly View[] = ['outline', 'graph', 'relations', 'chapters'];

export function ontologyView(app: StudyApp, id?: string, view?: string): void {
  setAccent(document.body, null);
  app.tutor.setContext(null);
  app.host.frame.chrome({ sub: true, crumbs: [[app.t('engine.onto.title')]], back: HOME });
  const v: View = VIEWS.includes(view as View) ? (view as View) : id ? 'graph' : 'outline';
  const page = show(app, new StudyOntology(app, v, id ?? null));
  wirePop(app, page);
}

/** a node's name: a link to its card (with its popover) when it is a card */
const nodeT = (app: StudyApp, id: string): TemplateResult =>
  app.lexicon.byId.has(id)
    ? html`<a class="glink" href=${`#/glossary/${encodeURIComponent(id)}`} data-gl=${id}>${labelOf(app.lexicon, id)}</a>`
    : html`<span class="glnode">${labelOf(app.lexicon, id)}</span>`;
const relWords = (r: OntologyRelation): string => RELATIONS[r.rel]?.fwd ?? r.rel.replace(/_/g, ' ');

export class StudyOntology extends StudyScreen {
  #view: View;
  #focus: string | null;
  #selected: string | null;
  #q = '';
  /** the outline's branches the learner folded or unfolded (the first two levels start open) */
  readonly #flipped = new Set<string>();
  #zoom = 1;
  #pan: [number, number] = [0, 0];
  /** the drag that moves the graph: kept across redraws (each move redraws) until the pointer is up */
  #drag: { x: number; y: number; px: number; py: number } | null = null;
  #pos: Map<string, LayoutNode> | null = null;
  #posKey = '';
  constructor(app: StudyApp, view: View, focus: string | null) {
    super(app);
    this.#view = view;
    this.#focus = focus;
    this.#selected = focus;
  }

  protected page(): TemplateResult {
    const app = this.app;
    const names: Record<View, string> = {
      outline: `🌳 ${app.t('engine.onto.outline')}`,
      graph: `🕸️ ${app.t('engine.onto.graph')}`,
      relations: `↔️ ${app.t('engine.onto.relations')}`,
      chapters: `📚 ${app.t('engine.onto.chapters')}`,
    };
    return html`<h1>🕸️ ${app.t('engine.onto.title')}</h1>
      <p class="muted">${app.t('engine.onto.intro')}</p>
      ${app.lexicon.derived ? html`<p class="tiny glderived">${app.t('engine.onto.derived')}</p>` : nothing}
      <div class="row gltools">
        <div class="ns-seg small" role="radiogroup" aria-label=${app.t('engine.onto.views')}>
          ${VIEWS.map(
            v =>
              html`<button
                type="button"
                role="radio"
                class=${this.#view === v ? 'on' : ''}
                aria-checked=${String(this.#view === v)}
                @click=${() => {
                  this.#view = v;
                  this.redraw();
                }}
              >
                ${names[v]}
              </button>`,
          )}
        </div>
        <input
          class="glsearch"
          type="search"
          .value=${this.#q}
          placeholder=${app.t('engine.gl.search')}
          aria-label=${app.t('engine.gl.search')}
          @input=${(ev: Event) => {
            this.#q = (ev.target as HTMLInputElement).value;
            this.redraw();
          }}
        />
      </div>
      <div class="onto onto-${this.#view}">
        ${
          this.#view === 'outline'
            ? this.#outline()
            : this.#view === 'graph'
              ? this.#graph()
              : this.#view === 'relations'
                ? this.#relations()
                : this.#chapters()
        }
      </div>`;
  }

  #match(id: string): boolean {
    const q = this.#q.trim().toLowerCase();
    if (!q) return true;
    const e = this.app.lexicon.byId.get(id);
    return [labelOf(this.app.lexicon, id), e?.expansion ?? '', ...(e?.aliases ?? [])].join(' ').toLowerCase().includes(q);
  }

  /* ---------- the outline: the tree of kinds, parts, examples and members ---------- */
  #outline(): TemplateResult {
    const app = this.app,
      lex = app.lexicon;
    const nodes = ontologyNodes(lex);
    const tree = lex.ontology.relations.filter(r => TREE_RELS.has(r.rel));
    const parentOf = new Set(tree.map(r => r.from));
    const kids = (id: string): OntologyRelation[] => tree.filter(r => r.to === id);
    const others = (id: string): OntologyRelation[] => lex.ontology.relations.filter(r => !TREE_RELS.has(r.rel) && r.from === id);
    const roots = nodes
      .map(n => n.id)
      .filter(id => !parentOf.has(id) && (kids(id).length || lex.ontology.root === id))
      .sort((a, b) => (a === lex.ontology.root ? -1 : b === lex.ontology.root ? 1 : kids(b).length - kids(a).length));
    const loose = nodes.map(n => n.id).filter(id => !parentOf.has(id) && !roots.includes(id));
    const q = this.#q.trim();
    const shown = (id: string, seen: Set<string>): boolean =>
      !q || this.#match(id) || kids(id).some(r => !seen.has(r.from) && shown(r.from, new Set([...seen, id])));
    const item = (id: string, seen: Set<string>, depth: number): TemplateResult | typeof nothing => {
      if (!shown(id, seen)) return nothing;
      const ks = kids(id).filter(r => !seen.has(r.from));
      const groups = [...new Set(ks.map(r => r.rel))];
      const next = new Set([...seen, id]);
      const label = html`${nodeT(app, id)}
      ${others(id).map(r => html`<span class="ontochip"><i>${relWords(r)}</i> ${nodeT(app, r.to)}</span>`)}`;
      if (!ks.length) return html`<li>${label}</li>`;
      // a toggle beside the label, not a <details>: the label holds links (a link inside a summary is a control in a control)
      const open = !!q || depth < 2 !== this.#flipped.has(id);
      return html`<li>
        <div class="ontohead">
          <button
            class="ontotog"
            type="button"
            aria-expanded=${open ? 'true' : 'false'}
            aria-label=${labelOf(lex, id)}
            @click=${() => {
              if (!this.#flipped.delete(id)) this.#flipped.add(id);
              this.redraw();
            }}
          >
            ${open ? '▾' : '▸'}
          </button>
          ${label} <small class="tiny">(${ks.length})</small>
        </div>
        ${
          open
            ? groups.map(
                g =>
                  html`<div class="ontogrp">
                    <span class="tiny">${RELATIONS[g]?.back ?? g}</span>
                    <ul>
                      ${ks.filter(r => r.rel === g).map(r => item(r.from, next, depth + 1))}
                    </ul>
                  </div>`,
              )
            : nothing
        }
      </li>`;
    };
    return html`<ul class="ontotree">
        ${roots.map(id => item(id, new Set(), 0))}
      </ul>
      ${
        loose.filter(id => this.#match(id)).length
          ? html`<h3>${app.t('engine.onto.otherNodes')}</h3>
              <ul class="ontotree">
                ${loose.filter(id => this.#match(id)).map(id => item(id, new Set(), 0))}
              </ul>`
          : nothing
      }`;
  }

  /* ---------- the graph ---------- */
  #graph(): TemplateResult {
    const app = this.app,
      lex = app.lexicon;
    const all = ontologyNodes(lex);
    const edges = lex.ontology.relations.map(r => [r.from, r.to] as const);
    const keep = this.#focus ? neighbourhood(this.#focus, edges, 2) : null;
    const nodes = keep ? all.filter(n => keep.has(n.id)) : all;
    const ids = nodes.map(n => n.id);
    const key = ids.join('|');
    if (!this.#pos || this.#posKey !== key) {
      let seed = 7;
      const rnd = (): number => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
      this.#pos = layoutGraph(
        ids,
        edges.filter(([a, b]) => ids.includes(a) && ids.includes(b)),
        { rnd, ...(this.#focus ? { root: this.#focus } : lex.ontology.root ? { root: lex.ontology.root } : {}) },
      );
      this.#posKey = key;
      // a phone: the whole map would draw its words a few pixels high; start closer (＋/－/⤢ and dragging move around)
      this.#zoom = window.matchMedia('(max-width: 640px)').matches && ids.length > 6 ? 2 : 1;
      this.#pan = [0, 0];
    }
    const pos = this.#pos;
    const xs = [...pos.values()].map(p => p.x),
      ys = [...pos.values()].map(p => p.y);
    const pad = 60;
    const minX = Math.min(...xs, 0) - pad,
      minY = Math.min(...ys, 0) - pad,
      w = Math.max(...xs, 0) - minX + pad,
      h = Math.max(...ys, 0) - minY + pad;
    const vw = w / this.#zoom,
      vh = h / this.#zoom;
    const vx = minX + (w - vw) / 2 - this.#pan[0],
      vy = minY + (h - vh) / 2 - this.#pan[1];
    const sel = this.#selected;
    const near = sel ? neighbourhood(sel, edges, 1) : null;
    const rels = lex.ontology.relations.filter(r => pos.has(r.from) && pos.has(r.to));
    const kindOf = (id: string): string => {
      const e = lex.byId.get(id);
      return e ? (e.domain ? 'domain' : e.kind) : 'domain';
    };
    const svgEl = (ev: Event): SVGSVGElement | null => (ev.currentTarget instanceof SVGSVGElement ? ev.currentTarget : null);
    const unit = (ev: Event): number => {
      const s = svgEl(ev);
      return s ? vw / Math.max(1, s.getBoundingClientRect().width) : 1;
    };
    const zoom = (f: number): void => {
      this.#zoom = Math.max(0.3, Math.min(6, this.#zoom * f));
      this.redraw();
    };
    const selCard = sel ? lex.byId.get(sel) : undefined;
    return html`<div class="row ontobar">
        <button
          class="btn small ghost"
          type="button"
          aria-label=${app.t('engine.onto.zoomIn')}
          @click=${() => {
            zoom(1.3);
          }}
        >
          ＋
        </button>
        <button
          class="btn small ghost"
          type="button"
          aria-label=${app.t('engine.onto.zoomOut')}
          @click=${() => {
            zoom(1 / 1.3);
          }}
        >
          －
        </button>
        <button
          class="btn small ghost"
          type="button"
          @click=${() => {
            this.#zoom = 1;
            this.#pan = [0, 0];
            this.redraw();
          }}
        >
          ⤢ ${app.t('engine.onto.fit')}
        </button>
        ${
          this.#focus
            ? html`<span class="tiny">${app.t('engine.onto.around', { term: labelOf(lex, this.#focus) })}</span>
                <button
                  class="btn small ghost"
                  type="button"
                  @click=${() => {
                    this.#focus = null;
                    this.redraw();
                  }}
                >
                  ${app.t('engine.onto.showAll')}
                </button>`
            : sel
              ? html`<button
                  class="btn small ghost"
                  type="button"
                  @click=${() => {
                    this.#focus = sel;
                    this.redraw();
                  }}
                >
                  🔍 ${app.t('engine.onto.focus', { term: labelOf(lex, sel) })}
                </button>`
              : nothing
        }
        <span class="ontolegend tiny">
          <i class="k-acronym"></i>${app.t('engine.gl.kind_acronym')} <i class="k-term"></i>${app.t('engine.gl.kind_term')}
          <i class="k-symbol"></i>${app.t('engine.gl.kind_symbol')} <i class="k-domain"></i>${app.t('engine.onto.field')}
        </span>
      </div>
      <svg
        class="ontograph"
        viewBox="${vx} ${vy} ${vw} ${vh}"
        role="group"
        aria-label=${app.t('engine.onto.graphLabel', { n: nodes.length, r: rels.length })}
        @pointerdown=${(ev: PointerEvent) => {
          if (ev.target instanceof Element && ev.target.closest('g.onode')) return;
          this.#drag = { x: ev.clientX, y: ev.clientY, px: this.#pan[0], py: this.#pan[1] };
          svgEl(ev)?.setPointerCapture(ev.pointerId);
        }}
        @pointermove=${(ev: PointerEvent) => {
          const drag = this.#drag;
          if (!drag) return;
          const u = unit(ev);
          this.#pan = [drag.px + (ev.clientX - drag.x) * u, drag.py + (ev.clientY - drag.y) * u];
          this.redraw();
        }}
        @pointerup=${() => {
          this.#drag = null;
        }}
        @pointercancel=${() => {
          this.#drag = null;
        }}
        @wheel=${(ev: WheelEvent) => {
          ev.preventDefault();
          zoom(ev.deltaY < 0 ? 1.15 : 1 / 1.15);
        }}
      >
        <defs>
          <marker id="onto-arrow" viewBox="0 0 10 10" refX="16" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0,0 L10,5 L0,10 z"></path>
          </marker>
        </defs>
        ${rels.map(r => {
          const a = pos.get(r.from) as LayoutNode,
            b = pos.get(r.to) as LayoutNode;
          const on = !near || (near.has(r.from) && near.has(r.to) && (r.from === sel || r.to === sel));
          return svg`<g class="oedge${TREE_RELS.has(r.rel) ? ' tree' : ''}${on ? '' : ' dim'}">
            <line x1=${a.x} y1=${a.y} x2=${b.x} y2=${b.y} marker-end="url(#onto-arrow)"><title>${labelOf(lex, r.from)} ${relWords(r)} ${labelOf(lex, r.to)}</title></line>
            ${sel && on ? svg`<text x=${(a.x + b.x) / 2} y=${(a.y + b.y) / 2 - 3} class="orel">${relWords(r)}</text>` : nothing}
          </g>`;
        })}
        ${nodes.map(n => {
          const p = pos.get(n.id) as LayoutNode;
          const dim = (near && !near.has(n.id)) || !this.#match(n.id);
          return svg`<g class="onode k-${kindOf(n.id)}${n.id === sel ? ' sel' : ''}${dim ? ' dim' : ''}${n.id === lex.ontology.root ? ' root' : ''}"
            transform="translate(${p.x} ${p.y})" tabindex="0" role="button" aria-label=${n.label}
            @click=${() => {
              this.#selected = this.#selected === n.id ? null : n.id;
              this.redraw();
            }}
            @keydown=${(ev: KeyboardEvent) => {
              if (ev.key === 'Enter' || ev.key === ' ') {
                ev.preventDefault();
                this.#selected = this.#selected === n.id ? null : n.id;
                this.redraw();
              }
            }}>
            <circle r=${n.id === lex.ontology.root ? 11 : 7}></circle>
            <text y="-11">${n.label}</text>
          </g>`;
        })}
      </svg>
      ${
        sel
          ? html`<div class="ontosel">${selCard ? cardT(app, selCard) : html`<h3>${labelOf(lex, sel)}</h3>`}</div>`
          : html`<p class="tiny">${app.t('engine.onto.graphHelp')}</p>`
      }`;
  }

  /* ---------- the relations as sentences ---------- */
  #relations(): TemplateResult {
    const app = this.app,
      lex = app.lexicon;
    const rels = lex.ontology.relations.filter(r => this.#match(r.from) || this.#match(r.to));
    const kinds = [...new Set(rels.map(r => r.rel))];
    return html`${kinds.map(
      k =>
        html`<h3 class="glsec">${RELATIONS[k]?.fwd ?? k} <small>${app.nf(rels.filter(r => r.rel === k).length)}</small></h3>
          <table class="ontorels">
            <tbody>
              ${rels
                .filter(r => r.rel === k)
                .map(
                  r =>
                    html`<tr>
                      <td>${nodeT(app, r.from)}</td>
                      <td class="glrel">${relWords(r)}</td>
                      <td>${nodeT(app, r.to)}</td>
                      ${r.note ? html`<td class="tiny">${r.note}</td>` : nothing}
                    </tr>`,
                )}
            </tbody>
          </table>`,
    )}`;
  }

  /* ---------- the cards of each chapter ---------- */
  #chapters(): TemplateResult {
    const app = this.app,
      lex = app.lexicon,
      idx = termIndex(app);
    return html`${app.course.chapters.map(c => {
      const secs = new Set(c.sections.map(s => s.id));
      const mine = lex.entries.filter(e => (idx.byEntry.get(e.id) ?? []).some(s => secs.has(s)) && this.#match(e.id));
      if (!mine.length) return nothing;
      const ids = new Set(mine.map(e => e.id));
      const inner = lex.ontology.relations.filter(r => ids.has(r.from) && ids.has(r.to));
      return html`<section class="ontoch">
        <h3>${c.emoji ?? ''} ${c.num}. ${c.title}</h3>
        <div class="ontochips">
          ${mine.filter(e => e.kind === 'acronym').map(e => html`<span class="ontochip acr">${nodeT(app, e.id)}</span>`)}
          ${mine.filter(e => e.kind !== 'acronym').map(e => html`<span class="ontochip">${nodeT(app, e.id)}</span>`)}
        </div>
        ${
          inner.length
            ? html`<ul class="tiny">
                ${inner.map(r => html`<li>${nodeT(app, r.from)} <span class="glrel">${relWords(r)}</span> ${nodeT(app, r.to)}</li>`)}
              </ul>`
            : nothing
        }
      </section>`;
    })}`;
  }
}
tag('study-ontology', StudyOntology);
