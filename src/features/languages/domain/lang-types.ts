/**
 * The shapes of a language course (docs/LANGUAGES.md §4: the files of a course folder; noema.langcourse/v1) and of the runtime's
 * two values: C, the indexed course (course()), and L, the learner state (newLearner(), stored per node by toKV / fromKV).
 *
 * The course files are JSON written by course authors and Claude, checked by tools/validate_lang.py: the fields the runtime reads
 * are typed here, every one optional where a file may leave it out; other fields pass through untouched (`[k: string]: unknown`).
 */

/** A JSON object whose other fields pass through. */
export interface Loose {
  [k: string]: unknown;
}

/* ---------- the course files ---------- */

export interface CourseHead extends Loose {
  id: string;
  title?: string;
  languages: string[];
  explainLang?: string;
  masterLang?: string;
  draft?: string[];
  defaults?: { depth?: Record<string, number>; batch?: number; dailyMinutes?: number };
  facade?: { locale: string; status: string };
}

export interface Concept extends Loose {
  id: string;
  gloss?: string;
  subgroup?: string;
  tier?: number;
  rank?: number;
  pending?: boolean;
}
export interface FieldFile extends Loose {
  field: string;
  concepts: Concept[];
}

export interface CourseNode extends Loose {
  id: string;
  kind?: string;
  tier?: number;
  stage?: string;
  step?: number | null;
  path?: string;
  langs?: string[];
  prereqs?: string[];
  concepts: string[];
  /** a list, or per language type / language: {"*": […], isolating: […], zh: […]} */
  functions?: string[] | Record<string, string[]>;
}

export interface GrammarFunction extends Loose {
  id: string;
  category?: string;
  after?: string[];
}
export interface Frame extends Loose {
  id: string;
}

/** A token of a sentence of the bank: a word (l: its lexeme, f: its cell), punctuation (p), or a word with prefixes (parts). */
export interface Token extends Loose {
  t: string;
  l?: string;
  f?: string;
  p?: boolean | 'open';
  parts?: Token[];
}
export interface BankSentence extends Loose {
  id: string;
  text: string;
  gloss?: string;
  frame?: string;
  tokens?: Token[];
  functions?: string[];
  variantOf?: string | null;
  variant?: Record<string, string>;
  alts?: string[];
  mk?: unknown;
  time?: unknown;
  date?: unknown;
}

export interface WordFeatureDecl extends Loose {
  id: string;
  at?: string;
  title?: string;
  type?: string;
  prominent?: boolean;
  order?: number;
  classes?: string[];
  values?: unknown[];
  item?: Record<string, string>;
  from?: string | string[];
}
export interface LanguageFile extends Loose {
  code?: string;
  name?: string;
  typology?: string;
  tokenJoin?: string;
  vowelMarks?: boolean;
  capitalizeFirst?: boolean;
  wordFeatures?: Record<string, WordFeatureDecl[]>;
}

export interface Sense extends Loose {
  id: string;
  of?: string;
  def?: string;
  concept?: string;
  register?: unknown;
  domains?: unknown;
}
export interface Profile extends Loose {
  senses?: Sense[];
  examples?: { text: string; sense?: string; [k: string]: unknown }[];
  synonyms?: { register?: unknown; [k: string]: unknown }[];
  collocations?: unknown[];
  particleVerbs?: unknown[];
  phrases?: unknown[];
  antonyms?: unknown[];
  pitfalls?: unknown[];
  subtleties?: unknown[];
  etymology?: { text?: unknown; [k: string]: unknown };
  funFacts?: unknown[];
  notes?: unknown;
  frequency?: unknown;
  status?: unknown;
  register?: unknown;
  connotation?: unknown;
  intensity?: unknown;
  feeling?: string;
  synonymsNone?: string;
  $m?: unknown;
}
export interface Lexeme extends Loose {
  id: string;
  lemma: string;
  pos?: string;
  class?: string;
  gender?: string;
  senses?: string[];
  forms?: Record<string, string>;
  formsAlt?: Record<string, string[]>;
  alts?: string[];
  plene?: Record<string, string>;
  prefix?: boolean;
  features?: Record<string, unknown>;
  profile?: Profile;
  contrasts?: { concept?: string; [k: string]: unknown }[];
  root?: string;
  binyan?: string;
  verbForm?: string;
  aux?: string;
  unit?: string;
  pinyin?: string;
  trad?: string;
  measure?: string[];
  translit?: string;
  role?: string;
  separable?: unknown;
}
export interface Absent extends Loose {
  concept: string;
}
export interface LexiconFile extends Loose {
  lexemes?: Lexeme[];
  absent?: Absent[];
}
export interface GrammarFile extends Loose {
  status?: string;
  summary?: string;
  needs?: Record<string, number>;
  generators?: Generator[];
  quiz?: { q?: string; options: string[]; answer: string; why?: string; [k: string]: unknown }[];
  paradigmCells?: string[];
}
/** A generator of a grammar file (§6.7): its type and what it draws on. */
export interface Generator extends Loose {
  type: string;
  pos?: string;
  class?: string;
  lemmas?: string[];
  exclude?: string[];
  concepts?: string[];
  cells?: string[];
  auto?: boolean;
  bank?: { functions?: string[]; frames?: string[]; variant?: string; [k: string]: unknown };
}

