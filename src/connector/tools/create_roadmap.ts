/* noema_create_roadmap — a new Roadmap from the material the learner gave Claude (saga "roadmap": one Roadmap per plan, however often it is sent) */
import { argOff, argStr, fail, text, type Tool } from '../tool.ts';
import { BUSY, REPLAYED } from '../services/packsave.ts';
import { roadmapTodoText } from '../services/roadmap.ts';
import { sagaKey } from '../services/sagas.ts';
import type { Curriculum } from '../engine/api.ts';
import { sha256Hex, str, type Json } from '../util.ts';
import { ladderLine, queueAll } from '../../features/roadmaps/domain/index.ts';
import type { Roadmap } from '../../features/roadmaps/domain/model.ts';
import { bulletList } from '../services/issues.ts';
import { corpusGate, indexedPlanFiles, listCorpora, loadCorpus, saveCorpus } from '../services/corpus.ts';
import { newRoadmapEntry, type Corpus } from '../../features/corpus/domain/index.ts';

/** 🪜 What plan_json says about levels (docs/CURRICULUM.md §11) — shared with noema_extend_roadmap. */
export const LEVELS_DOC =
  ' Levels (optional; propose them when the material has them — school grades, semesters, years of study, or a difficulty ladder): "levels" is a preset — "grade:5-9", "semester:6", "year:4", "difficulty" (introductory · intermediate · advanced) — or a list [{ "id": "s1", "names": { "<lang>": "…" } }, …] lowest first (kind "custom" unless named); each step may then carry "level": "<level id>" or { "from": "<id>", "to": "<id>" } (a step spanning levels). A prerequisite never sits at a higher level than the step that builds on it. The learner moves up a level by itself once every step up to it is mastered (with an optional level test).';

