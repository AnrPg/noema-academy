/**
 * 🏋️ Vocabulary depth over the older course runtime (formerly engine/lang/75_vocab2.js, its models; docs/LANGUAGES.md §6.2
 * "Deepening", §7.5): the pages of one word (#/deep/<lang>/<lex>) and of a node's words met (#/deepen/<node>/<lang>), a
 * set of items (langcore deepItems), each item as its widget draws it, and the answers as reviews (langcore deepRecord:
 * the R or P track; a sorting item reviews every word on it).
 */
import type {
  DeepCard,
  DeepItem,
  DeepOption,
  DeepPage,
  DeepSentence,
  DeepSet,
  DeepToken,
  DeepView,
  Rich,
  RichPart,
} from '../../ports/lang-screens/words.ts';
import type { LegacyCourse, LegacyLangRuntime, LegacyLearner } from './runtime.ts';
import type { CardTools } from './words-card.ts';
import type { NotesTools } from './words-notes.ts';

/** An explanation of langcore: text, or a foreign word {w, lang}, or a list of them. */
type RawRich = string | { w: string; lang: string } | readonly (string | { w: string; lang: string })[] | null | undefined;
interface RawCard {
  id: string;
  lex: string;
  bucket: string;
  tokens?: DeepToken[];
  tr?: string;
  hint?: string;
  text?: string;
  lang?: string;
  note?: string;
}
interface RawItem extends DeepItem {
  ask?: RawRich;
  prompt?: { word?: string; sentence?: DeepToken[]; text?: RawRich; tr?: string; trAfter?: string; hint?: string; lit?: string };
  options?: string[];
  optLang?: string;
  answer?: string;
  why?: RawRich;
  unknown?: string[];
  steps?: { ask: RawRich; options: string[]; optLang?: string; answer: string }[];
  cards?: RawCard[];
  buckets?: { id: string; label: string; lang?: string }[];
}

declare module './runtime.ts' {
  interface LegacyUiState {
    /** the item on screen (the frame's "Ask" reads it) */
    current?: unknown;
    /** the word profiles have loaded */
    profiles?: unknown;
  }
  interface LegacyLangRuntime {
    uniq<T>(a: readonly T[]): T[];
    /** the words met before they were learned (D20), counted for the end of a set */
    readonly metNew: Map<string, unknown>;
    noteNew(code: string, ids: readonly string[]): void;
    /** their list at the end of a set (00_base.js, until its port) */
    newWordsList(): Node | null;
  }
  interface LangCore {
    deepTypes(C: LegacyCourse, L: LegacyLearner, code: string, lex: string): string[];
    deepItems(C: LegacyCourse, L: LegacyLearner, code: string, lex: readonly string[], o: Record<string, unknown>): DeepItem[];
    deepRecord(
      C: LegacyCourse,
      L: LegacyLearner,
      code: string,
      item: DeepItem,
      ok: boolean,
      day: number,
      perLex?: Readonly<Record<string, boolean>>,
    ): void;
  }
}

const MET = ['seen', 'learning', 'known_r', 'known_p', 'mastered'];

export interface DeepTools {
  deepWord(code: string, lex: string): DeepPage | null;
  deepNode(node: string, code: string | null): DeepPage | null;
  deepSet(page: DeepPage): DeepSet;
  deepView(item: DeepItem): DeepView;
  deepRecord(item: DeepItem, ok: boolean, perLex?: Readonly<Record<string, boolean>>): void;
  profilesReady(code: string): boolean;
}

