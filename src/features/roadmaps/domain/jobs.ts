/* noema-academy — curriculum work done OUTSIDE this app, by the learner's own Claude with their Claude plan (docs/CURRICULUM.md §7):
     • through the noema-academy connector in the Claude app / website (src/connector): Claude asks for the next task,
       answers it, and the answer reaches the app by itself;
     • by hand, without the connector: copy a task into any Claude chat, paste the answer back (map, plans), or give Claude
       a step's bundle and import the .noema.zip it makes (steps).
   The SAME code runs here and in the connector, so a task, the checks of its answer and the way the answer changes the
   curriculum are identical everywhere — exactly as when the app runs the agents with an API key.

   Work a curriculum can have:  map    the graph agents (1 · 1b · 2) — only for a curriculum made with “Claude app”
                                plan   chapter plans of steps (batches of 5) — curricula made with “Claude app”
                                step   a step to prepare as a subject — any curriculum, when the learner sends it here
   Answers never touch the curriculum record itself (the app may be changing it): the connector writes each one to
   KV a:curin:<cid>:<seq>; the app checks it again, applies it, saves the curriculum and deletes the entry
   (application/jobs.ts). Here: the agents' tasks (prompts, checks), the texts for Claude, and what an attached subject
   changes on its step. Pure: `now` is an argument. */
import {
  AUDIT_SYSTEM,
  EXPAND_SYSTEM,
  LANG,
  PLANNER_SYSTEM,
  S_AUDIT,
  S_DAG,
  S_EXPAND,
  S_PLAN,
  agentContext,
  auditBase,
  auditPrompt,
  dagPrompt,
  dagRequest,
  expandPrompt,
  materialText,
  nodeBrief,
  packageText,
  planPrompt,
  snapshot,
  validateAudit,
  validateDag,
  validateExpand,
  validatePlans,
  type AuditAnswer,
  type DagAnswer,
  type ExpandAnswer,
  type PlanAnswer,
} from './agents.ts';
import { languagesOf, type RoadmapLanguages } from './chapters.ts';
import { packId } from './graph.ts';
import { stampAfter } from './i18n.ts';
import { levelBrief } from './levels.ts';
import type { Roadmap, Step, StepPack } from './model.ts';
import { planOf } from './plans.ts';
import {
  downloadsOf,
  findStep,
  GRAPH,
  planBatch,
  planTaskId,
  planTaskSteps,
  stepRefusal,
  work,
  type Download,
  type GraphStage,
} from './work.ts';
import { asText, textsOr, type Translate } from './texts.ts';

/* i18n-ignore-start — the tasks, their errors and the checks are for Claude (the connector, a copied task): English */
const TITLES: Readonly<Record<GraphStage, string>> = {
  dag: 'Agent 1 — the Roadmap: every prerequisite, the goal, its applications',
  audit: 'Agent 1b — are the prerequisites complete?',
  expand: 'Agent 2 — the whole goal, in depth',
};
export interface GraphTask {
  kind: GraphStage;
  id: GraphStage;
  title: string;
  system: string;
  prompt: string;
  schema: unknown;
}
export interface PlanTask {
  kind: 'plan';
  id: string;
  ids: string[];
  title: string;
  system: string;
  prompt: string;
  schema: unknown;
  downloads: Download[];
  level?: string;
}
export interface StepTask {
  kind: 'step';
  id: string;
  nid: string;
  packId: string;
  title: string;
  stepTitle: string;
  language: string | undefined;
  brief: string;
  downloads: Download[];
  planned: boolean;
  level?: string;
}
/** A task for the learner's Claude. */
export type Task = GraphTask | PlanTask | StepTask;
/** A map or plan task: its answer is checked and applied. */
export type AnswerTask = GraphTask | PlanTask;

