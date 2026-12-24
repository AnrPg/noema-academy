/**
 * 🧩 field sorting and 🔁 principal parts (docs/LANGUAGES.md §6.2, P3b) over the older course runtime: the drills' models
 * and their records (CoursePort.sortDrill / sortRecord / partsDrill / partsRecord). Both record the answers as recognition
 * reviews of the words: first try right = good, otherwise again.
 */
import type { CourseLang, PartsDrill, RailModel, SortDrill } from '../../ports/lang-screens/course.ts';
import type { LegacyCourse, LegacyLangRuntime, LegacyLexeme } from './runtime.ts';

declare module './runtime.ts' {
  interface LegacyLangRuntime {
    readonly SUB_EMOJI: Readonly<Record<string, string>>;
    courseLang(code: string): CourseLang;
    railModel(concept: string | null, current: string, onPick: (code: string) => void): RailModel | null;
    /** the distractors of a principal part: forms of the same word first (99_qa.js) */
    qaPartsDistractors(code: string, p: PartsPoolEntry, pid: string, val: string, pool: ReadonlySet<string> | undefined): string[];
  }
  interface LangCore {
    /** what is memorized with a word: [label (words), value, id] */
    principalParts(C: LegacyCourse, code: string, x: LegacyLexeme): [string, string, string][];
  }
}

/** A word met with something to memorize besides its meaning. */
export interface PartsPoolEntry {
  readonly id: string;
  readonly parts: readonly [string, string, string][];
}

const MET = ['seen', 'learning', 'known_r', 'known_p', 'mastered'];
const FOREIGN = /[\u0590-\u06ff\u4e00-\u9fff]/;

export interface DrillsPort {
  sortDrill(field: string): SortDrill | null;
  sortRecord(code: string, results: readonly { readonly id: string; readonly ok: boolean }[]): void;
  partsDrill(code: string): PartsDrill | null;
  partsRecord(code: string, lex: string, ok: boolean): void;
}

const pickOne = <T>(a: readonly T[]): T => {
  const x = a[Math.floor(Math.random() * a.length)];
  if (x === undefined) throw new Error('nothing to pick from');
  return x;
};

export function legacyDrills(rt: LegacyLangRuntime): DrillsPort {
  const course = (): LegacyCourse => {
    if (!rt.UI.C) throw new Error('no course is open');
    return rt.UI.C;
  };
  const learner = () => {
    if (!rt.UI.L) throw new Error('no course is open');
    return rt.UI.L;
  };
  const shownLang = (): string => rt.UI.lang ?? rt.activeLangs()[0] ?? '';
  const setLang = (x: string, then: () => void): void => {
    rt.UI.lang = x;
    rt.UI.prefs['lang'] = x;
    rt.save();
    then();
  };

  /** The words of a field the learner has met in language c, the least sure first (at most n). */
  const sortPool = (c: string, fid: string, n = 12) => {
    const C = course(),
      field = C.data.fields.find(f => f.field === fid),
      X = rt.LX(c),
      k = rt.N.known(C, learner(), c),
      out: { id: string; cid: string; group: string; st: string }[] = [];
    for (const con of field?.concepts ?? [])
      for (const id of X.byConcept[con.id] ?? []) {
        const st = k.state[id];
        if (st && MET.includes(st) && con.subgroup) out.push({ id, cid: con.id, group: con.subgroup, st });
      }
    return rt
      .shuffle(out)
      .sort((a, b) => MET.indexOf(a.st) - MET.indexOf(b.st))
      .slice(0, n);
  };

  /** Words of language c the learner has met that have something to memorize besides the meaning. */
  const partsPool = (c: string): PartsPoolEntry[] => {
    const C = course(),
      X = rt.LX(c),
      k = rt.N.known(C, learner(), c),
      out: PartsPoolEntry[] = [];
    for (const [id, x] of Object.entries(X.lex)) {
      const st = k.state[id];
      if (!st || !MET.includes(st)) continue;
      const parts = rt.N.principalParts(C, c, x).filter(q => q[2] !== 'transliteration');
      if (parts.length) out.push({ id, parts });
    }
    return out;
  };

  return {
    sortDrill(fid) {
      const C = course(),
        field = C.data.fields.find(f => f.field === fid);
      if (!field) return null;
      const c = shownLang(),
        X = rt.LX(c),
        pool = sortPool(c, fid);
      return {
        field: { id: fid, title: field.title },
        lang: rt.courseLang(c),
        rail: rt.railModel(null, c, x => {
          setLang(x, () => {
            rt.render();
          });
        }),
        pool: pool.map(p => ({
          id: p.id,
          cid: p.cid,
          group: p.group,
          lemma: X.lex[p.id]?.lemma ?? p.id,
          gloss: C.concepts[p.cid]?.gloss ?? '',
        })),
        groups: (field.subgroups ?? [])
          .filter(g => pool.some(p => p.group === g.id))
          .map(g => ({ id: g.id, title: g.title, emoji: rt.SUB_EMOJI[g.id] ?? '' })),
      };
    },
    sortRecord(c, results) {
      const day = rt.today();
      for (const x of results) rt.N.review(course(), learner(), c, x.id, 'r', x.ok ? 'good' : 'again', day);
      rt.save();
    },
    partsDrill(code) {
      const C = course(),
        c = C.lang[code] ? code : shownLang(),
        X = rt.LX(c),
        all = partsPool(c),
        pool = rt.shuffle(all).slice(0, 10);
      const byLabel = new Map<string, Set<string>>(); // every value a part (by its id) takes among the words met: the distractors
      for (const p of all)
        for (const [, val, id] of p.parts) {
          const s = byLabel.get(id) ?? new Set<string>();
          s.add(val);
          byLabel.set(id, s);
        }
      const items = pool.map(p => {
        const x = X.lex[p.id],
          [label, val, pid] = pickOne(p.parts); // label: the words shown; pid: the part's stable id (compared)
        const others = rt.qaPartsDistractors(c, p, pid, val, byLabel.get(pid)); // another word's form would give the answer away
        return {
          id: p.id,
          lemma: x?.lemma ?? p.id,
          gloss: rt.gloss(c, p.id),
          label,
          pid,
          val,
          foreign: FOREIGN.test(val),
          sub: pid !== 'pinyin', // the pinyin under the word would be the answer
          ask: /^(with |perfect |one |plural only|er\/|du$)/.test(pid)
            ? label.charAt(0).toUpperCase() + label.slice(1) + ' …?'
            : rt.LT('lang.parts.its', { label }),
          options: others.length
            ? rt
                .shuffle([{ val, ok: true }, ...others.map(o => ({ val: o, ok: false }))])
                .map(o => ({ ...o, foreign: FOREIGN.test(o.val) }))
            : null,
        };
      });
      return {
        lang: rt.courseLang(c),
        rail: rt.railModel(null, c, x => {
          setLang(x, () => {
            rt.go('#/parts/' + x);
          });
        }),
        items,
      };
    },
    partsRecord(c, lex, ok) {
      rt.N.review(course(), learner(), c, lex, 'r', ok ? 'good' : 'again', rt.today());
      rt.save();
    },
  };
}
