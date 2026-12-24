/**
 * "Create with Claude" inside the app, with the learner's own key (docs/CLAUDE_CONNECTOR.md §A): the job is made (the
 * noema-pack-builder skill in the key's workspace, the sources uploaded), then run turn after turn — the agent's long
 * server turns, the app's tools (a picture search, a picture fetched and shown to the agent), "Continue." after a cut
 * answer — until the agent leaves the built pack in its output, asks the learner something, hits the budget or the
 * learner stops it. The job is saved after every step, so it resumes after a reload or a network error.
 */
import { NoemaError, type ErrorParams } from '../../../kernel/errors.ts';
import { err, ok, type AsyncResult } from '../../../kernel/result.ts';
import type { AgentToolResult, CodeAgent } from '../../../ports/code-agent.ts';
import type { JobStore } from '../../../ports/job-store.ts';
import type { WebPictures } from '../../../ports/web-pictures.ts';
import { claudeCost, type Prices } from '../../ai/domain/providers.ts';
import {
  addUsage,
  isPack,
  logLine,
  newJob,
  pictureResult,
  stepLine,
  type JobPicture,
  type NewJob,
  type Pack,
  type PackJob,
} from '../domain/job.ts';
import {
  CONTINUE,
  DEFAULT_ANSWER,
  firstNote,
  firstText,
  IMAGE_SEARCH_NEXT,
  imageSearchFailed,
  NO_WEB_SEARCH,
  packSystem,
  pictureFailed,
  pictureNote,
  TOOL_IMAGE_SEARCH,
  TOOL_WEB_IMAGE,
  UNKNOWN_TOOL,
} from '../domain/prompts.ts';

export const SKILL_NAME = 'noema-pack-builder';

export interface PackBuilderDeps {
  readonly agent: (apiKey: string) => CodeAgent;
  readonly store: JobStore<PackJob>;
  readonly pictures: WebPictures;
  /** The skill's zip, as the site serves it. */
  readonly skillZip: () => AsyncResult<Blob>;
  /** A package (<id>.noema.zip) → its pack and its files (the sources and the H5P activities' files). */
  readonly readPackage: (zip: Blob) => Promise<{ pack: unknown; files: Record<string, Blob> }>;
  readonly now: () => number;
  /** The learner's day, "YYYY-MM-DD" (the pictures' "retrieved" date). */
  readonly today: () => string;
  readonly newId: () => string;
  /** A text of the UI catalog (the progress lines and the jobs' errors are in the UI language). */
  readonly t: (key: string, params?: ErrorParams) => string;
  /** An error's words in the UI language. */
  readonly explain: (e: unknown) => string;
  /** Dollars as the UI writes them (the budget's error). */
  readonly usd: (x: number, digits: number) => string;
  readonly prices: () => Prices;
  /** A failure that is not the job's (a save that did not happen, a picture whose shape differs). */
  readonly warn: (where: string, e: unknown) => void;
}

export interface CreateOptions extends Omit<NewJob, 'acc' | 'model' | 'title' | 'subjectId'> {
  readonly acc: string;
  readonly key: string;
  readonly model: string;
  readonly title: string;
  readonly subjectId: string;
  readonly files?: readonly File[];
  readonly onLog?: (line: string) => void;
}

export interface RunOptions {
  readonly onLog?: (line: string) => void;
  readonly onUpdate?: (job: PackJob) => void;
  readonly signal?: AbortSignal;
}

const errInfo = (e: unknown): NonNullable<PackJob['errorInfo']> | null => {
  const x = e as { code?: string | null; params?: ErrorParams; message?: unknown } | null;
  return x ? { code: x.code ?? null, params: x.params ?? {}, message: String(x.message ?? e) } : null;
};

