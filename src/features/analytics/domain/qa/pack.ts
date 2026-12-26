/**
 * A quality-assurance pack (plan U1-QA, docs/adr/106): the template's fields filled from the measures, the gap check, and
 * the files with their manifest. Pure and deterministic — the same template, scope and measures always give the same
 * bytes: fields in the template's order, files in a fixed order, JSON with sorted keys and two-space indents, CSV with
 * CRLF lines (RFC 4180), no instant but those of the scope (fixed by the as-of day), and a manifest naming every file's
 * size and sha-256. The manifest's sha-256 is the pack's checksum.
 *
 *  · A field about learners standing on fewer than MIN_GROUP of them is suppressed: its value null, its status
 *    `suppressed`, its reason `min_group`, and the number of learners not said anywhere.
 *  · A field with no value is a gap: its source had nothing (no_data), its source's feature is switched off
 *    (switched_off), or the institution writes it (manual). The manifest lists every gap in the template's order.
 */
import {
  MIN_GROUP,
  QA_FORMAT,
  QA_MEASURES,
  type QaBin,
  type QaGap,
  type QaManifest,
  type QaPack,
  type QaPackField,
  type QaPackFile,
  type QaScope,
  type QaSource,
  type QaTemplate,
  type QaValue,
} from '../../../../contracts/qa-exports.ts';
import { smallCell } from '../k-anon.ts';
import type { Measures } from './measures.ts';

/** JSON with sorted keys, two-space indents and a final newline: the same value always gives the same text. */
export function stableJson(v: unknown): string {
  const sort = (x: unknown): unknown => {
    if (Array.isArray(x)) return x.map(sort);
    if (x !== null && typeof x === 'object')
      return Object.fromEntries(
        Object.keys(x)
          .filter(k => (x as Record<string, unknown>)[k] !== undefined)
          .sort()
          .map(k => [k, sort((x as Record<string, unknown>)[k])]),
      );
    return x;
  };
  return `${JSON.stringify(sort(v), null, 2)}\n`;
}

/** A CSV field (RFC 4180); a text starting with = + - @ gets a leading apostrophe (no formula in a spreadsheet). */
function cell(v: string | number | boolean | null): string {
  if (v === null) return '';
  let s = String(v);
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
const csv = (rows: readonly (readonly (string | number | boolean | null)[])[]): string =>
  rows.map(r => r.map(cell).join(',')).join('\r\n') + '\r\n';

/** a distribution in one CSV cell: "from-to:count" per bin, separated by ";" */
const binsText = (bins: readonly QaBin[]): string => bins.map(b => `${String(b.from)}-${String(b.to)}:${String(b.count)}`).join(';');
const valueText = (v: QaValue): string | number | boolean | null => (Array.isArray(v) ? binsText(v as readonly QaBin[]) : (v as number | boolean | null));

export async function sha256Hex(text: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('');
}
const bytesOf = (text: string): number => new TextEncoder().encode(text).length;

/** The template's fields filled from the measures: a value, suppressed, or a gap with its reason. */
export function packFields(t: QaTemplate, measures: Measures, off: ReadonlySet<QaSource>, min = MIN_GROUP): QaPackField[] {
  return t.fields.map(f => {
    const spec = QA_MEASURES[f.measure];
    const base = { key: f.key, section: f.section, measure: f.measure, source: spec.source, unit: spec.unit, learners: spec.learners, required: f.required };
    if (spec.source === 'manual') return { ...base, status: 'gap', reason: 'manual', value: null };
    if (off.has(spec.source)) return { ...base, status: 'gap', reason: 'switched_off', value: null };
    const m = measures[f.measure];
    if (!m || m.value === null) return { ...base, status: 'gap', reason: 'no_data', value: null };
    if (spec.learners && smallCell(m.learners, min)) return { ...base, status: 'suppressed', reason: 'min_group', value: null };
    return { ...base, status: 'ok', reason: null, value: m.value };
  });
}

/** The gap check: every field with no value (not the suppressed ones, which have data), in the template's order. */
export const gapsOf = (fields: readonly QaPackField[]): QaGap[] =>
  fields
    .filter(f => f.status === 'gap')
    .map(f => ({ key: f.key, section: f.section, source: f.source, required: f.required, reason: f.reason as QaGap['reason'] }));

/** The pack: its files (manifest.json, data.json, fields.csv, gaps.csv) and its checksum (manifest.json's sha-256). */
export async function buildPack(t: QaTemplate, scope: QaScope, fields: readonly QaPackField[], min = MIN_GROUP): Promise<QaPack> {
  const gaps = gapsOf(fields);
  const template = { id: t.id, version: t.version, standard: t.standard };
  const data = stableJson({
    format: QA_FORMAT,
    template,
    scope,
    minGroup: min,
    sections: t.sections.map(s => ({ id: s.id, fields: fields.filter(f => f.section === s.id) })),
  });
  const fieldsCsv = csv([
    ['section', 'key', 'measure', 'source', 'unit', 'learners', 'required', 'status', 'reason', 'value'],
    ...fields.map(f => [f.section, f.key, f.measure, f.source, f.unit, f.learners, f.required, f.status, f.reason, valueText(f.value)]),
  ]);
  const gapsCsv = csv([['section', 'key', 'source', 'required', 'reason'], ...gaps.map(g => [g.section, g.key, g.source, g.required, g.reason])]);
  const others: QaPackFile[] = [
    { name: 'data.json', mediaType: 'application/json', content: data },
    { name: 'fields.csv', mediaType: 'text/csv', content: fieldsCsv },
    { name: 'gaps.csv', mediaType: 'text/csv', content: gapsCsv },
  ];
  const manifest: QaManifest = {
    format: QA_FORMAT,
    template,
    scope,
    minGroup: min,
    counts: {
      fields: fields.length,
      ok: fields.filter(f => f.status === 'ok').length,
      suppressed: fields.filter(f => f.status === 'suppressed').length,
      gaps: gaps.length,
    },
    gaps,
    files: await Promise.all(
      others.map(async f => ({ name: f.name, mediaType: f.mediaType, bytes: bytesOf(f.content), sha256: await sha256Hex(f.content) })),
    ),
  };
  const text = stableJson(manifest);
  return {
    checksum: await sha256Hex(text),
    manifest,
    fields,
    files: [{ name: 'manifest.json', mediaType: 'application/json', content: text }, ...others],
  };
}
