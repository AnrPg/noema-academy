/** A fixed-window RateLimiter in memory (src/ports/rate-limit.ts): one counter per key and window. */
import type { RateDecision, RateLimiter, RatePolicy } from '../../ports/rate-limit.ts';

export function memoryRateLimiter(policy: RatePolicy, now: () => number): RateLimiter {
  const windows = new Map<string, { readonly start: number; used: number }>();
  const span = policy.windowSec * 1000;
  return {
    policy,
    take(key, cost = 1): Promise<RateDecision> {
      const t = now();
      const start = t - (t % span);
      let w = windows.get(key);
      if (!w || w.start !== start) {
        w = { start, used: 0 };
        windows.set(key, w);
        // old windows go when the map grows (a new window per key replaces its old one anyway)
        if (windows.size > 10_000) for (const [k, v] of windows) if (v.start !== start) windows.delete(k);
      }
      const resetSec = Math.max(1, Math.ceil((start + span - t) / 1000));
      if (w.used + cost > policy.limit) return Promise.resolve({ allowed: false, remaining: Math.max(0, policy.limit - w.used), resetSec });
      w.used += cost;
      return Promise.resolve({ allowed: true, remaining: policy.limit - w.used, resetSec });
    },
  };
}
