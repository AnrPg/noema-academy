/**
 * Builds the subject pack of one Roadmap step in the browser with Gemini (the free key), when no Claude key is there
 * (engine/packgen.js before; with a Claude key the noema-pack-builder skill builds it):
 *   1. the learner's files of the step are THE source (read here), else research — Gemini + Google Search;
 *   2. the subject's identity; 3. one call per planned chapter, checked by the content checks (strict) and the quantity
 *   rules, the problems going back to Gemini for repair; 3b. every chapter translated into the pack's other languages;
 *   4. the pack assembled and checked whole.
 * The run is kept after every step (RunStore), so a reload resumes it.
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { fromPromise, type AsyncResult } from '../../../kernel/result.ts';
import { assemble, materialFor, materialize, newRun, quality, versionOf, type ChapterPlan, type Run, type StepOf } from '../domain/pack.ts';
import {
  chapterPrompt,
  chapterSystem,
  META_SYSTEM,
  metaPrompt,
  RESEARCH_SYSTEM,
  researchPrompt,
  translationPrompt,
  translationSystem,
} from '../domain/prompts.ts';
import { S_CHAPTER, S_META } from '../domain/schemas.ts';
import type { PackGenDeps, StepFile, Usage } from './ports.ts';

/** The step of a Roadmap as the generator reads it. */
export interface Step {
  readonly title: string;
  readonly summary?: string;
  readonly learningGoals?: readonly string[];
  readonly chapters?: readonly ChapterPlan[];
  readonly material?: { readonly files?: readonly StepFile[] };
}

export interface Roadmap extends StepOf {
  readonly nodes: Readonly<Record<string, Step | undefined>>;
}

export interface GenerateInput {
  readonly acc: string;
  readonly curriculum: Roadmap;
  readonly nodeId: string;
  readonly packId: string;
  readonly onLog?: (line: string) => void;
  readonly signal?: AbortSignal;
  readonly model?: string;
}

export interface PackGenerator {
  /** The pack (format noema-pack), ready for Noema.importPack; a failure keeps the AI's own error as its cause. */
  generate(input: GenerateInput): AsyncResult<Record<string, unknown>>;
  /** Forgets a kept run. */
  forget(packId: string): Promise<void>;
}

/** A failure as a NoemaError; the AI's own error stays its cause (a stop, kind 'aborted', is ai.aborted). */
const failure = (e: unknown): NoemaError =>
  NoemaError.from(e, (e as { kind?: unknown } | null)?.kind === 'aborted' ? 'ai.aborted' : 'internal.unexpected');

