/**
 * The learner of the open course (formerly engine/lang/00_base.js): the account's settings and native language (D19, D18),
 * the learner state on the learning log (ADR 053, NoemaCore.languages.progress) or, without it, in the KV records, the
 * changes of other devices folded in, the languages the learner studies (D21), today's languages (§9.6) and the script part
 * of the daily session (§5.5). Part of the course runtime of the page (base.ts builds it). The keys stay as they were:
 * noema1:<acc>:a:settings and noema1:<acc>:s:lang:<course>:<record>.
 *
 * Every change the runtime makes to UI.L (review, introduce, recordCheck, recordStep, practiceFunction, reviewGlyph,
 * introduceGlyph) is recorded as an event at once through the runtime's progress hook; save() records the course's settings
 * and the screens' preferences. The old records (one key per (language, node) and per (language, function), §5.6) were moved
 * into the log once and stay in the KV as a backup; without the log (it could not be opened) the page works on this device's
 * copy (the old records with what was saved since over them) and every change made then is kept for the next open, which
 * records it on top of the log (P1-R2-01) — the s:lang: rows are never written over, so a stale copy never wins there.
 */
import type { BaseWin, PageRuntime } from './base.ts';
import type { LegacyItem } from './exercises.ts';
import type { KnownLang, LegacyLearner } from './runtime.ts';
import type { RunItem } from './runs.ts';

/** What this part uses of engine/langcore.js. */
declare module './runtime.ts' {
  interface LangCore {
    nativeOf(C: unknown, native: unknown, knows: unknown): KnownLang | null;
    nativeKnows(native: KnownLang | null): readonly KnownLang[];
    speaksOf(knows: unknown, native: unknown): readonly KnownLang[];
    fromKV(C: unknown, kv: unknown): LegacyLearner;
    toKV(C: unknown, L: LegacyLearner): Record<string, unknown>;
    studyLangs(
      all: readonly string[],
      answer: readonly string[] | null,
      before: unknown,
    ): { langs: string[]; chosen: boolean; none: boolean };
    dayNumber(): number;
    scriptSession(
      C: unknown,
      L: LegacyLearner,
      code: string,
      day: number,
      o: { n: number },
    ): readonly { readonly item?: LegacyItem; readonly intro?: unknown }[];
  }
}
/** The learning log's progress of the languages (src/features/languages/application/progress.ts) as the runtime calls it. */
export interface LangProgress {
  isOpen(acc: string): boolean;
  records(course: string | null): Record<string, unknown>;
  offlineRecords?(acc: string | null, course: string | null): Record<string, unknown>;
  offlineSave(acc: string | null, course: string | null, kv: Record<string, unknown>): void;
  saveSettings(course: string | null, settings: unknown, prefs: unknown): void;
  live(pred: (L: unknown) => boolean, acc: () => string | null): void;
  onChange(f: (courses: readonly string[]) => void): void;
}

type Settings = Record<string, unknown>;

