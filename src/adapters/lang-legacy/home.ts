/**
 * The home of a combined course (HomePort, src/ports/lang-screens/home.ts; src/ui/screens/languages/lang-frame-home.ts) over
 * the older course runtime. Moved from engine/lang/10_shell.js VIEWS.home, 99_qa.js (the start of a new learner, the compact
 * map) and 99z_frame.js frameHome (the home in the frame's words: one big card, the next lessons, the map; the rest in ⋮).
 * Every change goes through the runtime's own calls (save, the runs, the study chooser, the Claude port).
 */
import type { ClaudePort } from '../../ports/lang-screens/claude.ts';
import type { FrameHomeCard, FrameHomeLink, FrameHomeModel, FrameHomeNode, HomePort } from '../../ports/lang-screens/home.ts';
import type { RunsPort } from '../../ports/lang-screens/runs.ts';
import type { WordsPort } from '../../ports/lang-screens/words.ts';
import { stepLabel, type Plan } from './runs.ts';
import type { LegacyCourse, LegacyLangRuntime, LegacyLearner } from './runtime.ts';

declare module './runtime.ts' {
  interface LegacyLangRuntime {
    /** D21: the languages the learner studies in this course (none: the course has none of the chosen ones) */
    studyChoice(): { readonly langs: readonly string[]; readonly none?: boolean };
    /** the languages the app offers (the study question asks only when there are two or more) */
    offeredLangs(): readonly string[];
    /** D21: the learner's answer to "Which languages do you want to study?" (null: not asked yet) */
    studyAnswer(): readonly string[] | null;
  }
}

/** The polyglot drills (§9): their type and the frame's line icon (the others: globe). */
const POLY_DRILLS = ['which_language', 'cognate_bridge', 'parallel_translate', 'parallel_align', 'compare_rule'];
const POLY_ICON: Readonly<Record<string, string>> = { parallel_translate: 'edit' };
/** The states that lie far ahead on the map (folded after the steps near you). */
const FAR = new Set(['locked', 'unprepared']);
/** The frame's line icon of an action the course names itself, guessed from its English words. */
const FRAME_ICON: readonly (readonly [RegExp, string])[] = [
  [/grammar|rule|point/i, 'grid'],
  [/writ|rewrite|translate/i, 'edit'],
  [/read|text/i, 'book'],
  [/letter|character|spelling|script|trac/i, 'doc'],
  [/peculiar|signs mean|what the/i, 'info'],
  [/listen|speak|say|shadow|dictat|voice/i, 'mic'],
  [/tutor|conversation|quiz|explain|ask/i, 'chat'],
  [/compare|across|bridge|which|align|holds/i, 'globe'],
  [/check/i, 'check'],
  [/claude|sentences/i, 'spark'],
  [/field|sort|map/i, 'map'],
  [/practi|drill|deepen|parts|mixed|round/i, 'gym'],
  [/setting/i, 'gear'],
  [/today/i, 'sun'],
  [/new|learn/i, 'plus'],
];
export const frameIcon = (label: string): string => FRAME_ICON.find(([re]) => re.test(label))?.[1] ?? 'dots';

/** What the home uses of the frame: a sheet over the page. */
interface FrameShell {
  sheet?(title: string, build: (body: HTMLElement, close: () => void) => void): () => void;
  svg?(key: string): HTMLElement;
}
const frameShell = (): FrameShell => {
  const S = (globalThis as { NoemaShell?: FrameShell }).NoemaShell;
  if (!S?.sheet || !S.svg) throw new Error('no frame on this page (NoemaShell)'); // a course always opens inside the frame
  return S;
};

export interface HomeDeps {
  readonly runs: RunsPort;
  readonly words: WordsPort;
  readonly claude: ClaudePort;
}

