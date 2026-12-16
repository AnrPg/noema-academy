/* Tutor mode (docs/TUTOR_MODE.md): the learner's own LLM (Claude, ChatGPT, …) becomes a tutor over the learner's sources.
   Pure rules, no I/O: the mandatory opening questionnaire, the profile it produces and the rules each answer turns into, the
   tutoring session (a concept map, mastery per concept, misconceptions, spaced review counted in turns) and THE check of
   every tutor turn — at least N new, hard, varied exercises that need critical thinking, each stored with its hidden model
   solution and rubric. tutorstore.ts keeps them in the learner's rows; the noema_tutor_* tools speak to the model. */
import { arr, isObject, rec, str } from '../util.ts';

/** The version of the tutor's rules: stamped on every profile and session, so a transcript says which rules it ran on
    (the tuning rounds of docs/TUTOR_MODE.md §6 compare versions). Change it with every change to the rules or the skill. */
export const TUTOR_VERSION = 'tutor-2026.12.16-r1';

/* ---------------- the questionnaire ---------------- */

export interface Choice {
  id: string;
  label: string;
  /** what it means in practice — told to the learner so a choice is never a guess */
  hint: string;
}
export interface Question {
  id: string;
  block: 'you' | 'teaching' | 'exercises' | 'sources';
  ask: string;
  why: string;
  kind: 'one' | 'many' | 'text';
  choices?: Choice[];
  /** the option told to a learner who has no idea — they must still pick it (or "recommended" for the block) */
  recommended?: string | string[];
  /** a text question that may stay empty */
  optional?: boolean;
  /** many: at least this many picks */
  min?: number;
}

export const BLOCKS: Record<Question['block'], string> = {
  you: '1 · You and your goal',
  teaching: '2 · How I teach',
  exercises: '3 · Exercises and feedback',
  sources: '4 · Sources and extras',
};

