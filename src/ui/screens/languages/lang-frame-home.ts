/**
 * The home of a combined course (#/lang/<course>, docs/LANGUAGES.md §8 *Style inside the frame*): the course's title, the
 * questions it still has (D21 which languages, D19 your native language), ONE big card — today's session, or the next
 * lesson while nothing is due — the next lessons, and the map: the steps near you with each language's state as a sign,
 * the far part one tap away. What only the combined course has waits in the frame's ⋮ (each a sheet): today's languages,
 * the languages to study, a language a package added, across your languages, the drills, what the signs mean.
 *
 *   <noema-lang-frame-home .port=${homePort} .course=${coursePort} .words=${wordsPort}></noema-lang-frame-home>
 */
import { html, nothing, render, type TemplateResult } from 'lit';
import type { ViewAct } from '../../../ports/lang-screens/views.ts';
import type { FrameHomeLink, FrameHomeModel, HomePort } from '../../../ports/lang-screens/home.ts';
import type { WordsPort } from '../../../ports/lang-screens/words.ts';
import { NoemaScreen } from '../screen.ts';
import type { CoursePort } from './course-port.ts';

/** A row of the frame's lists (.ns-list › .ns-item): its icon, its words, a pill or the chevron. */
interface Row {
  readonly label: string;
  readonly sub?: string;
  readonly ico: TemplateResult;
  readonly badge?: string;
  readonly node?: string;
  /** what the row does, for the tests and the page's own scripts (remove-<language> …) */
  readonly act?: string;
  run(): void;
}

export class NoemaLangFrameHome extends NoemaScreen {
  static override properties = {
    port: { attribute: false },
    course: { attribute: false },
    words: { attribute: false },
    wholeMap: { state: true },
  };
  declare port: HomePort | null;
  declare course: CoursePort | null;
  declare words: WordsPort | null;
  declare wholeMap: boolean;
  #m: FrameHomeModel | null = null;

  constructor() {
    super();
    this.port = null;
    this.course = null;
    this.words = null;
    this.wholeMap = false;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.classList.add('lx-fhome');
  }

  override willUpdate(ch: Map<string, unknown>): void {
    if (ch.has('port')) this.#m = this.port?.home() ?? null;
  }

  protected override firstUpdated(): void {
    const P = this.port,
      m = this.#m;
    if (!P || !m) return;
    const box = this.querySelector<HTMLElement>(':scope > .lx-study-ask');
    if (box && m.study) P.studyChooser(box, m.study.none);
    P.remember();
    if (!m.card) return;
    this.course?.menu(this.#acts(P, m));
  }

  #ico(key: string): TemplateResult {
    return html`<span class="ns-ico">${this.port?.icon(key) ?? nothing}</span>`;
  }

