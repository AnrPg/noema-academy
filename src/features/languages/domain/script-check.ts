/**
 * The check of a language's script module (docs/LANGUAGES.md §4.9, P4): ar / he — lang/<L>/script.json, the whole alphabet
 * with its positional forms, marks and teaching groups; zh — lang/zh/chars.json, every character of the course's words with
 * its readings, traditional forms and strokes. Formerly tools/lang_script.py `check` (the build of the modules stays there:
 * it downloads its sources). The Unicode facts JavaScript has no API for come from script-unicode.json
 * (tools/lang_unicode_gen.py).
 */
import { type CourseTree, join, readJson } from './course-tree.ts';
import { isHan, marksOf, nfc, pinyinSplit, pinyinSyllableErrors } from './langlib.ts';
import { arr, chars, dicts, get, isObj, plen, pyEq, pyRepr, pyStr, sorted, truthy, type Obj } from './py.ts';
import U from './script-unicode.json' with { type: 'json' };

const ZWJ = '\u200d';
/** Unicode gives alif maqṣūra initial / medial forms for other languages (Uighur); in Arabic it ends a word */
const AR_FINAL_ONLY: ReadonlySet<string> = new Set(['ى']);
const HE_FINALS: Readonly<Record<string, string>> = { כ: 'ך', מ: 'ם', נ: 'ן', פ: 'ף', צ: 'ץ' };
const heFinal = (b: string): string | undefined => (Object.prototype.hasOwnProperty.call(HE_FINALS, b) ? HE_FINALS[b] : undefined);

const cp = (c: string): number => c.codePointAt(0) ?? 0;
const NAMES: Readonly<Record<string, string>> = U.names;
const PF: Readonly<Record<string, readonly string[]>> = U.presentationForms;
/** unicodedata.name(c, '?') for the letters and marks of the Arabic and Hebrew blocks ('?' elsewhere) */
export const charName = (c: string): string => NAMES[cp(c).toString(16).toUpperCase().padStart(4, '0')] ?? '?';
const inRanges = (rs: readonly (readonly number[])[], o: number): boolean =>
  rs.some(([a, b]) => a !== undefined && b !== undefined && a <= o && o <= b);
const named = (script: 'ARABIC' | 'HEBREW', c: string): boolean => inRanges(U[script], cp(c));
const isLetter = (c: string): boolean => /\p{L}/u.test(c);

/** every lexeme of the course in a language (its lexicon files, by name) */
export function courseLexemes(t: CourseTree, root: string, code: string): Obj[] {
  const d = join(root, 'lang', code, 'lexicon'),
    out: Obj[] = [];
  for (const fn of t.isDir(d) ? sorted(t.list(d)) : [])
    if (fn.endsWith('.json')) out.push(...dicts(get(readJson(t, join(d, fn)), 'lexemes')));
  return out;
}

/** Every written form of the course in a language: lemmas, forms, spellings, bank sentences. */
function textsOfLexicon(t: CourseTree, root: string, code: string): string[] {
  const out: unknown[] = [];
  for (const x of courseLexemes(t, root, code)) {
    out.push(get(x, 'lemma') ?? '', ...Object.values(isObj(get(x, 'forms')) ? (get(x, 'forms') as Obj) : {}), ...arr(get(x, 'alts')));
    out.push(...Object.values(isObj(get(x, 'plene')) ? (get(x, 'plene') as Obj) : {}));
  }
  const d = join(root, 'lang', code, 'bank');
  for (const fn of t.isDir(d) ? sorted(t.list(d)) : [])
    if (fn.endsWith('.json')) out.push(...dicts(get(readJson(t, join(d, fn)), 'sentences')).map(s => get(s, 'text') ?? ''));
  return out.filter((x): x is string => typeof x === 'string').map(nfc);
}

