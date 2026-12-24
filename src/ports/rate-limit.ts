/**
 * RateLimiter port: how many calls a principal may make (docs/adr/029). noema-api asks it before every operation and
 * answers with the IETF RateLimit and RateLimit-Policy headers; a refused call is rate.limited (429, Retry-After).
 * The memory adapter keeps one fixed window per key in the process; a shared store (Postgres) comes with the replicas.
 */
export interface RatePolicy {
  /** the policy's name in the RateLimit-Policy header */
  readonly name: string;
  /** calls (cost units) per window */
  readonly limit: number;
  readonly windowSec: number;
}

export interface RateDecision {
  readonly allowed: boolean;
  readonly remaining: number;
  /** seconds until the window starts again */
  readonly resetSec: number;
}

export interface RateLimiter {
  readonly policy: RatePolicy;
  /** takes `cost` (default 1) when it fits; cost 0 takes nothing and answers what is left (a look before taking) */
  take(key: string, cost?: number): Promise<RateDecision>;
}