  #list(rows: readonly Row[], close: (() => void) | null = null): TemplateResult {
    return html`<div class="ns-list lx-flist">
      ${rows.map(
        r =>
          html`<button
            class="ns-item"
            data-node=${r.node ?? nothing}
            data-act=${r.act ?? nothing}
            @click=${() => {
              close?.();
              r.run();
            }}
          >
            ${r.ico}<span class="t"><b>${r.label}</b>${r.sub ? html`<small>${r.sub}</small>` : nothing}</span
            >${r.badge ? html`<span class="ns-pill">${r.badge}</span>` : html`<span class="ns-chev" aria-hidden="true">›</span>`}
          </button>`,
      )}
    </div>`;
  }

  /** A sheet of the frame with a list of rows. */
  #sheet(title: string, rows: () => readonly Row[], head: TemplateResult | typeof nothing = nothing): void {
    this.port?.sheet(title, (body, close) => {
      const draw = (): void => {
        render(html`${head}${this.#list(rows(), close)}`, body);
      };
      draw();
    });
  }

  #links(links: readonly FrameHomeLink[]): Row[] {
    return links.map(l => ({
      label: l.label,
      ico: this.#ico(l.icon),
      run: () => {
        this.course?.go(l.href);
      },
    }));
  }

  /** Today's languages, as switches in a sheet: each tap redraws the page and the sheet. */
  #todaySheet(P: HomePort): void {
    P.sheet(this.t('lang.frame.todaysLangs'), body => {
      const draw = (): void => {
        const today = P.today() ?? [];
        render(
          html`<p class="ns-muted">${this.t('lang.frame.todaysLangsSub')}</p>
            ${this.#list(
              today.map(x => ({
                label: x.label,
                ico: html`<span class="ns-ico emo">${x.flag}</span>`,
                ...(x.on ? { badge: '✓' } : {}),
                run: () => {
                  P.toggleToday(x.code);
                  draw();
                },
              })),
            )}`,
          body,
        );
      };
      draw();
    });
  }

  /** The actions for the frame's ⋮, in its order. */
  #acts(P: HomePort, m: FrameHomeModel): ViewAct[] {
    const acts: ViewAct[] = [];
    if (m.today)
      acts.push({
        label: this.t('lang.frame.todaysLangs'),
        sub: m.today
          .filter(x => x.on)
          .map(x => x.label)
          .join(' · '),
        icon: 'sun',
        run: () => {
          this.#todaySheet(P);
        },
      });
    acts.push({
      label: this.t('lang.study.menu'),
      sub: m.langNames.join(' · '),
      icon: 'globe',
      run: () => {
        P.studyAll();
      },
    });
    for (const a of m.added)
      acts.push({
        label: a.label,
        sub: this.t('lang.frame.addedClaude'),
        icon: 'globe',
        run: () => {
          this.#sheet(`${a.flag} ${a.label}`, () => [
            {
              label: this.t('lang.frame.removeLang'),
              sub: this.t('lang.frame.removeLangSub'),
              ico: this.#ico('trash'),
              act: 'remove-' + a.code,
              run: () => {
                P.removeAdded(a.code);
              },
            },
          ]);
        },
      });
    if (m.across.length)
      acts.push({
        label: this.t('lang.frame.across'),
        sub: this.t('lang.frame.acrossSub'),
        icon: 'globe',
        run: () => {
          this.#sheet(this.t('lang.frame.across'), () => this.#links(m.across));
        },
      });
    if (m.drills.length)
      acts.push({
        label: this.t('lang.frame.drills'),
        sub: this.t('lang.frame.drillsSub'),
        icon: 'gym',
        run: () => {
          this.#sheet(this.t('lang.frame.drills'), () => this.#links(m.drills));
        },
      });
    if (m.legend)
      acts.push({
        label: this.t('lang.frame.signs'),
        icon: 'info',
        run: () => {
          P.sheet(this.t('lang.frame.signs'), body => {
            render(html`<p>${m.legend}</p>`, body);
          });
        },
      });
    return acts;
  }

  #card(P: HomePort, m: FrameHomeModel): TemplateResult | typeof nothing {
    const c = m.card;
    if (!c) return nothing;
    const label = this.t(c.kind === 'session' ? 'lang.frame.session' : c.kind === 'start' ? 'lang.home.nextLesson' : 'lang.frame.today');
    const inner = html`<span class="rm">${label}</span>
      <h2>${c.title}</h2>
      <span class="meta">${c.flags !== null ? html`<span class="ns-pill">${c.flags}</span>` : nothing}</span>`;
    if (c.kind === 'done') return html`<div class="ns-go lx-fgo lx-fdone">${inner}</div>`;
    return html`<button
      class="ns-go lx-fgo"
      data-node=${c.node ?? nothing}
      @click=${() => {
        P.start();
      }}
    >
      ${inner}<span class="arrow" aria-hidden="true">→</span>
    </button>`;
  }

  #map(m: FrameHomeModel): TemplateResult {
    const C = this.course,
      near = this.wholeMap ? null : m.near;
    return html`<div class="lx-maphead">
        <span class="ns-label">${this.t('lang.home.map')}</span>
        ${
          m.lanes
            ? html`<button
                class="btn ghost small lx-tolanes"
                @click=${() => {
                  C?.go('#/lanes');
                }}
              >
                ⫴ ${this.t('lang.view.lanes')}
              </button>`
            : nothing
        }
      </div>
      <div class="lx-nodes">
        ${m.nodes.map(
          (n, i) =>
            html`<button
              class=${'lx-node' + (n.lesson ? ' lx-lessonnode' : '')}
              ?hidden=${near !== null && i >= near}
              @click=${() => {
                C?.go((n.lesson ? '#/lesson/' : '#/node/') + n.id);
              }}
            >
              <div class="lx-nodetitle">
                <b>${n.lesson ? html`<span class="lx-step">${n.step}</span> ` : nothing}${n.title}</b><span class="tiny">${n.ideas}</span>
              </div>
              <div class="lx-nodestates">
                ${n.states.map(
                  s =>
                    html`<span class=${'lx-ns ns-' + s.state} title=${s.title} aria-label=${s.title}
                      >${s.flag} <span class="lx-nsi" aria-hidden="true">${s.sign}</span></span
                    >`,
                )}
              </div>
            </button>`,
        )}
      </div>
      ${
        near !== null
          ? html`<button
              class="btn ghost small lx-mapmore"
              @click=${() => {
                this.wholeMap = true;
              }}
            >
              ${this.t('lang.qa.wholeMap', { n: m.nodes.length - near })}
            </button>`
          : nothing
      }`;
  }

  override render(): TemplateResult {
    const P = this.port,
      m = this.#m;
    if (!P || !m) return html``;
    const lessons: Row[] = m.lessons.map(l => ({
      label: l.title,
      sub: l.langs,
      ico: html`<span class="ns-ico txt">${l.step || '·'}</span>`,
      node: l.node,
      run: () => {
        this.course?.go('#/lesson/' + l.node);
      },
    }));
    return html`<div class="lx-fhead">
        <h1>${m.title}</h1>
        ${m.card ? html`<p class="ns-muted lx-fsub">${m.sub}</p>` : nothing}
      </div>
      ${m.study ? html`<div class="lx-card lx-study-ask" data-ask="study"></div>` : nothing} ${this.#card(P, m)}
      ${m.askNative && this.words ? html`<noema-lang-native-ask .words=${this.words} .port=${this.course}></noema-lang-native-ask>` : nothing}
      ${
        lessons.length
          ? html`<span class="ns-label">${this.t('lang.frame.nextLessons', { n: lessons.length })}</span>${this.#list(lessons)}`
          : nothing
      }
      ${m.card ? this.#map(m) : nothing}`;
  }
}
