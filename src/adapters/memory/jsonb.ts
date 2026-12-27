/**
 * A value as PostgreSQL's jsonb gives it back: a deep copy whose object keys are in jsonb's own order (shorter keys
 * first, then bytewise), not the order they were written in; keys whose value is undefined are dropped, as JSON drops
 * them. The memory adapters store a jsonb column's value through this, so that code which compares values read back
 * from the database meets the same key order in the tests as on PostgreSQL (phase-6 review R1-02).
 */
const utf8 = new TextEncoder();
const byJsonb = (a: string, b: string): number => {
  const x = utf8.encode(a);
  const y = utf8.encode(b);
  if (x.length !== y.length) return x.length - y.length;
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return (x[i] ?? 0) - (y[i] ?? 0);
  return 0;
};

export function jsonb<T>(v: T): T {
  if (Array.isArray(v)) return (v as unknown[]).map((x: unknown) => (x === undefined ? null : jsonb(x))) as T;
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(o).sort(byJsonb)) if (o[key] !== undefined) out[key] = jsonb(o[key]);
    return out as T;
  }
  return v;
}