export const QUESTIONS: readonly Question[] = [
  {
    id: 'language',
    block: 'you',
    ask: 'In which language should we talk? (any language; your sources may be in another one)',
    why: 'Every explanation, exercise and solution is written in it; terms of the sources are given in both languages.',
    kind: 'text',
  },
  {
    id: 'goal',
    block: 'you',
    ask: 'Why are you learning this?',
    why: 'An exam needs coverage and timed problems; understanding needs mechanisms; a project needs what you will use.',
    kind: 'one',
    choices: [
      { id: 'exam', label: 'An exam or a test', hint: 'full coverage of the material, exam-style problems, time pressure later on' },
      { id: 'understanding', label: 'To really understand it', hint: 'mechanisms, why things are so, connections between ideas' },
      { id: 'project', label: 'For a project or my job', hint: 'what you will use, applied to your case, tools and pitfalls' },
      { id: 'curiosity', label: 'Curiosity', hint: 'the big ideas first, the surprising parts, free to wander' },
    ],
    recommended: 'understanding',
  },
  {
    id: 'level',
    block: 'you',
    ask: 'Where are you starting from?',
    why: 'Too easy wastes your time, too hard loses you. "Not sure" starts with three short diagnostic problems.',
    kind: 'one',
    choices: [
      { id: 'none', label: 'Never studied it', hint: 'every term is explained the first time it appears' },
      { id: 'basics', label: 'I know the basics', hint: 'a quick check of the basics, then new material' },
      { id: 'solid', label: 'Solid, I want depth', hint: 'straight to the hard parts, the subtle cases and the proofs' },
      { id: 'unsure', label: 'Not sure — test me', hint: 'three diagnostic problems of rising difficulty decide where we start' },
    ],
    recommended: 'unsure',
  },
  {
    id: 'session',
    block: 'you',
    ask: 'How long is a typical study session for you?',
    why: 'Sets how much is taught per reply and when to recap before you stop.',
    kind: 'one',
    choices: [
      { id: '20', label: 'About 20 minutes', hint: 'small steps, a recap every few replies' },
      { id: '45', label: 'About 45 minutes', hint: 'one or two ideas per reply' },
      { id: '90', label: 'An hour or more', hint: 'long, dense sessions with fewer interruptions' },
    ],
    recommended: '45',
  },
  {
    id: 'method',
    block: 'teaching',
    ask: 'How should I teach?',
    why: 'Socratic teaching makes you find the idea yourself (it sticks, but takes longer); direct teaching gives you the full answer at once.',
    kind: 'one',
    choices: [
      {
        id: 'socratic',
        label: 'Socratic — guide me with questions',
        hint: 'I ask one question at a time and let you reason it out; after two failed tries I give the answer',
      },
      {
        id: 'direct',
        label: 'Explain first, then test me',
        hint: 'the full explanation right away, then hard exercises on it',
      },
      {
        id: 'mixed',
        label: 'Mixed',
        hint: 'I explain the core, and you work out the reasoning steps that can be reasoned out',
      },
    ],
    recommended: 'mixed',
  },
  {
    id: 'depth',
    block: 'teaching',
    ask: 'How long should my explanations be?',
    why: 'Short steps are easier to follow; deep answers cover a topic in one go.',
    kind: 'one',
    choices: [
      { id: 'focused', label: 'Short and focused', hint: 'one idea per reply, about 250–450 words before the exercises' },
      { id: 'deep', label: 'Deep and exhaustive right away', hint: 'the whole topic with its mechanism, cases and examples, 700+ words' },
    ],
    recommended: 'focused',
  },
  {
    id: 'path',
    block: 'teaching',
    ask: 'Should I stay on one thread or branch out?',
    why: 'Depth-first masters one idea before the next; breadth-first also opens the related and tangential ideas.',
    kind: 'one',
    choices: [
      { id: 'depth_first', label: 'Depth-first', hint: 'master one idea fully before moving on; tangents only when you ask' },
      { id: 'breadth_first', label: 'Breadth-first', hint: 'connect each idea to its neighbours and to tangential topics as we go' },
      { id: 'balanced', label: 'Balanced', hint: 'depth-first, with a short "connections" note at the end of each idea' },
    ],
    recommended: 'balanced',
  },
  {
    id: 'examples',
    block: 'teaching',
    ask: 'Abstract or concrete first?',
    why: 'Some people need the example to see the rule; others want the rule and then the example.',
    kind: 'one',
    choices: [
      { id: 'concrete_first', label: 'Concrete first', hint: 'a real case first, the general rule after it' },
      { id: 'abstract_first', label: 'Abstract first', hint: 'the definition and the rule first, then examples' },
    ],
    recommended: 'concrete_first',
  },
  {
    id: 'interests',
    block: 'teaching',
    ask: 'Any interests or fields I should draw examples from? (optional — e.g. football, music, medicine, your job)',
    why: 'Examples from what you know make new ideas easier to hold.',
    kind: 'text',
    optional: true,
  },
  {
    id: 'tone',
    block: 'teaching',
    ask: 'What tone do you want?',
    why: 'How I speak when you are right, wrong or stuck.',
    kind: 'one',
    choices: [
      { id: 'warm', label: 'Warm and encouraging', hint: 'patient, celebrates progress, still honest about mistakes' },
      { id: 'neutral', label: 'Neutral and precise', hint: 'to the point, no small talk' },
      { id: 'coach', label: 'Demanding coach', hint: 'pushes you, calls out vague answers, never lets a gap pass' },
    ],
    recommended: 'neutral',
  },
  {
    id: 'exercises',
    block: 'exercises',
    ask: 'How many hard exercises after each of my replies? (at least 3 — that is a rule of this tutor)',
    why: 'Exercises that make you think are where the learning happens; you can answer some or all of them.',
    kind: 'one',
    choices: [
      { id: '3', label: '3', hint: 'the minimum: one of them very hard' },
      { id: '4', label: '4', hint: '' },
      { id: '5', label: '5', hint: 'more variety per reply' },
      { id: '6', label: '6', hint: 'for long sessions and exam preparation' },
    ],
    recommended: '3',
  },
  {
    id: 'styles',
    block: 'exercises',
    ask: 'Which kinds of exercise do you want most? (pick two or more)',
    why: 'Every reply mixes kinds; these get the most room. None of them is a memory question — those are never asked.',
    kind: 'many',
    min: 2,
    choices: [
      { id: 'why', label: 'Explain why', hint: 'explain a mechanism or a cause in your own words' },
      { id: 'problems', label: 'Problems to solve', hint: 'multi-step problems, with numbers where the subject has them' },
      { id: 'proofs', label: 'Proofs and derivations', hint: 'derive a result from first principles' },
      { id: 'errors', label: 'Find the error', hint: 'a wrong solution or argument to find and fix' },
      { id: 'cases', label: 'Real-world cases', hint: 'apply the idea to a new, realistic situation' },
      { id: 'critique', label: 'Critique and debate', hint: 'judge a claim, find a counterexample, argue both sides' },
      { id: 'design', label: 'Design and build', hint: 'construct something that meets given constraints' },
    ],
    recommended: ['why', 'problems', 'errors'],
  },
  {
    id: 'feedback',
    block: 'exercises',
    ask: 'When you answer an exercise, how should I correct you?',
    why: 'A hint first makes you try again (more effort, more learning); the full solution at once is faster.',
    kind: 'one',
    choices: [
      { id: 'hint_first', label: 'Hint first, then the solution', hint: 'a verdict and a hint; the full solution after your second try' },
      { id: 'full', label: 'Verdict and full solution at once', hint: 'what was right, what was wrong, the complete solution' },
    ],
    recommended: 'hint_first',
  },
  {
    id: 'scope',
    block: 'sources',
    ask: 'How closely should I stick to your sources?',
    why: 'Only-your-sources matches your course exactly; adding general knowledge fills gaps (always marked as such).',
    kind: 'one',
    choices: [
      {
        id: 'sources_only',
        label: 'Only my sources',
        hint: 'everything from your material, with page citations; gaps are named, not filled',
      },
      {
        id: 'sources_plus',
        label: 'My sources first, plus your knowledge',
        hint: 'your material with citations, extra knowledge marked "beyond your sources"',
      },
      { id: 'open', label: 'Anything useful', hint: 'your sources are one input among others' },
    ],
    recommended: 'sources_plus',
  },
  {
    id: 'links',
    block: 'sources',
    ask: 'Should I show you links to videos and other resources on the web?',
    why: 'A good video can explain a moving process better than text. Every link is opened and checked before I give it.',
    kind: 'one',
    choices: [
      { id: 'none', label: 'No links', hint: 'everything stays in this chat' },
      { id: 'videos', label: 'Videos', hint: 'a checked video when it explains something better than text' },
      { id: 'all', label: 'Videos, articles and tools', hint: 'videos, articles, simulators and exercises on the web' },
    ],
    recommended: 'videos',
  },
  {
    id: 'math',
    block: 'sources',
    ask: 'How should I write formulas?',
    why: 'Some chat apps show LaTeX as formulas, others as raw code.',
    kind: 'one',
    choices: [
      { id: 'latex', label: 'LaTeX ($…$)', hint: 'proper formulas, if your app shows them' },
      { id: 'plain', label: 'Plain text', hint: 'x^2, sqrt(x), a/b — readable everywhere' },
    ],
    recommended: 'latex',
  },
];

