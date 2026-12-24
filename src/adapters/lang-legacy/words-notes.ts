/**
 * R1 / R2 over the older course runtime (formerly engine/lang/46_notes.js, its models): a text in the Markdown subset as
 * blocks with its foreign runs found (langcore noteMarkdown), the comparison notes of a place as the three sections
 * (langcore contrastFor for the learner on screen), and the runs of Arabic, Hebrew and Chinese script in a mixed text.
 */
import type { Md, MdBlock, MdInline, NoteGroup, NotesModel, Rich, RichPart } from '../../ports/lang-screens/words.ts';
import type { LegacyLangRuntime } from './runtime.ts';

/** langcore's Markdown blocks (noteMarkdown). */
type RawInl = { t: 'text'; s: string } | { t: 'b' | 'i'; c: RawInl[] };
type RawBlock =
  | { t: 'p'; lines: RawInl[][] }
  | { t: 'ul' | 'ol'; start: number; items: { lines: RawInl[][]; ex: RawInl[][] }[] }
  | { t: 'ex'; inl: RawInl[] };
interface RawGroup {
  for: string;
  lang?: string | null;
  kind?: string;
  name?: string;
  via?: string;
  level?: string;
  notes: { for: string; rel?: string; ai?: boolean; text: string }[];
  seeAlso?: { lang: string; fn?: string; note?: string }[];
}
interface RawContrast {
  yours?: RawGroup[];
  learning?: RawGroup[];
  others?: RawGroup[];
}

declare module './runtime.ts' {
  interface LegacyLangRuntime {
    /** the learner's native language (D19): null until it is known */
    nativeL(): { readonly code?: string; readonly name?: string } | null;
    /** a learner's language (or a group of languages: type:…, family:…) by name */
    langName(code: string): string;
    capFirst(s: string): string;
  }
  interface LangCore {
    noteMarkdown(text: string): RawBlock[];
    speaksOf(knows: unknown, native: unknown): unknown[];
    contrastFor(notes: readonly unknown[], native: unknown, opts: Record<string, unknown>): RawContrast;
  }
}

/** [script, its letters, the language a run of it is in (f: the language the note speaks about)] */
const RUN_SCRIPTS: readonly [string, RegExp, (f: string | null, run: string) => string][] = [
  ['he', /[\u0590-\u05ff\ufb1d-\ufb4f]/, () => 'he'],
  ['ar', /[\u0600-\u06ff\u0750-\u077f\ufb50-\ufdff\ufe70-\ufeff]/, f => (f === 'fa' || f === 'ur' ? f : 'ar')],
  [
    'cjk',
    /[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff\u3000-\u303f\uff00-\uffef]/,
    (f, run) => (/[\u3040-\u30ff]/.test(run) || f === 'ja' ? 'ja' : 'zh'),
  ],
  ['el', /[\u0370-\u03ff\u1f00-\u1fff]/, () => 'el'],
  ['cyr', /[\u0400-\u04ff]/, f => (f && ['ru', 'uk', 'bg', 'sr'].includes(f) ? f : 'ru')],
  ['deva', /[\u0900-\u097f]/, f => (f === 'hi' || f === 'mr' ? f : 'hi')],
];
const RUN_RE = new RegExp(
  RUN_SCRIPTS.map(([, r]) => {
    const c = r.source;
    return `${c}+(?:[\\s\\u0300-\\u036F'’]*${c}+)*`;
  }).join('|'),
  'g',
);
const RTL = new Set(['he', 'ar', 'fa', 'ur']);
const EXPL_SCRIPT: Readonly<Record<string, string>> = {
  he: 'he',
  ar: 'ar',
  fa: 'ar',
  zh: 'cjk',
  ja: 'cjk',
  el: 'el',
  ru: 'cyr',
  uk: 'cyr',
  bg: 'cyr',
  hi: 'deva',
};
/** wordsIn: the runs of Arabic, Hebrew or Chinese script in a text of the course. */
const WORDS_IN =
  /([\u0590-\u05ff\ufb1d-\ufb4f]+(?:[\s\u0590-\u05ff\ufb1d-\ufb4f]*[\u0590-\u05ff\ufb1d-\ufb4f])?|[\u0600-\u06ff\u0750-\u077f\ufb50-\ufdff\ufe70-\ufeff]+(?:[\s\u0600-\u06ff\u0750-\u077f\ufb50-\ufdff\ufe70-\ufeff]*[\u0600-\u06ff\u0750-\u077f\ufb50-\ufdff\ufe70-\ufeff])?|[\u3400-\u9fff\uf900-\ufaff\u3000-\u303f\uff00-\uffef]+)/g;

export interface NotesTools {
  /** a mixed text: every run of another script in its language (forLang: the language the text speaks about) */
  runs(text: string, forLang?: string | null): Rich;
  /** wordsIn: the Arabic, Hebrew, Chinese runs of a course text */
  rich(text: string): Rich;
  md(text: string, forLang?: string | null): Md;
  notes(notes: readonly unknown[] | undefined, page: string | null, seeAlso?: readonly unknown[]): NotesModel;
  /** a language's own name (its endonym), else its name in the UI language */
  endonym(code: string): string;
}

