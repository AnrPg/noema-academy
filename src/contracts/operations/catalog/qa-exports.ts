/**
 * Quality-assurance packs of a programme (plan U1-QA, docs/adr/106), on the server (noema-api): the templates (plugins:
 * ESG 2015, HAHE's), a preview with the gap check, the export (a job the worker runs) and its history with checksums.
 * Behind the tenant's switch `qa_exports` (and `programmes`; docs/adr/016): off, refused with the reason switched_off, and
 * the receipts stay. A number about fewer than five learners is suppressed and marked; teachers are counted together,
 * never ranked; the same request on the same data gives the same bytes.
 */
import { job, query } from '../define.ts';
import { arr, bool, int, num, obj, oneOf, str } from '../schemas.ts';
import type { JsonSchema, OperationDescriptor } from '../descriptor.ts';
import { PROGRAMME_CODE_PATTERN, PROGRAMME_ID } from '../../programmes.ts';
import { PERIOD_ID_PATTERN, UNIT_ID_PATTERN } from '../../school.ts';
import { EXPORT_ID_PATTERN } from '../../school-reports.ts';
import {
  DAY_PATTERN,
  QA_FIELD_KEY_PATTERN,
  QA_FIELD_STATUSES,
  QA_FORMAT,
  QA_LIMITS as L,
  QA_MEASURE_IDS,
  QA_REASONS,
  QA_SECTION_ID_PATTERN,
  QA_SOURCES,
  QA_TEMPLATE_ID_PATTERN,
  QA_UNITS,
} from '../../qa-exports.ts';

const TENANT_ID = str({ pattern: '^tn_[A-Za-z0-9_-]{6,64}$' });
const PROGRAMME = str({ pattern: PROGRAMME_ID.programme });
const TERM_ID = str({ pattern: PERIOD_ID_PATTERN });
const TEMPLATE_ID = str({ pattern: QA_TEMPLATE_ID_PATTERN });
const DAY = str({ pattern: DAY_PATTERN });
const WHEN = str({ pattern: '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$' });
const SHA = str({ pattern: '^[0-9a-f]{64}$' });
const PERSON = str({ minLength: 1, maxLength: 200 });
const SECTION_ID = str({ pattern: QA_SECTION_ID_PATTERN });
const FIELD_KEY = str({ pattern: QA_FIELD_KEY_PATTERN });
const MEDIA = oneOf(['application/json', 'text/csv']);
const nullable = (s: JsonSchema): JsonSchema => ({ ...s, type: [s['type'] as string, 'null'] });
const text = { type: 'object', additionalProperties: str({ maxLength: L.maxTitle }), description: 'words per locale (en always)' };
const standard = obj({ name: str({ maxLength: 60 }), version: str({ maxLength: 40 }), url: str({ maxLength: 400 }) }, [
  'name',
  'version',
  'url',
]);
const templateRef = obj({ id: TEMPLATE_ID, version: str({ maxLength: 20 }), standard }, ['id', 'version', 'standard']);