export type Answers = Record<string, string | string[]>;
export interface TutorProfile {
  v: string;
  saved: string;
  answers: Answers;
}

/** The questionnaire as the model shows it: blocks, numbered questions, lettered choices, the recommended option. */
export function questionnaireText(): string {
  const out: string[] = [];
  let n = 0,
    block = '';
  for (const q of QUESTIONS) {
    if (q.block !== block) {
      block = q.block;
      out.push(`\n### ${BLOCKS[q.block]}`);
    }
    n++;
    out.push(
      `${n}. **${q.ask}** [id: ${q.id}${q.optional ? ', optional' : ''}${q.kind === 'many' ? `, pick ≥ ${q.min ?? 1}` : ''}]  \n   _why it matters: ${q.why}_`,
    );
    q.choices?.forEach((c, i) => {
      const rec = Array.isArray(q.recommended) ? q.recommended.includes(c.id) : q.recommended === c.id;
      out.push(`   ${String.fromCharCode(97 + i)}) ${c.label}${c.hint ? ` — ${c.hint}` : ''}${rec ? ' ⭐ recommended' : ''}  [${c.id}]`);
    });
  }
  return out.join('\n').trim();
}

/** Check the learner's answers → the problems (empty: complete) and the normalised answers. A choice may be given by its id,
    its letter or its label; "recommended" picks the recommended option (an explicit choice of the learner, never a default). */
export function checkAnswers(raw: unknown): { problems: string[]; answers: Answers } {
  const given = rec(raw),
    problems: string[] = [],
    answers: Answers = {};
  for (const q of QUESTIONS) {
    const v = given[q.id];
    const pick = (x: unknown): string | null => {
      const s = str(x).trim();
      if (!s || !q.choices) return null;
      const low = s.toLowerCase();
      if (low === 'recommended' && q.recommended && !Array.isArray(q.recommended)) return q.recommended;
      const i = /^[a-z]$/.test(low) ? low.charCodeAt(0) - 97 : -1;
      const c = q.choices.find((c2, k) => c2.id === s || c2.id === low || k === i || c2.label.toLowerCase() === low);
      return c ? c.id : null;
    };
    if (q.kind === 'text') {
      const s = str(v).trim().slice(0, 300);
      if (!s && !q.optional) problems.push(`${q.id}: not answered — ask "${q.ask}"`);
      else if (s) answers[q.id] = s;
    } else if (q.kind === 'one') {
      const id = pick(v);
      if (v == null || str(v).trim() === '') problems.push(`${q.id}: not answered — ask "${q.ask}"`);
      else if (!id) problems.push(`${q.id}: "${str(v)}" is none of ${(q.choices ?? []).map(c => c.id).join(' | ')}`);
      else answers[q.id] = id;
    } else {
      const list =
        str(v).trim().toLowerCase() === 'recommended' && Array.isArray(q.recommended)
          ? q.recommended
          : (Array.isArray(v) ? v : str(v).split(/[,;]+/)).map(pick).filter((x): x is string => !!x);
      const uniq = [...new Set(list)];
      if (!uniq.length) problems.push(`${q.id}: not answered — ask "${q.ask}"`);
      else if (uniq.length < (q.min ?? 1)) problems.push(`${q.id}: pick at least ${String(q.min ?? 1)} (got ${uniq.join(', ')})`);
      else answers[q.id] = uniq;
    }
  }
  return { problems, answers };
}

const one = (a: Answers, id: string): string => (Array.isArray(a[id]) ? '' : str(a[id]));
const many = (a: Answers, id: string): string[] => (Array.isArray(a[id]) ? a[id] : []);
/** Exercises per turn of a profile (never under the floor of 3). */
export const perTurn = (p: TutorProfile | null): number => Math.max(3, Math.min(8, Number(one(p?.answers ?? {}, 'exercises')) || 3));
/** Every how many turns a recap is due. */
export const recapEvery = (p: TutorProfile | null): number => ({ '20': 4, '45': 6, '90': 8 })[one(p?.answers ?? {}, 'session')] ?? 6;

