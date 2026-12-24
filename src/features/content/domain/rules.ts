/* noema-academy — THE rules every new subject pack meets (format noema.packrules/v1): the ONE source for the app, the connector, the
   Gemini generator, the Python tools (through the Node bridge, build/noema-tools.cjs: `node noema-tools.cjs rules` prints them)
   and the skill. docs/PIPELINES.md §4, tools/CONTENT_SPEC.md.
   Each check has an id, a level (error | warn) and what it asks; the Python tools, make_pack.py and build.py get the same verdicts.
   · RULES: the quantity rules of packs with subject.authoring.minPerKind (the Gemini generator; older packs).
   · QUALITY: the full rules Q1–Q8 of packs with subject.authoring.rules >= 2 (quality.ts runs them as specifications).
   · LANGUAGES: the translations and 文A bridges every new pack gets (docs/PIPELINES.md §4b).
   · LEAKS: the answer-leak checks and bots (leak_rules.ts, docs/ANSWER_LEAKS.md). */
import { LEAKS } from './leak_rules.ts';
import { RULE_SWITCHES } from './switches.ts';

export interface BalanceRule {
  readonly id: string;
  readonly what: string;
  readonly field: 'type' | 'difficulty' | 'tags';
  readonly min: number;
  readonly always: readonly (string | number)[];
  readonly features: Readonly<Record<string, readonly string[]>>;
}
export const RULES: readonly BalanceRule[] = [
  {
    id: 'balance.type',
    what: 'every exercise type',
    field: 'type',
    min: 3,
    always: ['mcq', 'tf', 'odd', 'order', 'match', 'bucket', 'cloze', 'scenario', 'free'],
    features: {
      code: ['spotbug', 'write'],
      math: ['calc'],
      pictures: ['img_hotspot', 'img_sequence', 'img_reveal', 'img_drag', 'img_label', 'img_select', 'img_occlusion'],
    },
  },
  {
    id: 'balance.difficulty',
    what: 'every difficulty',
    field: 'difficulty',
    min: 3,
    always: [1, 2, 3],
    features: {},
  },
  {
    id: 'balance.tag',
    what: 'every focus tag',
    field: 'tags',
    min: 3,
    always: ['concept', 'pitfall', 'debug', 'exam', 'interview', 'compare'],
    features: {
      code: ['syntax'],
      math: ['calc'],
    },
  },
];
export const RULES_NOTES: readonly string[] = [
  "A value under 'features' is required when the subject has that feature (subject.features.code / .math) or, for 'pictures', when the chapter has a picture (a figure block or a picture exercise): pictures only where they teach (docs/VISUAL.md §5), never to meet a count. A chapter that uses an optional value anyway needs the minimum too.",
  "subject.authoring.minPerKind overrides every 'min' (start_subject.py writes 3). 0 turns the rules off: only for packs made before 2026-10-21.",
  'Chapters of an older pack being extended (skill unpack.py) get warnings, new chapters errors.',
];

