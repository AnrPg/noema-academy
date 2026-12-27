/**
 * What the screens of "qa" share (docs/adr/106, 103): the area's words (inst.quality.*; the backend's own under
 * inst.qa.*), what a run picks from (the templates, the programmes, the terms of the calendar, today), a template's
 * title in the interface's language, a field's name and value as people read them, the screen that fixes a gap, and a
 * file of the pack handed to the person.
 */
import { css, html, nothing, type TemplateResult } from 'lit';
import type {
  EnrolListProgrammesOutput,
  ReportListQaTemplatesOutput,
  ReportPreviewQaPackOutput,
} from '../../../contracts/generated/ops-sdk.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import { adoptInstCss } from '../../../ui/screens/inst/kit.ts';
import { P5Screen } from '../../../ui/screens/inst/p5-kit.ts';

export type Template = ReportListQaTemplatesOutput['templates'][number];
export type TemplateField = Template['fields'][number];
export type Source = ReportListQaTemplatesOutput['sources'][number];
export type Preview = ReportPreviewQaPackOutput;
export type PackField = Preview['fields'][number];
export type Gap = Preview['manifest']['gaps'][number];
export type Programme = EnrolListProgrammesOutput['programmes'][number];
export interface Term {
  readonly id: string;
  readonly name: string;
  readonly startsOn: string;
  readonly endsOn: string;
}
export interface PackFile {
  readonly name: string;
  readonly content: string;
  readonly mediaType?: string;
}

/** what a run picks from */
export interface QaSetup {
  readonly templates: readonly Template[];
  readonly sources: readonly Source[];
  readonly minGroup: number;
  readonly programmes: readonly Programme[];
  readonly terms: readonly Term[];
  readonly today: string;
}

export async function loadQaSetup(ctx: InstContext): Promise<QaSetup> {
  const tenantId = ctx.tenant.id;
  const [t, p, cal] = await Promise.all([
    ctx.ops.reportListQaTemplates({ tenantId }),
    ctx.ops.enrolListProgrammes({ tenantId }),
    ctx.ops.orgGetCalendar({ tenantId }),
  ]);
  return {
    templates: t.templates,
    sources: t.sources,
    minGroup: t.minGroup,
    programmes: p.programmes.filter(x => x.status === 'active'),
    terms: cal.periods
      .filter(x => x.kind === 'term')
      .map(x => ({ id: x.id, name: x.name, startsOn: x.startsOn, endsOn: x.endsOn }))
      .sort((a, b) => a.startsOn.localeCompare(b.startsOn)),
    today: cal.today,
  };
}

/** the screen that fixes a gap: where its source is kept, or the switch that is off */
export function fixScreen(gap: Pick<Gap, 'source' | 'reason'>): { readonly id: string; readonly params?: Record<string, string> } | null {
  if (gap.reason === 'switched_off') return { id: 'admin.settings' };
  if (gap.reason === 'manual' || gap.reason === 'min_group') return null;
  switch (gap.source) {
    case 'programme.structure':
    case 'programme.cohort':
    case 'programme.registrations':
      return { id: 'prog.programmes' };
    case 'report.results':
    case 'report.attendance':
      return { id: 'grades.dashboard' };
    case 'graduation.rules':
    case 'graduation.graduates':
      return { id: 'grad.rules' };
    case 'staff.teaching':
      return { id: 'admin.members' };
    default:
      return null;
  }
}

/** hands the person one file of a pack (text: JSON or CSV) */
export function saveText(doc: Document, f: PackFile): void {
  const url = URL.createObjectURL(new Blob([f.content], { type: f.mediaType ?? 'text/plain' }));
  const a = doc.createElement('a');
  a.href = url;
  a.download = f.name;
  doc.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 30_000);
}

/** the files a job's result or a remade export holds */
export function packFiles(v: unknown): PackFile[] {
  const files = typeof v === 'object' && v !== null ? (v as { files?: unknown }).files : undefined;
  return Array.isArray(files)
    ? files.filter(
        (f): f is PackFile =>
          typeof f === 'object' && f !== null && typeof (f as PackFile).name === 'string' && typeof (f as PackFile).content === 'string',
      )
    : [];
}

/** the base of the screens of "qa" */
export class QaScreen extends P5Screen {
  protected override wordsAt = 'inst.quality.';

  override connectedCallback(): void {
    super.connectedCallback();
    adoptInstCss(this.ownerDocument, 'inst-qa', QA_CSS);
  }

  /** words kept per locale (a template's title, a section's): the interface's language, else English */
  local(words: Readonly<Record<string, unknown>>): string {
    for (const l of this.i18n.chain()) {
      const v = words[l] ?? words[l.split('-')[0] ?? l];
      if (typeof v === 'string' && v) return v;
    }
    const en = words['en'];
    return typeof en === 'string' ? en : '';
  }

