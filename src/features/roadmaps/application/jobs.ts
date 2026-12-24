/* noema-academy — curriculum work done outside the app by the learner's own Claude (docs/CURRICULUM.md §7): the tasks, their
   checks and texts are the domain's (domain/jobs.ts, work.ts, inbox.ts); here an answer applied to a record, the Roadmap as it
   will be once the inbox is applied (the connector works on it), and the app's side: the inbox polled and applied, pasted
   answers, a step's bundle for a Claude chat, the package Claude made, and the learner's decision on a restructuring.
   Published as NoemaCore.roadmaps.jobs (window.NoemaCurJobs keeps the older callers' API). */
import { NoemaError } from '../../../kernel/errors.ts';
import { err, ok } from '../../../kernel/result.ts';
import type { TimerHandle } from '../../../ports/clock.ts';
import type { JsonObject } from '../../../ports/roadmap-world.ts';
import type { AuditResult, BuildingRoadmap, DagResult, ExpandResult, PlanResult } from '../domain/curriculum.ts';
import { isSubjectPack } from '../domain/editing.ts';
import { addChapters, chaptersProblems, checkLanguages, setLanguages } from '../domain/chapters.ts';
import { claimExpired, claimKey, CLAIM, LEASE, leaseOf, WAIT } from '../domain/claims.ts';
import { downloadsOf as downloads } from '../domain/work.ts';
import { packId } from '../domain/graph.ts';
import { checkI18n, setI18n } from '../domain/i18n.ts';
import {
  extend as extendIn,
  extendProblems,
  IN,
  inboxKey as keyOf,
  inboxSeq,
  KINDS,
  link as linkIn,
  linkProblems,
  merged as mergedIn,
  propose as proposeIn,
  proposeProblems,
  readyForApp,
  asChaptersEntry,
  asExtendEntry,
  asLinkEntry,
  asRestructureEntry,
  type Entry,
  type ExtendEntry,
  type LinkEntry,
  type RestructureEntry,
} from '../domain/inbox.ts';
import {
  attachTo as attach,
  byId,
  checkAnswer,
  growMessage,
  message,
  next,
  spec,
  stepSpec,
  stepText,
  taskLabel,
  taskText,
  type AnswerTask,
  type AttachEntry,
  type LocalesOf,
  type StepTask,
} from '../domain/jobs.ts';
import type { KvRow, Roadmap, Step } from '../domain/model.ts';
import type { BridgeLike } from '../../bridges/domain/lookup.ts';
import type { PackBundle, PackLike, ProgressState, TranslationLike } from '../domain/restructure.ts';
import { remoteOf, type StepRow } from '../domain/share.ts';
import { textsOr, type Translate } from '../domain/texts.ts';
import {
  BATCH,
  BATCH_FILES,
  GRAPH,
  isApp,
  member,
  needsPlan,
  planBatch,
  planGen,
  prepared,
  savedSince,
  settle as settleIn,
  work,
  type PackMeta,
} from '../domain/work.ts';
import type { RoadmapEventLog, RoadmapPacks } from './ports.ts';
import { applyProposal, declineProposal } from './restructure.ts';
import { must, plainErr, refusal, logged, type ServiceDeps } from './services.ts';

export interface JobsDeps extends ServiceDeps {
  /** the learning log's Roadmap events (a restructuring the learner approves is one); absent: no decisions here (the connector) */
  events?: RoadmapEventLog | undefined;
}
export interface SettleOptions {
  claims?: readonly KvRow[];
  packs?: readonly KvRow[];
  remote?: readonly StepRow[] | null;
  me?: string | null;
  now?: number;
  lease?: number;
  wait?: number;
}
/** The app's state of the inbox (the map's “Claude app” panel reads it). */
interface AppState {
  acc: string | null;
  timer: TimerHandle | null;
  last: number | null;
  error: string | null;
  busy: boolean;
  staleSeen: boolean;
  buildAt: number;
}

/** The refusal of an entry that has not the shape of its kind (JSON from the cloud): it waits like a refused one. */
const NOT_SHAPE = 'not an entry of its kind';
/** The steps a task plans ([] for a map task). */
const idsOf = (t: AnswerTask): readonly string[] => (t.kind === 'plan' ? t.ids : []);

