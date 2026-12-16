/* noema_tutor_session — a tutoring session: start (topic, sources, concept map), resume, list, the open exercises with their
   hidden solutions, plan_add, end */
import { argStr, fail, text, type Tool, type ToolContext } from '../tool.ts';
import { arr, str } from '../util.ts';
import { checkPlan, directive, newSession, profileRules, sessionSummary } from '../services/tutor.ts';
import {
  changeSession,
  createSession,
  findSession,
  getExercises,
  getProfile,
  listSessions,
  newSessionId,
  type StoredSession,
} from '../services/tutorstore.ts';
import { tutorAccess } from '../services/tutorplan.ts';
import { coreRules } from './tutor_common.ts';

const ACTIONS = ['start', 'resume', 'list', 'exercises', 'plan_add', 'end'] as const;

async function sourceIds(ctx: ToolContext, refs: string[]): Promise<{ ids: string[]; missing: string[] }> {
  const ids: string[] = [],
    missing: string[] = [];
  for (const r of refs) {
    const s = (await ctx.rag.get(r).catch(() => null)) ?? (await ctx.rag.bySha(r).catch(() => null));
    if (s) ids.push(s.id);
    else missing.push(r);
  }
  return { ids, missing };
}

export const tool: Tool = {
  definition: {
    name: 'noema_tutor_session',
    description:
      'TUTOR MODE — the session the server remembers across a long chat and across days. action "start": topic + plan (the concept map: [{id, title, needs: [ids it rests on], tangent?}], bottom-up, 6–25 concepts) + sources (indexed source ids, optional) → the session id and the first directive (needs a saved profile: noema_tutor_profile). "resume" (session_id, or none for the newest): the tutor\'s rules, this learner\'s rules and the whole state — call it whenever the profile, the plan or the open exercises are no longer in front of you. "list": the learner\'s sessions. "exercises": the open exercises WITH their hidden model solutions, rubrics and traps (for grading; never show a solution before the learner tried). "plan_add": new concepts (a learner question, a tangent) before teaching them. "end": close with a summary.',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: [...ACTIONS] },
        session_id: { type: 'string' },
        topic: { type: 'string' },
        sources: { type: 'array', items: { type: 'string' }, description: 'ids or sha256 of indexed sources (noema_sources_indexed)' },
        plan: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              title: { type: 'string' },
              needs: { type: 'array', items: { type: 'string' } },
              tangent: { type: 'boolean' },
            },
          },
        },
        exercise_ids: { type: 'array', items: { type: 'string' }, description: 'exercises: only these (default: every open one)' },
        summary: { type: 'string', description: 'end: what the learner mastered, what to review' },
      },
      required: ['action'],
    },
    annotations: { readOnlyHint: false },
  },
  async handler(args, ctx) {
    const action = argStr(args, 'action');
    const id = argStr(args, 'session_id');
    const now = new Date().toISOString();
    if (action === 'list') {
      const all = await listSessions(ctx.kv);
      return text(
        all.length
          ? all
              .map(
                s =>
                  `- ${s.id} · “${s.topic}” · turn ${String(s.turn)} · ${String(s.plan.length)} concepts · last ${s.updated.slice(0, 16)}${s.ended ? ' · ended' : ''}`,
              )
              .join('\n')
          : 'No tutor session yet (action start).',
      );
    }
    if (action === 'start') {
      const profile = await getProfile(ctx.kv);
      if (!profile)
        return fail('no profile yet: ask the opening questionnaire (noema_tutor_start) and save it with noema_tutor_profile first');
      const sessions = await listSessions(ctx.kv);
      const access = await tutorAccess(ctx, sessions.length, true);
      if (!access.ok) return fail(access.note);
      const topic = argStr(args, 'topic').slice(0, 200);
      if (!topic) return fail('topic: what the learner wants to learn, in their words');
      const { problems, concepts } = checkPlan(args['plan']);
      if (!concepts.length && !problems.length)
        problems.push('plan: the concept map, bottom-up — [{id, title, needs: [ids]}], 6–25 concepts');
      if (problems.length) return fail(`The plan is refused:\n- ${problems.join('\n- ')}`);
      const { ids, missing } = await sourceIds(
        ctx,
        arr(args['sources'])
          .map(x => str(x).trim())
          .filter(Boolean),
      );
      if (missing.length)
        return fail(`sources: no indexed source ${missing.map(m => `"${m}"`).join(', ')} (noema_sources_indexed lists them)`);
      const s = newSession({ id: newSessionId(), topic, sources: ids, profile, plan: concepts, now });
      const d = directive(s);
      await createSession(ctx.kv, { ...s, owed: d.owed });
      return text(
        [
          `✅ Session ${s.id} started: “${topic}”, ${String(concepts.length)} concepts.${access.note ? ` ${access.note}` : ''}`,
          'Show the learner the plan in 5–10 lines (what they will be able to do at the end), then teach. Every teaching reply: grade → teach → exercises → noema_tutor_turn (before you send).',
          '',
          '## Directive',
          d.text || '➡ Start with the first concept.',
          '',
          sessionSummary(s),
        ].join('\n'),
      );
    }
    if (!(ACTIONS as readonly string[]).includes(action)) return fail(`action: one of ${ACTIONS.join(', ')}`);
    const s = await findSession(ctx.kv, id);
    if (!s) return fail(id ? `no tutor session "${id}" in this account (action list)` : 'no tutor session yet (action start)');
    if (action === 'resume') {
      const d = directive(s);
      return text(
        [
          `Resumed session ${s.id}. Open with a 3–5 line recap if the learner was away; then follow the directive.`,
          '',
          '## Directive',
          d.text,
          '',
          sessionSummary(s),
          '',
          "# THIS LEARNER'S RULES",
          profileRules(s.profile),
          '',
          coreRules(ctx),
        ].join('\n'),
      );
    }
    if (action === 'exercises') {
      const want = arr(args['exercise_ids'])
        .map(x => str(x).trim())
        .filter(Boolean);
      const open = s.open.filter(o => !want.length || want.includes(o.id));
      const turns = want.length ? want.map(w => Number(/^e(\d+)\./.exec(w)?.[1] ?? 0)).filter(Boolean) : open.map(o => o.turn);
      const ex = (await getExercises(ctx.kv, s.id, turns)).filter(e => (want.length ? want.includes(e.id) : open.some(o => o.id === e.id)));
      if (!ex.length)
        return text(want.length ? `None of ${want.join(', ')} was found in session ${s.id}.` : `No open exercise in session ${s.id}.`);
      return text(
        `HIDDEN — for grading only. Never paste a solution before the learner tried or asked for it.\n\n` +
          ex
            .map(
              e =>
                `### ${e.id}${s.open.some(o => o.id === e.id) ? '' : ' (closed)'} · ${e.kind} · ${e.difficulty} · ${e.concepts.join(', ')}\n**Prompt:** ${e.prompt}\n**Model solution:** ${e.solution}\n**Rubric:** ${e.rubric.map(r => `\n- ${r}`).join('')}${e.trap ? `\n**Trap:** ${e.trap}` : ''}`,
            )
            .join('\n\n'),
      );
    }
    if (action === 'plan_add') {
      const r = await changeSession(ctx.kv, s.id, cur => {
        const { problems, concepts } = checkPlan(args['plan'], cur.plan);
        if (!concepts.length && !problems.length) return 'plan: the new concepts [{id, title, needs, tangent?}]';
        if (problems.length) return `The new concepts are refused:\n- ${problems.join('\n- ')}`;
        return { ...cur, plan: [...cur.plan, ...concepts], updated: now };
      });
      if ('refused' in r) return fail(r.refused);
      return text(`✅ Added to the plan of ${s.id}.\n\n${sessionSummary(r.session)}`);
    }
    // end
    const summary = argStr(args, 'summary').slice(0, 3000);
    const r = await changeSession(ctx.kv, s.id, (cur): StoredSession => ({
      ...cur,
      ended: now,
      updated: now,
      ...(summary ? { summary } : {}),
    }));
    if ('refused' in r) return fail(r.refused);
    return text(
      `✅ Session ${s.id} ended (it can be resumed any time).\nTell the learner what they mastered (●), what is shaky (◐) and what to review first, and that saying "continue my tutor session" brings it back.\n\n${sessionSummary(r.session)}`,
    );
  },
};