const wishes = (c: Roadmap, ids: readonly string[]): string => {
  const w = ids.filter(i => c.nodes[i]?.planWish).map(i => `- ${i} (“${c.nodes[i]?.title ?? ''}”): ${c.nodes[i]?.planWish ?? ''}`);
  return w.length ? `\n\nThe learner's own wishes for these steps (follow them):\n${w.join('\n')}` : '';
};
/** 🪜 The level a task targets (noema_curriculum_task level): what it is, its steps, what difficulty means there. */
const levelPart = (c: Roadmap, level: string): string => (level ? '\n\n' + levelBrief(c, level) : '');
const goalOf = (c: Roadmap): Step | undefined => (typeof c['goalId'] === 'string' ? c.nodes[c['goalId']] : undefined);
export function spec(c: Roadmap, kind: GraphStage): GraphTask;
export function spec(c: Roadmap, kind: 'plan', ids: readonly string[], o?: { level?: string }): PlanTask;
export function spec(
  c: Roadmap,
  kind: GraphStage | 'plan',
  ids: readonly string[] = [],
  { level = '' }: { level?: string } = {},
): AnswerTask {
  const x = agentContext(c);
  if (kind === 'dag') return { kind, id: 'dag', title: TITLES.dag, system: dagPrompt(x), prompt: dagRequest(c.goal ?? ''), schema: S_DAG };
  if (kind === 'audit')
    return {
      kind,
      id: 'audit',
      title: TITLES.audit,
      system: AUDIT_SYSTEM,
      prompt: auditPrompt(x, snapshot(c, { withSummaries: true })),
      schema: S_AUDIT,
    };
  if (kind === 'expand') {
    const g = goalOf(c);
    return {
      kind,
      id: 'expand',
      title: TITLES.expand,
      system: EXPAND_SYSTEM,
      prompt: expandPrompt(x, snapshot(c), { id: g?.id ?? '', title: g?.title ?? '' }),
      schema: S_EXPAND,
    };
  }
  return {
    kind,
    id: planTaskId(c, ids),
    ids: [...ids],
    title: `Agent 3 — the chapters of ${ids.length} step${ids.length > 1 ? 's' : ''}: ${ids.map(i => c.nodes[i]?.title ?? '').join(' · ')}`,
    system: PLANNER_SYSTEM,
    prompt:
      planPrompt(x, snapshot(c, { withSummaries: true }), ids) +
      materialText(c, ids) +
      packageText(c, ids) +
      wishes(c, ids) +
      levelPart(c, level),
    schema: S_PLAN,
    downloads: downloadsOf(c, ids),
    ...(level ? { level } : {}),
  };
}
/** One step to prepare: the brief, the subject id and the learner's files (each file once, even when several page ranges use it). */
export function stepSpec(c: Roadmap, nid: string, { level = '' }: { level?: string } = {}): StepTask | null {
  const n = c.nodes[nid];
  if (!n) return null;
  const lv = level || (n.level !== undefined ? (typeof n.level === 'string' ? n.level : n.level.from) : '');
  return {
    kind: 'step',
    id: 'step:' + nid,
    nid,
    packId: packId(c, nid),
    title: `Prepare the step “${n.title}”`,
    stepTitle: n.title,
    language: c.language,
    brief: nodeBrief(c, nid) + levelPart(c, lv),
    downloads: downloadsOf(c, [nid]),
    planned: !!n.chapters?.length,
    ...(lv ? { level: lv } : {}),
  };
}
export interface NextOptions {
  want?: string;
  step?: string;
  force?: boolean;
  level?: string;
}
/** The next task. want: 'any' | 'map' | 'plan' | 'step'; step: a step id or title (prepares that one); level: only the steps at that level. */
export function next(
  c: Roadmap,
  { want = 'any', step = '', force = false, level = '' }: NextOptions = {},
): Task | { error: string } | null {
  if (step) {
    const nid = findStep(c, step);
    if (!nid) return { error: `No step “${step}” in “${c.title ?? ''}”.` };
    const why = stepRefusal(c, nid, { force });
    if (why === 'plan') return spec(c, 'plan', [nid], { level });
    return why ? { error: why } : stepSpec(c, nid, { level });
  }
  const w = work(c, { level });
  if (w.graph && /any|map/.test(want)) return spec(c, w.graph);
  if (w.toPlan.length && /any|plan/.test(want)) return spec(c, 'plan', planBatch(c, w.toPlan), { level });
  const s0 = w.steps[0];
  if (s0 !== undefined && /any|step/.test(want)) return stepSpec(c, s0, { level });
  return null;
}
const isGraph = (id: unknown): id is GraphStage => (GRAPH as readonly unknown[]).includes(id);
/** A submitted answer → its task, if that task is still open (else null: done already, or the curriculum changed). */
export function byId(c: Roadmap, id: unknown): AnswerTask | null {
  const w = work(c);
  if (isGraph(id)) return w.graph === id ? spec(c, id) : null;
  const ids = planTaskSteps(c, asText(id));
  return ids ? spec(c, 'plan', ids) : null;
}
/** Problems of an answer (JSON Schema + the same semantic checks as the in-app agents) → [] when it is good.
    schemaCheck: the JSON Schema checker (src/features/ai/domain/json-check.ts). */
