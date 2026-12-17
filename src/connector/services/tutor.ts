/* Tutor mode (docs/TUTOR_MODE.md): the learner's own LLM (Claude, ChatGPT, …) becomes a tutor over the learner's sources.
   Pure rules, no I/O: the mandatory opening questionnaire, the profile it produces and the rules each answer turns into, the
   tutoring session (a concept map, mastery per concept, misconceptions, spaced review counted in turns) and THE check of
   every tutor turn — at least N new, hard, varied exercises that need critical thinking, each stored with its hidden model
   solution and rubric. tutorstore.ts keeps them in the learner's rows; the noema_tutor_* tools speak to the model. */
import { arr, isObject, rec, str } from '../util.ts';

/** The version of the tutor's rules: stamped on every profile and session, so a transcript says which rules it ran on
    (the tuning rounds of docs/TUTOR_MODE.md §6 compare versions). Change it with every change to the rules or the skill. */
export const TUTOR_VERSION = 'tutor-2026.12.16-r2';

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
    id: 'answering',
    block: 'exercises',
    ask: 'How do you want to answer my guiding questions while I teach? (exercises never need typing: you think, reveal, and tick or tap)',
    why: 'Typing long answers on a phone is slow. Taps keep you thinking instead of typing; your voice works if your app has a microphone.',
    kind: 'one',
    choices: [
      { id: 'taps', label: 'Taps only', hint: 'every question comes with options to tap — you never type' },
      { id: 'voice', label: 'Taps, or my voice', hint: "options to tap, and you may answer aloud with your app's microphone" },
      { id: 'typing', label: 'I may also type', hint: 'options to tap, and open questions you may answer in words' },
    ],
    recommended: 'taps',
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
        '- Method — Socratic: before you explain a step that can be reasoned out in 1–3 steps, ask ONE guiding question (run as the guiding-questions rule below says) and wait. Each learner answer gets a clear verdict (✅/🟡/❌ + why). After two failed tries, or when the learner says "just tell me", give the complete answer. Facts, definitions and notation are told, never elicited. Every elicited thread ends with ✅ Answer + 📌 Lesson.',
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
  L.push(
    '- Exercises are answered WITHOUT TYPING: "reveal" exercises — the learner works it out in their head or on paper, presses Reveal, and ticks the rubric points they honestly had; "choice" exercises — they tap options. Never ask them to type or write an answer.',
  );
  const answering = one(a, 'answering');
  const method = one(a, 'method');
  if (answering === 'taps' || answering === 'voice') {
    L.push(
      `- Guiding questions (Socratic steps, "before you read on…") are answered by TAPS${answering === 'voice' ? " (or aloud, with the app's microphone — then take the spoken option and confidence as given)" : ''} — never an open question to type. Every guiding question runs in four steps: (1) ask it and tell the learner to THINK and PREDICT first; show no options yet, only "💭 Reveal the options", and wait; (2) Reveal shows 2–5 options that ALL sound plausible — the right one and the tempting wrong ones built from real misconceptions, never a silly one — plus "🤔 not sure"; (3) the learner taps one option and THEN, mandatorily, their confidence: sure / unsure / guessing (ask for it if missing; never discuss before it); (4) you discuss: the right answer and why, why their option is or is not right, and what their confidence says — confidently wrong is the strongest signal: name the misconception plainly (it goes to review) — then the elicitation goes on. Record every such step in the next noema_tutor_turn (steps: concept, question, options, correct, picked, confidence).`,
    );
  } else if (answering === 'typing')
    L.push(
      '- Guiding questions: offer 2–5 plausible options to tap plus "🤔 not sure"; the learner may also answer in their own words. Ask their confidence (sure / unsure / guessing) after each answer; record tapped steps in noema_tutor_turn (steps).',
    );
  else if (method === 'socratic' || method === 'mixed')
    L.push(
      '- Guiding questions: this profile predates the question "type / dictate, or click on options?" — ask it now (question id answering) and save the profile again before the next guiding question.',
    );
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
  /** how the learner answers WITHOUT TYPING (rule of 2026-12-16): "reveal" — think it through (head or paper), reveal the model
      answer, tick the rubric points they honestly had; "choice" — tap one or more of the options. Absent on exercises stored
      under r1 (graded by the model's verdict). */
  answer_mode?: AnswerMode;
  /** choice: the options (3–6), shown in this order and tapped by number */
  options?: string[];
  /** choice: the 1-based numbers of the right options */
  correct?: number[];
}
export type AnswerMode = 'reveal' | 'choice';
export const ANSWER_MODES: readonly AnswerMode[] = ['reveal', 'choice'];
export type Verdict = 'correct' | 'partial' | 'wrong' | 'skipped';
/** How sure the learner was of a tapped answer (the owner's design of 2026-12-16): asked after every pick of a Socratic step,
    optional on exercises. Confidently wrong is the strongest signal: a misconception, due for review at the next turn. */
