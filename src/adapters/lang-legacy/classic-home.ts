/**
 * The whole page's home (shell: false, until P2 drops that mode): the classic home of the older runtime (VIEWS.home), arranged
 * as engine/lang/99_qa.js did it, moved here as it was. The session first, then the next lesson, the lanes of every language as
 * one compact grid, the map near you. Inside the app's frame the course draws its own home (lang-frame-home.ts) instead.
 */
import type { HomePort } from '../../ports/lang-screens/home.ts';
import type { LegacyLangRuntime, LegacyView } from './runtime.ts';

const FAR = new Set(['locked', 'unprepared']);

type Attrs = Readonly<Record<string, string>>;
function el(doc: Document, tag: string, attrs: Attrs, ...kids: (Node | string)[]): HTMLElement {
  const e = doc.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  e.append(...kids);
  return e;
}

/** Arranges the classic home drawn into `v` (an account course without its core, the ✨ page, is left as it is). */
export function arrangeClassicHome(rt: LegacyLangRuntime, home: HomePort, v: HTMLElement): void {
  const hero = v.querySelector('.lx-hero');
  if (!hero) return;
  const doc = v.ownerDocument,
    LT = rt.LT.bind(rt);
  const go1 = hero.querySelector<HTMLButtonElement>('.lx-go');
  // nothing due, but a lesson waits (a new learner): the big button starts it instead of saying "come back tomorrow"
  const first = v.querySelector<HTMLElement>('.lx-lessonbtn');
  const card = home.home().card;
  if (go1?.disabled && first && card?.kind === 'start') {
    const start = go1.cloneNode(false) as HTMLButtonElement; // a clone: without the session's listener
    start.disabled = false;
    start.dataset['go'] = 'start';
    start.dataset['rest'] = card.title;
    start.textContent = '▶ ' + LT('lang.qa.start', { lesson: card.title });
    start.addEventListener('click', () => {
      home.start();
    });
    go1.replaceWith(start);
  }
  const poly = v.querySelector('.lx-polyhome'),
    today1 = poly?.querySelector('.lx-today');
  if (today1) hero.append(today1); // today's languages belong to the session
  // the lanes: one row per language — grammar, writing, reading, script, peculiarities, tutor; then what spans languages
  const lanes = v.querySelector('.lx-prodlanes');
  if (lanes) {
    const head = lanes.querySelector('h2');
    if (head) head.textContent = '🧭 ' + LT('lang.qa.yourLanes');
    for (const row of lanes.querySelectorAll<HTMLElement>('.lx-lanerow')) {
      const c = row.dataset['lang'] ?? '',
        tutor = row.querySelector('.lx-totutor');
      const place = (b: Element): void => {
        if (tutor) tutor.before(b);
        else row.append(b);
      };
      const gram = el(
        doc,
        'button',
        { class: 'btn small lx-togrammar', 'data-icon': 'grid', title: LT('lang.qa.grammarTitle') },
        '📐 ' + LT('lang.view.grammar'),
      );
      gram.addEventListener('click', () => {
        rt.go('#/grammar/' + c);
      });
      row.querySelector('.lx-towrite')?.before(gram);
      const sb = v.querySelector(`.lx-drills .lx-scriptbtn[data-lang="${c}"]`);
      if (sb) {
        sb.classList.remove('ghost');
        sb.textContent = sb.textContent.replace(rt.info(c).flag, '').replace(/\s+/g, ' ').trim();
        place(sb);
      }
      const pec = [...v.querySelectorAll<HTMLElement>('.lx-libraries button')].find(b => b.textContent.includes(rt.info(c).label));
      if (pec) {
        pec.textContent = '📚 ' + LT('lang.view.peculiar');
        pec.classList.add('lx-topec');
        pec.dataset['icon'] = 'info';
        place(pec);
      }
      const lis = v.querySelector(`.lx-speechlanes .lx-lanerow[data-lang="${c}"] .lx-tolisten`); // P9: 🎧 in the same row
      if (lis) {
        lis.textContent = '🎧 ' + LT('lang.view.listen');
        place(lis);
      }
      row.append(el(doc, 'div', { class: 'lx-laneacts' }, ...row.querySelectorAll(':scope > button')));
    }
    v.querySelector('.lx-libraries')?.remove();
    v.querySelector('.lx-speechlanes')?.remove();
    const polyRow = poly?.querySelector('.lx-polydrills');
    if (polyRow) lanes.append(polyRow);
    const drills = v.querySelector('.lx-drills');
    if (drills) {
      const sorts = [...drills.querySelectorAll('button')].filter(b => b.textContent.startsWith('🧩'));
      if (sorts.length)
        drills.append(
          el(
            doc,
            'details',
            { class: 'lx-sortfold' },
            el(doc, 'summary', { class: 'btn ghost small' }, '🧩 ' + LT('lang.qa.sortFold', { n: sorts.length })),
            el(doc, 'div', { class: 'row' }, ...sorts),
          ),
        );
      lanes.append(drills);
    }
    if (poly && !poly.children.length) poly.remove();
    (v.querySelector('.lx-lessons') ?? hero).after(lanes);
    const glane = v.querySelector('.lx-glane');
    if (glane) lanes.after(glane);
  }
  compactMap(rt, v);
}

