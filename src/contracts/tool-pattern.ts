/* noema-lite — the patterns of a tool task's "matches" assertion (docs/adr/057 "Patterns run in linear time", docs/TOOL_TASKS.md §3).

   A pattern comes from a pack (an author) or, for an unpublished pack, from the device; it is matched on the learner's device
   AND on our API's event loop against values of the learner's account (a bucket name, a table comment, a query result). A
   backtracking engine (JavaScript's RegExp) can take exponential or high-polynomial time on patterns such as ^\w*\w*\w*\w*!$
   (review T1: one request froze the API). So the pattern is NOT run with RegExp: it is parsed into a small language and run
   by a Thompson NFA (a Pike VM without captures), whose time is bounded by the value's length × the program's size, and
   every match also has a step budget.

   The language: literals; "."; the classes \d \D \w \W \s \S and [...] (ranges, negation, the same escapes); the anchors
   ^ and $ and \b \B; the quantifiers ? * + {n} {n,} {n,m} (n, m ≤ 100; a lazy "?" after one is accepted and changes nothing for
   a yes/no match) on ONE atom only; groups (…) and (?:…) with alternation | inside or at the top, never quantified. Refused:
   back-references, look-arounds, named groups, \p{…}, a quantified group, a quantifier after a quantifier. The pattern must
   also be a valid JavaScript RegExp with the u flag, and both meet on this subset: what it matches is what RegExp would say. */

export const PATTERN_LIM = Object.freeze({
  /** characters of a pattern */
  length: 200,
  /** the largest count of a {n,m} */
  repeat: 100,
  /** instructions of the compiled program (repetitions written out) */
  program: 2000,
  /** thread steps one match may take before it gives up (fails); bounded anyway by length × program */
  steps: 1_000_000,
  /** thread steps ALL the matches of one check share (review U2: a budget per assertion let one legal check of 40 patterns
      run 160 million steps, about 2.2 s of the API's event loop); a match that finds the budget spent fails */
  checkSteps: 1_000_000,
  /** and the time they share, in ms, where the caller gives a clock: a match that starts later fails the same way */
  checkMs: 25,
});

type Test = (c: number) => boolean;
type Ast =
  | { readonly k: 'set'; readonly test: Test }
  | { readonly k: 'seq'; readonly xs: readonly Ast[] }
  | { readonly k: 'alt'; readonly xs: readonly Ast[] }
  | { readonly k: 'rep'; readonly x: Ast; readonly min: number; readonly max: number }
  | { readonly k: 'assert'; readonly op: number };

/* the program's instructions */
const CHAR = 0,
  SPLIT = 1,
  JMP = 2,
  BOL = 3,
  EOL = 4,
  WORD = 5,
  NOT_WORD = 6,
  MATCH = 7;
interface Ins {
  op: number;
  x: number;
  y: number;
  test: Test | null;
}

class PatternRefused extends Error {}
const refuse = (why: string): never => {
  throw new PatternRefused(why);
};