export function legacyHome(rt: LegacyLangRuntime, d: HomeDeps): HomePort {
  const C = (): LegacyCourse => {
    if (!rt.UI.C) throw new Error('no course is open');
    return rt.UI.C;
  };
  const L = (): LegacyLearner => {
    if (!rt.UI.L) throw new Error('no course is open');
    return rt.UI.L;
  };
  const plan = (): Plan =>
    rt.N.planSession(C(), L(), {
      day: rt.today(),
      minutes: (L().settings['minutes'] as number | undefined) || 20,
      languages: rt.todayLangs(),
    });
  const flagName = (c: string): string => rt.info(c).flag + ' ' + rt.info(c).label;

  /** The big card: today's session; nothing due but a lesson waits (a new learner): that lesson; else nothing today. */
  function card(p: Plan): FrameHomeCard {
    const nRev = p.steps.filter(s => s.kind === 'review').reduce((a, s) => a + (s.items ?? []).length, 0);
    const learn = p.steps.find(s => s.kind === 'learn');
    const nNew = learn ? (learn.concepts ?? []).reduce((a, x) => a + x.langs.length, 0) : 0,
      nScript = rt.scriptSessionSteps().length; // letters / characters in the first weeks (P4)
    const todays = rt.todayLangs(),
      flags = todays.length > 1 || C().languages.length > 1 ? todays.map(c => rt.info(c).flag).join(' ') : null;
    if (nRev || nNew || nScript)
      return {
        kind: 'session',
        title: rt.LT(nScript ? 'lang.home.sessionCountsScript' : 'lang.home.sessionCounts', { rev: nRev, nNew, script: nScript }),
        flags,
        node: null,
      };
    const first = p.steps.find(s => s.kind === 'lesson'),
      n = first?.node ? C().nodes[first.node] : undefined;
    if (first?.node && n) return { kind: 'start', title: `${stepLabel(n)} ${n.title}`, flags, node: first.node };
    return { kind: 'done', title: rt.LT('lang.home.nothingDue'), flags, node: null };
  }

  /** The map: every step (a lesson only when one of the active languages has it), its state in each language. */
  function nodes(): FrameHomeNode[] {
    const st = Object.fromEntries(C().languages.map(c => [c, rt.N.nodeStates(C(), L(), c)]));
    const sign = (s: string): string => (rt.STATE_LABEL[s] ?? s).split(' ')[0] ?? '';
    return C()
      .order.filter(nid => C().nodes[nid]?.kind !== 'lesson' || rt.activeLangs().some(c => rt.LX(c).applies[nid]))
      .map(nid => {
        const n = C().nodes[nid];
        if (!n) throw new Error('no such step: ' + nid);
        const prereqs = (n['prereqs'] as readonly string[] | undefined) ?? [],
          ideas = ((n['concepts'] as readonly unknown[] | undefined) ?? []).length;
        return {
          id: nid,
          lesson: n.kind === 'lesson',
          step: n.kind === 'lesson' ? stepLabel(n) : '',
          title: n.title,
          ideas: prereqs.length
            ? rt.LT('lang.home.ideasAfter', {
                n: ideas,
                after: rt.LLIST(prereqs.map(x => (C().nodes[x]?.title ?? x).split(' — ')[0] ?? '')),
              })
            : rt.LT('lang.home.ideas', { n: ideas }),
          states: C().languages.map(c => {
            const s = st[c]?.[nid] ?? '';
            return { code: c, flag: rt.info(c).flag, state: s, sign: sign(s), title: `${rt.info(c).label}: ${rt.STATE_LABEL[s] ?? s}` };
          }),
        };
      });
  }

  return {
    scope: () => rt.UI.scope,
    framed: () => rt.FR.on,
    home(): FrameHomeModel {
      const names = C().languages.map(c => rt.info(c).label),
        title = rt.courseTitle(),
        explain = rt.info(C().explainLang).name;
      const choice = rt.studyChoice(),
        asks = !!choice.none || (!rt.studyAnswer() && rt.offeredLangs().length >= 2);
      const map = nodes();
      let lastNear = -1;
      map.forEach((n, i) => {
        if (n.states.some(s => s.state && !FAR.has(s.state) && s.state !== 'na')) lastNear = i;
      });
      const cut = lastNear + 4;
      const seen: string[] = [];
      for (const n of map) for (const s of n.states) if (s.state && !seen.includes(s.state)) seen.push(s.state);
      const legend = seen
        .map(s => {
          const [sign = '', ...words] = (rt.STATE_LABEL[s] ?? s).split(' ');
          return `${sign} ${words.join(' ')}`;
        })
        .join(' · ');
      const base = {
        title,
        sub: names.every(n => title.includes(n))
          ? rt.LT('lang.frame.explainedIn', { lang: explain })
          : rt.LT('lang.home.sub', { langs: names.join(' · '), lang: explain }),
        study: asks ? { none: !!choice.none } : null,
        langNames: names,
      };
      if (choice.none)
        return {
          ...base,
          askNative: false,
          card: null,
          lessons: [],
          lanes: false,
          nodes: [],
          near: null,
          legend: '',
          today: null,
          added: [],
          across: [],
          drills: [],
        };
      const p = plan(),
        c1 = card(p),
        act = rt.activeLangs(),
        todays = rt.todayLangs();
      const lessons = p.steps
        .filter(s => s.kind === 'lesson' && s.node)
        .filter((_s, i) => c1.kind === 'session' || i > 0 || c1.kind !== 'start')
        .map(s => {
          const nid = s.node ?? '',
            n = C().nodes[nid];
          return { node: nid, step: n ? stepLabel(n) : '', title: n?.title ?? nid, langs: (s.langs ?? []).map(flagName).join(' · ') };
        });
      const fields = C().data.fields.filter(f => (f.subgroups ?? []).length > 1);
      const drills: FrameHomeLink[] = [
        { label: rt.LT('lang.view.parts'), icon: 'gym', href: '#/parts/' + (rt.UI.lang ?? '') },
        ...fields.map(f => ({ label: f.title, icon: frameIcon('🧩 ' + f.title), href: '#/sort/' + encodeURIComponent(f.field) })),
      ];
      const across: FrameHomeLink[] =
        act.length > 1
          ? [
              { label: rt.LT('lang.view.cmp'), icon: 'globe', href: '#/cmp' },
              ...POLY_DRILLS.map(t => ({ label: rt.LT('lang.poly.drill.' + t), icon: POLY_ICON[t] ?? 'globe', href: '#/poly/' + t })),
            ]
          : [];
      const added = Object.keys((C().data['course'] as { added?: Record<string, unknown> } | undefined)?.added ?? {})
        .filter(c => C().lang[c])
        .map(c => ({ code: c, flag: rt.info(c).flag, label: rt.info(c).label }));
      return {
        ...base,
        askNative: d.words.askNative(),
        card: c1,
        lessons,
        lanes: C().languages.length > 1,
        nodes: map,
        near: map.length - cut > 2 ? cut : null,
        legend,
        today: act.length >= 2 ? act.map(c => ({ code: c, flag: rt.info(c).flag, label: rt.info(c).label, on: todays.includes(c) })) : null,
        added,
        across,
        drills,
      };
    },
    start() {
      const p = plan(),
        c1 = card(p);
      if (c1.kind === 'session') d.runs.session(p);
      else if (c1.kind === 'start' && c1.node) {
        const nid = c1.node,
          st = p.steps.find(s => s.kind === 'lesson' && s.node === nid);
        d.runs.lesson(nid, st?.langs?.length ? st.langs : rt.activeLangs().filter(c => rt.LX(c).applies[nid]));
      }
    },
    toggleToday(c) {
      const act = rt.activeLangs(),
        s = new Set(rt.todayLangs());
      if (s.has(c)) s.delete(c);
      else s.add(c);
      if (!s.size) return;
      rt.UI.prefs['today'] = { day: rt.today(), langs: act.filter(x => s.has(x)) };
      rt.save();
      rt.render();
    },
    studyChooser(host, none) {
      rt.screenPart(host, 'study-chooser', 'lx-studypart', {
        course: rt.UI.id,
        none,
        onDone: () => {
          rt.restudy();
        },
      });
    },
    studyAll: () => {
      d.words.studyAll();
    },
    removeAdded: c => {
      void d.claude.removeAdded(c);
    },
    icon: key => frameShell().svg?.(key) ?? document.createTextNode(''),
    sheet(title, build) {
      frameShell().sheet?.(title, build);
    },
    remember() {
      const acc = rt.UI.acc,
        id = rt.UI.id;
      if (!rt.FR.on || !acc || !id || !rt.UI.C || rt.UI.scope) return;
      const next = plan().steps.find(s => s.kind === 'lesson')?.node ?? null;
      const kv = (globalThis as { NoemaCore?: { storage?: { kv?: { get(k: string): string | null; set(k: string, v: string): void } } } })
        .NoemaCore?.storage?.kv;
      if (!kv) return;
      const k = `noema1:${acc}:meta:langsum`,
        n = next ? C().nodes[next] : undefined;
      let all: Record<string, unknown> = {};
      try {
        all = (JSON.parse(kv.get(k) ?? '{}') as Record<string, unknown> | null) ?? {};
      } catch (e) {
        (globalThis as { NoemaCore?: { errors?: { report(e: unknown, o: object): void } } }).NoemaCore?.errors?.report(e, {
          where: 'lang.home.summary',
          severity: 'warning',
        });
      }
      all[id] = {
        at: Date.now(),
        title: rt.courseTitle(),
        next: n && next ? { node: next, step: stepLabel(n), title: n.title } : null,
        lang: rt.UI.lang,
      };
      kv.set(k, JSON.stringify(all));
    },
  };
}
