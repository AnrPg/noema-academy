/**
 * The words of the open course as the learner sees them (formerly engine/lang/00_base.js): a concept's picture, a foreign
 * word with its reading (D23, D24), a bank sentence word by word, the card of a word over the page, the words of a run the
 * course knows (they open their card), the words met before they are learned (D20) and what a word means. Part of the
 * course runtime of the page (base.ts builds it; the adapter's modules read it as `rt.<name>`).
 */
import type { WordToken, WordView } from '../../ports/lang-screens/course.ts';
import type { BaseWin, PageRuntime } from './base.ts';
import type { LegacyLangData, LegacyLexeme, LegacySentence } from './runtime.ts';

/** A token of langcore's tokenize: a word with its matches (or its parts), or punctuation (p). */
interface Tok {
  readonly t: string;
  readonly p?: boolean;
  readonly unknown?: boolean;
  readonly matches?: readonly { readonly l: string }[];
  readonly parts?: readonly { readonly t: string; readonly matches?: readonly { readonly l: string }[] }[];
}
/** What this part uses of engine/langcore.js. */
declare module './runtime.ts' {
  interface LangCore {
    nfc(s: string): string;
    stripMarks(code: string, s: string): string;
    romanize(code: string, text: string): string | null | undefined;
    tokenize(C: unknown, code: string, text: string): readonly Tok[] | null | undefined;
  }
}
/** A lexeme with the members this part reads. */
type Lex = LegacyLexeme & {
  readonly id?: string;
  readonly pinyin?: string;
  readonly translit?: string;
  readonly senses?: readonly string[];
  readonly role?: string;
};
/** A language of the course with the members this part reads. */
type LangX = LegacyLangData & {
  readonly lex: Readonly<Record<string, Lex | undefined>>;
  readonly forms: Iterable<readonly [string, readonly { readonly l: string }[]]>;
  readonly language: {
    readonly script?: string;
    readonly romanization?: unknown;
    readonly dir?: string;
    readonly tokenJoin?: string;
  };
};
/** A concept of the course with its picture. */
interface Concept {
  readonly gloss: string;
  readonly subgroup?: string;
  readonly media?: string;
}
interface Media {
  readonly file: string;
  readonly alt?: string;
  readonly credit?: string;
  readonly license?: string;
}

/** The marks of a letter that only double or close it (left aside when two spellings are compared). */
export const NO_VOWEL = /[\u0651\u0652\u0670\u05BC\u05BD\u05BF\u05C1\u05C2]/gu;
/** Punctuation that sticks to the word before it. */
const STICKS = /^[.,!?;:،؟。，！？、)」]/;

/** Two spellings of a word agree: the same letters, and where both carry vowel marks the same vowels (the marks of the last
 *  letter — the case ending — and the marks that only double or close a letter left aside). كِتَاب agrees with كِتَابٌ, كَتَبَ not
 *  with كُتُب. */
export function sameWord(strip: (t: string) => string, nfc: (t: string) => string, a: string, b: string): boolean {
  if (strip(a) !== strip(b)) return false;
  const cells = (t: string): string[] => {
    const out: string[] = [];
    for (const ch of nfc(t)) {
      if (/\p{M}/u.test(ch)) {
        if (out.length) out[out.length - 1] = (out[out.length - 1] ?? '') + ch.replace(NO_VOWEL, '');
      } else out.push('');
    }
    return out;
  };
  const x = cells(a),
    y = cells(b);
  return x.every((v, i) => {
    const w = y[i];
    return i === x.length - 1 || !v || !w || Array.from(v).sort().join('') === Array.from(w).sort().join('');
  });
}