const template = obj(
  {
    id: TEMPLATE_ID,
    version: str({ maxLength: 20 }),
    standard,
    title: text,
    locales: arr(str({ maxLength: 12 })),
    sections: arr(obj({ id: SECTION_ID, title: text }, ['id', 'title'])),
    fields: arr(
      obj(
        {
          key: FIELD_KEY,
          section: SECTION_ID,
          measure: oneOf(QA_MEASURE_IDS),
          source: oneOf(QA_SOURCES),
          unit: oneOf(QA_UNITS),
          learners: bool(),
          required: bool(),
        },
        ['key', 'section', 'measure', 'source', 'unit', 'learners', 'required'],
      ),
    ),
  },
  ['id', 'version', 'standard', 'title', 'locales', 'sections', 'fields'],
);
const bin = obj({ from: int({ minimum: 0 }), to: int({ minimum: 0 }), count: int({ minimum: 0 }) }, ['from', 'to', 'count']);
const field = obj(
  {
    key: FIELD_KEY,
    section: SECTION_ID,
    measure: oneOf(QA_MEASURE_IDS),
    source: oneOf(QA_SOURCES),
    unit: oneOf(QA_UNITS),
    learners: bool(),
    required: bool(),
    status: oneOf(QA_FIELD_STATUSES),
    reason: { enum: [...QA_REASONS, null] },
    value: nullable(num({ description: 'null unless status ok; a flag is 1 or 0; null for a distribution (see bins)' })),
    bins: nullable(arr(bin, { description: 'a distribution’s bins, small ones merged: null unless status ok and unit bins' })),
  },
  ['key', 'section', 'measure', 'source', 'unit', 'learners', 'required', 'status', 'reason', 'value', 'bins'],
);
const scope = obj(
  {
    tenantId: TENANT_ID,
    programmeId: PROGRAMME,
    programmeCode: str({ pattern: PROGRAMME_CODE_PATTERN }),
    unitId: nullable(str({ pattern: UNIT_ID_PATTERN })),
    termIds: arr(TERM_ID),
    from: DAY,
    asOf: DAY,
    until: WHEN,
    timeZone: str({ maxLength: 64 }),
  },
  ['tenantId', 'programmeId', 'programmeCode', 'unitId', 'termIds', 'from', 'asOf', 'until', 'timeZone'],
);
const gap = obj({ key: FIELD_KEY, section: SECTION_ID, source: oneOf(QA_SOURCES), required: bool(), reason: oneOf(QA_REASONS) }, [
  'key',
  'section',
  'source',
  'required',
  'reason',
]);
const manifest = obj(
  {
    format: oneOf([QA_FORMAT]),
    template: templateRef,
    scope,
    minGroup: int({ minimum: 1 }),
    counts: obj({ fields: int({ minimum: 0 }), ok: int({ minimum: 0 }), suppressed: int({ minimum: 0 }), gaps: int({ minimum: 0 }) }, [
      'fields',
      'ok',
      'suppressed',
      'gaps',
    ]),
    gaps: arr(gap),
    files: arr(
      obj({ name: str({ maxLength: 60 }), mediaType: MEDIA, bytes: int({ minimum: 0 }), sha256: SHA }, [
        'name',
        'mediaType',
        'bytes',
        'sha256',
      ]),
    ),
  },
  ['format', 'template', 'scope', 'minGroup', 'counts', 'gaps', 'files'],
);
const request = {
  tenantId: TENANT_ID,
  templateId: TEMPLATE_ID,
  programmeId: PROGRAMME,
  termIds: arr(TERM_ID, { minItems: 1, maxItems: L.maxTerms }),
  asOf: DAY,
};
const requestRequired = ['tenantId', 'templateId', 'programmeId', 'termIds', 'asOf'];
const errors = ['state.not_found', 'input.constraint'] as const;
const example = {
  tenantId: 'tn_abc123',
  templateId: 'hahe-programme@1',
  programmeId: 'pg_phys0001',
  termIds: ['cp_autumn26', 'cp_spring27'],
  asOf: '2027-06-30',
};
const WHO = 'The institution’s managers (who read every source whole, so a pack is the same whoever of them makes it).';