export interface QualityCheck {
  readonly id: string;
  readonly level: 'error' | 'warn';
  readonly what: string;
  readonly min?: number;
  readonly minPerKind?: Readonly<Record<string, number>>;
  readonly target?: Readonly<Record<string, number>>;
  readonly tol?: number;
  readonly recallMax?: number;
  readonly applyPlusMin?: number;
  readonly criticalMin?: number;
  readonly maxInversions?: number;
  readonly types?: number;
  readonly kinds?: Readonly<Record<string, { readonly cols: number; readonly rows: number; readonly what: string }>>;
  readonly skip?: readonly string[];
  readonly patterns?: readonly string[];
  readonly minChars?: number;
  readonly minSentences?: number;
  readonly minWords?: number;
  readonly ratio?: number;
  readonly rubricMin?: number;
  /** the check is an error only for packs with subject.authoring.rules >= minRules (older packs get it as a warning) */
  readonly minRules?: number;
  /** concept.* / theory.*: at most this many new concepts per section */
  readonly maxNew?: number;
  /** theory.depth: words of teaching text a section needs for each new concept after the first */
  readonly perConcept?: number;
  /** concept.undeclared: the units the checker knows by itself (a number, an SI prefix and the symbol, or the name) */
  readonly units?: readonly { readonly sym: string; readonly name: string; readonly what: string }[];
  /** concept.undeclared: words in capitals that are emphasis, not acronyms; exercise.restates: words of no content */
  readonly stop?: readonly string[];
  /** difficulty.steps: a difficulty-3 exercise names at least this many reasoning steps beyond the lesson text */
  readonly minSteps?: number;
  /** exercise.restates: the thresholds of restates.ts (a claim of >= minStems stems with `share` of them in one window, or a
      right answer of >= answerStems stems with answerShare of them) */
  readonly minStems?: number;
  readonly share?: number;
  readonly answerStems?: number;
  readonly answerShare?: number;
}
export interface Quality {
  readonly version: number;
  readonly vocab: Readonly<Record<'types' | 'think' | 'applyPlus' | 'critical' | 'modes' | 'cats' | 'levels' | 'tags', readonly string[]>>;
  readonly optIn: Readonly<Record<string, readonly string[]>>;
  readonly autoUnfit: Readonly<Record<string, readonly string[]>>;
  readonly checks: readonly QualityCheck[];
  readonly notes: readonly string[];
  readonly since: string;
  /** Q0 (gradual introduction): the connector holds packs built since `since` to authoring.rules >= `rules` and treats
      them as Claude-made (errors), whatever authoring.by says — so a pack cannot skip Q0 by an older rules number or by */
  readonly gradual: { readonly rules: number; readonly since: string };
  /** pack.engines (user rule 2026-11-21): the activities and simulations of every pack — each Roadmap step — use at least
      `min` kinds of engine; errors for packs built since `since` (the connector, and Claude- or Gemini-made packs), warnings
      for older packs and learner-made ones (activities/registry.ts engineKinds counts them) */
  readonly engines: {
    readonly id: string;
    readonly level: 'error' | 'warn';
    /** at least this many kinds of engine: the floor, never the target */
    readonly min: number;
    /** the target: packs aim for at least this many kinds, more where the ideas have engines that fit (below it, a warning) */
    readonly aim: number;
    /** no kind of engine has more than this share of the uses (each interactive block and sim exercise is one use) */
    readonly maxShare: number;
    /** the uses spread over at least this many kinds in effect (1 / Σ share², the inverse Simpson index) */
    readonly minEffective: number;
    readonly since: string;
    readonly what: string;
  };
  /** pack.games (user rules 2026-11-29, 2026-12-15): every chapter has an educational minigame — a world that acts and answers
      the learner, with a goal (an html-app@1 item with "game", activities/registry.ts isGame / gameUses) — unless its map says
      why none fits (map.noGame); its other activities are any engine that fits best (pack.engines keeps them varied), and there
      are many of them. Errors for packs built since `since` (the connector, and Claude- or Gemini-made packs), warnings for older
      and learner-made ones; `every` is when every chapter (not only one with an activity) needs them */
  readonly games: {
    readonly id: string;
    readonly level: 'error' | 'warn';
    /** every chapter has at least this many minigame uses (unless map.noGame says why none fits) */
    readonly perChapter: number;
    /** a map.noGame reason has at least this many characters */
    readonly reason: number;
    /** every chapter has at least this many activity uses (interactive blocks and sim exercises), and one per `perSections` sections */
    readonly minUses: number;
    readonly perSections: number;
    readonly since: string;
    readonly every: string;
    readonly what: string;
  };
  /** pack.animations (user rule 2026-12-16): every chapter (lesson) has at least `perChapter` animation blocks, each explained
      right after it (a p, list or callout of >= `minChars` characters: what moves, what to watch, what it shows). Errors for packs
      built since `since` (the connector, and Claude- or Gemini-made packs), warnings for older and learner-made ones */
  readonly animations: {
    readonly id: string;
    readonly level: 'error' | 'warn';
    readonly perChapter: number;
    readonly minChars: number;
    readonly since: string;
    readonly what: string;
  };
  /** pack.mediaSearch (user rule 2026-12-16): every chapter records its search for videos (YouTube first) and other media in
      map.mediaSearch — the queries, the verdict (used | none), why — and shows what it kept; the same strictness as animations */
  readonly mediaSearch: {
    readonly id: string;
    readonly level: 'error' | 'warn';
    readonly queries: number;
    readonly reason: number;
    readonly since: string;
    readonly what: string;
  };
  /** pack.glossary (user rule 2026-12-16, CONTENT_SPEC.md Q11, docs/GLOSSARY.md): every pack has a glossary of every term,
      acronym and symbol its lessons use — each acronym expanded and every part of it explained, a card's own drills — and an
      ontology of its field that places every card. Errors for packs built since `since` (the connector, and Claude- or
      Gemini-made packs), warnings for older and learner-made ones (glossary.ts checkGlossary) */
  readonly glossary: {
    readonly id: string;
    readonly level: 'error' | 'warn';
    /** a card's summary (short): at least / at most this many characters */
    readonly shortMin: number;
    readonly shortMax: number;
    /** a card's explanation (explain): at least this many words */
    readonly explainWords: number;
    /** every card has at least this many drills of its own (the app generates more from the cards and the ontology) */
    readonly drills: number;
    /** the drills' form (glossary.drillForm), errors for packs built since drillsSince: at least drillsNew drills per card, at
        least half of them choices (options), every choice with at least drillOptions options, a typed answer of at most
        drillWords words (docs/GLOSSARY.md "Quality of the drills") */
    readonly drillsNew: number;
    readonly drillOptions: number;
    readonly drillWords: number;
    readonly drillsSince: string;
    /** the ontology has at least this many nodes besides the cards: the broader ideas of the field */
    readonly domainNodes: number;
    readonly since: string;
    /** the shape of the map and the research of the cards (user rule 2026-12-17, docs/GLOSSARY.md §2): errors for packs built
        since ontologySince — a classification of the field as deep as minDepth levels below the root with at most maxChildren
        under one class, at least relKinds kinds of relation and crossLinks cross-links per card, a definition of >= nodeDefWords
        words for every broader idea, and >= refs references beyond the pack's sources on every card */
    readonly ontologySince: string;
    readonly minDepth: number;
    readonly maxChildren: number;
    readonly relKinds: number;
    readonly crossLinks: number;
    readonly nodeDefWords: number;
    readonly refs: number;
    /** fewer, better cards (user rule 2026-12-17, docs/GLOSSARY.md §2): errors for packs built since mergeSince — two cards
        never name one idea (glossary.merge: a word of one is a word, plural or expansion of the other, or both stand for one
        concept of the maps); merge them into one card with the other words as aliases */
    readonly mergeSince: string;
    readonly what: string;
  };
}
export const QUALITY: Quality = {
  version: 2,
  vocab: {
    types: [
      'bucket',
      'calc',
      'case',
      'cloze',
      'debate',
      'flaw',
      'free',
      'img_drag',
      'img_hotspot',
      'img_label',
      'img_occlusion',
      'img_reveal',
      'img_select',
      'img_sequence',
      'inquiry',
      'match',
      'mcq',
      'odd',
      'order',
      'predict',
      'scenario',
      'sim',
      'spotbug',
      'tf',
      'tree',
      'write',
    ],
    think: ['recall', 'explain', 'apply', 'discriminate', 'analyze', 'evaluate', 'create'],
    applyPlus: ['apply', 'discriminate', 'analyze', 'evaluate', 'create'],
    critical: ['analyze', 'evaluate', 'create'],
    modes: [
      'contradiction',
      'reverse',
      'whatif',
      'perturb',
      'causal',
      'distinguish',
      'translate',
      'ambiguity',
      'feynman',
      'combine',
      'dialectic',
    ],
    cats: [
      'pitfall',
      'confusable',
      'falsefriend',
      'detail',
      'sequence',
      'multipart',
      'nomenclature',
      'acronym',
      'formula',
      'edge',
      'recent',
      'hard-understand',
      'hard-remember',
    ],
    levels: ['foundation', 'core', 'advanced'],
    tags: ['concept', 'syntax', 'pitfall', 'debug', 'exam', 'interview', 'calc', 'compare'],
  },
  optIn: {
    types: ['sim'],
  },
  autoUnfit: {
    code: ['spotbug', 'write', 'syntax'],
    math: ['calc'],
    pictures: ['img_hotspot', 'img_sequence', 'img_reveal', 'img_drag', 'img_label', 'img_select', 'img_occlusion'],
  },
  checks: [
    {
      id: 'concept.map',
      level: 'error',
      minRules: 3,
      what: "Q0: the knowledge map lists every concept the chapter introduces (map.concepts: id, terms — the words, units and symbols the learner will meet —, in = the section that introduces it, def = its definition in one or two sentences, needs = the concepts it is built on) and every concept it uses without introducing it (map.known: id, terms, from = 'chNN' an earlier chapter, '@<step id>' an earlier Roadmap step, or 'everyday' — what any learner of the course already knows)",
    },
    {
      id: 'concept.order',
      level: 'error',
      minRules: 3,
      what: 'Q0: no concept, term, unit or symbol is used before it is introduced: not in an earlier section, not in an earlier chapter, not in an exercise, card or playbook of an earlier section; a concept is introduced after everything it needs; a concept is named in the section that introduces it',
    },
    {
      id: 'concept.undeclared',
      level: 'error',
      minRules: 3,
      what: 'Q0: every term of a terms block, every unit after a number (A, mAh, V, W, J, Ω, Hz…) and every acronym is a concept of map.concepts or map.known, so the order check sees it',
      units: [
        { sym: 'A', name: 'ampere', what: 'current' },
        { sym: 'Ah', name: 'ampere-hour', what: 'charge (battery capacity)' },
        { sym: 'C', name: 'coulomb', what: 'charge' },
        { sym: 'V', name: 'volt', what: 'voltage' },
        { sym: 'W', name: 'watt', what: 'power' },
        { sym: 'Wh', name: 'watt-hour', what: 'energy' },
        { sym: 'J', name: 'joule', what: 'energy' },
        { sym: 'Ω', name: 'ohm', what: 'resistance' },
        { sym: 'F', name: 'farad', what: 'capacitance' },
        { sym: 'H', name: 'henry', what: 'inductance' },
        { sym: 'Hz', name: 'hertz', what: 'frequency' },
        { sym: 'Wb', name: 'weber', what: 'magnetic flux' },
        { sym: 'N', name: 'newton', what: 'force' },
        { sym: 'Pa', name: 'pascal', what: 'pressure' },
        { sym: 'mol', name: 'mole', what: 'amount of substance' },
        { sym: 'Da', name: 'dalton', what: 'molecular mass' },
        { sym: 'dB', name: 'decibel', what: 'a ratio on a log scale' },
        { sym: 'dBm', name: 'decibel-milliwatt', what: 'power on a log scale' },
        { sym: 'bps', name: 'bits per second', what: 'data rate' },
        { sym: 'eV', name: 'electronvolt', what: 'energy' },
      ],
      stop: [
        'NOT',
        'AND',
        'OR',
        'NO',
        'ALL',
        'ONLY',
        'NEVER',
        'ALWAYS',
        'NONE',
        'TRUE',
        'FALSE',
        'BOTH',
        'EACH',
        'MUST',
        'ONE',
        'TWO',
        'OK',
        'VS',
        'TODO',
        'FAQ',
        'BEFORE',
        'AFTER',
        'WRONG',
        'RIGHT',
        'SAME',
        'DIFFERENT',
        'IS',
        'ARE',
        'DOES',
        'WHY',
        'HOW',
        'WHAT',
        'EXCEPT',
        'LEAST',
        'MOST',
        'MORE',
        'LESS',
        'NEW',
        'THIS',
        'THAT',
        'THESE',
        'THOSE',
        'ANY',
        'ACROSS',
        'THROUGH',
        'TO',
        'OTHER',
        'AT',
        'IN',
        'ON',
        'OF',
        'BY',
        'FOR',
        'IF',
        'BUT',
        'NOR',
        'CAN',
        'CANNOT',
        'WILL',
        'FIRST',
        'LAST',
        'ALSO',
        'NOW',
        'THEN',
        'WHEN',
        'WHERE',
        'WHICH',
        'WHO',
        'YES',
        'ONCE',
        'FEWER',
        'HIGHER',
        'LOWER',
        'LARGER',
        'SMALLER',
        'CORRECT',
        'INCORRECT',
        'BEST',
        'WORST',
        'DO',
        'DON',
        'WITHOUT',
        'WITH',
        'INSIDE',
        'OUTSIDE',
        'BETWEEN',
        'NEITHER',
        'EITHER',
        'STILL',
        'EXACTLY',
        'IT',
        'WE',
        'YOU',
        'THE',
        'AN',
      ],
    },
    {
      id: 'theory.focus',
      level: 'error',
      minRules: 3,
      maxNew: 3,
      what: 'Q0: one focus per page: every section says its one idea in section.focus (one sentence) and introduces at most 3 new concepts (map.concepts with in = that section); more is split into more sections',
    },
    {
      id: 'theory.depth',
      level: 'error',
      minRules: 3,
      minWords: 400,
      perConcept: 150,
      what: "Q0: every section teaches in depth: >= 400 words of teaching text (p, list, callout, reveal, ask, terms, compare, flow — not tables, code or diagrams) and 150 more for each new concept after the first, in short blocks (rule 0); a reveal 'think first'; every concept it introduces defined there (in a terms block or in bold at its first use)",
    },
    {
      id: 'map.present',
      level: 'error',
      what: 'the chapter has its knowledge map (map/chNN.json → chapter.map)',
    },
    {
      id: 'map.refs',
      level: 'error',
      what: 'points and learnables are well formed: unique ids, known levels and categories, every kp / with id exists',
    },
    {
      id: 'map.exhaustive',
      level: 'error',
      what: 'every knowledge point is in a learnable, or names the earlier DAG node that taught it (taughtIn)',
    },
    {
      id: 'fit.declared',
      level: 'error',
      what: 'every exercise type, focus tag and paradigm is in fits, or has a reason in unfit',
    },
    {
      id: 'fit.types',
      level: 'error',
      min: 3,
      minPerKind: {
        sim: 1,
      },
      what: 'every type in fits.types (sim, an interactive activity, is opt-in: listed in fits.types only where an activity teaches, then >= 1)',
    },
    {
      id: 'fit.focus',
      level: 'error',
      min: 3,
      what: 'every focus tag in fits.focus (an exam exercise is a real exam trap with its trap: tag.exam)',
    },
    {
      id: 'mode.coverage',
      level: 'error',
      min: 2,
      what: 'every paradigm in fits.modes',
    },
    {
      id: 'mix.difficulty',
      level: 'error',
      target: {
        '1': 20,
        '2': 25,
        '3': 55,
      },
      tol: 5,
      what: 'difficulty 1/2/3 = 20/25/55 % of the chapter — each label earned (difficulty.steps, exercise.restates): reach the mix by writing harder exercises, never by raising labels',
    },
    {
      id: 'difficulty.steps',
      level: 'error',
      minRules: 4,
      minSteps: 2,
      minChars: 20,
      what: "difficulty is the reasoning beyond the lesson text, not the exercise's format (a predict, case or scenario that asks for a sentence of the lesson is difficulty 1): 1 = the answer stands in the lesson almost word for word; 2 = one step beyond it (apply a rule to a new case, combine two statements); 3 = two or more steps, or transfer to a situation the lesson never shows. A difficulty-3 exercise names its steps in beyond: ['step', …] (>= 2, each >= 20 characters: what the learner must work out that the text does not say)",
    },
    {
      id: 'tag.exam',
      level: 'error',
      minRules: 4,
      minChars: 30,
      what: "exam means an exam TRAP (the app shows '🎓 exam trap'): a distractor that exploits a documented misconception which the lesson text does not already answer word for word (exercise.restates). The exercise says so in trap: {option: the index of the trap option (mcq, predict, odd; none for tf and the other types), misconception: what learners wrongly believe and why it tempts (>= 30 characters), evidence: where it is documented — a study of misconceptions, an examiner's report, a textbook's list of common errors, a pitfall of the sources}. An exercise that only checks a warning the lesson gives is a pitfall, not an exam trap",
    },
    {
      id: 'distractor.tags',
      level: 'error',
      minRules: 6,
      what: "every wrong option of an mcq, predict or odd exercise stands for one specific error and says which (CONTENT_SPEC Q4d, ADR 026): whyTags, parallel to why, one entry per option — null for the right option(s), {failure: a subtype of the error ontology (src/contracts/errors/taxonomy.json, e.g. near_neighbor_swap, rule_misfire, negation_blindness)} and/or {misconception: the id of an entry of the chapter's misconceptions} for each wrong one. No filler distractors: an option no real error leads to is replaced. Every trap.misconception joins the chapter's misconception library as trap:<exercise id>",
    },
    {
      id: 'exercise.restates',
      level: 'error',
      minRules: 4,
      minStems: 3,
      share: 0.6,
      answerStems: 3,
      answerShare: 0.75,
      what: 'an exercise whose question and right answer stand almost word for word in one or two sentences of the teaching text before it (its section or an earlier one of the chapter) is recall of that sentence, whatever its format: difficulty 1 and never tagged exam — or ask something that needs a step beyond the text (restates.ts). Numbers are compared exactly: a question with other numbers is a new case. When only the right answer stands in the text (the question may set a new case, a pedigree or a circuit the lesson never solves), the exercise that names its step beyond the text in beyond passes',
      stop: [
        'which',
        'what',
        'where',
        'when',
        'whose',
        'does',
        'this',
        'that',
        'these',
        'those',
        'there',
        'with',
        'from',
        'into',
        'have',
        'been',
        'being',
        'would',
        'could',
        'should',
        'about',
        'their',
        'them',
        'they',
        'your',
        'mainly',
        'mostly',
        'usually',
        'main',
        'following',
        'true',
        'false',
        'statement',
        'correct',
        'right',
        'wrong',
        'part',
        'predict',
        'explain',
        'choose',
        'select',
        'ποιο',
        'ποια',
        'ποιος',
        'ποιες',
        'ποιοι',
        'ποιου',
        'ποιων',
        'ποιον',
        'ειναι',
        'εχει',
        'εχουν',
        'αυτο',
        'αυτη',
        'αυτα',
        'αυτος',
        'κυριως',
        'οποιο',
        'οποια',
        'εναν',
        'ενας',
        'στην',
        'στον',
        'στις',
        'στους',
        'τους',
        'οταν',
        'γιατι',
        'δηλαδη',
        'ακομη',
        'επισης',
        'σωστο',
        'σωστη',
        'λαθος',
        'προβλεψε',
        'διαλεξε',
        'επελεξε',
        'μερος',
        'μερη',
        'какой',
        'какая',
        'какое',
        'какие',
        'который',
        'которая',
        'является',
        'главным',
        'образом',
        'верно',
        'неверно',
        'welche',
        'welcher',
        'welches',
        'sind',
        'hauptsachlich',
        'richtig',
        'falsch',
        'quel',
        'quelle',
        'quels',
        'quelles',
        'principalement',
        'vrai',
        'faux',
      ],
    },
    {
      id: 'mix.think',
      level: 'error',
      recallMax: 25,
      applyPlusMin: 40,
      criticalMin: 3,
      what: 'recall <= 25 %, apply or higher >= 40 %, critical thinking (analyze/evaluate/create) >= 3 exercises',
    },
    {
      id: 'mix.order',
      level: 'warn',
      maxInversions: 25,
      what: 'inside a section, easier exercises come first',
    },
    {
      id: 'lr.link',
      level: 'error',
      what: 'every exercise names its learnable (lr), its kind of thinking (think) and, if any, a known paradigm (mode)',
    },
    {
      id: 'lr.facades',
      level: 'error',
      min: 2,
      types: 2,
      what: 'every learnable has >= 2 versions in >= 2 exercise types',
    },
    {
      id: 'cats.facades',
      level: 'error',
      min: 2,
      types: 2,
      what: 'every knowledge point with a category has >= 2 exercises in >= 2 types',
    },
    {
      id: 'source.questions',
      level: 'error',
      what: "every exercise / question / problem of the sources (map.sourceQuestions) is in the chapter, written out in full, with its answer: answerFrom 'source' (the source's own solution: its result is taken as correct, no second check, but the exercise's explanation is rewritten more detailed, insightful and explanatory than the source's) or 'claude' (solved here, then double-checked: check says how), and an exercise that cites it (cite.sq)",
    },
    {
      id: 'theory.tables',
      level: 'error',
      kinds: {
        compare: {
          cols: 3,
          rows: 2,
          what: 'a comparative matrix: concepts side by side against the same criteria',
        },
        summary: {
          cols: 2,
          rows: 3,
          what: "a table that categorises or sums up the chapter's concepts",
        },
        breakdown: {
          cols: 4,
          rows: 2,
          what: 'related concepts brought together and broken down across columns of different parameters',
        },
      },
      what: "the theory has all three kinds of table (a table block's kind: compare, summary, breakdown), each big enough to be one; a chapter with nothing to put in one gives the reason in map.unfit['table.<kind>']",
    },
    {
      id: 'example.restated',
      level: 'warn',
      skip: ['explain', 'why', 'fb', 'outcome', 'model', 'rubric', 'fix', 'solution', 'note'],
      what: "an exercise does not test the specifics of a lesson's example (unless the example is an interesting case in itself) and never points at it ('the example above', 'in the lesson's example'): it writes the example out in full and then asks a question that needs thinking about it (Q5b)",
      patterns: [
        '\\b(?:the|this|that|our) (?:worked )?example (?:above|earlier|before|we (?:saw|met|studied|read)|(?:from|in) (?:the|this) (?:lesson|theory|section|chapter))\\b',
        "\\b(?:in|from) the (?:lesson|theory|section|chapter)(?:'s|’s)? example\\b",
        '\\bas (?:in|shown in) the example\\b',
        '\\b(?:recall|remember) the example\\b',
        '(?:στο|το|του|από το) παράδειγμα (?:του μαθήματος|της θεωρίας|της ενότητας|του κεφαλαίου|παραπάνω|που είδαμε)',
        'όπως στο παράδειγμα',
        '(?:в|из) пример(?:е|а) (?:выше|урока|из урока|из теории)',
      ],
    },
    {
      id: 'figure.explained',
      level: 'warn',
      minChars: 120,
      what: 'every figure, diagram, interactive activity, video or animation of the theory is explained in detail right after it (a p, list or callout block, >= 120 characters): what it shows (its parts, axes, symbols, arrows, colours; for an activity: its controls and what to try), how to read it and what it teaches; a caption alone is not enough (Q7b)',
    },
    {
      id: 'sequence.arrows',
      level: 'warn',
      what: "img_sequence (tap the parts in order) rarely teaches on a graph diagram (flowchart, pipeline, DAG, cycle): its arrows already show the order. Keep one only when tracing teaches something the picture does not already show, and say why in map.sequenceWhy['<media id>'] (Q5c)",
    },
    {
      id: 'cite.present',
      level: 'error',
      what: 'every exercise keeps where it comes from in cite {src, loc} (metadata, never in the text)',
    },
    {
      id: 'self.contained',
      level: 'error',
      what: "no exercise, card or theory text points at the source's structure (question numbers, pages, paragraphs, 'the source says')",
      patterns: [
        '\\bQ\\d{1,3}\\b',
        '\\bRound \\d+\\b',
        '\\bp\\.\\s?\\d+',
        '\\bpages? \\d+',
        '\\bparagraphs? \\d+',
        '\\b(?:in|from|according to|see) the (?:source|document|slides?|pdf|handout|reading|text above)\\b',
        '\\bthe (?:source|document|slides?|pdf|handout) (?:says|states|mentions|shows|lists|gives)\\b',
        '\\bin the order (?:the source|it is) (?:gives|mentions|lists)',
        'σελ(?:ίδα|\\.)\\s?\\d+',
        '(?:η|την|στην|της) πηγή',
        'σύμφωνα με το κείμενο',
        'παράγραφο \\d+',
      ],
    },
    {
      id: 'explain.depth',
      level: 'error',
      minChars: 80,
      minSentences: 2,
      what: 'the explanation says why the answer is right and why the tempting wrong one is wrong (>= 2 sentences, >= 80 characters)',
    },
    {
      id: 'mcq.why',
      level: 'error',
      what: 'every mcq / odd option has its why',
    },
    {
      id: 'trivial.answer',
      level: 'error',
      minWords: 2,
      what: 'the right option is not written in the question',
    },
    {
      id: 'trivial.longest',
      level: 'warn',
      ratio: 1.6,
      what: 'the right option is not by far the longest',
    },
    // Q5d (user rule 2026-12-20): a picture exercise exists only if what stays visible constrains the answer (visual.ts)
    {
      id: 'visual.cue',
      level: 'error',
      minRules: 5,
      minChars: 20,
      what: "every answer of a picture exercise (each target of img_drag / img_label / img_select / img_occlusion, each answer region of img_hotspot / img_sequence) names its cue in cues['<region id>']: the visible thing that leads to that answer and to no other (a shape, a connection, a place on an axis, a structure drawn, the content of a box that stays visible), >= 20 characters, never the answer's own name (Q5d)",
    },
    {
      id: 'visual.layout',
      level: 'error',
      minRules: 5,
      minChars: 20,
      what: "every picture with placement exercises says in media.json whether its layout means something: layout 'meaningful' with layoutWhy (what the position, order, connection or shape tells, >= 20 characters), or 'arbitrary' (boxes placed to fit, a grid of categories). On an arbitrary layout the place of a part tells nothing, so every cue names the visible parts that carry it (cues[...].at); otherwise ask about what the parts contain, or draw a variant whose structure means something (derivedFrom) (Q5d)",
    },
    {
      id: 'visual.masked-cue',
      level: 'error',
      minRules: 5,
      what: 'the parts a cue points at (cues[...].at) are regions of the picture that stay visible in that exercise: not covered by its mask, not one of its answers (Q5d)',
    },
    {
      id: 'visual.swap',
      level: 'error',
      minRules: 5,
      what: 'the swap test: two answers of one picture exercise never share the same cue, so swapping them always contradicts something visible (Q5d)',
    },
    {
      id: 'visual.derived',
      level: 'error',
      minRules: 5,
      minChars: 20,
      what: "a picture made for exercises from another one is a variant: a copy with its own id and file, derivedFrom the original (which stays unchanged, in the theory and in its own exercises), derivedWhy (what was changed for the exercise, >= 20 characters) and the original's credit and license (Q5d)",
    },
    {
      id: 'plot.axes',
      level: 'error',
      minRules: 5,
      what: "a function graph or chart (origin 'plot') states its axes in media.json: axes.x and axes.y, each with its title and its unit ('' only for a pure number), and log: true on a logarithmic axis — svgkit.py Plot writes them (Q5d, P1)",
    },
    {
      id: 'visual.tap-size',
      level: 'warn',
      minRules: 5,
      min: 20,
      what: 'an answer region of img_hotspot / img_sequence is >= 20 px on its shorter side when the picture is 320 px wide (a phone), so it can be tapped (Q5d, V9)',
    },
    {
      id: 'visual.blind',
      level: 'error',
      minRules: 5,
      what: 'the visual blind solve: every picture exercise is solved from its picture as the learner sees it (scripts/visual_render.js: the masks on, no regions, no key) and recorded in review/chNN.json visual [{id, decided, unique, matches}]; an exercise that could not be decided from what stays visible, had a second consistent answer or disagreed with its key is rewritten, given a variant picture or dropped, and marked fixed: true (Q5d)',
    },
    {
      id: 'review.done',
      level: 'error',
      rubricMin: 15,
      what: 'the second-pass review (review/chNN.json → chapter.review): rubric on >= 15 learnables (or all), every exercise solved blind, every mismatch fixed',
    },
  ],
  notes: [
    'Q0 (gradual introduction, the first quality rule): the checks with minRules 3 (concept.map, concept.order, concept.undeclared, theory.focus, theory.depth) are errors for packs with subject.authoring.rules >= 3 (start_subject.py writes 3 since 2026-11-19) made by Claude or Gemini; packs with rules 2 get them as warnings, so older packs keep working. The connector (noema_finish_upload, noema_save_pack) refuses a pack built since gradual.since (or with no builtAt) without rules >= 3, and holds it to errors whatever authoring.by says: Q0 cannot be skipped.',
    "Strictness: subject.authoring.rules >= 2 turns these checks on (start_subject.py writes 2). Errors when subject.authoring.by is 'claude' or 'gemini', warnings when it is 'learner' or 'import'. Packs without authoring.rules are not checked (made before 2026-10-21; TD-11).",
    "The connector (noema_finish_upload, noema_save_pack) refuses a pack built since 'since' (pack.builtAt, or no builtAt at all) that has no subject.authoring.rules >= 2, so a pack cannot skip the checks by leaving the field out. Older packs keep working unchanged.",
    'Honest labels (2026-12-18, CONTENT_SPEC Q4–Q4c): the mix (difficulty 20/25/55 %, >= 3 exam exercises per fitting chapter) stays, and every label is earned — difficulty.steps, tag.exam and exercise.restates (minRules 4) are errors for packs with subject.authoring.rules >= 4 (start_subject.py writes 4 since 2026-12-18) and warnings for older packs, which keep working; the deep audit (noema_quality_audit) shows what an older pack would need to re-tag.',
    'Error tags (2026-12-22, plan task LX-ERR, CONTENT_SPEC Q4d): distractor.tags (minRules 6) is an error for packs with subject.authoring.rules >= 6 (new_subject.py writes 6 since 2026-12-22) and a warning for older packs, which keep working; their tags are proposed later by the Quality agent and approved by a person. Whatever the rules, a tag that is present must name a known subtype or misconception, never on the right option, and rival misconceptions that no exercise tells apart get a warning (error_tags.ts).',
    'Pictures that constrain the answer (user rule 2026-12-20, CONTENT_SPEC Q5d, docs/VISUAL.md §5 rule 9): visual.cue, visual.layout, visual.masked-cue, visual.swap, visual.derived, plot.axes, visual.tap-size and visual.blind (minRules 5, src/features/content/domain/visual.ts) are errors for packs with subject.authoring.rules >= 5 (start_subject.py writes 5 since 2026-12-20) and warnings for older packs, which keep working. The picture quotas (minExercisesPerPicture, minVisualPerChapter, every fitting picture type) stay: they are met with new pictures drawn to test one point or with variants of a picture (derivedFrom), never with an exercise whose picture does not decide the answer.',
    'autoUnfit: a value that cannot fit the chapter needs no reason in unfit — the code types without subject.features.code, calc without .math, picture types when the chapter has no picture (pictures only where they teach, docs/VISUAL.md §5).',
    'optIn: a value a chapter uses only where it teaches (sim, an interactive activity: docs/INTERACTIVE.md) needs no reason in unfit when it is left out; once listed in fits it counts like any other value, with its own minimum (fit.types minPerKind).',
    'pack.engines (user rule 2026-11-21): every pack, so every Roadmap node, uses a heterogeneous mix of engines in its activities and simulations, each chosen as the best fit after reading the full list: at least engines.min kinds (the floor; engines.aim is the target, below it a warning), no kind over engines.maxShare of the uses, an effective number of kinds >= engines.minEffective (the check is engines.what; activities/registry.ts engineUses and engineSpread). It is an error for packs built since engines.since through the connector or made by Claude or Gemini, a warning for older packs and learner-made ones. It overrides the opt-in of sim for the pack as a whole: a chapter still lists sim in fits.types only where an activity teaches.',
    'pack.games (user rule 2026-11-29): the interactive activities of every new pack are educational MINIGAMES — a 2D or 3D world whose things act on their own (move, grow, collide, spread, decay, by the model of an engine of the library) and answer what the learner does in it directly (aim, launch, build, route, steer, place, treat…), with a goal, levels from the section\'s idea alone to the hardest case, and a score it reports — not sliders that redraw a plot. At least games.minShare of the uses and games.perChapter in every chapter with an activity are minigames (html-app@1 items with "game", checked by checkGame); a knob-and-plot explorer (sim-spec@1, py-module@1, an H5P quiz, an outside page) is the exception, kept for where reading the plot itself is the skill. Activities made before the rule keep working unchanged. It is an error for packs built since games.since through the connector or made by Claude or Gemini, a warning for older packs and learner-made ones.',
    'pack.animations and pack.mediaSearch (user rule 2026-12-16): every chapter (lesson) has at least one animation explained right after it, and records its search for videos and other media in map.mediaSearch (docs/MULTIMEDIA.md). Errors for packs built since their since through the connector or made by Claude or Gemini, warnings for older packs and learner-made ones.',
    'Counts are never checked: about 2 versions per learnable is the core set; there is no upper limit (docs/PIPELINES.md §4, a mild suggestion only).',
    'pack.glossary (user rule 2026-12-16, Q11): every pack has its glossary.json — a card for every term, acronym and symbol the lessons use, each acronym expanded with every part explained (and a part that is itself an acronym or a term with a card of its own), a summary and a whole explanation per card, >= glossary.drills drills of its own per card (since glossary.drillsSince: >= glossary.drillsNew, mostly tapped — choices; a typed answer of at most glossary.drillWords words) and free of answer leaks (built by code from the author’s kit: glossary_drills.py; since glossary.mergeSince one card per idea, and no card for what is not a word — a DNA / RNA or peptide sequence, a number: glossary.notword) — and its ontology.json, the map of the field that places every card among the broader ideas of the field. The app shows the terms of each lesson at its start (a button), links the first use of each in the text to its card (a popover on hover), drills chosen cards until they are known and draws the ontology in several views (docs/GLOSSARY.md). Since glossary.ontologySince (user rule 2026-12-17): every card researched online beyond the sources (refs) so it teaches the idea whole, and the ontology a deep, branched, defined and interconnected classification of the FIELD (never of the chapters) in the style of the field’s reference ontology. It is an error for packs built since glossary.since through the connector or made by Claude or Gemini, a warning for older packs and learner-made ones; a pack without one gets a glossary derived from its knowledge maps in the app.',
  ],
  since: '2026-10-22T00:00:00Z',
  gradual: { rules: 3, since: '2026-11-19T12:00:00Z' },
  engines: {
    id: 'pack.engines',
    level: 'error',
    min: 5,
    aim: 8,
    maxShare: 0.35,
    minEffective: 4,
    since: '2026-11-21T13:00:00Z',
    what: 'heterogeneous activities and simulations in every pack (each Roadmap node): first read the FULL list of engines (docs/INTERACTIVE_LIBRARY.md and every chapter of docs/library/, the P6 engines of docs/INTERACTIVE_ENGINES.md, the circuit engine, Python, H5P, mini-apps; the audit lists the engines that fit each chapter) and for each idea where trying teaches choose the engine that fits it BEST — never the familiar one by habit. Each interactive block and each sim exercise is one use of every kind of engine its activity runs on; the pack needs >= 5 kinds — a FLOOR, never the target: aim for 8 or more, as many kinds as the pack has ideas whose best engine differs (fewer than 8 is warned) — no kind with more than 35 % of the uses, and the uses spread over >= 4 kinds in effect (1 / sum of squared shares), so no engine dominates and none is a token use. A kind is an engine of a sim-spec@1 activity (formula@1, circuit-mna@1, thermal@1, pid@1, rf@1, twin@1, each engine of the library), an engine a mini-app (html-app@1 "engines") or a part uses, wasm-module@1, or a runtime with no engine of its own (a mini-app without engines, py-module@1, h5p@1, external-embed@1). When no engine fits an idea, ask for one with noema_request_engine',
  },
  games: {
    id: 'pack.games',
    level: 'error',
    perChapter: 1,
    reason: 20,
    minUses: 2,
    perSections: 3,
    since: '2026-11-29T12:00:00Z',
    every: '2026-12-16T00:00:00Z',
    what: 'educational minigames, and many varied activities: every chapter has at least one minigame — a small game in a 2D or 3D world (an html-app@1 mini-app with "game": {goal, teaches, play, world, levels}) whose things ACT on their own (move, fall, grow, spread, collide, decay, react, by the model of an engine of the library the mini-app lists in "engines" and calls with noema.engine) and RESPOND to what the learner does in the world itself (aim, launch, build, connect, route, steer, place, sort, treat, argue… — never "move a slider and watch a curve"), with a GOAL stated in the world, feedback in the world, levels from the section\'s idea alone up to the hardest case (Q0), and a score it reports (noema.result; graded sim exercises: grade "reported"). A chapter where no game would teach anything says why in map.noGame (a real reason, >= 20 characters) and still has its other activities. The other activities are whatever engine fits each idea best (a sim-spec@1 explorer where reading the plot is the skill, Python, H5P, the circuit bench, an outside page…), varied across the pack (pack.engines) and many: every chapter has >= 2 activity uses (interactive blocks and sim exercises) and at least one per 3 sections. When no engine of the library models the world, ask for one with noema_request_engine and build the game on the closest engine meanwhile',
  },
  animations: {
    id: 'pack.animations',
    level: 'error',
    perChapter: 1,
    minChars: 200,
    since: '2026-12-16T14:00:00Z',
    what: 'at least one animation in every chapter (lesson), where seeing it move teaches what a still picture cannot — a process unfolding step by step, a quantity changing, a mechanism at work, an algorithm running, a before/after: an animation block ({"t":"animation","media":"<id>"}) showing an item of kind animation in media/multimedia.json — an animated SVG drawn for the idea (tools/svgkit.py Anim; `python3 tools/svgkit.py anim <media dir>` writes a sample), frames (tools/svgkit.py frames()) (a step-by-step sequence of pictures, each with a caption), a short silent MP4/WebM, an animated GIF/WebP — and EXPLAINED right after it (a p, list or callout block of >= 200 characters: what moves and why, what to watch at each stage, how to read it, what it shows about the idea and what it does not). The app plays it with play/pause, restart, speed and steps, and starts it paused for learners who ask for less motion',
  },
  mediaSearch: {
    id: 'pack.mediaSearch',
    level: 'error',
    queries: 1,
    reason: 30,
    since: '2026-12-16T14:00:00Z',
    what: 'every chapter (lesson) CONSIDERS videos and other media: search for videos that teach its ideas (YouTube first, then Vimeo, open video/audio collections; the skill noema-media-scout) and record the search in map.mediaSearch: {"queries": ["what was searched", …], "verdict": "used" | "none", "why": "what each kept video teaches that the text cannot, or why none helped (too long, off-topic, wrong level, wrong language, poor quality)", "used": ["<multimedia id>", …]}. A video is kept only if it really helps: watched first (its transcript or description read), correct, at the chapter\'s level, on the point (use start/end to show only the part that teaches), with its credit, licence and address. Kept items are shown where they teach: a media block in the theory (inline or in a frame) or an exercise\'s attach',
  },
  glossary: {
    id: 'pack.glossary',
    level: 'error',
    shortMin: 30,
    shortMax: 320,
    explainWords: 60,
    drills: 3,
    drillsNew: 6,
    drillOptions: 3,
    drillWords: 3,
    drillsSince: '2026-12-17T12:00:00Z',
    domainNodes: 2,
    since: '2026-12-16T14:00:00Z',
    ontologySince: '2026-12-17T12:00:00Z',
    minDepth: 3,
    maxChildren: 12,
    relKinds: 5,
    crossLinks: 0.5,
    nodeDefWords: 8,
    refs: 1,
    mergeSince: '2026-12-18T00:00:00Z',
    what: 'a glossary, an acronym appendix and an ontology in every pack (Q11): glossary.json (→ pack.glossary) has ONE card per idea (since mergeSince: an acronym and its spelled-out name, a singular and a plural, two cards for one concept are one card with aliases; a plain DNA / RNA sequence such as TTAGGG or 5′-ATG-3′ is not an acronym and needs none) for EVERY term, acronym and symbol the lessons use — every concept of every chapter\'s map.concepts, every map.known that is not everyday life (what earlier Roadmap steps taught too: the learner may have forgotten it), every term of a terms block and every acronym of the text. A card: id, kind (term · acronym · symbol), term as the text writes it, aliases (other forms in the text), short (the summary the drills test, 30–320 characters), explain (>= 60 words of Markdown: what it is, why it matters, how it works, real sizes or an example, what it is confused with), category, related, confusedWith, mnemonic and >= drills drills of its own ({q, a, options?, why}: questions that test the card itself, independently of the lesson, BUILT BY CODE: write per card its kit in glossary.kit.json — gist and >= 3 wrongGists, does and >= 3 wrongDoes, example and wrongExamples, >= 3 nearTerms, a cue, an acronym’s wrongExpansions — and run glossary_drills.py, which balances the options and runs the leak checks — never with the answer in the question; since drillsSince >= drillsNew of them, at least half of them choices with >= drillOptions options, the answer and plausible wrong ones; a typed answer of at most drillWords words; each asking something different; the answer-leak checks of a lesson\'s exercises apply: no option twice, no "all of the above", the right option never the longest, the only careful one or the one that copies the card). An acronym also has its expansion and parts: every letter or piece, what it stands for and what that is ({part, stands, what, ref}); a part that is itself an acronym or a term (Cdc45, MCM, GINS in CMG) has its own card (ref). ontology.json (→ pack.ontology): every card is a node (by its id), >= 2 broader ideas of the field as extra nodes (the science and branch it belongs to, the classes its terms are kinds of), relations {from, rel, to} of the kinds of RELATIONS (hierarchy: is_a, part_of, instance_of, member_of; place: located_in, occurs_in, adjacent_to; process: precedes, participates_in, has_input, has_output, causes, produces, consumes, requires, enables, catalyzes, derives_from, develops_from, transforms_into, transports, encodes, uses, implies; regulation: regulates, positively_regulates, negatively_regulates, activates, inhibits, influences; interaction: binds, loads; property: capable_of, has_role, property_of, measures, unit_of, applies_to, created_by; comparison: contrasts_with, opposite_of, equivalent_to, synonym_of, related_to) that place every card, one connected map. Since ontologySince (user rule 2026-12-17): every card TEACHES the idea on its own, whatever the lesson or the sources say — research each term online beyond the pack\'s sources and list where you read it (refs [{title, url}], >= refs; never "in this lesson"; whole words, never a stem); and the ontology classifies the FIELD as its experts do, never the pack\'s chapters or units: the reference ontology or classification that fits the domain (OBO / Gene Ontology, SNOMED CT, ChEBI, MSC, ACM CCS, FIBO, WordNet, CIDOC CRM…) or one designed in that style — a root, every card under a class (is_a, part_of, instance_of, member_of) up to the root, >= minDepth levels, <= maxChildren children per class, no is_a circle, every broader idea with a genus–differentia def of >= nodeDefWords words, >= relKinds kinds of relation and cross-links beyond the tree for crossLinks of the cards',
  },
};

