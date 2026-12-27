/**
 * What the screens of "grad" share (docs/adr/101, 102, 103): the base (words under inst.grad.*), the catalogue they name
 * courses and programmes from, a rule's node and a set of courses as a sentence, the audit's requirements (the root's
 * children of the explanation tree) and what is missing in words, and the transcript as a document (its snapshot, in the
 * words it was printed with).
 */
import { html, nothing, type TemplateResult } from 'lit';
import type {
  CredCheckProgressOutput,
  CredPreviewTranscriptOutput,
  EnrolListCoursesOutput,
  EnrolListProgrammesOutput,
} from '../../../contracts/generated/ops-sdk.ts';
import type { CourseSet, Explained, Missing, NodeKind, TranscriptSnapshot } from '../../../contracts/graduation.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import { P5Screen } from '../../../ui/screens/inst/p5-kit.ts';

export type Course = EnrolListCoursesOutput['courses'][number];
export type Programme = EnrolListProgrammesOutput['programmes'][number];
export type AuditRow = CredCheckProgressOutput['audits'][number];
export type Transcript = NonNullable<CredPreviewTranscriptOutput['transcript']>;

/** a node of a rule as the editor keeps it (a new node has no id until the server gives it one) */
export interface EditNode {
  kind: NodeKind;
  id?: string;
  label?: string;
  n?: number;
  children?: EditNode[];
  courseId?: string;
  min?: number | string;
  max?: number;
  scale?: string;
  weighting?: 'ects' | 'plain';
  from?: CourseSet;
  programmeId?: string;
}

export const GROUP_KINDS: readonly NodeKind[] = ['all_of', 'any_of', 'at_least'];
export const LEAF_KINDS: readonly NodeKind[] = [
  'course_passed',
  'course_grade',
  'all_passed',
  'min_ects',
  'max_ects',
  'min_average',
  'in_programme',
];
export const SCALES = ['gr10', 'gr20', 'percent', 'letter_af', 'ects'] as const;
export const isGroupKind = (k: NodeKind): boolean => GROUP_KINDS.includes(k);

export interface GradCatalogue {
  readonly courses: ReadonlyMap<string, Course>;
  readonly programmes: readonly Programme[];
}

export async function loadGradCatalogue(ctx: InstContext): Promise<GradCatalogue> {
  const [c, p] = await Promise.all([
    ctx.ops.enrolListCourses({ tenantId: ctx.tenant.id }),
    ctx.ops.enrolListProgrammes({ tenantId: ctx.tenant.id }),
  ]);
  return { courses: new Map(c.courses.map(x => [x.id, x])), programmes: p.programmes };
}

/** the base of the screens of "grad" */
export class GradScreen extends P5Screen {
  constructor() {
    super();
    this.wordsAt = 'inst.grad.';
  }

  ects(n: number): string {
    return this.w('ects', { n: this.num(n) });
  }

  course(cat: GradCatalogue, id: string | undefined): string {
    const c = id ? cat.courses.get(id) : undefined;
    return c ? `${c.code} ${c.title}` : this.w('node.someCourse');
  }

  programmeName(cat: GradCatalogue, id: string | undefined): string {
    return cat.programmes.find(p => p.id === id)?.name ?? this.w('node.someProgramme');
  }

  scaleName(s: string | undefined): string {
    return s && this.i18n.has('inst.grad.scale.' + s) ? this.w('scale.' + s) : this.w('scale.own');
  }

  /** a set of courses in words */
  setWords(cat: GradCatalogue, s: CourseSet | undefined): string {
    if (!s || !Object.keys(s).length) return this.w('set.all');
    const parts: string[] = [];
    if (s.programmeId && s.kind) parts.push(this.w('set.' + s.kind, { programme: this.programmeName(cat, s.programmeId) }));
    else if (s.programmeId) parts.push(this.w('set.programme', { programme: this.programmeName(cat, s.programmeId) }));
    if (s.level) parts.push(this.w('set.level', { n: s.level }));
    if (s.codePrefixes?.length) parts.push(this.w('set.prefix', { list: this.i18n.format.list([...s.codePrefixes]) }));
    if (s.courses?.length) parts.push(this.i18n.format.list(s.courses.map(c => cat.courses.get(c)?.code ?? '?')));
    if (s.unitId) parts.push(this.w('set.unit'));
    return this.i18n.format.list(parts);
  }

