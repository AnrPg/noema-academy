/**
 * A lesson's page over the older course runtime (formerly engine/lang/55_lesson.js lessonHead, lessonPage, VIEWS.lesson):
 * the head (each language's state, the ladder over the languages that can learn it now, Deepen, Aa·), the page below it
 * (the theory once the words are done, the other languages' points at the same step, its words, the tutor's row) and the
 * commands of the course port that start runs (Continue, today's session).
 */
import type { CoursePort, LessonHead, LessonPage } from '../../ports/lang-screens/course.ts';
import type { ViewAct } from '../../ports/lang-screens/views.ts';
import { tutorActs } from './grammar.ts';
import { aspectTools } from './aspects.ts';
import { lessonBasics, stepLabel, type RunsOf } from './runs.ts';
import type { LegacyLangRuntime } from './runtime.ts';

declare module './runtime.ts' {
  interface LegacyLangRuntime {
    hasTranslit(): boolean;
    setTranslit(on: boolean): void;
    /** a word's tile (20_cards.js, until its port) */
    conceptTile(code: string, o: { cid?: string; lex?: string }, k: unknown): Node;
    /** words met with more to learn about them (75_vocab2.js, until its port) */
    deepenCount(nid: string, code: string): number;
    planFor(langs: readonly string[]): object;
  }
}

const CAN = ['open', 'learning', 'passed', 'known', 'mastered'];

export type LessonsPort = Pick<CoursePort, 'lessonHead' | 'lessonPage' | 'continueLesson' | 'session' | 'stopRun'>;

export function legacyLessons(rt: LegacyLangRuntime, runs: RunsOf['port']): LessonsPort {
  const B = lessonBasics(rt),
    { C, L } = B,
    aspects = aspectTools(rt);
  const lessonOf = (nid: string): { n: NonNullable<ReturnType<typeof B.node>>; langs: string[]; c: string } | null => {
    const n = B.node(nid);
    if (n?.kind !== 'lesson') return null;
    const langs = B.lessonLangs(nid);
    if (!langs.length) return null;
    return { n, langs, c: rt.UI.lang && langs.includes(rt.UI.lang) ? rt.UI.lang : (langs[0] ?? '') };
  };
  const checks = (c: string, nid: string): { best: number } | undefined =>
    (L()['langs'] as Record<string, { checks?: Record<string, { best: number }> }> | undefined)?.[c]?.checks?.[nid];

  return {
    /** The head of a lesson's page as the screen draws it. */
    lessonHead(nid): LessonHead | null {
      const x = lessonOf(nid);
      if (!x) return null;
      const { n, langs, c } = x;
      const st = Object.fromEntries(langs.map(y => [y, rt.N.nodeStates(C(), L(), y)[nid] ?? '']));
      const can = langs.filter(y => CAN.includes(st[y] ?? ''));
      const lad = can.length ? B.ladderOf(nid, can) : null,
        dn = rt.deepenCount(nid, c);
      return {
        step: stepLabel(n),
        title: n.title,
        can,
        langs: langs.map(y => {
          const ch = checks(y, nid),
            s = st[y] ?? '';
          return {
            code: y,
            flag: rt.info(y).flag,
            state: s,
            stateLabel: rt.STATE_LABEL[s] ?? s,
            pct: ch ? Math.round(ch.best * 100) : null,
          };
        }),
        ladder: lad ? { steps: lad.steps.map(s => ({ id: s.id, done: s.done, open: s.open })), next: lad.next } : null,
        deepen: dn ? { n: dn, href: `#/deepen/${encodeURIComponent(nid)}/${c}` } : null,
        translit: rt.hasTranslit() ? { on: rt.UI.prefs['translit'] !== false } : null,
        frame: rt.FR.on,
      };
    },
    /** A lesson's page below its head. */
    lessonPage(nid): LessonPage | null {
      const x = lessonOf(nid);
      if (!x) return null;
      const { n, langs, c } = x,
        X = rt.LX(c),
        k = rt.N.known(C(), L(), c);
      const can = langs.filter(y => CAN.includes(rt.N.nodeStates(C(), L(), y)[nid] ?? ''));
      const theoryOpen = !can.includes(c) || !!B.ladderOf(nid, [c]).steps.find(s => s.id === 'tr')?.open; // D22: the theory is read after the words
      const fns = rt.N.lessonFunctions(C(), c, nid);
      const pick = (y: string): void => {
        rt.UI.lang = y;
        rt.UI.prefs['lang'] = y;
        rt.save();
        rt.render();
      };
      const title = (fid: string): string => C().functions[fid]?.title ?? fid;
      const theory = theoryOpen
        ? {
            overview: fns.includes('fn.overview') && !!C().data['typology'],
            cards: [...fns].sort((p, q) => aspects.aspectRank(p) - aspects.aspectRank(q)).map(fid => ({ id: fid, title: title(fid) })),
          }
        : null;
      // the same step in the other languages: their own extra points (D10)
      const extra = langs
        .filter(y => y !== c)
        .map(y => [y, rt.N.lessonFunctions(C(), y, nid).filter(f => !fns.includes(f))] as const)
        .filter(([, f]) => f.length)
        .map(([y, f]) => ({ code: y, flag: rt.info(y).flag, fns: f.map(fid => ({ id: fid, title: title(fid) })) }));
      const own = B.byNode(c, nid).filter(id => !((X.lex[id]?.['senses'] as string[] | undefined) ?? []).length);
      const words =
        n.concepts.length || B.byNode(c, nid).length
          ? {
              n: rt.LNUM(n.concepts.length),
              tiles: [...n.concepts.map(cid => rt.conceptTile(c, { cid }, k)), ...own.map(id => rt.conceptTile(c, { lex: id }, k))],
            }
          : null;
      // the frame: one primary action on the page; the tutor's questions, Deepen and Aa· wait in its ⋮ (99z_frame.js frameTidy)
      const acts: ViewAct[] = rt.FR.on ? tutorActs(rt, { lang: c, node: nid }, ['quiz', 'chat']) : [];
      const dn = rt.deepenCount(nid, c);
      if (dn)
        acts.push({
          label: rt.LT('lang.deep.deepenN', { n: dn }),
          icon: 'gym',
          run: () => {
            rt.go(`#/deepen/${encodeURIComponent(nid)}/${c}`);
          },
        });
      if (rt.hasTranslit()) {
        const on = rt.UI.prefs['translit'] !== false;
        acts.push({
          label: rt.LT(on ? 'lang.translit.hide' : 'lang.translit.show'),
          run: () => {
            rt.setTranslit(!on);
          },
        });
      }
      return {
        lang: rt.courseLang(c),
        rail: rt.railModel(null, c, pick),
        theory,
        extra,
        words,
        tutor: rt.FR.on ? null : rt.tutorRow({ lang: c, node: nid }, ['quiz', 'chat']), // outside the frame: the tutor under the lesson's head (85_prod.js)
        acts,
      };
    },
    continueLesson: (nid, langs) => {
      runs.lesson(nid, [...langs]);
    },
    session: c => {
      runs.session(rt.planFor([c]));
    },
    stopRun: nid => {
      rt.save(true);
      rt.go('#/lesson/' + nid);
      rt.render();
    },
  };
}
