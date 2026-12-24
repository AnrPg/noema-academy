/**
 * What the training screens work out on the device (docs/adr/062 §The screens), pure and tested: the clock of a timed
 * rehearsal, scores in words, the locale the server is asked in and the suggestions a teacher put off for now.
 */
import { TDEV_LOCALES, type TdevLocale } from '../../../contracts/tdev.ts';

/** the locale of the interface as the training operations take it (English when the app speaks another) */
export const tdevLocale = (locale: string): TdevLocale => {
  const l = locale.slice(0, 2).toLowerCase();
  return (TDEV_LOCALES as readonly string[]).includes(l) ? (l as TdevLocale) : 'en';
};

/** a score in basis points (0 … 10 000) out of ten, one decimal: 7 250 → 7.3 */
export const outOfTen = (bp: number): number => Math.round(Math.max(0, Math.min(10_000, bp)) / 100) / 10;

/** seconds as m:ss (or h:mm:ss past an hour) */
export function clockText(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600),
    m = Math.floor((s % 3600) / 60),
    r = s % 60;
  const two = (n: number): string => String(n).padStart(2, '0');
  return h ? `${String(h)}:${two(m)}:${two(r)}` : `${String(m)}:${two(r)}`;
}

/**
 * The clock of a timed rehearsal: the seconds spent in each phase, counted while it runs, in the phase shown. Moving to
 * another phase while it runs keeps it running there. `now` is milliseconds (performance.now or Date.now).
 */
export class PhaseClock {
  #spent: number[];
  #at = 0;
  #since: number | null = null;

  constructor(phases: number) {
    this.#spent = Array.from({ length: phases }, () => 0);
  }
  get phase(): number {
    return this.#at;
  }
  get running(): boolean {
    return this.#since !== null;
  }
  /** the seconds spent in a phase so far */
  spent(phase: number, now: number): number {
    const base = this.#spent[phase] ?? 0;
    return phase === this.#at && this.#since !== null ? base + (now - this.#since) / 1000 : base;
  }
  /** every phase's seconds so far */
  all(now: number): number[] {
    return this.#spent.map((_, i) => this.spent(i, now));
  }
  start(now: number): void {
    if (this.#since === null) this.#since = now;
  }
  pause(now: number): void {
    if (this.#since === null) return;
    this.#spent[this.#at] = this.spent(this.#at, now);
    this.#since = null;
  }
  /** shows another phase; a running clock goes on counting there */
  go(phase: number, now: number): void {
    if (phase < 0 || phase >= this.#spent.length || phase === this.#at) return;
    const was = this.running;
    this.pause(now);
    this.#at = phase;
    if (was) this.start(now);
  }
  /** back to the first phase, nothing spent, stopped */
  reset(): void {
    this.#spent = this.#spent.map(() => 0);
    this.#at = 0;
    this.#since = null;
  }
}

/** whole minutes over (> 0) or under (< 0) the minutes planned, from the seconds spent (rounded to the minute) */
export const minutesOff = (seconds: number, planned: number): number => Math.round(seconds / 60) - planned;

/**
 * The suggestions a teacher put off ("Not now"): kept on this device only, per person and tenant, for two weeks. A
 * suggestion is never stored by the server (docs/adr/063); this is the device's note of a code and a day, nothing more.
 */
export const LATER_DAYS = 14;
const laterKey = (person: string, tenant: string): string => `noema-inst:tdev-later:${person}:${tenant}`;

export interface LaterStore {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
}

/** what the device keeps: code → until (ms); a broken note reads as none */
function readLater(store: LaterStore | null, person: string, tenant: string): Record<string, number> {
  try {
    const raw = store?.getItem(laterKey(person, tenant));
    const o = raw ? (JSON.parse(raw) as unknown) : {};
    if (typeof o !== 'object' || o === null) return {};
    return Object.fromEntries(Object.entries(o).filter((e): e is [string, number] => typeof e[1] === 'number'));
  } catch {
    return {};
  }
}

/** the codes put off and still hidden at `now` (ms) */
export function laterCodes(store: LaterStore | null, person: string, tenant: string, now: number): ReadonlySet<string> {
  return new Set(Object.entries(readLater(store, person, tenant)).flatMap(([k, until]) => (until > now ? [k] : [])));
}

/** the browser's storage, when there is one (null in a sandbox that refuses it) */
export function deviceStore(): LaterStore | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

/** puts a code off for LATER_DAYS from `now`, and forgets the ones whose time is over; false when it could not be kept */
export function putOff(store: LaterStore | null, person: string, tenant: string, code: string, now: number): boolean {
  if (!store) return false;
  const kept = Object.entries(readLater(store, person, tenant)).filter(([, until]) => until > now);
  try {
    store.setItem(laterKey(person, tenant), JSON.stringify({ ...Object.fromEntries(kept), [code]: now + LATER_DAYS * 86_400_000 }));
    return true;
  } catch {
    // a full or closed storage: the suggestion shows again
    return false;
  }
}