export interface LangData {
  language: LanguageFile | null;
  lexicon: Record<string, LexiconFile>;
  grammar: Record<string, GrammarFile>;
  bank: BankSentence[];
  script: Loose | null;
  chars: Loose | null;
}

export interface WorldFeature extends Loose {
  id: string;
  title?: string;
  learnerNote?: string;
  values: { id: string; title?: string }[];
}
export interface WorldLanguage extends Loose {
  code: string;
  name?: string;
  typology?: string;
  family?: string;
  branch?: string;
  values: Record<string, string>;
}
export interface TypologyTag {
  feature: string;
  value: string;
}
export interface Phenomenon extends Loose {
  id: string;
  typology?: TypologyTag[];
  specific?: boolean;
  alsoIn?: string[];
  alsoNote?: string;
}
export interface World {
  features: WorldFeature[];
  languages: WorldLanguage[];
  phenomena: Record<string, Phenomenon[]>;
}

/** What readCourse returns: the course folder's files (docs/LANGUAGES.md §4.1). */
export interface CourseData {
  course: CourseHead;
  typology: (Loose & { types?: { id: string }[] }) | null;
  fields: FieldFile[];
  nodes: CourseNode[];
  functions: GrammarFunction[];
  frames: Frame[];
  langs: Record<string, LangData>;
  media?: Record<string, Loose>;
  mediaBase?: string;
  world?: World;
}

/* ---------- C: the indexed course ---------- */

/** A word of the indexed course: the file's lexeme, its facade fields and its node. */
export interface Lex extends Lexeme {
  node: string;
}
/** A form of the form index: the lexeme and its cell (null: the lemma of an invariant word). */
export interface FormMatch {
  l: string;
  f: string | null;
}
/** A sentence of the indexed bank: the words it needs (req), its word count and the unknown words it may have (D20). */
export interface Sentence extends BankSentence {
  req: string[];
  nwords: number;
  cap: number;
}
export interface Prefix {
  t: string;
  plain: string;
  l: string;
}
export interface CourseLang {
  code: string;
  language: LanguageFile;
  typology: string | null;
  lex: Record<string, Lex>;
  byNode: Record<string, string[]>;
  byConcept: Record<string, string[]>;
  absent: Record<string, Absent>;
  grammar: Record<string, GrammarFile>;
  prepared: Record<string, boolean>;
  applies: Record<string, boolean>;
  owner: Record<string, string>;
  sentences: Sentence[];
  sentenceById: Record<string, Sentence>;
  forms: Map<string, FormMatch[]>;
  prefixes: Prefix[];
  maxWord: number;
  maxWords: number;
  /** caches of later sections (the lemma index of wordParams, the script module) */
  _lemmaIdx?: Map<string, string[]>;
  _script?: unknown;
  [k: string]: unknown;
}
export interface Course {
  data: CourseData;
  id: string;
  explainLang: string;
  masterLang: string;
  languages: string[];
  allLanguages: string[];
  concepts: Record<string, Concept & { field: string }>;
  nodes: Record<string, CourseNode>;
  order: string[];
  owner: Record<string, string>;
  functions: Record<string, GrammarFunction>;
  frames: Record<string, Frame>;
  lang: Record<string, CourseLang>;
  typology: CourseData['typology'];
  [k: string]: unknown;
}

/* ---------- L: the learner ---------- */

/** One track of an item (SM-2, day granularity). */
export interface Track {
  reps: number;
  ivl: number;
  ease: number;
  lapses: number;
  streak: number;
  due: number;
  last?: number;
  [k: string]: unknown;
}
export interface Item {
  seen?: number;
  r?: Track;
  p?: Track;
  [k: string]: unknown;
}
export interface FnLogEntry {
  day: number;
  c: number;
  n: number;
}
export interface FnState {
  log: FnLogEntry[];
  [k: string]: unknown;
}
export interface CheckResult {
  day: number;
  score: number;
  best: number;
  tries: number;
}
export interface LearnerLang {
  items: Record<string, Item>;
  fns: Record<string, FnState>;
  checks: Record<string, CheckResult>;
  steps: Record<string, Record<string, number>>;
  script?: Loose & { items?: Record<string, unknown> };
  [k: string]: unknown;
}
/** A language the learner knows (settings.knows, D18): a code, or {code | name, level, type?, family?, branch?}. */
export type KnownLang = string | { code?: string; name?: string; level?: string; type?: string; family?: string; branch?: string };
export interface LearnerSettings {
  languages: string[];
  depth: Record<string, number>;
  batch: number;
  knows?: KnownLang[];
  aiNotes?: boolean;
  speaker?: string;
  [k: string]: unknown;
}
export interface Learner {
  course: string;
  settings: LearnerSettings;
  langs: Record<string, LearnerLang>;
  [k: string]: unknown;
}

/** The known sets of one language (§5.3): lexeme ids; `strict` (D23): only practised words in sentences. */
export type KnownIds = Set<string> & { strict?: boolean };
export interface Known {
  R: KnownIds;
  P: KnownIds;
  state: Record<string, string>;
  nodes: Record<string, string>;
  strict: boolean;
}

/** A random source in [0, 1) (Math.random, or a seeded one). */
export type Rng = () => number;