/** The words' part of the runtime. */
export function wordTools(rt: PageRuntime, win: BaseWin) {
  const doc = win.document;
  const N = (): PageRuntime['N'] => rt.N;
  const X = (code: string): LangX => rt.LX(code) as LangX;
  const concepts = (): Readonly<Record<string, Concept | undefined>> => rt.UI.C?.concepts ?? {};
  const prefs = (): Record<string, unknown> => rt.UI.prefs;

  const conceptEmoji = (cid: string): string => rt.SUB_EMOJI[concepts()[cid]?.subgroup ?? ''] ?? '🔹';
  /** The picture of a concept (core/media, docs/LANGUAGES.md §4.3) — its emoji when it has none or the file can't be loaded. */
  function conceptPic(cid: string, cls = 'lx-temoji'): HTMLElement {
    const con = concepts()[cid],
      data = rt.UI.C?.data as { readonly media?: Readonly<Record<string, Media | undefined>>; readonly mediaBase?: string } | undefined,
      m = con?.media ? data?.media?.[con.media] : undefined;
    const emo = rt.h('span', { class: cls }, conceptEmoji(cid));
    if (!m || !con) return emo;
    const img = rt.h('img', {
      class: cls + ' lx-pic',
      src: (data?.mediaBase ?? '') + m.file,
      alt: m.alt || con.gloss,
      loading: 'lazy',
      title: `📷 ${m.credit ?? ''} · ${m.license ?? ''}`,
    });
    img.addEventListener('error', () => {
      img.replaceWith(emo);
    });
    return img;
  }

  /** D24: how a written word is read, in Latin letters: the stored romanization of its lexeme when the text is its lemma, pinyin
      for Chinese words, else rules for pointed Hebrew / vowelled Arabic (langcore romanize); null where the language has none. */
  function romanTok(code: string, text: string, lexId: string | null): string | null {
    const lang = X(code),
      lj = lang.language;
    if (lj.script === 'Latn' || !lj.romanization) return null;
    const lx = lexId ? lang.lex[lexId] : undefined,
      nt = N().nfc(text);
    if (lx && code === 'zh') return lx.pinyin ? lx.pinyin.replace(/\s+/g, '') : null;
    if (lx?.translit && (N().nfc(lx.lemma || '') === nt || (!/\p{M}/u.test(nt) && N().stripMarks(code, lx.lemma || '') === nt)))
      return lx.translit; // the lemma, or its plain spelling
    return N().romanize(code, nt) || lx?.translit || null;
  }
  /** The learner's setting, but always until the letters are known (§5.5). */
  const wantRoman = (code: string): boolean => prefs()['translit'] !== false || rt.needTranslit(code);
  /** D23: does a studied language have a line under its foreign words (transliteration / pinyin)? Then the lesson's Aa· switch shows it. */
  const hasTranslit = (): boolean =>
    rt.activeLangs().some(c => {
      const l = X(c).language;
      return l.script !== 'Latn' && !!l.romanization;
    });
  /** D23: show or hide that line (the switch on a lesson's page, src/ui/screens/languages/lang-lesson-head.ts). */
  function setTranslit(on: boolean): void {
    prefs()['translit'] = on;
    prefs()['pinyin'] = on;
    rt.save();
    doc.body.classList.toggle('lx-nohelp', !on);
    if (!doc.querySelector('.lx-session')) rt.render();
  }
  /** The text of a word as it should be shown: all its marks, fewer as the word becomes known ("fading"), or none. force = 'full'
      for drills about the marks. */
  const shownMarks = (c: string, text: string, lex: unknown, force?: string | null): string => {
    const id = lex ? ((lex as { id?: string }).id ?? (typeof lex === 'string' ? lex : null)) : null;
    return win.NoemaCore.languages.translit.shown(rt.UI.C, rt.UI.L, rt.UI.prefs, c, text, id || null, force);
  };
  /** Until the letter stage is complete, Arabic and Hebrew words show their transliteration (§5.5). */
  const needTranslit = (c: string): boolean => win.NoemaCore.languages.translit.needs(rt.UI.C, rt.UI.L, c);

  /** A foreign word as the learner should see it: right font and direction; vowel marks on/off; transliteration or pinyin under
      it; its words open their cards — noema-lang-word (src/ui/screens/languages/lang-word.ts, answered by the course port's word,
      course.ts). It holds the plain text until it is drawn; 🔊 everywhere: data-say is the stored text, not the faded display
      (noema-lang-speakers adds the buttons). */
  function word(
    code: string,
    text: string | null | undefined,
    {
      lex = null,
      cls = '',
      sub = true,
      marks = null,
      plain = false,
    }: { lex?: unknown; cls?: string; sub?: boolean; marks?: string | null; plain?: boolean } = {},
  ): HTMLElement {
    const e = doc.createElement('noema-lang-word'),
      t = text ?? '',
      id = lex ? ((lex as { id?: string }).id ?? '') : '';
    Object.assign(e, { port: rt.coursePort(), code, text: t, lex: id, cls: cls || '', sub, marks: marks || '', plain });
    e.append(text == null ? '' : shownMarks(code, t, lex, marks));
    if (text != null) {
      e.dataset['say'] = N().nfc(t);
      e.dataset['sayl'] = code;
    }
    return e;
  }
  /** The word as the element draws it (the course port's word): its marks, its reading under it, the words of the run when they may link. */
  function wordView(
    code: string,
    text: string,
    {
      lex = null,
      sub = true,
      marks = null,
      link = false,
      quiet = false,
    }: { lex?: string | null; sub?: boolean; marks?: string | null; link?: boolean; quiet?: boolean } = {},
  ): WordView | null {
    const lang = rt.UI.C?.lang[code] as LangX | undefined;
    if (!lang) return null;
    const lx = (lex && lang.lex[lex]) || null,
      t = text;
    let help: WordView['help'] = null;
    if (sub && lx) {
      if (code === 'zh')
        help =
          prefs()['pinyin'] !== false && lx.pinyin && t === lx.lemma
            ? { text: lx.pinyin.replace(/\s+/g, ''), lang: 'zh-Latn-pinyin' }
            : null;
      else if (prefs()['translit'] !== false || needTranslit(code)) {
        // always until the letters are known (§5.5)
        const r = romanTok(code, t, lx.id ?? lex);
        help = r ? { text: r, lang: 'und-Latn' } : null;
      }
    }
    const shown = shownMarks(code, t, lx, marks);
    let run: WordView['run'] = null;
    if (link && t.trim()) {
      const toks = runTokens(code, t, { quiet: quiet || !!help || !wantRoman(code) }); // the word's own box already has its reading
      run = {
        title: rt.info(code).label + (toks?.some(k => k.lex) ? '' : ' · ' + rt.LT('lang.prod.notInCourseTitle')), // what the coloured underline means; no card to open
        tokens: toks ?? [{ text: shown }],
      };
    }
    return { lang: code, dir: lang.language.dir === 'rtl' ? 'rtl' : 'ltr', shown, help, run };
  }

  /** A bank sentence, word by word: every word shows its meaning on hover and opens its card on tap; unknown words carry 🆕. */
  function sentenceView(c: string, s0: unknown, unknown: readonly string[] = []): HTMLElement {
    const s = s0 as (Partial<LegacySentence> & { readonly text?: string }) | null | undefined;
    if (!s?.tokens) {
      const e = word(c, s?.text ?? '', { sub: false });
      if (s?.text) {
        e.dataset['say'] = s.text;
        e.dataset['sayl'] = c;
      }
      return e;
    }
    const lang = X(c),
      un = new Set(unknown),
      parts: { t: string; el: HTMLElement }[] = [];
    for (const k of s.tokens) {
      const l =
        k.l ||
        (k.parts ?? [])
          .map(p => p.l)
          .filter((x): x is string => !!x && !!lang.lex[x])
          .slice(-1)[0];
      if (k.p || !l || !lang.lex[l]) {
        const rm0 = !k.p && wantRoman(c) && /\p{M}/u.test(k.t) ? N().romanize(c, N().nfc(k.t)) : null; // not in the course: still read by rule (Hebrew / Arabic with vowel marks)
        parts.push({
          t: k.t,
          el: rm0
            ? rt.h('ruby', { class: 'lx-ru', lang: c }, k.t, rt.h('rt', { class: 'lx-help', lang: 'und-Latn', dir: 'ltr' }, rm0))
            : rt.h('span', { lang: c }, k.t),
        });
        continue;
      }
      const isNew = un.has(l),
        rm = wantRoman(c) ? romanTok(c, k.t, l) : null;
      const el = rt.h(
        rm ? 'ruby' : 'span',
        {
          class: 'lx-w lx-tok' + (isNew ? ' lx-new' : ''),
          lang: c,
          title: (isNew ? '🆕 ' : '') + gloss(c, l),
          tabindex: '0',
          onclick: (e: Event) => {
            e.stopPropagation();
            wordPopup(c, l);
          },
        },
        shownMarks(c, k.t, lang.lex[l]),
        rm ? rt.h('rt', { class: 'lx-help', lang: 'und-Latn', dir: 'ltr' }, rm) : null,
      );
      parts.push({ t: k.t, el });
    }
    const sp = lang.language.tokenJoin !== 'none';
    const e = rt.h(
      'span',
      { class: 'lx-sent', lang: c, dir: lang.language.dir || 'ltr' },
      ...parts.flatMap((p, i) => (i && sp && !STICKS.test(p.t) ? [' ', p.el] : [p.el])),
    );
    if (s.text) {
      e.dataset['say'] = s.text;
      e.dataset['sayl'] = c;
    }
    return e;
  }
  /** The card of a word over the page (translation first, then everything about it). */
  function wordPopup(c: string, lid: string): void {
    doc.querySelector('.lx-pop')?.remove();
    const pop: HTMLElement = rt.h(
      'div',
      {
        class: 'lx-pop',
        role: 'dialog',
        onclick: (e: Event) => {
          if (e.target === pop) pop.remove();
        },
      },
      rt.h(
        'div',
        { class: 'lx-popbox' },
        rt.h(
          'div',
          { class: 'row' },
          rt.h('b', {}, gloss(c, lid)),
          rt.h(
            'button',
            {
              class: 'btn ghost small',
              onclick: () => {
                pop.remove();
              },
            },
            '✕',
          ),
        ),
        rt.wordsEl('noema-lang-wordcard', { code: c, lex: lid, concept: '' }),
      ),
    );
    doc.body.append(pop);
  }

  const formsMemo = new WeakMap<LangX, Map<string, string[]>>();
  /** A word of the course → every way the course writes it (its lemma and its forms; runTokens). */
  function formsOf(lang: LangX, l: string): string[] {
    let m = formsMemo.get(lang);
    if (!m) {
      m = new Map();
      for (const [f, ms] of lang.forms)
        for (const x of ms) {
          const have = m.get(x.l);
          if (have) have.push(f);
          else m.set(x.l, [f]);
        }
      formsMemo.set(lang, m);
    }
    return [lang.lex[l]?.lemma, ...(m.get(l) ?? [])].filter((x): x is string => !!x);
  }
  /** The words of a course language anywhere on screen: the one of several readings written exactly so, else the one whose
   *  spelling agrees (vowel marks included), else the first; a vocalized spelling that agrees with none (كَتَبَ “he wrote” against
   *  كُتُب “books”) stays plain. */
  function wordOf(code: string, lang: LangX, t: string, matches: readonly { readonly l: string }[]): string | null {
    const ls = [...new Set(matches.map(m => m.l))].filter(l => lang.lex[l]);
    if (!ls.length) return null;
    const nt = N().nfc(t),
      lemmaIs = (l: string): boolean => N().nfc(lang.lex[l]?.lemma || '') === nt;
    if (!/\p{M}/u.test(nt)) return ls.find(lemmaIs) ?? ls.find(l => N().stripMarks(code, lang.lex[l]?.lemma || '') === nt) ?? ls[0] ?? null;
    const same = (a: string, b: string): boolean =>
      sameWord(
        x => N().stripMarks(code, x),
        x => N().nfc(x),
        a,
        b,
      );
    const ok = ls.filter(l => formsOf(lang, l).some(f => /\p{M}/u.test(f) && same(nt, f))); // the unvocalized keys of the form index agree with anything
    return ok.find(lemmaIs) ?? ok[0] ?? null;
  }
  /** The words of a run the course knows (they open their card) and the words read by rule, with their readings, or null when
   *  nothing in it is a word (the run is shown whole). quiet: no readings (the word's own box already has one). */
  function runTokens(code: string, text: string, { quiet = false }: { quiet?: boolean } = {}): WordToken[] | null {
    const lang = X(code),
      s = N().nfc(text);
    let toks: readonly Tok[] | null | undefined;
    try {
      toks = N().tokenize(rt.UI.C, code, s);
    } catch (e) {
      win.NoemaCore.errors.report(e, { where: 'lang.base.tokenize', severity: 'warning' }); // shown whole
      return null;
    }
    if (!toks) return null;
    let kn: { readonly state: Readonly<Record<string, string>> } | null = null;
    const fresh = (l: string): boolean => {
      // D23: not taught to this learner yet
      const C = rt.UI.C,
        L = rt.UI.L;
      if (!C || !L) return false;
      try {
        kn ??= rt.N.known(C, L, code);
        return kn.state[l] === 'locked' || kn.state[l] === 'ready';
      } catch (e) {
        win.NoemaCore.errors.report(e, { where: 'lang.base.known', severity: 'warning' });
        return false;
      }
    };
    const parts: WordToken[] = [];
    let at = 0;
    const plainText = (x: string): void => {
      parts.push({ text: shownMarks(code, x, null) });
    };
    for (const k of toks) {
      if (k.p) continue;
      const i = s.indexOf(k.t, at);
      if (i < 0) return null;
      const last = k.parts ? k.parts[k.parts.length - 1] : k,
        l = k.unknown || !last ? null : wordOf(code, lang, last.t, last.matches ?? []);
      if (!l) {
        // not in the course: no card, but the learner still gets its reading (rule-based, Hebrew / Arabic)
        if (quiet || !/\p{L}/u.test(k.t) || !/\p{M}/u.test(k.t) || !N().romanize(code, N().nfc(k.t))) continue; // only words that carry their vowel marks can be read by rule
        if (i > at) plainText(s.slice(at, i));
        parts.push({ text: shownMarks(code, k.t, null), ruled: true, reading: romanTok(code, k.t, null) || undefined });
        at = i + k.t.length;
        continue;
      }
      if (i > at) plainText(s.slice(at, i));
      parts.push({
        text: shownMarks(code, k.t, lang.lex[l]),
        lex: l,
        reading: (quiet ? null : romanTok(code, k.t, l)) || undefined,
        fresh: fresh(l),
        gloss: gloss(code, l),
      });
      at = i + k.t.length;
    }
    if (!parts.length) return null;
    if (at < s.length) plainText(s.slice(at));
    return parts;
  }

  /** Words met before they were learned (D20): remembered per session, listed at the end of a lesson. */
  const metNew = new Map<string, { readonly c: string; readonly l: string }>();
  function noteNew(c: string, ids: readonly string[] | undefined): void {
    for (const l of ids ?? []) metNew.set(c + '|' + l, { c, l });
  }
  function newWordsList(title = '🆕 ' + rt.LT('lang.base.metBefore')): HTMLElement | null {
    if (!metNew.size) return null;
    const items = [...metNew.values()];
    return rt.h(
      'details',
      { class: 'lx-sec lx-newlist', open: true },
      rt.h('summary', {}, title, rt.h('span', { class: 'tiny' }, ' ' + rt.LNUM(items.length))),
      rt.h(
        'ul',
        { class: 'lx-list' },
        ...items.map(({ c, l }) =>
          rt.h(
            'li',
            {},
            rt.info(c).flag,
            ' ',
            rt.h(
              'button',
              {
                class: 'btn ghost small',
                onclick: () => {
                  wordPopup(c, l);
                },
              },
              X(c).lex[l]?.lemma ?? l,
            ),
            ' — ',
            gloss(c, l),
            rt.wordsEl('noema-lang-paramline', { code: c, lex: l }),
          ),
        ),
      ),
    );
  }
  /** What a word means, in the explanation language. */
  function gloss(code: string, lid: string): string {
    const x = X(code).lex[lid],
      c = (x?.senses ?? [])[0];
    return c ? concepts()[c]?.gloss || c : x?.role || '';
  }

  return {
    conceptPic,
    romanTok,
    wantRoman,
    hasTranslit,
    setTranslit,
    shownMarks,
    needTranslit,
    word,
    wordView,
    sentenceView,
    wordPopup,
    runTokens,
    metNew,
    noteNew,
    newWordsList,
    gloss,
  };
}
