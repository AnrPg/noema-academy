/** A fixed-window RateLimiter in memory (src/ports/rate-limit.ts): one counter per key and window. */
import type { RateDecision, RateLimiter, RatePolicy } from '../../ports/rate-limit.ts';

export function memoryRateLimiter(policy: RatePolicy, now: () => number): RateLimiter {
  const windows = new Map<string, { readonly start: number; used: number }>();
  const span = policy.windowSec * 1000;
  const maxKeys = Math.max(1, policy.maxKeys ?? 10_000);
  let swept = -1;
  return {
    policy,
    take(key, cost = 1): Promise<RateDecision> {
      const t = now();
      const start = t - (t % span);
      let w = windows.get(key);
      // the map's order is the order of use: a key used now goes to its end
      windows.delete(key);
      if (!w || w.start !== start) w = { start, used: 0 };
      windows.set(key, w);
      // old windows go once a window, on its first use (a new window per key replaces its old one anyway): O(keys) once a
      // window, never per key (phase-4 review S1-R2-13)
      if (start !== swept) {
        swept = start;
        for (const [k, v] of windows) if (v.start !== start) windows.delete(k);
      }
      // past the bound, the least recently used go from the front: O(1) a key
      for (const k of windows.keys()) {
        if (windows.size <= maxKeys) break;
        windows.delete(k);
      }
      const resetSec = Math.max(1, Math.ceil((start + span - t) / 1000));
      if (w.used + cost > policy.limit) return Promise.resolve({ allowed: false, remaining: Math.max(0, policy.limit - w.used), resetSec });
      w.used += cost;
      return Promise.resolve({ allowed: true, remaining: policy.limit - w.used, resetSec });
    },
  };
}