export const QA_EXPORT_OPERATIONS: readonly OperationDescriptor[] = [
  query({
    name: 'report.list_qa_templates',
    context: 'C19',
    summary:
      'The quality-assurance templates the institution can export to — each a plugin (ESG 2015, the Greek HAHE’s for an undergraduate programme; a deployment may add more): the standard it follows, its sections in its own words, and every field with the measure it holds and where that comes from (its source), whether it is about learners (suppressed below five) and whether the standard requires it. With the sources available in the tenant (a source whose feature is switched off gives gaps).',
    audiences: ['admin', 'agent'],
    input: obj({ tenantId: TENANT_ID }, ['tenantId']),
    output: obj(
      {
        templates: arr(template),
        sources: arr(obj({ source: oneOf(QA_SOURCES), available: bool() }, ['source', 'available'])),
        minGroup: int({ minimum: 1 }),
      },
      ['templates', 'sources', 'minGroup'],
    ),
    errors: ['state.not_found'],
    examples: [{ title: 'Which templates?', audience: 'admin', input: { tenantId: 'tn_abc123' } }],
    nextActions: ['report.preview_qa_pack'],
    runs: 'server',
    mcp: true,
  }),
  query({
    name: 'report.preview_qa_pack',
    context: 'C19',
    summary: `The pack a template gives for a programme, its terms and an as-of day, without keeping it: every field with its value, suppressed (about fewer than five learners: no number, marked min_group) or a gap (no_data, switched_off, manual), the gap check in the manifest and the checksum the export will have on the same data. Nothing after the as-of day counts; the as-of day may not be in the future. ${WHO}`,
    audiences: ['admin', 'agent'],
    input: obj(request, requestRequired),
    output: obj({ checksum: SHA, manifest, fields: arr(field) }, ['checksum', 'manifest', 'fields']),
    errors: [...errors],
    examples: [{ title: 'Check the gaps first', audience: 'admin', input: example }],
    nextActions: ['report.export_qa_pack'],
    costClass: 'medium',
    timeoutMs: 30_000,
    runs: 'server',
    mcp: true,
  }),
  job({
    name: 'report.export_qa_pack',
    context: 'C19',
    summary: `Export a programme’s quality-assurance pack: checked and audited now, made by the worker as the person who asked. The job’s result (jobs.get) is its receipt and its files — manifest.json (every other file with its size and sha-256, the gap check, the counts), data.json, fields.csv and gaps.csv — the same bytes for the same request on the same data; the receipt keeps the manifest’s sha-256 (the pack’s checksum), never the content; integ.get_export makes it again and says whether it came out the same. ${WHO}`,
    audiences: ['admin', 'agent'],
    input: obj(request, requestRequired),
    output: obj({ id: str(), state: oneOf(['queued', 'running', 'done', 'failed']) }, ['id', 'state']),
    errors: [...errors],
    emits: ['QaPackExportRequested'],
    nextActions: ['jobs.get', 'report.list_qa_exports'],
    examples: [{ title: 'The pack for the panel', audience: 'admin', input: example }],
    runs: 'server',
    mcp: true,
  }),
  query({
    name: 'report.list_qa_exports',
    context: 'C19',
    summary:
      'The history of quality-assurance packs, newest first (of one programme when given): what each was made of (template, programme, terms, as-of day), how many fields, its checksum (the manifest’s sha-256), who and when. The institution’s managers.',
    audiences: ['admin', 'agent'],
    input: obj({ tenantId: TENANT_ID, programmeId: PROGRAMME, limit: int({ minimum: 1, maximum: L.maxList }) }, ['tenantId']),
    output: obj(
      {
        exports: arr(
          obj(
            {
              id: str({ pattern: EXPORT_ID_PATTERN }),
              templateId: TEMPLATE_ID,
              programmeId: PROGRAMME,
              termIds: arr(TERM_ID),
              asOf: DAY,
              fields: int({ minimum: 0 }),
              checksum: SHA,
              requestedBy: PERSON,
              requestedAt: WHEN,
            },
            ['id', 'templateId', 'programmeId', 'termIds', 'asOf', 'fields', 'checksum', 'requestedBy', 'requestedAt'],
          ),
        ),
      },
      ['exports'],
    ),
    errors: ['state.not_found'],
    examples: [{ title: 'Our packs', audience: 'admin', input: { tenantId: 'tn_abc123', programmeId: 'pg_phys0001' } }],
    nextActions: ['integ.get_export'],
    runs: 'server',
    mcp: true,
  }),
];