const cp = (s: string): number => s.codePointAt(0) ?? 0;
const isDigit: Test = c => c >= 48 && c <= 57;
const isWord: Test = c => (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95;
// JavaScript's \s: WhiteSpace and LineTerminator
const SPACES = new Set([9, 10, 11, 12, 13, 32, 0xa0, 0x1680, 0x2028, 0x2029, 0x202f, 0x205f, 0x3000, 0xfeff]);
const isSpace: Test = c => SPACES.has(c) || (c >= 0x2000 && c <= 0x200a);
const isLineEnd: Test = c => c === 10 || c === 13 || c === 0x2028 || c === 0x2029;
const not =
  (t: Test): Test =>
  c =>
    !t(c);
const SYNTAX = new Set(Array.from('^$\\.*+?()[]{}|/', cp));
const CONTROL: Readonly<Record<string, number>> = { t: 9, n: 10, v: 11, f: 12, r: 13 };

/** parse(p) → the pattern's tree, or throws PatternRefused */
function parse(src: string): Ast {
  const s = Array.from(src).map(cp);
  let i = 0;
  const peek = (): number => (i < s.length ? (s[i] ?? -1) : -1);
  const ch = (c: string): boolean => peek() === cp(c);
  const hex = (n: number): number => {
    let v = 0;
    for (let k = 0; k < n; k++) {
      const c = peek();
      const d = c >= 48 && c <= 57 ? c - 48 : c >= 97 && c <= 102 ? c - 87 : c >= 65 && c <= 70 ? c - 55 : -1;
      if (d < 0) refuse('pattern is not a valid regular expression');
      v = v * 16 + d;
      i++;
    }
    return v;
  };

  /** after a "\": a class escape (a test), a single character (its code), or (outside a class) an anchor */
  function escape(inClass: boolean): Test | number | { assert: number } {
    i++; // the backslash
    const c = peek();
    if (c < 0) return refuse('pattern is not a valid regular expression');
    const e = String.fromCodePoint(c);
    i++;
    if (e === 'd') return isDigit;
    if (e === 'D') return not(isDigit);
    if (e === 'w') return isWord;
    if (e === 'W') return not(isWord);
    if (e === 's') return isSpace;
    if (e === 'S') return not(isSpace);
    if (!inClass && e === 'b') return { assert: WORD };
    if (!inClass && e === 'B') return { assert: NOT_WORD };
    if (CONTROL[e] !== undefined) return CONTROL[e];
    if (e === '0' && !isDigit(peek())) return 0;
    if (/[1-9]/.test(e) || e === 'k') return refuse('pattern: no back-references');
    if (e === 'p' || e === 'P') return refuse('pattern: no \\p{…} classes (write the characters out)');
    if (e === 'x') return hex(2);
    if (e === 'u') {
      if (ch('{')) {
        i++;
        let v = 0,
          n = 0;
        while (!ch('}')) {
          v = v * 16 + hex(1);
          if (++n > 6 || v > 0x10ffff) refuse('pattern is not a valid regular expression');
        }
        i++;
        if (!n) refuse('pattern is not a valid regular expression');
        return v;
      }
      return hex(4);
    }
    if (SYNTAX.has(c) || (inClass && e === '-')) return c;
    return refuse(`pattern: \\${e} is not an escape of this pattern language`);
  }

  function klass(): Test {
    i++; // [
    let negate = false;
    if (ch('^')) {
      negate = true;
      i++;
    }
    const tests: Test[] = [];
    const ranges: [number, number][] = [];
    const single = (): Test | number => {
      const c = peek();
      if (c < 0) return refuse('pattern: a [ is not closed');
      if (c === cp('\\')) {
        const e = escape(true);
        if (typeof e === 'object') return refuse('pattern is not a valid regular expression');
        return e;
      }
      i++;
      return c;
    };
    while (!ch(']')) {
      const a = single();
      if (ch('-') && s[i + 1] !== cp(']') && i + 1 < s.length) {
        i++;
        const b = single();
        if (typeof a !== 'number' || typeof b !== 'number' || a > b) refuse('pattern is not a valid regular expression');
        ranges.push([a as number, b as number]);
      } else if (typeof a === 'number') ranges.push([a, a]);
      else tests.push(a);
    }
    i++; // ]
    const inSet: Test = c => ranges.some(([lo, hi]) => c >= lo && c <= hi) || tests.some(t => t(c));
    return negate ? not(inSet) : inSet;
  }

  /** a quantifier after an atom, or null */
  function quantifier(): { min: number; max: number } | null {
    let q: { min: number; max: number } | null = null;
    if (ch('*')) q = { min: 0, max: Infinity };
    else if (ch('+')) q = { min: 1, max: Infinity };
    else if (ch('?')) q = { min: 0, max: 1 };
    else if (ch('{')) {
      const m = /^\{(\d{1,3})(,(\d{0,3}))?\}/.exec(String.fromCodePoint(...s.slice(i, i + 9)));
      if (!m) return refuse('pattern is not a valid regular expression');
      const min = Number(m[1]);
      const max = m[2] === undefined ? min : m[3] ? Number(m[3]) : Infinity;
      if (min > max) refuse('pattern is not a valid regular expression');
      if (min > PATTERN_LIM.repeat || (max !== Infinity && max > PATTERN_LIM.repeat))
        refuse(`pattern: a count {n,m} is at most ${String(PATTERN_LIM.repeat)}`);
      i += m[0].length - 1;
      q = { min, max };
    }
    if (!q) return null;
    i++;
    if (ch('?')) i++; // lazy: the same yes/no answer
    if (ch('*') || ch('+') || ch('?') || ch('{')) refuse('pattern: one quantifier per atom (no quantifier after a quantifier)');
    return q;
  }

  function alt(depth: number): Ast {
    const xs: Ast[] = [seq(depth)];
    while (ch('|')) {
      i++;
      xs.push(seq(depth));
    }
    return xs.length === 1 ? (xs[0] as Ast) : { k: 'alt', xs };
  }

  function seq(depth: number): Ast {
    const xs: Ast[] = [];
    for (;;) {
      const c = peek();
      if (c < 0 || c === cp('|') || c === cp(')')) break;
      let atom: Ast;
      let group = false;
      if (c === cp('^') || c === cp('$')) {
        i++;
        atom = { k: 'assert', op: c === cp('^') ? BOL : EOL };
      } else if (c === cp('(')) {
        i++;
        if (ch('?')) {
          if (s[i + 1] !== cp(':')) refuse('pattern: (?…) is only (?:…) here (no look-arounds or named groups)');
          i += 2;
        }
        if (depth >= 10) refuse('pattern: groups nest at most 10 deep');
        atom = alt(depth + 1);
        if (!ch(')')) refuse('pattern: a ( is not closed');
        i++;
        group = true;
      } else if (c === cp('[')) atom = { k: 'set', test: klass() };
      else if (c === cp('.')) {
        i++;
        atom = { k: 'set', test: not(isLineEnd) };
      } else if (c === cp('\\')) {
        const e = escape(false);
        if (typeof e === 'number') atom = { k: 'set', test: x => x === e };
        else if (typeof e === 'function') atom = { k: 'set', test: e };
        else atom = { k: 'assert', op: e.assert };
      } else if (c === cp('*') || c === cp('+') || c === cp('?') || c === cp('{'))
        return refuse('pattern is not a valid regular expression');
      else if (c === cp(']') || c === cp('}')) return refuse('pattern is not a valid regular expression');
      else {
        i++;
        atom = { k: 'set', test: x => x === c };
      }
      const q = quantifier();
      if (q) {
        if (group) refuse('pattern: a group may not be repeated (write the repetition inside the group)');
        if (atom.k === 'assert') refuse('pattern is not a valid regular expression');
        atom = { k: 'rep', x: atom, min: q.min, max: q.max };
      }
      xs.push(atom);
    }
    return xs.length === 1 ? (xs[0] as Ast) : { k: 'seq', xs };
  }

  const tree = alt(0);
  if (i < s.length) refuse(ch(')') ? 'pattern: a ) has no (' : 'pattern is not a valid regular expression');
  return tree;
}

/** the tree as a program for the Pike VM */
function compile(tree: Ast): Ins[] {
  const prog: Ins[] = [];
  const emit = (op: number, test: Test | null = null): number => {
    if (prog.length >= PATTERN_LIM.program) refuse('pattern is too large once its repetitions are written out');
    prog.push({ op, x: 0, y: 0, test });
    return prog.length - 1;
  };
  const at = (pc: number): Ins => prog[pc] as Ins;
  function gen(a: Ast): void {
    switch (a.k) {
      case 'set':
        emit(CHAR, a.test);
        return;
      case 'assert':
        emit(a.op);
        return;
      case 'seq':
        for (const x of a.xs) gen(x);
        return;
      case 'alt': {
        const jumps: number[] = [];
        a.xs.forEach((x, k) => {
          if (k < a.xs.length - 1) {
            const sp = emit(SPLIT);
            at(sp).x = sp + 1;
            gen(x);
            jumps.push(emit(JMP));
            at(sp).y = prog.length;
          } else gen(x);
        });
        for (const j of jumps) at(j).x = prog.length;
        return;
      }
      case 'rep': {
        for (let k = 0; k < a.min; k++) gen(a.x);
        if (a.max === Infinity) {
          const sp = emit(SPLIT);
          at(sp).x = sp + 1;
          gen(a.x);
          at(emit(JMP)).x = sp;
          at(sp).y = prog.length;
        } else {
          const outs: number[] = [];
          for (let k = a.min; k < a.max; k++) {
            const sp = emit(SPLIT);
            at(sp).x = sp + 1;
            outs.push(sp);
            gen(a.x);
          }
          for (const sp of outs) at(sp).y = prog.length;
        }
        return;
      }
    }
  }
  gen(tree);
  emit(MATCH);
  return prog;
}

/** a compiled pattern: test(value) → true, false, or null when the step budget ran out (callers treat it as no match) */
export interface ToolPattern {
  test(value: string, budget?: { left: number }): boolean | null;
}

/** compilePattern(p) → the pattern, or why it is refused (the same words patternProblem gives) */
export function compilePattern(p: unknown): { ok: true; pattern: ToolPattern } | { ok: false; why: string } {
  if (typeof p !== 'string' || !p) return { ok: false, why: 'pattern must be a non-empty regular expression' };
  if (p.length > PATTERN_LIM.length) return { ok: false, why: `pattern has at most ${String(PATTERN_LIM.length)} characters` };
  // the subset must also be JavaScript's (u flag), so that an author's tools and the app agree on what it means; RegExp only
  // parses it here, it never runs it
  try {
    new RegExp(p, 'u');
  } catch {
    return { ok: false, why: 'pattern is not a valid regular expression' };
  }
  let prog: Ins[];
  try {
    prog = compile(parse(p));
  } catch (e) {
    if (e instanceof PatternRefused) return { ok: false, why: e.message };
    throw e;
  }
  return { ok: true, pattern: { test: (v, budget) => run(prog, v, budget ?? { left: PATTERN_LIM.steps }) } };
}

/** the Pike VM: every thread advances one character at a time, at most one thread per instruction */
function run(prog: readonly Ins[], value: string, budget: { left: number }): boolean | null {
  const s = Array.from(value).map(cp);
  const n = s.length;
  const mark = new Int32Array(prog.length).fill(-1);
  const stack: number[] = [];
  let gen = 0;
  /** adds pc's closure at position p to list; true when it reaches MATCH */
  const add = (list: number[], pc0: number, p: number): boolean => {
    const prev = p > 0 ? (s[p - 1] ?? -1) : -1;
    const cur = p < n ? (s[p] ?? -1) : -1;
    const boundary = (prev >= 0 && isWord(prev)) !== (cur >= 0 && isWord(cur));
    stack.push(pc0);
    while (stack.length) {
      const pc = stack.pop() as number;
      if (mark[pc] === gen) continue;
      mark[pc] = gen;
      budget.left--;
      const ins = prog[pc] as Ins;
      switch (ins.op) {
        case CHAR:
          list.push(pc);
          break;
        case MATCH:
          stack.length = 0;
          return true;
        case JMP:
          stack.push(ins.x);
          break;
        case SPLIT:
          stack.push(ins.y, ins.x);
          break;
        case BOL:
          if (p === 0) stack.push(pc + 1);
          break;
        case EOL:
          if (p === n) stack.push(pc + 1);
          break;
        case WORD:
          if (boundary) stack.push(pc + 1);
          break;
        case NOT_WORD:
          if (!boundary) stack.push(pc + 1);
          break;
      }
    }
    return false;
  };
  let list: number[] = [];
  gen = 1;
  if (add(list, 0, 0)) return true;
  for (let p = 0; p < n; p++) {
    const c = s[p] ?? -1;
    const next: number[] = [];
    gen++;
    for (const pc of list) {
      budget.left--;
      const t = (prog[pc] as Ins).test;
      if (t && t(c) && add(next, pc + 1, p + 1)) return true;
    }
    // a match may start at every position (the pattern is not anchored unless it says ^)
    if (add(next, 0, p + 1)) return true;
    if (budget.left < 0) return null;
    list = next;
  }
  return false;
}
