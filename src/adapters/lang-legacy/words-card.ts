/**
 * The card of a word and its small parts over the older course runtime (formerly engine/lang/20_cards.js, its models):
 * everything about one word (§4.6: langcore wordCard), its parameters right under it (R3: wordParams), one line of them
 * for lists, a concept as a tile (D22: blurred until met) and a meaning in every language studied.
 */
import type {
  Badge,
  CardSection,
  CompareRow,
  Md,
  ParamForm,
  ParamLine,
  ParamRow,
  PicModel,
  TileModel,
  WordCardModel,
} from '../../ports/lang-screens/words.ts';
import type { LegacyLangRuntime } from './runtime.ts';
import type { NotesTools } from './words-notes.ts';

/** langcore's parameter rows (wordParams). */
export interface RawParam {
  id: string;
  title: string;
  none?: string | null;
  short?: boolean;
  prominent?: boolean;
  values: {
    forms: { text: string; lex?: string; sub?: string; latin?: boolean; role?: string }[];
    text?: string;
    tags: string[];
    senses: { n: number; def: string }[];
    note?: string;
  }[];
}
interface RawSense {
  def: string;
  register?: string | string[];
  domains?: string[];
  concept: string | null;
  gloss: string;
  pending: boolean;
  current: boolean;
  forms: { label: string; text: string }[];
  contrast: { axis: string; value: string } | null;
  words: string[];
  nuances: { def: string; register?: string | string[]; forms: { label: string; text: string }[] }[];
}
interface RawCard {
  gloss: string;
  state: string;
  frequency: string | null;
  status: string | null;
  register: string[];
  connotation: string | null;
  intensity: number | null;
  feeling: string;
  synonymsNone: string;
  hasProfile: boolean;
  params: RawParam[];
  parts: [string, string, string][];
  sections: { key: string; title: string; items: unknown }[];
}
interface Concept {
  readonly gloss: string;
  readonly media?: string;
  readonly subgroup?: string;
  readonly field?: string;
  readonly [key: string]: unknown;
}

declare module './runtime.ts' {
  interface LegacyLangRuntime {
    readonly STATE_LABEL: Readonly<Record<string, string | undefined>>;
    /** a message of the course's catalog in the explanation language (lang.expl.*, lc.expl.*) */
    LE(key: string, params?: Record<string, unknown>): string;
    /** a number in the UI locale's digits */
    LNUM(n: number): string;
    /** §5.5: Arabic and Hebrew words show their transliteration until the letters are known (90_script.js, until its port) */
    needTranslit(code: string): boolean;
    /** P6: bridges and false friends of a word across the learner's languages (80_poly.js, until its port) */
    polyWordExtras(code: string, lex: string): Node | null;
  }
  interface LangCore {
    wordCard(C: LegacyCourse, L: LegacyLearner, code: string, lex: string, opts: { concept?: string | null }): RawCard;
    wordParams(C: LegacyCourse, lex: string, code: string, L: LegacyLearner | null): RawParam[];
    conceptState(C: LegacyCourse, L: LegacyLearner, code: string, cid: string, k?: unknown): string;
  }
}
import type { LegacyCourse, LegacyLearner } from './runtime.ts';

const CONNOTATION: Readonly<Record<string, string>> = { positive: '🙂', negative: '🙁', neutral: '😐', mixed: '🤔' };
const FOREIGN = /[\u0590-\u06ff\u4e00-\u9fff]/;
const OPEN_SECS = ['senses', 'facade', 'examples', 'pitfalls'];

export interface CardTools {
  card(code: string, lex: string, concept?: string | null): WordCardModel | null;
  paramRows(code: string, params: readonly unknown[]): ParamRow[];
  paramLine(code: string, lex: string, max?: number): ParamLine | null;
  tile(code: string, at: { readonly cid?: string | null; readonly lex?: string | null }, k?: Known): TileModel | null;
  pic(cid: string): PicModel;
  compare(concept: string): CompareRow[];
  /** a code of a word profile in words of the explanation language (unknown codes stay as written) */
  codeWord(prefix: string, v: string | null | undefined): string;
  regWords(rs: string | readonly string[] | null | undefined): string;
  gloss(code: string, lex: string): string;
  /** inside a running lesson: no links out, no 🏋️ */
  inSession(): boolean;
}
export interface Known {
  readonly state: Readonly<Record<string, string>>;
}