export function checkAnswer(c: Roadmap, t: AnswerTask, data: unknown, schemaCheck: (schema: unknown, data: unknown) => string[]): string[] {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return ['the answer must be ONE JSON object (not a list, not text)'];
  const e = schemaCheck(t.schema, data);
  if (e.length) return e;
  if (t.kind === 'plan') return validatePlans(data as PlanAnswer, t.ids, c);
  if (t.kind === 'dag') return validateDag(data as DagAnswer, agentContext(c));
  if (t.kind === 'audit') return validateAudit(data as AuditAnswer, auditBase(c));
  return validateExpand(data as ExpandAnswer, c);
}
/* i18n-ignore-end */
/** The task's name for the learner (the app's “Next task”), in their language. */
export function taskLabel(c: Roadmap, t: AnswerTask, t0?: Translate): string {
  const rt = textsOr(t0);
  if (t.kind === 'plan') return rt('roadmap.jobs.task.plan', { n: t.ids.length, list: t.ids.map(i => c.nodes[i]?.title).join(' · ') });
  return rt(t.kind === 'dag' ? 'roadmap.jobs.task.dag' : t.kind === 'audit' ? 'roadmap.jobs.task.audit' : 'roadmap.jobs.task.expand');
}

/** 📦 What an attached subject changes on its step (the same in the app, in the connector's view and in Edit.assign's effect
    on the plan): the step is taught by it, and re-planned from its outline. e: { packId, title, description, outline, at } */
export interface AttachEntry {
  packId?: unknown;
  title?: unknown;
  description?: unknown;
  outline?: unknown;
  at?: unknown;
  from?: unknown;
  sections?: unknown;
  exercises?: unknown;
  chapters?: unknown;
}
export function attachTo(c: Roadmap, n: Step, e: AttachEntry, now: number): void {
  const at = typeof e.at === 'string' && e.at ? e.at : new Date(now).toISOString();
  const s = (v: unknown, d: string): string => (typeof v === 'string' && v ? v : d);
  const pack: StepPack = {
    id: String(e.packId),
    status: 'ready',
    assigned: { from: s(e.from, 'claude'), at },
    title: s(e.title, String(e.packId)),
    description: s(e.description, ''),
    outline: Array.isArray(e.outline) ? (e.outline as unknown[]) : e.outline || [],
    ...(e.sections
      ? { sections: e.sections as string[], exercises: (e.exercises as number | undefined) || 0, chapters: e.chapters || 0 }
      : {}),
  };
  n.pack = pack;
  n['assignedAt'] = at;
  if (c.shared && !c.shared.ended && !n['groupPlan']) n['groupPlan'] = planOf(n);
  if (n.chapters?.length || c.stage === 'done') {
    n.replan = true;
    n.replanAt = stampAfter(now, n.plannedAt, n.replanAt);
    n['planFrom'] = 'pack';
  }
  Reflect.deleteProperty(n, 'reviewed');
  if (c.stage === 'done') c.stage = 'plan';
}

