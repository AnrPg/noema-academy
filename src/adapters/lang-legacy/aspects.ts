/**
 * The aspects of a language (D29, docs/LANGUAGE_RULES.md): the sides of a language one studies — sounds, writing, grammar,
 * meaning, use, idioms, etymology, culture … A grammar point belongs to one by its category (morphology and syntax are both
 * grammar: aspectOf, base.ts); the others are read from what the word profiles hold (etymology, phrases, fun
 * facts, registers). Each lesson's grammar card carries its aspect as a label; #/aspects/<code>/<aspect> is the page of one
 * (CoursePort.aspect, src/ui/screens/languages/lang-aspect.ts). Over the older course runtime (moved from 13_aspects.js).
 */
import type { AspectEntry, AspectPage, AspectPart, PointTile } from '../../ports/lang-screens/course.ts';
import { mdView, type PortsNow } from './parts.ts';
import type { LegacyCourse, LegacyLangRuntime, LegacyLexeme } from './runtime.ts';
import { CONNOTATION, cardTools } from './words-card.ts';
import { notesTools } from './words-notes.ts';

declare module './runtime.ts' {
  interface LegacyLangRuntime {
    /** the aspect of a grammar function by its category, or null (base.ts: the language's home reads it too) */
    aspectOf(fn: string): string | null;
  }
}

/** The order of the aspects a lesson's grammar cards follow. */
const ASPECT_ORDER = ['sounds', 'grammar', 'meaning', 'use'];
/** The phrases of a profile that are idioms (how a language is used) and folk sayings (its culture). */
const PHRASE_IDIOM = ['idiom', 'fixed expression', 'colloquial', 'slang'],
  PHRASE_FOLK = ['proverb', 'saying'];
interface ProfileItem {
  readonly kind?: string;
  readonly [key: string]: unknown;
}
/** What the word profiles hold, in parts: the section of the card and which of its items belong ('registers' reads the words
    that are not plain neutral everyday ones). */
const PROFILE_PARTS: Readonly<Record<string, { readonly sec: string | null; readonly keep?: (it: ProfileItem) => boolean }>> = {
  idioms: { sec: 'phrases', keep: it => PHRASE_IDIOM.includes(it.kind ?? '') },
  registers: { sec: null },
  sayings: { sec: 'phrases', keep: it => PHRASE_FOLK.includes(it.kind ?? '') },
  facts: { sec: 'funFacts', keep: () => true },
  etymology: { sec: 'etymology', keep: () => true },
};
/** The aspect pages: grammar points of the aspect (by category), then these parts. Idioms belong to how a language is used;
    proverbs and fun facts to its culture. */
const PAGE_PARTS: Readonly<Record<string, readonly string[]>> = {
  use: ['idioms', 'registers'],
  culture: ['sayings', 'facts'],
  etymology: ['etymology'],
};
/** The aspects that have a page of their own. */
export const ASPECT_PAGES = ['sounds', 'writing', 'grammar', 'meaning', 'use', 'etymology', 'culture'];
const KNOWN_TAGS = [
  'Mood',
  'Number',
  'Case',
  'Tense',
  'Voice',
  'Degree',
  'Person',
  'Aspect',
  'Possession',
  'Polarity',
  'Tone',
  'Politeness',
  'Gender',
  'Definiteness',
  'Deixis',
];
const FACETS: Readonly<Record<string, readonly string[]>> = { idioms: ['reg'], registers: ['reg', 'conn', 'status'] };

interface Fn {
  readonly title: string;
  readonly category?: string;
  readonly tags?: readonly string[];
  readonly level?: string;
  readonly after?: readonly string[];
}

export interface AspectTools {
  /** where a grammar point's aspect stands among the aspects (a lesson's cards follow it) */
  aspectRank(fn: string): number;
  /** the label of a grammar card: its aspect, and for grammar whether it is about the forms of words or about sentences */
  aspectText(fn: string): string;
  /** the page of one aspect of language c (null: no such aspect; c not a language of the course: the one on screen) */
  aspectPage(code: string, aspect: string): AspectPage | null;
  /** folds a text as the search does */
  fold(text: string): string;
}

