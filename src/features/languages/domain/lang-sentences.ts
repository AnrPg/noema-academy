/**
 * The sentence bank and reading text (engine/langcore.js; docs/LANGUAGES.md §5.3, §7.2, §7.3): the sentences a learner can be
 * given (D20, D23), whether a grammar function can be trained now, and reading a text — the form index, prefix clitics (ar, he),
 * multi-word words, Chinese segmentation.
 */
import { codePoints, decapFirst, nfc, stripMarks } from './lang-basics.ts';
import { BANK_TYPES } from './lang-grammar-auto.ts';
import { known } from './lang-learner.ts';
import { knownSplit, ownSegmentation, type TextToken } from './lang-script.ts';
import type { Course, FormMatch, Known, KnownIds, Learner, Sentence } from './lang-types.ts';

export type { TextToken } from './lang-script.ts';

export interface SelectOptions {
  known?: KnownIds | Set<string> | null;
  functions?: readonly string[] | null;
  frame?: string | null;
  /** a number, or 'auto' = at most ⌈30 %⌉ of the sentence's words unknown to the learner (D20) */
  maxUnknown?: number | 'auto' | null;
  variants?: boolean;
}
/** A sentence for an exercise: the bank's sentence and its words the learner does not know yet. */
export type Selected = Sentence & { unknown: string[] };
/** Sentences for an exercise or an example: every word known, or at most maxUnknown unknown (a number, or 'auto' = at most
 *  ⌈30 %⌉ of the sentence's words, D20: every aspect but vocabulary trains with any vocabulary). Fewest unknown words first.
 *  opts: {known: Set, functions: [ids] (all of them), frame, maxUnknown = 0, variants = true} */
export function selectSentences(C: Course, code: string, opts: SelectOptions = {}): Selected[] {
  const X = C.lang[code];
  if (!X) throw new TypeError(`unknown language ${code}`);
  const K: KnownIds = opts.known || new Set<string>(),
    max = K.strict ? 0 : opts.maxUnknown || 0; // D23: in the foundations no unknown word, whatever the caller asks
  return X.sentences
    .filter(s => {
      if (opts.frame && s.frame !== opts.frame) return false;
      if (opts.variants === false && s.variantOf) return false;
      if ((opts.functions || []).some(f => !(s.functions || []).includes(f))) return false;
      return s.req.filter(l => !K.has(l)).length <= (max === 'auto' ? s.cap : max);
    })
    .map(s => ({ ...s, unknown: s.req.filter(l => !K.has(l)) }))
    .sort((a, b) => a.unknown.length - b.unknown.length);
}

export interface Feasibility {
  state: 'ready' | 'thin' | 'locked' | 'absent';
  reason?: string | undefined;
  sentences: number;
  needs: Record<string, [number, number]>;
  unlockBy: string[];
  usesBank?: boolean;
}
/** Can a function be trained now in this language? (§7.3) → {state: ready|thin|locked|absent, sentences, needs: {POS: [have, need]}, unlockBy: [node ids]} */
export function feasibility(
  C: Course,
  L: Learner,
  code: string,
  fid: string,
  opts: { minSentences?: number; k?: Known | null } = {},
): Feasibility {
  const X = C.lang[code];
  if (!X) throw new TypeError(`unknown language ${code}`);
  const g = X.grammar[fid],
    min = opts.minSentences || 12;
  if (!g) return { state: 'absent', reason: 'no realization file', sentences: 0, needs: {}, unlockBy: [] }; // i18n-ignore (an internal reason, not shown)
  if (g.status === 'absent') return { state: 'absent', reason: g.summary, sentences: 0, needs: {}, unlockBy: [] };
  const k = opts.k || known(C, L, code);
  const ok = selectSentences(C, code, { known: k.R, functions: [fid], maxUnknown: 'auto' }); // D20: the sentences the exercises really use
  const needs: Record<string, [number, number]> = {};
  let needsMet = true;
  for (const [pos, n] of Object.entries(g.needs || {})) {
    const have = [...k.R].filter(id => X.lex[id]?.pos === pos).length;
    needs[pos] = [have, n];
    if (have < n) needsMet = false;
  }
  // which nodes would help most: the nodes of the missing words of the function's sentences, and of words of the needed parts of speech
  const votes: Record<string, number> = {};
  for (const s of selectSentences(C, code, { known: k.R, functions: [fid], maxUnknown: 99 }))
    for (const l of s.unknown) {
      const n = String(X.lex[l]?.node);
      votes[n] = (votes[n] || 0) + 1;
    }
  for (const [pos, [have, n]] of Object.entries(needs))
    if (have < n) for (const lx of Object.values(X.lex)) if (lx.pos === pos && !k.R.has(lx.id)) votes[lx.node] = (votes[lx.node] || 0) + 1;
  const unlockBy = Object.keys(votes)
    .filter(n => !['known', 'mastered'].includes(String(k.nodes[n])))
    .sort((a, b) => (votes[b] ?? 0) - (votes[a] ?? 0) || C.order.indexOf(a) - C.order.indexOf(b));
  const gens = g.generators?.length ? g.generators : [{ type: 'sentence_meaning' }],
    usesBank = gens.some(x => BANK_TYPES.has(x.type)) || !gens.some(x => x.type !== 'quiz'); // only paradigm drills: no sentence needed (a quiz alone is not training)
  const state = !needsMet || (usesBank && !ok.length) ? 'locked' : !usesBank || ok.length >= min ? 'ready' : 'thin';
  return { state, sentences: ok.length, needs, unlockBy, usesBank };
}