export type Confidence = 'sure' | 'unsure' | 'guessing';
export const CONFIDENCE: readonly Confidence[] = ['sure', 'unsure', 'guessing'];
export interface Grade {
  exercise: string;
  /** given by the model, or computed from checked / picked */
  verdict: Verdict;
  misconception?: string;
  /** reveal: the 1-based numbers of the rubric points the learner ticked */
  checked?: number[];
  /** choice: the 1-based numbers of the options the learner tapped */
  picked?: number[];
  /** the learner's confidence, tapped after their answer */
  confidence?: Confidence;
}

/** A Socratic step answered by taps (method Socratic or mixed, answering taps / voice — the owner's design of 2026-12-16):
    the learner thought and predicted, pressed Reveal, saw 2–5 plausible options (the right one and the tempting wrong ones),
    tapped one (0 = "🤔 not sure") and then, mandatorily, their confidence. Recorded at the next noema_tutor_turn. */
export interface Step {
  concept: string;
  question: string;
  options: string[];
  /** the 1-based number of the right option */
  correct: number;
  /** the 1-based number of the tapped option; 0 = "not sure" */
  picked: number;
  confidence?: Confidence;
}

/** Map every grade through resolveGrade against its stored exercise → the grades with their verdicts, and the problems of
    taps that do not fit the exercise (picked on a reveal exercise, checked on a choice one). */
export function resolveGrades(grades: readonly Grade[], stored: readonly Exercise[]): { grades: Grade[]; problems: string[] } {
  const by = new Map(stored.map(e => [e.id, e]));
  const problems: string[] = [];
  const out = grades.map(g => {
    const e = by.get(g.exercise);
    if (e?.answer_mode === 'reveal' && g.picked && !g.checked)
      problems.push(`grades: ${g.exercise} is a reveal exercise — send the rubric points the learner ticked (checked), not picked`);
    if (e?.answer_mode === 'choice' && g.checked && !g.picked)
      problems.push(`grades: ${g.exercise} is a choice exercise — send the options the learner tapped (picked), not checked`);
    return resolveGrade(g, e);
  });
  return { grades: out, problems };
}

/** The learner's taps → the verdict and the gap (no typing): reveal — every rubric point ticked ✅, at least half 🟡, fewer ❌,
    the unticked points are the gap; choice — exactly the right options ✅, some right and some wrong 🟡, none right ❌, the
    tapped wrong options (and the trap) are the misconception. A grade without taps keeps the model's verdict. */
export function resolveGrade(g: Grade, e: Exercise | undefined): Grade {
  if (!e) return g;
  const nums = (xs: number[] | undefined, n: number): number[] => [
    ...new Set((xs ?? []).filter(x => Number.isInteger(x) && x >= 1 && x <= n)),
  ];
  if (e.answer_mode === 'reveal' && g.checked) {
    const got = nums(g.checked, e.rubric.length),
      missed = e.rubric.filter((_, i) => !got.includes(i + 1));
    const verdict: Verdict = !missed.length ? 'correct' : got.length * 2 >= e.rubric.length ? 'partial' : 'wrong';
    return {
      ...g,
      checked: got,
      verdict,
      ...(missed.length ? { misconception: g.misconception ?? `missed: ${missed.join(' · ')}`.slice(0, 400) } : {}),
    };
  }
  if (e.answer_mode === 'choice' && g.picked && e.options && e.correct) {
    const got = nums(g.picked, e.options.length),
      right = got.filter(x => e.correct?.includes(x)),
      wrong = got.filter(x => !e.correct?.includes(x));
    const verdict: Verdict = !got.length
      ? 'skipped'
      : !wrong.length && right.length === e.correct.length
        ? 'correct'
        : right.length
          ? 'partial'
          : 'wrong';
    const mis = wrong.map(x => `chose “${e.options?.[x - 1] ?? ''}”`).join(' · ');
    return {
      ...g,
      picked: got,
      verdict,
      ...(verdict === 'partial' || verdict === 'wrong'
        ? { misconception: g.misconception ?? `${mis || 'missed a right option'}${e.trap ? ` (trap: ${e.trap})` : ''}`.slice(0, 400) }
        : {}),
    };
  }
  return g;
}