/** Where a grammar point's aspect stands among the aspects (a lesson's cards follow it). */
export function aspectRank(rt: LegacyLangRuntime, fid: string): number {
  const i = ASPECT_ORDER.indexOf(rt.aspectOf(fid) ?? '');
  return i < 0 ? ASPECT_ORDER.length : i;
}
/** The label of a grammar card: its aspect, and for grammar whether it is about the forms of words or about sentences. */
export function aspectText(rt: LegacyLangRuntime, fid: string): string {
  const a = rt.aspectOf(fid),
    cat = (rt.UI.C?.functions[fid] as Fn | undefined)?.category;
  return a
    ? rt.LT('lang.aspect.' + a) + (a === 'grammar' ? ' · ' + rt.LT('lang.aspect.' + (cat === 'syntax' ? 'syntax' : 'morphology')) : '')
    : '';
}

/** What the aspect pages use of the page: the document the notes are drawn for, the search's folding of a text. */
export interface AspectPageDeps {
  readonly doc: Document;
  fold(text: string): string;
}

/** md: a note in the Markdown subset (parts.ts mdView; a fake in the tests). */
export function aspectTools(
  rt: LegacyLangRuntime,
  P: PortsNow,
  page: AspectPageDeps,
  md: (text: unknown, o: { forLang: string; inline: boolean }) => Node = (text, o) => mdView(page.doc, P(), text, o),
): AspectTools {
  const doc = page.doc,
    fold = (t: string): string => page.fold(t);
  const C = (): LegacyCourse => {
    if (!rt.UI.C) throw new Error('no course is open');
    return rt.UI.C;
  };
  const K = cardTools(rt, notesTools(rt), P, doc);
  const facetLabel = (f: string, v: string): string =>
    f === 'reg'
      ? K.regWords(v)
      : f === 'conn'
        ? (CONNOTATION[v] ?? '') + ' ' + rt.LT('lang.card.conn.' + v)
        : K.codeWord('lang.expl.status.', v);

  /** One entry of a profile aspect as the page draws it: the word, then what the profile says. */
  function entry(c: string, id: string, lx: LegacyLexeme, key: string, it: Record<string, unknown>): AspectEntry {
    const str = (k: string): string => {
      const v = lx[k];
      return typeof v === 'string' ? v : '';
    };
    const base = {
      lex: id,
      lemma: lx.lemma,
      href: rt.toHash('#/w/' + c + '/' + encodeURIComponent(id)),
      hay: fold(lx.lemma + ' ' + str('translit') + ' ' + str('pinyin') + ' ' + JSON.stringify(it)),
    };
    if (key === 'use') {
      const regs = it['regs'] as string[],
        conn = it['conn'] as string | undefined,
        status = it['status'] as string | undefined;
      return {
        ...base,
        kind: 'use',
        meta: { reg: regs, conn: conn && conn !== 'neutral' ? [conn] : [], status: status && status !== 'current' ? [status] : [] },
        gloss: rt.gloss(c, id),
        badges: [
          regs.length ? { cls: 'reg', text: K.regWords(regs) } : null,
          conn && conn !== 'neutral' ? { cls: '', text: facetLabel('conn', conn) } : null,
          status && status !== 'current' ? { cls: 'ctx', text: K.codeWord('lang.expl.status.', status) } : null,
        ].filter((b): b is { cls: string; text: string } => !!b),
      };
    }
    const reg = ([] as string[]).concat((it['register'] as string | string[] | undefined) ?? []);
    const meta = { reg: reg.filter(x => x !== 'neutral'), conn: [], status: [] };
    const opt = (k: string): Record<string, string> => {
      const v = it[k];
      return typeof v === 'string' && v ? { [k]: v } : {};
    };
    if (key === 'phrases')
      return {
        ...base,
        kind: 'phrase',
        meta,
        ...opt('text'),
        ...opt('tr'),
        ...opt('meaning'),
        ...opt('source'),
        badges: it['register'] ? [{ cls: 'reg', text: K.regWords(reg) }] : [],
      };
    if (key === 'etymology') return { ...base, kind: 'etymology', meta, ...opt('text'), ...opt('src') };
    return { ...base, kind: 'fact', meta, note: md(it, { forLang: c, inline: true }) };
  }

  /** The parts read from the word profiles (null: they are still loading). */
  function parts(c: string, keys: readonly string[]): AspectPart[] | null {
    if (!keys.length) return [];
    const X = rt.LX(c);
    if (!rt.UI.profiles && !Object.values(X.lex).some(x => x['profile'])) return null;
    const rows: Record<string, AspectEntry[]> = Object.fromEntries(keys.map(k => [k, []]));
    for (const [id, lx] of Object.entries(X.lex)) {
      let card;
      try {
        card = rt.N.wordCard(C(), rt.UI.L, c, id);
      } catch {
        continue; // a word langcore cannot describe has no entry here (its own card says why)
      }
      for (const k of keys) {
        const P = PROFILE_PARTS[k];
        const list = rows[k];
        if (!P || !list) continue;
        if (P.sec) {
          const sc = (card as unknown as { sections: readonly { key: string; items?: readonly ProfileItem[] }[] }).sections.find(
            x => x.key === P.sec,
          );
          for (const it of (sc?.items ?? []).filter(x => P.keep?.(x) ?? true)) list.push(entry(c, id, lx, P.sec, it));
        } else {
          const p = (lx['profile'] ?? {}) as { register?: string | string[]; connotation?: string; status?: string };
          const regs = ([] as string[]).concat(p.register ?? []).filter(x => x !== 'neutral');
          if (regs.length || (p.connotation && p.connotation !== 'neutral') || (p.status && p.status !== 'current'))
            list.push(entry(c, id, lx, 'use', { regs, conn: p.connotation, status: p.status }));
        }
      }
    }
    return keys.map(k => {
      const list = rows[k] ?? [];
      return {
        key: k,
        entries: list,
        facets: (FACETS[k] ?? [])
          .map(fc => ({
            facet: fc,
            values: [...new Set(list.flatMap(e => e.meta[fc] ?? []))]
              .filter(Boolean)
              .sort()
              .map(v => ({ v, label: facetLabel(fc, v) })),
          }))
          .filter(f => f.values.length >= 2),
      };
    });
  }

  return {
    aspectRank: fid => aspectRank(rt, fid),
    aspectText: fid => aspectText(rt, fid),
    fold,
    aspectPage(code, a) {
      const c = C().lang[code] ? code : (rt.UI.lang ?? '');
      if (!C().lang[c] || !ASPECT_PAGES.includes(a)) return null;
      const X = rt.LX(c),
        F = C().functions as Readonly<Record<string, Fn>>,
        order = C().order;
      const tile = (f: string): PointTile => ({ id: f, title: F[f]?.title ?? f });
      const fns = Object.keys(X.grammar)
        .filter(f => X.grammar[f] && X.grammar[f].status !== 'absent' && rt.aspectOf(f) === a)
        .sort((x, y) => order.indexOf(F[x]?.after?.[0] ?? '') - order.indexOf(F[y]?.after?.[0] ?? ''));
      let grammar: AspectPage['grammar'] = null;
      if (a === 'grammar' && fns.length) {
        // word forms by the feature they inflect (tense, number, case…), sentences by level
        const forms = fns.filter(f => F[f]?.category !== 'syntax'),
          sent = fns.filter(f => F[f]?.category === 'syntax');
        const tagOf = (f: string): string => KNOWN_TAGS.find(t => (F[f]?.tags ?? []).includes(t)) ?? 'other';
        const count = (t: string): number => forms.filter(f => tagOf(f) === t).length;
        const tags = [...new Set(forms.map(tagOf))].sort((x, y) => Number(x === 'other') - Number(y === 'other') || count(y) - count(x));
        grammar = {
          forms: tags.map(t => ({ tag: t, fns: forms.filter(f => tagOf(f) === t).map(tile) })),
          sentences: [...new Set(sent.map(f => F[f]?.level ?? ''))]
            .sort()
            .map(lv => ({ level: lv, fns: sent.filter(f => (F[f]?.level ?? '') === lv).map(tile) })),
        };
      }
      return {
        lang: rt.courseLang(c),
        aspect: a,
        grammar,
        points: a === 'grammar' ? [] : fns.map(tile),
        parts: parts(c, PAGE_PARTS[a] ?? []),
        views: a === 'writing' ? (X.language['script'] !== 'Latn' ? ['script', 'write'] : ['write']) : [],
      };
    },
  };
}