export function createPackGenerator(d: PackGenDeps): PackGenerator {
  async function run(input: GenerateInput): Promise<Record<string, unknown>> {
    const { acc, curriculum: c, nodeId, packId, signal, model } = input;
    const onLog = input.onLog ?? (() => undefined);
    const n = c.nodes[nodeId];
    if (!n) throw new NoemaError('input.invalid', `no step ${nodeId} in this Roadmap`);
    const lang = d.steps.languageName(c.language ?? '');
    const r0 = await d.runs.get(packId).catch(() => null); // a run that cannot be read starts again
    const R: Run = r0 ?? newRun(packId, d.now());
    const keep = (): Promise<void> => d.runs.put(R).catch(() => undefined); // not kept: a reload starts this step again
    const add = (u: Usage | undefined): void => {
      R.usage.input += u?.input ?? 0;
      R.usage.output += u?.output ?? 0;
    };
    const fixing = (e: readonly string[]): void => {
      onLog('   ↻ ' + d.t('roadmap.fixing', { n: e.length }));
    };
    const brief = d.steps.brief(c, nodeId);
    const S = await d.spec();
    // 1. the learner's own files (imported maps, 📎 material) are THE sources: read them, no web research
    const mat = n.material?.files ?? [];
    if (mat.length && !R.material) {
      onLog('📖 ' + d.t('roadmap.gen.reading'));
      R.material = [];
      for (const f of mat) {
        const blob = await d.steps.materialFile(acc, c, nodeId, f).catch((e: unknown) => {
          d.report(e, 'packgen.material'); // the learner reads "file unavailable" below; the cause goes to the journal
          return null;
        });
        if (!blob) {
          onLog('   ⚠️ ' + d.t('roadmap.gen.fileUnavailable', { name: f.name }));
          continue;
        }
        // only the pages that belong to this step (a textbook may serve several steps)
        const x = await d.steps
          .extract(
            blob,
            f.name,
            f.range ? { from: f.range[0], maxPages: f.range[1] - f.range[0] + 1, outline: false } : { maxPages: 1500, outline: false },
          )
          .catch((e: unknown) => {
            onLog(`   ⚠️ ${f.name}: ${e instanceof Error ? e.message : String(e)}`);
            return null;
          });
        if (x?.pages.length)
          R.material.push({
            srcId: f.srcId,
            name: f.name,
            pdf: x.kind === 'pdf',
            pages: x.pages,
            first: x.first ?? 1,
            range: f.range ?? null,
            pageCount: x.pageCount ?? null,
          });
      }
      if (!R.material.length) throw new NoemaError('packgen.no_file_read', 'None of the files of this step could be read on this device.');
      R.research = '';
      R.sources = [];
      await keep();
      onLog(
        '   ✓ ' + d.t('roadmap.gen.filesRead', { files: R.material.length, pages: R.material.reduce((a, m) => a + m.pages.length, 0) }),
      );
    }
    // 1b. research (steps without material)
    if (!R.research && !R.material) {
      onLog('🔎 ' + d.t('roadmap.gen.researching'));
      const r = await d.ai.research(acc, { signal, model, system: RESEARCH_SYSTEM, prompt: researchPrompt(brief, lang) });
      add(r.usage);
      R.research = r.text;
      R.sources = r.sources.slice(0, 15);
      await keep();
      onLog('   ✓ ' + d.t('roadmap.gen.sources', { n: R.sources.length }));
    }
    // 2. subject
    if (!R.meta) {
      onLog('🪪 ' + d.t('roadmap.gen.naming'));
      const { data, usage } = await d.ai.json({
        acc,
        provider: 'gemini',
        model,
        signal,
        system: META_SYSTEM,
        prompt: metaPrompt(brief, lang),
        schema: S_META,
      });
      add(usage);
      R.meta = data;
      await keep();
    }
    // 3. chapters
    const plan: readonly ChapterPlan[] = n.chapters?.length
      ? n.chapters
      : [{ title: n.title, goals: n.learningGoals ?? [], coverage: [n.summary || n.title] }];
    const prefix = packId.slice(-18);
    const meta = R.meta;
    for (let i = R.chapters.length; i < plan.length; i++) {
      if (signal?.aborted) throw d.ai.stopped();
      const id = 'ch' + String(i + 1).padStart(2, '0');
      const ch = plan[i] ?? { title: n.title };
      onLog('✍️ ' + d.t('roadmap.gen.chapter', { i: i + 1, n: plan.length, title: ch.title }));
      const mt = materialFor(R.material, ch);
      const prompt = chapterPrompt({ brief, mt, research: R.research, i, plan, ch, id, lang, S });
      const { data, usage } = await d.ai.json({
        acc,
        provider: 'gemini',
        model,
        signal,
        maxTokens: 65536,
        system: chapterSystem(S),
        prompt,
        schema: S_CHAPTER,
        validate: x => {
          if (x['id'] !== id) return [`"id" must be "${id}"`]; // i18n-ignore (for the AI's repair)
          const m = materialize(x, prefix);
          if (!m.ok) return [m.error.message];
          const pack = {
            format: 'noema-pack',
            subject: { id: packId, title: 'x', features: { math: !!meta['math'], code: !!meta['code'] } },
            chapters: [m.value.chapter],
            media: m.value.media,
            builtAt: new Date(d.now()).toISOString(),
            generatedBy: 'gemini',
          };
          // answer leaks and the no-knowledge bots are errors for a new Gemini pack (docs/ANSWER_LEAKS.md §14): Gemini repairs the chapter here
          const r = d.checks.checkPack(pack, null, { strict: true, bots: true });
          return [...r.errors, ...quality(x)].slice(0, 30);
        },
        onRepair: fixing,
      });
      add(usage);
      const m = materialize(data, prefix);
      if (!m.ok) throw m.error;
      const chapter = m.value.chapter;
      chapter['src'] = mt?.refs[0]?.id ?? 'web';
      if (mt) chapter['sources'] = mt.refs;
      R.chapters.push(chapter);
      Object.assign(R.media, m.value.media);
      await keep();
      const len = (k: string): number => (Array.isArray(chapter[k]) ? (chapter[k] as unknown[]).length : 0);
      onLog(
        '   ✓ ' + d.t('roadmap.gen.chapterDone', { sections: len('sections'), exercises: len('exercises'), flashcards: len('flashcards') }),
      );
    }
    // 3b. translations — every chapter in the pack's other languages (src/features/content/domain/rules.ts; the Roadmap's
    //     languages when it names them): the same JSON with only the words translated, checked like an imported translation
    const tr = (R.tr ??= {});
    for (const loc of d.checks.translations(c.language || 'en', d.steps.roadmapLanguages(c))) {
      const done = (tr[loc] ??= []);
      for (let i = done.length; i < R.chapters.length; i++) {
        if (signal?.aborted) throw d.ai.stopped();
        const src = R.chapters[i] ?? {};
        const name = d.steps.localeName(loc);
        onLog('🌐 ' + d.t('roadmap.gen.translating', { lang: name, i: i + 1, n: R.chapters.length }));
        const { data, usage } = await d.ai.json({
          acc,
          provider: 'gemini',
          model,
          signal,
          maxTokens: 65536,
          name: 'translation',
          system: translationSystem(lang, loc, name),
          prompt: translationPrompt(loc, src),
          schema: { type: 'object', required: ['id', 'sections', 'exercises'] },
          validate: x =>
            d.checks
              .checkTranslation(
                { format: 'noema-translation', v: 1, pack: packId, locale: loc, chapters: [x] },
                {
                  subject: { id: packId, language: c.language || 'en' },
                  chapters: [src],
                  builtAt: new Date(d.now()).toISOString(),
                  generatedBy: 'gemini',
                },
              )
              .errors.slice(0, 30),
          onRepair: fixing,
        });
        add(usage);
        done.push({ ...data, id: src['id'], src: src['src'], ...(src['sources'] ? { sources: src['sources'] } : {}) });
        await keep();
      }
    }
    // 4. assemble
    const pack = assemble(R, c, nodeId, packId, new Date(d.now()).toISOString());
    await d.checks.loadEnginesOf(pack); // the engines its activities name check their models (none for a chapter of text)
    const r = d.checks.checkPack(pack, packId, { strict: true });
    // the errors: English diagnostics (src/features/content)
    if (r.errors.length) {
      const list = r.errors.slice(0, 3).join('; ');
      throw new NoemaError('packgen.invalid', 'The generated pack is not valid: ' + list, { params: { list } });
    }
    const counts = r.counts ?? {};
    pack['counts'] = {
      chapters: counts['chapters'],
      sections: counts['sections'],
      exercises: counts['exercises'],
      visual: counts['visual'],
      pictures: counts['media'],
      flashcards: R.chapters.reduce((a, ch) => a + (Array.isArray(ch['flashcards']) ? (ch['flashcards'] as unknown[]).length : 0), 0),
    };
    pack['version'] = versionOf(pack['chapters']);
    await d.runs.remove(packId).catch(() => undefined); // a run left behind is overwritten by the next one
    return pack;
  }

  return {
    generate: input => fromPromise(run(input), failure),
    forget: id => d.runs.remove(id),
  };
}
