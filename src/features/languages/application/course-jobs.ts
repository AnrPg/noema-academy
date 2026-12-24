/**
 * THE LANGUAGE COURSES THROUGH CLAUDE (docs/LANGUAGES.md §7.4, §10.1, §10.2): where an account course lives, the learner's
 * private refills of a library course, the language packages laid over a course, and the three ways a task is answered —
 * the Claude key on this device, the Claude app with the connector (its answers wait in an inbox the app polls), copy /
 * paste. The tasks themselves, their checks and merges are the course rules (engine/langcore.js P8, the same code as the
 * connector; `core` here) — this service only stores, fetches and runs them.
 *
 *   record   a:langcourse:<id> (synced): { id, origin: account | library, tasks, log, rev }
 *   content  an account course: IndexedDB (packs, `langcourse|<acc>|<id>`) + the private cloud file langs/<id>.json,
 *            written by this app only; a library course's refills: `langpatch|…` + langs/<id>.patch.json
 *   packages records a:langpack:<course>:<code> (synced, written by the connector), files langs/<course>.lang-<code>.json,
 *            cached on the device by the record's time (`langpack|<acc>|<course>:<code>`)
 *   inbox    a:langin:<course>:<seq> rows the connector writes; the app checks each answer again, merges it, then deletes it
 *
 * Device keys are never “<acc>|…”: those are the account's subject packs (engine/app/library.js importedPacks).
 */
import type { Clock, TimerHandle } from '../../../ports/clock.ts';
import type {
  CourseCloud,
  CourseDevice,
  CourseJobs,
  CourseLlm,
  LangCourseData,
  LangJobsCore,
  LangPackage,
  LangPackRecord,
  LangPatch,
  LangRecord,
  LangTask,
  MergedListener,
  PasteResult,
  RunOptions,
} from '../../../ports/lang-courses.ts';
import type { KeyValueStore } from '../../../ports/storage.ts';

export type * from '../../../ports/lang-courses.ts';

export interface CourseJobsDeps {
  /** reads this device's keys */
  readonly kv: KeyValueStore;
  /** writes and removes a synced key (the sync sends it) */
  readonly synced: { set(key: string, value: string): void; delete(key: string): void };
  readonly device: CourseDevice;
  readonly cloud: CourseCloud;
  readonly llm: CourseLlm;
  /** the built library courses (their language.json, typology and the common order, D13) */
  readonly library: () => Promise<readonly LangCourseData[]>;
  /** the course rules (loaded with the course runtime) */
  readonly core: () => LangJobsCore;
  readonly clock: Clock;
  /** the page is in front of the learner */
  readonly visible: () => boolean;
  /** a message of the catalog */
  readonly t: (key: string, params?: Readonly<Record<string, unknown>>) => string;
  /** an error's words for the learner */
  readonly errText: (e: unknown) => string;
  readonly toast: (message: string, ms: number) => void;
  /** a failure worth knowing that the learner need not see */
  readonly report: (e: unknown, where: string) => void;
}

const P = 'noema1:';
const WEEK = 7 * 864e5;
/** the device copy waits at most this long (a blocked IndexedDB never holds a course back) */
const DEVICE_WAIT = 4000;