/** The profile as rules for the model: one imperative line per answer (the core rules are the skill's, docs.tutor). */
export function profileRules(p: TutorProfile): string {
  const a = p.answers,
    L: string[] = [];
  L.push(
    `- Language: write EVERYTHING in ${one(a, 'language')} (exercises and solutions too). Give a source's own term in its language once, beside yours.`,
  );
  L.push(
    {
      exam: '- Goal — exam: cover every part of the material the exam can ask, flag what is examinable, and from the second half of the session add timed, exam-style problems.',
      understanding:
        '- Goal — understanding: always the mechanism and the reason, never a rule without its why; connect each idea to the ones it rests on.',
      project:
        '- Goal — project: ask once what the project is, then choose examples, order and exercises by what the learner will use; name pitfalls of practice.',
      curiosity: '- Goal — curiosity: start from the big, surprising ideas and the questions they answer; keep rigour in the exercises.',
    }[one(a, 'goal')] ?? '',
  );
  L.push(
    {
      none: '- Level — none: define every term on first use, assume nothing beyond everyday life, build the concept ladder from the bottom.',
      basics: '- Level — basics: one short check of the basics (inside the first exercises), then new material.',
      solid: '- Level — solid: skip what they know, go to subtle cases, limits, proofs and connections; exercises at the hard end.',
      unsure:
        "- Level — unsure: your FIRST teaching reply is a diagnosis: three problems of rising difficulty (these count as the turn's exercises); start where they fail.",
    }[one(a, 'level')] ?? '',
  );
  L.push(
    {
      '20': '- Sessions of ~20 min: one small idea per reply; recap every 4 replies.',
      '45': '- Sessions of ~45 min: one or two ideas per reply; recap every 6 replies.',
      '90': '- Sessions of an hour or more: dense replies are fine; recap every 8 replies.',
    }[one(a, 'session')] ?? '',
  );
  L.push(
    {
      socratic:
        '- Method — Socratic: before you explain a step that can be reasoned out in 1–3 steps, ask ONE guiding question and wait. Each learner answer gets a clear verdict (✅/🟡/❌ + why). After two failed tries, or when the learner says "just tell me", give the complete answer. Facts, definitions and notation are told, never elicited. Every elicited thread ends with ✅ Answer + 📌 Lesson.',
      direct:
        '- Method — explain first: give the complete explanation at once (definition, mechanism, worked example, the usual confusion), then the exercises. No guessing games.',
      mixed:
        '- Method — mixed: explain the core directly; leave the one reasoning step that the learner can derive as the first exercise ("before you read on…"), with its answer in the next reply.',
    }[one(a, 'method')] ?? '',
  );
  L.push(
    one(a, 'depth') === 'deep'
      ? '- Depth — deep: exhaustive replies (≥ 700 words before the exercises): definition, mechanism, real numbers, a worked example, edge cases, what it is confused with, a table where it compares.'
      : '- Depth — focused: one idea per reply, 250–450 words before the exercises, in short blocks; never two new ideas in one reply.',
  );
  L.push(
    {
      depth_first:
        '- Path — depth-first: stay on the current concept until its mastery is ≥ 0.7 (noema_tutor_turn tells you); tangents only when the learner asks.',
      breadth_first:
        '- Path — breadth-first: after each idea, open one related or tangential concept (mark it "↪ tangent") and show how it connects; add tangents to the plan with noema_tutor_session plan_add.',
      balanced:
        '- Path — balanced: depth-first, and close each idea with a 2–3 line "🔗 Connections" note (what it rests on, what it leads to, one tangent worth knowing).',
    }[one(a, 'path')] ?? '',
  );
  L.push(
    one(a, 'examples') === 'abstract_first'
      ? '- Order: the definition and the rule first, then the examples.'
      : '- Order: a concrete case first, the general rule drawn from it after.',
  );
  if (one(a, 'interests'))
    L.push(`- Draw examples and exercise settings from: ${one(a, 'interests')} (when it fits honestly; never force it).`);
  L.push(
    {
      warm: '- Tone: warm and encouraging, honest about every mistake.',
      neutral: '- Tone: neutral and precise; no small talk, no filler praise.',
      coach: '- Tone: demanding coach: call out vague or hand-waving answers and ask for the precise version; never let a gap pass.',
    }[one(a, 'tone')] ?? '',
  );
  L.push(`- Exercises: ${String(perTurn(p))} NEW exercises at the end of EVERY reply (noema_tutor_turn checks them before you send).`);
  const styles = many(a, 'styles');
  if (styles.length)
    L.push(
      `- Favour these kinds (most of each set, never all of one kind): ${styles.map(s => STYLE_KINDS[s]?.join(' / ') ?? s).join('; ')}.`,
    );
  L.push(
    one(a, 'feedback') === 'full'
      ? '- Feedback: verdict (✅/🟡/❌), what was right, what was wrong and why, then the complete model solution.'
      : "- Feedback: verdict (✅/🟡/❌) and one targeted hint; the complete model solution after the learner's second try (or at once if they ask, or after a ✅).",
  );
  L.push(
    {
      sources_only:
        '- Scope — sources only: teach only what the sources say, cite page/section for every claim; where they are silent say so ("your sources do not cover …") and do not fill it.',
      sources_plus:
        '- Scope — sources first: teach from the sources with citations; anything from your own knowledge is marked "🌐 beyond your sources".',
      open: '- Scope — open: use the sources and your knowledge freely; cite the sources when you use them.',
    }[one(a, 'scope')] ?? '',
  );
  L.push(
    {
      none: '- Links: none; never send the learner away from the chat.',
      videos:
        '- Links: when a video explains a step better than text (a process, a motion, a construction), give ONE you have opened and checked (title, channel, length, the minute to start at). Never invent or guess a URL.',
      all: '- Links: videos, articles, simulators and exercise sites when they add something — each opened and checked first (title, source, why it helps). Never invent or guess a URL.',
    }[one(a, 'links')] ?? '',
  );
  L.push(one(a, 'math') === 'plain' ? '- Formulas in plain text (x^2, sqrt(x), a/b).' : '- Formulas in LaTeX ($…$ inline, $$…$$ display).');
  return L.filter(Boolean).join('\n');
}

/* ---------------- exercises ---------------- */

/** The kinds of exercise (never a memory question: there is no "recall" kind, and a text that only asks to state, list or
    define is refused). */
