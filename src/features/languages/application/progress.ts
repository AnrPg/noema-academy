/**
 * The language courses' progress on the learning log: what the course runtime calls (engine/lang/00_base.js and langcore's
 * review / introduce / recordCheck / recordStep / practiceFunction), over the log of the account in use.
 *
 *  • open(account) — moves the old KV records of every course of the account into the log (once: content ids; the old
 *    keys stay as a backup) and folds the account's language events.
 *  • records(course) / learner(course) — the course's progress as the runtime reads it (the records langcore fromKV takes).
 *  • introduce / review / check / step / practise — one event each, folded at once (the runtime reads the change
 *    synchronously): review returns the track FSRS-6 scheduled.
 *  • saveSettings(course, settings, prefs) — a setting.changed of the course for each that changed.
 *  • migrate(account) — the old records again (an older app on another device still writes them; the sync brought a
 *    change): only what is new is added.
 * Events of other devices arrive through the log (the sync's events channel) and are folded here as they come; onChange tells
 * the open course (engine/lang/00_base.js) which courses changed by events it did not record itself.
 *
 * progressHook(progress, live) is the runtime's ProgressHook (lang-learner.ts): the page's composition installs it, so the
 * runtime's review / introduce / recordCheck / recordStep / practiceFunction / reviewGlyph / introduceGlyph record here.
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { decodeHlc } from '../../../kernel/hlc.ts';
import { err, ok, type AsyncResult, type Result } from '../../../kernel/result.ts';
import type { Unsubscribe } from '../../../ports/common.ts';
import type { ErrorReporter } from '../../../ports/error-reporter.ts';
import type { KeyValueStore } from '../../../ports/storage.ts';
import { same, type EventDraft, type EventType, type LearningEvent } from '../../study/domain/events/index.ts';
import {
  courseSubject,
  isObj,
  LanguageFold,
  ratingOf,
  type CourseRecords,
  type ItemKind,
  type LearnerState,
  type ScheduledTrack,
  type SettingKey,
  type TrackId,
} from '../domain/progress.ts';
import { languageMigration, splitKey } from '../domain/progress-migration.ts';
import type { Learner, Track } from '../domain/lang-types.ts';
import type { Grade, ProgressHook, ProgressRef } from '../domain/lang-learner.ts';

/** What this needs of the learning log (src/features/study/application/learning-log.ts LearningLog has it). */
export interface ProgressLog {
  readonly account: string | null;
  record<T extends EventType>(draft: EventDraft<T>): Result<LearningEvent<T>>;
  recordIn(account: string, drafts: readonly EventDraft[]): AsyncResult<number>;
  eventsOf(account: string): AsyncResult<LearningEvent[]>;
  onChange(listener: (events: readonly LearningEvent[], why: 'local' | 'tab' | 'append' | 'refold') => void): Unsubscribe;
}

export interface LanguageProgressDeps {
  readonly log: ProgressLog;
  /** The key-value store of the old records (noema1:<account>:s:lang:<course>:…). */
  readonly kv: KeyValueStore;
  readonly errors: ErrorReporter;
}

export interface ItemRef {
  readonly lang: string;
  /** word: key is the lexeme id and node its lesson node; glyph: a letter or character of the script stage. */
  readonly kind: ItemKind;
  readonly key: string;
  readonly node?: string;
  /** The runtime's day number (langcore dayNumber). */
  readonly day: number;
}

const PREFIX = (account: string): string => `noema1:${account}:`;
/** A field of the settings or prefs that a setting.changed key can hold (<setting>.<field>, at most 61 characters). */
const FIELD = /^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,51}$/;

export class LanguageProgress {
  readonly #d: LanguageProgressDeps;
  #account: string | null = null;
  /** The account's progress was read and its old records moved in: only then is it open (isOpen), else the KV path stays. */
  #ready = false;
  #fold = new LanguageFold();
  #unwatch: Unsubscribe | null = null;
  #refolding: Promise<void> | null = null;
  /** Events that arrived while the log was being read for a fold (one list per read in flight): applied again on its fold. */
  readonly #during = new Set<LearningEvent[]>();
  /** Reads of the whole log started, and the latest whose fold is in place: an older read that ends later is dropped. */
  #reads = 0;
  #folded = 0;
  /** An event of this service's own is being recorded (the runtime already holds the change). */
  #own = false;
  readonly #listeners = new Set<(courses: readonly string[]) => void>();