export interface Languages {
  readonly version: number;
  readonly translations: readonly string[];
  readonly bridges: readonly string[];
  readonly bridgesFrom: readonly string[];
  readonly bridgeCoverage: { readonly everyday: number; readonly all: number };
  readonly since: string;
  readonly what: string;
}
export const LANGUAGES: Languages = {
  version: 2,
  translations: ['en', 'el', 'ru', 'de', 'fr'],
  bridges: ['en', 'el', 'ru', 'ar', 'de', 'fr'],
  bridgesFrom: ['own', 'translations'],
  bridgeCoverage: {
    everyday: 0.8,
    all: 0.9,
  },
  since: '2026-10-22T00:00:00Z',
  what: "Every pack with subject.authoring.rules >= 2 ends its flow with a full translation into each of 'translations' (minus its own language) and a 文A bridge for every pair (content language → native language): the content language is the pack's own language AND each of its translations ('bridgesFrom'), the native language each of 'bridges' that is not that content language (user rules 2026-10-21, 2026-10-22 and 2026-11-05: an en pack translated into el, ru, de and fr gets 25 pairs — from each of en, el, ru, de, fr into each of the other five of en, el, ru, ar, de, fr: en→el/ru/ar/de/fr, el→en/ru/ar/de/fr, ru→en/el/ar/de/fr, de→en/el/ru/ar/fr, fr→en/el/ru/ar/de). A translation's bridges are made after the translation, from its text. A translation is its own file (noema-translation, <id>.tr.<locale>.json; docs/i18n.md §10) with the pack's ids, structure and answers, plus the subject's name in that language (subject.i18n.<locale>: title, description, hero, ...). A bridge covers >= bridgeCoverage.all of the content words of the theory and >= bridgeCoverage.everyday of the everyday ones (band 1, and every word no entry covers yet). Checked at the end of the flow (tools/pipeline.py steps translate and bridges; noema_finish_upload lists what is missing), never on the first upload.",
};

/** the whole rule set as data (the bridge prints it; the skill reads it) */
export const PACK_RULES = {
  format: 'noema.packrules/v1',
  rules: RULES,
  notes: RULES_NOTES,
  quality: QUALITY,
  languages: LANGUAGES,
  /** answer leaks: the deterministic checks, the bots' bands and the word lists (docs/ANSWER_LEAKS.md) */
  leaks: LEAKS,
  /** the switches of pack.glossary and pack.games / pack.engines (switches.ts): part of the rule set, so a verdict kept
      under the rules' hash (noema_finish_upload's checks/<id>.json) is checked again when one is flipped */
  switches: RULE_SWITCHES,
} as const;