/* ---------- texts (the same words in the connector, the copied task and the step bundle) ---------- */
/* i18n-ignore-start — what Claude reads: the tasks, a step's brief, the message the learner pastes into a Claude chat */
const LANGN = (c: Roadmap): string => LANG[c.language ?? ''] ?? c.language ?? '';
/** A map / plan task as text. mode 'connector' (answer with noema_curriculum_submit) or 'paste' (answer with the JSON only). */
export function taskText(
  c: Roadmap,
  t: AnswerTask,
  mode = 'connector',
  { fileLines = [] }: { fileLines?: readonly string[] } = {},
): string {
  const how =
    mode === 'connector'
      ? `## How to answer\nThink it through first (search the web when it helps). Then call **noema_curriculum_submit** with curriculum_id "${c.id}", task_id "${t.id}" and result_json = ONE JSON object that matches the JSON Schema below (no prose, no code fence). The tool checks it exactly like noema-academy does: if it lists problems, fix ALL of them and submit the corrected object again. When it is accepted, call noema_curriculum_task for the next task.`
      : `## How to answer\nThink it through first (search the web when it helps). Then answer with exactly ONE JSON object that matches the JSON Schema below — only the JSON, nothing before or after it. The learner pastes it into noema-academy, which checks it; if noema-academy lists problems, fix all of them and send the whole corrected object again.`;
  const files =
    t.kind === 'plan' && t.downloads.length
      ? `\n\n## Read the learner's files before planning\nSome of these steps come with the learner's own files — ALL of them are listed above, with the pages that belong to each step. The outline and first lines above are only a summary: download EVERY file below and READ every page of each step before planning it. Anchor the step's chapters to those pages: together they cover everything in them, in their order, down to the details (nothing skipped), and every chapter's "material" names its file + pages — the check rejects a plan that leaves pages out. ${mode === 'connector' ? 'Get the files into your sandbox (code execution) and extract the text of those pages (pdftotext -f A -l B, or the noema-pack-builder pdf_text.py); do not paste the files into your answer:' : 'The learner attaches these files to this chat:'}\n${(mode === 'connector' ? fileLines : t.downloads.map(d => `- ${d.name}${d.pages ? ` (${d.pages} pages)` : ''}`)).join('\n')}`
      : '';
  return `# noema-academy curriculum task — ${t.title}\nCurriculum: “${c.title || c.goal || ''}” (${c.id}) · write in ${LANGN(c)} · task ${t.id}\n\n## Your role and rules\n${t.system}\n\n## The task\n${t.prompt}${files}${chatText(c, t.kind === 'plan' ? t.ids : [])}\n\n${how}\n\n## JSON Schema of the answer\n${JSON.stringify(t.schema)}`;
}
/** Steps made by the learner's Claude from files in its own chat (noema_create_roadmap): those files, per step. */
export function chatText(c: Roadmap, ids: readonly string[]): string {
  const RAG = /^rag:[0-9a-f-]{36}/i,
    isRag = (f: string): boolean => RAG.test(f.trim());
  const steps = ids.map(id => c.nodes[id]).filter((n): n is Step => !!n);
  // 📚 steps cited from the index of sources (docs/CORPUS_ROADMAP.md §6): read from the index, never asked of the learner
  const idx = steps.filter(n => (n.chatFiles ?? []).some(isRag));
  const ragPart = idx.length
    ? `\n\n## Indexed sources — THE sources of these steps (read them from the index of sources)\nThese steps cite sources of the learner's index of sources ("rag:<source id> pp. a–b"); nobody attaches them. Read their pages with noema_source_read (source, page) inside a reading job — noema_source_job mode range with those pages, and subject_id the step's subject id when you build its pack — record every chunk in noema_source_ledger and close it; search them with noema_source_search. In a chapter plan, each chapter's "material" cites them the same way ("rag:<source id> pp. 12–30"): together the chapters cover every page the step cites.\n${idx.map(n => `- “${n.title}”: ${(n.chatFiles ?? []).filter(isRag).join('; ')}`).join('\n')}`
    : '';
  const rows = steps
    .filter(n => n.chatFiles?.some(f => !isRag(f)))
    .map(n => ({ ...n, chatFiles: (n.chatFiles ?? []).filter(f => !isRag(f)) }));
  const where = (n: Step): string => {
    const p = n.addedIn ? (c.parts ?? []).find(x => x.id === n.addedIn) : undefined;
    return p ? `the Claude chat where the part “${p.title}” was added` : 'the Claude chat where this Roadmap was made';
  };
  const chats = [...new Set(rows.map(where))];
  const one = chats.length === 1 ? (chats[0] ?? '') : '';
  return rows.length
    ? `\n\n## The learner's files — in ${chats.length === 1 ? one : 'the Claude chats named below'}\nThe learner gave these files to Claude when ${chats.length === 1 && !/part/.test(one) ? 'the Roadmap was made from them' : 'these steps were made from them'}; they are THE sources of these steps: read every page that belongs to a step and anchor its chapters to them. If this chat does not have them, ask the learner to attach them.\n${rows.map(n => `- “${n.title}”${chats.length > 1 ? ` (${where(n).replace(/^the Claude chat /, 'in the chat ')})` : ''}: ${n.chatFiles.join('; ')}`).join('\n')}${ragPart}`
    : ragPart;
}
/** The locales a pack must have for a language and a Roadmap's scope (the content checks' requiredLocales). */
export type LocalesOf = (
  language: string,
  scope: RoadmapLanguages | null,
) => { translations: string[]; bridges: string[]; bridgePairs: { source: string; native: string }[] } | null;
/** 🌐 The languages of a Roadmap's packs (docs/CURRICULUM.md §10b): set on the Roadmap (c.languages), else the pack rules' default. */
const scopeOf = (c: Roadmap, locales: LocalesOf | undefined): { sc: RoadmapLanguages; r: ReturnType<LocalesOf> } | null => {
  const sc = languagesOf(c);
  if (!sc) return null;
  try {
    return { sc, r: locales?.(c.language || 'en', sc) ?? null };
  } catch {
    return { sc, r: null }; // the checks are not loaded: the Roadmap's own words below
  }
};
const langWhich = (c: Roadmap, L?: LocalesOf): string => {
  const x = scopeOf(c, L);
  return x
    ? `only the languages of this Roadmap: ${x.sc.translations.join(', ') || 'none'}`
    : 'English, Greek, Russian, German, French minus its own language';
};
const langPairs = (c: Roadmap, L?: LocalesOf): string => {
  const x = scopeOf(c, L);
  return x?.r
    ? `of this Roadmap's pairs only (${x.r.bridgePairs.map(p => p.source + '>' + p.native).join(', ') || 'none'})`
    : x
      ? `of this Roadmap's pairs only (${(x.sc.bridges ?? []).join(', ') || 'every pair among its languages'})`
      : "for every pair, from the pack's language and from each translation";
};
const langTask = (c: Roadmap, L?: LocalesOf): string => {
  const x = scopeOf(c, L);
  return x
    ? `This Roadmap names its languages: put "authoring": { "languages": ${JSON.stringify({ translations: x.sc.translations, ...(x.sc.bridges ? { bridges: x.sc.bridges } : {}) })} } into subject.json (beside "rules"), so the pipeline checks only those. `
    : '';
};
/** A step to prepare as text. fileLines: how to get each file into the sandbox (signed links, or “attached to this chat”).
    locales: the content checks' requiredLocales (null when they are not in this runtime). */