  templateName(t: Template | undefined, id: string): string {
    return t ? `${t.standard.name} ${t.standard.version}` : id;
  }

  section(t: Template | undefined, id: string): string {
    const s = t?.sections.find(x => x.id === id);
    return s ? this.local(s.title) : id;
  }

  /** a field's name: its measure, or for a field the institution writes, its key's own word */
  fieldName(f: Pick<TemplateField, 'key' | 'measure'>): string {
    if (f.measure !== 'manual') return this.t('inst.qa.measure.' + f.measure);
    const tail = f.key.split('.').pop() ?? f.key;
    return this.w('manualField', { name: tail.replace(/_/g, ' ') });
  }

  source(s: string): string {
    return this.t('inst.qa.source.' + s.replace('.', '_'));
  }

  reason(r: string): string {
    return this.t('inst.qa.reason.' + r);
  }

  /** a value as people read it, by its unit */
  value(f: PackField): string {
    if (f.status !== 'ok') return '—';
    const v = typeof f.value === 'number' ? f.value : null;
    switch (f.unit) {
      case 'bp':
        return v === null ? '—' : this.i18n.format.percent(v / 10_000, { maximumFractionDigits: 1 });
      case 'ects':
        return v === null ? '—' : this.w('ects', { n: this.num(v) });
      case 'months':
        return v === null ? '—' : this.w('months', { n: v });
      case 'ratio_x100':
        return v === null ? '—' : this.num(v / 100, 2);
      case 'likert_x100':
        return v === null ? '—' : this.w('likert', { n: this.num(v / 100, 2) });
      case 'flag':
        return v === null ? '—' : this.w(v ? 'yes' : 'no');
      case 'bins': {
        const bins = Array.isArray(f.bins) ? (f.bins as { from: number; to: number; count: number }[]) : [];
        return bins.map(b => this.w('bin', { from: b.from, to: b.to, n: b.count })).join(' · ') || '—';
      }
      case 'text':
        return typeof f.value === 'string' ? f.value : '—';
      default:
        return v === null ? '—' : this.num(v, 0);
    }
  }

  /** a short checksum, the whole one for screen readers and on hover */
  hash(sum: string): TemplateResult {
    return html`<span class="p5-hash" title=${sum} aria-label=${this.w('checksumFull', { sum })}>${sum.slice(0, 12)}…</span>`;
  }

  /** a gap or a field's state as a chip */
  statusChip(status: PackField['status']): TemplateResult {
    const cls = status === 'ok' ? 'p5-ok' : status === 'suppressed' ? 'p5-warn' : 'p5-bad';
    return html`<span class="p5-chip ${cls}">${this.t('inst.qa.status.' + status)}</span>`;
  }

  /** the link that fixes a gap, when one screen does */
  fixLink(ctx: InstContext, gap: Pick<Gap, 'source' | 'reason'>): TemplateResult | typeof nothing {
    const s = fixScreen(gap);
    return s ? html`<a class="qa-fix" href=${ctx.href(s.id, s.params ?? {})}>${this.w('gap.fix')}</a>` : nothing;
  }
}

/** the area's few own classes, beside the phase-5 sheet (p5-kit) */
export const QA_CSS = css`
  .ia-p5 .qa-preview {
    display: grid;
    gap: 14px;
  }
  .ia-p5 .qa-preview .qa-terms {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 16px;
  }
  .ia-p5 .qa-fields .qa-section th {
    padding-block-start: 14px;
    background: transparent;
    color: var(--ia-ink2);
    font-size: 0.85rem;
    font-weight: 600;
  }
  .ia-p5 .qa-fields td:last-child {
    white-space: nowrap;
  }
  .ia-p5 .qa-sum {
    overflow-wrap: anywhere;
  }
  .ia-p5 .qa-done {
    grid-template-columns: minmax(0, 1fr);
  }
  .ia-p5 .qa-done dl,
  .ia-p5 .qa-done dl > div {
    min-inline-size: 0;
  }
  .ia-p5 .qa-job > span,
  .ia-p5 .qa-done .ia-row > span,
  .ia-p5 .qa-nogaps > span {
    min-inline-size: 0;
    white-space: normal;
  }
  .ia-p5 .qa-fix {
    margin-inline-start: 6px;
  }
  .ia-p5 .qa-gaps .ia-item {
    gap: 2px;
  }
  @media (max-width: 640px) {
    .ia-p5 .qa-fields tr.qa-section {
      margin-block-end: 4px;
      padding: 0;
      border: 0;
    }
    .ia-p5 .qa-fields .qa-section th {
      display: block;
      padding: 10px 0 0;
    }
  }
`;