export function deepTools(rt: LegacyLangRuntime, K: CardTools, T: NotesTools): DeepTools {
  const C = (): LegacyCourse => {
    if (!rt.UI.C) throw new Error('no course is open');
    return rt.UI.C;
  };
  const L = (): LegacyLearner => {
    if (!rt.UI.L) throw new Error('no course is open');
    return rt.UI.L;
  };
  const langOf = (c: string): DeepPage['lang'] => {
    const i = rt.info(c);
    return { flag: i.flag, label: i.label, name: i.name };
  };
  const profilesReady = (c: string): boolean => !!rt.UI.profiles || Object.values(rt.LX(c).lex).some(x => !!x['profile']);
  /** richText: explanation parts as text with foreign runs, foreign words in their language */
  const rich = (parts: RawRich, c: string): Rich =>
    (Array.isArray(parts) ? parts : [parts]).flatMap((p: string | { w: string; lang: string } | null | undefined): RichPart[] =>
      p && typeof p === 'object' ? [{ run: p.w, lang: C().lang[p.lang] ? p.lang : c, course: true, dir: 'ltr' }] : [...T.rich(p ?? '')],
    );
  const sentence = (c: string, toks: readonly DeepToken[]): DeepSentence => {
    const X = rt.LX(c),
      lang = X.language as { tokenJoin?: string; vowelMarks?: boolean; dir?: string },
      sp = lang.tokenJoin !== 'none';
    const show = (t: string): string => (lang.vowelMarks && rt.UI.prefs['marks'] === false ? rt.N.stripMarks(c, t) : t);
    let glue = true,
      n = 0;
    const tokens = toks.map(k => {
      const space = n > 0 && sp && !glue && k.p !== true;
      n++;
      glue = k.p === 'open';
      if (k.gap) return { kind: 'gap' as const, shown: '', pre: show(k.pre ?? ''), post: show(k.post ?? ''), space };
      if (k.p) return { kind: 'punct' as const, shown: k.t, space };
      if (k.target) return { kind: 'target' as const, shown: show(k.t), space };
      if (k.l && X.lex[k.l]) return { kind: 'word' as const, shown: show(k.t), lex: k.l, gloss: K.gloss(c, k.l), fresh: !!k.new, space };
      return { kind: k.out ? ('out' as const) : ('plain' as const), shown: show(k.t), space };
    });
    return { lang: c, dir: lang.dir === 'rtl' ? 'rtl' : 'ltr', tokens };
  };
  const option = (it: RawItem, o: string, lang: string | undefined): DeepOption => ({
    value: o,
    lang: lang ?? null,
    text: lang ? [] : T.rich(o),
  });
  const page = (kind: DeepPage['kind'], target: string, c: string, title: DeepPage['title'], rail: DeepPage['rail']): DeepPage => ({
    kind,
    target,
    code: c,
    lang: langOf(c),
    title,
    rail,
    loading: !profilesReady(c),
    types: [],
    empty: null,
  });
  const label = (k: string): string => rt.DEEP_LABEL[k] ?? k;

  return {
    profilesReady,
    deepWord(c, lex) {
      const x = C().lang[c]?.lex[lex];
      if (!x) return null;
      const p = page('word', lex, c, { word: x.lemma, lex, gloss: K.gloss(c, lex) }, null);
      if (p.loading) return p;
      const types = rt.N.deepTypes(C(), L(), c, lex);
      return { ...p, types: types.map(t => ({ type: t, label: label(t) })), empty: types.length ? null : rt.LT('lang.deep.noneForWord') };
    },
    deepNode(nid, code) {
      const n = C().nodes[nid];
      if (!n) return null;
      const c = code && C().lang[code] ? code : (rt.UI.lang ?? rt.activeLangs()[0] ?? '');
      const rail = rt.railModel(null, c, x => {
        rt.UI.lang = x;
        rt.UI.prefs['lang'] = x;
        rt.save();
        rt.go(`#/deepen/${encodeURIComponent(nid)}/${x}`);
      });
      const p = page('node', nid, c, { node: n.title, href: (n.kind === 'lesson' ? '#/lesson/' : '#/node/') + nid }, rail);
      if (p.loading) return p;
      const k = rt.N.known(C(), L(), c),
        ids = ((rt.LX(c)['byNode'] as Record<string, string[]> | undefined)?.[nid] ?? []).filter(id => MET.includes(k.state[id] ?? ''));
      return { ...p, empty: ids.length ? null : rt.LT('lang.deep.meetFirst', { lang: rt.info(c).name }) };
    },
    deepSet(p) {
      const c = p.code;
      if (p.kind === 'word') return { items: rt.N.deepItems(C(), L(), c, [p.target], { max: 10 }), mixed: null, empty: null };
      const k = rt.N.known(C(), L(), c),
        ids = ((rt.LX(c)['byNode'] as Record<string, string[]> | undefined)?.[p.target] ?? []).filter(id =>
          MET.includes(k.state[id] ?? ''),
        );
      const items = rt.N.deepItems(C(), L(), c, rt.shuffle(ids), { k, max: 12 });
      if (!items.length) return { items, mixed: null, empty: rt.LT('lang.deep.nothingHere') };
      return { items, mixed: { n: ids.length, kinds: rt.uniq(items.map(it => it.kind)).map(label) }, empty: null };
    },
    deepView(item) {
      const it = item as RawItem,
        c = it.lang,
        pr = it.prompt ?? {},
        X = rt.LX(c);
      const prompt: DeepView['prompt'] = pr.word
        ? { kind: 'word', word: pr.word, lex: it.lex }
        : pr.sentence
          ? { kind: 'sentence', sentence: sentence(c, pr.sentence) }
          : { kind: 'text', text: rich(pr.text ?? '', c) };
      const cards: DeepCard[] = (it.cards ?? []).map((cd, i) => ({
        id: cd.id,
        lex: cd.lex,
        bucket: cd.bucket,
        i,
        sentence: cd.tokens ? sentence(c, cd.tokens) : null,
        tr: cd.tr ?? '',
        hint: cd.hint ?? '',
        word: cd.tokens ? null : { lang: cd.lang ?? c, text: cd.text ?? '' },
        note: cd.note ?? '',
      }));
      return {
        item,
        code: c,
        flag: rt.info(c).flag,
        label: label(it.kind),
        ask: rich(it.ask, c),
        prompt,
        tr: pr.tr ?? '',
        trAfter: pr.trAfter ?? '',
        hint: pr.hint ?? '',
        lit: pr.lit ?? '',
        unknown: (it.unknown ?? []).filter(l => X.lex[l]).map(l => ({ lex: l, lemma: X.lex[l]?.lemma ?? l, gloss: K.gloss(c, l) })),
        options: (it.options ?? []).map(o => option(it, o, it.optLang)),
        answer: it.answer ?? '',
        steps: (it.steps ?? []).map(s => ({
          ask: rich(s.ask, c),
          options: s.options.map(o => option(it, o, s.optLang)),
          answer: s.answer,
        })),
        cards: it.type === 'vorder' ? rt.shuffle(cards) : cards,
        buckets: (it.buckets ?? []).map(b => ({ id: b.id, label: b.label, lang: b.lang ?? null })),
        fill: pr.sentence && ['example_cloze', 'collocation'].includes(it.kind) ? (it.answer ?? null) : null,
        why: rich(it.why ?? it.answer, c),
      };
    },
    deepRecord(item, ok, perLex) {
      rt.N.deepRecord(C(), L(), item.lang, item, ok, rt.today(), perLex);
      rt.save();
    },
  };
}

declare module './runtime.ts' {
  interface LegacyLangRuntime {
    /** a depth kind with its sign and name (75_vocab2.js, kept for 50_session.js) */
    readonly DEEP_LABEL: Readonly<Record<string, string | undefined>>;
  }
}
