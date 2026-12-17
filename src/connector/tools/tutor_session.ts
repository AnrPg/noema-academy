/* noema_tutor_session — a tutoring session: start (topic, sources, concept map), resume, list, the open exercises with their
   hidden solutions, plan_add, end */
import { argStr, fail, text, type Tool, type ToolContext } from '../tool.ts';
import { arr, str } from '../util.ts';
import { ENTITY_KINDS, RELATIONS } from '../services/tutor.ts';
import {
  checkAnswers,
  checkDomainMap,
  checkPlan,
  directive,
  domainDiagrams,
  mapStatus,
  newSession,
  profileRules,
  sessionSummary,
  type DomainMap,
  type MapStatus,
} from '../services/tutor.ts';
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

const ACTIONS = ['start', 'resume', 'list', 'exercises', 'maps', 'plan_add', 'end'] as const;

/** The first turn's pictures, ready to paste: Mermaid blocks (rendered by many chat apps) and the outline for apps that do not. */
function mapsText(m: DomainMap, status?: MapStatus): string {
  const d = domainDiagrams(m, status);
  const fence = (t: string): string => '```mermaid\n' + t + '\n```';
  return [
    '### 1 · Ontology — what kinds of things the domain has (is-a, part-of, instance-of)',
    fence(d.ontology),
    '### 2 · Knowledge graph — how they act on each other (every relation, labelled)',
    fence(d.knowledge),
    '### 3 · Mind map',
    fence(d.mindmap),
    '### Outline (the mind map as text, for apps that do not draw Mermaid)',
    d.outline,
    '### The relations, one line each (explain them under the knowledge graph)',
    m.relations.map(r => `- ${r.from} —${r.rel === 'other' ? (r.label ?? 'related') : r.rel}→ ${r.to}: ${r.why}`).join('\n'),
  ].join('\n\n');
}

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
      'TUTOR MODE — the session the server remembers across a long chat and across days. action "start": topic + plan (the teaching order: [{id, title, needs: [ids it rests on], tangent?}], bottom-up, 6–25 concepts) + ontology (the EXHAUSTIVE map of the domain from the sources AND your own research beyond them: {root, entities: [{id, label, kind, def}], relations: [{from, rel, to, label?, why}]} — every plan concept is an entity with the same id, plus their parts, kinds, properties, quantities, laws, methods, tools, examples; a real classification of the domain as its experts make it, in the style of the field\'s reference ontology or your own: every entity under a broader one up to the root (is_a, part_of, instance_of, member_of), >= 3 levels deep, <= 12 directly under one entity, >= 5 kinds of relation and cross-links beyond the hierarchy for at least half the entities) + sources (indexed source ids, optional) → the session id, the ontology graph, the knowledge graph and the mind map (Mermaid + outline) to show in the FIRST teaching reply with an introduction and a summary of what is to come, and the first directive (needs a saved profile: noema_tutor_profile). "maps": the three pictures again, the plan\'s concepts coloured by mastery. "resume" (session_id, or none for the newest): the tutor\'s rules, this learner\'s rules and the whole state — call it whenever the profile, the plan or the open exercises are no longer in front of you. "list": the learner\'s sessions. "exercises": the open exercises WITH their hidden model solutions, rubrics and traps (for grading; never show a solution before the learner tried). "plan_add": new concepts (a learner question, a tangent) before teaching them. "end": close with a summary.',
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
        ontology: {
          type: 'object',
          properties: {
            root: { type: 'string', description: 'the id of the entity that is the whole domain (kind "domain")' },
            entities: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  id: { type: 'string' },
                  label: { type: 'string' },
                  kind: { type: 'string', enum: [...ENTITY_KINDS] },
                  def: { type: 'string', description: 'one line: what it is' },
                },
              },
            },
            relations: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  from: { type: 'string' },
                  rel: { type: 'string', enum: [...RELATIONS] },
                  to: { type: 'string' },
                  label: { type: 'string', description: 'rel "other": its own words' },
                  why: { type: 'string', description: 'one line: why or how they are related' },
                },
              },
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
      const old = checkAnswers(profile.answers).problems;
      if (old.length)
        return fail(
          `The saved profile is from older rules and misses answers — ask the learner these questions, then save the profile again (noema_tutor_profile, ALL answers) and start:\n- ${old.join('\n- ')}`,
        );
      const sessions = await listSessions(ctx.kv);
      const access = await tutorAccess(ctx, sessions.length, true);
      if (!access.ok) return fail(access.note);
      const topic = argStr(args, 'topic').slice(0, 200);
      if (!topic) return fail('topic: what the learner wants to learn, in their words');
      const { problems, concepts } = checkPlan(args['plan']);
      if (!concepts.length && !problems.length)
        problems.push('plan: the concept map, bottom-up — [{id, title, needs: [ids]}], 6–25 concepts');
      if (problems.length) return fail(`The plan is refused:\n- ${problems.join('\n- ')}`);
      const dm = checkDomainMap(args['ontology'], concepts);
      if (!dm.map)
        return fail(`The ontology (the exhaustive map of the domain the first reply shows) is refused:\n- ${dm.problems.join('\n- ')}`);
      const { ids, missing } = await sourceIds(
        ctx,
        arr(args['sources'])
          .map(x => str(x).trim())
          .filter(Boolean),
      );
      if (missing.length)
        return fail(`sources: no indexed source ${missing.map(m => `"${m}"`).join(', ')} (noema_sources_indexed lists them)`);
      const s = newSession({ id: newSessionId(), topic, sources: ids, profile, plan: concepts, map: dm.map, now });
      const d = directive(s);
      await createSession(ctx.kv, { ...s, owed: d.owed });
      return text(
        [
          `✅ Session ${s.id} started: “${topic}”, ${String(concepts.length)} concepts.${access.note ? ` ${access.note}` : ''}`,
          "THE FIRST TEACHING REPLY shows, in this order: (1) a short introduction — what the domain is, why it matters, what the learner will be able to do at the end; (2) the ontology graph, then 3–6 lines explaining what kinds of things the domain has; (3) the knowledge graph, then how the things act on each other (the key relations, one line each); (4) the mind map (Mermaid, or the outline where the app does not draw Mermaid); (5) a summary of the path: the plan's concepts in teaching order, one line each, saying each will be explained in depth in the turns to come; (6) then the first concept and the exercises, as in every reply (noema_tutor_turn before you send).",
          '',
          '## Directive',
          d.text || '➡ Start with the first concept.',
          '',
          sessionSummary(s),
          '',
          '## The pictures for the first reply',
          mapsText(dm.map),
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
                `### ${e.id}${s.open.some(o => o.id === e.id) ? '' : ' (closed)'} · ${e.kind} · ${e.difficulty} · ${e.answer_mode ?? 'reveal'} · ${e.concepts.join(', ')}\n**Prompt:** ${e.prompt}${e.options ? `\n**Options:** ${e.options.map((o, i) => `\n${String(i + 1)}. ${o}${e.correct?.includes(i + 1) ? ' ✔' : ''}`).join('')}` : ''}\n**Model solution:** ${e.solution}\n**Rubric (numbered: the learner ticks these after Reveal):** ${e.rubric.map((r, i) => `\n${String(i + 1)}. ${r}`).join('')}${e.trap ? `\n**Trap:** ${e.trap}` : ''}`,
            )
            .join('\n\n'),
      );
    }
    if (action === 'maps') {
      if (!s.map) return fail(`session ${s.id} has no domain map (it was started before maps existed)`);
      return text(
        `The domain map of “${s.topic}”, the plan's concepts coloured: green mastered, amber shaky, blue taught.\n\n${mapsText(s.map, mapStatus(s))}`,
      );
    }
    if (action === 'plan_add') {
      const r = await changeSession(ctx.kv, s.id, cur => {
        const { problems, concepts } = checkPlan(args['plan'], cur.plan);
        if (!concepts.length && !problems.length) return 'plan: the new concepts [{id, title, needs, tangent?}]';
        if (problems.length) return `The new concepts are refused:\n- ${problems.join('\n- ')}`;
        // a new concept joins the domain map too: an entity, linked by "requires" to what it rests on (or to the root)
        const map = cur.map
          ? {
              ...cur.map,
              entities: [
                ...cur.map.entities,
                ...concepts
                  .filter(c => !cur.map?.entities.some(e => e.id === c.id))
                  .map(c => ({ id: c.id, label: c.title.slice(0, 80), kind: 'concept' as const, def: c.title })),
              ],
              relations: [
                ...cur.map.relations,
                ...concepts
                  .filter(c => !cur.map?.entities.some(e => e.id === c.id))
                  .flatMap(c =>
                    (c.needs.length ? c.needs : [cur.map?.root ?? '']).map(n => ({
                      from: c.id,
                      rel: c.needs.length ? ('requires' as const) : ('part_of' as const),
                      to: n,
                      why: c.needs.length ? `${c.title} builds on it` : `${c.title} belongs to the domain`,
                    })),
                  ),
              ],
            }
          : undefined;
        return { ...cur, plan: [...cur.plan, ...concepts], ...(map ? { map } : {}), updated: now };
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