export const tool: Tool = {
  after: "It is checked like the app's own proposal; then plan the chapters and prepare the steps with noema_curriculum_task.",
  definition: {
    name: 'noema_create_roadmap',
    description:
      "Make a new Roadmap (a curriculum: a map of steps, each step becomes a subject) in the learner's noema-lite account from the material the learner gave you — the From-your-sources way (skill §0b): use it when the material is several topics that build on each other, or more than one subject can hold; for ONE coherent topic build one subject pack instead. New material for a Roadmap that exists (the next lectures of the same course) is a new PART of that Roadmap: noema_extend_roadmap, never a second Roadmap. Read every file first, then send the steps (each with its prerequisites and the files and pages it is made from).",
    inputSchema: {
      type: 'object',
      required: ['plan_json'],
      properties: {
        plan_json: {
          type: 'string',
          description:
            'ONE JSON object: { "title": "…", "summary": "…", "levels": "semester:2", "steps": [{ "ref": "s1", "title": "…", "summary": "what it covers", "role": "foundation|intro|aspect|subtopic|related|synthesis|application", "prerequisites": ["refs of earlier steps"], "level": "s1", "files": ["path/of/file.pdf pp. 12–40", …] }], "files": [{ "path": "path/of/file.pdf", "pages": 120 }] } — "files" lists EVERY file the learner gave you (pages for PDFs); every file must be used by a step, and pages must exist. An INDEXED source (noema_sources_indexed) is a file too: list it as { "source": "<id>" } in "files" and cite it in a step as "rag:<id> pp. a–b" — its step is then built from the index (noema_source_read / noema_source_search), not from a chat file.' +
            LEVELS_DOC,
        },
        language: {
          type: 'string',
          description: 'language code of the Roadmap (en, el, fr, de …): the language the learner studies in',
        },
        learner: {
          type: 'string',
          description: 'optional: who the learner is and their goal (one line)',
        },
        level_test: {
          type: 'boolean',
          description:
            'optional, with levels: true asks the learner for a short level test (80 % to pass) before moving up a level; default false — moving up is automatic once every step of the level is mastered.',
        },
        corpus_id: {
          type: 'string',
          description:
            'a Roadmap of a corpus (noema_corpus): its gates apply — scope, every source digested, every source in the plan, prepare false',
        },
        prepare: {
          type: 'boolean',
          description:
            'default true: every step is queued for you in study order, so noema_curriculum_task hands you first the chapter plans, then the steps one by one (the learner asked you for the whole course). false: only the map — the learner chooses in the app which steps to prepare.',
        },
      },
    },
  },
  async handler(args, ctx) {
    const E = ctx.engine,
      CUR = E.curriculum,
      rawPlan = str(args.plan_json);
    let d: { title?: unknown } & Record<string, unknown>;
    try {
      d = E.llm.parseJSON(rawPlan) as typeof d;
    } catch {
      return fail('plan_json is not valid JSON — send ONE JSON object (no prose around it).');
    }
    const ix = await indexedPlanFiles(ctx, d);
    if (ix.problems.length) return fail(`plan_json cites indexed sources that are not ready:${bulletList(ix.problems)}`);
    let corpus: Corpus | null = null;
    const cid = argStr(args, 'corpus_id');
    if (cid) {
      corpus = await loadCorpus(ctx, cid);
      if (!corpus) return fail(`no corpus "${cid}" in this account (noema_corpus action status lists them)`);
      const g = await corpusGate(ctx, corpus, 'dag', ix.sources);
      if (g) return g.question ? text(g.text) : fail(g.text);
      if (!argOff(args, 'prepare'))
        return fail(
          'A Roadmap of a corpus is drafted with prepare: false — the learner reviews the map in the app before any step is prepared.',
        );
    } else if (ix.sources.length) {
      // a corpus's sources go through its gates: no way around them by leaving corpus_id out
      const of = (await listCorpora(ctx)).find(k => k.sources.some(x => ix.sources.includes(x.id)));
      if (of)
        return fail(
          `These indexed sources belong to corpus ${of.id} “${of.title}”: draft its Roadmap with corpus_id "${of.id}" (its gates apply), or use noema_corpus action status to see where it stands.`,
        );
    }
    const lang = (argStr(args, 'language') || 'en').toLowerCase();
    if (!CUR.LANG[lang]) return fail(`Unknown language "${lang}". Use one of: ${Object.keys(CUR.LANG).join(', ')}`);
    const r = E.sourcePlan.fromClaude(d, { lang });
    if (r.errors)
      return fail(
        `Your Roadmap has ${r.errors.length} problem(s) — fix ALL of them and call noema_create_roadmap again with the complete corrected object:${bulletList(r.errors)}`,
      );
    const prepare = !argOff(args, 'prepare'),
      learner = argStr(args, 'learner').slice(0, 400),
      levelTest = args.level_test === true && r.levels.length > 0;
    // the same plan sent again (a retry) is the same Roadmap: never a second one
    const key = sagaKey(
      'roadmap',
      (await sha256Hex([rawPlan, lang, learner, prepare, levelTest, corpus?.id ?? ''].join('\n'))).slice(0, 40),
    );
    const out = await ctx.sagas.run<string>('roadmap', key, async s => {
      // the record is made and written in one step (its id is new each time it is made): a resumed run reuses the one written
      const c = (await s.step('record', async () => {
        const c = E.curImport.record(r.parsed, { title: String(d.title).slice(0, 120), language: lang, learner, provider: 'claudeapp' });
        for (const [nid, f] of Object.entries(r.chat)) {
          const n = c.nodes[nid];
          if (n) n.chatFiles = f;
        }
        if (r.levels.length) {
          c.levels = r.levels;
          if (levelTest) c.levelTest = true;
        }
        if (prepare) queueAll(c as unknown as Roadmap, Date.now());
        c.fromSources = { at: new Date().toISOString(), via: 'connector' };
        if (r.plan.summary) c.summary = str(r.plan.summary).slice(0, 400);
        await ctx.kv.put('a:curriculum:' + c.id, c);
        return c as unknown as Json;
      })) as unknown as Curriculum;
      if (corpus) {
        const k = corpus;
        await s.step('corpus', async () => {
          const fresh = (await loadCorpus(ctx, k.id)) ?? k;
          await saveCorpus(ctx, {
            ...fresh,
            roadmaps: {
              ...fresh.roadmaps,
              [c.id]: fresh.roadmaps[c.id] ?? newRoadmapEntry(c.id, fresh.scope?.version ?? 1, new Date().toISOString()),
            },
          });
          return c.id;
        });
      }
      const n = Object.keys(c.nodes).length,
        lv = c.levels?.length ? `\nLevels: ${ladderLine(c)}${c.levelTest ? ' (a level test before moving up)' : ''}.` : '';
      return (
        `✅ The Roadmap “${c.title}” (${c.id}) is in the learner's noema-lite account: ${n} steps, ${c.edges.length} ${c.edges.length === 1 ? 'link' : 'links'}. It appears under Roadmaps the next time the app syncs.${lv}\n` +
        (corpus
          ? `It is the DRAFT of corpus ${corpus.id}: next, noema_corpus action coverage (then probe), fix with noema_extend_roadmap, report — nothing is prepared before the learner approves the map.`
          : `Next: call noema_curriculum_task with curriculum_id "${c.id}" — first the chapter plans of its steps, then ${prepare ? 'every step in study order (all are queued for you)' : 'the steps the learner queues in the app'}, one subject each, from the files of this chat.`) +
        roadmapTodoText(E, c)
      );
    });
    if (out.status === 'done') return text(out.value + (out.replayed ? REPLAYED : ''));
    return fail(BUSY('This Roadmap'));
  },
};