/** The map: compact state chips (flag + sign, the words in the legend and the tooltip), the far, locked part folded. */
function compactMap(rt: LegacyLangRuntime, v: HTMLElement): void {
  const box = v.querySelector('.lx-nodes');
  if (!box) return;
  const doc = v.ownerDocument,
    sign = (s: string): string => (rt.STATE_LABEL[s] ?? s).split(' ')[0] ?? '';
  const nodes = [...box.querySelectorAll<HTMLElement>('.lx-node')],
    seen = new Set<string>();
  let lastNear = -1;
  nodes.forEach((n, i) => {
    const chips = [...n.querySelectorAll<HTMLElement>('.lx-ns')],
      states = chips.map(ch => [...ch.classList].find(x => x.startsWith('ns-'))?.slice(3) ?? '');
    chips.forEach((ch, j) => {
      const flag = ch.textContent.trim().split(' ')[0] ?? '',
        s = states[j] ?? '';
      seen.add(s);
      ch.textContent = '';
      ch.append(flag, ' ', el(doc, 'span', { class: 'lx-nsi', 'aria-hidden': 'true' }, sign(s)));
      ch.setAttribute('aria-label', ch.title);
    });
    if (states.some(s => s && !FAR.has(s) && s !== 'na')) lastNear = i;
  });
  const hidden = nodes.slice(lastNear + 4);
  if (hidden.length > 2) {
    for (const n of hidden) n.hidden = true;
    const more = el(doc, 'button', { class: 'btn ghost small lx-mapmore' }, '🗺️ ' + rt.LT('lang.qa.wholeMap', { n: hidden.length }));
    more.addEventListener('click', () => {
      for (const n of hidden) n.hidden = false;
      more.remove();
    });
    box.after(more);
  }
  const legend = [...seen]
    .filter(Boolean)
    .map(s => `${sign(s)} ${(rt.STATE_LABEL[s] ?? s).split(' ').slice(1).join(' ')}`)
    .join(' · ');
  box.before(el(doc, 'p', { class: 'tiny lx-maplegend' }, legend));
}

const arranged = new WeakSet<LegacyLangRuntime>();
/** Wraps the older runtime's home (once per runtime): it draws, then this arranges it. */
export function arrangeClassicHomes(rt: LegacyLangRuntime, home: HomePort): void {
  const home1: LegacyView | undefined = rt.VIEWS['home'];
  if (!home1 || arranged.has(rt)) return;
  arranged.add(rt);
  rt.VIEWS['home'] = (v, r) => {
    home1(v, r);
    arrangeClassicHome(rt, home, v);
  };
}