/** The learner's part of the runtime. */
export function learnerTools(rt: PageRuntime, win: BaseWin) {
  const doc = win.document,
    UI = rt.UI;
  const N = (): PageRuntime['N'] => rt.N;
  const kvs = () => win.NoemaCore.storage.kv;
  const report = (where: string) => (e: unknown) => {
    win.NoemaCore.errors.report(e, { where, severity: 'warning' });
  };
  const parse = <T>(raw: string | null | undefined, empty: T, where: string): T => {
    try {
      return (JSON.parse(raw || 'null') as T | null) ?? empty;
    } catch (e) {
      report(where)(e); // a damaged record: as if empty
      return empty;
    }
  };
  const settingsKey = (): string => `noema1:${UI.acc ?? ''}:a:settings`;
  /** a key the cloud syncs (Noema.kv marks it for sync), else the page's KV */
  const put = (k: string, v: string): void => {
    if (win.Noema?.kv) win.Noema.kv.set(k, v);
    else kvs().set(k, v);
  };

  /* ---------- the learner's native language (D19, docs/language-packs.md §2.2) ---------- */
  /** The account's settings (a:settings: synced; the native language lives there, for every course). */
  const accSettings = (): Settings => parse<Settings>(kvs().get(settingsKey()), {}, 'lang.base.settings');
  function putAccSettings(patch: Settings): void {
    if (win.NoemaThemes?.putSettings) {
      win.NoemaThemes.putSettings(patch, UI.acc);
      return;
    }
    const s = Object.assign(accSettings(), patch);
    for (const x of Object.keys(patch)) if (patch[x] === undefined) Reflect.deleteProperty(s, x);
    try {
      put(settingsKey(), JSON.stringify(s));
    } catch (e) {
      report('lang.base.putSettings')(e);
    }
  }
  let nativeMemo: { raw: string; C: unknown; v: KnownLang | null } | null = null;
  const knows = (): unknown => UI.L?.settings['knows'] ?? null;
  /** The learner's native language: a:settings.native, else the course's settings.knows entry at level native (null: unknown). */
  function nativeL(): KnownLang | null {
    const raw = (kvs().get(settingsKey()) ?? '') + '|' + JSON.stringify(knows());
    if (nativeMemo?.raw === raw && nativeMemo.C === UI.C) return nativeMemo.v;
    const v = N().nativeOf(UI.C, accSettings()['native'], UI.L?.settings['knows']);
    nativeMemo = { raw, C: UI.C, v };
    return v;
  }
  /** The languages that decide what is familiar (D18, R1: the native language and the ones spoken at C1 / C2); without = the
      language on screen, never “familiar” from itself. */
  const knowsL = (without: string | null = null): KnownLang[] =>
    [
      ...N().nativeKnows(nativeL()),
      ...N()
        .speaksOf(UI.L?.settings['knows'], nativeL())
        .map(s => ({ ...s })),
    ].filter(k => (k.code || k.name) !== without);

  /* ---------- the learner state ---------- */
  const P = (): string => `noema1:${UI.acc ?? ''}:s:lang:${UI.id ?? ''}:`;
  const progress = (): LangProgress | undefined => win.NoemaCore.languages.progress;
  /** The progress on the learning log when it is open on this account (null: the KV records, as before the log). */
  const LP = (): LangProgress | null => {
    const p = progress();
    return p && UI.acc && p.isOpen(UI.acc) ? p : null;
  };
  /** The progress while it is not open on this account: its offline copy (null: no progress in this page, the KV rows). */
  const OFF = (): (LangProgress & Required<Pick<LangProgress, 'offlineRecords'>>) | null => {
    const p = progress();
    return p?.offlineRecords && !LP() ? (p as LangProgress & Required<Pick<LangProgress, 'offlineRecords'>>) : null;
  };
  /** The course's stored records as langcore toKV wrote them, prefs included (a copy). */
  function storedRecords(): Record<string, unknown> {
    const lp = LP();
    if (lp) return lp.records(UI.id);
    const off = OFF();
    if (off) return off.offlineRecords(UI.acc, UI.id);
    const kv: Record<string, unknown> = {},
      p = P();
    for (const k of kvs().keys(p)) {
      try {
        kv[k.slice(p.length)] = JSON.parse(kvs().get(k) ?? 'null') as unknown;
      } catch (e) {
        report('lang.base.records')(e); // a damaged row: left out
      }
    }
    return kv;
  }
  const C = () => {
    if (!UI.C) throw new Error('no course is open');
    return UI.C;
  };
  const L = (): LegacyLearner => {
    if (!UI.L) throw new Error('no course is open');
    return UI.L;
  };
  function loadLearner(): LegacyLearner {
    const kv = storedRecords();
    UI.prefs = (kv['prefs'] as Settings | undefined) ?? {};
    const learner = N().fromKV(C(), kv);
    learner.settings['languages'] = C().languages.slice(); // D21: the course's settings say what it teaches now (the others' progress stays stored)
    return learner;
  }
  let saveTimer: ReturnType<typeof setTimeout> | null = null;
  function save(now = false): void {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = null;
    const lp = LP();
    if (lp) {
      lp.saveSettings(UI.id, L().settings, UI.prefs); // at once (only what changed is recorded): the progress itself is already in the log
      return;
    }
    const go = (): void => {
      saveTimer = null;
      if (!UI.C || !UI.L) return;
      const kv = N().toKV(UI.C, UI.L);
      kv['prefs'] = UI.prefs;
      const off = OFF();
      if (off) {
        off.offlineSave(UI.acc, UI.id, kv); // this device's copy, its changes kept for the next open
        return;
      }
      for (const [k, v] of Object.entries(kv)) put(P() + k, JSON.stringify(v));
    };
    if (now) go();
    else saveTimer = setTimeout(go, 250);
  }
  const inSession = (): boolean => !!doc.querySelector('.lx-session');
  /** The learner read again in place (a running session keeps writing into UI.L), then what follows from it. */
  function relearn(kv: Record<string, unknown>): void {
    const L2 = N().fromKV(C(), kv),
      learner = L() as LegacyLearner & { settings: Settings; langs?: unknown };
    learner.settings = L2.settings;
    learner.langs = L2['langs'];
    UI.prefs = (kv['prefs'] as Settings | undefined) ?? UI.prefs;
    if (!studyAnswer()) {
      const ch = studyChoice();
      if (ch.langs.join() !== C().languages.join() && !inSession()) {
        save(true);
        rt.restudy(); // another device chose other languages (before D21's answer)
        return;
      }
    }
    learner.settings['languages'] = C().languages.slice();
    save();
    if (!inSession()) rt.render();
    const ui = UI as { remoteFolds?: number };
    ui.remoteFolds = (ui.remoteFolds ?? 0) + 1;
  }
  /** Another device or tab changed this course's progress (its events came through the log's sync, docs/SYNC.md, or an older
      app's records were moved in): the learner as the log folds it now. */
  function foldRemote(courses: readonly string[]): void {
    if (!UI.C || !UI.L || !UI.id || !courses.includes(UI.id) || !LP()) return;
    if (saveTimer) save(true); // this page's settings first, so the fold has them
    relearn(storedRecords());
  }
  /** Without the log: the stored copies another device changed folded into what this page holds, so the next save keeps both
      (the same rules as the cloud: NoemaCloud.mergeValue on s:lang:… keys). */
  function foldRemoteKV(e: Event): void {
    const detail = (e as CustomEvent<{ acc?: string; keys?: readonly string[] } | null>).detail;
    if (!UI.C || !UI.L || detail?.acc !== UI.acc || LP()) return;
    const p = P(),
      keys = (detail.keys ?? []).filter(k => k.startsWith(p));
    if (!keys.length) return;
    const kv = N().toKV(UI.C, UI.L);
    kv['prefs'] = UI.prefs;
    for (const full of keys) {
      const k = full.slice(p.length),
        raw = kvs().get(full);
      if (raw == null) continue;
      let stored: unknown;
      try {
        stored = JSON.parse(raw);
      } catch (x) {
        report('lang.base.fold')(x); // a damaged copy: this page's stays
        continue;
      }
      if (kv[k] === undefined) {
        kv[k] = stored;
        continue;
      }
      const m = win.NoemaCloud?.mergeValue
        ? win.NoemaCloud.mergeValue('s:lang:' + (UI.id ?? '') + ':' + k, JSON.stringify(kv[k]), raw, true).value
        : raw;
      try {
        kv[k] = JSON.parse(m) as unknown;
      } catch (x) {
        report('lang.base.fold')(x); // the merge's value is damaged: this page's stays
      }
    }
    relearn(kv);
  }

  const today = (): number => N().dayNumber();
  /** The course's title in the interface language: a library title made of its languages' English names ("Arabic · Hebrew ·
      Chinese · German") becomes the names of the languages studied, in the interface language (D25); any other title is the
      course's own words. */
  const enLangName = (x: string): string => {
    try {
      return new Intl.DisplayNames(['en'], { type: 'language' }).of(x) || x;
    } catch {
      return x; // a code Intl cannot name: itself
    }
  };
  function courseTitle(): string {
    if (UI.scope) return rt.info(UI.scope).label;
    const c = C().data['course'] as { readonly title: string; readonly languages?: readonly string[] },
      names = C().languages.map(x => rt.info(x).label),
      all = (c.languages ?? []).map(enLangName);
    return all.length && all.every(n => c.title.includes(n)) && names.length ? names.join(' · ') : c.title;
  }
  const activeLangs = (): string[] =>
    ((L().settings['languages'] as readonly string[] | undefined) ?? C().languages).filter(c => !!C().lang[c]);

  /* ---------- D21: the learner chooses the languages to study (docs/LANGUAGES.md §8 *Languages to study*) ----------
     One answer for the whole app: a:settings.studyLangs (synced, in backups) — the languages the learner studies, in every course
     that has them. The course is built with only those (N.course(data, {languages})), so every view, session, generator, compare
     table and bridge knows only them; the progress of the others stays stored (one key per language and node, §5.6) and is back as
     soon as they are chosen again. Before the learner answers, a course teaches what it taught before (its settings.languages, else all). */
  /** The stored settings of the open course (before the learner state is loaded). */
  function storedCourseSettings(): Settings {
    const lp = LP();
    if (lp) return (lp.records(UI.id)['settings'] as Settings | undefined) ?? {};
    const off = OFF();
    if (off) return (off.offlineRecords(UI.acc, UI.id)['settings'] as Settings | undefined) ?? {};
    return parse<Settings>(kvs().get(P() + 'settings'), {}, 'lang.base.courseSettings');
  }
  /** The account's answer (codes) or null when the learner has not answered yet. */
  const studyAnswer = (): string[] | null => {
    const s = accSettings()['studyLangs'];
    return Array.isArray(s) ? (s as string[]) : null;
  };
  type Data = { readonly course: { readonly languages: readonly string[] } };
  const data = (): Data | null => (UI as { data?: Data | null }).data ?? null;
  /** N.studyLangs for the open course: {langs, chosen, none}. */
  const studyChoice = (d: unknown = data()): { langs: string[]; chosen: boolean; none: boolean } =>
    N().studyLangs(
      (d as Data).course.languages,
      studyAnswer(),
      UI.L && UI.L['course'] === UI.id ? UI.L.settings['languages'] : storedCourseSettings()['languages'],
    );
  /** Every language the app offers to study (the library's courses and the learner's own, loader.js), this course's first. */
  const offeredLangs = (): string[] =>
    rt.uniq([...(data()?.course.languages ?? []), ...win.NoemaCore.languages.offered(UI.acc).map(x => x.code)]);
  /** Store a new answer (codes, in any order) for the whole app. */
  function putStudy(codes: readonly string[]): void {
    const all = offeredLangs(),
      want = all.filter(c => codes.includes(c)).concat(codes.filter(c => !all.includes(c)));
    win.NoemaCore.languages.setStudy(UI.acc, want);
  }
  /** Study / stop studying one language of this course (⚙️ Settings): the answer so far (all the app's languages before the first
      one) with this language in or out — a course never ends up with none. */
  function toggleStudy(code: string, on: boolean): boolean {
    const own = data()?.course.languages ?? [];
    const cur = studyAnswer() ?? offeredLangs().filter(c => !own.includes(c) || C().languages.includes(c));
    const next = on ? rt.uniq([...cur, code]) : cur.filter(c => c !== code);
    if (!own.some(c => next.includes(c))) return false;
    putStudy(next);
    rt.restudy();
    return true;
  }
  /** Today's languages (§9.6): chosen on the home among the active ones, for today only. */
  function todayLangs(): string[] {
    if (UI.scope) return [UI.scope]; // the page is about one language
    const act = activeLangs(),
      t = UI.prefs['today'] as { day?: number; langs?: readonly string[] } | undefined;
    if (!t || t.day !== today()) return act;
    const l = act.filter(c => (t.langs ?? []).includes(c));
    return l.length ? l : act;
  }
  /** The script part of the daily session (§5.5): a few items per language in the first weeks — never in the very first session. */
  function scriptSessionSteps(): RunItem[] {
    const out: RunItem[] = [],
      day = today(),
      langs = (
        L() as LegacyLearner & {
          langs: Readonly<Record<string, { items?: Readonly<Record<string, { seen?: number | null }>> } | undefined>>;
        }
      ).langs;
    for (const c of activeLangs()) {
      const seen = Object.values(langs[c]?.items ?? {})
        .map(x => x.seen)
        .filter((x): x is number => x != null);
      if (!seen.length || Math.min(...seen) >= day) continue;
      for (const x of N().scriptSession(C(), L(), c, day, { n: 3 }))
        out.push({ kind: 'script', lang: c, lex: null, it: x.item ?? null, intro: x.intro ?? null } satisfies RunItem);
    }
    return out;
  }

  /** The page listens for the changes of other devices once (the runtime is made once per page). */
  function listen(): void {
    win.addEventListener('noema:remote', foldRemoteKV);
    const p = progress();
    if (p) {
      p.live(
        x => x === UI.L,
        () => UI.acc,
      ); // only the open course's learner is recorded (not a copy for a what-if)
      p.onChange(foldRemote);
    }
  }

  return {
    accSettings,
    putAccSettings,
    nativeL,
    knowsL,
    loadLearner,
    save,
    foldRemote,
    today,
    courseTitle,
    activeLangs,
    studyAnswer,
    studyChoice,
    offeredLangs,
    putStudy,
    toggleStudy,
    todayLangs,
    scriptSessionSteps,
    listen,
  };
}
