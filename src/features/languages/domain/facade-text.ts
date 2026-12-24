/**
 * The text rules of the explanation facades (D19, docs/language-packs.md §3–§4): which language names a learner text may
 * carry (provenance, older stages, varieties of the course languages, quoted glosses …), English-anchored explanations, the
 * structured Markdown subset of notes (R2), and the target-language runs a translation keeps byte for byte. The one source
 * of tools/lang_facade.py (a shim over build/noema-tools.cjs); same verdicts and the same words. Pure: the names of the
 * languages (tools/i18n/langnames/<locale>.json) are handed in.
 */
import { sha256Hex } from '../../../kernel/bytes.ts';
import { cpBefore, cpHead, finditer, findall, plen, pyEscape, pyLower, pyRe, pyStrip, sorted } from './py.ts';

export const MASTER = 'en';
/** supported natives = the UI locales' languages */
export const SUPPORTED = ['en', 'el', 'ru', 'fr', 'ar', 'de', 'hi', 'zh', 'ja', 'it', 'es', 'sq', 'pt', 'tr'] as const;
export const LOCALES = [
  'en',
  'el',
  'ru',
  'fr',
  'ar-EG',
  'de',
  'hi',
  'zh-Hans',
  'zh-Hant',
  'ja',
  'it',
  'es-ES',
  'sq',
  'pt-PT',
  'tr',
] as const;
export const TYPES = ['fusional', 'agglutinating', 'isolating', 'polysynthetic'] as const;
export const REQUIRED_GROUPS = ['type:fusional', 'type:agglutinating', 'type:isolating', 'type:polysynthetic', 'branch:Semitic'] as const;
export const GROUP_PREFIXES = ['type:', 'branch:', 'family:'] as const;
export const TEXT_KINDS = ['gloss', 'prose', 'mixed'] as const;
const SUPPORTED_SET: ReadonlySet<string> = new Set(SUPPORTED);
export const isSupported = (c: string): boolean => SUPPORTED_SET.has(c);
export const isGroup = (f: string): boolean => GROUP_PREFIXES.some(p => f.startsWith(p));

/** The language of a locale: ar-EG → ar, zh-Hant → zh, pt-PT → pt. */
export const localeLang = (loc: string | null | undefined): string => pyLower((loc || '').split('-')[0] ?? '');
/** The hash of a master text (`src` of a facade entry): the first 12 hex digits of its SHA-256. */
export const textHash = (text: string): string => sha256Hex(text).slice(0, 12);
/** Is a note for `for` one of the locale's OWN notes (its language, or a type / branch / family)? — the first section “From
 *  your languages” for a learner of this language (§2.2). A locale facade carries ALL notes (R1); its own notes are Tier 1. */
export const shows = (loc: string, for_: unknown): boolean => typeof for_ === 'string' && (for_ === localeLang(loc) || isGroup(for_));

/* ---------------------------------------------------------------- target-language runs (kept byte-identical in every locale) */
const RUN_CHARS = String.raw`\u{590}-\u{5ff}\u{fb1d}-\u{fb4f}\u{600}-\u{6ff}\u{750}-\u{77f}\u{8a0}-\u{8ff}\u{fb50}-\u{fdff}\u{fe70}-\u{feff}\u{3400}-\u{4dbf}\u{4e00}-\u{9fff}\u{f900}-\u{faff}`;
const SCRIPT_RUN = new RegExp(String.raw`[${RUN_CHARS}\u{3000}-\u{303f}]+(?:[ \u{200c}\u{200d}]?[${RUN_CHARS}]+)*`, 'gu');
const MARKED = String.raw`\u{c0}-\u{d6}\u{d8}-\u{f6}\u{f8}-\u{24f}\u{1e00}-\u{1eff}\u{2be}\u{2bf}`;
const LATIN_MARKED = new RegExp(String.raw`[A-Za-z\u{2be}\u{2bf}'\u{2019}\-]*[${MARKED}][A-Za-z${MARKED}'\u{2019}\-]*`, 'gu');
const STARRED = pyRe(String.raw`\*[^\s,;.)\]]+`, 'g');
const NUMBER = pyRe(String.raw`\d+(?:[.,:]\d+)*`, 'g');
/** Python's [^\W\d_]: letters and the numbers that are no decimal digits */
const LETTER = String.raw`[\p{L}\p{Nl}\p{No}]`;
export const WORD = new RegExp(String.raw`${LETTER}+(?:['’\-]${LETTER}+)*`, 'gu');

/** Wrong / reconstructed forms (*gegesst, *paʕala) — not the Markdown emphasis of R2 (**key**, *cited*). */
export function starred(s: string): string[] {
  const out: string[] = [];
  for (const m of finditer(STARRED, s)) {
    const a = m.index,
      b = a + m[0].length;
    if ((a && s.charAt(a - 1) === '*') || s.charAt(a + 1) === '*') continue; // ** bold
    const w = m[0].replace(/\*+$/, '');
    if (m[0].endsWith('*') || s.charAt(b) === '*') continue; // *italic*
    out.push(w);
  }
  return out;
}

