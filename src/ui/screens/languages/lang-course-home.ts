/**
 * The home of a whole language course (#/ of a course of several languages, docs/LANGUAGES.md §8): its title and languages,
 * ▶ today's session, the lessons waiting, the drills, the peculiarities, the grammar lane and the map of its nodes with each
 * language's state. Inside the app's frame the frame tidies it right after it is drawn (engine/lang/99z_frame.js frameHome:
 * its big card, its rows, its ⋮), so it is drawn at once into the view (lit's render, not an element that draws later) and
 * keeps the class names the frame, the sheets and the browser suites read. The parts other views still draw arrive as nodes.
 */
import { html, nothing, render, type TemplateResult } from 'lit';
import type { MessageParams } from '../../../ports/i18n.ts';
import type { CourseHomeModel, CourseShellPort, HomeLang, HomeLesson, HomeNode } from '../../../ports/lang-screens/shell.ts';

type T = (key: string, params?: MessageParams) => string;

const flagged = (ls: readonly HomeLang[]): string => ls.map(l => l.flag + ' ' + l.label).join(' · ');

// its words are its whole text, nothing around them (the frame's big card reads them, 99z_frame.js)
// prettier-ignore
const goButton = (P: CourseShellPort, any: boolean, counts: string, t: T): TemplateResult =>
  html`<button class="btn primary lx-go" ?disabled=${!any} data-go=${any ? 'session' : 'none'} data-rest=${counts} @click=${() => { P.homeSession(); }}>${any ? '▶ ' + t('lang.home.session', { counts }) : '✅ ' + t('lang.home.nothingDue')}</button>`;

function hero(m: CourseHomeModel, P: CourseShellPort, t: T): TemplateResult {
  const { reviews, newWords, script } = m.due,
    any = !!(reviews || newWords || script);
  const counts = t(script ? 'lang.home.sessionCountsScript' : 'lang.home.sessionCounts', { rev: reviews, nNew: newWords, script });
  return html`<div class="lx-hero">
    <h1>${m.title}</h1>
    <p class="lx-sub">${t('lang.home.sub', { langs: flagged(m.langs), lang: m.explainName })}</p>
    <div class="row">
      ${goButton(P, any, counts, t)}${m.newFrom ? html`<span class="tiny">${t('lang.home.newFrom', { title: m.newFrom })}</span>` : nothing}
    </div>
  </div>`;
}

// the words of a button are its whole text (the older home's arrangement reads them, 99_qa.js)
// prettier-ignore
const lessonButtons = (P: CourseShellPort, l: HomeLesson, t: T): TemplateResult =>
  html`<button class="btn ghost small" @click=${() => { P.go('#/lesson/' + l.id); }}>${t('lang.home.open')}</button><button class="btn primary lx-continue" data-step=${l.ladderStep ?? 'done'} @click=${() => { P.continueLesson(l.id, l.langs.map(x => x.code)); }}>${'▶ ' + (l.ladderStep ? t('lang.step.continue', { step: t('lang.step.' + l.ladderStep) }) : t('lang.step.review'))}</button>`;

function lessons(m: CourseHomeModel, P: CourseShellPort, t: T): TemplateResult | typeof nothing {
  if (!m.lessons.length) return nothing;
  return html`<h2 class="lx-h2">${'🧱 ' + t(m.coreLesson ? 'lang.home.nextLesson' : 'lang.home.nextFoundation')}</h2>
    <div class="lx-lessons">
      ${m.lessons.map(
        l =>
          html`<div class="lx-card lx-lessonbtn" data-node=${l.id}>
            <div>
              <span class="lx-step">${l.step}</span> <b>${l.title}</b>
              <div class="tiny">${flagged(l.langs)}</div>
            </div>
            <div class="row">${lessonButtons(P, l, t)}</div>
          </div>`,
      )}
    </div>`;
}

// the words of a button are its whole text (99_qa.js folds the sorts by their 🧩)
// prettier-ignore
const goBtn = (P: CourseShellPort, hash: string, label: string, attrs: { icon?: string } = {}): TemplateResult =>
  html`<button class="btn ghost small" data-icon=${attrs.icon ?? nothing} @click=${() => { P.go(hash); }}>${label}</button>`;

function node(n: HomeNode, P: CourseShellPort, t: T): TemplateResult {
  return html`<button
    class=${'lx-node' + (n.lesson ? ' lx-lessonnode' : '')}
    @click=${() => {
      P.go((n.lesson ? '#/lesson/' : '#/node/') + n.id);
    }}
  >
    <div class="lx-nodetitle">
      <b>${n.lesson ? html`<span class="lx-step">${n.step}</span> ` : nothing}${n.title}</b
      ><span class="tiny"
        >${n.after ? t('lang.home.ideasAfter', { n: n.ideas, after: n.after }) : t('lang.home.ideas', { n: n.ideas })}</span
      >
    </div>
    <div class="lx-nodestates">
      ${n.states.map(s => html`<span class=${'lx-ns ns-' + s.state} title=${`${s.label}: ${s.stateLabel || s.state}`}>${s.flag} ${s.stateLabel || s.state}</span>`)}
    </div>
  </button>`;
}

// prettier-ignore
const lanesButton = (P: CourseShellPort, t: T): TemplateResult =>
  html`<button class="btn ghost small lx-tolanes" @click=${() => { P.go('#/lanes'); }}>${'⫴ ' + t('lang.view.lanes')}</button>`;

/** The home of the course as a template (null: none of the chosen languages is in the course — its title and the question). */
export function courseHomeTemplate(m: CourseHomeModel, P: CourseShellPort, t: T): TemplateResult {
  if (m.none)
    return html`<h1>${m.title}</h1>
      ${m.ask ?? nothing}`;
  return html`${m.ask ?? nothing}${hero(m, P, t)}${m.nativeAsk ?? ''}${m.poly ?? nothing}${lessons(m, P, t)}
    <div class="row lx-drills">
      <span class="tiny">${'🏋️ ' + t('lang.home.drills') + ' '}</span
      >${goBtn(P, '#/parts/' + m.lang, '🔁 ' + t('lang.view.parts'), { icon: 'gym' })}${m.scriptButtons}${m.sortFields.map(f =>
        goBtn(P, '#/sort/' + encodeURIComponent(f.field), '🧩 ' + f.title),
      )}
    </div>
    ${
      m.libraries
        ? html`<div class="row lx-libraries">
            <span class="tiny">${'📚 ' + t('lang.home.peculiarAnyTime') + ' '}</span
            >${m.libraries.map(l => goBtn(P, '#/peculiar/' + l.code, l.flag + ' ' + l.label))}
          </div>`
        : nothing
    }
    ${m.grammarLane ?? nothing}
    <div class="row lx-maphead">
      <h2 class="lx-h2">${'🗺️ ' + t('lang.home.map')}</h2>
      ${m.lanes ? lanesButton(P, t) : nothing}
    </div>
    <div class="lx-nodes">${m.nodes.map(n => node(n, P, t))}</div>`;
}

/** Draws the home into the view at once (the frame tidies it right after); false: a page of one language (its own home). */
export function drawCourseHome(host: HTMLElement, P: CourseShellPort, t: T): boolean {
  const m = P.courseHome();
  if (!m) return false;
  render(courseHomeTemplate(m, P, t), host);
  return true;
}
