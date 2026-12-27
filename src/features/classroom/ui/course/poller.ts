/**
 * The loop that reads a live lesson's board again (phase-4 review S3-07): one loop at a time whatever the screen does,
 * paused while the page is hidden, and slower after each failure.
 *
 *   • `now()` (a change was made: read at once) never starts a second loop: while a read is on its way it only asks the
 *     running loop to read again as soon as it is back;
 *   • while the page is hidden (another tab, a locked phone) nothing is read; `visible(true)` reads at once and goes on;
 *   • a failed read waits twice as long each time (3 s, 6 s … at most 60 s), or what the server asked (retry-after);
 *   • `turn()` answers the wait before the next read (ms), 0 to stop (the lesson ended).
 */

export interface PollTimers {
  set(fn: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

export const POLL_BACKOFF = { first: 3000, max: 60000 } as const;

/** the wait after `failures` failed reads in a row; `asked`: the server's retry-after in seconds, when it gave one */
export function backoff(failures: number, asked?: number): number {
  if (typeof asked === 'number' && Number.isFinite(asked) && asked > 0) return Math.min(asked * 1000, POLL_BACKOFF.max);
  return Math.min(POLL_BACKOFF.first * 2 ** Math.max(0, failures - 1), POLL_BACKOFF.max);
}

/**
 * the retry-after (s) a refused call carries, when it does: noema-api's rate limit says it in params.retryAfterMs
 * (src/interfaces/invoke.ts, phase-4 review round 2 S3-R2-05); params.retryAfter and params.retryAfterSeconds are seconds
 */
export function retryAfterOf(e: unknown): number | undefined {
  const p = (e as { params?: Record<string, unknown> } | null)?.params;
  const ms = p?.['retryAfterMs'];
  if (typeof ms === 'number' && Number.isFinite(ms) && ms > 0) return ms / 1000;
  const v = p?.['retryAfter'] ?? p?.['retryAfterSeconds'];
  return typeof v === 'number' ? v : undefined;
}

export class Poller {
  #turn: () => Promise<number>;
  #timers: PollTimers;
  #timer: unknown = null;
  #flying = false;
  #again = false;
  #on = false;
  #hidden = false;
  #loops = 0;

  /** `turn`: one read → the wait before the next (ms), 0 to stop; it handles its own errors (see backoff) */
  constructor(turn: () => Promise<number>, timers: PollTimers) {
    this.#turn = turn;
    this.#timers = timers;
  }

  /** how many reads are waiting or on their way (at most 1: tests read it) */
  get loops(): number {
    return this.#loops;
  }

  /** starts (or restarts) the loop: a read now */
  start(): void {
    this.#on = true;
    this.now();
  }

  /** a read as soon as possible, never a second loop */
  now(): void {
    if (!this.#on) return;
    if (this.#flying) {
      this.#again = true;
      return;
    }
    this.#cancel();
    if (this.#hidden) return;
    void this.#run();
  }

  /** the page shown or hidden: hidden stops reading; shown reads at once */
  visible(shown: boolean): void {
    this.#hidden = !shown;
    if (!shown) this.#cancel();
    else this.now();
  }

  stop(): void {
    this.#on = false;
    this.#again = false;
    this.#cancel();
  }

  #cancel(): void {
    if (this.#timer !== null) {
      this.#timers.clear(this.#timer);
      this.#timer = null;
      this.#loops = Math.max(0, this.#loops - 1);
    }
  }

  async #run(): Promise<void> {
    this.#flying = true;
    this.#loops++;
    let wait = 0;
    try {
      wait = await this.#turn();
    } finally {
      this.#flying = false;
      this.#loops--;
    }
    if (!this.#on) return;
    if (this.#again) {
      this.#again = false;
      if (!this.#hidden) {
        void this.#run();
        return;
      }
    }
    if (wait > 0 && !this.#hidden) {
      this.#loops++;
      this.#timer = this.#timers.set(() => {
        this.#timer = null;
        this.#loops--;
        if (this.#on && !this.#hidden) void this.#run();
      }, wait);
    }
  }
}
