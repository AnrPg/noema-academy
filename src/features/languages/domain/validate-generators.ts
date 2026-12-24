/**
 * P5: the generators of a grammar realization (docs/LANGUAGES.md §6.7) — types, parameters, parts of speech, cells (a cell
 * no word has is an error), lemmas and bank filters of every generator; with --strict a warning when a generator's pool is
 * empty even for a learner who knows every word. Formerly tools/validate_lang.py check_generators, with the same words.
 */
import { canon, cellErrors, UD_POS } from './langlib.ts';
import { arr, dicts, get, hasKey, isObj, iter, type Issues, pyStr, sorted, truthy, type Obj } from './py.ts';

const GEN_PARAMS = new Set([
  'type',
  'pos',
  'class',
  'cells',
  'lemmas',
  'exclude',
  'concepts',
  'count',
  'bank',
  'mode',
  'reverse',
  'tags',
  'suffixes',
]);
const GEN_BANK = new Set(['functions', 'frames', 'variant']);
const GEN_MODES: Readonly<Record<string, ReadonlySet<string>>> = {
  root_pattern: new Set(['build', 'root', 'pattern']),
  parse: new Set(['case', 'pos']),
};
const CELL_GENS = new Set(['inflect', 'principal_parts', 'paradigm', 'analyze']);
const CONNECTOR_POS = new Set(['CCONJ', 'SCONJ']);

