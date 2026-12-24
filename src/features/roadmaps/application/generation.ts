/* noema-academy — 🧭 a Roadmap's steps prepared ahead of the learner (docs/CURRICULUM.md §3): the queue keeps the next `prefetch`
   open steps of every Roadmap ready, one at a time on this device (the app must be open somewhere: a browser cannot work
   while it is closed). A click on a step that is not ready yet jumps the queue. Locks in KV a:curgen:<id> stop two devices
   from building the same step. Claude (API key) → a noema-pack-builder skill job (web research); otherwise Gemini → the
   in-browser pack generator; the learner's Claude app → its queue (the connector serves it). Plus a step's placement test
   ("I already know this").

   The surface is the old window.NoemaCurriculum.Gen. */
import { NoemaError } from '../../../kernel/errors.ts';
import type { TimerHandle } from '../../../ports/clock.ts';
import { isSubjectPack, packTest, type PlacementQuestion, type SubjectPack } from '../domain/editing.ts';
import { LANG, placementTestPrompt, S_TEST, TEST_SYSTEM, validateTest, type TestAnswer } from '../domain/agents.ts';
import type { MaterialFile, Roadmap } from '../domain/model.ts';
import type { CurriculumCore, CurriculumInternals } from './curriculum.ts';
import { aborted, errInfo } from './curriculum.ts';
import type { ClaudeJob, CurriculumDeps, NamedFile } from './curriculum-ports.ts';

const STALE = 15 * 60 * 1000;
const FAILED_PAUSE = 30 * 60 * 1000;
const PAUSED_KEY = 'noema-device:curgen:paused';

interface Lock {
  by: string;
  at: number;
}

