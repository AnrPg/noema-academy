/**
 * The formats of the school's exports (plan S1-REP, docs/adr/095). Pure.
 *
 *  · A report as CSV (RFC 4180, a header of the columns' keys, UTF-8): one line per row, a suppressed cell empty and named
 *    in the last column; a text a spreadsheet would run as a formula (= + - @, a tab or a carriage return first) gets a
 *    leading apostrophe.
 *  · A report as rows ready for a spreadsheet (`noema.sheet.v1`): typed columns and rows of values, which a screen turns
 *    into an XLSX file without reading anything else.
 *  · A class's results as OneRoster 1.2 CSV (1EdTech): categories.csv, lineItems.csv and results.csv. Data minimisation: a
 *    learner is a sourcedId (the roster's own, when the class came from a roster), a score and a date — no name, no
 *    e-mail, no comment.
 */
import type { ReportTable } from '../../../contracts/school-reports.ts';

const FORMULA = /^[=+\-@\t\r]/;
/** A CSV field: quoted when it must be, a would-be formula made text. */
export function csvField(v: string | number | null): string {
  if (v === null) return '';
  let s = String(v);
  if (typeof v === 'string' && FORMULA.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
export const csvLine = (fields: readonly (string | number | null)[]): string => fields.map(csvField).join(',');
const csv = (lines: readonly (readonly (string | number | null)[])[]): string => lines.map(csvLine).join('\r\n') + '\r\n';

/** A report as CSV; its rows (header aside). */
export function reportCsv(t: ReportTable): { readonly content: string; readonly rows: number } {
  const keys = t.columns.map(c => c.key);
  const head = ['level', 'id', 'parentId', 'label', ...keys, 'suppressed'];
  const body = t.rows.map(r => [r.level, r.id, r.parentId, r.label, ...keys.map(k => r.cells[k] ?? null), r.suppressed.join(' ')]);
  return { content: csv([head, ...body]), rows: body.length };
}

export interface Sheet {
  readonly format: 'noema.sheet.v1';
  readonly sheets: readonly {
    readonly name: string;
    readonly columns: readonly { readonly key: string; readonly type: 'text' | 'count' | 'bp' | 'minutes' | 'day' }[];
    readonly rows: readonly (readonly (string | number | null)[])[];
  }[];
  readonly meta: Readonly<Record<string, string | number | null>>;
}

/** A report as rows ready for a spreadsheet: the table, and its distributions on a second sheet when it has any. */
export function reportSheet(t: ReportTable): { readonly sheet: Sheet; readonly rows: number } {
  const keys = t.columns.map(c => c.key);
  const main = {
    name: t.kind,
    columns: [
      { key: 'level', type: 'text' as const },
      { key: 'id', type: 'text' as const },
      { key: 'parentId', type: 'text' as const },
      { key: 'label', type: 'text' as const },
      ...t.columns.map(c => ({ key: c.key, type: c.unit })),
      { key: 'suppressed', type: 'text' as const },
    ],
    rows: t.rows.map(r => [r.level, r.id, r.parentId, r.label, ...keys.map(k => r.cells[k] ?? null), r.suppressed.join(' ')]),
  };
  const dist = t.rows.filter(r => r.distribution?.length);
  const second = dist.length
    ? [
        {
          name: `${t.kind}_distribution`,
          columns: [
            { key: 'id', type: 'text' as const },
            { key: 'from', type: 'bp' as const },
            { key: 'to', type: 'bp' as const },
            { key: 'count', type: 'count' as const },
          ],
          rows: dist.flatMap(r => (r.distribution ?? []).map(b => [r.id, b.from, Math.min(b.to, 10_000), b.count])),
        },
      ]
    : [];
  return {
    sheet: {
      format: 'noema.sheet.v1',
      sheets: [main, ...second],
      meta: { kind: t.kind, unitId: t.unitId, termId: t.termId, from: t.from, to: t.to, minGroup: t.minGroup },
    },
    rows: main.rows.length,
  };
}

/* ── OneRoster 1.2 results ──────────────────────────────────────────────────────────────────────────────────────────── */

export interface ResultEntry {
  readonly entryId: string;
  readonly learnerId: string;
  readonly category: string;
  /** basis points */
  readonly score: number;
  readonly assignmentId: string | null;
  readonly takenAt: number;
  readonly recordedAt: number;
}

export interface OneRosterInput {
  readonly classId: string;
  /** the class's sourcedId (the roster's, else ours) */
  readonly classSourcedId: string;
  /** our person id → their sourcedId (the roster's, else ours) */
  readonly learnerSourcedId: (learnerId: string) => string;
  readonly categories: readonly { readonly key: string; readonly name: string }[];
  /** the titles of the assignments entries came from */
  readonly assignmentTitles: ReadonlyMap<string, string>;
  /** the standing entries (corrections applied) */
  readonly entries: readonly ResultEntry[];
}

export interface CsvFile {
  readonly name: string;
  readonly content: string;
  /** a file of another type in the set (U1-QA's pack: its JSON files); default text/csv */
  readonly mediaType?: 'text/csv' | 'application/json';
}

const isoDay = (t: number): string => new Date(t).toISOString().slice(0, 10);
const isoTime = (t: number): string => new Date(t).toISOString();

/** A class's standing grades as the three files of OneRoster 1.2 results. */
export function oneRosterResults(x: OneRosterInput): { readonly files: readonly CsvFile[]; readonly rows: number } {
  const cat = (key: string) => `${x.classSourcedId}-cat-${key}`;
  // a line item per assignment; typed-in grades: one per category and day
  const itemOf = (e: ResultEntry) =>
    e.assignmentId !== null ? `${x.classSourcedId}-li-${e.assignmentId}` : `${x.classSourcedId}-li-${e.category}-${isoDay(e.takenAt)}`;
  const items = new Map<string, { title: string; category: string; day: string; modified: number }>();
  for (const e of [...x.entries].sort((a, b) => a.takenAt - b.takenAt || (a.entryId < b.entryId ? -1 : 1))) {
    const id = itemOf(e);
    const was = items.get(id);
    const title =
      e.assignmentId !== null ? (x.assignmentTitles.get(e.assignmentId) ?? e.assignmentId) : `${e.category} ${isoDay(e.takenAt)}`;
    items.set(id, { title, category: e.category, day: isoDay(e.takenAt), modified: Math.max(was?.modified ?? 0, e.recordedAt) });
  }
  const used = new Set(x.entries.map(e => e.category));
  const categories = csv([
    ['sourcedId', 'status', 'dateLastModified', 'title'],
    ...x.categories.filter(c => used.has(c.key)).map(c => [cat(c.key), 'active', '', c.name]),
  ]);
  const lineItems = csv([
    [
      'sourcedId',
      'status',
      'dateLastModified',
      'title',
      'description',
      'assignDate',
      'dueDate',
      'classSourcedId',
      'categorySourcedId',
      'gradingPeriodSourcedId',
      'resultValueMin',
      'resultValueMax',
    ],
    ...[...items].map(([id, i]) => [
      id,
      'active',
      isoTime(i.modified),
      i.title,
      '',
      i.day,
      i.day,
      x.classSourcedId,
      cat(i.category),
      '',
      0,
      100,
    ]),
  ]);
  const results = [...x.entries]
    .sort((a, b) => (itemOf(a) < itemOf(b) ? -1 : itemOf(a) > itemOf(b) ? 1 : a.learnerId < b.learnerId ? -1 : 1))
    .map(e => [
      `${x.classSourcedId}-r-${e.entryId}`,
      'active',
      isoTime(e.recordedAt),
      itemOf(e),
      x.learnerSourcedId(e.learnerId),
      'fully graded',
      (e.score / 100).toFixed(2),
      isoDay(e.takenAt),
      '',
    ]);
  return {
    files: [
      { name: 'categories.csv', content: categories },
      { name: 'lineItems.csv', content: lineItems },
      {
        name: 'results.csv',
        content: csv([
          [
            'sourcedId',
            'status',
            'dateLastModified',
            'lineItemSourcedId',
            'studentSourcedId',
            'scoreStatus',
            'score',
            'scoreDate',
            'comment',
          ],
          ...results,
        ]),
      },
    ],
    rows: results.length,
  };
}

/** The sha-256 of a text (UTF-8), hex. */
export async function sha256Hex(text: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('');
}
