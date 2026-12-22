/**
 * #/mistakes: the Mistakes gym, every exercise whose last answer was wrong: a round of them, the patterns the diagnosis
 * sees (the host's learning loop: an open hypothesis on a learnable, its mistakes in one round), the kinds of trap
 * (kmap.ts), and a round per chapter.
 */
import type { Exercise } from '../../domain/pack.ts';
import { HOME, type StudyApp } from '../app.ts';
import type { MistakePattern } from '../host.ts';
import { mistakesByCat } from '../kmap.ts';
import { F, html, nothing, show, StudyScreen, tag, type TemplateResult } from '../lit/base.ts';
import { setAccent } from '../parts.ts';

const GYM = '#/mistakes';

export function mistakesView(app: StudyApp): void {
  setAccent(document.body, null);
  app.host.frame.chrome({ sub: true, crumbs: [[app.t('home.mistakes')]], back: HOME });
  show(app, new StudyMistakes(app));
}

/** one pattern of the gym: its open mistakes (those on its learnable, and on its neighbour when it is a confusion) */
export interface PatternGroup {
  readonly pattern: MistakePattern;
  /** the learnable's goal in the chapter's map (else the exercise's question, else the id): pack text, drawn with F */
  readonly label: string;
  readonly exercises: readonly Exercise[];
}

const STRENGTH = { strong: 0, moderate: 1, weak: 2 } as const;

/** The open mistakes by pattern: the strongest first, a pattern without mistakes left out, each mistake in its first pattern only. */
export function patternGroups(app: StudyApp, list: readonly Exercise[], patterns: readonly MistakePattern[]): PatternGroup[] {
  const goal = (lr: string): string | undefined => {
    for (const c of app.course.chapters) {
      const g = c.map?.learnables?.find(l => l.id === lr)?.goal;
      if (g) return g;
    }
    return undefined;
  };
  // the diagnosis's identity of an exercise: its learnable, else the exercise itself (domain/learner/l2/evidence.ts)
  const unit = (e: Exercise): string => e.lr ?? e.id;
  const taken = new Set<string>();
  const out: PatternGroup[] = [];
  for (const p of [...patterns].sort((a, b) => STRENGTH[a.support] - STRENGTH[b.support])) {
    const on = new Set([p.learnable, ...(p.kind === 'interference' ? [p.target] : [])]);
    const xs = list.filter(e => on.has(unit(e)) && !taken.has(e.id));
    const first = xs[0];
    if (!first) continue;
    for (const e of xs) taken.add(e.id);
    // its name: the learnable's goal, else (a pattern on one exercise) its question, as the pack writes it (cut by CSS)
    const q = (first.q ?? '').trim();
    out.push({ pattern: p, label: goal(p.learnable) ?? (q || p.learnable), exercises: xs });
  }
  return out;
}

export class StudyMistakes extends StudyScreen {
  /** the open patterns (null: not read yet, or no learning loop) */
  #patterns: readonly MistakePattern[] | null = null;
  #asked = false;

  override connectedCallback(): void {
    super.connectedCallback();
    const loop = this.app.host.loop;
    if (!loop || this.#asked) return;
    this.#asked = true;
    loop
      .patterns()
      .then(ps => {
        this.#patterns = ps;
        this.redraw();
      })
      .catch(() => undefined); // the gym goes on without them
  }

  #byPattern(list: readonly Exercise[]): TemplateResult | typeof nothing {
    const app = this.app;
    const groups = this.#patterns ? patternGroups(app, list, this.#patterns) : [];
    if (!groups.length) return nothing;
    return html`<div class="gymcats gympatterns">
      <div class="lbl">${app.t('engine.gym.byPattern')}</div>
      <div class="fchips">
        ${groups.map(
          g =>
            html`<button
              class="fchip"
              type="button"
              title=${app.t(`engine.gym.kind_${g.pattern.kind}`)}
              @click=${() => {
                app.startRound(g.exercises, {
                  title: `🔁 ${app.t(`engine.gym.kind_${g.pattern.kind}`)}`,
                  count: g.exercises.length,
                  back: GYM,
                });
              }}
            >
              ${app.t(`engine.gym.kind_${g.pattern.kind}`)}: <span class="gp-l">${F(g.label)}</span> · ${app.nf(g.exercises.length)}
            </button>`,
        )}
      </div>
    </div>`;
  }

  protected page(): TemplateResult {
    const app = this.app;
    const list = app.mistakes();
    const body = list.length
      ? html`<div>
          <div class="row" style="margin:8px 0 18px">
            <button
              class="btn primary"
              type="button"
              @click=${() => {
                app.startRound(list, { title: app.t('view.mistakes'), count: 15, back: GYM });
              }}
            >
              ▶ ${app.t('engine.gym.train', { n: Math.min(15, list.length), of: list.length })}
            </button>
          </div>
          ${this.#byPattern(list)} ${mistakesByCat(app, list) ?? nothing}
          <div style="display:grid;gap:8px">
            ${app.course.chapters.map(c => {
              const mine = list.filter(e => app.course.chapterOf(e)?.id === c.id);
              if (!mine.length) return nothing;
              return html`<button
                class="node"
                type="button"
                @click=${() => {
                  app.startRound(mine, { title: `🔁 ${app.t('engine.run.chMistakes', { num: c.num })}`, count: mine.length, back: GYM });
                }}
              >
                <div class="dot">${c.emoji ?? ''}</div>
                <div class="grow"><b>${c.title}</b></div>
                <span class="pill">${app.nf(mine.length)}</span>
              </button>`;
            })}
          </div>
        </div>`
      : html`<div class="empty">
          <div class="e">✨</div>
          <p>${app.t('engine.gym.empty')}</p>
        </div>`;
    return html`<h1>${app.t('view.mistakes')}</h1>
      <p class="muted">${app.t('engine.gym.intro')}</p>
      ${body}`;
  }
}
tag('study-mistakes', StudyMistakes);
