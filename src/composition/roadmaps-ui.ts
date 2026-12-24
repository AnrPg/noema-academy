/**
 * The Roadmap screens' data port (src/features/roadmaps/ui/data.ts) over the app as it is today: the Roadmaps of
 * the Roadmap builder (NoemaCore.roadmaps.curriculum, its generator .Gen), the Claude-app inbox of src/features/roadmaps/application/jobs.ts
 * (NoemaCore.roadmaps.jobs: App.decide), sharing and the public Roadmaps (NoemaCore.roadmaps.share) — all by the services' own
 * types (roadmaps-logic.ts), their values mapped to the screens' views (roadmaps-ui-views.ts) — shared texts translated
 * (NoemaShell.mt), the packs (Noema.loadSubject), the notices, and the levels of NoemaCore.roadmaps. The one place the screens
 * meet those globals: the lead swaps this file for NoemaCore.study / sync.
 *
 * The app's root (ui-root.ts) defines the Roadmap elements and provides this port on the page's body beside the kit's
 * services, so any page (src/composition/roadmaps-area.ts, a classic overlay) can put a <noema-roadmap-…> element anywhere.
 */
import { isCloudAccount } from '../ports/auth.ts';
import { accountRecordKey } from '../ports/storage.ts';
import type { LevelService } from '../features/roadmaps/application/levels.ts';
import type { PackExercises, RoadmapsData } from '../features/roadmaps/ui/index.ts';
import { legacyDialogsPort } from './roadmap-dialogs.ts';
import { inviteView, itemsBack, itemView, memberView, planBack, publicView } from './roadmaps-ui-views.ts';
import { NoemaError } from '../kernel/errors.ts';
import { asBuilding } from '../features/roadmaps/domain/building.ts';
import {
  roadmapBuilder,
  roadmapImport,
  roadmapJobs,
  roadmapShare,
  roadmapSourcePlan,
  roadmapsCore,
  type RoadmapBuilder,
  type RoadmapImport,
  type RoadmapJobs,
  type RoadmapShare,
  type RoadmapSourcePlan,
} from './roadmaps-logic.ts';

/** What the port uses of the older globals (engine/*.js). */
interface Globals {
  NoemaShell?: {
    /** the pictures of the characters (src/composition/art-door.ts) */
    art?(): { mascot(m: string): string };
    mt?: {
      mark(el: HTMLElement, o: { language: string | null; kind: string }): HTMLElement;
      toggle(acc: string, nodes: readonly HTMLElement[]): HTMLElement | null;
      bar(acc: string, root: HTMLElement): HTMLElement;
    };
  };
  NoemaThemes?: { current(): string };
  Noema?: {
    loadSubject?: (acc: string, id: string) => Promise<PackExercises | null>;
    getPackById?: (acc: string, id: string) => Promise<PackExercises | null>;
    notice?: (text: string, ms?: number) => void;
    toast?: (text: string, ms?: number) => void;
    shelf?: (acc: string) => Promise<unknown[]>;
  };
  NoemaCore?: {
    storage: { kv: { get(key: string): string | null } };
    cloud?: { session?: () => { user: { id: string } } | null; push?: (acc: string) => Promise<unknown> };
    i18nRuntime?: { t(key: string): string };
    ai?: {
      llm?: { available(acc: string): { claude: boolean; gemini: boolean }; pick(acc: string, provider: string): string | null };
      claude?: { Key?: { get?: (acc: string) => string | null } };
    };
  };
  marked?: { parseInline(md: string): string };
  DOMPurify?: { sanitize(html: string): string };
}

const escapeHtml = (s: string): string =>
  s.replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch] ?? ch);

