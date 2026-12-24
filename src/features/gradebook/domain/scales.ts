/**
 * Grading scales as plugins (plan G1-BOOK, docs/adr/045, 020): each reads what a teacher writes into a fraction in basis
 * points and writes a fraction back as its own label. Pure.
 *
 *  · numeric (0–20, 0–10, percent, a tenant's own range): a number from `min` to `max`, linear; written back rounded to
 *    the scale's decimals.
 *  · bands (A–F, ECTS, a tenant's own): a label stands for the middle of its band (A = 90–100 % → 95 %); a fraction is
 *    written as the band it falls in.
 * ECTS here uses fixed bands of the percentage; its official grades rank a cohort, which a class of a tutor cannot.
 */
import { FULL, type Band, type Scale, type ScaleDef } from '../../../contracts/gradebook.ts';

const builtin = (id: string, name: string, def: ScaleDef): Scale => ({ id, tenantId: null, name, def, createdBy: 'noema', createdAt: 0 });

export const BUILTIN_SCALES: readonly Scale[] = Object.freeze([
  builtin('gr20', '0–20', { kind: 'numeric', min: 0, max: 20, pass: 10, decimals: 1 }),
  builtin('gr10', '0–10', { kind: 'numeric', min: 0, max: 10, pass: 5, decimals: 1 }),
  builtin('percent', '0–100 %', { kind: 'numeric', min: 0, max: 100, pass: 50, decimals: 0 }),
  builtin('letter_af', 'A–F', {
    kind: 'bands',
    pass: 'D',
    bands: [
      { label: 'A', min: 9000 },
      { label: 'B', min: 8000 },
      { label: 'C', min: 7000 },
      { label: 'D', min: 6000 },
      { label: 'F', min: 0 },
    ],
  }),
  builtin('ects', 'ECTS', {
    kind: 'bands',
    pass: 'E',
    bands: [
      { label: 'A', min: 9000 },
      { label: 'B', min: 8000 },
      { label: 'C', min: 7000 },
      { label: 'D', min: 6000 },
      { label: 'E', min: 5000 },
      { label: 'FX', min: 4000 },
      { label: 'F', min: 0 },
    ],
  }),
]);

export const builtinScale = (id: string): Scale | null => BUILTIN_SCALES.find(s => s.id === id) ?? null;

/** Bands from the highest down. */
const sorted = (bands: readonly Band[]): Band[] => [...bands].sort((a, b) => b.min - a.min);

/** What is wrong with a scale's definition (null: nothing). */
export function scaleProblem(def: ScaleDef): string | null {
  if (def.kind === 'numeric') {
    if (!(def.max > def.min)) return 'range';
    if (def.pass < def.min || def.pass > def.max) return 'pass';
    return null;
  }
  const b = sorted(def.bands);
  if (b.length < 2) return 'bands';
  if (new Set(b.map(x => x.label.toLowerCase())).size !== b.length) return 'bands';
  if (b[b.length - 1]?.min !== 0) return 'bands';
  if (new Set(b.map(x => x.min)).size !== b.length) return 'bands';
  if (!b.some(x => x.label === def.pass)) return 'pass';
  return null;
}

/** What the teacher wrote, as basis points (null: not a value of this scale). */
export function toScore(def: ScaleDef, raw: string): number | null {
  const v = raw.trim();
  if (def.kind === 'numeric') {
    const m = /^(-?\d+(?:[.,]\d+)?)(?:\s*\/\s*(\d+(?:[.,]\d+)?))?$/.exec(v);
    if (!m) return null;
    const n = Number((m[1] ?? '').replace(',', '.'));
    if (m[2] !== undefined && Number(m[2].replace(',', '.')) !== def.max) return null;
    if (!Number.isFinite(n) || n < def.min || n > def.max) return null;
    return Math.round(((n - def.min) / (def.max - def.min)) * FULL);
  }
  const b = sorted(def.bands);
  const i = b.findIndex(x => x.label.toLowerCase() === v.toLowerCase());
  if (i < 0) return null;
  const lo = b[i]?.min ?? 0;
  const hi = i === 0 ? FULL : (b[i - 1]?.min ?? FULL);
  return Math.round((lo + hi) / 2);
}

/** Basis points as the number a numeric scale shows: rounded once, to its decimals (S2-10). */
function shown(def: Extract<ScaleDef, { kind: 'numeric' }>, score: number): number {
  const s = Math.max(0, Math.min(FULL, score));
  const f = 10 ** def.decimals;
  return Math.round((def.min + (s / FULL) * (def.max - def.min)) * f) / f;
}

/** Basis points written in the scale. */
export function toLabel(def: ScaleDef, score: number): string {
  const s = Math.max(0, Math.min(FULL, score));
  if (def.kind === 'numeric') return shown(def, s).toFixed(def.decimals);
  return sorted(def.bands).find(x => s >= x.min)?.label ?? '';
}

/** Whether basis points pass in the scale: decided on the value shown, so a label and its verdict never disagree. */
export function passes(def: ScaleDef, score: number): boolean {
  if (def.kind === 'numeric') return shown(def, score) >= def.pass;
  const pass = def.bands.find(x => x.label === def.pass);
  return pass !== undefined && score >= pass.min;
}