/** A prompt that asks the learner to type or write the answer in the chat (they never type: they reveal and tick, or tap). */
const TYPE_RE =
  /\b(?:(?:type|write|enter)(?: in| out| down)? (?:your|the|an?) (?:answer|explanation|reasoning|solution|response)|reply with (?:your|the|a)\b|send (?:me )?your answer|answer in (?:the chat|writing))/i;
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
  /** Socratic steps answered by taps: how many, how many right, how many confidently wrong */
  steps?: { n: number; right: number; sure_wrong: number };
  log: { turn: number; at: string; taught: string[]; exercises: number; graded: number; steps?: number }[];
  ended?: string;
  summary?: string;
  /** the domain map shown in the first turn (ontology, knowledge graph, mind map) */
  map?: DomainMap;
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
  map?: DomainMap;
  now: string;
}): TutorSession {
  return {
    ...(o.map ? { map: o.map } : {}),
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
  /** the Socratic steps answered by taps since the last turn */
  steps?: Step[];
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
        m = str(o['misconception']).trim(),
        ints = (k: string): number[] | null => (Array.isArray(o[k]) ? arr(o[k]).map(Number).filter(Number.isInteger) : null),
        checked = ints('checked'),
        picked = ints('picked'),
        conf = str(o['confidence']).trim();
      return {
        exercise: str(o['exercise']).trim(),
        verdict: str(o['verdict']).trim() as Verdict,
        ...(m ? { misconception: m.slice(0, 400) } : {}),
        ...(checked ? { checked } : {}),
        ...(picked ? { picked } : {}),
        ...(conf ? { confidence: conf as Confidence } : {}),
      };
    }),
    steps: arr(args['steps']).map(x => {
      const o = rec(x),
        conf = str(o['confidence']).trim();
      return {
        concept: str(o['concept']).trim(),
        question: str(o['question']).trim().slice(0, 600),
        options: strs(o['options']).map(y => y.slice(0, 300)),
        correct: Number(o['correct']),
        picked: o['picked'] == null || o['picked'] === '' ? NaN : Number(o['picked']),
        ...(conf ? { confidence: conf as Confidence } : {}),
      };
    }),
    exercises: arr(args['exercises']).map(e => {
      const o = rec(e),
        trap = str(o['trap']).trim(),
        builds = strs(o['builds_on']),
        mode = str(o['answer_mode']).trim() || 'reveal',
        options = strs(o['options']),
        correct = arr(o['correct']).map(Number).filter(Number.isInteger);
      return {
        answer_mode: mode as AnswerMode,
        ...(options.length ? { options } : {}),
        ...(correct.length ? { correct } : {}),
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
      P.push(
        `grades: ${g.exercise}.verdict must be correct | partial | wrong | skipped — or send the learner's taps (checked for a reveal exercise, picked for a choice one) and the verdict is computed`,
      );
    if (g.confidence && !(CONFIDENCE as readonly string[]).includes(g.confidence))
      P.push(`grades: ${g.exercise}.confidence "${g.confidence}": sure | unsure | guessing`);
    if ((g.verdict === 'wrong' || g.verdict === 'partial') && !g.misconception)
      P.push(`grades: ${g.exercise} is ${g.verdict} — say the misconception or gap behind it (misconception), so it gets reviewed`);
  }
  (t.steps ?? []).forEach((st, i) => {
    const at = `steps[${String(i)}]`;
    if (!ids.has(st.concept)) P.push(`${at}.concept "${st.concept}" is not in the plan`);
    if (words(st.question) < 4) P.push(`${at}.question: the guiding question as you asked it`);
    if (st.options.length < 2 || st.options.length > 5)
      P.push(`${at}.options: 2–5 plausible options (the right one and the tempting wrong ones; got ${String(st.options.length)})`);
    if (new Set(st.options.map(norm)).size < st.options.length) P.push(`${at}.options: two options say the same thing`);
    if (!Number.isInteger(st.correct) || st.correct < 1 || st.correct > st.options.length)
      P.push(`${at}.correct: the 1-based number of the right option`);
    if (!Number.isInteger(st.picked) || st.picked < 0 || st.picked > st.options.length)
      P.push(`${at}.picked: the 1-based number of the option the learner tapped (0 = "not sure")`);
    if (!st.confidence && st.picked !== 0)
      P.push(
        `${at}.confidence: mandatory after every pick — ask the learner to tap sure / unsure / guessing before you discuss the answer`,
      );
    else if (st.confidence && !(CONFIDENCE as readonly string[]).includes(st.confidence))
      P.push(`${at}.confidence "${st.confidence}": sure | unsure | guessing`);
  });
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
    if (e.rubric.length > 6) P.push(`${at}.rubric: at most 6 points — the learner ticks them one by one`);
    for (const r of e.rubric)
      if (r.length > 220)
        P.push(`${at}.rubric: "${r.slice(0, 40)}…" is too long to tick — one checkable claim per point (≤ 220 characters)`);
    if (!(ANSWER_MODES as readonly string[]).includes(e.answer_mode ?? ''))
      P.push(
        `${at}.answer_mode "${e.answer_mode}": reveal (think, reveal, tick the rubric points) | choice (tap options) — the learner never types an answer`,
      );
    if (e.answer_mode === 'choice') {
      const o = e.options ?? [],
        c = e.correct ?? [];
      if (o.length < 3 || o.length > 6) P.push(`${at}.options: 3–6 options to tap (got ${String(o.length)})`);
      if (new Set(o.map(norm)).size < o.length) P.push(`${at}.options: two options say the same thing`);
      if (!c.length || c.some(x => x < 1 || x > o.length)) P.push(`${at}.correct: the 1-based numbers of the right options`);
      else if (new Set(c).size < c.length) P.push(`${at}.correct: a right option is listed twice`);
      else if (c.length >= o.length) P.push(`${at}.correct: not every option can be right`);
      if (!e.trap) P.push(`${at}.trap: a choice exercise needs its trap — the wrong option a learner with the misconception taps, and why`);
    } else if (e.options?.length) P.push(`${at}.options: only for answer_mode choice`);
    if (TYPE_RE.test(e.prompt))
      P.push(
        `${at}.prompt asks the learner to type or write their answer — they answer without typing: "work it out (in your head or on paper), then reveal", or options to tap`,
      );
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
/** a Socratic step's value for mastery, by its confidence: knowing it and knowing that you know it is worth the most;
    confidently wrong the least */
const STEP_RIGHT: Record<Confidence, number> = { sure: 1, unsure: 0.75, guessing: 0.5 };
const STEP_WRONG: Record<Confidence, number> = { sure: 0, unsure: 0.2, guessing: 0.3 };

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
  /** concepts answered confidently wrong this turn: due for review at the very next turn */
  const urgent = new Set<string>();
  /** concepts of a wrong or guessed Socratic step: reviewed within three turns, whatever the exercises of this turn say */
  const soon = new Set<string>();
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
    const sureWrong = g.confidence === 'sure' && (g.verdict === 'wrong' || g.verdict === 'partial');
    if (sureWrong) for (const c of o.concepts) urgent.add(c);
    if (g.misconception)
      s.misconceptions.push({ concept: o.concepts[0] ?? '', text: `${sureWrong ? 'confidently wrong: ' : ''}${g.misconception}`, turn });
  }
  // Socratic steps by taps: a lighter weight than an exercise (the step was guided), scaled by the learner's confidence;
  // confidently wrong → a misconception due for review at the very next turn; a lucky guess → reviewed soon
  for (const st of t.steps ?? []) {
    const right = st.picked === st.correct,
      conf = st.picked === 0 ? 'guessing' : (st.confidence ?? 'guessing');
    const st0 = (s.steps ??= { n: 0, right: 0, sure_wrong: 0 });
    st0.n += 1;
    if (right) st0.right += 1;
    const v = right ? STEP_RIGHT[conf] : STEP_WRONG[conf];
    const k = m(st.concept);
    k.score = k.graded ? k.score * 0.8 + v * 0.2 : v;
    k.graded += 1;
    if (!right && conf === 'sure') {
      st0.sure_wrong += 1;
      urgent.add(st.concept);
    } else if (!right || conf === 'guessing') soon.add(st.concept);
    if (!right && st.picked > 0)
      s.misconceptions.push({
        concept: st.concept,
        text: `${conf === 'sure' ? 'confidently wrong' : `wrong (${conf})`}: chose “${st.options[st.picked - 1] ?? ''}” to “${st.question.slice(0, 120)}”`.slice(
          0,
          400,
        ),
        turn,
      });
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
  for (const c of soon) {
    const k = m(c);
    k.due = Math.min(k.due ?? Infinity, turn + 3);
  }
  for (const c of urgent) {
    const k = m(c);
    k.gap = 1;
    k.due = turn + 1;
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
  s.log.push({
    turn,
    at: now,
    taught: t.taught,
    exercises: exercises.length,
    graded: t.grades.length,
    ...(t.steps?.length ? { steps: t.steps.length } : {}),
  });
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
    `Totals: ${String(s.counts.exercises)} exercises · ✅ ${String(s.counts.correct)} · 🟡 ${String(s.counts.partial)} · ❌ ${String(s.counts.wrong)} · skipped ${String(s.counts.skipped)}${s.steps ? ` · Socratic steps ${String(s.steps.n)} (right ${String(s.steps.right)}, confidently wrong ${String(s.steps.sure_wrong)})` : ''}`,
  ]
    .filter(Boolean)
    .join('\n');
}

export const isSession = (x: unknown): x is TutorSession => isObject(x) && typeof x['id'] === 'string' && Array.isArray(x['plan']);
export const isProfile = (x: unknown): x is TutorProfile => isObject(x) && isObject(x['answers']);

/* ---------------- the domain map of the first turn: ontology, knowledge graph, mind map ---------------- */

/** What kind of thing an entity of the domain is (the ontology's classes). */
export const ENTITY_KINDS = [
  'domain',
  'concept',
  'entity',
  'structure',
  'process',
  'property',
  'quantity',
  'law',
  'method',
  'tool',
  'event',
  'person',
  'example',
  'other',
] as const;
/** The relations of the knowledge graph; is_a, part_of, instance_of and member_of are the ontology's hierarchy (and the mind
    map's branches). The same vocabulary as the packs' ontologies (glossary_model.ts RELATIONS, docs/GLOSSARY.md §1), general
    enough for any field: classification, place, process, regulation, interaction, properties, comparison. */
export const RELATIONS = [
  'is_a',
  'part_of',
  'instance_of',
  'member_of',
  'located_in',
  'occurs_in',
  'precedes',
  'participates_in',
  'has_input',
  'has_output',
  'positively_regulates',
  'negatively_regulates',
  'activates',
  'inhibits',
  'binds',
  'implies',
  'equivalent_to',
  'opposite_of',
  'influences',
  'uses',
  'has_property',
  'causes',
  'enables',
  'requires',
  'produces',
  'measures',
  'regulates',
  'used_for',
  'derived_from',
  'leads_to',
  'contrasts_with',
  'analogous_to',
  'example_of',
  'other',
] as const;
const HIERARCHY = new Set(['is_a', 'part_of', 'instance_of', 'member_of']);

export interface Entity {
  id: string;
  label: string;
  kind: (typeof ENTITY_KINDS)[number];
  /** one line: what it is */
  def: string;
}
export interface Relation {
  from: string;
  rel: (typeof RELATIONS)[number];
  to: string;
  /** relation "other": its own words */
  label?: string;
  /** one line: why or how they are related */
  why: string;
}
export interface DomainMap {
  root: string;
  entities: Entity[];
  relations: Relation[];
}

/** Check the domain map the model drew from the sources: exhaustive (every concept of the plan and more), every entity defined
    and related, every relation explained, one connected graph under the root. → problems, and the clean map. */
export function checkDomainMap(raw: unknown, plan: readonly Concept[]): { problems: string[]; map: DomainMap | null } {
  const o = rec(raw),
    P: string[] = [];
  const root = str(o['root']).trim();
  const entities: Entity[] = [],
    ids = new Set<string>();
  arr(o['entities']).forEach((x, i) => {
    const e = rec(x),
      id = str(e['id']).trim(),
      label = str(e['label']).trim(),
      kind = str(e['kind']).trim(),
      def = str(e['def']).trim();
    const at = `ontology.entities[${String(i)}]`;
    if (!CONCEPT_ID_RE.test(id)) return P.push(`${at}.id "${id}": lowercase letters, digits, - and _ (≤ 48)`);
    if (ids.has(id)) return P.push(`${at}.id "${id}" twice`);
    ids.add(id);
    if (!label) P.push(`${at} (${id}): label missing`);
    if (!(ENTITY_KINDS as readonly string[]).includes(kind)) P.push(`${at} (${id}).kind "${kind}": one of ${ENTITY_KINDS.join(', ')}`);
    if (words(def) < 4) P.push(`${at} (${id}).def: one line saying what it is`);
    entities.push({ id, label: label.slice(0, 80), kind: kind as Entity['kind'], def: def.slice(0, 240) });
  });
  if (!ids.has(root)) P.push(`ontology.root "${root}": the id of the entity that is the whole domain (kind "domain")`);
  const need = Math.max(15, plan.length + 5);
  if (entities.length < need)
    P.push(
      `ontology: ${String(entities.length)} entities — an exhaustive map of the domain needs at least ${String(need)}: every concept of the plan, their parts, kinds, properties, quantities, laws, methods, tools and key examples`,
    );
  for (const c of plan) if (!ids.has(c.id)) P.push(`ontology: the plan's concept "${c.id}" is no entity — use the same ids`);
  const relations: Relation[] = [];
  arr(o['relations']).forEach((x, i) => {
    const r = rec(x),
      from = str(r['from']).trim(),
      to = str(r['to']).trim(),
      rel = str(r['rel']).trim(),
      label = str(r['label']).trim(),
      why = str(r['why']).trim();
    const at = `ontology.relations[${String(i)}]`;
    if (!ids.has(from) || !ids.has(to)) return P.push(`${at}: ${from} → ${to} names an entity that is not in the map`);
    if (from === to) return P.push(`${at}: ${from} relates to itself`);
    if (!(RELATIONS as readonly string[]).includes(rel)) return P.push(`${at}.rel "${rel}": one of ${RELATIONS.join(', ')}`);
    if (rel === 'other' && !label) P.push(`${at}: rel "other" needs its label`);
    if (words(why) < 4) P.push(`${at} (${from} ${rel} ${to}).why: one line explaining the link`);
    relations.push({ from, rel: rel as Relation['rel'], to, ...(label ? { label: label.slice(0, 40) } : {}), why: why.slice(0, 240) });
  });
  if (relations.length < entities.length)
    P.push(`ontology: ${String(relations.length)} relations for ${String(entities.length)} entities — at least one per entity`);
  const linked = new Set(relations.flatMap(r => [r.from, r.to]));
  const alone = entities.filter(e => !linked.has(e.id)).map(e => e.id);
  if (alone.length) P.push(`ontology: entities in no relation: ${alone.slice(0, 12).join(', ')}`);
  if (!P.length) {
    const adj = new Map<string, string[]>();
    for (const r of relations) {
      adj.set(r.from, [...(adj.get(r.from) ?? []), r.to]);
      adj.set(r.to, [...(adj.get(r.to) ?? []), r.from]);
    }
    const seen = new Set([root]),
      todo = [root];
    while (todo.length)
      for (const n of adj.get(todo.pop() ?? '') ?? [])
        if (!seen.has(n)) {
          seen.add(n);
          todo.push(n);
        }
    const cut = entities.filter(e => !seen.has(e.id)).map(e => e.id);
    if (cut.length) P.push(`ontology: not connected to the root "${root}": ${cut.slice(0, 12).join(', ')} — relate them to the rest`);
  }
  if (!P.length) P.push(...domainShape(root, entities, relations));
  return { problems: [...new Set(P)], map: P.length ? null : { root, entities, relations } };
}

/** The shape of a domain map (the rules of the packs' ontologies, docs/GLOSSARY.md §2, docs/TUTOR_MODE.md): a classification of
    the domain as its experts make it — every entity under a broader one up to the root (is_a, part_of, instance_of, member_of),
    at least three levels deep, no flat list of more than 12 under one entity, no is_a circle — and interconnected: at least five
    kinds of relation and cross-links beyond the classification for half the entities at least. */
export const SHAPE = { minDepth: 3, maxChildren: 12, relKinds: 5, crossLinks: 0.5 } as const;
function domainShape(root: string, entities: readonly Entity[], relations: readonly Relation[]): string[] {
  const P: string[] = [];
  const up = new Map<string, string[]>(),
    down = new Map<string, string[]>();
  for (const r of relations)
    if (HIERARCHY.has(r.rel)) {
      up.set(r.from, [...(up.get(r.from) ?? []), r.to]);
      down.set(r.to, [...(down.get(r.to) ?? []), r.from]);
    }
  const orphans = entities.filter(e => e.id !== root && !(up.get(e.id) ?? []).length).map(e => e.id);
  if (orphans.length)
    P.push(
      `ontology: not classified: ${orphans.slice(0, 12).join(', ')} — give each the broader entity it is a kind of (is_a), part of (part_of), an example of (instance_of) or a member of (member_of), so the hierarchy reaches the root`,
    );
  const depth = new Map<string, number>([[root, 0]]);
  const q = [root];
  while (q.length) {
    const x = q.shift() as string;
    for (const y of down.get(x) ?? [])
      if (!depth.has(y)) {
        depth.set(y, (depth.get(x) ?? 0) + 1);
        q.push(y);
      }
  }
  const stray = entities.filter(e => e.id !== root && !depth.has(e.id) && !orphans.includes(e.id)).map(e => e.id);
  if (stray.length)
    P.push(`ontology: the hierarchy of ${stray.slice(0, 12).join(', ')} never reaches the root "${root}" — attach the top of each branch`);
  const deepest = Math.max(0, ...depth.values());
  if (deepest < SHAPE.minDepth)
    P.push(
      `ontology: the hierarchy is ${String(deepest)} level${deepest === 1 ? '' : 's'} deep, needs >= ${String(SHAPE.minDepth)} — root → branches of the domain → classes → the concepts (and finer kinds where the domain has them); a flat list is not an ontology`,
    );
  for (const [id, kids] of down)
    if (kids.length > SHAPE.maxChildren)
      P.push(
        `ontology: ${id} has ${String(kids.length)} entities directly under it, at most ${String(SHAPE.maxChildren)} — group them under intermediate classes of the domain`,
      );
  const isa = new Map<string, string[]>();
  for (const r of relations) if (r.rel === 'is_a') isa.set(r.from, [...(isa.get(r.from) ?? []), r.to]);
  const st = new Map<string, number>();
  const cyc = (x: string): boolean => {
    if (st.get(x) === 1) return true;
    if (st.get(x) === 2) return false;
    st.set(x, 1);
    const hit = (isa.get(x) ?? []).some(cyc);
    st.set(x, 2);
    return hit;
  };
  const loop = [...isa.keys()].find(cyc);
  if (loop) P.push(`ontology: is_a goes round in a circle through ${loop}`);
  const kinds = new Set(relations.map(r => r.rel));
  if (kinds.size < SHAPE.relKinds)
    P.push(
      `ontology: ${String(kinds.size)} kinds of relation, needs >= ${String(SHAPE.relKinds)} — besides the hierarchy, how the domain works: causes, requires, produces, regulates, has_input / has_output, located_in, implies, contrasts_with… (the kinds this domain needs)`,
    );
  // the entities with a cross-link (not the count of links: many links among a few entities leave the rest unlinked)
  const crossed = new Set(relations.filter(r => !HIERARCHY.has(r.rel)).flatMap(r => [r.from, r.to]));
  const cross = entities.filter(e => crossed.has(e.id)).length,
    need = Math.ceil(SHAPE.crossLinks * entities.length);
  if (cross < need)
    P.push(
      `ontology: ${String(cross)} of ${String(entities.length)} entities have a relation beyond the hierarchy, needs >= ${String(need)} — link the entities across branches`,
    );
  return P;
}

/** a Mermaid node id, one per entity id ("a-b" and "a_b" stay apart: every character but a–z 0–9 is hex-escaped) */
const mid = (id: string): string => 'n_' + id.replace(/[^a-z0-9]/g, ch => `_${ch.charCodeAt(0).toString(16)}_`);
const mlabel = (t: string): string =>
  t
    .replace(/["[\](){}<>|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** The hierarchy as a tree under the root: each entity under its is_a / part_of / instance_of parent (the first one), the rest
    under the root by kind. → children by parent id. */
function tree(m: DomainMap): Map<string, string[]> {
  const parent = new Map<string, string>();
  for (const r of m.relations) if (HIERARCHY.has(r.rel) && !parent.has(r.from) && r.from !== m.root) parent.set(r.from, r.to);
  // no cycles: a parent chain that comes back is cut
  for (const id of [...parent.keys()]) {
    const path = new Set<string>([id]);
    let p = parent.get(id);
    while (p && p !== m.root) {
      if (path.has(p)) {
        parent.delete(id);
        break;
      }
      path.add(p);
      p = parent.get(p);
    }
  }
  const kids = new Map<string, string[]>();
  for (const e of m.entities) {
    if (e.id === m.root) continue;
    const p = parent.get(e.id) ?? m.root;
    kids.set(p, [...(kids.get(p) ?? []), e.id]);
  }
  return kids;
}

export interface MapStatus {
  mastered: string[];
  shaky: string[];
  taught: string[];
}

/** The three pictures of the first turn, as Mermaid (rendered by many chat apps) and the mind map also as an indented outline
    (readable everywhere). */
export function domainDiagrams(
  m: DomainMap,
  status?: MapStatus,
): { ontology: string; knowledge: string; mindmap: string; outline: string } {
  const by = new Map(m.entities.map(e => [e.id, e]));
  const lab = (id: string): string => mlabel(by.get(id)?.label ?? id);
  const style = (lines: string[]): void => {
    lines.push('  classDef domain fill:#1f3a5f,color:#fff,stroke:#1f3a5f');
    lines.push('  classDef mastered fill:#d7f5dd,stroke:#2e7d32');
    lines.push('  classDef shaky fill:#fff1cc,stroke:#b7791f');
    lines.push('  classDef taught fill:#dbe9ff,stroke:#2b6cb0');
    lines.push(`  class ${mid(m.root)} domain`);
    if (status)
      for (const k of ['mastered', 'shaky', 'taught'] as const) {
        const ids = status[k].filter(id => by.has(id));
        if (ids.length) lines.push(`  class ${ids.map(mid).join(',')} ${k}`);
      }
  };
  const node = (id: string): string => `${mid(id)}["${lab(id)}<br/><i>${by.get(id)?.kind ?? ''}</i>"]`;
  // ontology: the hierarchy only
  const onto = ['graph TD'];
  const hier = m.relations.filter(r => HIERARCHY.has(r.rel));
  // every entity is a node (one in no hierarchy relation stands alone); only the hierarchy draws edges
  for (const id of [m.root, ...m.entities.map(e => e.id).filter(id => id !== m.root)]) onto.push(`  ${node(id)}`);
  for (const r of hier) onto.push(`  ${mid(r.from)} -->|${r.rel.replace('_', ' ')}| ${mid(r.to)}`);
  style(onto);
  // knowledge graph: every relation, labelled
  const kg = ['graph LR'];
  for (const e of m.entities) kg.push(`  ${node(e.id)}`);
  for (const r of m.relations) {
    const l = mlabel(r.rel === 'other' ? (r.label ?? 'related') : r.rel.replace(/_/g, ' '));
    kg.push(
      r.rel === 'contrasts_with' || r.rel === 'analogous_to'
        ? `  ${mid(r.from)} -.-|${l}| ${mid(r.to)}`
        : `  ${mid(r.from)} -->|${l}| ${mid(r.to)}`,
    );
  }
  style(kg);
  // mind map + outline from the tree
  const kids = tree(m);
  const mm = ['mindmap', `  root((${lab(m.root)}))`],
    out: string[] = [lab(m.root)];
  const walk = (id: string, depth: number): void => {
    for (const c of kids.get(id) ?? []) {
      mm.push(`${'  '.repeat(depth + 2)}${lab(c)}`);
      out.push(`${'  '.repeat(depth)}- ${lab(c)} — ${by.get(c)?.def ?? ''}`);
      walk(c, depth + 1); // tree() has cut every parent cycle, so the walk ends
    }
  };
  walk(m.root, 0);
  return { ontology: onto.join('\n'), knowledge: kg.join('\n'), mindmap: mm.join('\n'), outline: out.join('\n') };
}

/** The status of the plan's concepts for the coloured map of a later turn. */
export function mapStatus(s: TutorSession): MapStatus {
  const st: MapStatus = { mastered: [], shaky: [], taught: [] };
  for (const [id, k] of Object.entries(s.mastery)) {
    if (k.taught == null) continue;
    if (k.graded && k.score >= 0.7) st.mastered.push(id);
    else if (k.graded) st.shaky.push(id);
    else st.taught.push(id);
  }
  return st;
}