/* ---------- reading text: form index, clitics, segmentation ---------- */
const PUNCT = /^[\p{P}\p{S}]+$/u;
type Parts = { t: string; matches: FormMatch[] }[];
export function lookup(C: Course, code: string, w: string): { matches: FormMatch[]; parts?: Parts } {
  const X = C.lang[code];
  if (!X) throw new TypeError(`unknown language ${code}`);
  const lj = X.language;
  // readings of a written word: as written (and, at the start of a sentence, with a small first letter: Sie / sie);
  // "loose" also without vowel marks. A vocalized word is first read exactly — so بِكَمْ is بِ + كَمْ, not بِكُمْ.
  const tryWord = (s: string, loose: boolean): FormMatch[] | null => {
    const all: FormMatch[] = [];
    for (const k of new Set([s, ...(loose ? [stripMarks(code, s)] : []), ...(lj.capitalizeFirst ? [decapFirst(s)] : [])]))
      for (const m of X.forms.get(k) || []) if (!all.some(x => x.l === m.l && x.f === m.f)) all.push(m);
    return all.length ? all : null;
  };
  // prefix clitics (ar wa-/bi-…, he ve-/ha-/be-…): up to two, longest first; every written spelling (וּ, וַ …) before the plain letter
  const strip = (s: string, depth: number, loose: boolean): Parts | null => {
    if (depth > 2) return null;
    for (const plainPass of [false, true])
      for (const p of X.prefixes) {
        const pre = plainPass ? p.plain : p.t;
        if (!pre || (plainPass && pre === p.t) || !s.startsWith(pre) || s.length <= pre.length) continue;
        let head = pre,
          rest = s.slice(pre.length);
        if (plainPass) {
          const mk = /^\p{M}+/u.exec(rest);
          if (mk) {
            head += mk[0];
            rest = rest.slice(mk[0].length);
          }
        } // the plain prefix letter carries vowel marks of its own (וָ before a number, וּ)
        if (!rest) continue;
        const pm: Parts = [{ t: head, matches: [{ l: p.l, f: null }] }];
        const m = tryWord(rest, loose) || (code === 'ar' && p.plain === 'ل' && rest.charAt(0) === 'ل' ? tryWord('ا' + rest, loose) : null); // لِلْـ = لِ + الْـ (the alif of the article is not written)
        if (m) return [...pm, { t: rest, matches: m }];
        const deeper = strip(rest, depth + 1, loose);
        if (deeper) return [...pm, ...deeper];
      }
    return null;
  };
  const W = nfc(w);
  for (const loose of [false, true]) {
    const direct = tryWord(W, loose);
    if (direct) return { matches: direct };
    const parts = strip(W, 1, loose);
    if (parts) return { matches: [], parts };
  }
  return { matches: [] };
}
/** Text → tokens [{t, p?, matches:[{l,f}], parts?, unknown?}]. Spaces split words; Chinese is segmented by longest match over the course words. */
export function tokenize(C: Course, code: string, text: string): TextToken[] {
  const X = C.lang[code];
  if (!X) throw new TypeError(`unknown language ${code}`);
  const out: TextToken[] = [];
  const pushWord = (w: string): void => {
    const r = lookup(C, code, w);
    out.push({ t: w, matches: r.matches, ...(r.parts ? { parts: r.parts } : {}), unknown: !r.matches.length && !r.parts });
  };
  if (X.language.tokenJoin === 'none') {
    const own = ownSegmentation(C, code, text);
    if (own) return own; // a sentence of the bank: its own annotated words (P4)
    const chars = codePoints(nfc(text));
    let i = 0;
    while (i < chars.length) {
      const ch = chars[i] as string;
      if (/\s/.test(ch)) {
        i++;
        continue;
      }
      if (PUNCT.test(ch)) {
        out.push({ t: ch, p: true, matches: [] });
        i++;
        continue;
      }
      let hit: string | null = null;
      for (let n = Math.min(X.maxWord, chars.length - i); n >= 1; n--) {
        const w = chars.slice(i, i + n).join('');
        if (X.forms.has(w)) {
          hit = w;
          break;
        }
      }
      const ks = knownSplit(C, code, chars, i, hit ? codePoints(hit).length : 0); // a longer span the bank always splits this way (P4)
      if (ks) {
        for (const w of ks) out.push({ t: w, matches: X.forms.get(w) || [] });
        i += ks.join('').length;
        continue;
      }
      if (hit) {
        out.push({ t: hit, matches: X.forms.get(hit) || [] });
        i += codePoints(hit).length;
      } else {
        const prev = out[out.length - 1];
        if (prev && prev.unknown && !prev.p) prev.t += ch;
        else out.push({ t: ch, matches: [], unknown: true });
        i++;
      } // unknown characters stay together (a name: 小明)
    }
    return out;
  }
  // words with their punctuation split off; multi-word words (Rote Bete, תַּפּוּחַ אֲדָמָה) are matched first, longest first
  const items: { lead: string; core: string; trail: string }[] = [];
  for (const raw of nfc(text).split(/\s+/).filter(Boolean)) {
    const m = /^([\p{P}\p{S}]*)(.*?)([\p{P}\p{S}]*)$/u.exec(raw);
    items.push({ lead: m?.[1] ?? '', core: m?.[2] ?? '', trail: m?.[3] ?? '' });
  }
  for (let i = 0; i < items.length; i++) {
    const it = items[i] as (typeof items)[number];
    for (const ch of it.lead) out.push({ t: ch, p: 'open', matches: [] });
    let used = 1;
    for (let n = Math.min(X.maxWords, items.length - i); n >= 2; n--) {
      const span = items.slice(i, i + n);
      if (span.slice(0, -1).some(x => x.trail) || span.slice(1).some(x => x.lead)) continue; // punctuation inside: not one word
      const w = span.map(x => x.core).join(' '),
        r = lookup(C, code, w);
      if (r.matches.length || (r.parts && r.parts[r.parts.length - 1]?.t.includes(' '))) {
        out.push({ t: w, matches: r.matches, ...(r.parts ? { parts: r.parts } : {}) });
        used = n;
        break;
      }
    }
    if (used === 1 && it.core) pushWord(it.core);
    for (const ch of items[i + used - 1]?.trail ?? '') out.push({ t: ch, p: true, matches: [] });
    i += used - 1;
  }
  return out;
}
/** Check a text against the known words (§7.2): {tokens, unknown: [words not in the course], unlearned: [course words not known yet]} */
export function analyze(
  C: Course,
  code: string,
  text: string,
  knownSet?: ReadonlySet<string> | null,
): { tokens: TextToken[]; unknown: string[]; unlearned: string[] } {
  const tokens = tokenize(C, code, text),
    unknown: string[] = [],
    unlearned: string[] = [];
  for (const k of tokens) {
    if (k.p) continue;
    if (k.unknown) {
      unknown.push(k.t);
      continue;
    }
    const ls = k.parts ? k.parts.map(p => p.matches.map(m => m.l)) : [k.matches.map(m => m.l)];
    if (knownSet && ls.some(alts => !alts.some(l => knownSet.has(l)))) unlearned.push(k.t);
  }
  return { tokens, unknown, unlearned };
}
