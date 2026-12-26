/**
 * The home of a combined course (HomePort, src/ports/lang-screens/home.ts; src/ui/screens/languages/lang-frame-home.ts) over
 * the older course runtime. Moved from engine/lang/10_shell.js VIEWS.home, 99_qa.js (the start of a new learner, the compact
 * map) and 99z_frame.js frameHome (the home in the frame's words: one big card, the next lessons, the map; the rest in ⋮).
 * Every change goes through the runtime's own calls (save, the runs, the study chooser, the Claude port).
 */
import type { ClaudePort } from '../../ports/lang-screens/claude.ts';
import type {
  FrameHomeCard,
  FrameHomeLink,
  FrameHomeModel,
  FrameHomeNode,
  FrameHomeToday,
  HomePort,
} from '../../ports/lang-screens/home.ts';
import type { RunsPort } from '../../ports/lang-screens/runs.ts';
import type { WordsPort } from '../../ports/lang-screens/words.ts';
import { dueCounts, planFor } from './course.ts';
import { POLY_DRILLS, polyDrillIcon } from './polyprod.ts';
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

/** What the home uses of the frame around the course: a sheet over the page, its line icons. */
export interface HomeFrame {
  sheet(title: string, build: (body: HTMLElement, close: () => void) => void): void;
  icon(key: string): Node;
}

export interface HomeDeps {
  readonly runs: RunsPort;
  readonly words: WordsPort;
  readonly claude: ClaudePort;
  readonly frame: HomeFrame;
  /** the device's key-value store (the summary of the courses: meta:langsum) */
  readonly kv: { get(k: string): string | null; set(k: string, v: string): void };
  report(e: unknown, where: string): void;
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
  /** today's plan (§7.5) in today's languages: made once per drawing of the home (home()), which the big card and the
      summary then use — the costliest call of the course runtime */
  let drawn: Plan | null = null;
  const plan = (): Plan => (drawn ??= planFor(rt, rt.todayLangs()));
  const flagName = (c: string): string => rt.info(c).flag + ' ' + rt.info(c).label;

  /** The big card: today's session; nothing due but a lesson waits (a new learner): that lesson; else nothing today. */
  function card(p: Plan): FrameHomeCard {
    const { reviews: nRev, newWords: nNew } = dueCounts(p),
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
    // the lesson's own languages (S00 again for one language while the others go on)
    const lessonFlags = flags !== null && first?.langs?.length ? first.langs.map(c => rt.info(c).flag).join(' ') : flags;
    if (first?.node && n) return { kind: 'start', title: `${stepLabel(n)} ${n.title}`, flags: lessonFlags, node: first.node };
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

  /** Today's languages (two or more active ones), each on or left out today; else null. */
  function today(): FrameHomeToday[] | null {
    const act = rt.activeLangs(),
      todays = rt.todayLangs();
    return act.length >= 2 ? act.map(c => ({ code: c, flag: rt.info(c).flag, label: rt.info(c).label, on: todays.includes(c) })) : null;
  }

  /** The map's first steps up to a few after the last one near the learner (null: all of them), and its signs in words. */
  function near(map: readonly FrameHomeNode[]): { readonly near: number | null; readonly legend: string } {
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
    return { near: map.length - cut > 2 ? cut : null, legend };
  }

  return {
    scope: () => rt.UI.scope,
    home(): FrameHomeModel {
      drawn = null; // a new drawing: today's plan once more
      const names = C().languages.map(c => rt.info(c).label),
        title = rt.courseTitle(),
        explain = rt.info(C().explainLang).name;
      const choice = rt.studyChoice(),
        asks = !!choice.none || (!rt.studyAnswer() && rt.offeredLangs().length >= 2);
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
      const map = nodes(),
        p = plan(),
        c1 = card(p),
        act = rt.activeLangs();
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
              ...POLY_DRILLS.map(t => ({ label: rt.LT('lang.poly.drill.' + t), icon: polyDrillIcon(t), href: '#/poly/' + t })),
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
        ...near(map),
        today: today(),
        added,
        across,
        drills,
      };
    },
    today,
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
    icon: key => d.frame.icon(key),
    sheet(title, build) {
      d.frame.sheet(title, build);
    },
    /** The one writer of the summary (meta:langsum): the combined home, as it is drawn. A page of one language leaves it as
        it is (the summary is the course's: its next lesson in today's languages). */
    remember() {
      const acc = rt.UI.acc,
        id = rt.UI.id;
      if (!acc || !id || !rt.UI.C || rt.UI.scope) return;
      const next = plan().steps.find(s => s.kind === 'lesson')?.node ?? null;
      const k = `noema1:${acc}:meta:langsum`,
        n = next ? C().nodes[next] : undefined;
      let all: Record<string, unknown> = {};
      try {
        all = (JSON.parse(d.kv.get(k) ?? '{}') as Record<string, unknown> | null) ?? {};
      } catch (e) {
        d.report(e, 'lang.home.summary'); // a damaged summary: written again
      }
      all[id] = {
        at: Date.now(),
        title: rt.courseTitle(),
        next: n && next ? { node: next, step: stepLabel(n), title: n.title } : null,
        lang: rt.UI.lang,
      };
      try {
        d.kv.set(k, JSON.stringify(all));
      } catch (e) {
        d.report(e, 'lang.home.summary'); // the device's storage is full: the Languages tab shows the summary it had
      }
    },
  };
}
