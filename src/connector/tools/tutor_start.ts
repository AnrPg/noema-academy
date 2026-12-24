/* noema_tutor_start — tutor mode, step 0: access, the mandatory questionnaire (with last time's answers), past sessions, sources */
import { argStr, text, type Tool } from '../tool.ts';
import { QUESTIONS, TUTOR_VERSION, questionnaireText } from '../services/tutor.ts';
import { getProfile, listSessions } from '../services/tutorstore.ts';
import { tutorAccess } from '../services/tutorplan.ts';

export const tool: Tool = {
  definition: {
    name: 'noema_tutor_start',
    description:
      'TUTOR MODE, step 0 — call it first whenever the learner wants to learn, study, revise or understand something in this chat (a subject, a book, a course, their notes), even if they never say "tutor". Returns whether tutor access is open for this account, the MANDATORY opening questionnaire (language, goal, level, Socratic or direct, depth, depth-first or breadth-first, exercises, feedback, sources, links, formulas) with the answers the learner gave last time, their tutor sessions to resume, and their indexed sources. Ask every question before teaching, then noema_tutor_profile.',
    inputSchema: {
      type: 'object',
      properties: {
        topic: { type: 'string', description: 'what the learner wants to learn, in their words (optional)' },
      },
    },
    annotations: { readOnlyHint: true },
  },
  async handler(args, ctx) {
    const sessions = await listSessions(ctx.kv).catch(() => []);
    const access = await tutorAccess(ctx, sessions.length, true);
    if (!access.ok) return text(`⛔ Tutor mode is not open for this account. ${access.note}`);
    const profile = await getProfile(ctx.kv).catch(() => null);
    const sources = await ctx.rag.list({ ready: true, limit: 30 }).catch(() => []);
    const topic = argStr(args, 'topic');
    const saved = profile
      ? QUESTIONS.map(q => {
          const v = profile.answers[q.id];
          return `- ${q.id}: ${Array.isArray(v) ? v.join(', ') : (v ?? '—')}`;
        }).join('\n')
      : '';
    return text(
      [
        `noema-academy TUTOR MODE (${TUTOR_VERSION})${topic ? ` — topic: “${topic}”` : ''}${access.note ? `\n${access.note}` : ''}`,
        '',
        '## What to do now',
        profile
          ? 'This learner has answered the questionnaire before (below). Show those answers block by block and ask them to CONFIRM or CHANGE each block — a confirmation is an answer, silence is not. Then call noema_tutor_profile with the full set.'
          : 'Ask EVERY question below, in the learner\'s language, in four short messages (one per block). Number the questions, letter the options, keep each one-line hint, mark ⭐ recommended. Tell them they can answer compactly ("1 English, 2b, 3d …") and that "recommended" is a valid answer for a whole block. Do not teach before noema_tutor_profile accepts the answers.',
        'If they attached sources of more than ~20 pages, index them (noema_sources_indexed → noema_source_index) while you ask, so the whole session can search them.',
        '',
        '## The questionnaire (mandatory)',
        questionnaireText(),
        saved ? `\n## Last time's answers (saved ${profile?.saved.slice(0, 10) ?? ''})\n${saved}` : '',
        sessions.length
          ? `\n## Tutor sessions of this learner (resume one with noema_tutor_session action resume + session_id)\n${sessions
              .slice(0, 8)
              .map(s => `- ${s.id} · “${s.topic}” · turn ${String(s.turn)} · last ${s.updated.slice(0, 10)}${s.ended ? ' · ended' : ''}`)
              .join('\n')}`
          : '',
        sources.length
          ? `\n## Indexed sources this learner can use (ids for noema_source_search and for the session)\n${sources
              .map(
                s =>
                  `- ${s.id} · “${s.title}”${s.authors ? ` — ${s.authors}` : ''}${s.pages ? ` · ${String(s.pages)} p.` : ''} · ${s.language}`,
              )
              .join('\n')}`
          : '',
      ]
        .filter(x => x !== '')
        .join('\n'),
    );
  },
};