const DEEP_DATA = (x: Record<string, unknown>): boolean =>
  !!(x['profile'] || x['root'] || x['compound'] || ((x['contrasts'] as unknown[] | undefined) ?? []).length);
export const hasDepthData = DEEP_DATA;

export function cardTools(rt: LegacyLangRuntime, T: NotesTools): CardTools {
  const C = (): LegacyCourse => {
    if (!rt.UI.C) throw new Error('no course is open');
    return rt.UI.C;
  };
  const L = (): LegacyLearner => {
    if (!rt.UI.L) throw new Error('no course is open');
    return rt.UI.L;
  };
  const concepts = (): Readonly<Record<string, Concept>> => C().concepts;
  const has = (prefix: string, v: string): boolean => {
    const I = (globalThis as { NoemaI18n?: { has(k: string): boolean } }).NoemaI18n;
    return !!I?.has(prefix + v);
  };
  const codeWord = (prefix: string, v: string | null | undefined): string =>
    v != null && v !== '' && has(prefix, v) ? rt.LE(prefix + v) : (v ?? '');
  const regWords = (rs: string | readonly string[] | null | undefined): string =>
    ([] as string[])
      .concat((rs ?? []) as string[])
      .map(r => codeWord('lc.expl.reg.', r))
      .join(', ');
  const inSession = (): boolean => !!document.querySelector('.lx-session');
  const gloss = (code: string, lex: string): string => rt.gloss(code, lex);

  const paramForm = (code: string, f: RawParam['values'][number]['forms'][number]): ParamForm => {
    const X = rt.LX(code),
      prefs = rt.UI.prefs;
    const showSub = !!f.sub && (code === 'zh' ? prefs['pinyin'] !== false : prefs['translit'] !== false || rt.needTranslit(code));
    const link = !!f.lex && !!X.lex[f.lex] && !inSession();
    return {
      text: f.text,
      latin: !!f.latin,
      sub: showSub ? (f.sub ?? null) : null,
      href: link && f.lex ? rt.toHash(`#/w/${code}/${encodeURIComponent(f.lex)}`) : null,
      title: link && f.lex ? gloss(code, f.lex) : '',
      role: f.role ?? null,
    };
  };
  const paramRows = (code: string, params: readonly unknown[]): ParamRow[] =>
    (params as RawParam[])
      .filter(r => r.id !== 'translit' && r.id !== 'pinyin') // the reading is already under the word
      .map(r => ({
        id: r.id,
        title: r.title,
        none: r.none ?? null,
        short: !!r.short,
        prominent: !!r.prominent,
        values: r.values.map(v => ({
          forms: v.forms.map(f => paramForm(code, f)),
          text: v.text ?? null,
          tags: v.tags,
          senses: v.senses.map(s => ({ n: rt.LNUM(s.n), def: s.def })),
          note: v.note ?? null,
        })),
      }));
  const paramLine = (code: string, lex: string, max = 2): ParamLine | null => {
    let ps: RawParam[];
    try {
      ps = rt.N.wordParams(C(), lex, code, rt.UI.L);
    } catch (e) {
      (globalThis as { NoemaCore?: { errors: { report(e: unknown, o: object): void } } }).NoemaCore?.errors.report(e, {
        where: 'lang.words.paramLine',
        severity: 'warning',
      });
      return null;
    }
    const parts = ps
      .filter(r => r.prominent && r.none == null && r.values.some(v => v.forms.length))
      .slice(0, max)
      .map(r => ({
        title: r.title,
        forms: r.values.flatMap(v => v.forms.filter(f => f.role !== 'pattern').map(f => ({ text: f.text, latin: !!f.latin }))),
      }));
    return parts.length ? { parts } : null;
  };
  const pic = (cid: string): PicModel => {
    const con = concepts()[cid],
      data = C().data as { media?: Record<string, { file: string; alt?: string; credit?: string; license?: string }>; mediaBase?: string };
    const m = con?.media ? data.media?.[con.media] : undefined;
    return {
      emoji: rt.SUB_EMOJI[con?.subgroup ?? ''] ?? '🔹',
      img: m
        ? { src: (data.mediaBase ?? '') + m.file, alt: m.alt ?? con?.gloss ?? '', title: `📷 ${m.credit ?? ''} · ${m.license ?? ''}` }
        : null,
    };
  };
  const tile = (code: string, at: { readonly cid?: string | null; readonly lex?: string | null }, k?: Known): TileModel | null => {
    const X = rt.LX(code),
      cid = at.cid ?? null,
      lex = at.lex ?? null,
      kn = k ?? rt.N.known(C(), L(), code);
    if (!cid && !(lex && X.lex[lex])) return null;
    const absent = !!cid && !!(X['absent'] as Record<string, unknown>)[cid],
      ids = cid ? (X.byConcept[cid] ?? []) : [lex ?? ''];
    const st = cid ? rt.N.conceptState(C(), L(), code, cid, kn) : (kn.state[lex ?? ''] ?? '');
    return {
      key: cid ?? lex ?? '',
      state: st,
      stateLabel: rt.STATE_LABEL[st] ?? '',
      unmet: (st === 'locked' || st === 'ready') && !rt.UI.prefs['peek'],
      pic: cid ? pic(cid) : null,
      code,
      words: absent ? null : ids.map(id => ({ lemma: X.lex[id]?.lemma ?? id, lex: id })),
      gloss: cid ? (concepts()[cid]?.gloss ?? '') : gloss(code, lex ?? ''),
      href: cid ? '#/c/' + cid : `#/w/${code}/${lex ?? ''}`,
      tier: null,
    };
  };

  const badge = (text: string | null | undefined, cls: string): Badge[] => (text ? [{ text, cls }] : []);
  const section = (code: string, s: { key: string; title: string; items: unknown }): CardSection | null => {
    const md = (t: string): Md => T.md(t, code);
    const base = { title: s.title, open: OPEN_SECS.includes(s.key) };
    const arr = (s.items ?? []) as Record<string, unknown>[];
    const n = Array.isArray(s.items) ? s.items.length : Object.values(s.items as Record<string, unknown[]>).flat().length;
    const str = (x: unknown): string => (typeof x === 'string' ? x : typeof x === 'number' ? String(x) : '');
    switch (s.key) {
      case 'senses':
        return {
          ...base,
          n,
          key: 'senses',
          items: (s.items as RawSense[]).map(x => ({
            def: x.def,
            current: x.current,
            badges: [
              ...badge(regWords(x.register), 'reg'),
              ...badge(x.domains ? x.domains.map(d => codeWord('lang.expl.domain.', d)).join(', ') : null, 'ctx'),
              ...(x.current ? badge('← ' + rt.LT('lang.card.thisMeaning'), 'sense') : []),
            ],
            link: !x.current && x.concept ? { href: rt.toHash('#/c/' + x.concept), gloss: x.gloss, pending: x.pending } : null,
            forms: x.forms.map(f => ({ text: f.label + ': ' + f.text, cls: 'ctx' })),
            words: x.words,
            contrast: x.contrast,
            nuances: x.nuances.map(m => ({
              def: m.def,
              badges: [...badge(regWords(m.register), 'reg'), ...m.forms.map(f => ({ text: f.label + ': ' + f.text, cls: 'ctx' }))],
            })),
          })),
        };
      case 'facade':
        return {
          ...base,
          n,
          key: 'facade',
          items: arr.map(x => ({ title: str(x['title']), text: str(x['text']), foreign: FOREIGN.test(str(x['text'])), none: !!x['none'] })),
        };
      case 'examples':
        return {
          ...base,
          n,
          key: 'examples',
          items: arr.map(e => ({
            text: str(e['text']),
            tr: str(e['tr']),
            badges: [
              ...badge(e['register'] ? '🎭 ' + regWords(e['register'] as string[]) : null, 'reg'),
              ...badge(e['context'] ? '📍 ' + str(e['context']) : null, 'ctx'),
              ...badge(e['senseDef'] ? '≈ ' + str(e['senseDef']) : null, 'sense'),
            ],
          })),
        };
      case 'collocations':
      case 'particleVerbs':
        return { ...base, n, key: s.key, items: arr.map(x => ({ text: str(x['text']), tr: str(x['tr']) })) };
      case 'phrases':
        return {
          ...base,
          n,
          key: 'phrases',
          items: arr.map(x => ({
            text: str(x['text']),
            badges: [
              ...badge(codeWord('lc.expl.phraseKind.', x['kind'] as string | undefined), 'ctx'),
              ...badge(x['register'] ? regWords(x['register'] as string[]) : null, 'reg'),
            ],
            tr: str(x['tr']),
            meaning: str(x['meaning']),
            source: str(x['source']),
          })),
        };
      case 'synonyms':
        return {
          ...base,
          n,
          key: 'synonyms',
          items: Object.entries(s.items as Record<string, Record<string, unknown>[]>).map(([reg, list]) => ({
            register: codeWord('lc.expl.reg.', reg),
            list: list.map(x => ({ word: str(x['word']), region: str(x['region']), nuance: md(str(x['nuance'])) })),
          })),
        };
      case 'antonyms':
        return { ...base, n, key: 'antonyms', items: arr.map(x => ({ word: str(x['word']), note: str(x['note']) })) };
      case 'pitfalls':
      case 'subtleties':
      case 'funFacts':
        return { ...base, n, key: s.key, items: (s.items as string[]).map(md) };
      case 'etymology':
        return { ...base, n, key: 'etymology', items: arr.map(x => ({ text: str(x['text']), src: str(x['src']) })) };
      default:
        return null;
    }
  };

  const card = (code: string, lex: string, concept: string | null = null): WordCardModel | null => {
    const X = rt.UI.C?.lang[code],
      lx = X?.lex[lex];
    if (!X || !lx) return null;
    const c = rt.N.wordCard(C(), L(), code, lex, { concept }),
      profile = lx['profile'] as { notes?: unknown[] } | undefined;
    const chips = [
      rt.STATE_LABEL[c.state] ?? c.state,
      c.frequency,
      c.status && c.status !== 'current' ? codeWord('lang.expl.status.', c.status) : null,
      ...c.register.map(r => codeWord('lc.expl.reg.', r)),
      c.connotation && c.connotation !== 'neutral' && CONNOTATION[c.connotation] ? rt.LT('lang.card.conn.' + c.connotation) : null,
      c.intensity ? rt.LT('lang.card.strength', { dots: '●'.repeat(c.intensity) + '○'.repeat(5 - c.intensity) }) : null,
    ].filter((x): x is string => !!x);
    const hasParams = c.params.length > 0;
    return {
      code,
      lex,
      lemma: lx.lemma,
      gloss: c.gloss,
      explainLang: C().explainLang,
      chips,
      params: hasParams ? paramRows(code, c.params) : null,
      parts: c.parts.map(([k, v]) => [k, v, FOREIGN.test(v)] as const),
      deep: DEEP_DATA(lx) && !inSession() ? `#/deep/${code}/${encodeURIComponent(lex)}` : null,
      feeling: c.feeling ? T.md(c.feeling, code) : null,
      sections: c.sections
        .filter(s => !(s.key === 'facade' && hasParams))
        .map(s => section(code, s))
        .filter((s): s is CardSection => !!s),
      notes: T.notes(profile?.notes, code),
      extras: rt.polyWordExtras(code, lex),
      synonymsNone: c.synonymsNone,
      little: c.hasProfile ? null : gloss(code, lex),
    };
  };

  const compare = (cid: string): CompareRow[] =>
    C().languages.map(code => {
      const X = rt.LX(code),
        lids = X.byConcept[cid] ?? [],
        first = lids[0] ? rt.N.wordCard(C(), L(), code, lids[0], {}) : null,
        absent = (X['absent'] as Record<string, { use?: string } | undefined>)[cid];
      const ex = first ? ((first as unknown as { examples: { text: string; tr?: string }[] }).examples[0] ?? null) : null;
      return {
        code,
        flag: rt.info(code).flag,
        label: rt.info(code).label,
        absent: absent ? absent.use || rt.LT('lang.card.noWordShort') : null,
        words: lids.map(id => ({ lemma: X.lex[id]?.lemma ?? id, lex: id })),
        params: first
          ? first.params.length && lids[0]
            ? (paramLine(code, lids[0]) ?? '')
            : first.parts
                .slice(0, 2)
                .map(p => `${p[0]}: ${p[1]}`)
                .join(' · ')
          : '',
        example: ex ? { text: ex.text, tr: ex.tr ?? '' } : null,
      };
    });

  return { card, paramRows, paramLine, tile, pic, compare, codeWord, regWords, gloss, inSession };
}