export function checkGenerators(
  v: Issues,
  lw: string,
  lex: ReadonlyMap<string, Obj>,
  sids: ReadonlyMap<unknown, Obj>,
  grams: ReadonlyMap<string, Obj>,
  extra: ReadonlySet<string>,
  strict: boolean,
): void {
  const wordsOf = (gen: Obj): Obj[] => {
    const out: Obj[] = [];
    for (const [lid, x] of lex) {
      if (truthy(get(gen, 'pos')) && get(x, 'pos') !== get(gen, 'pos')) continue;
      if (truthy(get(gen, 'class')) && get(x, 'class') !== get(gen, 'class')) continue;
      if (truthy(get(gen, 'lemmas')) && !iter(get(gen, 'lemmas')).includes(lid)) continue;
      if (iter(get(gen, 'exclude')).includes(lid)) continue;
      if (
        truthy(get(gen, 'concepts')) &&
        !iter(get(x, 'senses')).some(c => iter(get(gen, 'concepts')).some(p => pyStr(c).startsWith(pyStr(p))))
      )
        continue;
      out.push(x);
    }
    return out;
  };
  const flat = (s: Obj): Obj[] => {
    const out: Obj[] = [];
    for (const k of dicts(get(s, 'tokens'))) {
      if (truthy(get(k, 'p'))) continue;
      out.push(...(truthy(get(k, 'parts')) ? dicts(get(k, 'parts')) : [k]));
    }
    return out;
  };
  const sents = (s: Obj, fns: unknown[], bank: Obj): boolean =>
    truthy(get(bank, 'frames'))
      ? iter(get(bank, 'frames')).includes(get(s, 'frame'))
      : fns.every(f => iter(get(s, 'functions')).includes(f));
  for (const [fid, g] of grams) {
    if (!truthy(g)) continue;
    const where = `${lw}/grammar/${fid}.json`;
    dicts(get(g, 'generators')).forEach((gen, i) => {
      const t = get(gen, 'type'),
        gw = `${where} · generator ${i + 1} (${pyStr(t)})`;
      for (const k of Object.keys(gen))
        if (!GEN_PARAMS.has(k)) v.E(gw, `unknown parameter “${k}” (known: ${sorted(GEN_PARAMS).join(', ')})`);
      if (truthy(get(gen, 'pos')) && !UD_POS.has(pyStr(get(gen, 'pos'))))
        v.E(gw, `pos “${pyStr(get(gen, 'pos'))}” is not a UD part of speech`);
      for (const k of ['cells', 'lemmas', 'exclude', 'concepts'])
        if (hasKey(gen, k) && !(Array.isArray(get(gen, k)) && arr(get(gen, k)).every(x => typeof x === 'string')))
          v.E(gw, `${k} must be a list of strings`);
      for (const k of iter(get(gen, 'bank')))
        if (!GEN_BANK.has(pyStr(k))) v.E(gw, `bank: unknown filter “${pyStr(k)}” (functions, frames, variant)`);
      const modes = typeof t === 'string' && Object.prototype.hasOwnProperty.call(GEN_MODES, t) ? GEN_MODES[t] : undefined;
      if (modes) {
        const mk = t === 'root_pattern' ? 'mode' : 'tags',
          mv = get(gen, mk);
        if (!(mv === undefined || mv === null || (typeof mv === 'string' && modes.has(mv))))
          v.E(gw, `${mk} must be one of ${sorted(modes).join(', ')}`);
      }
      if (hasKey(gen, 'reverse') && typeof get(gen, 'reverse') !== 'boolean') v.E(gw, 'reverse must be true or false');
      for (const l of [...iter(get(gen, 'lemmas')), ...iter(get(gen, 'exclude'))])
        if (typeof l === 'string' && !lex.has(l)) v.E(gw, `“${l}” is not a word of this language`);
      const ts = pyStr(t);
      const ws = CELL_GENS.has(ts) || ts === 'root_pattern' ? wordsOf(gen) : [];
      if (CELL_GENS.has(ts))
        for (const c of iter(get(gen, 'cells'))) {
          if (typeof c !== 'string') continue;
          const errs = cellErrors(c, extra);
          for (const e of errs) v.E(gw, `${c}: ${e}`);
          if (
            !errs.length &&
            !ws.some(w => Object.keys(isObj(get(w, 'forms')) ? (get(w, 'forms') as Obj) : {}).some(x => canon(x) === canon(c)))
          )
            v.E(gw, `cell ${c}: no word${truthy(get(gen, 'pos')) ? ' (' + pyStr(get(gen, 'pos')) + ')' : ''} of the language has it`);
        }
      if (!strict) return;
      // the pool for a learner who knows every word
      const bank = isObj(get(gen, 'bank')) ? (get(gen, 'bank') as Obj) : {};
      const fns = truthy(get(bank, 'functions')) ? iter(get(bank, 'functions')) : [fid];
      const ss = [...sids.values()].filter(s => sents(s, fns, bank));
      const formsOf = (w: Obj): string[] => Object.keys(isObj(get(w, 'forms')) ? (get(w, 'forms') as Obj) : {});
      let n: number | null = null;
      if (CELL_GENS.has(ts)) {
        const cells = iter(truthy(get(gen, 'cells')) ? get(gen, 'cells') : get(g, 'paradigmCells')).map(c => canon(pyStr(c)));
        n = ws.filter(
          w =>
            (!cells.length || formsOf(w).some(c => cells.includes(canon(c)))) &&
            formsOf(w).length >= (ts === 'paradigm' || ts === 'analyze' ? 2 : 1),
        ).length;
      } else if (ts === 'root_pattern') {
        const rp = (w: Obj): boolean => {
          const f = get(w, 'features');
          return typeof get(f, 'root') === 'string' && ['pattern', 'verbForm', 'binyan'].some(k => typeof get(f, k) === 'string');
        };
        n = ws.filter(rp).length;
      } else if (ts === 'agree' || ts === 'contrast' || ts === 'transform') {
        const lists = (s: Obj): boolean =>
          truthy(get(bank, 'frames'))
            ? iter(get(bank, 'frames')).includes(get(s, 'frame'))
            : truthy(get(bank, 'functions'))
              ? fns.every(f => iter(get(s, 'functions')).includes(f))
              : iter(get(s, 'functions')).includes(fid);
        n = [...sids.values()].filter(s => {
          const vo = get(s, 'variantOf');
          const orig = sids.get(vo);
          return (
            vo !== undefined &&
            orig !== undefined &&
            (lists(s) || (!truthy(get(bank, 'functions')) && !truthy(get(bank, 'frames')) && lists(orig))) &&
            (!truthy(get(bank, 'variant')) || iter(get(s, 'variant')).includes(get(bank, 'variant')))
          );
        }).length;
      } else if (ts === 'morph_build') {
        n = ss.reduce((a, s) => a + dicts(get(s, 'tokens')).filter(k => truthy(get(k, 'parts'))).length, 0);
      } else if (ts === 'combine') {
        n = ss.filter(s => flat(s).filter(k => CONNECTOR_POS.has(pyStr(get(lex.get(pyStr(get(k, 'l'))), 'pos')))).length === 1).length;
      } else if (['parse', 'gloss', 'proofread', 'build_sentence', 'word_order', 'sentence_meaning'].includes(ts)) {
        n = ss.length;
      }
      if (n === 0) v.W(gw, 'makes no exercise even for a learner who knows every word (the pool is empty)');
    });
  }
}
