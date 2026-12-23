/**
 * P4 — scripts and input (engine/langcore.js §P4, lines ~1421–1909; docs/LANGUAGES.md §4.9, §5.5, §6.1, §8): letters, characters,
 * positional forms, vowel marks, tones, typed answers, tracing, parallel lanes. The section is ported here piece by piece; the core
 * already needs the script module of a language (the word's parameters read a character's reading from it) and the Chinese
 * tokenizer helpers (§13.1).
 */
import { codePoints, nfc, uniqStr } from './lang-basics.ts';
import type { Course, CourseLang, FormMatch, Loose } from './lang-types.ts';

/** An entry of a script module: a letter, a mark or a character, with its key, type and group. */
export interface ScriptItem extends Loose {
  key: string;
  type: 'letter' | 'mark' | 'char';
  group?: string;
  groupIndex?: number;
}
export interface ScriptGroup {
  id: string;
  title: unknown;
  items: string[];
}
export type ScriptModule =
  | {
      kind: 'letters';
      lang: string;
      dir: string;
      items: Record<string, ScriptItem>;
      byChar: Record<string, string>;
      groups: ScriptGroup[];
      order: string[];
      marks: string[];
      markInfo: Record<string, Loose>;
      baseMarks: Set<string>;
      look: Record<string, string[]>;
      keyboard: unknown;
      raw: Loose;
    }
  | {
      kind: 'chars';
      lang: string;
      dir: string;
      items: Record<string, ScriptItem>;
      groups: ScriptGroup[];
      order: string[];
      words: Record<string, string[]>;
      raw: Loose;
    };

interface LetterFile extends Loose {
  letters: (Loose & { ch: string; forms?: Record<string, string> })[];
  marks?: (Loose & { ch: string })[];
  groups?: { id: string; title?: unknown; items?: string[] }[];
  lookalikes?: string[][];
  baseMarks?: string[];
  dir?: string;
  keyboard?: unknown;
}

/** The script module of a language, indexed once: ar/he letters + marks (lang/<L>/script.json), zh characters (lang/zh/chars.json). */
export function scriptModule(C: Course, code: string): ScriptModule | null {
  const X = C.lang[code];
  if (!X) return null;
  if (X._script !== undefined) return X._script as ScriptModule | null;
  const src: Partial<Course['data']['langs'][string]> = C.data.langs[code] || {},
    s = src.script as LetterFile | null | undefined,
    z = src.chars as (Loose & { chars?: unknown }) | null | undefined;
  let M: ScriptModule | null = null;
  if (s && Array.isArray(s.letters)) {
    const items: Record<string, ScriptItem> = {},
      byChar: Record<string, string> = {};
    for (const x of s.letters) {
      items[x.ch] = { ...x, key: x.ch, type: 'letter' };
      for (const f of Object.values(x.forms || {})) {
        const b = f.replace(/\u200d/g, '');
        if (!byChar[b]) byChar[b] = x.ch;
      }
    }
    for (const m of s.marks || []) items[m.ch] = { ...m, key: m.ch, type: 'mark' };
    const groups: ScriptGroup[] = (s.groups || []).map(g => ({ id: g.id, title: g.title, items: (g.items || []).filter(k => items[k]) }));
    groups.forEach((g, i) => {
      g.items.forEach(k => {
        const it = items[k] as ScriptItem;
        it.group = g.id;
        it.groupIndex = i;
      });
    });
    const look: Record<string, string[]> = {};
    for (const set of s.lookalikes || []) for (const a of set) look[a] = uniqStr([...(look[a] || []), ...set.filter(b => b !== a)]);
    M = {
      kind: 'letters',
      lang: code,
      dir: s.dir || 'rtl',
      items,
      byChar,
      groups,
      order: groups.flatMap(g => g.items),
      marks: (s.marks || []).map(m => m.ch),
      markInfo: Object.fromEntries((s.marks || []).map(m => [m.ch, m])),
      baseMarks: new Set(s.baseMarks || []),
      look,
      keyboard: s.keyboard || null,
      raw: s,
    };
  } else if (z && Array.isArray(z.chars)) {
    const items: Record<string, ScriptItem> = {};
    for (const e of z.chars as (Loose & { ch: string })[]) items[e.ch] = { ...e, key: e.ch, type: 'char' };
    // characters grouped by the first node (in the course order) whose words use them: they come with the lessons
    const first: Record<string, string> = {},
      groups: ScriptGroup[] = [];
    for (const nid of C.order)
      for (const id of X.byNode[nid] || [])
        for (const ch of nfc(X.lex[id]?.lemma))
          if (items[ch] && !first[ch]) {
            first[ch] = nid;
            let g = groups[groups.length - 1];
            if (!g || g.id !== nid) groups.push((g = { id: nid, title: C.nodes[nid]?.title, items: [] }));
            g.items.push(ch);
          }
    groups.forEach((g, i) => {
      g.items.forEach(k => {
        const it = items[k] as ScriptItem;
        it.group = g.id;
        it.groupIndex = i;
      });
    });
    const words: Record<string, string[]> = {};
    for (const lx of Object.values(X.lex))
      for (const ch of new Set(nfc(lx.lemma))) if (items[ch]) (words[ch] = words[ch] || []).push(lx.id);
    M = { kind: 'chars', lang: code, dir: 'ltr', items, groups, order: groups.flatMap(g => g.items), words, raw: z };
  }
  X._script = M;
  return M;
}