export function notesTools(rt: LegacyLangRuntime): NotesTools {
  const course = rt.UI;
  const inCourse = (code: string): boolean => !!course.C?.lang[code];
  const runs = (text: string, forLang: string | null = null): Rich => {
    const s = text,
      out: RichPart[] = [],
      skip = EXPL_SCRIPT[(course.C?.explainLang ?? 'en').split('-')[0] ?? 'en'] ?? null;
    let last = 0;
    for (const m of s.matchAll(RUN_RE)) {
      const run = m[0],
        sc = RUN_SCRIPTS.find(([, r]) => r.test(run[0] ?? ''));
      if (!sc || sc[0] === skip) continue;
      if (m.index > last) out.push(s.slice(last, m.index));
      const code = sc[2](forLang, run);
      out.push({ run, lang: code, course: inCourse(code), dir: RTL.has(code) ? 'rtl' : 'ltr' });
      last = m.index + run.length;
    }
    if (last < s.length) out.push(s.slice(last));
    return out;
  };
  const rich = (text: string): Rich => {
    const s = text,
      out: RichPart[] = [];
    let last = 0;
    for (const m of s.matchAll(WORDS_IN)) {
      if (m.index > last) out.push(s.slice(last, m.index));
      const run = m[0],
        code = /[\u0590-\u05ff\ufb1d-\ufb4f]/.test(run)
          ? 'he'
          : /[\u0600-\u06ff\u0750-\u077f\ufb50-\ufdff\ufe70-\ufeff]/.test(run)
            ? 'ar'
            : 'zh';
      out.push({ run, lang: code, course: inCourse(code), dir: code === 'zh' ? 'ltr' : 'rtl' });
      last = m.index + run.length;
    }
    if (last < s.length) out.push(s.slice(last));
    return out;
  };
  const md = (text: string, forLang: string | null = null): Md => {
    const inl = (list: readonly RawInl[]): MdInline[] =>
      list.map(x => (x.t === 'text' ? { t: 'text', runs: runs(x.s, forLang) } : { t: x.t, c: inl(x.c) }));
    const block = (b: RawBlock): MdBlock =>
      b.t === 'p'
        ? { t: 'p', lines: b.lines.map(inl) }
        : b.t === 'ex'
          ? { t: 'ex', inl: inl(b.inl) }
          : { t: b.t, start: b.start, items: b.items.map(it => ({ lines: it.lines.map(inl), ex: it.ex.map(inl) })) };
    return { blocks: rt.N.noteMarkdown(text).map(block) };
  };
  const endonym = (code: string): string => {
    try {
      const n = new Intl.DisplayNames([code], { type: 'language' }).of(code);
      if (n && n.toLowerCase() !== code.toLowerCase()) {
        const first = String.fromCodePoint(n.codePointAt(0) ?? 32);
        return first.toLocaleUpperCase(code) + n.slice(first.length);
      }
    } catch {
      return rt.capFirst(rt.langName(code)); // not a language Intl knows: its name in the UI language
    }
    return rt.capFirst(rt.langName(code));
  };
  const groupName = (key: string): string => {
    const [k, v] = key.split(':'),
      types = (course.C?.data['typology'] as { types?: { id: string; name: string }[] } | undefined)?.types ?? [];
    const t = k === 'type' ? types.find(x => x.id === v) : undefined;
    return t ? t.name : rt.langName(key);
  };
  const group = (g: RawGroup, sec: string, fid: string | null): NoteGroup => {
    const code = g.kind === 'lang' ? (g.lang ?? null) : null,
      main = code ? endonym(code) : g.kind === 'name' ? rt.capFirst(g.name ?? g.for) : groupName(g.for);
    const ui = code ? rt.capFirst(rt.langName(code)) : '',
      sub = g.via ? groupName(g.via) : ui && ui.toLowerCase() !== main.toLowerCase() ? ui : null;
    const fnTitle = (fn: string): string => course.C?.functions[fn]?.title ?? fn;
    return {
      for: g.for,
      kind: g.kind ?? 'lang',
      lang: code,
      flag: sec === 'learning' && code ? rt.info(code).flag : null,
      name: main,
      sub,
      level: g.level ?? null,
      notes: g.notes.map(n => ({ for: n.for, rel: n.rel ?? null, ai: !!n.ai, text: md(n.text, code) })),
      seeAlso: g.seeAlso
        ? g.seeAlso.map(x => {
            const fn = x.fn ?? fid ?? '';
            return {
              lang: x.lang,
              href: inCourse(x.lang) ? `#/fn/${encodeURIComponent(fn)}/${x.lang}` : null, // D21: a language not studied has no page now
              title: fnTitle(fn),
              note: x.note ? md(x.note, x.lang) : null,
            };
          })
        : null,
    };
  };
  const notes = (list: readonly unknown[] | undefined, page: string | null, seeAlso: readonly unknown[] = []): NotesModel => {
    const native = rt.nativeL();
    if (!native) return { yours: [], learning: [], others: [] }; // §2.2: no comparison until the native language is known
    const r = rt.N.contrastFor(list ?? [], native, {
      speaks: rt.N.speaksOf(rt.UI.L?.settings['knows'], native),
      learning: rt.UI.L ? rt.activeLangs() : [],
      page,
      seeAlso,
    });
    return {
      yours: (r.yours ?? []).map(g => group(g, 'yours', null)),
      learning: (r.learning ?? []).map(g => group(g, 'learning', null)),
      others: (r.others ?? []).map(g => group(g, 'others', null)),
    };
  };
  return { runs, rich, md, notes, endonym };
}