// Words with diacritics that are ordinary English (loanwords, place names): a translation says them its own way (καφέ, χαλαπένιο)
const LOANWORDS: ReadonlySet<string> = new Set(
  `café cafés soirée soirées purée purées crèche crèches risqué frisée jalapeño jalapeños jícama jícamas yacón padrón yucatán
provençal provençale naïve naïvely naïveté façade façades résumé résumés cliché clichés entrée entrées fiancé fiancée déjà vu protégé rosé
sauté sautéed sautéing piñata piñatas piña señor señora señorita mañana pokémon brûlée crème flambé flambéed consommé pâté pâtés glacé
açaí éclair éclairs élite début décor voilà tête touché passé exposé appliqué lamé moiré matelassé crêpe crêpes bisqué bouillabaisse
canapé canapés négligée attaché première premières naïf coöperate zoölogy mêlée outré arête protégés dénouement détente émigré émigrés
communiqué blasé recherché divorcée habanero piñón piñones guaraná caña jalapeño ñandú tamalé chipotlé müsli muesli über doppelgänger
angström ångström gruyère emmentaler crème fraîche señorío são paulo bogotá méxico perú panamá yucatán córdoba málaga cádiz
québec montréal zürich düsseldorf köln münchen`.split(/\s+/),
);
const TRANSLIT = new RegExp(
  String.raw`[\u{2be}\u{2bf}\u{2bc}\u{2bb}\u{101}\u{113}\u{12b}\u{14d}\u{16b}\u{233}\u{1d6}\u{1ce}\u{11b}\u{1d0}\u{1d2}\u{1d4}\u{1da}\u{1dc}\u{1e25}\u{1e2b}\u{1e6d}\u{1e63}\u{1e0d}\u{1e93}\u{1e6f}\u{1e0f}\u{121}\u{161}\u{17e}\u{10d}\u{159}\u{1e7}\u{1e5b}\u{1e47}\u{1e43}\u{15b}\u{1e96}\u{1e33}\u{1e7f}\u{1e35}\u{1e45}\u{1e37}\u{1e07}\u{1e21}\u{1e05}\u{1e57}\u{1e5f}\u{1e59}\u{1e61}\u{1e6b}\u{1e95}\u{1e29}\u{100}\u{112}\u{12a}\u{14c}\u{16a}\u{1cd}\u{11a}\u{1cf}\u{1d1}\u{1d3}\u{1e24}\u{1e2a}\u{1e6c}\u{1e62}\u{1e0c}\u{1e92}\u{1e6e}\u{1e0e}\u{120}\u{160}\u{17d}\u{10c}\u{158}\u{1e6}\u{1e5a}\u{1e46}\u{1e42}\u{15a}\u{1e32}\u{1e34}\u{1e44}\u{1e36}]`,
  'u',
);
const HYPHEN_EN: ReadonlySet<string> = new Set(
  ['type', 'clause', 'like', 'style', 'form', 'forms', 'based', 'word', 'words', 'sound', 'pattern', 'verb', 'verbs', 'noun'].concat([
    'nouns',
    'ending',
    'endings',
    'stem',
    'construction',
    'phrase',
    'prefix',
    'suffix',
    'root',
    'speaking',
    'speakers',
    'era',
    'period',
  ]),
);
const MARKED_CH = new RegExp(`[${MARKED}]`, 'u');
const UPPER = /^\p{Uppercase}/u;

/** A Latin word with a diacritic → the part every locale keeps (a transliteration, pinyin, a form of a Latin-script course
 *  language), or null: an English word or loanword (café, jalapeño, Yucatán) that a translation renders its own way. */