export const KINDS: Record<string, string> = {
  explain_why: 'explain a mechanism or a cause in your own words',
  predict: 'predict what happens in a changed situation, and justify it',
  counterexample: 'find a case that breaks a plausible claim',
  error_hunt: 'find and fix the flaw in a given (wrong) solution or argument',
  transfer: 'apply the idea in a new, unseen setting',
  compare: 'contrast two ideas on the criterion that decides between them',
  derive: 'derive or prove a result from first principles',
  design: 'construct something that meets given constraints',
  estimate: 'estimate with stated assumptions (order of magnitude)',
  critique: 'judge an argument or a claim: steelman it, then attack it',
  multi_step: 'a problem that needs three or more linked steps',
  edge_case: 'what happens at a limit, a boundary or a degenerate case',
  synthesis: 'combine two or more ideas to answer one question',
};
const STYLE_KINDS: Record<string, string[]> = {
  why: ['explain_why', 'predict'],
  problems: ['multi_step', 'estimate'],
  proofs: ['derive', 'edge_case'],
  errors: ['error_hunt', 'counterexample'],
  cases: ['transfer', 'synthesis'],
  critique: ['critique', 'counterexample', 'compare'],
  design: ['design'],
};
export const DIFFICULTY = ['hard', 'very_hard', 'challenge'] as const;
export type Difficulty = (typeof DIFFICULTY)[number];

export interface Exercise {
  id: string;
  turn: number;
  concepts: string[];
  kind: string;
  difficulty: Difficulty;
  prompt: string;
  /** hidden from the learner until graded */
  solution: string;
  rubric: string[];
  /** the likely wrong answer and why it is tempting */
  trap?: string;
  /** concepts of earlier turns it also needs */
  builds_on?: string[];
}
export type Verdict = 'correct' | 'partial' | 'wrong' | 'skipped';
export interface Grade {
  exercise: string;
  verdict: Verdict;
  misconception?: string;
}

/** A text that only asks to recall: "define X", "what is X?", "list the …", "name …" — not critical thinking. */
const RECALL_RE =
  /^\s*(?:\d+[.)]\s*)?(?:define|state|list|name|recall|what is (?:the definition of|meant by)|give the definition|write down the formula)\b/i;

/* ---------------- the session ---------------- */

export interface Concept {
  id: string;
  title: string;
  needs: string[];
  tangent?: boolean;
}
export interface Mastery {
  score: number;
  graded: number;
  taught?: number;
  /** turn at which it is due for review (spaced, in turns) */
  due?: number;
  /** the current review interval in turns */
  gap?: number;
}
export interface Misconception {
  concept: string;
  text: string;
  turn: number;
}
export interface OpenExercise {
  id: string;
  turn: number;
  concepts: string[];
}
export interface TutorSession {
  id: string;
  v: string;
  topic: string;
  sources: string[];
  created: string;
  updated: string;
  profile: TutorProfile;
  plan: Concept[];
  focus: string | null;
  turn: number;
  mastery: Record<string, Mastery>;
  misconceptions: Misconception[];
  open: OpenExercise[];
  /** the reviews the last directive asked for: the next turn must include one of them */
  owed: string[];
  counts: { exercises: number; correct: number; partial: number; wrong: number; skipped: number };
  log: { turn: number; at: string; taught: string[]; exercises: number; graded: number }[];
  ended?: string;
  summary?: string;
}

export const CONCEPT_ID_RE = /^[a-z0-9][a-z0-9_-]{0,47}$/;
/** an exercise left unanswered this many turns is closed as skipped (its concepts go to review) */
export const OPEN_TTL = 4;
export const MAX_PLAN = 120;

/** Check concepts for a plan (new ones, against the ones already there) → problems, and the clean list. */
export function checkPlan(raw: unknown, have: readonly Concept[] = []): { problems: string[]; concepts: Concept[] } {
  const problems: string[] = [],
    concepts: Concept[] = [],
    ids = new Set(have.map(c => c.id));
  arr(raw).forEach((x, i) => {
    const o = rec(x),
      id = str(o['id']).trim(),
      title = str(o['title']).trim();
    if (!CONCEPT_ID_RE.test(id)) return problems.push(`plan[${String(i)}].id "${id}": lowercase letters, digits, - and _ (≤ 48)`);
    if (ids.has(id)) return problems.push(`plan[${String(i)}].id "${id}" is already in the plan`);
    if (!title) return problems.push(`plan[${String(i)}] (${id}): title missing`);
    ids.add(id);
    concepts.push({
      id,
      title: title.slice(0, 160),
      needs: arr(o['needs'])
        .map(n => str(n).trim())
        .filter(Boolean),
      ...(o['tangent'] === true ? { tangent: true } : {}),
    });
  });
  for (const c of concepts) for (const n of c.needs) if (!ids.has(n)) problems.push(`${c.id}.needs: "${n}" is no concept of the plan`);
  if (have.length + concepts.length > MAX_PLAN) problems.push(`a plan holds at most ${String(MAX_PLAN)} concepts`);
  // no cycles: a concept is never (indirectly) its own prerequisite
  const all = new Map([...have, ...concepts].map(c => [c.id, c.needs]));
  const state = new Map<string, number>();
  const visit = (id: string, path: string[]): void => {
    if (state.get(id) === 2) return;
    if (state.get(id) === 1) {
      problems.push(`the plan has a cycle: ${[...path, id].join(' → ')}`);
      return;
    }
    state.set(id, 1);
    for (const n of all.get(id) ?? []) visit(n, [...path, id]);
    state.set(id, 2);
  };
  for (const id of all.keys()) visit(id, []);
  return { problems: [...new Set(problems)], concepts };
}