export function createJobs(deps: JobsDeps) {
  const C = () => deps.curriculum(),
    W = deps.world;
  const rt: Translate = (k, p) => textsOr(deps.texts?.()?.t)(k, p);
  const errW = (e: unknown): string => deps.texts?.()?.err(e) ?? plainErr(e);
  const refuse = refusal(rt);
  const now = () => deps.clock.now();
  const schemaCheck = (schema: unknown, data: unknown): string[] => must(W.llm().check(schema, data));
  const locales: LocalesOf = (lang, scope) => W.content()?.requiredLocales(lang, scope) ?? null;
  const check = (c: Roadmap, t: AnswerTask, data: unknown): string[] => checkAnswer(c, t, data, schemaCheck);

  /** The queue as it really is (the connector works on this). claims: KV rows a:curclaim:<cid>:* · packs: KV rows a:packmeta:* ·
      remote: 👥 rows of noema_curriculum_steps (a shared curriculum) */
  function settle(
    c: Roadmap,
    { claims = [], packs = [], remote = null, me = null, now: at = now(), lease = LEASE, wait = WAIT }: SettleOptions = {},
  ): Roadmap {
    const rem = remote && c.shared && !c.shared.ended ? (remoteOf(remote, me, at) as unknown as Roadmap['remote']) : null;
    return settleIn(c, { claims, packs, remote: rem ?? null, now: at, lease, wait });
  }
  const logApp = (c: Roadmap, m: string): void => {
    (c.log ??= []).push({ t: now(), m, via: 'claude-app' }); // via: what the Claude app did (the words depend on the language)
  };
  /** Apply a checked answer to the curriculum (mutates it) → a log line. */
  function apply(r: Roadmap, t: AnswerTask, data: unknown): string {
    const c = r as BuildingRoadmap; // every Roadmap the Claude app works on was made by the builder (its blank record)
    let line = '';
    if (t.kind === 'dag') {
      line = C().applyDag(c, data as DagResult);
      c.stage = 'audit';
    } else if (t.kind === 'audit') {
      line = C().applyAudit(c, data as AuditResult);
      c.stage = 'expand';
    } else if (t.kind === 'expand') {
      C().applyExpansion(c, data as ExpandResult);
      line = C().expandLine(data as ExpandResult);
      c.stage = 'plan';
      const g = typeof c['goalId'] === 'string' ? c.nodes[c['goalId']] : undefined;
      c.title = (g?.['goalTitle'] as string | undefined) || c.title || c.goal || '';
    } else {
      C().applyPlans(c, data as PlanResult);
      line =
        '   ✓ ' +
        rt('roadmap.jobs.planned', {
          list: idsOf(t)
            .map(i => c.nodes[i]?.title)
            .filter(Boolean)
            .join(', '),
        });
    }
    if (isApp(c) && !(GRAPH as readonly string[]).includes(c.stage)) {
      readyForApp(c);
      if (c.stage === 'plan' && !Object.values(c.nodes).some(needsPlan)) c.stage = 'done';
    }
    logApp(c, '💬 ' + rt('roadmap.jobs.log', { kind: t.kind, line: line.replace(/^\s*/, '') }));
    return line;
  }
  /** 📦 What an attached subject changes on its step. */
  const attachTo = (c: Roadmap, n: Step, e: AttachEntry): void => {
    attach(c, n, e, now());
  };
  /** The curriculum as it will be once the app has applied the answers still in the inbox (the connector works on this). */
  const merged = (c: Roadmap, rows: readonly KvRow[]): Roadmap =>
    mergedIn(c, rows, {
      now: now(),
      answer: (cc, e) => {
        const t = byId(cc, e.task);
        if (t && !check(cc, t, e['data']).length) apply(cc, t, e['data']);
      },
      assign: (cc, e) => {
        const n = typeof e['nid'] === 'string' ? cc.nodes[e['nid']] : undefined;
        if (n && !C().Edit.cannotAssign(cc, n)) attachTo(cc, n, e as AttachEntry);
      },
    });
  /** Add the part (mutates c; check extendProblems first). */
  function extend(c: Roadmap, e: ExtendEntry): true {
    extendIn(c, e, now());
    logApp(c, '🌱 ' + rt('roadmap.jobs.partAdded', { title: e.part?.title ?? '', n: Object.keys(e.nodes ?? {}).length }));
    return true;
  }
  /** Apply the links (mutates c; check linkProblems first) → { added, removed } */
  function link(c: Roadmap, e: LinkEntry): { added: number; removed: number } {
    const r = linkIn(c, e);
    logApp(c, '🔗 ' + rt('roadmap.jobs.linksAdded', r));
    return r;
  }
  /** 🪜 A restructuring proposal (noema_restructure_levels): kept on the Roadmap for the learner to decide (mutates c). */
  function propose(c: Roadmap, e: RestructureEntry) {
    const p = proposeIn(c, e);
    logApp(c, '🪜 ' + rt('roadmap.jobs.proposed'));
    return p;
  }
  const inboxKey = (cid: string, seq?: string): string => keyOf(cid, seq || inboxSeq(now(), Math.random().toString(36).slice(2, 6)));
  const replyLang = () => {
    try {
      return W.llm().replyLang();
    } catch (e) {
      W.warn('roadmap.jobs.replyLang', e); // no AI helpers here: Claude writes in English
      return null;
    }
  };

  /* ======================= in the app: the inbox, pasted answers, step bundles and packages ======================= */
  const S: AppState = { acc: null, timer: null, last: null, error: null, busy: false, staleSeen: false, buildAt: 0 };
  const listeners = new Set<(a: unknown) => void>();
  const toast = (m: string, ms?: number): void => {
    W.library().toast(m, ms);
  };
  const notice = (m: string, ms?: number): void => {
    W.library().notice(m, ms);
  }; // 🔔 news: a toast, or the bell when more would stack up
  const warn = (where: string) => (e: unknown) => {
    W.warn(where, e);
  };
  /** A step the connector saved: get the pack from the cloud (and its pictures) and mark the step ready. */
  async function finishStep(acc: string, c: Roadmap, e: { nid: string; packId: string; version?: string | null }): Promise<boolean> {
    const n = c.nodes[e.nid];
    if (!n) return false;
    if (n.pack?.assigned) return false; // 📦 the learner attached their own subject to this step since — it is not replaced
    if (n.pack?.status === 'ready' && n.pack.id === e.packId && (!e.version || n.pack.version === e.version)) return false;
    const pack = must(await W.library().getPackById(acc, e.packId));
    if (!isSubjectPack(pack)) throw refuse('input.invalid', 'roadmap.jobs.notPack');
    await C().Gen.finish(c, e.nid, pack, { stored: true, via: 'claude-app' });
    notice('🧭 ' + rt('roadmap.jobs.stepReady', { title: n.title }), 4000);
    return true;
  }
  /** 🛡 Is this tab older than the website (build.json, written by tools/build.py site)? An old tab may not know what the
      connector writes now, and deleting what it does not understand loses it — so it leaves the inbox alone and reloads
      the next time it comes back to the front. Not off http(s) or without a commit (no build.json): never stale. */
  async function stale(): Promise<boolean> {
    const P = W.page(),
      b = P.build();
    if (!b.commit || !b.http) return false;
    if (S.staleSeen) return true;
    if (S.buildAt && now() - S.buildAt < 60000) return false;
    S.buildAt = now();
    const got = await P.fetchJson('build.json');
    if (!got.ok) {
      W.warn('roadmap.jobs.stale', got.error); // offline: this tab is taken as current
      return false;
    }
    const live = got.value as { commit?: string } | null;
    if (!live?.commit || live.commit === b.commit) return false;
    S.staleSeen = true;
    toast('🔄 ' + rt('roadmap.jobs.newVersion'), 8000);
    P.onVisible(() => {
      P.reload();
    });
    return true;
  }
  const age = (r: { updated_at?: string }): number => now() - (Date.parse(r.updated_at ?? '') || 0);
  /** Fetch the answers waiting in the cloud, check and apply them, delete them. → how many were applied */
  async function poll(acc: string | null = S.acc): Promise<number> {
    const CL = W.cloud();
    if (!acc || S.busy || !CL?.user()) return 0;
    S.busy = true;
    let n = 0;
    try {
      const rows = must(await CL.kvRows(IN)).sort((a, b) => a.key.localeCompare(b.key));
      S.last = now();
      S.error = null;
      if (rows.length && (await stale())) return 0; // 🛡 an old tab: the inbox waits for the new build
      if (rows.length) {
        // apply the answers to the newest copy of each curriculum, not to an older one on this device; no sync → they wait in the inbox for the next poll
        const pulled = await CL.pull(acc);
        if (!pulled.ok) {
          S.error = errW(pulled.error);
          return 0;
        }
      }
      const done: string[] = [];
      let steps = 0;
      for (const r of rows) {
        const cid = r.key.slice(IN.length).split(':')[0] ?? '';
        let e: Entry;
        try {
          e = JSON.parse(r.value) as Entry;
        } catch {
          done.push(r.key); // not an entry: it can never be applied
          continue;
        }
        const c = C().get(acc, cid),
          a = age(r);
        if (!c) {
          if (a > 7 * 864e5) done.push(r.key);
          continue; // not on this device (yet)
        }
        if (!e.task && !(KINDS as readonly unknown[]).includes(e.kind)) {
          if (a > 30 * 864e5) done.push(r.key);
          continue; // 🛡 a kind this build does not know: never deleted unread (a task's answer names its task)
        }
        try {
          if (e.kind === 'step') {
            if (
              await finishStep(acc, c, {
                nid: String(e['nid']),
                packId: String(e['packId']),
                version: (e['version'] as string | null | undefined) ?? null,
              })
            ) {
              n++;
              steps++;
            }
          } else if (e.kind === 'assign') {
            // 📦 Claude saved a subject for a step the learner named: it teaches that step from now on
            const res = await C().Edit.assign(acc, cid, String(e['nid']), String(e['packId']), {
              from: (e['from'] as string | undefined) || 'claude',
            });
            if ('error' in res) {
              if (res.code === 'notInLibrary' && a < 864e5) continue; // its card has not synced yet: next time
              toast('📦 ' + res.error, 5000);
            } else {
              n++;
              notice(
                '📦 ' +
                  rt('roadmap.jobs.attached', {
                    subject: (e['title'] as string | undefined) || String(e['packId']),
                    step: C().get(acc, cid)?.nodes[String(e['nid'])]?.title || String(e['nid']),
                    replan: res.replan ? 'yes' : 'no',
                  }),
                5000,
              );
            }
          } else if (e.kind === 'i18n') {
            // 🌐 Claude translated the Roadmap's own words (titles, learning goals, chapters) with its steps' packs
            const loc = String(e['locale']);
            const errs = checkI18n(c, loc, e['data']);
            if (!errs.length) {
              setI18n(c, loc, e['data'] as Record<string, unknown>, now());
              C().save(acc, c);
              n++;
            } else {
              W.warn('roadmap.jobs.i18n', new NoemaError('input.invalid', 'translation refused: ' + errs.join('; ')));
              if (a < 7 * 864e5) continue; // 🛡 e.g. a step this copy does not have yet: try again later, never lose it at once
            }
          } else if (e.kind === 'extend') {
            // 🌱 Claude added a new part to the Roadmap, joined to steps already on it
            const x = asExtendEntry(e);
            const errs = x ? extendProblems(c, x) : [NOT_SHAPE];
            if (x && !errs.length) {
              extend(c, x);
              C().save(acc, c);
              n++;
              notice('🌱 ' + rt('roadmap.jobs.partAdded', { title: x.part?.title ?? '', n: Object.keys(x.nodes ?? {}).length }), 5000);
            } else if (errs[0] !== 'applied') {
              W.warn('roadmap.jobs.extend', new NoemaError('input.invalid', 'part refused: ' + errs.join('; ')));
              if (a < 7 * 864e5) continue; // 🛡 e.g. this copy has not got a step it links to yet: try again later
            }
          } else if (e.kind === 'link') {
            // 🔗 Claude linked steps already on the map (a prepared step keeps its subject and progress)
            const x = asLinkEntry(e);
            const errs = x ? linkProblems(c, x) : [NOT_SHAPE];
            if (x && !errs.length) {
              const lr = link(c, x);
              C().save(acc, c);
              n++;
              notice('🔗 ' + rt('roadmap.jobs.linksAdded', lr), 5000);
            } else if (errs[0] !== 'applied') {
              W.warn('roadmap.jobs.link', new NoemaError('input.invalid', 'links refused: ' + errs.join('; ')));
              if (a < 7 * 864e5) continue; // 🛡 e.g. this copy has not got a step yet: try again later
            }
          } else if (e.kind === 'restructure') {
            // 🪜 Claude proposes a new arrangement by level: it waits for the learner's decision (App.decide)
            const x = asRestructureEntry(e);
            const errs = x ? proposeProblems(c, x) : [NOT_SHAPE];
            if (x && !errs.length) {
              propose(c, x);
              C().save(acc, c);
              n++;
              notice('🪜 ' + rt('roadmap.levels.proposal.notice', { title: C().shownTitle(c) }), 8000);
            } else if (errs[0] !== 'applied') {
              W.warn('roadmap.jobs.restructure', new NoemaError('input.invalid', 'proposal refused: ' + errs.join('; ')));
              if (a < 7 * 864e5) continue; // 🛡 e.g. a step this copy does not have yet: try again later
            }
          } else if (e.kind === 'chapters') {
            // 📑 Claude added chapters to a step (a prepared one too: its subject, links and progress stay)
            const x = asChaptersEntry(e);
            const errs = x ? chaptersProblems(c, x) : [NOT_SHAPE];
            if (x && !errs.length) {
              const added = addChapters(c, x.nid, x.chapters, Date.parse(x.at) || now());
              logApp(c, '📑 ' + rt('roadmap.jobs.chaptersAdded', { step: c.nodes[x.nid]?.title || x.nid, n: added.length }));
              C().save(acc, c);
              n++;
              notice('📑 ' + rt('roadmap.jobs.chaptersAdded', { step: C().shownNode(c, x.nid)?.title || x.nid, n: added.length }), 5000);
            } else if (errs[0] !== 'applied') {
              W.warn('roadmap.jobs.chapters', new NoemaError('input.invalid', 'chapters refused: ' + errs.join('; ')));
              if (a < 7 * 864e5) continue; // 🛡 e.g. a step this copy does not have yet: try again later
            }
          } else if (e.kind === 'languages') {
            // 🌐 Claude set the languages of the Roadmap (which translations and 文A pairs its packs get)
            const lr = checkLanguages(c, e['data']);
            if (lr.value) {
              if (setLanguages(c, lr.value, (e['at'] as string | undefined) ?? '')) {
                C().save(acc, c);
                n++;
              }
            } else W.warn('roadmap.jobs.languages', new NoemaError('input.invalid', 'languages refused: ' + lr.errors.join('; ')));
          } else {
            const t = byId(c, e.task); // null: applied already (an earlier check) — or out of date
            // 🛡 an answer is never deleted unread: one for steps this copy does not have yet (a new part still on its way) or one
            // this copy cannot take yet waits, like the other kinds — it was deleted at once, so a plan batch could be lost
            const pending = (/^plan:([^@]+)/.exec(e.task ?? '')?.[1] ?? '')
              .split(',')
              .filter(Boolean)
              .some(i => !c.nodes[i]);
            if (t) {
              const errs = check(c, t, e['data']);
              if (!errs.length) {
                apply(c, t, e['data']);
                C().save(acc, c);
                n++;
              } else {
                W.warn('roadmap.jobs.answer', new NoemaError('input.invalid', 'answer refused: ' + errs.join('; ')));
                if (a < 7 * 864e5) continue;
              }
            } else if (pending && a < 7 * 864e5) continue;
          }
          done.push(r.key);
        } catch (x) {
          W.warn('roadmap.jobs.poll', x);
          S.error = errW(x);
        }
      }
      // a queued step whose subject is saved already — its answer was handled on another device, then an older copy of the
      // curriculum put the step back in the queue: finish it here, so it is not prepared a second time
      for (const c of C().list(acc))
        for (const [nid, nd] of Object.entries(c.nodes)) {
          if (nd.pack?.status !== 'app') continue;
          const pid = packId(c, nid),
            meta = C().kvGet<PackMeta | null>(acc, 'packmeta:' + pid, null);
          if (!savedSince(c, nid, meta)) continue;
          try {
            if (await finishStep(acc, c, { nid, packId: pid, version: meta?.version || null })) {
              n++;
              steps++;
            }
          } catch (x) {
            W.warn('roadmap.jobs.poll', x);
            S.error = errW(x);
          }
        }
      // the changed curricula reach the cloud BEFORE their answers leave the inbox: the connector always sees one or the other
      if (n) must(await CL.push(acc));
      for (const k of done) logged(await CL.kvDelete(k), warn('roadmap.jobs.inbox'));
      if (steps) logged(await CL.pull(acc), warn('roadmap.jobs.pull')); // what the connector wrote with a step: its source-file index (👁), its subject's card
    } catch (x) {
      S.error = errW(x);
    } finally {
      S.busy = false;
      for (const f of listeners)
        try {
          f(App);
        } catch (e) {
          W.warn('roadmap.jobs.listener', e);
        }
    }
    if (n) C().Gen.kick();
    return n;
  }
  /** Keep an eye on the inbox: when the app comes back to the front, and every 20 s while something waits for the Claude app. */
  /** what start() listens to for the account it was started for: let go when the account changes */
  let offs: (() => void)[] = [];
  /** one number per start: a loop of an earlier start (A → B → A while it awaited a poll) ends instead of setting a timer */
  let gen = 0;
  function stop(): void {
    gen++;
    for (const off of offs) off();
    offs = [];
    if (S.timer) deps.clock.clearTimeout(S.timer);
    S.timer = null;
  }
  function start(acc: string): void {
    if (!acc) return;
    C().Gen.start(acc);
    if (S.acc === acc) return;
    stop(); // the previous account's listeners and loop
    S.acc = acc;
    const mine = ++gen;
    const P = W.page(),
      T = deps.clock;
    const later = (): void => {
      poll().catch(warn('roadmap.jobs.poll'));
    };
    const loop = async (): Promise<void> => {
      if (gen !== mine) return;
      if (S.timer) T.clearTimeout(S.timer);
      S.timer = null;
      if (P.visible() && S.acc && App.waiting(S.acc)) await poll().catch(warn('roadmap.jobs.poll'));
      if (gen === mine) S.timer = T.setTimeout(() => void loop(), 20000);
    };
    offs = [P.onVisible(later), P.onFocus(later)];
    later();
    S.timer = T.setTimeout(() => void loop(), 20000);
  }

  /** 🪜 The learner's subjects as a restructuring needs them (RoadmapPacks): a pack with its translations and 文A bridges,
      saved as a Roadmap step's subject (the library keeps the translations in their own files), the bridges attached again,
      the joined packs removed, the progress state moved. */
  const fail = (e: unknown) => err(NoemaError.from(e));
  const Packs: RoadmapPacks = {
    async load(acc, id) {
      try {
        const L = W.library();
        const got = await L.getPackById(acc, id);
        if (!got.ok) return got;
        if (!got.value) return fail(new NoemaError('state.not_found', id));
        const inlined = await L.inlineTranslations(acc, JSON.parse(JSON.stringify(got.value)) as JsonObject);
        if (!inlined.ok) return inlined;
        const pack = inlined.value;
        const translations: Record<string, TranslationLike> = {};
        for (const [loc, t] of Object.entries((pack['translations'] ?? {}) as Record<string, JsonObject | null>))
          if (t && Array.isArray(t['chapters']))
            translations[loc] = {
              format: 'noema-translation',
              v: 1,
              locale: loc,
              pack: id,
              ...t,
              chapters: t['chapters'] as TranslationLike['chapters'],
            };
        Reflect.deleteProperty(pack, 'translations');
        const B = W.bridges(),
          bridges: BridgeLike[] = [];
        const subject = (pack['subject'] ?? {}) as JsonObject;
        if (B) {
          // the app's 文A service (src/composition/bridges.ts); the connector's NoemaCore.bridges is the lookup alone
          const own = (subject['language'] as string | undefined) || 'en',
            srcs = [own, ...Object.keys(translations)];
          for (const src of srcs)
            for (const [nat, m] of Object.entries(B.available(acc, id, { language: own }, src === own ? null : src, own) ?? {})) {
              if (!m.own) continue; // a library bridge belongs to the library's pack, not to the learner's copy
              const b = logged(await B.load(acc, id, nat, src === own ? null : src, own), warn('roadmap.jobs.bridge'));
              if (b) bridges.push(JSON.parse(JSON.stringify(b)) as BridgeLike);
            }
        }
        return ok({ pack: pack as unknown as PackLike, translations, bridges });
      } catch (e) {
        return fail(e);
      }
    },
    async save(acc, b: PackBundle, step) {
      try {
        const p = { ...b.pack, translations: b.translations };
        const saved = await W.library().importPack(acc, p, {
          curriculum: step.roadmap,
          node: step.node,
          curTitle: step.title,
          via: 'restructure',
        });
        if (!saved.ok) return saved;
        const B = W.bridges();
        if (B)
          for (const x of b.bridges) {
            const r = await B.attach(acc, x);
            if (!r.ok) return r;
          }
        return ok(undefined);
      } catch (e) {
        return fail(e);
      }
    },
    async remove(acc, id) {
      try {
        const L = W.library();
        const all = await L.subjects(acc);
        if (!all.ok) return all;
        const s = all.value.find(x => x['id'] === id);
        return s ? await L.deleteSubject(s) : ok(undefined);
      } catch (e) {
        return fail(e);
      }
    },
    /* the subject's progress is the learning log's fold; what a subject is handed (its items moved here) becomes its events */
    state(acc, id) {
      const p = W.learning().progressOf(acc, id);
      return p ? (JSON.parse(JSON.stringify(p)) as ProgressState) : null;
    },
    async setState(acc, id, st) {
      try {
        return await W.learning().adoptProgress(acc, id, st);
      } catch (e) {
        return fail(e); // no learning log in this runtime
      }
    },
  };

  const App = {
    get acc(): string | null {
      return S.acc;
    },
    get timer(): TimerHandle | null {
      return S.timer;
    },
    get last(): number | null {
      return S.last;
    },
    get error(): string | null {
      return S.error;
    },
    get busy(): boolean {
      return S.busy;
    },
    /** Is any curriculum of this account waiting for the Claude app? */
    waiting: (acc: string): boolean =>
      C()
        .list(acc)
        .some(c => !work(c).done),
    stale,
    poll,
    start,
    onChange(f: (a: unknown) => void): () => boolean {
      listeners.add(f);
      return () => listeners.delete(f);
    },
    /** 🪜 The learner decides on a restructuring proposal: approve (applied to the Roadmap and its subjects; nothing is lost) or
        decline. In a shared Roadmap only its owner decides (the map is theirs). → { ok, changes } | { error } */
    async decide(
      acc: string,
      cid: string,
      id: string,
      approve: boolean,
    ): Promise<{ ok: true; before?: unknown; after?: unknown } | { error: string }> {
      const c = C().get(acc, cid);
      if (!c) return { error: rt('roadmap.jobs.notHere') };
      if (member(c)) return { error: rt('roadmap.levels.proposal.ownerOnly', { owner: c.shared?.ownerName ?? '' }) };
      if (!approve) {
        C().save(acc, declineProposal(c, id, now()));
        return { ok: true };
      }
      if (!deps.events) return { error: rt('roadmap.jobs.notHere') };
      const r = await applyProposal(acc, c, id, { packs: Packs, log: deps.events, now: now() });
      if (!r.ok) return { error: errW(r.error) };
      const cc = r.value.roadmap;
      logApp(cc, '🪜 ' + rt('roadmap.jobs.restructured'));
      C().save(acc, cc); // 👥 the owner's shared map follows by itself (share.push on every save)
      return { ok: true, before: r.value.before, after: r.value.after };
    },
    /** Without the connector: the learner pasted Claude's answer to a copied task → { ok, line } | { errors } */
    paste(acc: string, cid: string, taskId: string, text: string): { ok: true; line: string } | { errors: string[] } {
      const c = C().get(acc, cid);
      if (!c) return { errors: [rt('roadmap.jobs.notHere')] };
      const t = byId(c, taskId);
      if (!t) return { errors: [rt('roadmap.jobs.taskDone')] };
      const parsed = W.llm().parseJSON(text);
      if (!parsed.ok) return { errors: [rt('roadmap.jobs.notJson')] };
      const data = parsed.value;
      const errs = check(c, t, data);
      if (errs.length) return { errors: errs }; // the checks' words are for Claude (the learner copies them into the chat): English
      const line = apply(c, t, data);
      C().save(acc, c);
      C().Gen.kick();
      return { ok: true, line };
    },
    /** The task text to copy into any Claude chat (no connector). */
    copyTask(acc: string, cid: string): { id: string; title: string; text: string; files: string[]; steps: string[] } | null {
      const c = C().get(acc, cid);
      const t = c ? next(c, { want: 'any' }) : null;
      return c && t && !('error' in t) && t.kind !== 'step'
        ? {
            id: t.id,
            title: taskLabel(c, t, rt),
            text: taskText(c, t, 'paste'),
            files: (t.kind === 'plan' ? t.downloads : []).map(d => d.name),
            steps: t.kind === 'plan' ? t.ids : [],
          }
        : null;
    },
    /** ⬇️ A step's bundle for a Claude chat without the connector: the task, the learner's files and the toolkit. */
    async bundle(acc: string, cid: string, nid: string): Promise<{ missing: string[]; name: string }> {
      const c = C().get(acc, cid);
      const t: StepTask | null = c ? stepSpec(c, nid) : null;
      if (!c || !t) throw refuse('state.not_found', 'roadmap.stepNotFound');
      const V = W.viewer();
      const z = V ? must(await V.newZip()) : null;
      if (!z) throw refuse('files.no_writer', 'roadmap.jobs.noZip');
      const lines: string[] = [],
        missing: string[] = [];
      const SF = W.sourceFiles();
      for (const d of t.downloads) {
        const rec = SF ? logged(await SF.get(acc, d.store, d.src), warn('roadmap.jobs.bundle')) : null;
        /* i18n-ignore-start — TASK.md is for Claude */
        if (rec?.blob) {
          z.file('files/' + d.name, rec.blob);
          lines.push(`- files/${d.name}${d.pages ? ` (${d.pages} pages)` : ''} — in this bundle`);
        } else {
          missing.push(d.name);
          lines.push(`- ${d.name} — NOT in this bundle (ask the learner to attach it)`);
        }
        /* i18n-ignore-end */
      }
      const P = W.page();
      const kit = logged(
        await P.fetchBlob(P.build().siteUrl.replace(/\/$/, '') + '/downloads/noema-pack-builder.zip'),
        warn('roadmap.jobs.toolkit'),
      );
      if (kit) z.file('noema-pack-builder.zip', kit);
      z.file(
        'TASK.md',
        stepText(c, t, { mode: 'bundle', fileLines: lines }, locales) +
          `\n\n## The toolkit\nnoema-pack-builder.zip in this bundle is the noema-pack-builder skill: unzip it in your sandbox and follow its SKILL.md (scripts/ has start_subject.py, make_pack.py…). If you have the skill installed already, use that.`,
      ); // i18n-ignore (for Claude)
      const blob = must(await z.generate());
      const name = `${t.packId}-for-claude.zip`;
      must(P.download(blob, name));
      return { missing, name };
    },
    /** 📥 The package Claude made for a step (.noema.zip or .json) → the step's subject. */
    async importPackage(acc: string, cid: string, nid: string, file: Blob): Promise<{ title: string }> {
      const SF = W.sourceFiles();
      let pack: unknown,
        files: Readonly<Record<string, Blob>> | null = null;
      if (SF && must(await SF.isZip(file)))
        ({ pack, files } = must(await SF.readPackage(file))); // its source files and its H5P activities' files
      else
        try {
          pack = JSON.parse(await file.text());
        } catch {
          throw refuse('input.invalid', 'roadmap.jobs.notPackage');
        }
      const p = (pack && typeof pack === 'object' ? pack : {}) as JsonObject;
      if (!isSubjectPack(p)) throw refuse('input.invalid', 'roadmap.jobs.notPack'); // a pack is an object with a list of chapters
      const K = W.content();
      const res = K ? must(await K.checkPack(p)) : null; // the engines its activities name check their models
      if (res?.errors.length)
        throw refuse('input.invalid', 'roadmap.jobs.packErrors', { n: res.errors.length, list: res.errors.slice(0, 3).join('; ') }); // the errors themselves: English diagnostics (src/features/content)
      const c = C().get(acc, cid),
        n = c?.nodes[nid];
      if (!c || !n) throw refuse('state.not_found', 'roadmap.stepNotFound');
      C().Gen.start(acc);
      await C().Gen.finish(c, nid, p, { files, via: 'claude-chat' });
      return { title: n.title };
    },
  };

  return {
    work,
    settle,
    extend,
    extendProblems,
    link,
    linkProblems,
    propose,
    proposeProblems,
    growMessage: (c: Roadmap) => growMessage(c, replyLang()),
    attachTo,
    savedSince,
    claimKey,
    CLAIM,
    LEASE,
    WAIT,
    leaseOf,
    claimExpired: (row: KvRow | null | undefined, at: number = now(), lease = LEASE, wait = WAIT) => claimExpired(row, at, lease, wait),
    next,
    byId,
    planGen,
    check,
    apply,
    merged,
    spec,
    stepSpec,
    planBatch,
    downloadsOf: downloads,
    taskText,
    taskLabel: (c: Roadmap, t: AnswerTask) => taskLabel(c, t, rt),
    stepText: (c: Roadmap, t: StepTask, o: { mode?: string; fileLines?: readonly string[] } = {}) => stepText(c, t, o, locales),
    message: (c: Roadmap, o: { count?: number } = {}) => message(c, o, replyLang()),
    inboxKey,
    needsPlan,
    prepared,
    isApp,
    BATCH,
    BATCH_FILES,
    IN,
    App,
  };
}
export type JobsService = ReturnType<typeof createJobs>;
