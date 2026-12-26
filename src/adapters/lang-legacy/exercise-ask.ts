/**
 * "Ask <character>" on every exercise of a course inside the frame, as in the rest of the app (docs/UI_MAP.md §5): the
 * character's face alone, faint, in the card's top corner (.exask, 97_frame.css); its name on hover or focus. It opens the
 * language tutor with this exercise, for a hint — never the answer; with an AI ready the learner's question is sent at once.
 * Moved from engine/lang/99z_frame.js; the exercises of a run are drawn in .lx-stage (src/ui/screens/languages/lang-ex.ts
 * and the other exercise elements), whichever element draws them.
 */
import type { CoursePort } from '../../ports/lang-screens/course.ts';
import type { PolyProdPort, TutorCtx } from '../../ports/lang-screens/polyprod.ts';
import type { LegacyLangRuntime } from './runtime.ts';

interface Current {
  readonly lang?: string;
  readonly it?: { readonly lang?: string; readonly fn?: string } | null;
}

const installed = new WeakSet<Document>();

/** Opens the tutor's drawer (one noema-lang-tutor on the page, src/ui/screens/languages/lang-prod.ts). */
export function openTutorDrawer(doc: Document, poly: PolyProdPort, course: CoursePort, ctx: TutorCtx): void {
  let el = doc.querySelector('noema-lang-tutor');
  if (!el) {
    el = doc.createElement('noema-lang-tutor');
    doc.body.append(el);
  }
  Object.assign(el, { port: poly, course });
  poly.openTutor(ctx);
}

/** Adds the "Ask" button to one exercise. */
function addAsk(box: HTMLElement, rt: LegacyLangRuntime, poly: PolyProdPort, course: CoursePort): void {
  const doc = box.ownerDocument,
    nm = poly.tutorName(),
    l = nm ? rt.LT('lang.frame.ask', { name: nm }) : rt.LT('lang.frame.askYourTutor'),
    face = poly.tutorFace();
  const b = doc.createElement('button');
  b.className = 'exask lx-exask';
  b.type = 'button';
  b.title = l;
  b.setAttribute('aria-label', l);
  if (face instanceof Element) {
    face.classList.replace('lx-tface', 'exface');
    b.append(face);
  }
  const lbl = doc.createElement('span');
  lbl.className = 'lbl';
  lbl.textContent = l;
  b.append(lbl);
  b.addEventListener('click', e => {
    e.stopPropagation();
    const a = (rt.UI.current ?? {}) as Current,
      it = a.it ?? {};
    const lang = box.dataset['lang'] || it.lang || a.lang || rt.UI.lang;
    const q = ((box.querySelector<HTMLElement>('.lx-q, .lx-deepq, .lx-prompt') ?? box).innerText || '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 300);
    openTutorDrawer(doc, poly, course, { lang: lang ?? null, fn: it.fn ?? null, intent: 'hint', auto: false });
    if (poly.aiReady()) void poly.sendTutor(rt.LT('lang.tutor.hintMsg', { q })); // the learner's words in the drawer
  });
  box.classList.add('has-ask');
  box.prepend(b);
}

/** Watches the page: every exercise of a run inside the frame (body.ns-on) gets its "Ask" (once per page). */
export function watchExerciseAsk(doc: Document, rt: LegacyLangRuntime, poly: PolyProdPort, course: CoursePort): void {
  if (installed.has(doc)) return;
  installed.add(doc);
  new MutationObserver(() => {
    if (!doc.body.classList.contains('ns-on')) return;
    doc.querySelectorAll<HTMLElement>('.lx-stage .lx-ex').forEach(box => {
      if (!box.querySelector(':scope > .exask')) addAsk(box, rt, poly, course);
    });
  }).observe(doc.documentElement, { childList: true, subtree: true });
}