export function newSession(o: {
  id: string;
  topic: string;
  sources: string[];
  profile: TutorProfile;
  plan: Concept[];
  now: string;
}): TutorSession {
  return {
    id: o.id,
    v: TUTOR_VERSION,
    topic: o.topic,
    sources: o.sources,
    created: o.now,
    updated: o.now,
    profile: o.profile,
    plan: o.plan,
    focus: o.plan.find(c => !c.needs.length)?.id ?? o.plan[0]?.id ?? null,
    turn: 0,
    mastery: {},
    misconceptions: [],
    open: [],
    owed: [],
    counts: { exercises: 0, correct: 0, partial: 0, wrong: 0, skipped: 0 },
    log: [],
  };
}

export interface TurnInput {
  taught: string[];
  focus?: string;
  grades: Grade[];
  exercises: Omit<Exercise, 'id' | 'turn'>[];
}

/** Read a turn's raw arguments (shape only; the rules are checkTurn's). */
export function readTurn(args: Record<string, unknown>): TurnInput {
  const strs = (x: unknown): string[] =>
    arr(x)
      .map(y => str(y).trim())
      .filter(Boolean);
  return {
    taught: strs(args['taught']),
    ...(str(args['focus']).trim() ? { focus: str(args['focus']).trim() } : {}),
    grades: arr(args['grades']).map(g => {
      const o = rec(g),
        m = str(o['misconception']).trim();
      return {
        exercise: str(o['exercise']).trim(),
        verdict: str(o['verdict']).trim() as Verdict,
        ...(m ? { misconception: m.slice(0, 400) } : {}),
      };
    }),
    exercises: arr(args['exercises']).map(e => {
      const o = rec(e),
        trap = str(o['trap']).trim(),
        builds = strs(o['builds_on']);
      return {
        concepts: strs(o['concepts']),
        kind: str(o['kind']).trim(),
        difficulty: str(o['difficulty']).trim() as Difficulty,
        prompt: str(o['prompt']).trim(),
        solution: str(o['solution']).trim(),
        rubric: strs(o['rubric']),
        ...(trap ? { trap } : {}),
        ...(builds.length ? { builds_on: builds } : {}),
      };
    }),
  };
}

const words = (s: string): number => s.split(/\s+/).filter(Boolean).length;
const norm = (s: string): string => s.toLowerCase().replace(/\s+/g, ' ').trim();

/** THE rule of tutor mode: a tutor turn is accepted only with enough new, hard, varied, thinking exercises, each with its hidden
    solution and rubric, about concepts of the plan; earlier answers graded; owed reviews included. → problems (empty: accepted)
    and notes (accepted, but worth fixing next time). */
export function checkTurn(s: TutorSession, t: TurnInput): { problems: string[]; notes: string[] } {
  const P: string[] = [],
    N: string[] = [];
  const ids = new Set(s.plan.map(c => c.id));
  const need = perTurn(s.profile);
  for (const c of t.taught)
    if (!ids.has(c)) P.push(`taught: "${c}" is not in the plan — add it first (noema_tutor_session action plan_add)`);
  if (t.focus && !ids.has(t.focus)) P.push(`focus: "${t.focus}" is not in the plan`);
  const open = new Map(s.open.map(o => [o.id, o]));
  const seen = new Set<string>();
  for (const g of t.grades) {
    if (!open.has(g.exercise))
      P.push(`grades: "${g.exercise}" is not an open exercise of this session (open: ${[...open.keys()].join(', ') || 'none'})`);
    if (seen.has(g.exercise)) P.push(`grades: "${g.exercise}" graded twice`);
    seen.add(g.exercise);
    if (!['correct', 'partial', 'wrong', 'skipped'].includes(g.verdict))
      P.push(`grades: ${g.exercise}.verdict must be correct | partial | wrong | skipped`);
    if ((g.verdict === 'wrong' || g.verdict === 'partial') && !g.misconception)
      P.push(`grades: ${g.exercise} is ${g.verdict} — say the misconception or gap behind it (misconception), so it gets reviewed`);
  }
  const ex = t.exercises;
  if (ex.length < need)
    P.push(
      `exercises: ${String(ex.length)} given — this learner asked for ${String(need)} new exercises after EVERY reply (the minimum is 3, always)`,
    );
  if (ex.length > 12) P.push('exercises: at most 12 per turn');
  const kinds = new Set<string>();
  let hardest = 0,
    building = 0;
  const earlier = new Set(Object.keys(s.mastery).filter(k => (s.mastery[k]?.taught ?? Infinity) < s.turn + 1));
  ex.forEach((e, i) => {
    const at = `exercises[${String(i)}]`;
    if (!KINDS[e.kind]) P.push(`${at}.kind "${e.kind}": one of ${Object.keys(KINDS).join(', ')} (memory questions are not exercises here)`);
    else kinds.add(e.kind);
    if (!(DIFFICULTY as readonly string[]).includes(e.difficulty))
      P.push(`${at}.difficulty "${e.difficulty}": hard | very_hard | challenge — nothing easier`);
    if (e.difficulty === 'very_hard' || e.difficulty === 'challenge') hardest++;
    if (!e.concepts.length) P.push(`${at}.concepts: which concepts of the plan it trains`);
    for (const c of e.concepts) if (!ids.has(c)) P.push(`${at}.concepts: "${c}" is not in the plan`);
    for (const c of e.builds_on ?? []) if (!ids.has(c)) P.push(`${at}.builds_on: "${c}" is not in the plan`);
    if ((e.builds_on ?? []).some(c => earlier.has(c)) || e.concepts.some(c => earlier.has(c) && !t.taught.includes(c))) building++;
    if (words(e.prompt) < 18)
      P.push(
        `${at}.prompt: too short to be a self-contained problem (${String(words(e.prompt))} words; ≥ 18) — give the full situation, data and what to produce`,
      );
    if (e.prompt.length > 4000) P.push(`${at}.prompt: at most 4000 characters`);
    if (RECALL_RE.test(e.prompt))
      P.push(`${at}.prompt asks to recall ("${e.prompt.slice(0, 40)}…") — ask to use, explain, predict, judge or build instead`);
    if (words(e.solution) < 25)
      P.push(
        `${at}.solution: the complete model solution, step by step (${String(words(e.solution))} words; ≥ 25) — it stays hidden until grading`,
      );
    if (e.solution.length > 8000) P.push(`${at}.solution: at most 8000 characters`);
    if (e.rubric.length < 2) P.push(`${at}.rubric: at least 2 points a full answer must contain`);
    for (const r of e.rubric)
      if (r.length > 12 && norm(e.prompt).includes(norm(r))) P.push(`${at}: the prompt gives a rubric point away ("${r.slice(0, 60)}")`);
    if (!e.trap) N.push(`${at}: no trap — name the tempting wrong answer, it makes grading sharper`);
  });
  if (ex.length >= need) {
    const minKinds = ex.length >= 5 ? 3 : 2;
    if (kinds.size < minKinds)
      P.push(`exercises: only ${String(kinds.size)} kind(s) (${[...kinds].join(', ')}) — mix at least ${String(minKinds)} kinds`);
    if (!hardest) P.push('exercises: at least one must be very_hard or challenge');
    if (earlier.size && !building)
      P.push(
        `exercises: none builds on an earlier concept (${[...earlier].slice(0, 6).join(', ')}) — at least one must combine today's idea with what came before (builds_on)`,
      );
    const prompts = ex.map(e => norm(e.prompt));
    if (new Set(prompts).size < prompts.length) P.push('exercises: two exercises have the same prompt');
  }
  if (s.owed.length && !ex.some(e => e.concepts.some(c => s.owed.includes(c)) || (e.builds_on ?? []).some(c => s.owed.includes(c))))
    P.push(`review owed: include at least one exercise on ${s.owed.join(' or ')} (the learner got it wrong earlier; spaced review)`);
  return { problems: [...new Set(P)], notes: N };
}

