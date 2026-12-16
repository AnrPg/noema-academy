/* noema_tutor_profile — the answers of the opening questionnaire → the learner's profile and its rules */
import { fail, text, type Tool } from '../tool.ts';
import { isObject } from '../util.ts';
import { TUTOR_VERSION, checkAnswers, profileRules, type TutorProfile } from '../services/tutor.ts';
import { putProfile } from '../services/tutorstore.ts';
import { coreRules } from './tutor_common.ts';

export const tool: Tool = {
  definition: {
    name: 'noema_tutor_profile',
    description:
      "TUTOR MODE, step 1 — save the learner's answers to the opening questionnaire of noema_tutor_start (every mandatory question, each as the learner chose it: an option id, its letter, its label, or \"recommended\"). Refuses an incomplete set and names the questions still to ask. Returns the tutor's rules and this learner's rules: follow both in every reply of the chat.",
    inputSchema: {
      type: 'object',
      properties: {
        answers: {
          type: 'object',
          description:
            'question id → answer: language (text), goal, level, session, method, depth, path, examples, interests (text, optional), tone, exercises, styles (list, ≥ 2), feedback, scope, links, math',
        },
      },
      required: ['answers'],
    },
    annotations: { readOnlyHint: false, idempotentHint: true },
  },
  async handler(args, ctx) {
    if (!isObject(args['answers']))
      return fail("answers: an object of question id → the learner's answer (noema_tutor_start lists the questions)");
    const { problems, answers } = checkAnswers(args['answers']);
    if (problems.length)
      return fail(
        `The questionnaire is not complete — ask the learner these (and only these), then call again with ALL answers:\n- ${problems.join('\n- ')}`,
      );
    const profile: TutorProfile = { v: TUTOR_VERSION, saved: new Date().toISOString(), answers };
    await putProfile(ctx.kv, profile);
    return text(
      [
        '✅ Profile saved. Next: agree on the topic, read the sources for it, build the concept map and call noema_tutor_session action start.',
        '',
        "# THIS LEARNER'S RULES (from their answers — they win where they differ from the defaults below, never against the seven rules)",
        profileRules(profile),
        '',
        coreRules(ctx),
      ].join('\n'),
    );
  },
};