  /** a node of a rule as a sentence */
  sentence(cat: GradCatalogue, n: EditNode): string {
    switch (n.kind) {
      case 'all_of':
      case 'any_of':
        return this.w('node.' + n.kind);
      case 'at_least':
        return this.w('node.at_least', { n: n.n ?? 1 });
      case 'course_passed':
        return this.w('node.course_passed', { course: this.course(cat, n.courseId) });
      case 'course_grade':
        return this.w('node.course_grade', {
          course: this.course(cat, n.courseId),
          min: String(n.min ?? ''),
          scale: this.scaleName(n.scale),
        });
      case 'all_passed':
        return this.w('node.all_passed', { set: this.setWords(cat, n.from) });
      case 'min_ects':
        return this.w('node.min_ects', { n: this.num(Number(n.min ?? 0)), set: this.setWords(cat, n.from) });
      case 'max_ects':
        return this.w('node.max_ects', { n: this.num(n.max ?? 0), set: this.setWords(cat, n.from) });
      case 'min_average':
        return this.w('node.min_average', { min: String(n.min ?? ''), scale: this.scaleName(n.scale), set: this.setWords(cat, n.from) });
      case 'in_programme':
        return this.w('node.in_programme', { programme: this.programmeName(cat, n.programmeId) });
    }
  }

  /** a rule's node by name: its label, else its sentence */
  reqName(cat: GradCatalogue, n: EditNode): string {
    return n.label?.trim() || this.sentence(cat, n);
  }

  /** an audited requirement by name: its label, else its one course, else what kind of requirement it is (an audit
   * carries no course sets, so no sentence) */
  auditName(cat: GradCatalogue, e: Explained): string {
    if (e.label?.trim()) return e.label.trim();
    if (e.kind === 'course_passed' || e.kind === 'course_grade') {
      const m = e.missing.find(x => x.kind === 'course' || x.kind === 'grade');
      const id = m && 'courseId' in m ? m.courseId : e.counted[0];
      if (id) return this.course(cat, id);
    }
    return this.w('req.' + e.kind);
  }

  /** what a requirement has of what it needs, in words */
  measureWords(e: Explained): string {
    if (e.shown) return this.w('have.grade', { have: e.shown.have ?? '–', need: e.shown.need });
    return this.w('have.' + e.measure, { have: this.num(e.have), need: this.num(e.need) });
  }

  /** one thing missing in words */
  missingWords(cat: GradCatalogue, m: Missing): string {
    switch (m.kind) {
      case 'course':
        return this.w('missing.course', { course: this.course(cat, m.courseId) });
      case 'grade':
        return this.w('missing.grade', { course: this.course(cat, m.courseId), need: m.need });
      case 'ects':
        return this.w('missing.ects', { n: this.num(m.ects) });
      case 'over':
        return this.w('missing.over', { n: this.num(m.ects) });
      case 'average':
        return this.w('missing.average', { need: m.need });
      case 'programme':
        return this.w('missing.programme', { programme: this.programmeName(cat, m.programmeId) });
      case 'choose':
        return this.w('missing.choose', { n: m.n, of: m.options.length });
    }
  }

  /** the transcript as it prints: its own words, its lines, its totals; the check address of an issued one */
  transcriptDoc(t: Transcript, foot: TemplateResult | typeof nothing = nothing): TemplateResult {
    const s = t.snapshot as unknown as TranscriptSnapshot;
    const W = s.words;
    return html`<article class="p5-doc" lang=${s.language} aria-label=${W.title}>
      <div class="p5-dsm">${s.institution}</div>
      <h2>${W.title}</h2>
      <div class="p5-dsm">${s.programme.code} · ${s.programme.name}</div>
      <div><b>${s.learnerName}</b>${s.intakeYear ? html` · ${W.intake} ${s.intakeYear}` : nothing}</div>
      <table>
        <thead>
          <tr>
            <th scope="col">${W.code}</th>
            <th scope="col">${W.course}</th>
            <th scope="col" class="p5-n">${W.ects}</th>
            <th scope="col" class="p5-n">${W.grade}</th>
          </tr>
        </thead>
        <tbody>
          ${s.lines.map(
            l =>
              html`<tr>
                <td>${l.code}</td>
                <td>${l.title}</td>
                <td class="p5-n">${this.num(l.ects)}</td>
                <td class="p5-n">${l.grade ?? '–'}</td>
              </tr>`,
          )}
        </tbody>
      </table>
      <div class="p5-dft">
        <span
          >${W.total_ects}: ${this.num(s.totals.ects)}${s.totals.average ? html` · ${W.average}: ${s.totals.average}` : nothing}<br />${
            s.audit ? (s.audit.met ? W.requirements_met : W.requirements_open) : nothing
          }</span
        >
        <span>${W.issued}: ${this.day(s.issuedOn)}${t.preview ? html` · <b>${this.w('doc.preview')}</b>` : nothing}</span>
      </div>
      ${foot}
    </article>`;
  }
}

/** the audit's requirements: the root's children (the root itself when it has none) */
export const requirements = (tree: Explained | undefined): readonly Explained[] =>
  tree ? (tree.children?.length ? tree.children : [tree]) : [];