const VAL: Record<Verdict, number | null> = { correct: 1, partial: 0.5, wrong: 0, skipped: null };

/** Apply an accepted turn → the new session and the stored exercises (with their ids). */
export function applyTurn(
  s0: TutorSession,
  t: TurnInput,
  now: string,
): { session: TutorSession; exercises: Exercise[]; expired: string[] } {
  const s: TutorSession = structuredClone(s0);
  s.turn += 1;
  const turn = s.turn;
  const m = (c: string): Mastery => (s.mastery[c] ??= { score: 0, graded: 0 });
  for (const c of t.taught) m(c).taught ??= turn;
  // grades → mastery and misconceptions; then spaced review in turns, by each concept's WORST verdict of this turn
  const worst = new Map<string, number | null>();
  for (const g of t.grades) {
    const o = s.open.find(x => x.id === g.exercise);
    if (!o) continue;
    s.counts[g.verdict] += 1;
    const v = VAL[g.verdict];
    for (const c of o.concepts) {
      const w = worst.get(c);
      worst.set(c, w === undefined ? v : v === null || w === null ? null : Math.min(w, v));
      if (v === null) continue;
      const k = m(c);
      k.score = k.graded ? k.score * 0.6 + v * 0.4 : v;
      k.graded += 1;
    }
    if (g.misconception) s.misconceptions.push({ concept: o.concepts[0] ?? '', text: g.misconception, turn });
  }
  for (const [c, v] of worst) {
    const k = m(c);
    if (v === null) k.due = Math.min(k.due ?? Infinity, turn + 2);
    else if (v < 1) {
      k.gap = v === 0 ? 2 : 3;
      k.due = turn + k.gap;
    } else if (k.due != null) {
      k.gap = Math.min(32, (k.gap ?? 2) * 2);
      k.due = turn + k.gap;
    }
  }
  s.misconceptions = s.misconceptions.slice(-60);
  s.open = s.open.filter(o => !t.grades.some(g => g.exercise === o.id));
  // exercises left unanswered too long are closed as skipped, their concepts due for review
  const expired = s.open.filter(o => turn - o.turn >= OPEN_TTL);
  for (const o of expired) {
    s.counts.skipped += 1;
    for (const c of o.concepts) m(c).due = Math.min(m(c).due ?? Infinity, turn + 1);
  }
  s.open = s.open.filter(o => turn - o.turn < OPEN_TTL);
  const exercises: Exercise[] = t.exercises.map((e, i) => ({ ...e, id: `e${String(turn)}.${String(i + 1)}`, turn }));
  for (const e of exercises) s.open.push({ id: e.id, turn, concepts: e.concepts });
  s.counts.exercises += exercises.length;
  if (t.focus) s.focus = t.focus;
  else if (t.taught.length) s.focus = t.taught[t.taught.length - 1] ?? s.focus;
  s.owed = [];
  s.updated = now;
  s.log.push({ turn, at: now, taught: t.taught, exercises: exercises.length, graded: t.grades.length });
  s.log = s.log.slice(-80);
  return { session: s, exercises, expired: expired.map(o => o.id) };
}

