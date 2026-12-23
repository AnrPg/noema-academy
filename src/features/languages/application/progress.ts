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
 * Events of other devices arrive through the log (the sync's events channel) and are folded here as they come.
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { err, ok, type AsyncResult, type Result } from '../../../kernel/result.ts';
import type { Unsubscribe } from '../../../ports/common.ts';
import type { ErrorReporter } from '../../../ports/error-reporter.ts';
import type { KeyValueStore } from '../../../ports/storage.ts';
import { same, type EventDraft, type EventType, type LearningEvent } from '../../study/domain/events/index.ts';
import {
  courseSubject,
  LanguageFold,
  ratingOf,
  type CourseRecords,
  type ItemKind,
  type LearnerState,
  type TrackId,
} from '../domain/progress.ts';
import { languageMigration, splitKey } from '../domain/progress-migration.ts';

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

export class LanguageProgress {
  readonly #d: LanguageProgressDeps;
  #account: string | null = null;
  #fold = new LanguageFold();
  #unwatch: Unsubscribe | null = null;
  #refolding: Promise<void> | null = null;
  /** Events that arrived while the log was being read for a fold: applied again on the new fold. */
  #during: LearningEvent[] | null = null;

  constructor(deps: LanguageProgressDeps) {
    this.#d = deps;
  }

  get account(): string | null {
    return this.#account;
  }

  /** The account's language progress: its old records moved into the log, its events folded → how many events moved now. */
  async open(account: string): AsyncResult<{ migrated: number; unknown: string[] }> {
    if (this.#d.log.account !== account)
      return err(new NoemaError('events.closed', 'the learning log is not open for ' + account.slice(0, 80)));
    this.#unwatch?.();
    this.#account = account;
    this.#unwatch = this.#d.log.onChange((events, why) => {
      if (this.#account !== this.#d.log.account) return;
      if (why === 'refold') return void this.#refold();
      this.#during?.push(...events);
      let whole = true;
      for (const e of events) if (!this.#fold.apply(e)) whole = false;
      if (!whole) void this.#refold();
    });
    const all = await this.#foldAll(account);
    if (!all.ok) return all;
    return this.migrate(account);
  }

  /** Moves what the old KV records hold and the log lacks (idempotent) → how many events were added. */
  async migrate(account: string): AsyncResult<{ migrated: number; unknown: string[] }> {
    const kv = this.#d.kv,
      pre = PREFIX(account);
    const keys = kv.keys(pre + 's:lang:');
    if (!keys.ok) return keys;
    const byCourse = new Map<string, Array<readonly [string, unknown]>>();
    const unknown: string[] = [];
    for (const full of keys.value) {
      const s = splitKey(full.slice(pre.length));
      if (!s) {
        unknown.push(full.slice(pre.length));
        continue;
      }
      const t = kv.get(full);
      if (!t.ok || t.value === null) continue;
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
    for (const [course, records] of byCourse) {
      const p = languageMigration(account, course, records);
      drafts.push(...p.drafts);
      unknown.push(...p.unknown.map(k => `s:lang:${course}:${k}`), ...p.skipped.map(k => `s:lang:${course}:${k}`));
    }
    if (unknown.length)
      this.#d.errors.report(new NoemaError('storage.corrupt', 'language records left in the KV only: ' + unknown.slice(0, 10).join(', ')), {
        where: 'languages.migrate',
        severity: 'info',
      });
    if (!drafts.length) return ok({ migrated: 0, unknown });
    const r = await this.#d.log.recordIn(account, drafts);
    return r.ok ? ok({ migrated: r.value, unknown }) : r;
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
  review(course: string, ref: ItemRef, track: TrackId, grade: unknown): Result<unknown> {
    const rating = ratingOf(grade);
    if (rating === null) return err(new NoemaError('events.invalid', 'unknown grade ' + String(grade).slice(0, 20)));
    const r = this.#record({
      type: 'lang.reviewed',
      subject: courseSubject(course),
      item: itemOf(ref),
      data: { ...refData(ref), track, rating },
    });
    return r.ok ? ok(this.#fold.track(course, ref.lang, ref.kind, ref.key, track)) : r;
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

  /** The course's settings (L.settings) and the screens' preferences (UI.prefs): an event for each that changed → how many. */
  saveSettings(course: string, settings: unknown, prefs: unknown): Result<number> {
    const now = this.#fold.records(course);
    let n = 0;
    for (const [key, value] of [
      ['settings', settings],
      ['prefs', prefs],
    ] as const) {
      if (value === undefined || same(now[key], value)) continue;
      const r = this.#record({ type: 'setting.changed', subject: courseSubject(course), data: { key, value } });
      if (!r.ok) return r;
      n++;
    }
    return ok(n);
  }

  #record<T extends EventType>(draft: EventDraft<T>): Result<LearningEvent<T>> {
    if (!this.#account || this.#account !== this.#d.log.account)
      return err(new NoemaError('events.closed', 'the language progress is not open'));
    return this.#d.log.record(draft); // folded by the change listener, synchronously
  }

  /** Fold the account's events again (a restore, a reset, an event of another device stamped earlier). */
  #refold(): Promise<void> {
    const acc = this.#account;
    if (!acc) return Promise.resolve();
    const run = (async () => {
      const r = await this.#foldAll(acc);
      if (!r.ok) this.#d.errors.report(r.error, { where: 'languages.refold', severity: 'error' });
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
    const during: LearningEvent[] = [];
    this.#during = during;
    const all = await this.#d.log.eventsOf(account);
    if (this.#during === during) this.#during = null;
    if (!all.ok) return all;
    if (this.#account !== account) return ok(undefined);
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
