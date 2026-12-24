/* ---------- the foundations' lessons (§6.7, D9–D11, D22) — P2: their page and runs are src/adapters/lang-legacy/lessons.ts and
   runs.ts (lang-lesson.ts, lang-run.ts). What stays here, the old files still call it: the step label (10_shell, 14_screens,
   36_lanes, 99z_frame), the ladder (14_screens), the lesson's languages (85_prod, 99_qa), Continue (10_shell) and the doors
   into the ported page and run. ---------- */
const stepLabel = n => n.step == null ? '' : n.stage === 'core' ? 'C' + String(n.step - 18).padStart(2, '0') : 'S' + String(n.step).padStart(2, '0');
const lessonLangs = nid => scopeLangs().filter(c => LX(c).applies[nid]);

/** D22: the lesson's ladder over the languages learned together (wl → wp → tr → tp): a step is done when it is done in every language. */
function ladderOf(nid, langs) {
  const per = langs.map(c => N.lessonSteps(UI.C, UI.L, c, nid));
  let open = true; const steps = N.LESSON_STEPS.map((id, i) => { const done = per.every(p => p.steps[i].done), st = { id, done, open }; open = open && done; return st; });
  const next = (steps.find(x => !x.done) || {}).id || null;
  return { steps, next, done: !next };
}
/** The one primary button of a lesson: Continue · <next step> (all done: review). */
const continueButton = (nid, langs, cls = 'btn primary') => { const L = ladderOf(nid, langs); return h('button', { class: cls + ' lx-continue', 'data-step': L.next || 'done', onclick: () => runLesson(nid, langs) }, '▶ ' + (L.next ? LT('lang.step.continue', { step: LT('lang.step.' + L.next) }) : LT('lang.step.review'))); };

/** The lesson's head and page (14_screens.js COURSE_PORT; 85_prod.js wraps lessonPage): the ported models (lessons.ts). */
function lessonHead(nid) { return langPorts().course.lessonHead(nid); }
function lessonPage(nid) { return langPorts().course.lessonPage(nid); }
/** The next step of a lesson's ladder for these languages (runs.ts). */
function runLesson(nid, langs, o = {}) { langPorts().runs.lesson(nid, [...langs], o); }
/** #/node/<a lesson> (20_cards.js) draws the lesson's page; #/lesson/<not a lesson> the home. */
VIEWS.lesson = (v, r) => { if (!window.NoemaShell?.area5?.now()?.view({ name: 'lesson', arg: r.arg, arg2: null }, v)) VIEWS.home(v); };