export function stepText(
  c: Roadmap,
  t: StepTask,
  { mode = 'connector', fileLines = [] }: { mode?: string; fileLines?: readonly string[] } = {},
  locales?: LocalesOf,
): string {
  const files = t.downloads.length;
  const req = (): ReturnType<LocalesOf> => (locales ? locales(c.language || 'en', languagesOf(c)) : null);
  return [
    `# noema-academy — prepare ONE step of the curriculum “${c.title || c.goal || ''}” as a subject pack`,
    `Step: “${t.stepTitle}” (${t.nid}) · subject_id: ${t.packId} (use exactly this id: pack.subject.id = "${t.packId}") · language: ${LANGN(c)} (${c.language ?? ''})`,
    !files && c.nodes[t.nid]?.chatFiles?.length
      ? chatText(c, [t.nid]).replace(/^\n/, '')
      : files
        ? `\n## The learner's files — THE sources of this step\n${fileLines.join('\n')}\nRead every page of them that belongs to this step and build the pack FROM them: each planned chapter teaches and tests everything its pages contain (its "From the material" pages) — every topic, definition, mechanism, example, figure, table and detail, nothing skipped — and cites those pages. Do NOT research the theory on the web (web search only for pictures). Where a planned chapter is not covered by the files, write it briefly from reliable knowledge and say so in the coverage notes. Package the files (SKILL.md §3b) with the source ids of the plan below (m1, m2…); when only some pages belong to this step, split those pages out (split_pdf.py --ranges, keeps firstPage) and package the part instead of the whole file.`
        : `\n## Sources\nThere are no files for this step: research it yourself — official, authoritative sources first (official documentation and standards, university course pages, open textbooks such as OpenStax and LibreTexts, review articles, reference works; Wikipedia only as a pointer to better sources). Read what you cite. Record every source in sources.json (title, url, retrieved date) and map each chapter to its main source.`,
    `\n## The plan (follow it exactly: one pack chapter per planned chapter, same order and titles; do not re-teach what the learner already mastered)\n${t.brief}`,
    `\n## How to build and save it\n1. ${langTask(c, locales)}Use the noema-pack-builder skill if you have it; otherwise ${mode === 'connector' ? 'call noema_get_toolkit and noema_authoring_guide' : 'follow the noema-academy authoring guide you were given'}. Start with: python3 scripts/start_subject.py work ${t.packId} "${t.stepTitle.replace(/"/g, "'")}" --lang ${c.language ?? ''}, then python3 scripts/pipeline.py start 2 work/${t.packId} and, after each step, pipeline.py next / pipeline.py check work/${t.packId} <step> (without the skill: noema_pipeline gives the same steps)\n2. Pictures only where they have real teaching value (from the files, from the web, drawn diagrams / function graphs) — none is better than a decorative one; each picture gets ≥ 3 exercises, and a chapter with pictures has every picture exercise type ≥ 3 times. In every chapter: every exercise type and focus tag that fits the chapter (declared in its map) ≥ 3 times; counts are a guide, never a target (tools/CONTENT_SPEC.md). FIRST RULE, before every other one (Q0, gradual introduction): nothing is used before it is taught — no term, quantity, unit, symbol or acronym appears in a section, an exercise (question, options, explanation, answer unit), a card or a playbook before the section that introduces it, and no concept before the ones it is built on (never ampere-hours before current, never amperes before saying what current is); one focus per page: each section teaches one idea (section.focus) with at most 3 new concepts; depth: >= 400 words of teaching text per section in short blocks (definition in bold, mechanism, real sizes, a worked example, what it is confused with, a think-first reveal); the knowledge map lists the concept ladder first (map.concepts: terms, units, symbols, in = its section, def, needs; map.known: what it uses from earlier chapters, earlier Roadmap steps @id or everyday life) and the checker refuses any text that uses a concept too early. Quality rules Q1–Q8 (CONTENT_SPEC.md): before each chapter write its exhaustive knowledge map (map/chNN.json: every point not taught earlier on the map, learnables, the types and paradigms that fit, every question the files ask); every exercise is self-contained (never \"Q2\", \"page 5\" or \"the source\" — write the item out, origin only in \"cite\"); every exercise of the sources is in, written out in full (a source's own solution is taken as correct, answerFrom \"source\", but explained more deeply in your own words; one the source does not solve is solved twice and checked, answerFrom \"claude\"; never drop one to meet a quota: add exercises on top, or lightly adjust some source exercises into the needed type, focus or difficulty, keeping their substance, answer and cite); the theory of every chapter has all three kinds of table (table blocks with kind \"compare\" = a comparative matrix, \"summary\" = categorises or sums up the concepts, \"breakdown\" = related concepts across columns of different parameters); exercises test the idea, never the specifics of a lesson's example: an exercise never points at \"the example above\" and, when it uses an example, writes it out in full (data, code, table: it is also shown alone in drills and the Mistakes gym) and asks a question that needs thinking about it (only an interesting case in itself may be tested as such); every figure and diagram is explained in detail right after it (what it shows, how to read it, what it teaches); img_sequence (tap the parts in order) rarely on a graph diagram whose arrows already show the order (say why in map.sequenceWhy); every picture exercise decided by its picture (Q5d: each answer with its cue in cues, every picture its layout, every graph its axes; never names dragged onto boxes placed to fit, never numbered steps whose flow is not drawn; the picture quotas met with new pictures or variants, derivedFrom, never with weak exercises; each solved from scripts/visual_render.js into review visual); difficulty ≈ 20/25/55 %, each label earned (the reasoning beyond the lesson text: beyond steps at difficulty 3, every exam exercise a real trap with its trap field), recall ≤ 25 %; then solve every exercise blind and write review/chNN.json. Then translate every chapter into ${(req()?.translations ?? ['en', 'el', 'ru', 'de', 'fr']).join(', ')} (translations/<locale>/chNN.json, same ids and answers) and make 文A bridges into ${(req()?.bridges ?? ['en', 'el', 'ru', 'ar', 'de', 'fr']).join(', ')}, everyday words included (bridge.py require). Validate with make_pack.py.\n` +
      (mode === 'connector'
        ? `3. Save it with noema_start_upload → curl → noema_finish_upload, subject_id "${t.packId}" (it asks for the source files you packaged; the learner's own files are recognised and not uploaded twice). The step then appears ready on the learner's map by itself. If the network blocks the upload (curl refused, 403, timeout), do not stop: python3 scripts/pipeline.py defer work/${t.packId} upload --note "why" and go on with 4 and 5 (translations and bridges are made here and never need the upload); at the end of the run retry every waiting upload together — pack, source files, translations, bridges (python3 scripts/pipeline.py pending work) — and if they still fail give the learner each <id>.noema.zip and the bridge files, and say what is waiting.\n4. With the pack's translations (${langWhich(c, locales)} — every chapter and the subject's name, subject.i18n), translate this step on the Roadmap into the same languages: everything its panel shows — title, summary, learning goals, domains, and every chapter's title, teaching goals and coverage — with noema_save_roadmap_translation; then the 文A bridges ${langPairs(c, locales)} (bridge.py --from <locale>, noema_save_bridge with source) (noema_finish_upload and noema_save_translation list the exact texts still untranslated).\n5. Then call noema_curriculum_task for the next step, if the learner asked for more than one — also when this step's upload is waiting.`
        : `3. Give the learner the package ${t.packId}.noema.zip to download. In noema-academy they open this step on the map and press “📥 Import its package”.`),
    `Do not ask questions unless something essential is missing — choose sensible defaults.`,
  ].join('\n');
}
/** The language the learner reads Claude's messages in (src/features/ai/domain/reply-language.ts), when it is not English: the curriculum keeps its own. */
export type ReplyLang = { code: string; name: string; address?: string } | null | undefined;
const talkIn = (c: Roadmap, r: ReplyLang): string =>
  !r || /^en\b/.test(r.code)
    ? ''
    : ` Write your messages to me in ${r.name}${r.address ? ` (${r.address})` : ''}; the curriculum itself stays in ${LANGN(c)}.`;