/* ---------- tokenizer helpers for Chinese (§13.1): a bank sentence keeps its own words; a span the bank always splits stays split ---------- */
/** A token of a read text (tokenize): its text, punctuation (p), the words it can be (matches), prefixes (parts), unknown. */
export interface TextToken {
  t: string;
  p?: boolean | 'open';
  matches: FormMatch[];
  parts?: { t: string; matches: FormMatch[] }[];
  unknown?: boolean;
}
type ZhLang = CourseLang & {
  _byText?: Map<string, Course['lang'][string]['sentences'][number]>;
  _splits?: Map<string, { span: string; parts: string[] }[]>;
};

export function ownSegmentation(C: Course, code: string, text: string): TextToken[] | null {
  const X = C.lang[code] as ZhLang;
  if (!X._byText) {
    X._byText = new Map();
    for (const s of X.sentences) if (!X._byText.has(nfc(s.text))) X._byText.set(nfc(s.text), s);
  }
  const s = X._byText.get(nfc(text));
  if (!s) return null;
  return (s.tokens || []).map(k =>
    k.p
      ? { t: k.t, p: k.p, matches: [] }
      : k.name || !k.l
        ? { t: k.t, matches: [], unknown: true }
        : {
            t: k.t,
            matches: [...(X.forms.get(nfc(k.t)) || [])].concat(
              (X.forms.get(nfc(k.t)) || []).some(m => m.l === k.l) ? [] : [{ l: k.l, f: k.f || null }],
            ),
          },
  );
}
function maxMatch(X: CourseLang, chars: readonly string[], i: number): string | null {
  for (let n = Math.min(X.maxWord, chars.length - i); n >= 1; n--) {
    const w = chars.slice(i, i + n).join('');
    if (X.forms.has(w)) return w;
  }
  return null;
}
export function knownSplit(C: Course, code: string, chars: readonly string[], i: number, hitLen: number): string[] | null {
  const X = C.lang[code] as ZhLang;
  if (!X._splits) {
    const splits = new Map<string, { span: string; parts: string[] }[]>(),
      cand = new Map<string, Set<string>>(),
      whole = new Set<string>();
    X._splits = splits;
    for (const s of X.sentences) {
      const toks = s.tokens || [],
        flat = codePoints(nfc(s.text));
      if (toks.map(k => k.t).join('') !== nfc(s.text)) continue;
      const words: [number, number, string][] = [];
      let pos = 0;
      for (const k of toks) {
        const n = codePoints(k.t).length;
        if (!k.p) {
          words.push([pos, pos + n, k.t]);
          whole.add(nfc(k.t));
        }
        pos += n;
      }
      // where plain longest matching from a word of the bank would swallow more than that word: how the bank splits the span
      for (const [a] of words) {
        const mw = maxMatch(X, flat, a);
        if (!mw) continue;
        const end = a + codePoints(mw).length,
          inside = words.filter(([x, y]) => x >= a && y <= end);
        if (inside.length > 1 && inside[inside.length - 1]?.[1] === end) {
          const v = cand.get(mw) || new Set<string>();
          v.add(inside.map(w => w[2]).join('|'));
          cand.set(mw, v);
        }
      }
    }
    // a span is split in every text only when the bank always splits it the same way and never writes it as one word
    for (const [span, v] of cand)
      if (v.size === 1 && !whole.has(span)) {
        const f = String(codePoints(span)[0]);
        const l = splits.get(f) || [];
        splits.set(f, l);
        l.push({ span, parts: String([...v][0]).split('|') });
      }
    for (const l of splits.values()) l.sort((a, b) => codePoints(b.span).length - codePoints(a.span).length);
  }
  const list = X._splits.get(String(chars[i]));
  if (!list) return null;
  for (const { span, parts } of list) {
    const n = codePoints(span).length;
    if (n >= hitLen && chars.slice(i, i + n).join('') === span) return parts;
  }
  return null;
}