export function createGeneration(C: CurriculumCore, inner: CurriculumInternals, deps: CurriculumDeps) {
  const { clock, reporter, llm, share: SH } = deps;
  const rt = C.rt,
    errW = C.errW;
  const TAB = 't' + deps.random().toString(36).slice(2, 9);
  /** nodeKey → { msg, at } (in memory: progress lines are not synced) */
  const live: Record<string, { msg: string; at: number }> = {};
  const listeners = new Set<() => void>();
  const emit = (): void => {
    for (const f of [...listeners])
      try {
        f();
      } catch (e) {
        reporter.report('roadmaps.gen.onChange', e);
      }
  };
  let acc: string | null = null,
    busy: string | null = null,
    timer: TimerHandle | null = null,
    ctl: AbortController | null = null;
  const priority: string[] = [];
  const key = (cid: string, nid: string): string => cid + '/' + nid;
  const unqueue = (k: string): void => {
    const i = priority.indexOf(k);
    if (i >= 0) priority.splice(i, 1);
  };
  const shared = (): boolean => SH.available();
  const paused = (): boolean => deps.device.get(PAUSED_KEY) === '1';
  function setPaused(v: boolean): void {
    deps.device.set(PAUSED_KEY, v ? '1' : '0'); // this device only: never through the account's (synced) store
    if (v) ctl?.abort();
    else kick();
    emit();
  }
  const isoAt = (t: number): string => new Date(t).toISOString();

  /* ---- locks ---- */
  function lockedByOther(cid: string, nid: string): boolean {
    const l = C.kvGet<Record<string, Lock>>(acc, 'curgen:' + cid, {})[nid];
    return !!l && l.by !== TAB && clock.now() - l.at < STALE;
  }
  function lock(cid: string, nid: string, on: boolean): void {
    const L = C.kvGet<Record<string, Lock>>(acc, 'curgen:' + cid, {});
    if (on) L[nid] = { by: TAB, at: clock.now() };
    else Reflect.deleteProperty(L, nid);
    C.kvSet(acc, 'curgen:' + cid, L);
  }

  /** Write a step's pack state into the newest copy of the Roadmap (it may have changed elsewhere). */
  function patchNode(cid: string, nid: string, pack: Readonly<Record<string, unknown>>): Roadmap | null {
    const c = C.get(acc, cid);
    const n = c?.nodes[nid];
    if (!c || !n) return null;
    n.pack = { ...(n.pack ?? {}), ...pack };
    C.save(acc, c);
    return c;
  }

  /** What should be built next? the learner's requests first, then the next open steps of each Roadmap. */
  function next(): [Roadmap, string] | null {
    const cs = C.list(acc).filter(c => c.status === 'ready');
    for (const k of priority.slice()) {
      const [cid = '', nid = ''] = k.split('/');
      const c = cs.find(x => x.id === cid);
      const p = c?.nodes[nid]?.pack;
      if (!c || p?.status === 'ready' || p?.status === 'app' || (p?.status === 'paused' && !p.resume) || (shared() && SH.taken(c, nid))) {
        unqueue(k);
        continue;
      }
      if (!lockedByOther(cid, nid)) return [c, nid];
    }
    if (paused()) return null;
    for (const c of cs) {
      const st = C.statuses(acc, c);
      const want = C.nextUp(acc, c).slice(0, Math.max(0, (c.prefetch as number | undefined) ?? 3));
      for (const nid of want) {
        const n = c.nodes[nid];
        if (!n) continue;
        const p = n.pack;
        if (p?.status === 'ready' || p?.status === 'paused' || p?.status === 'app') continue;
        if (n.replan || (c.provider === 'claudeapp' && !n.chapters?.length)) continue; // its (new) plan comes from the Claude app first
        if (shared() && (SH.taken(c, nid) || (SH.isMember(c) && !n.chapters?.length))) continue; // 👥 somebody else prepares it · its plan comes from the owner
        if (!c.autoApprove && !n.reviewed) continue; // the learner reviews (and may change) a step before it is generated
        const failedAt = (p?.failedAt as number | undefined) ?? 0;
        if ((p?.status === 'failed' || (c.shared && failedAt)) && clock.now() - failedAt < FAILED_PAUSE) continue;
        if (!st[nid]?.open || lockedByOther(c.id, nid)) continue;
        return [c, nid];
      }
    }
    return null;
  }
  const later = (ms: number): void => {
    if (timer) clock.clearTimeout(timer);
    timer = clock.setTimeout(() => void tick(), ms);
  };
  function kick(): void {
    later(50);
  }
  async function tick(): Promise<void> {
    if (timer) clock.clearTimeout(timer);
    if (!acc || busy) {
      later(20000);
      return;
    }
    const job = next();
    if (job && job[0].provider === 'claudeapp') {
      // the learner's Claude app prepares it
      toApp(job[0], job[1], { auto: true });
      later(300);
      return;
    }
    if (job && llm.pick(acc, job[0].provider)) {
      busy = key(job[0].id, job[1]);
      emit();
      try {
        await build(job[0], job[1]);
      } catch (e) {
        reporter.report('roadmaps.gen.build', e, 'warning');
      }
      busy = null;
      emit();
    }
    later(job ? 500 : 20000);
  }

  async function build(c: Roadmap, nid: string): Promise<void> {
    const k = key(c.id, nid),
      n = c.nodes[nid],
      pid = C.packId(c, nid);
    if (!n) return;
    const say = (m: string): void => {
      live[k] = { msg: m, at: clock.now() };
      emit();
    };
    const provider = llm.pick(acc, c.provider);
    // 👥 a shared Roadmap: reserve the step first (somebody else may have it), and get the Roadmap's material here
    if (c.shared && !c.shared.ended && shared()) {
      if (!(await SH.claim(acc, c, nid))) {
        unqueue(k);
        const was = n.pack?.status;
        patchNode(c.id, nid, { status: was === 'generating' ? null : (was ?? null), failedAt: clock.now() });
        const x = C.get(acc, c.id)?.remote?.[nid];
        say(
          '👥 ' +
            rt('roadmap.gen.sharedBusy', {
              who: x?.by ?? '',
              known: x?.by ? 'yes' : 'no',
              state: x?.status === 'ready' ? 'ready' : 'preparing',
            }),
        );
        return;
      }
      await SH.ensureNodeFiles(acc, c, nid);
    }
    let beats = 0;
    lock(c.id, nid, true);
    const hb = clock.setInterval(() => {
      lock(c.id, nid, true);
      if (++beats % 10 === 0 && shared()) SH.renew(acc, c, nid);
    }, 60000);
    patchNode(c.id, nid, { id: pid, status: 'generating', provider, startedAt: inner.iso(), error: null, resume: false });
    const signal = (ctl = new AbortController()).signal;
    try {
      const raw =
        provider === 'claude'
          ? await viaClaude(c, nid, pid, say)
          : await deps.packGen.generate({ acc, curriculum: c, nodeId: nid, packId: pid, onLog: say, signal });
      if (!raw) return;
      if (!isSubjectPack(raw)) throw new NoemaError('input.invalid', rt('roadmap.gen.noPack'), { params: { key: 'roadmap.gen.noPack' } });
      say('📥 ' + rt('roadmap.gen.saving'));
      await finish(c, nid, raw, { files: (raw._bundleFiles as Record<string, Blob> | undefined) ?? null });
      say('✅ ' + rt('roadmap.gen.ready'));
      deps.library.notice('🧭 ' + rt('roadmap.gen.readyToStudy', { title: n.title }));
    } catch (e) {
      const stopped = aborted(e) || (e instanceof Error && e.message.includes('Stopped'));
      patchNode(
        c.id,
        nid,
        stopped
          ? { status: 'paused', error: rt('roadmap.gen.paused'), errorInfo: null }
          : { status: 'failed', error: e instanceof Error ? e.message : String(e), errorInfo: errInfo(e), failedAt: clock.now() },
      );
      if (!stopped && shared()) SH.release(acc, c, nid); // 👥 free for the others again
      if (!stopped) unqueue(k); // a request that failed is not tried again at once (every half second): the learner asks again, or the 30-minute back-off
      say((stopped ? '⏸️ ' : '⚠️ ') + errW(e));
    } finally {
      clock.clearInterval(hb);
      lock(c.id, nid, false);
      ctl = null;
    }
  }

  /** A step's subject is here (built here, by the Claude app, or imported by hand): store it, link the learner's files, mark
      the step ready. files: { 'sources/x.pdf': Blob } packaged with it (Claude's bundle, a .noema.zip) — or none (already
      stored, in the cloud). stored: the pack is already in the account (saved by the connector) — only the step changes. */
  async function finish(
    c0: Roadmap,
    nid: string,
    pack: SubjectPack,
    {
      files = null,
      stored = false,
      via = null,
    }: { files?: Readonly<Record<string, Blob>> | null; stored?: boolean; via?: string | null } = {},
  ): Promise<void> {
    const c = C.get(acc, c0.id) ?? c0;
    const n = c.nodes[nid],
      pid = C.packId(c, nid);
    (pack.subject ??= {}).id = pid;
    pack.curriculum = { id: c.id, node: nid };
    Reflect.deleteProperty(pack, '_bundleFiles');
    if (!stored) await storePack(c, nid, pid, n?.material?.files ?? [], pack, files, via);
    {
      const secs = pack.chapters.flatMap(ch => (ch.sections ?? []).map(s => s.id));
      const exN = pack.chapters.reduce((a, ch) => a + (ch.exercises ?? []).length, 0);
      const was = C.get(acc, c.id)?.nodes[nid]?.pack?.assigned;
      patchNode(c.id, nid, {
        id: pid,
        status: 'ready',
        version: pack.version ?? null,
        sections: secs,
        exercises: exN,
        chapters: pack.chapters.length,
        generatedAt: inner.iso(),
        error: null,
        ...(via ? { via } : {}),
        ...(was ? { assigned: undefined, outline: undefined, title: undefined, description: undefined } : {}),
      });
      if (was) {
        // 📦 this subject replaces the one attached to the step
        const cc = C.get(acc, c.id);
        const m = cc?.nodes[nid];
        if (cc && m) {
          m.assignedAt = inner.iso();
          Reflect.deleteProperty(m, 'planFrom');
          C.save(acc, cc);
        }
      }
    }
    // 👥 a shared Roadmap: everybody gets it (unless somebody else's version was there first — then this one stays mine)
    if (c.shared && !c.shared.ended && shared())
      await SH.contribute(acc, c.id, nid).catch((e: unknown) => {
        reporter.report('roadmaps.gen.share', e, 'warning');
        deps.library.toast('⚠️ ' + rt('roadmap.gen.shareFailed', { error: errW(e) }), 6000);
        patchNode(c.id, nid, { shareError: e instanceof Error ? e.message : String(e) });
      });
  }

  /** Save a step's new subject into the library and point its sources at the Roadmap's copy of each file (no second copy). */
  async function storePack(
    c: Roadmap,
    nid: string,
    pid: string,
    mat: readonly MaterialFile[],
    pack: SubjectPack,
    files: Readonly<Record<string, Blob>> | null,
    via: string | null,
  ): Promise<void> {
    const SF = deps.files.available() ? deps.files : null;
    const packaged = SF ? SF.packaged(pack).filter(s => files?.[s.file]) : [];
    const sources = (): Record<string, unknown>[] => ((pack.sources ??= { sources: [] }).sources ??= []);
    if (mat.length && !packaged.length) {
      // the learner's files are already stored: make sure the pack lists them as sources
      pack.sources ??= { sources: [], chapters: {}, patches: {} };
      const list = sources();
      for (const f of mat)
        if (!list.some(s => s.id === f.srcId))
          list.push({
            id: f.srcId,
            title: f.name.replace(/\.[a-z0-9]+$/i, ''),
            fileName: f.name,
            file: 'sources/' + f.name,
            pages: f.range ? `${f.range[0]}–${f.range[1]}` : f.pages ? `1–${f.pages}` : '',
            added: inner.iso().slice(0, 10),
            emoji: '📄',
          });
    }
    await deps.library.importPack(acc, pack, { curriculum: c.id, node: nid, curTitle: c.title, ...(via ? { via } : {}) });
    if (!SF) return;
    const fileOf = (path: string): Blob | null => files?.[path] ?? null;
    // Claude's packaged files point at the Roadmap's copy when they are the same file
    const bySha = new Map(mat.filter(f => f.fileId && f.sha256).map(f => [f.sha256, f]));
    if (files) {
      await SF.attachPackaged(acc, pack, fileOf, {
        refFor: s => {
          const f = bySha.get(s.sha256);
          return f?.fileId ? { subj: C.curStore(c.id), src: f.fileId } : null;
        },
      }).catch((e: unknown) => {
        reporter.report('roadmaps.gen.sourceFiles', e, 'warning');
      });
      // h5p@1: the .h5p files beside the pack
      await SF.attachActivityFiles(acc, pack, fileOf).catch((e: unknown) => {
        reporter.report('roadmaps.gen.activityFiles', e, 'warning');
      });
    }
    if (!packaged.length)
      for (const f of mat)
        if (f.fileId && f.srcId && sources().some(s => s.id === f.srcId))
          SF.link(acc, pid, f.srcId, { subj: C.curStore(c.id), src: f.fileId }, { name: f.name, type: f.type, size: f.size });
    if (packaged.length && mat.length) {
      // Claude packaged the files (maybe split them): drop the older per-step copies that no source uses any more
      const ids = new Set(sources().map(s => s.id));
      for (const f of mat)
        if (!f.fileId && f.srcId && !ids.has(f.srcId))
          await SF.remove(acc, pid, f.srcId).catch((e: unknown) => {
            reporter.report('roadmaps.gen.dropCopy', e, 'info');
          });
    }
  }

  async function viaClaude(c: Roadmap, nid: string, pid: string, say: (m: string) => void): Promise<unknown> {
    const CL = deps.claude,
      apiKey = CL.key(acc);
    const n = c.nodes[nid];
    let job: ClaudeJob | undefined = (await CL.jobs(acc)).find(j => j.kind === 'node' && j.subjectId === pid && j.status !== 'done');
    if (!job) {
      let model = (c.model as string | undefined) ?? '';
      if (!model) model = CL.defaultModel(await CL.models(apiKey));
      // the learner's own files for this step (if any) go into Claude's sandbox: the step is built FROM them
      const files: NamedFile[] = [];
      const seen = new Set<string>();
      for (const f of n?.material?.files ?? []) {
        const k = f.fileId ?? f.srcId ?? '';
        if (seen.has(k)) continue;
        seen.add(k);
        const rec = await C.materialFile(acc, c, nid, f).catch((e: unknown) => {
          reporter.report('roadmaps.gen.material', e, 'info');
          return null;
        });
        if (rec?.blob) files.push({ blob: rec.blob, name: f.name, type: rec.type || f.type || '' });
        else say('⚠️ ' + rt('roadmap.gen.fileMissing', { name: f.name }));
      }
      job = await CL.create({
        acc,
        key: apiKey,
        model,
        kind: 'node',
        title: n?.title ?? '',
        subjectId: pid,
        language: c.language,
        brief: C.nodeBrief(c, nid),
        budget: (c.nodeBudget as number | undefined) || 8,
        meta: { curriculum: c.id, node: nid },
        files,
        onLog: say,
      });
    }
    const signal = ctl?.signal;
    for (let answers = 0; ; answers++) {
      job =
        job.status === 'question' && answers < 3
          ? await CL.answer(job, apiKey, 'Continue with sensible defaults and finish the pack (do not wait for me).', {
              onLog: say,
              signal,
            }) // i18n-ignore (the answer to Claude)
          : await CL.run(job, apiKey, { onLog: say, signal });
      if (job.status === 'done') {
        const p = job.pack;
        if (p && typeof p === 'object' && job.bundleFiles && Object.keys(job.bundleFiles).length)
          (p as Record<string, unknown>)._bundleFiles = job.bundleFiles;
        await CL.deleteJob(job.id);
        return p;
      }
      if (job.status === 'question' && answers < 3) continue;
      if (job.status === 'budget') {
        patchNode(c.id, nid, {
          status: 'paused',
          error: job.error,
          errorInfo: job.errorInfo ?? null,
          budgetHit: true,
          cost: CL.cost(job.usage, job.model),
        });
        say('💰 ' + (job.error ?? ''));
        return null;
      }
      // the job's own code (engine/claude.js errorInfo), else a stop or a failed call; kind: what aborted() reads
      const stopped = job.status === 'paused',
        info = (job.errorInfo ?? {}) as { code?: unknown; params?: unknown };
      throw Object.assign(
        NoemaError.fromInfo({ ...info, message: job.error || rt('roadmap.gen.noPack') }, stopped ? 'ai.job.stopped' : 'ai.api'),
        { kind: stopped ? 'aborted' : 'api' },
      );
    }
  }

  /** 💬 Prepare a step in the learner's Claude app (their Claude plan) instead of here: it waits in the queue the connector serves. */
  function toApp(c: Roadmap, nid: string, { auto = false }: { auto?: boolean } = {}): void {
    const cur = C.get(acc, c.id);
    const n = cur?.nodes[nid];
    if (!cur || !n || n.pack?.status === 'ready' || n.pack?.status === 'generating' || (shared() && SH.taken(cur, nid))) return;
    const k = key(c.id, nid);
    if (n.pack?.status === 'app') {
      unqueue(k); // queued already: keep its place (idempotent)
      return;
    }
    if (busy === k) ctl?.abort();
    n.pack = { ...(n.pack ?? {}), id: C.packId(cur, nid), status: 'app', queuedAt: inner.iso(), error: null, auto };
    n.reviewed ??= inner.iso();
    C.save(acc, cur);
    deps.cloud.push(acc); // the connector reads it from the cloud
    unqueue(k);
    emit();
  }
  /** 💬 Queue many steps for the Claude app at once (e.g. the whole map, for a night of scheduled runs), prerequisites first.
      which: 'all' | a number (the next N not prepared, in study order). review: false = the learner skips the review of these.
      Steps without chapters are left out (they are planned first); steps waiting for a review too, unless review is false. */
  function queueMany(c: Roadmap, which: number | string = 'all', { review = true }: { review?: boolean } = {}) {
    const cur = C.get(acc, c.id);
    if (!cur) return { queued: 0, needPlan: 0, needReview: 0 };
    const ord = [...new Set([...(cur.paths?.deep ?? []), ...C.order(cur)])].filter(id => cur.nodes[id]);
    const todo = ord.filter(id => {
      const s = cur.nodes[id]?.pack?.status;
      return s !== 'ready' && s !== 'generating' && s !== 'app' && !(shared() && SH.taken(cur, id));
    });
    const max = which === 'all' ? Infinity : Math.max(0, Number(which) || 0);
    let queued = 0,
      needPlan = 0,
      needReview = 0;
    const t0 = clock.now();
    for (const id of todo) {
      if (queued >= max) break;
      const n = cur.nodes[id];
      if (!n) continue;
      if (!n.chapters?.length || n.replan) {
        needPlan++;
        continue;
      }
      if (review && !n.reviewed && !cur.autoApprove) {
        needReview++;
        continue;
      }
      n.pack = { ...(n.pack ?? {}), id: C.packId(cur, id), status: 'app', queuedAt: isoAt(t0 + queued), error: null, auto: false }; // queue order = study order
      n.reviewed ??= inner.iso();
      queued++;
    }
    if (queued) {
      C.save(acc, cur);
      deps.cloud.push(acc);
      emit();
    }
    return { queued, needPlan, needReview };
  }
  /** Take a step back from the Claude app's queue. */
  function fromApp(c: Roadmap, nid: string): void {
    const cur = C.get(acc, c.id);
    const n = cur?.nodes[nid];
    if (!cur || n?.pack?.status !== 'app') return;
    n.pack = { ...n.pack, status: null, queuedAt: null };
    C.save(acc, cur);
    emit();
  }

  /** The learner opened a step that is not ready: build it now (ahead of the prefetch queue). */
  function request(c: Roadmap, nid: string, { resume = false, raiseBudget = 0 }: { resume?: boolean; raiseBudget?: number } = {}): void {
    if (c.provider === 'claudeapp') {
      toApp(c, nid);
      return;
    }
    if (raiseBudget) {
      const cur = C.get(acc, c.id);
      if (cur) {
        cur.nodeBudget = Math.max((cur.nodeBudget as number | undefined) || 8, raiseBudget);
        C.save(acc, cur);
      }
      if (deps.claude.available())
        deps.claude
          .jobs(acc)
          .then(js => {
            const j = js.find(x => x.kind === 'node' && x.subjectId === C.packId(c, nid));
            if (j) {
              j.budget = Math.max(j.budget, raiseBudget);
              deps.claude.saveJob(j);
            }
          })
          .catch((e: unknown) => {
            reporter.report('roadmaps.gen.raiseBudget', e, 'warning');
          });
    }
    if (resume) patchNode(c.id, nid, { status: 'queued', resume: true, error: null });
    {
      const cur = C.get(acc, c.id);
      const n = cur?.nodes[nid];
      if (cur && n && !n.reviewed) {
        n.reviewed = inner.iso();
        C.save(acc, cur);
      }
    }
    const k = key(c.id, nid);
    if (!priority.includes(k)) priority.unshift(k);
    kick();
    emit();
  }
  function stop(): void {
    ctl?.abort();
  }
  /** what start() listens to for its account: let go when the account changes */
  let offs: (() => void)[] = [];
  function start(a: string | null): void {
    if (shared()) SH.start(a);
    if (acc === a) return;
    for (const off of offs) off(); // the previous account's
    acc = a;
    kick();
    const offChange = C.onChange(() => {
      if (!busy) kick();
    });
    offs = [
      () => {
        offChange();
      },
      deps.onVisible(kick),
    ];
  }

  /* ---- "I already know this": a short placement test ---- */
  async function placementTest(c: Roadmap, nid: string): Promise<PlacementQuestion[]> {
    const n = c.nodes[nid];
    if (!n) return [];
    if (n.pack?.status === 'ready' && n.pack.id) {
      // free: questions from the step's own pack (📦 an attached subject may be a library one)
      const p = await deps.library.loadSubject(acc, n.pack.id).catch((e: unknown) => {
        reporter.report('roadmaps.gen.placementPack', e, 'info');
        return null;
      });
      const qs = packTest(isSubjectPack(p) ? p : null, deps.random, { yes: rt('roadmap.test.true'), no: rt('roadmap.test.false') });
      if (qs) return qs;
    }
    // the test talks to the learner: in their reply language, the step's terms in the Roadmap's language
    const lang = c.language ?? 'en';
    const own = LANG[lang] ?? lang;
    const r = llm.replyLang(acc);
    /* i18n-ignore-start (for the prompt) */
    const testLang =
      !r || llm.sameLang(r.code, c.language)
        ? own
        : `${r.name}; the step is studied in ${own}, so give its key terms in that form in parentheses${r.address ? `; address the learner with ${r.address}` : ''}`;
    /* i18n-ignore-end */
    const { data } = await llm.json<TestAnswer>({
      acc,
      provider: llm.pick(acc, c.provider),
      system: TEST_SYSTEM,
      prompt: placementTestPrompt(c, n, testLang),
      schema: S_TEST,
      name: 'submit_test',
      maxTokens: 8000,
      validate: d => validateTest(d),
    });
    return data.questions.map(q => ({ q: q.q, options: [...q.options], answer: q.answer, explain: q.explain ?? '' }));
  }
  function passTest(c: Roadmap, nid: string, score: number): boolean {
    if (score >= C.PASS) C.setMastered(acc, c, nid, 'test', { score });
    return score >= C.PASS;
  }

  return {
    finish,
    toApp,
    fromApp,
    queueMany,
    patchNode,
    acc: () => acc,
    start,
    request,
    stop,
    setPaused,
    paused,
    live,
    busy: () => busy,
    onChange: (f: () => void) => {
      listeners.add(f);
      return () => listeners.delete(f);
    },
    placementTest,
    passTest,
    kick,
    TAB,
  };
}
