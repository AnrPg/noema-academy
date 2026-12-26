/**
 * ⫴ The parallel lanes (D13, docs/LANGUAGES.md §4.4.3, §9; #/lanes, src/ui/screens/languages/lang-lanes.ts) over the older
 * course runtime (moved from engine/lang/36_lanes.js): one quiet column per language; the same subject sits on the same
 * level in every lane (langcore parallelLanes), a step of one language alone sits beside the others' running lines.
 */
import type { LaneCell, LaneInfo, LanesModel } from '../../ports/lang-screens/course.ts';
import type { LegacyCourse, LegacyLangRuntime, LegacyLearner, LegacyNode } from './runtime.ts';
import { stepLabel } from './runs.ts';

declare module './runtime.ts' {
  interface LangCore {
    /** the lanes of these languages: rows of the same level, a cell per language (its node or none) */
    parallelLanes(
      C: LegacyCourse,
      langs: readonly string[],
    ): {
      readonly rows: readonly {
        readonly section: string;
        readonly common?: boolean;
        readonly cells: Readonly<Record<string, string | null | undefined>>;
      }[];
    };
  }
}

/** The sign of a step's state in a lane. */
const LANE_SIGN: Readonly<Record<string, string>> = {
  passed: '✓',
  known: '✓',
  mastered: '★',
  learning: '◑',
  open: '○',
  ready: '○',
  locked: '🔒',
  unprepared: '⏳',
  skipped: '⤼',
  na: '',
};

export interface LanesTools {
  lanes(): LanesModel;
  laneInfo(code: string, node: string): LaneInfo;
  /** opens a step in that language (a lesson's page, else the node's) */
  openStep(code: string, node: string): void;
}

/** A step's title, short: before its dash or colon, at most 34 characters. */
export function laneShort(title: string): string {
  const t = title.split(/ — |: /)[0] ?? '';
  return t.length > 34 ? t.slice(0, 32) + '…' : t;
}

/** The short code of a step for the compact lanes: S00 → S0, C05 → C5; a field node → its letter and number (veg.2a → V2a). */
export function laneCode(n: LegacyNode, fieldTitle: string | undefined): string {
  const s = stepLabel(n);
  if (s) return s.charAt(0) + String(Number(s.slice(1)));
  const m = /\.([0-9]+[a-z]?)$/.exec(n.id);
  return (fieldTitle || n.title || '?').charAt(0).toUpperCase() + (m ? (m[1] ?? '') : '');
}

export function lanesTools(rt: LegacyLangRuntime): LanesTools {
  const C = (): LegacyCourse => {
    if (!rt.UI.C) throw new Error('no course is open');
    return rt.UI.C;
  };
  const L = (): LegacyLearner => {
    if (!rt.UI.L) throw new Error('no course is open');
    return rt.UI.L;
  };
  const fieldOf = (id: unknown) => C().data.fields.find(f => f.field === id);
  const section = (s: string): string =>
    ['foundations', 'core', 'advanced'].includes(s)
      ? rt.LT('lang.lanes.sec.' + s)
      : s.startsWith('field:')
        ? fieldOf(s.slice(6))?.title || rt.LT('lang.lanes.sec.words') // a field without a title: Words
        : '';
  const stateText = (s: string | undefined): string => String((s && rt.STATE_LABEL[s]) || s).replace(/^\S+\s/, '');
  const stateOf = (c: string, nid: string): string | undefined => rt.N.nodeStates(C(), L(), c)[nid];

  return {
    lanes() {
      const langs = C().languages.filter(c => C().lang[c]),
        P = rt.N.parallelLanes(C(), langs);
      const st = Object.fromEntries(langs.map(c => [c, rt.N.nodeStates(C(), L(), c)]));
      let sec: string | null = null;
      const rows = P.rows.map(row => {
        let head: string | null = null;
        if (row.section !== sec) {
          sec = row.section;
          head = section(sec) || null;
        }
        const cells = Object.fromEntries(
          langs.map((c): [string, LaneCell | null] => {
            const nid = row.cells[c],
              n = nid ? C().nodes[nid] : undefined;
            if (!nid || !n) return [c, null];
            const s = st[c]?.[nid] ?? '';
            return [
              c,
              {
                node: nid,
                step: stepLabel(n) || (n.kind === 'field' ? '·' : ''),
                title: n.title,
                short: laneShort(n.title),
                code: laneCode(n, fieldOf(n['field'])?.title),
                state: s,
                stateLabel: stateText(s),
                sign: LANE_SIGN[s] ?? '',
              },
            ];
          }),
        );
        return { section: head, common: !!row.common, cells };
      });
      return {
        langs: langs.map(c => rt.courseLang(c)),
        view: (rt.UI.prefs['lanesView'] as LanesModel['view'] | undefined) ?? '',
        rows,
        width: () => rt.FR.host?.clientWidth ?? 0, // the course's host in the frame
      };
    },
    laneInfo(c, nid) {
      const n = C().nodes[nid];
      if (!n) throw new Error('no such step: ' + nid);
      const X = rt.LX(c);
      const fns = n.kind === 'lesson' ? rt.N.lessonFunctions(C(), c, nid).filter(f => f !== 'fn.overview') : [];
      const byNode = (X['byNode'] as Readonly<Record<string, readonly string[]>> | undefined)?.[nid] ?? [];
      return {
        node: nid,
        title: (stepLabel(n) ? stepLabel(n) + ' ' : '') + n.title,
        lang: rt.courseLang(c),
        state: stateText(stateOf(c, nid)),
        functions: fns.map(f => {
          const g = X.grammar[f];
          const note =
            g?.status && g.status !== 'realized'
              ? rt.LT('lang.poly.st.' + (['periphrastic', 'absent'].includes(g.status) ? g.status : 'other'), { status: g.status })
              : null;
          return { title: C().functions[f]?.title ?? f, note };
        }),
        words: byNode.length,
        others: C()
          .languages.filter(x => x !== c && C().lang[x]?.applies[nid])
          .map(x => ({ code: x, label: rt.info(x).label, state: stateText(stateOf(x, nid)) })),
      };
    },
    openStep(c, nid) {
      const n = C().nodes[nid];
      if (!n) return;
      rt.UI.lang = c;
      rt.UI.prefs['lang'] = c;
      rt.save();
      rt.go((n.kind === 'lesson' ? '#/lesson/' : '#/node/') + nid);
    },
  };
}