export function createPackBuilder(d: PackBuilderDeps) {
  const cost = (job: PackJob): number => claudeCost(job.usage, job.model, d.prices());
  const save = async (job: PackJob): Promise<void> => {
    const r = await d.store.put(job);
    if (!r.ok) d.warn('claude.job.save', r.error);
  };
  /** A job's error in the UI language (job.error, shown as it is) and what it was (job.errorInfo: code, params). */
  const setError = (job: PackJob, key: string, params: ErrorParams = {}): void => {
    job.error = d.t(key, params);
    job.errorInfo = { code: key.replace(/^err\./, ''), params };
  };
  const firstMessage = (agent: CodeAgent, job: PackJob, pdfAsDocuments: boolean) => {
    const note = firstNote(job, pdfAsDocuments);
    return agent.firstMessage({ text: firstText(job), files: job.files, pdfAsDocuments, ...(note ? { note } : {}) });
  };

  /** A web picture: from the job's cache, else downloaded. */
  async function picture(url: string, cache: Record<string, JobPicture>) {
    const c = cache[url];
    return c ? ok(c) : d.pictures.fetch(url);
  }

  /** Fill the "fetch": "app" pictures of a pack (the cache first, then the web). Pictures that fail keep their url. */
  async function fillWebPictures(
    pack: Pack,
    cache: Record<string, JobPicture> = {},
    onLog: (line: string) => void = () => undefined,
  ): Promise<{ embedded: number; failed: string[] }> {
    let n = 0;
    const failed: string[] = [];
    for (const [id, m] of Object.entries(pack.media ?? {})) {
      if (m.data || m.fetch !== 'app' || !m.url) continue;
      const got = await picture(m.url, cache);
      if (!got.ok) {
        failed.push(id);
        continue;
      }
      m.data = got.value.data;
      m.mime = got.value.mime;
      n++;
      if (got.value.w && m.w && m.h && Math.abs(got.value.w / got.value.h - m.w / m.h) > 0.02)
        d.warn('claude.pictures', new Error('the aspect of picture ' + id + ' differs')); // i18n-ignore (a log line)
    }
    if (n) onLog('🖼️ ' + d.t('err.ui.claude.picturesEmbedded', { n }));
    if (failed.length) onLog('⚠️ ' + d.t('err.ui.claude.picturesFailed', { n: failed.length, ids: failed.join(', ') }));
    return { embedded: n, failed };
  }

  /** Create a job (the skill and the files uploaded): the saved job. */
  async function create(o: CreateOptions): AsyncResult<PackJob> {
    const job = newJob(o, d.newId(), d.now());
    const onLog = o.onLog ?? (() => undefined);
    const log = (m: string): void => {
      job.log.push({ t: d.now(), m });
      onLog(m);
    };
    const agent = d.agent(o.key);
    const zip = await d.skillZip();
    if (!zip.ok) return zip;
    const skill = await agent.ensureSkill(SKILL_NAME, zip.value, step => {
      log('📦 ' + d.t(step === 'updating' ? 'err.ui.claude.skillUpdating' : 'err.ui.claude.skillAdding'));
    });
    if (!skill.ok) return skill;
    job.skillId = skill.value;
    for (const f of o.files ?? []) {
      log('⬆️ ' + d.t('err.ui.claude.uploading', { file: f.name }));
      const up = await agent.upload(f, f.name);
      if (!up.ok) return up;
      job.files.push({ name: f.name, type: f.type || '', size: f.size, fileId: up.value });
    }
    job.sourceBlobs = [...(o.files ?? [])];
    job.messages.push(firstMessage(agent, job, false));
    job.status = 'running';
    const r = await d.store.put(job);
    return r.ok ? ok(job) : r;
  }

  /** The pack the agent left in its output: a package (.noema.zip: the pack and its files) first, else a plain pack (.json). */
  async function findPack(job: PackJob, agent: CodeAgent, log: (m: string) => void): Promise<Pack | null> {
    const metas = [];
    for (const id of [...new Set(job.outputIds)].reverse()) {
      const m = await agent.fileInfo(id);
      if (m.ok) metas.push(m.value);
    }
    for (const meta of metas) {
      if (!/\.zip$/i.test(meta.filename) || /noema-pack-builder/i.test(meta.filename)) continue;
      try {
        const blob = await agent.download(meta.id);
        if (!blob.ok) throw blob.error;
        const b = await d.readPackage(blob.value);
        if (!isPack(b.pack)) continue;
        job.bundleFiles = b.files; // kept with the job until the pack is imported
        log(
          '📦 ' +
            d.t('err.ui.claude.packageReceived', {
              file: meta.filename,
              mb: +(blob.value.size / 1048576).toFixed(1),
              n: Object.keys(b.files).length,
            }),
        );
        await fillWebPictures(b.pack, job.images, log);
        return b.pack;
      } catch (e) {
        log('⚠️ ' + d.t('err.ui.claude.fileFailed', { file: meta.filename, error: d.explain(e) }));
      }
    }
    for (const meta of metas) {
      if (!/\.json$/i.test(meta.filename)) continue;
      try {
        const blob = await agent.download(meta.id);
        if (!blob.ok) throw blob.error;
        const p = JSON.parse(await blob.value.text()) as unknown;
        if (isPack(p)) {
          log('📦 ' + d.t('err.ui.claude.packReceived', { file: meta.filename, kb: Math.round(meta.size / 1024) }));
          await fillWebPictures(p, job.images, log);
          return p;
        }
      } catch (e) {
        log('⚠️ ' + d.t('err.ui.claude.notAPack', { file: meta.filename, error: d.explain(e) }));
      }
    }
    return null;
  }

  /** Run (or resume) a job until it finishes, needs an answer, hits the budget, or is stopped. Never fails: the job says how it ended. */
  async function run(job: PackJob, key: string, o: RunOptions = {}): Promise<PackJob> {
    const onLog = o.onLog ?? (() => undefined),
      onUpdate = o.onUpdate ?? (() => undefined),
      signal = o.signal;
    const log = (m: string): void => {
      if (!m) return;
      logLine(job, m, d.now());
      onLog(m);
    };
    const agent = d.agent(key);
    /** Answer the app's tool calls of the last assistant turn (also after a reload in the middle of one). */
    const runTools = async (): Promise<boolean> => {
      const pending = agent.pendingCalls(job.messages[job.messages.length - 1]);
      if (!pending.length) return false;
      const results: AgentToolResult[] = [];
      for (const b of pending) {
        const input = (b.input ?? {}) as { url?: unknown; query?: unknown; n?: unknown; sources?: unknown };
        if (b.name === TOOL_IMAGE_SEARCH.name) {
          const query = typeof input.query === 'string' ? input.query : '';
          const r = await d.pictures.search({
            query,
            ...(typeof input.n === 'number' ? { n: input.n } : {}),
            ...(Array.isArray(input.sources) ? { sources: input.sources.map(String) } : {}),
          });
          if (r.ok) {
            results.push({
              callId: b.id,
              text: JSON.stringify({
                results: r.value.results.map(x => ({
                  url: x.url,
                  page: x.page,
                  title: x.title,
                  w: x.w,
                  h: x.h,
                  source: x.source,
                  license: x.license,
                  credit: x.credit,
                })),
                ...(Object.keys(r.value.errors).length ? { unavailable: r.value.errors } : {}),
                next: IMAGE_SEARCH_NEXT,
              }),
            });
            log('   🔎 ' + d.t('err.ui.claude.picturesFound', { n: r.value.results.length, query: query.slice(0, 60) }));
          } else results.push({ callId: b.id, isError: true, text: imageSearchFailed(r.error.message) });
          continue;
        }
        if (b.name !== TOOL_WEB_IMAGE.name) {
          results.push({ callId: b.id, isError: true, text: UNKNOWN_TOOL });
          continue;
        }
        const url = typeof input.url === 'string' ? input.url : '';
        const got = /^https?:\/\//.test(url)
          ? await picture(url, job.images)
          : err(new NoemaError('img.url_scheme', 'url must start with https://')); // i18n-ignore (English .message: goes to Claude too)
        if (!got.ok) {
          results.push({ callId: b.id, isError: true, text: pictureFailed(got.error.message) });
          log('   ✗ ' + d.explain(got.error));
          continue;
        }
        const p = got.value as JobPicture & { preview?: string; pw?: number; ph?: number };
        job.images[url] = { data: p.data, w: p.w, h: p.h, mime: p.mime, url: p.url };
        results.push({
          callId: b.id,
          text: JSON.stringify(pictureResult(p, url, pictureNote(p.w, p.h))),
          ...(p.preview ? { image: { mediaType: 'image/jpeg', data: p.preview } } : {}),
        });
        log('   ✓ ' + d.t('err.ui.claude.pictureOk', { w: p.w, h: p.h, small: Math.max(p.w, p.h) < 800 ? 'yes' : 'no' }));
      }
      job.messages.push(agent.toolResults(results));
      await save(job);
      return true;
    };

    job.status = 'running';
    job.error = null;
    job.errorInfo = null;
    await save(job);
    onUpdate(job);
    try {
      await runTools();
      for (;;) {
        if (signal?.aborted) throw new NoemaError('ai.aborted', 'Stopped.'); // i18n-ignore (English .message)
        if (job.turns >= (job.maxTurns || 200)) {
          job.status = 'paused';
          setError(job, 'err.ai.job.too_long');
          break;
        }
        if (cost(job) >= job.budget) {
          job.status = 'budget';
          setError(job, 'err.ai.job.budget', { limit: d.usd(job.budget, 0), spent: d.usd(cost(job), 2) });
          break;
        }
        const r = await agent.turn({
          model: job.model,
          system: packSystem(job, d.today()),
          skillId: job.skillId ?? '',
          containerId: job.containerId,
          tools: [TOOL_IMAGE_SEARCH, TOOL_WEB_IMAGE],
          webSearch: job.noSearch ? null : job.maxSearches || 20,
          webFetch: job.kind === 'node' && !job.noFetch && !job.files.length ? 40 : null,
          transcript: job.messages,
          ...(signal ? { signal } : {}),
        });
        if (!r.ok) {
          const ways = agent.refusals(r.error);
          // some accounts may not take PDFs inside the container: attached as documents instead (once)
          if (ways.includes('pdf_in_container') && job.turns === 0 && !job.pdfAsDoc && job.files.some(f => /pdf/.test(f.type))) {
            job.pdfAsDoc = true;
            job.messages[0] = firstMessage(agent, job, true);
            log('ℹ️ ' + d.t('err.ui.claude.pdfAsDocuments'));
            await save(job);
            continue;
          }
          // web search is switched off for some API organisations (Console → Settings → Privacy / Web search): on without it
          if (ways.includes('web_search') && !job.noSearch) {
            job.noSearch = true;
            job.messages.push(agent.userText(NO_WEB_SEARCH));
            log('ℹ️ ' + d.t('err.ui.claude.noWebSearch'));
            await save(job);
            continue;
          }
          if (ways.includes('web_fetch') && job.kind === 'node' && !job.noFetch) {
            job.noFetch = true;
            log('ℹ️ ' + d.t('err.ui.claude.noWebFetch'));
            await save(job);
            continue;
          }
          if (ways.includes('container_gone') && job.containerId) {
            job.containerId = null;
            log('ℹ️ ' + d.t('err.ui.claude.sandboxExpired'));
            continue;
          }
          throw r.error;
        }
        const turn = r.value;
        job.turns++;
        addUsage(job.usage, turn.usage);
        if (turn.containerId) job.containerId = turn.containerId;
        job.messages.push(turn.message);
        for (const s of turn.steps) log(stepLine(s, d.t));
        job.outputIds.push(...turn.outputFiles);
        await save(job);
        onUpdate(job);
        if (turn.stop === 'pause') continue;
        if (turn.stop === 'tool_call') {
          await runTools();
          continue;
        }
        if (turn.stop === 'max_tokens') {
          job.messages.push(agent.userText(CONTINUE));
          await save(job);
          continue;
        }
        // the end of a turn or a refusal: is there a pack?
        const pack = await findPack(job, agent, log);
        if (pack) {
          job.status = 'done';
          job.result = { subjectId: pack.subject.id };
          job.pack = pack;
          await save(job);
          onUpdate(job);
          return job;
        }
        if (turn.stop === 'refused') {
          job.status = 'failed';
          setError(job, 'err.ai.job.refused', { detail: turn.text.slice(0, 400) });
          break;
        }
        job.status = 'question';
        job.question = turn.text || d.t('err.ui.claude.noPack');
        break;
      }
    } catch (e) {
      const stopped = (e as { code?: string } | null)?.code === 'ai.aborted';
      job.status = stopped ? 'paused' : 'error';
      if (stopped) setError(job, 'err.ai.job.stopped');
      else {
        job.error = d.explain(e);
        job.errorInfo = errInfo(e);
      }
    }
    await save(job);
    onUpdate(job);
    return job;
  }

  /** The learner answers the agent's question (or lets it go on): the job runs again. */
  function answer(job: PackJob, key: string, text: string | null | undefined, o?: RunOptions): Promise<PackJob> {
    job.messages.push(d.agent(key).userText(text || DEFAULT_ANSWER));
    job.question = null;
    return run(job, key, o);
  }

  /** The jobs of an account on this device, newest first. */
  async function jobs(acc: string): Promise<PackJob[]> {
    const r = await d.store.all();
    if (!r.ok) {
      d.warn('claude.jobs', r.error);
      return [];
    }
    return r.value.filter(j => j.acc === acc).sort((a, b) => b.created - a.created);
  }

  return { create, run, answer, jobs, fillWebPictures, cost };
}

export type PackBuilder = ReturnType<typeof createPackBuilder>;
