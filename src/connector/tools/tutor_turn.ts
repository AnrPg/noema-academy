/* noema_tutor_turn — THE gate of tutor mode: every teaching reply's grades and new exercises, checked before the reply is sent */
import { argStr, fail, text, type Tool } from '../tool.ts';
import { jitter, parseJson } from '../util.ts';
import { DIFFICULTY, KINDS, applyTurn, checkTurn, directive, isSession, readTurn } from '../services/tutor.ts';
import { exercisesKey, findSession, sessionKey, turnHash, type StoredSession } from '../services/tutorstore.ts';

export const tool: Tool = {
  definition: {
    name: 'noema_tutor_turn',
    description:
      "TUTOR MODE — call it for EVERY teaching reply, BEFORE you send it: the grades of the learner's answers since your last reply and the reply's NEW exercises (at least the learner's number, ≥ 3). Refused unless the exercises are hard (hard | very_hard | challenge, one at least very_hard), of mixed kinds, never recall, self-contained, each with its hidden step-by-step model solution and rubric, about concepts of the plan, at least one building on an earlier concept, and one on any review owed; every wrong or partial grade names its misconception. Fix what it lists and call again; show the learner only an accepted set (with the ids it returns, never the solutions). Returns the next directive: stay or move on, the reviews due, the recap.",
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
              verdict: { type: 'string', enum: ['correct', 'partial', 'wrong', 'skipped'] },
              misconception: { type: 'string', description: 'for partial / wrong: the gap or wrong idea behind the answer' },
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
              prompt: { type: 'string', description: 'self-contained, every datum written out' },
              solution: { type: 'string', description: 'the complete model solution, step by step (hidden)' },
              rubric: { type: 'array', items: { type: 'string' }, description: '2–5 points a full answer must contain' },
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
    const input = readTurn(args);
    const hash = await turnHash({ id: s0.id, ...input });
    const now = new Date().toISOString();
    for (let i = 0; i < 5; i++) {
      const row = await ctx.kv.row(sessionKey(s0.id));
      const cur = row ? parseJson(row.value) : null;
      if (!row || !isSession(cur)) return fail(`tutor session ${s0.id} is gone`);
      const s = cur as StoredSession;
      if (s.lastTurn?.hash === hash)
        return text(`${s.lastTurn.reply}\n\n(This turn was already saved by an earlier call: nothing was written again.)`);
      const { problems, notes } = checkTurn(s, input);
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
      if (await ctx.kv.swap(sessionKey(s.id), row.updated_at, JSON.stringify(next))) return text(reply);
      await jitter(120, 300);
    }
    return fail('the session is being changed by another call right now — call again');
  },
};