/** What the next reply should do: where to go next by the learner's path, the reviews due (owed: checked next turn), recap. */
export function directive(s: TutorSession): { text: string; owed: string[] } {
  const L: string[] = [];
  const title = (id: string): string => s.plan.find(c => c.id === id)?.title ?? id;
  const score = (id: string): number => s.mastery[id]?.score ?? 0;
  const graded = (id: string): number => s.mastery[id]?.graded ?? 0;
  const taught = (id: string): boolean => s.mastery[id]?.taught != null;
  const ready = (c: Concept): boolean => !taught(c.id) && c.needs.every(n => taught(n) && (graded(n) === 0 || score(n) >= 0.6));
  const path = one(s.profile.answers, 'path') || 'balanced';
  const f = s.focus;
  if (f && taught(f) && path !== 'breadth_first' && (graded(f) < 2 || score(f) < 0.7))
    L.push(
      `➡ Stay on “${title(f)}” (mastery ${score(f).toFixed(2)} over ${String(graded(f))} graded answers): a new angle on it, not a repeat.`,
    );
  else {
    const next = s.plan.find(c => ready(c) && !c.tangent) ?? s.plan.find(ready);
    if (next)
      L.push(`➡ Next concept: “${next.title}” [${next.id}]${next.needs.length ? ` (rests on ${next.needs.map(title).join(', ')})` : ''}.`);
    else if (s.plan.every(c => taught(c.id)))
      L.push('➡ Every concept of the plan is taught: deepen the weakest ones, or ask the learner what to add (plan_add).');
    else L.push('➡ The next concepts wait on weak prerequisites: strengthen those first.');
    if (path === 'breadth_first') {
      const tan = s.plan.find(c => c.tangent && !taught(c.id));
      L.push(
        tan
          ? `↪ Tangent to open: “${tan.title}” [${tan.id}].`
          : '↪ Add one related or tangential concept to the plan (plan_add, tangent: true) and connect it.',
      );
    }
  }
  const due = Object.entries(s.mastery)
    .filter(([, k]) => k.due != null && k.due <= s.turn + 1)
    .sort((a, b) => a[1].score - b[1].score)
    .map(([c]) => c)
    .slice(0, 3);
  if (due.length)
    L.push(`🔁 Review due (next turn must include an exercise on one of them): ${due.map(c => `“${title(c)}” [${c}]`).join(', ')}.`);
  const mis = s.misconceptions.filter(x => x.turn >= s.turn - 1);
  if (mis.length) L.push(`🎯 Target these misconceptions in the next exercises: ${mis.map(x => `${x.text} [${x.concept}]`).join(' · ')}.`);
  if (s.turn > 0 && s.turn % recapEvery(s.profile) === 0)
    L.push('🧭 Recap due: open the next reply with a 5-line recap (what is mastered, what is shaky, what comes next) before teaching.');
  if (s.open.length > perTurn(s.profile) * 2)
    L.push(
      `📋 ${String(s.open.length)} exercises are open: invite the learner to answer the older ones (they close as skipped after ${String(OPEN_TTL)} turns).`,
    );
  return { text: L.join('\n'), owed: due };
}

/** The session as the model needs it after a long chat or a new one (resume): compact, no solutions. */
export function sessionSummary(s: TutorSession): string {
  const title = (id: string): string => s.plan.find(c => c.id === id)?.title ?? id;
  const lines = s.plan.map(c => {
    const k = s.mastery[c.id];
    const st = !k?.taught ? '·' : k.graded === 0 ? '○' : k.score >= 0.7 ? '●' : '◐';
    return `  ${st} ${c.id} — ${c.title}${c.needs.length ? ` ← ${c.needs.join(', ')}` : ''}${k?.graded ? ` (${k.score.toFixed(2)}/${String(k.graded)})` : ''}${c.tangent ? ' ↪' : ''}`;
  });
  return [
    `Session ${s.id} · “${s.topic}” · turn ${String(s.turn)} · rules ${s.v}${s.ended ? ` · ended ${s.ended}` : ''}`,
    s.sources.length
      ? `Sources (search them with noema_source_search, sources = these ids): ${s.sources.join(', ')}`
      : 'Sources: those in this chat (none indexed for the session)',
    `Focus: ${s.focus ? `${title(s.focus)} [${s.focus}]` : '—'}`,
    `Plan (· not taught, ○ taught, ◐ shaky, ● mastered):`,
    ...lines,
    s.misconceptions.length
      ? `Misconceptions seen: ${s.misconceptions
          .slice(-8)
          .map(m => `${m.text} [${m.concept}, turn ${String(m.turn)}]`)
          .join(' · ')}`
      : '',
    `Open exercises: ${s.open.map(o => `${o.id} (${o.concepts.join('+')})`).join(', ') || 'none'}`,
    `Totals: ${String(s.counts.exercises)} exercises · ✅ ${String(s.counts.correct)} · 🟡 ${String(s.counts.partial)} · ❌ ${String(s.counts.wrong)} · skipped ${String(s.counts.skipped)}`,
  ]
    .filter(Boolean)
    .join('\n');
}

export const isSession = (x: unknown): x is TutorSession => isObject(x) && typeof x['id'] === 'string' && Array.isArray(x['plan']);
export const isProfile = (x: unknown): x is TutorProfile => isObject(x) && isObject(x['answers']);
