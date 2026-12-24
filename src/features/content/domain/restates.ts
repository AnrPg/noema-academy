/* noema-academy — does an exercise only restate the lesson? (the quality rule exercise.restates, rules.ts QUALITY; tools/CONTENT_SPEC.md
   Q4b). An exercise whose question and right answer stand almost word for word in one or two sentences of the teaching text that
   comes before it (its own section and the earlier sections of the chapter) is recall of that sentence, whatever its format:
   it is difficulty 1 and never an exam trap, because a learner who read the lesson has the answer in front of them.

   The test is on word stems, so it works across inflection and in any alphabetic language (accents dropped; two words match when
   they share a prefix of min(5, the shorter length − 1) letters, at least 3): the claim of an exercise — its question and its
   right answer — restates a window of teaching text when
     · the window has every stem of the right answer and at least `share` of the claim's stems (a claim of >= `minStems`), or
     · the right answer alone has >= `answerStems` stems and the window has at least `answerShare` of them.
   Only the exercise types with one right answer in words are read: mcq, predict and odd with options, tf, cloze. */
import { isObj, isStr, list, obj, objs, type Obj } from './util.ts';

export interface RestateConfig {
  readonly minStems: number;
  readonly share: number;
  readonly answerStems: number;
  readonly answerShare: number;
  /** words of 4+ letters that carry no content (question words, hedges), accents dropped */
  readonly stop: readonly string[];
}
export interface Restatement {
  /** the window of teaching text the exercise restates */
  readonly text: string;
  readonly section: string;
  /** 'claim': the question and the answer stand there; 'answer': only the right answer does (the question may set a new case) */
  readonly kind: 'claim' | 'answer';
}

const fold = (t: string): string =>
  t
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase();
/** the content words of a text: 4+ letters, accents dropped, stop words out (numbers apart: numbersOf) */
export function words(text: string, stop: ReadonlySet<string>): string[] {
  const out: string[] = [];
  for (const w of fold(text).split(/[^\p{L}\p{N}]+/u))
    if (w.length >= 4 && !/\p{N}/u.test(w) && !stop.has(w) && !out.includes(w)) out.push(w);
  return out;
}
/** the numbers of a text, as written (decimal comma as a point): a new case differs from the lesson's example by them */
export function numbersOf(text: string): string[] {
  return [...new Set([...fold(text).matchAll(/\p{N}+(?:[.,]\p{N}+)*/gu)].map(m => m[0].replace(/,/g, '.')))];
}
/** two words are one stem: a shared prefix of min(5, the shorter length − 1) letters, at least 3 */
export function sameStem(a: string, b: string): boolean {
  const need = Math.max(3, Math.min(5, Math.min(a.length, b.length) - 1));
  if (a.length < need || b.length < need) return false;
  return a.slice(0, need) === b.slice(0, need);
}
const inside = (w: string, ws: readonly string[]): boolean => ws.some(x => sameStem(w, x));

/** the claim an exercise tests: its question and its right answer (null when the type has no single answer in words) */
export function claimOf(e: Obj): { q: string; answer: string } | null {
  const q = typeof e.q === 'string' ? e.q : '';
  const opts = list(e.options);
  if ((e.type === 'mcq' || e.type === 'predict' || e.type === 'odd') && opts.length) {
    const idx = Array.isArray(e.answer) ? e.answer : [e.answer];
    const right = idx.filter((i): i is number => Number.isInteger(i) && (i as number) >= 0 && (i as number) < opts.length);
    if (!right.length) return null;
    return { q, answer: right.map(i => String(opts[i])).join(' ') };
  }
  if (e.type === 'tf' && e.answer === true) return { q: '', answer: q };
  if (e.type === 'cloze' && typeof e.text === 'string') {
    const answers = [...e.text.matchAll(/\[\[([^\]|]*)/g)].map(m => m[1] ?? '');
    return { q: e.text.replace(/\[\[[^\]]*\]\]/g, ' '), answer: answers.join(' ') };
  }
  return null;
}

const TEXT_SKIP = new Set(['t', 'kind', 'media', 'activity', 'code', 'lang', 'id', 'display', 'height', 'src', 'cite']);
function* texts(x: unknown): Generator<string> {
  if (typeof x === 'string') yield x;
  else if (Array.isArray(x)) for (const v of x) yield* texts(v);
  else if (isObj(x)) for (const [k, v] of Object.entries(x)) if (!TEXT_SKIP.has(k)) yield* texts(v);
}
/** the sentences of a section's teaching text (every block but code, figures and media) */
export function sentencesOf(section: Obj): string[] {
  const out: string[] = [];
  for (const b of objs(section.blocks)) {
    if (['code', 'figure', 'diagram', 'media', 'animation', 'interactive'].includes(b.t as string)) continue;
    for (const t of texts(b))
      for (const piece of t.split(/(?<=[.!?;;·\u0387])\s+|\n+/u)) if (isStr(piece)) out.push(piece.replace(/[*_`#]/g, '').trim());
  }
  return out;
}

interface Window {
  readonly text: string;
  readonly words: readonly string[];
  readonly numbers: ReadonlySet<string>;
}
/** the windows (one or two sentences) of a section with their words, worked out once per section and stop list */
const WINDOWS = new WeakMap<readonly string[], WeakMap<Obj, Window[]>>();
function windowsOf(sec: Obj, cfg: RestateConfig, stop: ReadonlySet<string>): Window[] {
  let bySec = WINDOWS.get(cfg.stop);
  if (!bySec) WINDOWS.set(cfg.stop, (bySec = new WeakMap()));
  let ws = bySec.get(sec);
  if (!ws) {
    const ss = sentencesOf(sec);
    ws = ss.map((_, i) => {
      const text = ss.slice(i, i + 2).join(' ');
      return { text, words: words(text, stop), numbers: new Set(numbersOf(text)) };
    });
    bySec.set(sec, ws);
  }
  return ws;
}

/** the window of teaching text before the exercise (its own section and the earlier ones) that it restates, or null */
export function restatement(e: Obj, sections: readonly Obj[], cfg: RestateConfig): Restatement | null {
  const claim = claimOf(e);
  if (!claim) return null;
  const stop = new Set(cfg.stop);
  const A = words(claim.answer, stop);
  if (!A.length) return null;
  const C = [...A, ...words(claim.q, stop).filter(w => !inside(w, A))];
  // every number of the question and the answer stands in the window too: other numbers make a new case, not a restatement
  const N = numbersOf(claim.q + ' ' + claim.answer);
  const at = sections.findIndex(x => x.id === e.section);
  const upTo = at < 0 ? [] : sections.slice(0, at + 1);
  let answerOnly: Restatement | null = null;
  for (const sec of upTo) {
    for (const { text, words: W, numbers } of windowsOf(sec, cfg, stop)) {
      if (!N.every(n => numbers.has(n))) continue;
      const hitA = A.filter(w => inside(w, W)).length;
      const hitC = C.filter(w => inside(w, W)).length;
      const byClaim = C.length >= cfg.minStems && hitA === A.length && hitC / C.length >= cfg.share;
      const byAnswer = A.length >= cfg.answerStems && hitA / A.length >= cfg.answerShare;
      if (byClaim) return { text, section: String(obj(sec).id), kind: 'claim' };
      if (byAnswer) answerOnly ??= { text, section: String(obj(sec).id), kind: 'answer' };
    }
  }
  return answerOnly;
}
