/**
 * The open subject's state as the page reads it. Progress is the account's learning log: every answer, review, read
 * section, XP… is recorded as an event (`learnt`), and `S` is this subject's fold of them — read only, the same object
 * while events fold in (another tab, another device, a restore). `S.settings` is the page's copy of the account's settings:
 *   per-account settings → noema1:<account>:a:settings (model, theme, goal…: the log's copy)
 *   this subject's       → the log (srcOn: the sources it shows)
 *   the Gemini key       → this device only
 * A save writes only the keys changed on this page (domain/settings.ts), and the copy follows what others saved.
 */
import type { Clock, TimerHandle } from '../../../ports/clock.ts';
import type { Unsubscribe } from '../../../ports/common.ts';
import type { ErrorReporter } from '../../../ports/error-reporter.ts';
import type { Lifecycle } from '../../../ports/lifecycle.ts';
import { positionalCardMoves } from '../domain/course.ts';
import {
  followRemovals,
  mergeForSave,
  pageSettings,
  readSettings,
  seen,
  splitForSave,
  srcOnChanged,
  type Settings,
} from '../domain/settings.ts';
import type { AccountKey, DeviceKey, EventDraft, Progress, SubjectLog } from './ports.ts';

export interface PageStateDeps {
  readonly subject: string;
  readonly log: SubjectLog;
  /** the account's a:settings */
  readonly settingsKey: AccountKey;
  readonly deviceKey: DeviceKey;
  /** the site's Gemini key, when it has one ('' else) */
  readonly defaultKey: string;
  /** the chapters whose cards' positional progress moves to their ids */
  readonly course: readonly {
    readonly id: string;
    readonly flashcards: readonly { readonly id?: string; readonly q: string | number; readonly a: string | number }[];
  }[];
  readonly errors: ErrorReporter;
  readonly clock: Clock;
  readonly lifecycle: Lifecycle;
  /** draws the page again (events of another device or a restore; never this tab's or another tab's own answers) */
  readonly redraw: () => void;
}

export type PageProgress = Progress & { readonly settings: Settings };

export interface PageState {
  /** this subject's progress, with the page's settings as `settings` */
  readonly S: PageProgress;
  /** records one event of this subject → the event, or null (refused: reported) */
  readonly learnt: (type: string, item?: string | null, data?: Readonly<Record<string, unknown>>, more?: Partial<EventDraft>) => unknown;
  /** saves soon (150 ms: several changes in a row are one save) */
  readonly save: () => void;
  /** saves now */
  readonly flushSave: () => void;
  /** the page has read or written the settings: what it holds now is what it has seen */
  readonly seeSettings: () => void;
  /** stops following the log and the page's lifecycle */
  readonly dispose: () => void;
}

const SAVE_DELAY_MS = 150;

export function createPageState(d: PageStateDeps): PageState {
  const { log, subject, errors } = d;
  const subjectSrcOn = (): unknown => log.settings(subject).srcOn ?? null;
  const readStored = (where: string): Settings => {
    const r = readSettings(d.settingsKey.get());
    if (r.ok) return r.value;
    errors.report(r.error, { where, severity: 'warning' });
    return {};
  };
  const first = readStored('engine.settings.read');
  // every key the page has read in the store: one missing later was removed elsewhere (never written back)
  let known: ReadonlySet<string> = new Set(Object.keys(first));
  const settings = pageSettings({
    stored: first,
    defaultKey: d.defaultKey,
    srcOn: subjectSrcOn(),
    deviceKey: d.deviceKey.get(),
  });
  const S = new Proxy(log.progress(subject), {
    get: (p, k) => (k === 'settings' ? settings : (p as Record<string | symbol, unknown>)[k]),
    set(_p, k) {
      errors.report(new Error('progress is recorded as events (NoemaCore.learning.record), never written: S.' + String(k)), {
        where: 'engine.state.write',
        severity: 'error',
      });
      return true;
    },
    deleteProperty(_p, k) {
      errors.report(new Error('progress is recorded as events, never deleted: S.' + String(k)), {
        where: 'engine.state.write',
        severity: 'error',
      });
      return true;
    },
  }) as PageProgress;
  let seenKeys = seen(settings);
  const seeSettings = (): void => {
    seenKeys = seen(settings);
  };
  const learnt: PageState['learnt'] = (type, item, data = {}, more = {}) =>
    log.record({ type, subject, ...(item == null ? {} : { item }), data, ...more });
  for (const m of positionalCardMoves(d.course, S.fc)) learnt('card.imported', m.id, { state: m.state, from: m.from });

  let timer: TimerHandle | null = null;
  const cancel = (): void => {
    if (timer !== null) d.clock.clearTimeout(timer);
    timer = null;
  };
  function flushSave(): void {
    cancel();
    const { srcOn, apiKey, account } = splitForSave(settings);
    if (srcOnChanged(srcOn, subjectSrcOn())) log.setSubjectSetting(subject, 'srcOn', srcOn);
    d.deviceKey.set(apiKey); // this device only; the default key is not stored
    const cur = mergeForSave(account, seenKeys, readStored('engine.settings.read'), known);
    d.settingsKey.set(JSON.stringify(cur)); // → setting.changed events (the shell's key-value store)
    Object.assign(settings, cur); // the page's copy follows what the others saved
    known = followRemovals(settings, known, cur); // and what they removed
    seeSettings();
    log.flush().catch(errors.catcher('engine.settings.flush', { severity: 'warning' }));
  }
  const save = (): void => {
    cancel();
    timer = d.clock.setTimeout(flushSave, SAVE_DELAY_MS);
  };
  const offs: Unsubscribe[] = [
    // the settings changed elsewhere (another tab or device, a restore): this page's copy follows, so the next save can't
    // write the older copy back
    log.onSettings(g => {
      const x: Settings = { ...g };
      delete x.apiKey;
      Object.assign(settings, x, { srcOn: subjectSrcOn() });
      known = followRemovals(settings, known, x);
      seeSettings();
    }),
    // the log changed (the same): the page shows it; this page's own events it drew already, and another tab's answer
    // never redraws an exercise being done here
    log.onChange((_evs, why) => {
      if (why === 'local' || why === 'tab') return;
      try {
        d.redraw();
      } catch (x) {
        errors.report(x, { where: 'engine.remote.render', severity: 'error' });
      }
    }),
    d.lifecycle.onLeave(flushSave),
  ];
  return {
    S,
    learnt,
    save,
    flushSave,
    seeSettings,
    dispose() {
      cancel();
      for (const off of offs) off();
    },
  };
}
