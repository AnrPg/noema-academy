/* noema_tutor_turn — THE gate of tutor mode: every teaching reply's grades and new exercises, checked before the reply is sent */
import { argStr, fail, text, type Tool } from '../tool.ts';
import { jitter, parseJson } from '../util.ts';
import { appendLearnerEvents, tutorGradeEvents } from '../services/learning.ts';
import {
  ANSWER_MODES,
  CONFIDENCE,
  DIFFICULTY,
  KINDS,
  applyTurn,
  checkTurn,
  directive,
  isSession,
  readTurn,
  resolveGrades,
} from '../services/tutor.ts';
import { exercisesKey, findSession, getExercises, sessionKey, turnHash, type StoredSession } from '../services/tutorstore.ts';

export const tool: Tool = {
  after:
    'Fix what it lists and call again; show the learner only an accepted set (with the ids it returns, never the solutions). Returns the next directive: stay or move on, the reviews due, the recap.',
  definition: {
    name: 'noema_tutor_turn',
    description:
      "TUTOR MODE — call it for EVERY teaching reply, BEFORE you send it: the grades of the learner's answers since your last reply, the Socratic steps they answered by taps, and the reply's NEW exercises (at least the learner's number, ≥ 3). The learner NEVER types an answer: a reveal exercise is thought through, revealed and graded from the rubric points they ticked (checked); a choice exercise from the options they tapped (picked) — the verdict is then computed. Refused unless the exercises are hard (hard | very_hard | challenge, one at least very_hard), of mixed kinds, never recall, self-contained, each with its hidden step-by-step model solution and rubric, about concepts of the plan, at least one building on an earlier concept, and one on any review owed; no prompt asks to type; a choice exercise has 3–6 distinct options, its correct numbers and its trap; every wrong or partial grade given without taps names its misconception; every Socratic step has 2–5 options, the pick and the learner's confidence (confidently wrong is due for review at the next turn).",
    inputSchema: {
      type: 'object',
      properties: {
        session_id: { type: 'string', description: 'default: the newest session' },
        taught: { type: 'array', items: { type: 'string' }, description: 'concept ids this reply teaches' },
        focus: { type: 'string', description: 'the concept the session is on after this reply (default: the last taught)' },
        grades: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              exercise: { type: 'string', description: 'its id, e.g. e3.2' },
              verdict: {
                type: 'string',
                enum: ['correct', 'partial', 'wrong', 'skipped'],
                description: 'omit it when you send the taps (checked / picked): it is computed from them',
              },
              checked: {
                type: 'array',
                items: { type: 'integer' },
                description: 'reveal exercise: the 1-based numbers of the rubric points the learner ticked (e.g. "e3.1 ✓1 ✓3" → [1, 3])',
              },
              picked: {
                type: 'array',
                items: { type: 'integer' },
                description: 'choice exercise: the 1-based numbers of the options the learner tapped (e.g. "e3.2 → B" → [2])',
              },
              confidence: { type: 'string', enum: [...CONFIDENCE], description: 'the confidence the learner tapped, if asked' },
              misconception: {
                type: 'string',
                description: 'for partial / wrong: the gap or wrong idea behind the answer (computed from the taps when omitted)',
              },
            },
          },
        },
        steps: {
          type: 'array',
          description:
            'the Socratic steps the learner answered by taps since your last turn (think → Reveal → 2–5 plausible options → pick → confidence)',
          items: {
            type: 'object',
            properties: {
              concept: { type: 'string', description: 'the concept of the plan the step elicits' },
              question: { type: 'string', description: 'the guiding question as you asked it' },
              options: { type: 'array', items: { type: 'string' }, description: '2–5 options that all sound plausible, as shown' },
              correct: { type: 'integer', description: 'the 1-based number of the right option' },
              picked: { type: 'integer', description: 'the 1-based number of the option the learner tapped; 0 = "not sure"' },
              confidence: { type: 'string', enum: [...CONFIDENCE], description: 'mandatory after a pick' },
            },
          },
        },
        exercises: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              concepts: { type: 'array', items: { type: 'string' } },
              kind: { type: 'string', enum: Object.keys(KINDS) },
              difficulty: { type: 'string', enum: [...DIFFICULTY] },
              answer_mode: {
                type: 'string',
                enum: [...ANSWER_MODES],
                description:
                  'how the learner answers WITHOUT TYPING: reveal (think it through, reveal the model answer, tick the rubric points they had) | choice (tap options)',
              },
              options: { type: 'array', items: { type: 'string' }, description: 'choice: 3–6 options, tapped by number' },
              correct: { type: 'array', items: { type: 'integer' }, description: 'choice: the 1-based numbers of the right options' },
              prompt: { type: 'string', description: 'self-contained, every datum written out; never asks to type' },
              solution: { type: 'string', description: 'the complete model solution, step by step (hidden)' },
              rubric: {
                type: 'array',
                items: { type: 'string' },
                description: '2–6 points a full answer must contain, each one checkable claim (≤ 220 characters): the learner ticks them',
              },
              trap: { type: 'string', description: 'the tempting wrong answer and why it tempts' },
              builds_on: { type: 'array', items: { type: 'string' }, description: 'earlier concepts it also needs' },
            },
          },
        },
      },
      required: ['exercises'],
    },
    annotations: { readOnlyHint: false },
  },
  async handler(args, ctx) {
    const s0 = await findSession(ctx.kv, argStr(args, 'session_id'));
    if (!s0) return fail('no tutor session: start one with noema_tutor_session action start (after the questionnaire)');
    if (s0.ended) return fail(`session ${s0.id} has ended — resume it (noema_tutor_session action resume) or start a new one`);
    const raw = readTurn(args);
    const hash = await turnHash({ id: s0.id, ...raw });
    // the taps → verdicts: each graded exercise's stored rubric / options (ids e<turn>.<n>)
    const turns = raw.grades.map(g => Number(/^e(\d+)\./.exec(g.exercise)?.[1] ?? 0)).filter(Boolean);
    const stored = turns.length ? await getExercises(ctx.kv, s0.id, turns) : [];
    const { grades, problems: tapProblems } = resolveGrades(raw.grades, stored);
    const input = { ...raw, grades };
    const now = new Date().toISOString();
    for (let i = 0; i < 5; i++) {
      const row = await ctx.kv.row(sessionKey(s0.id));
      const cur = row ? parseJson(row.value) : null;
      if (!row || !isSession(cur)) return fail(`tutor session ${s0.id} is gone`);
      const s = cur as StoredSession;
      if (s.lastTurn?.hash === hash)
        return text(`${s.lastTurn.reply}\n\n(This turn was already saved by an earlier call: nothing was written again.)`);
      const checked = checkTurn(s, input),
        problems = [...tapProblems, ...checked.problems],
        notes = checked.notes;
      if (problems.length)
        return fail(
          `Turn refused — do NOT send this reply yet. Fix these and call noema_tutor_turn again:\n- ${problems.join('\n- ')}${notes.length ? `\n\nAlso worth fixing:\n- ${notes.join('\n- ')}` : ''}`,
        );
      const { session, exercises, expired } = applyTurn(s, input, now);
      const d = directive(session);
      const reply = [
        `✅ Turn ${String(session.turn)} accepted. Number the exercises in your reply with these ids (never show their solutions):`,
        ...exercises.map(
          e => `- ${e.id} · ${e.kind} · ${e.difficulty.replace('_', ' ')} — ${e.prompt.slice(0, 70)}${e.prompt.length > 70 ? '…' : ''}`,
        ),
        expired.length ? `\nClosed as skipped (unanswered for too long; their concepts are queued for review): ${expired.join(', ')}` : '',
        notes.length ? `\nNext time:\n- ${notes.join('\n- ')}` : '',
        '',
        '## Directive for the NEXT reply',
        d.text || '➡ Go on with the plan.',
      ]
        .filter(x => x !== '')
        .join('\n');
      const next: StoredSession = { ...session, owed: d.owed, lastTurn: { hash, reply } };
      await ctx.kv.put(exercisesKey(s.id, session.turn), exercises);
      if (await ctx.kv.swap(sessionKey(s.id), row.updated_at, JSON.stringify(next))) {
        // the grades also go to the learner's own learning log (tutor.exercise_graded), so the app's model sees the
        // tutor's exercises too; the log is a mirror of the session, so a failed write never refuses the turn
        await appendLearnerEvents(ctx.sb, tutorGradeEvents(ctx.uid, s.id, input.grades, Date.now())).catch(() => undefined);
        return text(reply);
      }
      await jitter(120, 300);
    }
    return fail('the session is being changed by another call right now — call again');
  },
};