const parse = (s: string | null | undefined): unknown => {
  if (s == null) return null;
  try {
    return JSON.parse(s) as unknown;
  } catch {
    return null; // a value that is not JSON (hand-edited): as if it were not there
  }
};
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const revOf = (x: unknown): number => (isObj(x) && typeof x['rev'] === 'number' ? x['rev'] : 0);
const msgOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export function courseJobs(d: CourseJobsDeps): CourseJobs {
  const recPrefix = (acc: string): string => `${P}${acc}:a:langcourse:`;
  const packPrefix = (acc: string, cid: string): string => `${P}${acc}:a:langpack:${cid}:`;
  const devKey = (acc: string, kind: string, cid: string): string => `${kind}|${acc}|${cid}`;
  const read = (k: string): unknown => {
    const r = d.kv.get(k);
    return r.ok ? parse(r.value) : null;
  };
  const keys = (prefix: string): string[] => {
    const r = d.kv.keys(prefix);
    return r.ok ? r.value : [];
  };
  const K = () => d.core().LANGJOBS.KIND;
  const peersFor = async (task: LangTask): Promise<readonly LangCourseData[]> => (task.kind === K().core ? d.library() : []);

  const getRec = (acc: string, cid: string): LangRecord | null => {
    const r = read(recPrefix(acc) + cid);
    return isObj(r) ? (r as unknown as LangRecord) : null;
  };
  const putRec = (acc: string, rec: LangRecord): void => {
    d.synced.set(recPrefix(acc) + rec.id, JSON.stringify(rec));
  };

  /* ---------- device + cloud storage of the content ---------- */
  const devGet = async (k: string): Promise<unknown> => {
    const wait: { timer: TimerHandle | null } = { timer: null };
    try {
      return await Promise.race([
        d.device.get(k),
        new Promise<null>(res => {
          wait.timer = d.clock.setTimeout(() => {
            res(null);
          }, DEVICE_WAIT);
        }),
      ]);
    } catch (e) {
      d.report(e, 'lang.jobs.device.get');
      return null;
    } finally {
      if (wait.timer) d.clock.clearTimeout(wait.timer);
    }
  };
  const devPut = async (k: string, v: unknown): Promise<void> => {
    try {
      await d.device.put(k, v);
    } catch (e) {
      d.report(e, 'lang.jobs.device.put');
    }
  };
  const cloudGet = async (path: string): Promise<unknown> => {
    try {
      return await d.cloud.get(path);
    } catch (e) {
      d.report(e, 'lang.jobs.cloud.get');
      return null;
    }
  };
  const cloudPut = async (path: string, v: unknown): Promise<void> => {
    try {
      await d.cloud.put(path, v);
    } catch (e) {
      d.report(e, 'lang.jobs.cloud.put');
    }
  };

  async function loadContent(acc: string, cid: string): Promise<LangCourseData> {
    const rec = getRec(acc, cid);
    let data = await devGet(devKey(acc, 'langcourse', cid));
    if (d.cloud.signedIn(acc) && (!data || (rec && revOf(data) < (rec.rev ?? 0)))) {
      const c = await cloudGet(`langs/${cid}.json`);
      if (c && (!data || revOf(c) > revOf(data))) {
        data = c;
        await devPut(devKey(acc, 'langcourse', cid), data);
      }
    }
    if (!isObj(data)) throw new Error(d.t(d.cloud.signedIn(acc) ? 'lang.claude.notHereCloud' : 'lang.claude.notHereSignIn'));
    return data as unknown as LangCourseData;
  }
  async function saveContent(acc: string, rec: LangRecord, data: LangCourseData): Promise<void> {
    await devPut(devKey(acc, 'langcourse', rec.id), data);
    if (d.cloud.signedIn(acc)) await cloudPut(`langs/${rec.id}.json`, data);
    rec.rev = data.rev ?? 0;
    putRec(acc, rec);
  }
  async function loadPatch(acc: string, cid: string): Promise<LangPatch> {
    let p = await devGet(devKey(acc, 'langpatch', cid));
    if (d.cloud.signedIn(acc)) {
      const c = await cloudGet(`langs/${cid}.patch.json`);
      if (c && (!p || revOf(c) > revOf(p))) {
        p = c;
        await devPut(devKey(acc, 'langpatch', cid), p);
      }
    }
    return isObj(p) ? (p as unknown as LangPatch) : d.core().langEmptyPatch(cid);
  }
  async function savePatch(acc: string, patch: LangPatch): Promise<void> {
    await devPut(devKey(acc, 'langpatch', patch.course), patch);
    if (d.cloud.signedIn(acc)) await cloudPut(`langs/${patch.course}.patch.json`, patch);
  }
  /** The content a task of this record works on: the account course, or a library course with the learner's patch. */
  async function contentFor(acc: string, rec: LangRecord): Promise<{ data: LangCourseData; patch?: LangPatch }> {
    if (rec.origin === 'account') return { data: await loadContent(acc, rec.id) };
    const lib = (await d.library()).find(x => x.course.id === rec.id);
    if (!lib) throw new Error(d.t('lang.claude.libMissing', { id: rec.id }));
    const patch = await loadPatch(acc, rec.id);
    return { data: d.core().langApplyPatch(JSON.parse(JSON.stringify(lib)) as LangCourseData, patch), patch };
  }

  /* ---------- §10.2 the learner's language packages ---------- */
  function packRecords(acc: string, cid: string): LangPackRecord[] {
    const out: LangPackRecord[] = [];
    for (const k of keys(packPrefix(acc, cid))) {
      const r = read(k);
      if (isObj(r) && typeof r['code'] === 'string' && r['code']) out.push(r as unknown as LangPackRecord);
    }
    return out.sort((a, b) => a.code.localeCompare(b.code));
  }
  /** acc|course → the packages laid over the open course (again after a merge rebuilds it) */
  const loaded = new Map<string, LangPackage[]>();
  async function loadPack(acc: string, cid: string, r: LangPackRecord): Promise<LangPackage | null> {
    const k = devKey(acc, 'langpack', `${cid}:${r.code}`),
      c = await devGet(k),
      have = isObj(c) && isObj(c['pkg']) ? (c['pkg'] as unknown as LangPackage) : null;
    if (have && isObj(c) && c['at'] === r.at) return have;
    if (d.cloud.signedIn(acc)) {
      const p = await cloudGet(r.path ?? d.core().langPackPath(cid, r.code));
      if (isObj(p) && p['code'] === r.code) {
        await devPut(k, { at: r.at, pkg: p });
        return p as unknown as LangPackage;
      }
    }
    return have; // offline: the copy this device has
  }
  const applyPacks = (data: LangCourseData, pk: readonly LangPackage[]): LangCourseData =>
    pk.reduce((x, p) => {
      try {
        return d.core().langApplyPackage(x, p);
      } catch (e) {
        d.report(e, 'lang.jobs.package');
        return x;
      }
    }, data);
  async function withPackages(acc: string, cid: string, data: LangCourseData): Promise<LangCourseData> {
    const rs = packRecords(acc, cid);
    const pk = rs.length
      ? (
          await Promise.all(
            rs.map(r =>
              loadPack(acc, cid, r).catch((e: unknown) => {
                d.report(e, 'lang.jobs.package.load');
                return null;
              }),
            ),
          )
        ).filter((x): x is LangPackage => !!x)
      : [];
    loaded.set(acc + '|' + cid, pk);
    return applyPacks(data, pk);
  }
  async function removePackage(acc: string, cid: string, code: string, beforePush?: () => void): Promise<void> {
    d.synced.delete(packPrefix(acc, cid) + code);
    await devPut(devKey(acc, 'langpack', `${cid}:${code}`), null);
    beforePush?.();
    if (d.cloud.signedIn(acc)) {
      await d.cloud.push(acc).catch((e: unknown) => {
        d.report(e, 'lang.jobs.package.push');
      });
      await d.cloud.remove([d.core().langPackPath(cid, code)]).catch((e: unknown) => {
        d.report(e, 'lang.jobs.package.delete');
      });
    }
  }

  /* ---------- merges ---------- */
  const listeners = new Set<MergedListener>();
  /** Apply one checked answer and store everything → the log line. */
  async function applyAndSave(
    acc: string,
    rec: LangRecord,
    ctx: { data: LangCourseData; patch?: LangPatch },
    task: LangTask,
    ans: unknown,
  ): Promise<string> {
    const line = d.core().applyLangAnswer(rec, ctx.data, task, ans, { patch: ctx.patch ?? null });
    if (ctx.patch) {
      await savePatch(acc, ctx.patch);
      putRec(acc, rec);
    } else await saveContent(acc, rec, ctx.data);
    for (const f of [...listeners]) {
      try {
        f(acc, rec.id, ctx.data);
      } catch (e) {
        d.report(e, 'lang.jobs.merged');
      }
    }
    return line;
  }

  /* ---------- the three ways ---------- */
  async function runTask(acc: string, cid: string, taskId: string, o: RunOptions = {}): Promise<string> {
    const log = o.onLog ?? (() => undefined);
    const rec = getRec(acc, cid),
      task = rec ? d.core().langTaskById(rec, taskId) : null;
    if (!rec || !task) throw new Error(d.t('lang.claude.taskClosed'));
    const ctx = await contentFor(acc, rec),
      peers = await peersFor(task);
    const sp = d.core().langTaskSpec(rec, ctx.data, task, { peers });
    log(`✨ ${sp.title}…`);
    const data = await d.llm.json({
      acc,
      system: sp.system,
      prompt: sp.prompt,
      schema: sp.schema,
      signal: o.signal,
      validate: x => d.core().checkLangAnswer(rec, ctx.data, task, x, { peers }),
      onRepair: errs => {
        log('↻ ' + d.t('lang.claude.fixes', { n: errs.length }));
      },
    });
    const line = await applyAndSave(acc, rec, ctx, task, data);
    log('✓ ' + line);
    return line;
  }
  async function runQueue(acc: string, cid: string, o: RunOptions & { readonly max?: number } = {}): Promise<number> {
    const log = o.onLog ?? (() => undefined),
      max = o.max ?? 999;
    let n = 0;
    for (; n < max; n++) {
      if (o.signal?.aborted) break;
      const t = d.core().langNext(getRec(acc, cid) ?? { id: cid, tasks: [] });
      if (!t || t.error) break;
      try {
        await runTask(acc, cid, t.id, o);
      } catch (e) {
        log('⚠️ ' + t.id + ': ' + d.errText(e));
        const rec = getRec(acc, cid),
          x = rec ? d.core().langTaskById(rec, t.id) : null;
        if (rec && x && !o.signal?.aborted) {
          const coded = e as { code?: unknown; params?: Record<string, unknown> };
          x.status = 'refused';
          x.error = msgOf(e).slice(0, 300);
          x.errorInfo = typeof coded.code === 'string' ? { code: coded.code, params: coded.params ?? {} } : null;
          putRec(acc, rec);
        }
        if (/key|credit|401|Stopped/i.test(msgOf(e))) break;
      }
    }
    return n;
  }
  async function copyTask(acc: string, cid: string, taskId: string): Promise<string> {
    const rec = getRec(acc, cid),
      task = rec ? d.core().langTaskById(rec, taskId) : null;
    if (!rec || !task) throw new Error(d.t('lang.claude.taskClosedCopy'));
    const ctx = await contentFor(acc, rec);
    return d.core().langTaskText(rec, ctx.data, task, { mode: 'paste', peers: await peersFor(task) });
  }
  async function paste(acc: string, cid: string, taskId: string, text: string): Promise<PasteResult> {
    const rec = getRec(acc, cid),
      task = rec ? d.core().langTaskById(rec, taskId) : null;
    if (!rec || !task) return { errors: [d.t('lang.claude.taskClosedCopy')] };
    let ans: unknown;
    try {
      ans = d.llm.parseJSON(text);
    } catch {
      return { errors: [d.t('lang.claude.notJSON')] }; // the learner's paste is not JSON: they are told
    }
    const ctx = await contentFor(acc, rec),
      errs = d.core().checkLangAnswer(rec, ctx.data, task, ans, { peers: await peersFor(task) });
    if (errs.length) return { errors: errs };
    return { ok: true, line: await applyAndSave(acc, rec, ctx, task, ans) };
  }

  /* ---------- 💬 the connector's answers ---------- */
  let chain: Promise<number> = Promise.resolve(0);
  async function poll1(acc: string, only: string | null): Promise<number> {
    const IN = d.core().LANGJOBS.IN,
      listing = d.cloud.signedIn(acc) ? d.cloud.rows(IN) : null;
    if (!listing) return 0;
    let n = 0;
    try {
      const rows = [...(await listing)].filter(r => !only || r.key.startsWith(IN + only + ':')).sort((a, b) => a.key.localeCompare(b.key));
      if (!rows.length) return 0;
      await d.cloud.pull(acc).catch((e: unknown) => {
        d.report(e, 'lang.jobs.poll.pull'); // the newest record (another device may have merged some of them)
      });
      const ctxs: Record<string, { data: LangCourseData; patch?: LangPatch }> = {},
        done: string[] = [];
      for (const r of rows) {
        const cid = r.key.slice(IN.length).split(':')[0] ?? '',
          e = parse(r.value),
          rec = getRec(acc, cid);
        if (!rec || !isObj(e)) {
          if (!isObj(e) || d.clock.now() - (Date.parse(r.updated_at ?? '') || 0) > WEEK) done.push(r.key);
          continue;
        }
        const task = d.core().langTaskById(rec, String(e['task']));
        if (!task) {
          done.push(r.key); // merged already (here or on another device)
          continue;
        }
        try {
          const ctx = (ctxs[cid] ??= await contentFor(acc, rec));
          const errs = d.core().checkLangAnswer(rec, ctx.data, task, e['data'], { peers: await peersFor(task) });
          if (errs.length) {
            d.report(new Error('answer refused: ' + errs.slice(0, 3).join('; ')), 'lang.jobs.poll.refused');
            task.status = 'refused';
            task.error = errs.slice(0, 5).join('; ');
            task.errorInfo = null;
            putRec(acc, rec);
          } else {
            await applyAndSave(acc, rec, ctx, task, e['data']);
            n++;
          }
          done.push(r.key);
        } catch (x) {
          d.report(x, 'lang.jobs.poll.merge');
        }
      }
      if (n)
        await d.cloud.push(acc).catch((x: unknown) => {
          d.report(x, 'lang.jobs.poll.push'); // the records reach the cloud before their answers leave the inbox
        });
      for (const k of done)
        await d.cloud.drop(k).catch((x: unknown) => {
          d.report(x, 'lang.jobs.poll.drop');
        });
      if (n) d.toast('✨ ' + d.t('lang.claude.merged', { n }), 3500);
    } catch (x) {
      d.report(x, 'lang.jobs.poll');
    }
    return n;
  }
  /** One poll at a time: a second call waits for the running one, then looks again. */
  const poll = (acc: string, o: { readonly only?: string | null } = {}): Promise<number> =>
    (chain = chain.catch(() => 0).then(() => poll1(acc, o.only ?? null)));
  let timer: TimerHandle | null = null;
  function startPolling(acc: string): void {
    if (timer) d.clock.clearTimeout(timer);
    const waiting = (): boolean =>
      records(acc).some(r => {
        const w = d.core().langWork(r);
        return w.queued.length > 0 || w.claimed.length > 0;
      });
    const loop = async (): Promise<void> => {
      try {
        if (d.visible() && waiting()) await poll(acc);
      } catch (e) {
        d.report(e, 'lang.jobs.polling');
      }
      timer = d.clock.setTimeout(() => void loop(), 20000);
    };
    timer = d.clock.setTimeout(() => void loop(), 1500);
  }
  function records(acc: string): LangRecord[] {
    const out: LangRecord[] = [],
      F = d.core().LANGJOBS.FORMAT;
    for (const k of keys(recPrefix(acc))) {
      const r = read(k);
      if (isObj(r) && r['format'] === F) out.push(r as unknown as LangRecord);
    }
    return out.sort((a, b) => (b.updated ?? '').localeCompare(a.updated ?? ''));
  }

  /* ---------- for the loader ---------- */
  const quietPoll = async (acc: string, cid: string): Promise<void> => {
    await poll(acc, { only: cid }).catch((e: unknown) => {
      d.report(e, 'lang.jobs.poll');
    });
  };

  return {
    records,
    getRec,
    putRec,
    loadContent,
    saveContent,
    loadPatch,
    savePatch,
    libraryData: () => d.library(),
    packRecords,
    withPackages,
    withLoadedPackages: (acc, cid, data) => applyPacks(data, loaded.get(acc + '|' + cid) ?? []),
    removePackage,
    runTask,
    runQueue,
    copyTask,
    paste,
    poll,
    startPolling,
    async loadCourse(acc, cid) {
      await quietPoll(acc, cid);
      return withPackages(acc, cid, await loadContent(acc, cid));
    },
    async withPatch(acc, cid, data) {
      const withPk = await withPackages(acc, cid, data); // the learner's language packages first (§10.2), then the refills
      const rec = getRec(acc, cid);
      if (!rec || rec.origin !== 'library') return withPk; // no refills yet: the course as built
      await quietPoll(acc, cid);
      return d.core().langApplyPatch(withPk, await loadPatch(acc, cid));
    },
    async create(acc, o) {
      const made = d.core().langNewCourse({ ...o, library: await d.library() });
      await saveContent(acc, made.record, made.data);
      if (d.cloud.signedIn(acc))
        await d.cloud.push(acc).catch((e: unknown) => {
          d.report(e, 'lang.jobs.create.push');
        });
      return made;
    },
    queueRefill(acc, course, learner, code, fn) {
      const rec = getRec(acc, course.id) ?? d.core().langLibraryRecord(course);
      const t = d.core().langQueue(rec, K().refill, d.core().langRefillRequest(course, learner, code, fn));
      putRec(acc, rec);
      return t;
    },
    message: (rec, count) => d.core().langMessage(rec, count ? { count } : undefined),
    hasKey: acc => d.llm.hasKey(acc),
    signedIn: acc => d.cloud.signedIn(acc),
    onMerged(f) {
      listeners.add(f);
      return () => {
        listeners.delete(f);
      };
    },
  };
}