/** The data port over the page's globals (each read when it is used: the older scripts load after build/app.js). */
export function legacyRoadmapsData(win: Window): RoadmapsData {
  const g = (): Globals => win as unknown as Globals;
  /** a part of NoemaCore.roadmaps, or a readable failure when build/app.js did not publish it */
  const there = <T>(v: T | undefined, name: string): T => {
    if (v === undefined) throw new NoemaError('dependency.unavailable', `${name} is not ready`);
    return v;
  };
  const C = (): RoadmapBuilder => there(roadmapBuilder(win), 'NoemaCore.roadmaps.curriculum');
  const SH = (): RoadmapShare => there(roadmapShare(win), 'NoemaCore.roadmaps.share');
  const J = (): RoadmapJobs => there(roadmapJobs(win), 'NoemaCore.roadmaps.jobs');
  const SP = (): RoadmapSourcePlan => there(roadmapSourcePlan(win), 'NoemaCore.roadmaps.sourcePlan');
  const IM = (): RoadmapImport => there(roadmapImport(win), 'NoemaCore.roadmaps.import');
  const cloudOn = (acc: string): boolean => {
    const s = g().NoemaCore?.cloud?.session?.();
    return isCloudAccount(acc, s?.user);
  };
  const pushCloud = (acc: string): void => {
    if (cloudOn(acc))
      void g()
        .NoemaCore?.cloud?.push?.(acc)
        .catch(() => undefined);
  };
  const download = (blob: Blob, name: string): void => {
    const a = win.document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    win.document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => {
      URL.revokeObjectURL(a.href);
    }, 15000);
  };
  /** the owner's changes handed to the review screen, by the object it hands back (the service's own) */
  const incomings = new WeakMap<object, Awaited<ReturnType<RoadmapShare['incoming']>>>();
  const levels = (): LevelService => there(roadmapsCore(win)?.levels, 'NoemaCore.roadmaps.levels');
  return {
    roadmap: (acc, id) => roadmapBuilder(win)?.get(acc, id) ?? null,
    mastered: (acc, c) => {
      const st = C().statuses(acc, c);
      return id => !!st[id]?.mastered;
    },
    isMember: c => !!roadmapShare(win)?.isMember(c),
    levels: {
      view: (...a) => levels().view(...a),
      advance: (...a) => levels().advance(...a),
      testTaken: (...a) => levels().testTaken(...a),
    },
    async packs(acc, c, ids) {
      const N = g().Noema,
        load = N?.loadSubject ?? N?.getPackById;
      if (!load) return [];
      const out: PackExercises[] = [];
      for (const id of ids) {
        const p = c.nodes[id]?.pack;
        if (p?.status !== 'ready' || !p.id) continue;
        const pack = await load(acc, p.id).catch(() => null);
        if (pack) out.push(pack);
      }
      return out;
    },
    placementQuestions: (_acc, c, id) => C().Gen.placementTest(c, id),
    passStep: (_acc, c, id, score) => C().Gen.passTest(c, id, score),
    async decide(acc, cid, pid, approve) {
      const jobs = roadmapJobs(win);
      if (!jobs) return 'NoemaCore.roadmaps.jobs is not there';
      const r = await jobs.App.decide(acc, cid, pid, approve);
      return 'error' in r ? r.error : null;
    },
    inline(md) {
      const { marked, DOMPurify } = g();
      return marked && DOMPurify ? DOMPurify.sanitize(marked.parseInline(md)) : escapeHtml(md);
    },
    notify(text) {
      const N = g().Noema;
      (N?.notice ?? N?.toast)?.(text, 5000);
    },

    list: acc => C().list(acc),
    statuses: (acc, c) => C().statuses(acc, c),
    onChange(f) {
      const offs = [C().onChange(f), C().Gen.onChange(f), roadmapShare(win)?.onChange(f), roadmapJobs(win)?.App.onChange(f)];
      return () => {
        for (const off of offs) off?.();
      };
    },
    async copy(text) {
      try {
        await win.navigator.clipboard.writeText(text);
        return true;
      } catch {
        win.prompt(g().NoemaCore?.i18nRuntime?.t('roadmap.map.copyThis') ?? 'Copy this:', text); // i18n-ignore (the English fallback of roadmap.map.copyThis)
        return false;
      }
    },
    cloudOn,
    async shelfCount(acc) {
      const l = await g()
        .Noema?.shelf?.(acc)
        .catch(() => null);
      return l ? l.length : 0;
    },
    prep: {
      busy: () => C().Gen.busy(),
      live: key => C().Gen.live[key]?.msg ?? '',
      paused: () => C().Gen.paused(),
      request(acc, c, id, o) {
        C().Gen.start(acc);
        C().Gen.request(c, id, { resume: true, ...o });
      },
      stop: () => {
        C().Gen.stop();
      },
      toApp: (c, id) => {
        C().Gen.toApp(c, id);
      },
      fromApp: (c, id) => {
        C().Gen.fromApp(c, id);
      },
      queueMany: (acc, c, n, o) => C().Gen.queueMany(C().get(acc, c.id) ?? c, n, o),
      unmaster: (acc, c, id) => {
        C().setMastered(acc, c, id, null);
      },
    },
    share: {
      invites: async () => (await SH().invites()).map(inviteView),
      join: (acc, cid) => SH().join(acc, cid),
      decline: cid => SH().decline(cid),
      async publish(acc, cid, o) {
        await SH().publish(acc, cid, o);
      },
      setPublic: (acc, cid, on) => SH().setPublic(acc, cid, on),
      invite: (acc, cid, email, msg) => SH().invite(acc, cid, email, msg),
      async explore(acc) {
        const me = g().NoemaCore?.cloud?.session?.()?.user.id;
        return (await SH().explore()).flatMap(row => {
          const x = publicView(row);
          if (!x) return [];
          const have = C().get(acc, x.id);
          return [{ ...x, have: !!have, own: (!!have && have.shared?.role !== 'member') || (!!me && me === x.owner) }];
        });
      },
      async incoming(acc, cid) {
        const inc = await SH().incoming(acc, cid);
        incomings.set(inc, inc);
        return inc;
      },
      async takeChanges(acc, cid, keys, inc) {
        await SH().takeChanges(acc, cid, keys, incomings.get(inc)); // not one handed out here: the service reads it again
      },
      members: async cid => (await SH().members(cid)).map(memberView),
      removeMember: (cid, email, o) => SH().removeMember(cid, email, o),
      unpublish: (acc, cid) => SH().unpublish(acc, cid),
      download: (acc, cid, sid) => SH().download(acc, cid, sid),
      keepStep: (acc, cid, sid) => {
        SH().keepStep(acc, cid, sid);
      },
    },
    app: {
      start(acc) {
        roadmapJobs(win)?.App.start(acc);
        roadmapBuilder(win)?.Gen.start(acc);
      },
      message: (c, count) => J().message(c, { count }),
      lastCheck: () => roadmapJobs(win)?.App.last ?? null,
      error: () => roadmapJobs(win)?.App.error ?? null,
      poll: acc => J().App.poll(acc),
      copyTask: (acc, cid) => J().App.copyTask(acc, cid),
      paste: (acc, cid, tid, text) => J().App.paste(acc, cid, tid, text),
      async downloadFiles(acc, cid, t) {
        const c = C().get(acc, cid);
        if (!c) return;
        for (const sid of t.steps)
          for (const f of c.nodes[sid]?.material?.files ?? []) {
            if (!t.files?.includes(f.name)) continue;
            const rec = await C()
              .materialFile(acc, c, sid, f)
              .catch(() => null);
            if (rec?.blob) download(rec.blob, f.name);
          }
      },
      bundle: (acc, cid, sid) => J().App.bundle(acc, cid, sid),
      importPackage: (acc, cid, sid, f) => J().App.importPackage(acc, cid, sid, f),
    },
    sources: {
      keys: acc => g().NoemaCore?.ai?.llm?.available(acc) ?? { claude: false, gemini: false },
      canMakeHere: acc => !!g().NoemaCore?.ai?.claude?.Key?.get?.(acc),
      languages: () => C().LANG,
      providerReady: (acc, p) => p === 'claudeapp' || !!g().NoemaCore?.ai?.llm?.pick(acc, p),
      defaultProvider(acc) {
        let pref = '';
        try {
          const s = JSON.parse(g().NoemaCore?.storage.kv.get(accountRecordKey(acc, 'settings')) ?? '{}') as { curProvider?: unknown };
          pref = typeof s.curProvider === 'string' ? s.curProvider : '';
        } catch {
          pref = '';
        }
        if (['claudeapp', 'auto', 'claude', 'gemini'].includes(pref)) return pref;
        return cloudOn(acc) || !g().NoemaCore?.ai?.llm?.pick(acc, 'auto') ? 'claudeapp' : 'auto';
      },
      unzip: async f => (await IM().unzipMaterial(f)).map(b => (b instanceof File ? b : new File([b], b.name, { type: b.type }))),
      inventory: async (files, onLog) => (await SP().inventory(files, { onLog })).map(itemView),
      estimate: (inv, o) => SP().estimate(itemsBack(inv), o),
      propose: (acc, inv, o) => SP().propose(acc, itemsBack(inv), o),
      task: (inv, o) => SP().task(itemsBack(inv), o),
      fromAnswer: (text, inv) => SP().fromAnswer(text, itemsBack(inv)),
      async makeRoadmap(acc, p, inv, o) {
        const plan = planBack(p),
          { parsed, assignments } = SP().roadmapImport(plan, itemsBack(inv));
        let c = await IM().create(acc, parsed, {
          title: o.title,
          language: o.language,
          provider: o.provider,
          assignments,
          source: SP().mapText(plan),
          onLog: o.onLog,
        });
        if (!c) throw new NoemaError('state.not_found', 'the new Roadmap was not saved'); // i18n-ignore (create saves it first)
        c['fromSources'] = { at: new Date().toISOString(), via: p.via };
        C().save(acc, c);
        c = C().get(acc, c.id) ?? c;
        if (c.provider === 'claudeapp') {
          const r = await C().build(acc, asBuilding(c));
          pushCloud(acc);
          C().Gen.kick();
          return { id: r.id, next: 'app' };
        }
        if (c.status === 'ready') C().Gen.kick();
        return { id: c.id, next: c.status === 'ready' ? 'map' : 'progress' };
      },
      courseMessage: (p, inv, o) => SP().courseMessage(planBack(p), itemsBack(inv), o),
      courseBrief: p => SP().courseBrief(planBack(p)),
    },
    translate: {
      mark(el, o) {
        g().NoemaShell?.mt?.mark(el, { language: o.language ?? null, kind: o.kind });
      },
      toggle: (acc, els) => g().NoemaShell?.mt?.toggle(acc, els) ?? null,
      bar: (acc, root) => g().NoemaShell?.mt?.bar(acc, root) ?? null,
    },
    dialogs: legacyDialogsPort(win),
    art: {
      mascot() {
        const A = g().NoemaShell?.art?.(),
          T = g().NoemaThemes;
        return A && T ? A.mascot(T.current()) : null;
      },
    },
  };
}