export function markedRun(w0: string, L: string | null, forms: ReadonlySet<string> | null, course: ReadonlySet<string>): string | null {
  let w = w0.replace(/^['’"”“-]+|['’"”“-]+$/g, '');
  w = w.replace(/['’]s$/, ''); // Baṭṭūṭa’s → Baṭṭūṭa
  if (w.includes('-')) {
    // faʿīl-type, während-clause → the marked part
    const parts = w.split('-');
    if (parts.every(x => MARKED_CH.test(x) || HYPHEN_EN.has(pyLower(x))) && parts.some(x => HYPHEN_EN.has(pyLower(x))))
      w = parts.filter(x => !HYPHEN_EN.has(pyLower(x))).join('-');
  }
  if (plen(w) < 2 || !MARKED_CH.test(w)) return null;
  const low = pyLower(w);
  if (LOANWORDS.has(low) || (low.endsWith('s') && LOANWORDS.has(low.slice(0, -1)))) return null;
  if (UPPER.test(w) && low.endsWith('ic') && TRANSLIT.test(w)) return null; // Qurʾānic: an English adjective of a name
  if (TRANSLIT.test(w)) return w; // a transliteration (qaruba, faʿīl), pinyin with a macron or caron
  if (forms && forms.has(low)) return w; // a form of a course language (während, Mädchen)
  if (L && course.has(L)) return w; // a text of a course language: its romanization (karóv, chá)
  return null;
}

/** What `runs` needs of a text. */
export interface RunText {
  readonly text: string;
  readonly L: string | null;
  readonly kind: string;
}
/** The parts of a master text that every locale keeps byte-identical. */
export function runs(
  t: RunText,
  forms: ReadonlySet<string> | null = null,
  course: ReadonlySet<string> = new Set(),
  allForms: ReadonlySet<string> | null = null,
): string[] {
  const s = t.text;
  const marked = findall(LATIN_MARKED, s).map(w => markedRun(w, t.L, allForms !== null ? allForms : forms, course));
  const out = [...findall(SCRIPT_RUN, s), ...starred(s), ...findall(NUMBER, s), ...marked.filter((w): w is string => !!w)];
  if (t.kind === 'mixed' && forms && forms.size) {
    const ws = findall(WORD, s);
    if (ws.length && ws.every(w => forms.has(pyLower(w)))) out.push(pyStrip(s)); // a cell written in the language itself
  }
  return out.filter(r => pyStrip(r) !== '');
}

/** A run is kept when it is in the translation byte for byte; a number may take the locale's separators (3,500 ↔ 3.500,
 *  2.5 ↔ 2,5): the digits stay identical. */
export function runKept(r: string, text: string): boolean {
  if (text.includes(r)) return true;
  if (pyRe(String.raw`^\d+(?:[.,:]\d+)*$`).test(r) && /[.,]/.test(r)) {
    const alt = Array.from(r, ch => (ch === '.' || ch === ',' ? '[.,\u00a0\u202f ]' : pyEscape(ch))).join('');
    return pyRe(String.raw`(?<![\d.,])` + alt + String.raw`(?![\d])`).test(text);
  }
  return false;
}

/* ---------------------------------------------------------------- language names (CLDR) */
/** code → name of the language in a locale (tools/i18n/langnames/<locale>.json), in the file's order */
export type LangNames = ReadonlyMap<string, string>;

const EN_EXTRA: ReadonlyArray<readonly [string, string]> = Object.entries({
  Farsi: 'fa',
  Mandarin: 'zh',
  'Old Norse': 'non',
  'Proto-Indo-European': 'ine',
  'Proto-Germanic': 'gem',
  'Proto-Slavic': 'sla',
  'Proto-Semitic': 'sem',
  Romance: 'roa',
  Slavic: 'sla',
  Slavonic: 'sla',
  Turkic: 'trk',
  Celtic: 'cel',
  Bantu: 'bnt',
  Uralic: 'urj',
  'Finno-Ugric': 'urj',
  Scandinavian: 'gmq',
  Nordic: 'gmq',
  Iranian: 'ira',
  'Indo-Aryan': 'inc',
  'Anglo-Saxon': 'ang',
  Castilian: 'es',
  'Brazilian Portuguese': 'pt',
  'Ottoman Turkish': 'ota',
  Ottoman: 'ota',
  Sanskrit: 'sa',
  Aramaic: 'arc',
  Akkadian: 'akk',
  Phoenician: 'phn',
  Syriac: 'syc',
  Coptic: 'cop',
  Egyptian: 'egy',
  'Ge’ez': 'gez',
  "Ge'ez": 'gez',
  Ladino: 'lad',
  Nahuatl: 'nah',
  Klingon: 'tlh',
  Mongol: 'mn',
});
const COURSE_ALIASES: Readonly<Record<string, readonly string[]>> = {
  zh: ['Mandarin', 'Putonghua', 'Chinese', 'Cantonese'],
  ar: ['Arabic'],
  he: ['Hebrew', 'Ivrit'],
  de: ['German'],
};
const EN_SKIP = [
  'Afar',
  'Mari',
  'Tonga',
  'Kongo',
  'Venda',
  'Sango',
  'Komi',
  'Luba',
  'Interlingua',
  'Interlingue',
  'Ido',
  'Ewe',
  'Twi',
].concat([
  'Fon',
  'Ga',
  'Yi',
  'Root',
  'Bini',
  'Mono',
  'Ossetic',
  'Duala',
  'Dinka',
  'Fang',
  'Herero',
  'Kaje',
  'Kako',
  'Moksha',
  'Nama',
  'Fulah',
]);
const NOT_A_LANGUAGE_AFTER = pyRe(
  String.raw`^\s*(?:script|alphabet|letters?|characters?|transliteration|romanization|capitals?|punctuation|` +
    String.raw`digits?|numerals?|keyboard|type|font|text\b|print)`,
  'i',
);
const INFLECTING: ReadonlySet<string> = new Set(['el', 'ru', 'de', 'it', 'es', 'pt', 'sq', 'fr']);
// Names of (mostly small) languages that are ordinary words of the locale: never matched as a language name there
const STOP_LATIN = ['ga', 'fon', 'mono', 'ido', 'yi'];
const LOCALE_STOP: Readonly<Record<string, readonly string[]>> = {
  el: [
    'βεγγαλικά',
    'σαν',
    'σένα',
    'λάμπα',
    'πάλι',
    'κομ',
    'γκα',
    'τζου',
    'μέρου',
    'μέτα',
    'κρι',
    'μπαμπάρα',
    'σάνγκο',
    'μάνο',
    'μόνο',
  ].concat(['τόνγκα', 'έουε', 'φον', 'ίντο', 'νάμα', 'φανγκ', 'μάρι', 'κόμι', 'λούμπα', 'ντουάλα']),
  ru: ['га', 'фон', 'моно', 'коми', 'йи', 'идо'],
  fr: ['ga', 'fon', 'mono', 'ido', 'yi', 'fang'],
  de: STOP_LATIN,
  it: STOP_LATIN,
  es: STOP_LATIN,
  pt: STOP_LATIN,
  sq: STOP_LATIN,
};
const LOCALE_CODE_FIX: Readonly<Record<string, Readonly<Record<string, string>>>> = { el: { den: 'sla', rm: 'roa' } };
const VARIETY_CODES: Readonly<Record<string, readonly string[]>> = {
  zh: ['yue', 'wuu', 'hak', 'nan', 'cmn', 'hsn', 'gan', 'cdo', 'cjy', 'cpx', 'mnp', 'czh'],
  ar: ['arz', 'apc', 'acm', 'ary', 'aeb', 'arq', 'afb', 'ajp', 'ayl', 'apd', 'ars', 'acw', 'shu', 'abv', 'arb'],
  de: ['gsw', 'bar', 'nds', 'ksh', 'pfl', 'swg', 'sxu', 'vmf', 'pdc', 'ltz'],
  he: ['hbo'],
};
// what follows a name that makes it no language (Latin script, a French wrench, Gothic letters)
const NOT_A_LANGUAGE_AFTER_LOC: Readonly<Record<string, RegExp>> = {
  el: pyRe(
    String.raw`^\s*(?:(?:της|του|τους|των|τις|τα)\s+)?(?:αλφάβητ\w*|γραφ(?:ή|ής|ές|ών)\b|γράμμα\w*|γραμμάτων|χαρακτήρ\w*|μεταγραφ\w*|στοιχεί\w*|` +
      String.raw`κεφαλαί\w*|ψηφί\w*|αριθμ\w*|κλειδ\w*|πληκτρολόγι\w*|γραμματοσειρ\w*)`,
    'i',
  ),
};
const EL_ADJ = pyRe(String.raw`^(.{3,}ικ|.{3,}ζικ|.{3,}σκ)(?:ά|α|ή|η|ό|ο)$`); // Ελληνικά, Λατινικά, Καντονέζικα → their stem
const EL_ADJ_ENDINGS = '(?:ά|α|ή|η|ής|ης|ό|ο|ού|ου|ών|ων|ές|ες|ές|οί|οι|ός|ος|ούς|ους|ών|ήν|ην)';

/** A name of a language outside the course found in a text: [code, the name as written, start, end] (UTF-16 indices). */
export type NameHit = readonly [string | null, string, number, number];

/** Finds names of languages outside the course in a text of one locale. */
export class NameMatcher {
  readonly kind: 'en' | 'stem';
  /** en: the names, longest first, and their codes */
  readonly code: ReadonlyMap<string, string>;
  readonly rx: RegExp | null;
  /** en: the names without the hyphen rule (Latin-based, Greek-derived) */
  readonly loose: RegExp | null = null;
  private readonly groupCode: ReadonlyMap<string, string> | null = null;
  private readonly afterRx: RegExp | null = null;

  constructor(loc: string, names: LangNames, courseCodes: readonly string[], allow: Iterable<string> = []) {
    const allowed = new Set([...allow, ...courseCodes]);
    const courseNames = new Set<string>();
    for (const c of courseCodes)
      for (const n of [names.get(c) ?? '', ...(loc === 'en' ? (COURSE_ALIASES[c] ?? []) : [])]) if (n) courseNames.add(n);
    for (const c of courseCodes) for (const v of VARIETY_CODES[c] ?? []) allowed.add(v); // Cantonese, Egyptian Arabic, Swiss German: the course's own
    let cand = new Map<string, string>();
    for (const [c, n] of names) {
      if (allowed.has(c) || !n) continue;
      if ([...courseNames].some(cn => cn && pyLower(n).includes(pyLower(cn)))) continue; // “Egyptian Arabic”, “Swiss German”: a course language
      if (!cand.has(n)) cand.set(n, c);
    }
    if (loc === 'en') {
      for (const [n, c] of EN_EXTRA) if (!allowed.has(c) && !courseNames.has(n) && !cand.has(n)) cand.set(n, c);
      cand = new Map([...cand].filter(([n]) => plen(n) >= 4 || n === 'Lao'));
      for (const n of EN_SKIP) cand.delete(n);
      for (const c of allowed) for (const n of [...(COURSE_ALIASES[c] ?? []), ...sorted(VARIETIES[c] ?? [])]) cand.delete(n); // the course's own names (and the varieties of its languages) are never outside it
      const items = [...cand].sort((a, b) => plen(b[0]) - plen(a[0]));
      const body = items.map(([n]) => pyEscape(n)).join('|');
      this.rx = items.length ? pyRe(String.raw`(?<![\w-])(` + body + String.raw`)(?![\w-])`, 'g') : null;
      this.loose = items.length ? pyRe(String.raw`(?<!\w)(` + body + String.raw`)(?!\w)`, 'g') : null;
      this.code = new Map(items);
      this.kind = 'en';
      return;
    }
    const lang = localeLang(loc);
    const stop = new Set(LOCALE_STOP[lang] ?? []);
    let pats: [string, string, string, string | null][] = [];
    for (const [n, c] of cand) {
      const low = pyLower(n);
      if (stop.has(low)) continue; // an ordinary word of the locale (el σαν, πάλι, λάμπα): not a name worth matching
      if (lang === 'el') {
        // whole words: an adjectival name (Ελληνικά, Λατινικά) with its endings, any other name as written
        const m = EL_ADJ.exec(low);
        pats.push([low, c, n, m ? (m[1] ?? '') + EL_ADJ_ENDINGS : pyEscape(low)]);
        continue;
      }
      const cps = Array.from(low);
      let stems: string[];
      if (lang === 'zh' || lang === 'ja') {
        stems = [low];
        if (cps.length > 2 && '语語文'.includes(cps[cps.length - 1] ?? '')) {
          const s = cps.slice(0, -1).join('');
          if (s !== low) stems.push(s);
        }
      } else if (lang === 'ar') {
        const s = low.replace(/^ال/u, '').replace(/(ية|ي)$/u, '');
        stems = [plen(s) >= 3 ? s : low];
      } else if (INFLECTING.has(lang) && cps.length >= 6 && !low.includes(' ')) {
        stems = [cps.slice(0, cps.length >= 8 ? -2 : -1).join('')];
      } else stems = [low];
      for (const s of stems) pats.push([s, c, n, null]);
    }
    pats.sort((a, b) => plen(b[0]) - plen(a[0]));
    const fix = LOCALE_CODE_FIX[lang] ?? {}; // a family adjective that CLDR gives to one small language (el Σλαβικά = Slave)
    if (lang === 'el') {
      // whole-word matching (σαν ≠ Σαν, the Shan language; Κονγκ in Χονγκ Κονγκ ≠ Κονγκό)
      this.rx = pats.length
        ? pyRe(String.raw`(?<!\w)(?:` + pats.map(([, , , rx], i) => `(?P<n${i}>${rx ?? ''})`).join('|') + String.raw`)(?!\w)`, 'g')
        : null;
      this.groupCode = new Map(pats.map(([, c], i) => [`n${i}`, fix[c] ?? c]));
    } else {
      const body = pats.map(([s]) => pyEscape(s)).join('|');
      if (['zh', 'ja', 'ar', 'hi'].includes(lang)) this.rx = pats.length ? pyRe('(' + body + ')', 'g') : null;
      else this.rx = pats.length ? pyRe(String.raw`(?<!\w)(` + body + String.raw`)\w*`, 'g') : null;
    }
    pats = pats.map(([s, c, n, rx]) => [s, fix[c] ?? c, n, rx]);
    this.code = new Map(pats.map(([s, c]) => [s, c]));
    this.afterRx = NOT_A_LANGUAGE_AFTER_LOC[lang] ?? null;
    this.kind = 'stem';
  }

  find(text: string): NameHit[] {
    if (!this.rx) return [];
    const out: NameHit[] = [];
    const src = this.kind === 'en' ? text : pyLower(text);
    for (const m of finditer(this.rx, src)) {
      const a = m.index,
        b = a + m[0].length;
      if (this.groupCode) {
        if (this.afterRx && this.afterRx.test(text.slice(b))) continue;
        const g = Object.entries(m.groups ?? {}).find(([, v]) => typeof v === 'string');
        out.push([g ? (this.groupCode.get(g[0]) ?? null) : null, text.slice(a, b), a, b]);
        continue;
      }
      const n = m[1] ?? '';
      if (this.kind === 'en' && n === 'Latin' && NOT_A_LANGUAGE_AFTER.test(text.slice(b))) continue;
      out.push([this.code.get(n) ?? null, text.slice(a, b), a, b]);
    }
    return out;
  }
}

/* ---------------------------------------------------------------- when a language name is no comparison */
const PROV_BEFORE = pyRe(
  String.raw`\b(?:from|borrowed|borrowing|borrowings|loan|loans|loanword|loanwords|loan-word|via|through|calque[sd]?|calque of|derived|derives|` +
    String.raw`adopted|taken|ultimately|origin|originally|coined|transmitted|entered|reached|inherited|descends?|goes back|went back|` +
    String.raw`back to|came|comes|travelled|traveled|passed|influenced|influence|after|translation of|translates|translating|` +
    String.raw`translated|matching|match of|renders?|rendering|modell?ed on|gave|spread|wanderword|doublet|followed|half|import of)\b[^.;:!?]*$`,
  'i',
);
const PROV_AFTER = pyRe(
  String.raw`^[\s\w/-]{0,12}?\b(?:origin|origins|original|loan|loans|loanword|loanwords|borrowing|borrowings|source|etymon|root|roots|` +
    String.raw`name|names|nickname|word|words|term|terms|spelling|calque|etymology|past|history|form|forms|entry|entries|letters?|` +
    String.raw`alphabet|script|kanji|plural|pronunciation|way|import|numbers|numerals|sound|in sound)\b`,
  'i',
);
const COMPARE_BEFORE = pyRe(
  String.raw`\b(?:cognate|cognates|compare[sd]?|cf\.?|like|unlike|as in|related to|same as|akin|similar|similarly|` +
    String.raw`resembles?|equivalent|corresponds?|false friends?|also in|just as|different from|differs?|whereas|while in|` +
    String.raw`speakers of|learners of|matches|shared with|cousin|cousins)\b[^.;:!?]*$`,
  'i',
);
const SAME_SOURCE = pyRe(String.raw`\bthe same\s+$`, 'i'); // “the same Persian word”: one source, not a comparison
const IS_FORM = pyRe(String.raw`\b(?:is|are)\s+(?:the\s+|a\s+|an\s+)?$`, 'i'); // “каперсы is the Greek κάππαρις”
const PART_OF = pyRe(String.raw`^\s+[^\s+]+(?:\s+\([^)]*\))?(?:\s+[^\s+]+)?\s*\+`); // Greek τῆλε + φωνή, Japanese 海苔 (nori) + Blatt
const GLOSS_PAREN = pyRe(String.raw`[^\x00-\x7f]\s*\(\s*$`); // 希腊人 (Greek)
const ARROW = pyRe(String.raw`→|←|>\s*$|^\s*>`);
const PROV_LAST = pyRe(String.raw`\b(?:from|through|via|back to|borrowed)\b`, 'i');
// older stages and languages without living native speakers: naming them is etymology or history, never a comparison a learner could use
const STAGE_WORDS =
  'Old|Middle|Ancient|Classical|Medieval|Mediaeval|Late|Early|Byzantine|Vulgar|Biblical|Koine|Koiné|Archaic|Imperial|' +
  'Babylonian|Assyrian|Mishnaic|Hellenistic|Ecclesiastical|Church|Scholarly|Botanical|Scientific|Neo';
const STAGE_BEFORE = pyRe(String.raw`(?:\b(?:Proto|Pre)-|\b(?:` + STAGE_WORDS + String.raw`)[\s-]+(?:\w+\s+)?)$`); // Old High …, Proto-…, Late Latin
const STAGE_NAME = pyRe(String.raw`^(?:(?:Proto|Pre)-|(?:` + STAGE_WORDS + String.raw`)\s)`);
const HISTORIC: ReadonlySet<string> = new Set(
  ['Latin', 'Ancient Greek', 'Akkadian', 'Ugaritic', 'Phoenician', 'Punic', 'Sumerian', 'Elamite', 'Hittite', 'Gothic', 'Sanskrit'].concat(
    [
      'Pali',
      'Avestan',
      'Ge’ez',
      "Ge'ez",
      'Geez',
      'Geʿez',
      'Coptic',
      'Egyptian',
      'Ancient Egyptian',
      'Syriac',
      'Classical Syriac',
      'Aramaic',
    ],
    ['Old Norse', 'Anglo-Saxon', 'Ottoman', 'Ottoman Turkish', 'Old South Arabian', 'Sogdian', 'Parthian', 'Tocharian', 'Etruscan'],
    ['Oscan', 'Umbrian', 'Hebrew (Biblical)', 'Literary Chinese', 'Classical Chinese', 'Bactrian', 'Xianbei', 'Safaitic', 'Prussian'],
  ),
);
// a following word that shows the name is not about a language: cooking, plants, places, people (Welsh onion, Greek and Turkish families)
const NOT_A_LANGUAGE_NOUN = pyRe(
  String.raw`^(?:\s*(?:,|and|or|/)\s*[A-Z][\w-]+)*(?:\s+[a-z][\w-]+)?\s+(?:` +
    'cuisine|cooking|cookery|kitchen|kitchens|food|foods|dish|dishes|meal|meals|soup|soups|stew|curry|curries|salad|salads|' +
    'recipe|recipes|restaurant|restaurants|menu|menus|market|markets|shop|shops|bakery|bakeries|cafés?|bar|bars|breakfast|tea|teas|coffee|beer|wine|' +
    'liqueur|cheese|bread|laverbread|pastry|sweets|dessert|desserts|fries|aspic|borscht|horchata|style|variety|varieties|cultivar|cultivars|' +
    'vegetable|vegetables|plant|plants|leaf|leaves|greens|brassica|brassicas|fruit|fruits|tree|trees|flower|flowers|thistle|speciality|specialty|' +
    'cucumber|cucumbers|onion|onions|cabbage|cabbages|lettuce|mustard|radish|radishes|chives|garlic|leek|leeks|melon|melons|' +
    'pear|pears|plum|plums|cherry|cherries|lemon|lemons|lime|limes|orange|oranges|pepper|peppers|chili|chilli|chillies|pea|peas|' +
    'seaweed|seaweeds|spinach|cress|parsley|basil|mint|herbs?|spices?|rice|noodles|dumplings|bean|beans|lentils?|grain|' +
    'garden|gardens|church|churches|coast|coasts|island|islands|mountains?|valley|gulf|Gulf|sea|Sea|harbour|harbor|port|Guiana|Riviera|Alps|' +
    'empire|Empire|kings?|court|army|Academy|academy|city|cities|town|towns|village|villages|' +
    'people|peoples|families|family|themselves|traders?|merchants?|settlers?|immigrants?|cooks?|chefs?|farmers?|monks?|scholars?|botanists?|' +
    'tradition|traditions|custom|customs|festival|festivals|holiday|holidays|calendar|culture|art|music|carpets?|rugs?|' +
    String.raw`medicine|herbalists?|farming|growers?|scientists?|galleons|ships|sailors|explorers|Wikipedia|dashi|kimchi|symbolism|elegance|products)\b`,
);
const GRAMMAR_AFTER = pyRe(
  String.raw`^\s*\b(?:has|had|have|is|uses|marks|puts|says|grammar|verbs?|nouns?|cases?|tenses?|speakers?|learners?)\b`,
  'i',
);
// varieties of the course languages (CLDR lists some as languages of their own): a variety of a course language is the course
const VARIETIES: Readonly<Record<string, readonly string[]>> = {
  ar: ['Egyptian', 'Levantine', 'Gulf', 'Maghrebi', 'Moroccan', 'Najdi', 'Hejazi', 'Iraqi', 'Sudanese', 'Tunisian', 'Algerian'].concat([
    'Libyan',
    'Hassaniya',
    'Hassaniyya',
    'Yemeni',
    'Palestinian',
    'Syrian',
    'Lebanese',
    'Jordanian',
    'Bedouin',
  ]),
  de: ['Bavarian', 'Alemannic', 'Swabian', 'Colognian', 'Kölsch', 'Low German', 'Swiss German', 'Austrian German'].concat([
    'Palatine German',
    'Upper Saxon',
    'Franconian',
    'Walser',
  ]),
  zh: ['Cantonese', 'Hakka', 'Hokkien', 'Teochew', 'Shanghainese', 'Min Nan', 'Min', 'Wu', 'Gan', 'Xiang', 'Jin'].concat([
    'Taiwanese',
    'Taiwanese Hokkien',
  ]),
  he: ['Mishnaic Hebrew', 'Biblical Hebrew', 'Modern Hebrew'],
};
export const NAME_EN: Readonly<Record<string, string>> = {
  ar: 'Arabic',
  he: 'Hebrew',
  zh: 'Chinese',
  de: 'German',
  en: 'English',
  el: 'Greek',
  ru: 'Russian',
  fr: 'French',
  hi: 'Hindi',
  ja: 'Japanese',
  it: 'Italian',
  es: 'Spanish',
  sq: 'Albanian',
  pt: 'Portuguese',
  tr: 'Turkish',
};
const SUPPORTED_NAMES: ReadonlySet<string> = new Set(SUPPORTED.map(c => NAME_EN[c] ?? ''));

const lastStart = (rx: RegExp, s: string): number => {
  let at = -1;
  for (const m of finditer(rx, s)) at = m.index;
  return at;
};
const clause = (text: string, start: number, n = 60): string =>
  cpBefore(text, start, n)
    .split(/[.;!?]/)
    .at(-1) ?? '';

/** A language named as the source of a word (provenance, allowed in every field), not as a comparison.
 *  The cue nearest to the name decides: “Like English rice, it goes back to Greek ὄρυζα” — Greek is provenance. */
export function provenanceOk(text: string, start: number, end: number): boolean {
  const before = clause(text, start),
    after = text.slice(end);
  if (SAME_SOURCE.test(before) && PROV_AFTER.test(after)) return true; // the same Persian word
  if (IS_FORM.test(before) && !COMPARE_BEFORE.test(before.split(',').at(-1) ?? '')) return true; // … is the Greek κάππαρις
  if (PART_OF.test(after)) return true; // a part of a compound
  if (ARROW.test(cpBefore(text, start, 4)) || ARROW.test(cpHead(after, 40).split('.')[0] ?? '')) return true; // German Bier → Italian birra →
  const p = PROV_BEFORE.exec(before),
    c = COMPARE_BEFORE.exec(before);
  if (c && (!p || c.index > p.index) && !(p && lastStart(PROV_LAST, before) > c.index)) return false;
  return !!p || PROV_AFTER.test(after);
}

export const compared = (text: string, start: number): boolean =>
  COMPARE_BEFORE.test(
    cpBefore(text, start, 40)
      .split(/[.;!?(]/)
      .at(-1) ?? '',
  );

const CLOSE_QUOTE = pyRe(String.raw`”|’(?!\w)`, 'g');
const QUOTE_AFTER = pyRe(String.raw`^[^“‘]{0,40}?(?:”|’(?!\w))`);
/** A name inside quotes is a gloss or a cited phrase (יְוָנִי “Greek”, ‘England, English’), not a reference point. */
export function quoted(text: string, start: number, end: number): boolean {
  const before = cpBefore(text, start, 40);
  const o = Math.max(before.lastIndexOf('“'), before.lastIndexOf('‘'));
  const c = Math.max(-1, ...Array.from(finditer(CLOSE_QUOTE, before), m => m.index)); // it’s: an apostrophe, not a closing quote
  return GLOSS_PAREN.test(before) || (o > c && QUOTE_AFTER.test(text.slice(end)));
}

/** An older stage (Proto-…, Old …, Middle …, Classical …) or a language without living native speakers (Latin, Akkadian …). */
export const historic = (text: string, start: number, name: string): boolean =>
  HISTORIC.has(name) || STAGE_NAME.test(name) || STAGE_BEFORE.test(cpBefore(text, start, 30));

/** Why a name of a language in a text is NOT a comparison with that language (null: it is one, or may be).
 *  Shared by every field: provenance, older stages, varieties of the course languages, cuisine / plant / people adjectives,
 *  quoted glosses; in an etymology (provField) a language no learner has as a supported native (cognate with Tibetan). */
export function exempt(
  text: string,
  start: number,
  end: number,
  name: string,
  courseCodes: Iterable<string> = [],
  provField = false,
  own: string | null = null,
): string | null {
  const after = text.slice(end);
  for (const c of courseCodes) {
    // a variety of a course language: Egyptian (Arabic), Bavarian (German), Cantonese
    if ((VARIETIES[c] ?? []).includes(name)) return 'variety';
    for (const n of [NAME_EN[c], ...(COURSE_ALIASES[c] ?? [])])
      if (n && pyRe(String.raw`^\s+` + pyEscape(n) + String.raw`\b`).test(after)) return 'variety';
  }
  const ownName = own ? NAME_EN[own] : undefined;
  if (ownName && name.includes(ownName)) return 'own'; // Ottoman Turkish in a note for tr: the learner's own language
  if (NOT_A_LANGUAGE_NOUN.test(after)) return 'not a language';
  if (quoted(text, start, end)) return 'quoted';
  if (provenanceOk(text, start, end)) return 'provenance';
  if (historic(text, start, name) && !GRAMMAR_AFTER.test(after)) return 'etymology';
  if (provField && (!SUPPORTED_NAMES.has(name) || !compared(text, start))) return 'etymology'; // cognate with Tibetan; Japanese 海苔 (nori)
  return null;
}

const ANCHORED: ReadonlyArray<readonly [RegExp, string]> = [
  [
    pyRe(
      String.raw`\b(?:no|not|never|without|instead of|rather than|is not|isn['’]t|are not|aren['’]t|has no|have no|there is no)\s+` +
        String.raw`[‘'\"“](?:the|a|an|do|does|did|was|were|will|shall|would|have|has|had|be|been|being|it|there is|there are|of|to|some|any|-ing|-ed|-s|’s|'s)[’'\"”]`,
      'i',
    ),
    'explains through an English grammar word (“no ‘do’”, “is not ‘the’”): say what the language does in its own terms',
  ],
  [pyRe(String.raw`(?<![\w.-])-ing\b(?!\.|\s*form of the|\s*\()`, 'i'), 'explains through the English “-ing” form'], // not Dipl.-Ing.
  [
    pyRe(String.raw`\b(?:was|were|is|are)\s*…\s*-ing\b|\b(?:was|were|is|are) \w+ing\b(?= form)`, 'i'),
    'explains through an English tense form',
  ],
  [pyRe(String.raw`\bphrasal verbs?\b`, 'i'), 'explains through English phrasal verbs'],
  [pyRe(String.raw`\b(?:do|does|did)-support\b|\bno [‘\'"“]?do[’\'"”]?\b(?! not)`, 'i'), 'explains through English “do”'],
];
export const anchored = (text: string): string[] => ANCHORED.filter(([rx]) => rx.test(text)).map(([, msg]) => msg);

/* ---------------------------------------------------------------- R2: the structured Markdown subset of notes */
// paragraphs (\n\n) · "- " / "1. " lists · **bold** (one or two) · *italic* · an example on its own line ("→ …" or a list item);
// no headings, links, HTML, tables or code (the app adds the language heading and the chip; it builds DOM nodes, never innerHTML)
const STRUCT_LONG = 220;
const MD_FORBIDDEN: ReadonlyArray<readonly [RegExp, string]> = [
  [pyRe(String.raw`(?m)^\s{0,3}#{1,6}\s`), 'a heading'],
  [pyRe(String.raw`\[[^\]\n]+\]\([^)\s]+\)|https?://`), 'a link'],
  [pyRe(String.raw`</?[A-Za-z][A-Za-z0-9]*(?:\s[^<>]*)?/?>`), 'HTML'],
  [pyRe(String.raw`(?m)^\s*\|.*\|\s*$`), 'a table'],
  [pyRe('`'), 'code'],
];
const BOLD = pyRe(String.raw`\*\*[^*\n]+\*\*`, 'g');

/** R2 → [[category, message]]: a long note squashed into one paragraph, markup outside the subset, too much bold. */
export function structure(text: string | null | undefined): [string, string][] {
  const out: [string, string][] = [];
  const s = text || '';
  for (const [rx, what] of MD_FORBIDDEN)
    if (rx.test(s))
      out.push([
        'markup',
        `${what} in a note: the Markdown subset has paragraphs, "- " / "1. " lists, **bold**, *italic* and "→ " example lines only (R2)`,
      ]);
  if (plen(s) > STRUCT_LONG && !pyStrip(s).includes('\n'))
    out.push([
      'structure',
      `${plen(s)} characters in one paragraph: two or more points → a "- " list, a rule + its example → the example on its own line ("→ …"), paragraphs separated by a blank line (R2)`,
    ]);
  if (findall(BOLD, s).length > 2) out.push(['structure', 'more than two **bold** parts: bold only the one key sentence or word (R2)']);
  return out;
}
