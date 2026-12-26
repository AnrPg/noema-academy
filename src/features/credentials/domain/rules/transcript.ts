/**
 * The transcript of records (plan U1-GRAD, docs/adr/099): its lines from the learner's record, and the document laid
 * out for print from a snapshot and its signature. Pure: the same snapshot and signature always give the same document.
 */
import { FULL, type ScaleDef } from '../../../../contracts/gradebook.ts';
import {
  SIGNING_PREFIX,
  type TranscriptLine,
  type TranscriptSignature,
  type TranscriptSnapshot,
} from '../../../../contracts/graduation.ts';
import { A4, type PrintDocument, type PrintItem } from '../../../../contracts/print.ts';
import type { Course, ProgrammeProgress } from '../../../../contracts/programmes.ts';
import { toLabel } from '../../../gradebook/domain/scales.ts';

/** a completed course's grade: its final score in its class's scale (null: no grade) */
export interface ClassGrade {
  readonly score: number | null;
  readonly scale: ScaleDef | null;
}

/** The transcript's lines: each completed course once (its last completion), by the day completed, then code. */
export function transcriptLines(
  progress: ProgrammeProgress,
  courses: readonly Course[],
  grades: Readonly<Record<string, ClassGrade>>,
  day: (at: number) => string,
): TranscriptLine[] {
  const byId = new Map(courses.map(c => [c.id, c]));
  const last = new Map<string, ProgrammeProgress['courses'][number]>();
  for (const r of progress.courses)
    if (r.completed) {
      const was = last.get(r.courseId);
      if (!was || (r.until ?? r.from) >= (was.until ?? was.from)) last.set(r.courseId, r);
    }
  return [...last.values()]
    .map(r => {
      const g = grades[r.classId];
      const c = byId.get(r.courseId);
      return {
        courseId: r.courseId,
        code: c?.code ?? r.code,
        title: c?.title ?? r.code,
        ects: c?.ects ?? r.ects,
        termId: r.termId,
        grade: g && g.scale && g.score !== null ? toLabel(g.scale, g.score) : null,
        completedOn: day(r.until ?? r.from),
      };
    })
    .sort((a, b) =>
      a.completedOn < b.completedOn ? -1 : a.completedOn > b.completedOn ? 1 : a.code < b.code ? -1 : a.code > b.code ? 1 : 0,
    );
}

/** The ECTS-weighted mean of the completed courses' grades, in basis points (null: none graded). */
export function weightedMean(items: readonly { readonly ects: number; readonly score: number | null }[]): number | null {
  const graded = items.filter((x): x is { ects: number; score: number } => x.score !== null && x.ects > 0);
  const w = graded.reduce((s, x) => s + x.ects, 0);
  return w > 0 ? Math.max(0, Math.min(FULL, Math.round(graded.reduce((s, x) => s + x.score * x.ects, 0) / w))) : null;
}

/** The text a transcript's signature covers. */
export const signingInput = (digest: string): string => `${SIGNING_PREFIX}${digest}`;

const MARGIN = 50;
const ROW = 14;
const cut = (s: string, n: number): string => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const fmtEcts = (n: number): string => (Number.isInteger(n) ? String(n) : n.toFixed(1));

/** The document printed for a transcript: A4 pages, the table of courses carried over pages, the signature at the end. */
export function transcriptDocument(s: TranscriptSnapshot, digest: string, sig: TranscriptSignature, checkUrl: string): PrintDocument {
  const w = s.words;
  const pages: PrintItem[][] = [];
  let page: PrintItem[] = [];
  let y = 0;
  const text = (x: number, size: number, t: string, bold = false): void => {
    page.push({ kind: 'text', x, y, size, text: t, ...(bold ? { bold: true } : {}) });
  };
  const rule = (): void => {
    page.push({ kind: 'rule', x1: MARGIN, y1: y, x2: A4.width - MARGIN, y2: y, width: 0.6 });
  };
  const head = (): void => {
    y = A4.height - 60;
    text(MARGIN, 16, cut(s.institution, 60), true);
    y -= 22;
    text(MARGIN, 13, w.title);
    y -= 26;
    text(MARGIN, 10, `${w.learner}: ${cut(s.learnerName, 70)}`, true);
    y -= ROW;
    text(MARGIN, 10, `${w.programme}: ${cut(`${s.programme.code} · ${s.programme.name}`, 80)}`);
    if (s.intakeYear !== null) {
      y -= ROW;
      text(MARGIN, 10, `${w.intake}: ${String(s.intakeYear)}`);
    }
    y -= 24;
    text(MARGIN, 9, w.code, true);
    text(115, 9, w.course, true);
    text(360, 9, w.term, true);
    text(430, 9, w.ects, true);
    text(465, 9, w.grade, true);
    text(505, 9, w.completed, true);
    y -= 5;
    rule();
    y -= ROW;
  };
  const newPage = (): void => {
    pages.push(page);
    page = [];
    head();
  };
  head();
  for (const l of s.lines) {
    if (y < 150) newPage();
    text(MARGIN, 9, cut(l.code, 12));
    text(115, 9, cut(l.title, 46));
    text(360, 9, cut(l.termId ?? '', 12));
    text(430, 9, fmtEcts(l.ects));
    text(465, 9, cut(l.grade ?? '—', 7));
    text(505, 9, l.completedOn);
    y -= ROW;
  }
  if (y < 190) newPage();
  y -= 2;
  rule();
  y -= ROW + 2;
  text(MARGIN, 10, `${w.total_ects}: ${fmtEcts(s.totals.ects)} / ${fmtEcts(s.programme.ects)}`, true);
  y -= ROW;
  text(MARGIN, 10, `${w.average}: ${s.totals.average ?? '—'} (${s.totals.scale})`);
  if (s.audit) {
    y -= ROW;
    text(MARGIN, 10, s.audit.met ? w.requirements_met : w.requirements_open);
  }
  y -= ROW + 6;
  text(MARGIN, 9, `${w.issued}: ${s.issuedOn}`);
  y -= ROW;
  text(MARGIN, 8, `${w.signed}: Ed25519 · ${sig.kid}`);
  for (let i = 0; i < sig.value.length; i += 90) {
    y -= 10;
    text(MARGIN, 7, sig.value.slice(i, i + 90));
  }
  y -= ROW;
  text(MARGIN, 8, `${w.check}: ${cut(checkUrl, 110)}`);
  pages.push(page);
  const n = pages.length;
  return {
    title: `${w.title} · ${s.learnerName}`,
    author: s.institution,
    language: s.language,
    width: A4.width,
    height: A4.height,
    pages: pages.map((p, i) => [
      ...p,
      { kind: 'text', x: A4.width - MARGIN - 40, y: 30, size: 8, text: `${w.page} ${String(i + 1)} / ${String(n)}` },
    ]),
    meta: { NoemaTranscriptDigest: digest, NoemaSignature: `${sig.alg}.${sig.kid}.${sig.value}` },
  };
}