  constructor(deps: LanguageProgressDeps) {
    this.#d = deps;
  }

  /** The account the progress is open on (null: not open). */
  get account(): string | null {
    return this.#ready ? this.#account : null;
  }

  /** The account's language progress: its old records moved into the log, its events folded → how many events moved now.
      Open only when both succeed: a failure leaves it closed (isOpen false), so the runtime keeps the KV records (ADR 053),
      and is returned as languages.unavailable (the caller tells the learner). */
  async open(account: string): AsyncResult<{ migrated: number; unknown: string[] }> {
    if (this.#d.log.account !== account)
      return err(new NoemaError('events.closed', 'the learning log is not open for ' + account.slice(0, 80)));
    this.#close();
    this.#account = account;
    this.#unwatch = this.#d.log.onChange((events, why) => {
      if (this.#account !== this.#d.log.account) return;
      if (why === 'refold') return void this.#refold();
      for (const d of this.#during) d.push(...events);
      let whole = true;
      for (const e of events) if (!this.#fold.apply(e)) whole = false;
      if (!whole) return void this.#refold();
      if (!this.#own) this.#tell(coursesOf(events));
    });
    const all = await this.#foldAll(account);
    const moved = all.ok ? await this.migrate(account) : all;
    if (this.#account !== account) return err(new NoemaError('events.closed', 'the language progress was opened for another account'));
    if (!moved.ok) {
      this.#close();
      return err(
        new NoemaError('languages.unavailable', 'the language progress could not be opened on the learning log: ' + moved.error.message, {
          cause: moved.error,
        }),
      );
    }
    this.#ready = true;
    return moved;
  }

  /** Closed: nothing folded, the runtime on the KV records. */
  #close(): void {
    this.#unwatch?.();
    this.#unwatch = null;
    this.#account = null;
    this.#ready = false;
    this.#fold = new LanguageFold();
  }

  /** Moves what the old KV records hold and the log lacks (idempotent) → how many events were added. One run at a time (the
      open and a sync batch may ask together): a run waits for the one before, so both never pass the same record. */
  migrate(account: string): AsyncResult<{ migrated: number; unknown: string[] }> {
    const run = this.#migrating.then(() => this.#migrate(account));
    this.#migrating = run.then(
      () => undefined,
      () => undefined, // a run that threw is the caller's (returned to it); the next run still goes
    );
    return run;
  }
  #migrating: Promise<void> = Promise.resolve();
  async #migrate(account: string): AsyncResult<{ migrated: number; unknown: string[] }> {
    const kv = this.#d.kv,
      pre = PREFIX(account);
    const keys = kv.keys(pre + 's:lang:');
    if (!keys.ok) return keys;
    const byCourse = new Map<string, Array<readonly [string, unknown]>>();
    const unknown: string[] = [],
      unreadable: string[] = [];
    for (const full of keys.value) {
      const s = splitKey(full.slice(pre.length));
      if (!s) {
        unknown.push(full.slice(pre.length));
        continue;
      }
      const t = kv.get(full);
      if (!t.ok) {
        unreadable.push(full.slice(pre.length)); // it stays in the KV: a later run moves it
        continue;
      }
      if (t.value === null) continue; // deleted since the keys were listed
      let value: unknown;
      try {
        value = JSON.parse(t.value) as unknown;
      } catch {
        unknown.push(full.slice(pre.length)); // not JSON: it stays in the KV as it is
        continue;
      }
      let list = byCourse.get(s.course);
      if (!list) byCourse.set(s.course, (list = []));
      list.push([s.record, value]);
    }
    const drafts: EventDraft[] = [];
    const written = this.#writtenAt(account);
    for (const [course, records] of byCourse) {
      // P1-R1-06: a settings or prefs record written (here, or by the cloud copy it came from) after the learner last set
      // them on the log is theirs to keep; any other is imported under what the log holds
      const newer = (key: SettingKey): boolean => {
        const row = written(`s:lang:${course}:${key}`),
          set = this.#fold.settingSetAt(course, key),
          wall = set === null ? null : decodeHlc(set);
        return row !== null && wall !== null && wall.ok && row > wall.value.wall;
      };
      const p = languageMigration(account, course, records, { newer });
      // a record the log has already, written with its keys in another order (another device's merge): not again
      p.drafts.forEach((d, i) => {
        const c = p.carries[i];
        if (!c || c.own || !this.#fold.hasImport(course, c.item, c.value)) drafts.push(d);
      });
      unknown.push(...p.unknown.map(k => `s:lang:${course}:${k}`), ...p.skipped.map(k => `s:lang:${course}:${k}`));
    }
    if (unreadable.length)
      this.#d.errors.report(
        new NoemaError('storage.failed', 'language records that could not be read: ' + unreadable.slice(0, 10).join(', ')),
        {
          where: 'languages.migrate.read',
          severity: 'warning',
        },
      );
    if (unknown.length)
      this.#d.errors.report(new NoemaError('storage.corrupt', 'language records left in the KV only: ' + unknown.slice(0, 10).join(', ')), {
        where: 'languages.migrate',
        severity: 'info',
      });
    if (!drafts.length) return ok({ migrated: 0, unknown });
    const r = await this.#d.log.recordIn(account, drafts);
    return r.ok ? ok({ migrated: r.value, unknown }) : r;
  }

  /** When the KV row of a key (after `noema1:<account>:`) was written: this device's last write (meta:mtime) or the cloud
      version it holds (meta:base), the later; null: not known. */
  #writtenAt(account: string): (key: string) => number | null {
    const map = (name: string): Record<string, unknown> => {
      const t = this.#d.kv.get(PREFIX(account) + 'meta:' + name);
      if (!t.ok) {
        this.#d.errors.report(t.error, { where: 'languages.migrate.meta', severity: 'warning' });
        return {};
      }
      try {
        const v: unknown = t.value ? JSON.parse(t.value) : {};
        return isObj(v) ? v : {};
      } catch {
        return {}; // a meta map that is not JSON: no time known (the record is imported under the log's settings)
      }
    };
    const mtime = map('mtime'),
      base = map('base');
    return key => {
      const a = typeof mtime[key] === 'number' ? mtime[key] : null,
        b = typeof base[key] === 'string' ? Date.parse(base[key]) : NaN;
      const t = Math.max(a ?? -1, Number.isFinite(b) ? b : -1);
      return t < 0 ? null : t;
    };
  }

  /** The course's records as langcore toKV wrote them (prefs included): the runtime's `fromKV(C, records)`. */
  records(course: string): CourseRecords {
    return this.#fold.records(course);
  }
  /** The course's learner state (fromKV's shape, every language kept). */
  learner(course: string): LearnerState {
    return this.#fold.learner(course);
  }
  /** The courses that have progress. */
  courses(): string[] {
    return this.#fold.courses();
  }

  /** A word or letter met (langcore introduce / introduceGlyph). */
  introduce(course: string, ref: ItemRef): Result<void> {
    const r = this.#record({ type: 'lang.introduced', subject: courseSubject(course), item: itemOf(ref), data: refData(ref) });
    return r.ok ? ok(undefined) : r;
  }

  /** One answer on a track (langcore review / reviewGlyph): the grade as the runtime has it (true/false, again…easy, 0–5) →
      the track FSRS-6 scheduled. */
  review(course: string, ref: ItemRef, track: TrackId, grade: unknown): Result<ScheduledTrack> {
    const rating = ratingOf(grade);
    if (rating === null) return err(new NoemaError('events.invalid', 'unknown grade ' + String(grade).slice(0, 20)));
    const r = this.#record({
      type: 'lang.reviewed',
      subject: courseSubject(course),
      item: itemOf(ref),
      data: { ...refData(ref), track, rating },
    });
    if (!r.ok) return r;
    // the answer just folded is later than the track's seed: FSRS-6 scheduled it (never the seed handed back unchecked)
    const t = this.#fold.scheduled(course, ref.lang, ref.kind, ref.key, track);
    return t ? ok(t) : err(new NoemaError('invariant.failed', 'the answer was not scheduled: ' + itemOf(ref).slice(0, 80)));
  }

  /** A lesson check's score 0–1 (langcore recordCheck). */
  check(course: string, lang: string, node: string, score: number, day: number): Result<void> {
    const r = this.#record({
      type: 'lang.checked',
      subject: courseSubject(course),
      item: `${lang}:node:${node}`,
      data: { lang, node, score, day },
    });
    return r.ok ? ok(undefined) : r;
  }

  /** A ladder step done (langcore recordStep: wl, wp, tr, tp). */
  step(course: string, lang: string, node: string, step: string, day: number): Result<void> {
    const r = this.#record({
      type: 'lang.stepped',
      subject: courseSubject(course),
      item: `${lang}:node:${node}`,
      data: { lang, node, step, day },
    });
    return r.ok ? ok(undefined) : r;
  }

  /** A block of answers on a grammar function (langcore practiceFunction). */
  practise(course: string, lang: string, fn: string, correct: number, total: number, day: number): Result<void> {
    const r = this.#record({
      type: 'lang.practised',
      subject: courseSubject(course),
      item: `${lang}:fn:${fn}`,
      data: { lang, fn, correct, total, day },
    });
    return r.ok ? ok(undefined) : r;
  }

  /** The course's settings (L.settings) and the screens' preferences (UI.prefs): an event for each FIELD that changed (keys
      settings.<field>, prefs.<field>; a value that is not an object, or a field name a key cannot hold: the whole value) →
      how many events. Compared with the stored values only (P1-R1-04), never the course's records. */
  saveSettings(course: string, settings: unknown, prefs: unknown): Result<number> {
    let n = 0;
    for (const [key, value] of [
      ['settings', settings],
      ['prefs', prefs],
    ] as const) {
      if (value === undefined) continue;
      const now = this.#fold.setting(course, key);
      if (same(now, value)) continue;
      // a copy: the runtime keeps changing its own object (L.settings, UI.prefs) in place
      const copy = JSON.parse(JSON.stringify(value)) as unknown;
      const subject = courseSubject(course);
      if (isObj(copy) && isObj(now) && Object.keys({ ...now, ...copy }).every(f => FIELD.test(f))) {
        for (const f of Object.keys({ ...now, ...copy })) {
          if (same(now[f], copy[f])) continue;
          const data = f in copy ? { key: `${key}.${f}`, value: copy[f] } : { key: `${key}.${f}`, removed: true as const };
          const r = this.#record({ type: 'setting.changed', subject, data });
          if (!r.ok) return r;
          n++;
        }
        continue;
      }
      const r = this.#record({ type: 'setting.changed', subject, data: { key, value: copy } });
      if (!r.ok) return r;
      n++;
    }
    return ok(n);
  }

  #record<T extends EventType>(draft: EventDraft<T>): Result<LearningEvent<T>> {
    if (!this.#account || !this.#ready || this.#account !== this.#d.log.account)
      return err(new NoemaError('events.closed', 'the language progress is not open'));
    this.#own = true;
    try {
      return this.#d.log.record(draft); // folded by the change listener, synchronously
    } finally {
      this.#own = false;
    }
  }

  /** Is the progress open on this account (the runtime records here)? */
  isOpen(account: string): boolean {
    return this.#ready && this.#account === account && this.#d.log.account === account;
  }

  /** Calls `f(courses)` when courses' progress changed by events this service did not record (another device or tab, a
      migration, a restore: then every course) → the unsubscribe. */
  onChange(f: (courses: readonly string[]) => void): Unsubscribe {
    this.#listeners.add(f);
    return () => {
      this.#listeners.delete(f);
    };
  }
  #tell(courses: readonly string[]): void {
    if (!courses.length) return;
    for (const f of [...this.#listeners])
      try {
        f(courses);
      } catch (e) {
        this.#d.errors.report(e, { where: 'languages.progress.listener', severity: 'error' });
      }
  }

  /** Fold the account's events again (a restore, a reset, an event of another device stamped earlier). */
  #refold(): Promise<void> {
    const acc = this.#account;
    if (!acc) return Promise.resolve();
    const run = (async () => {
      const r = await this.#foldAll(acc);
      if (!r.ok) this.#d.errors.report(r.error, { where: 'languages.refold', severity: 'error' });
      else this.#tell(this.#fold.courses());
    })();
    const tracked: Promise<void> = run.finally(() => {
      if (this.#refolding === tracked) this.#refolding = null;
    });
    this.#refolding = tracked;
    return tracked;
  }

  /** Reads the account's whole log and folds it; what was recorded meanwhile is applied on top (once: an event the read
      already had is not later than the fold's last and is passed over). */
  async #foldAll(account: string): AsyncResult<void> {
    const during: LearningEvent[] = [],
      read = ++this.#reads;
    this.#during.add(during);
    const all = await this.#d.log.eventsOf(account);
    this.#during.delete(during);
    if (!all.ok) return all;
    if (this.#account !== account) return ok(undefined);
    if (read < this.#folded) return ok(undefined); // a later read (a refold during this one) is in place already: it has more
    this.#folded = read;
    const f = LanguageFold.fold(all.value),
      have = new Set(all.value.map(e => e.id));
    const late = during.filter(e => !have.has(e.id));
    this.#fold = late.some(e => !f.apply(e)) ? LanguageFold.fold([...all.value, ...late]) : f;
    return ok(undefined);
  }

  /** Waits for a refold in flight (tests, a screen about to read after a restore). */
  async settled(): Promise<void> {
    await this.#refolding;
  }
}

const itemOf = (ref: ItemRef): string => `${ref.lang}:${ref.kind}:${ref.key}`;
function refData(ref: ItemRef): { lang: string; kind: ItemKind; key: string; day: number; node?: string } {
  const d: { lang: string; kind: ItemKind; key: string; day: number; node?: string } = {
    lang: ref.lang,
    kind: ref.kind,
    key: ref.key,
    day: ref.day,
  };
  if (ref.node !== undefined) d.node = ref.node;
  return d;
}

/** The courses the events are about (in order, once each). */
function coursesOf(events: readonly LearningEvent[]): string[] {
  const out = new Set<string>();
  for (const e of events) if (e.subject?.startsWith('lang:')) out.add(e.subject.slice(5));
  return [...out];
}

/**
 * The runtime's hook (lang-learner.ts ProgressHook) over the progress: what happens to a learner the page keeps (`live(L)`,
 * the open course's) is recorded as an event, and an answer's track is the one FSRS-6 scheduled. A learner the page does
 * not keep (a copy for a what-if), or the progress not open on the account in use: passed over (the runtime then schedules
 * by SM-2 in L alone, as without a hook). A refused event is reported, never thrown at the runtime.
 */
export function progressHook(progress: LanguageProgress, live: (L: Learner) => boolean, errors: ErrorReporter): ProgressHook {
  const on = (L: Learner): boolean => {
    const acc = progress.account;
    return !!acc && progress.isOpen(acc) && live(L);
  };
  const done = (r: Result<unknown>, where: string): void => {
    if (!r.ok) errors.report(r.error, { where: 'languages.progress.' + where, severity: 'error' });
  };
  const ref = (x: ProgressRef): ItemRef => ({ ...x });
  return {
    introduce(L, x) {
      if (on(L)) done(progress.introduce(L.course, ref(x)), 'introduce');
    },
    review(L, x, track, grade: Grade): Track | null {
      if (!on(L)) return null;
      const r = progress.review(L.course, ref(x), track, grade);
      if (!r.ok) {
        done(r, 'review');
        return null;
      }
      return r.value;
    },
    check(L, code, nid, score, day) {
      if (on(L)) done(progress.check(L.course, code, nid, score, day), 'check');
    },
    step(L, code, nid, step, day) {
      if (on(L)) done(progress.step(L.course, code, nid, step, day), 'step');
    },
    practise(L, code, fid, correct, total, day) {
      if (on(L)) done(progress.practise(L.course, code, fid, correct, total, day), 'practise');
    },
  };
}