/** The message the learner pastes into a Claude chat (the connector does the rest). count: how many steps to prepare. */
export function message(c: Roadmap, { count = 1 }: { count?: number } = {}, reply?: ReplyLang): string {
  const w = work(c);
  const parts: string[] = [];
  if (w.graph) parts.push('build its map');
  if (w.graph || w.toPlan.length) parts.push('plan the chapters of its steps');
  if (w.steps.length)
    parts.push(
      `prepare ${Math.min(count, w.steps.length) > 1 ? `the next ${Math.min(count, w.steps.length)} queued steps, one after the other` : 'the next queued step'}`,
    );
  return `Use the noema-academy connector to work on my noema-academy curriculum “${c.title || c.goal || ''}” (id ${c.id}): ${parts.join(', then ') || 'see what is left to do'}.\nCall noema_curriculum_task with curriculum_id "${c.id}" and follow what it returns; after each accepted answer or saved step call it again — ${count > 1 ? `stop after ${count} prepared steps or` : 'stop after one prepared step or'} when it says there is nothing left. Do not ask me questions — choose sensible defaults.${talkIn(c, reply)}`;
}
/** 🌱 The message for a Claude chat that adds a new part to this Roadmap from new material (the map's ⋮ → Add a part with Claude). */
export function growMessage(c: Roadmap, reply?: ReplyLang): string {
  return `Use the noema-academy connector to add a new part to my noema-academy Roadmap “${c.title || c.goal || ''}” (id ${c.id}) from the material I attach to this chat (or describe here).\nCall noema_pipeline with action detect and facts.grow = true, and follow its steps: read the map with noema_roadmap_map, read every file, then add the new steps with noema_extend_roadmap — each joined to the steps already on the map by their "@id" — and plan and prepare the new steps with noema_curriculum_task. Do not add again what the map already teaches. Do not ask me questions — choose sensible defaults.${talkIn(c, reply)}`;
}
/* i18n-ignore-end */
