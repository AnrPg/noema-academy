/**
 * Feature tags in words (engine/langcore.js): the UniMorph tags of a cell (TAG_LABEL), the owner of a possessed form, a whole cell
 * (cellLabel: V;PRS;3;SG → “present · 3rd person · singular”), what a variant asks for (variantLabel: “Make it plural”), the
 * genders. Every label is read in the current language each time (lcLabels).
 */
import { canon, cellParts } from './lang-basics.ts';
import { lcLabels, lcU, lcX } from './lang-text.ts';

/** The words for the feature tags (UniMorph) in the learner's language: TAG_LABEL.NOM → “nominative” (keys lc.expl.tag.<TAG>). */
export const TAG_LABEL = lcLabels(
  Object.fromEntries(
    [
      ...[
        'NOM',
        'ACC',
        'DAT',
        'GEN',
        'SG',
        'PL',
        'DU',
        'COLL',
        'MASC',
        'FEM',
        'NEUT',
        'DEF',
        'INDF',
        'PRS',
        'PST',
        'FUT',
        'PFV',
        'IPFV',
        'IND',
        'SBJV',
        'JUSS',
      ],
      ...[
        'IMP',
        'NFIN',
        'CSTR',
        '1',
        '2',
        '3',
        'STRG',
        'WEAK',
        'MIX',
        'SEP',
        'PFX',
        'ALT',
        'CONST',
        'POSS',
        'INFM',
        'FORM',
        'CMPR',
        'SPRL',
        'NEG',
        'PTCP',
      ],
      ...['MSDR', 'JUS', 'HAB', 'INT', 'DIR', 'POS'],
    ].map(t => [t, 'lc.expl.tag.' + t]), // i18n-ignore (tags)
  ),
);
/** The owner of a possessed form (PSS1S → “my”, keys lc.expl.owner.<person/number/gender>). */
export const OWNER = lcLabels(
  Object.fromEntries(
    ['1S', '2S', '2SM', '2SF', '3S', '3SM', '3SF', '1P', '2P', '2PM', '2PF', '3P', '3PM', '3PF', '2D', '3D'].map(t => [
      t,
      'lc.expl.owner.' + t,
    ]),
  ),
);
const ownerIs = (owner: string): string => lcX('lc.expl.ownerIs', { owner });
const label = (t: string): string => TAG_LABEL[t] || t;
/** A feature cell in words: V;PRS;3;SG → “present · 3rd person · singular”; possessed forms name the owner: N;NOM;SG;PSS1S → “nominative · singular · owner: my” */
export function cellLabel(cell: unknown): string {
  const p = cellParts(canon(cell)).slice(1),
    pss = p.find(t => /^PSS\d/.test(t));
  if (pss) return [...p.filter(t => t !== pss && t !== 'POSS').map(label), ownerIs(OWNER[pss.slice(3)] || pss.slice(3))].join(' · ');
  if (p.includes('POSS') && p[0] !== 'POSS') {
    // N;POSS;3;PL;FEM — person, number and gender are the owner's
    const own = p.filter(t => ['1', '2', '3', 'SG', 'PL', 'DU', 'MASC', 'FEM'].includes(t)),
      key =
        (own.find(t => /\d/.test(t)) || '') +
        (own.includes('PL') ? 'P' : own.includes('DU') ? 'D' : 'S') +
        (own.includes('MASC') ? 'M' : own.includes('FEM') ? 'F' : '');
    const rest = p.filter(t => t !== 'POSS' && !own.includes(t)).map(label);
    return [...rest, ownerIs(OWNER[key] || OWNER[key.slice(0, 2)] || own.join(' '))].join(' · ');
  }
  return p.map(label).join(' · ') || lcX('lc.expl.basicForm');
}
/** What a variant asks for (“Make it plural”): {parameter: {value: key}} — the change of a transform / agree / rewrite item. */
export const VARIANT_KEY: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  Polarity: { NEG: 'lc.ui.variant.negative', POS: 'lc.ui.variant.positive' },
  Mood: { INT: 'lc.ui.variant.question', IMP: 'lc.ui.variant.command' },
  Number: { PL: 'lc.ui.variant.plural', SG: 'lc.ui.variant.singular', DU: 'lc.ui.variant.dual' },
  Definiteness: { DEF: 'lc.ui.variant.definite', INDF: 'lc.ui.variant.indefinite' },
  Gender: { FEM: 'lc.ui.variant.aboutWoman', MASC: 'lc.ui.variant.aboutMan' },
  Addressee: { FEM: 'lc.ui.variant.toWoman', MASC: 'lc.ui.variant.toMan' },
  Tense: { PST: 'lc.ui.variant.past', FUT: 'lc.ui.variant.future', PRS: 'lc.ui.variant.present' },
  Aspect: { PFV: 'lc.ui.variant.completed', IPFV: 'lc.ui.variant.ongoing' },
  Formality: { formal: 'lc.ui.variant.formal', informal: 'lc.ui.variant.informal' },
  Address: { formal: 'lc.ui.variant.formal', informal: 'lc.ui.variant.informal' },
  Deixis: { FAR: 'lc.ui.variant.far', NEAR: 'lc.ui.variant.near' },
  QuestionForm: { 'A-not-A': 'lc.ui.variant.aNotA' },
  QuestionMarker: { intonation: 'lc.ui.variant.intonation' },
}; // i18n-ignore (keys)
const variantKeys = (v: Readonly<Record<string, unknown>> | null | undefined): (string | { k: string; x: unknown })[] =>
  Object.entries(v || {}).map(([k, x]) => {
    const table = VARIANT_KEY[k];
    const hit = table?.[String(x)] || table?.[String(x).split(' ')[0]?.toLowerCase() ?? ''];
    if (hit) return hit;
    return /formal/i.test(String(x)) ? (/informal/i.test(String(x)) ? 'lc.ui.variant.informal' : 'lc.ui.variant.formal') : { k, x };
  });
/** A variant in words; fmt: lcEn for the prompts. */
export const variantLabel = (v: Readonly<Record<string, unknown>> | null | undefined, fmt?: unknown): string =>
  variantKeys(v)
    .map(key =>
      typeof key === 'string' ? (typeof fmt === 'function' ? (fmt as (k: string) => string) : lcU)(key) : `${key.k}: ${String(key.x)}`,
    )
    .join(' · ');
export const GENDER_WORD = lcLabels({ MASC: 'lc.expl.tag.MASC', FEM: 'lc.expl.tag.FEM', NEUT: 'lc.expl.tag.NEUT' });