/** → [errors, warnings]: lists of 'where: message'. */
export function scriptCheck(t: CourseTree, root: string, code: string, strict = true): [string[], string[]] {
  const E: string[] = [],
    W: string[] = [];
  if (code === 'ar' || code === 'he') {
    const rel = `lang/${code}/script.json`,
      p = join(root, rel);
    if (!t.isFile(p) && !t.isDir(p)) {
      W.push(`${rel}: missing — the script module of the alphabet (docs/LANGUAGES.md §4.9; build it with tools/lang_script.py build)`);
      return [E, W];
    }
    const s = readJson(t, p);
    if (get(s, 'format') !== 'noema.langscript/v1' || get(s, 'lang') !== code)
      E.push(`${rel}: format must be noema.langscript/v1 and lang “${code}”`);
    const script = code === 'ar' ? 'ARABIC' : 'HEBREW';
    const letters = dicts(get(s, 'letters')),
      marks = dicts(get(s, 'marks'));
    const keys = [...letters.map(x => get(x, 'ch')), ...marks.map(m => get(m, 'ch'))];
    if (new Set(keys.map(k => pyRepr(k))).size !== keys.length) E.push(`${rel}: a letter or mark is listed twice`);
    for (const x of letters) {
      const w = `${rel} · ${pyStr(get(x, 'ch'))}`;
      for (const k of ['name', 'translit', 'sound', 'forms'])
        if (!Object.prototype.hasOwnProperty.call(x, k)) E.push(`${w}: “${k}” is required`);
      const ch = truthy(get(x, 'ch')) ? pyStr(get(x, 'ch')) : '';
      if (!ch || !chars(ch).every(c => named(script, c))) E.push(`${w}: not ${script.toLowerCase()} letters`);
      if (code === 'ar' && !truthy(get(x, 'ligature'))) {
        const have = new Set((PF[ch] ?? []).filter(f => !(AR_FINAL_ONLY.has(ch) && (f === 'initial' || f === 'medial'))));
        const want = have.has('initial') ? 'dual' : have.has('final') ? 'right' : 'none';
        if (get(x, 'joins') !== want) E.push(`${w}: joins must be “${want}” (Unicode presentation forms)`);
        const f = isObj(get(x, 'forms')) ? get(x, 'forms') : {};
        const exp: Record<string, string> = {
          isolated: ch,
          ...(want === 'dual'
            ? { initial: ch + ZWJ, medial: ZWJ + ch + ZWJ, final: ZWJ + ch }
            : want === 'right'
              ? { final: ZWJ + ch }
              : {}),
        };
        if (!pyEq(f, exp)) E.push(`${w}: positional forms do not match its joining (${Object.keys(exp).join(', ')})`);
      }
      if (code === 'he') {
        const b = chars(ch)[0] ?? '';
        const fo = get(x, 'finalOf');
        if (truthy(fo)) {
          if (heFinal(pyStr(fo)) !== ch) E.push(`${w}: not the final form of ${pyStr(fo)}`);
        } else if (heFinal(b) !== undefined && plen(ch) === 1 && get(get(x, 'forms'), 'final') !== heFinal(b))
          E.push(`${w}: its final form is ${heFinal(b) ?? ''}`);
      }
    }
    const markset = marksOf(code);
    for (const m of marks) {
      const mc = get(m, 'ch');
      if (typeof mc !== 'string' || plen(mc) !== 1 || !markset.has(cp(mc))) E.push(`${rel} · mark ${pyRepr(mc)}: not a ${code} vowel mark`);
      if (get(m, 'kind') !== 'vowel' && get(m, 'kind') !== 'shadda')
        E.push(`${rel} · mark ${pyStr(get(m, 'name'))}: kind must be vowel or shadda`);
    }
    const grouped = dicts(get(s, 'groups')).flatMap(g => [...arr(get(g, 'items'))]);
    const count = (k: unknown): number => grouped.filter(i => pyEq(i, k)).length;
    for (const k of keys) if (count(k) !== 1) E.push(`${rel}: “${pyStr(k)}” must be in exactly one teaching group (found ${count(k)})`);
    for (const k of grouped)
      if (!keys.some(x => pyEq(x, k))) E.push(`${rel}: group item “${pyStr(k)}” is not a letter or mark of the module`);
    // complete for the alphabet: every letter and mark the course writes is in the module
    const base = new Set<string>();
    for (const x of letters)
      for (const c of chars(typeof get(x, 'ch') === 'string' ? (get(x, 'ch') as string) : '')) if (isLetter(c)) base.add(c);
    for (const x of letters) {
      const fin = get(get(x, 'forms'), 'final');
      base.add(chars(typeof fin === 'string' ? fin : '').at(-1) ?? '');
    }
    const usedL = new Set<string>(),
      usedM = new Set<string>();
    for (const tx of textsOfLexicon(t, root, code))
      for (const c of chars(tx)) {
        if (isLetter(c)) usedL.add(c);
        else if (markset.has(cp(c))) usedM.add(c);
      }
    for (const c of sorted([...usedL].filter(c => !base.has(c))))
      E.push(`${rel}: the course writes the letter ${c} (${charName(c)}), which the module lacks`);
    const mk = new Set<unknown>([...marks.map(m => get(m, 'ch')), ...arr(get(s, 'baseMarks'))]);
    for (const c of sorted([...usedM].filter(c => !mk.has(c))))
      E.push(`${rel}: the course writes the mark ${charName(c)}, which the module lacks`);
  } else if (code === 'zh') {
    const rel = 'lang/zh/chars.json',
      p = join(root, rel);
    if (!t.isFile(p) && !t.isDir(p)) {
      W.push(`${rel}: missing — the characters of the course’s words (docs/LANGUAGES.md §4.9; build it with tools/lang_script.py build)`);
      return [E, W];
    }
    const s = readJson(t, p);
    if (get(s, 'format') !== 'noema.langchars/v1') E.push(`${rel}: format must be noema.langchars/v1`);
    const by = new Map<string, Obj>();
    for (const e of dicts(get(s, 'chars'))) {
      const ch = pyStr(get(e, 'ch') ?? ''),
        w = `${rel} · ${ch}`;
      if (plen(ch) !== 1 || !isHan(ch)) {
        E.push(`${w}: not one Chinese character`);
        continue;
      }
      if (by.has(ch)) E.push(`${w}: listed twice`);
      by.set(ch, e);
      for (const r of [...arr(get(e, 'readings')), ...arr(get(e, 'wordReadings'))]) {
        const rs = pyStr(r),
          er = pinyinSyllableErrors(rs);
        if (er.length && !rs.endsWith('r')) E.push(`${w}: reading ${rs}: ${er[0] ?? ''}`);
      }
      if (!truthy(get(e, 'readings')) && !truthy(get(e, 'wordReadings'))) E.push(`${w}: no reading`);
      for (const tr of arr(get(e, 'trad'))) {
        const ts = pyStr(tr);
        if (plen(ts) !== 1 || !isHan(ts)) E.push(`${w}: traditional form “${ts}” is not one character`);
      }
      const med = get(e, 'medians');
      if (med !== undefined && med !== null) {
        const pt = (q: unknown): boolean => {
          if (!Array.isArray(q) || q.length !== 2) return false;
          const [x, y] = q as unknown[];
          return typeof x === 'number' && typeof y === 'number' && -200 <= x && x <= 1224 && -300 <= y && y <= 1124;
        };
        if (!(Array.isArray(med) && med.length > 0 && med.every(st => Array.isArray(st) && st.length >= 2 && st.every(pt))))
          E.push(`${w}: medians must be strokes of ≥ 2 points [x, y] in the 1024 box`);
      } else if (strict) W.push(`${w}: no stroke data (it cannot be traced)`);
    }
    for (const x of courseLexemes(t, root, 'zh')) {
      const lem = nfc(pyStr(get(x, 'lemma') ?? '')),
        han = chars(lem).filter(isHan),
        syl = pinyinSplit(truthy(get(x, 'pinyin')) ? pyStr(get(x, 'pinyin')) : ''),
        trad = nfc(truthy(get(x, 'trad')) ? pyStr(get(x, 'trad')) : lem);
      const id = pyStr(get(x, 'id'));
      han.forEach((c, i) => {
        const e = by.get(c);
        if (!e) {
          (strict ? E : W).push(`${rel}: the character ${c} of ${id} is missing`);
          return;
        }
        if (syl.length === han.length) {
          const rd = [...arr(get(e, 'readings')), ...arr(get(e, 'wordReadings'))];
          if (!rd.includes(syl[i])) E.push(`${rel} · ${c}: the reading ${syl[i] ?? ''} of ${id} is not listed`);
        }
      });
      const L = chars(lem),
        T = chars(trad);
      if (T.length === L.length)
        L.forEach((a, i) => {
          const b = T[i] ?? '';
          const e = by.get(a);
          if (isHan(a) && a !== b && e && !arr(get(e, 'trad')).includes(b))
            E.push(`${rel} · ${a}: the traditional form ${b} of ${id} is not listed`);
        });
    }
  }
  return [E, W];
}
