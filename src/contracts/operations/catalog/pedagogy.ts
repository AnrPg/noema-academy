/**
 * The pedagogy catalogue (plan PD1-CAT, context C17, docs/adr/055), on the server (noema-api): read an axis or a term,
 * search terms in any language, import a release (platform operators only) and propose a correction (it changes nothing
 * until a person approves it into a new release).
 */
import { command, query } from '../define.ts';
import { arr, bool, int, obj, oneOf, str } from '../schemas.ts';
import type { JsonSchema, OperationDescriptor } from '../descriptor.ts';
import {
  ACTIVITY_KINDS,
  AXIS_FAMILIES,
  AXIS_IDS,
  AXIS_RULE_MODES,
  AXIS_SELECTIONS,
  BINDING_COVERAGE,
  CORRECTION_FIELDS,
  CORRECTION_ID_PATTERN,
  CORRECTION_TARGETS,
  COVERAGE_RULES,
  EVIDENCE_LEVELS,
  FIELD_ID_PATTERN,
  HASH_PATTERN,
  MAX_CORRECTION_TEXT,
  MAX_DECISIONS,
  MAX_RELEASE_BODY,
  MAX_SEARCH_HITS,
  PEDAGOGY_ID_PATTERN,
  PEDAGOGY_LANGS,
  RELEASE_FORMAT,
  RELEASE_VERSION_PATTERN,
  TEMPLATE_FAMILIES,
  UNRATED,
} from '../../pedagogy.ts';

const ID = str({ pattern: PEDAGOGY_ID_PATTERN, maxLength: 80 });
const WHEN = str({ pattern: '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$' });
const FIELD = str({ pattern: FIELD_ID_PATTERN, maxLength: 120 });
const VERSION = str({ pattern: RELEASE_VERSION_PATTERN });
const AXIS = oneOf([...AXIS_IDS]);
const EVIDENCE = oneOf([...EVIDENCE_LEVELS]);
const text = (max: number): JsonSchema => str({ minLength: 1, maxLength: max });
const localized = (max: number, required: readonly string[] = ['en']): JsonSchema =>
  obj(Object.fromEntries(PEDAGOGY_LANGS.map(l => [l, text(max)])), required);
const NAME = localized(200);
const LONG = localized(4000, []);
const ALIASES = arr(text(200), { maxItems: 60 });

const subAxis = obj({ id: ID, name: NAME, question: localized(300) }, ['id', 'name']);
const axis = obj(
  {
    id: AXIS,
    number: int({ minimum: 1, maximum: 20 }),
    family: oneOf([...AXIS_FAMILIES]),
    selection: oneOf([...AXIS_SELECTIONS]),
    name: NAME,
    question: localized(300),
    summary: LONG,
    subAxes: arr(subAxis, { maxItems: 20 }),
  },
  ['id', 'number', 'family', 'selection', 'name', 'question', 'subAxes'],
);
const dimensionUse = obj(
  {
    dimension: ID,
    required: bool(),
    values: arr(ID, { minItems: 1, maxItems: 40 }),
    coverage: obj({ rule: oneOf([...COVERAGE_RULES]), min: int({ minimum: 1, maximum: 100 }) }, ['rule']),
  },
  ['dimension', 'required', 'coverage'],
);
const term = obj(
  {
    id: ID,
    axis: AXIS,
    subAxis: ID,
    name: NAME,
    aliases: ALIASES,
    field: FIELD,
    group: ID,
    summary: LONG,
    evidence: EVIDENCE,
    activityKind: oneOf([...ACTIVITY_KINDS]),
    itemDimensions: arr(dimensionUse, { maxItems: 20 }),
  },
  ['id', 'axis', 'name', 'aliases', 'field', 'itemDimensions'],
);
const dimension = obj(
  {
    id: ID,
    name: NAME,
    summary: LONG,
    ordered: bool(),
    values: arr(obj({ id: ID, name: NAME }, ['id', 'name']), { minItems: 2, maxItems: 40 }),
  },
  ['id', 'name', 'ordered', 'values'],
);
const rule = obj({ axis: AXIS, mode: oneOf([...AXIS_RULE_MODES]), terms: arr(ID, { minItems: 1, maxItems: 100 }) }, [
  'axis',
  'mode',
  'terms',
]);
const template = obj(
  {
    id: ID,
    name: NAME,
    aliases: ALIASES,
    family: oneOf([...TEMPLATE_FAMILIES]),
    field: FIELD,
    summary: LONG,
    people: text(300),
    evidence: EVIDENCE,
    rules: arr(rule, { maxItems: 20 }),
  },
  ['id', 'name', 'aliases', 'family', 'field', 'rules'],
);
const field = obj({ id: FIELD, parent: FIELD, name: NAME }, ['id', 'name']);
const binding = obj(
  { term: ID, rules: arr(str({ pattern: '^[a-z0-9_]{1,80}$' }), { minItems: 1, maxItems: 20 }), coverage: oneOf([...BINDING_COVERAGE]) },
  ['term', 'rules', 'coverage'],
);
const release = obj(
  {
    format: oneOf([RELEASE_FORMAT]),
    version: VERSION,
    source: text(300),
    fields: arr(field, { maxItems: 200 }),
    axes: arr(axis, { minItems: 20, maxItems: 20 }),
    dimensions: arr(dimension, { maxItems: 200 }),
    terms: arr(term, { maxItems: 5000 }),
    templates: arr(template, { maxItems: 500 }),
    bindings: arr(binding, { maxItems: 500 }),
  },
  ['format', 'version', 'source', 'fields', 'axes', 'dimensions', 'terms', 'templates', 'bindings'],
);

const releaseRef = obj({ version: VERSION, hash: str({ pattern: HASH_PATTERN }) }, ['version', 'hash']);
const termBrief = obj(
  { id: ID, axis: AXIS, subAxis: ID, name: NAME, field: FIELD, evidence: EVIDENCE, activityKind: oneOf([...ACTIVITY_KINDS]) },
  ['id', 'axis', 'name', 'field'],
);
/** a term on its axis's page: its brief, the first sentence of its summary in each language it has, and how many item dimensions it needs */
const axisTerm = obj(
  {
    id: ID,
    axis: AXIS,
    subAxis: ID,
    name: NAME,
    field: FIELD,
    evidence: EVIDENCE,
    activityKind: oneOf([...ACTIVITY_KINDS]),
    line: localized(200, []),
    needs: int({ minimum: 0, maximum: 20 }),
  },
  ['id', 'axis', 'name', 'field', 'needs'],
);
/** an axis on the catalogue's home: what it is, without its summary, and how many terms it has */
const axisRow = obj(
  {
    id: AXIS,
    number: int({ minimum: 1, maximum: 20 }),
    family: oneOf([...AXIS_FAMILIES]),
    selection: oneOf([...AXIS_SELECTIONS]),
    name: NAME,
    question: localized(300),
    subAxes: arr(subAxis, { maxItems: 20 }),
    terms: int({ minimum: 0 }),
  },
  ['id', 'number', 'family', 'selection', 'name', 'question', 'subAxes', 'terms'],
);
const counts = obj(
  { axes: int({ minimum: 0 }), terms: int({ minimum: 0 }), templates: int({ minimum: 0 }), dimensions: int({ minimum: 0 }) },
  ['axes', 'terms', 'templates', 'dimensions'],
);

const en = (s: string) => ({ en: s });
const BLOOM = {
  id: 'revised-bloom-taxonomy',
  axis: 'planning-model',
  subAxis: 'objective-taxonomy',
  name: { en: 'Revised Bloom’s taxonomy', el: 'Αναθεωρημένη ταξινομία Bloom', ru: 'Пересмотренная таксономия Блума' },
  aliases: ['Anderson', 'Krathwohl'],
  field: 'general',
  evidence: 'moderate',
  itemDimensions: [{ dimension: 'cognitive-process', required: true, coverage: { rule: 'every_item' } }],
};
const PLANNING = {
  id: 'planning-model',
  number: 7,
  family: 'design',
  selection: 'required',
  name: en('Planning model'),
  question: en('How do I plan goals, activities and assessment?'),
  subAxes: [{ id: 'objective-taxonomy', name: en('Objective taxonomy') }],
};
const HASH = '3f1c2a9b8d7e6f5a4b3c2d1e0f9a8b7c6d5e4f3a2b1c0d9e8f7a6b5c4d3e2f1a';

export const PEDAGOGY_OPERATIONS: readonly OperationDescriptor[] = [
  query({
    name: 'pedagogy.list_axes',
    context: 'C17',
    summary:
      'The pedagogy catalogue at a glance: the release, its counts, the 20 axes in their order (family, question, sub-axes, how many terms each) and the fields of teaching (in the latest release, or the one named).',
    description: 'The catalogue’s home and the filters of its search read it; an axis’s terms come with pedagogy.get_axis.',
    audiences: ['teacher', 'admin', 'learner', 'agent'],
    input: obj({ release: VERSION }, []),
    output: obj(
      { release: releaseRef, counts, axes: arr(axisRow, { minItems: 20, maxItems: 20 }), fields: arr(field, { maxItems: 200 }) },
      ['release', 'counts', 'axes', 'fields'],
    ),
    errors: ['state.not_found'],
    runs: 'server',
    examples: [
      {
        title: 'The axes of the latest release',
        audience: 'teacher',
        input: {},
      },
    ],
  }),
  query({
    name: 'pedagogy.get_axis',
    context: 'C17',
    summary:
      'One of the 20 axes of the pedagogy catalogue: its question, family, whether a lesson chooses it, its sub-axes, and its terms (in the latest release, or the one named).',
    description: 'The catalogue is reference data, the same for everyone; the objective taxonomies are a sub-axis of the planning model.',
    audiences: ['teacher', 'admin', 'learner', 'agent'],
    input: obj({ axis: AXIS, subAxis: ID, release: VERSION }, ['axis']),
    output: obj({ release: releaseRef, axis, terms: arr(axisTerm) }, ['release', 'axis', 'terms']),
    errors: ['state.not_found'],
    runs: 'server',
    examples: [
      {
        title: 'The objective taxonomies of the planning model',
        audience: 'teacher',
        input: { axis: 'planning-model', subAxis: 'objective-taxonomy' },
        output: {
          release: { version: '1.0.0', hash: HASH },
          axis: PLANNING,
          terms: [
            {
              id: BLOOM.id,
              axis: BLOOM.axis,
              subAxis: BLOOM.subAxis,
              name: BLOOM.name,
              field: 'general',
              evidence: 'moderate',
              line: en('A shared vocabulary for learning objectives: six thinking processes and four types of knowledge.'),
              needs: 1,
            },
          ],
        },
      },
    ],
  }),
  query({
    name: 'pedagogy.get_term',
    context: 'C17',
    summary:
      'One term of the pedagogy catalogue: names in every language it has, aliases, field, evidence, the item dimensions it needs from every item, what it makes the app do, and the templates that lock or restrict it.',
    audiences: ['teacher', 'admin', 'learner', 'agent'],
    input: obj({ term: ID, release: VERSION }, ['term']),
    output: obj(
      {
        release: releaseRef,
        term,
        dimensions: arr(dimension),
        binding: obj({ rules: arr(str()), coverage: oneOf([...BINDING_COVERAGE]) }, ['rules', 'coverage']),
        templates: arr(obj({ id: ID, name: NAME, axis: AXIS, mode: oneOf([...AXIS_RULE_MODES]) }, ['id', 'name', 'axis', 'mode'])),
      },
      ['release', 'term', 'dimensions', 'templates'],
    ),
    errors: ['state.not_found'],
    runs: 'server',
    examples: [
      {
        title: 'What revised Bloom needs from every item',
        audience: 'teacher',
        input: { term: 'revised-bloom-taxonomy' },
        output: {
          release: { version: '1.0.0', hash: HASH },
          term: BLOOM,
          dimensions: [
            {
              id: 'cognitive-process',
              name: en('Cognitive process (revised Bloom)'),
              ordered: true,
              values: [
                { id: 'remember', name: en('Remember') },
                { id: 'understand', name: en('Understand') },
              ],
            },
          ],
          templates: [],
        },
      },
    ],
  }),
  query({
    name: 'pedagogy.search_terms',
    context: 'C17',
    summary:
      'Search the pedagogy catalogue’s terms by name or alias in any language (accents and case ignored), optionally on one axis, in one family of axes, of one evidence (or none rated) or for one field of teaching; best first, with how many matched in all. Without q, every term the filters let through, in the axes’ order.',
    audiences: ['teacher', 'admin', 'learner', 'agent'],
    input: obj(
      {
        q: str({ minLength: 1, maxLength: 120 }),
        axis: AXIS,
        family: oneOf([...AXIS_FAMILIES]),
        evidence: oneOf([...EVIDENCE_LEVELS, UNRATED]),
        field: FIELD,
        limit: int({ minimum: 1, maximum: MAX_SEARCH_HITS }),
        release: VERSION,
      },
      [],
    ),
    output: obj(
      {
        release: releaseRef,
        hits: arr(obj({ term: termBrief, score: int({ minimum: 0, maximum: 100 }) }, ['term', 'score'])),
        total: int({ minimum: 0 }),
      },
      ['release', 'hits', 'total'],
    ),
    errors: ['state.not_found'],
    runs: 'server',
    examples: [
      {
        title: 'Bloom, typed in Greek',
        audience: 'teacher',
        input: { q: 'ταξινομια bloom' },
        output: {
          release: { version: '1.0.0', hash: HASH },
          hits: [
            {
              term: { id: BLOOM.id, axis: BLOOM.axis, subAxis: BLOOM.subAxis, name: BLOOM.name, field: 'general', evidence: 'moderate' },
              score: 40,
            },
          ],
          total: 1,
        },
      },
    ],
  }),
  command({
    name: 'pedagogy.import_release',
    context: 'C17',
    summary:
      'Import a release of the pedagogy catalogue (made by tools/pedagogy_import): checked, kept under its version for good, announced once. The same release again changes nothing and announces nothing; other content under a version already kept is refused (input.constraint, rule version_taken).',
    description:
      'Platform operators only (the scope pedagogy:import, which no person’s token carries). Its body may be up to 512 MiB (a whole release; the service has 500 MiB on the other operations that carry bulk data and 1 MiB on the rest; NOEMA_OPERATION_BODY_BYTES changes it). A release never changes; a correction becomes a new version. Decisions: the proposals this release approves and those the operator rejects, decided once (a proposal decided before keeps its decision), counted in decided.',
    audiences: ['service'],
    // its input carries bulk data: the large body limits (src/interfaces/body.ts, docs/adr/029)
    bulkBody: true,
    scope: 'pedagogy:import',
    // a whole release, from the platform's service only: the most one JSON text can be (src/interfaces/body.ts)
    maxBodyBytes: MAX_RELEASE_BODY,
    input: obj(
      {
        release,
        decisions: arr(obj({ id: str({ pattern: CORRECTION_ID_PATTERN }), status: oneOf(['approved', 'rejected']) }, ['id', 'status']), {
          maxItems: MAX_DECISIONS,
        }),
      },
      ['release'],
    ),
    output: obj(
      {
        version: VERSION,
        hash: str({ pattern: HASH_PATTERN }),
        status: oneOf(['released', 'unchanged']),
        counts,
        decided: int({ minimum: 0, maximum: MAX_DECISIONS }),
      },
      ['version', 'hash', 'status', 'counts', 'decided'],
    ),
    errors: ['input.constraint'],
    emits: ['PedagogyCatalogReleased'],
    runs: 'server',
    examples: [
      {
        title: 'A release with one term',
        audience: 'service',
        input: {
          release: {
            format: RELEASE_FORMAT,
            version: '1.0.0',
            source: 'example',
            fields: [{ id: 'general', name: en('General') }],
            axes: [PLANNING],
            dimensions: [],
            terms: [],
            templates: [],
            bindings: [],
          },
        },
        error: 'input.invalid',
      },
    ],
  }),
  command({
    name: 'pedagogy.propose_correction',
    context: 'C17',
    summary:
      'Propose a correction of the pedagogy catalogue (a name, a summary, the axis a term belongs to …) with the reason. It changes nothing: a person reviews it, and an approved one comes in the next release.',
    description: 'At most 20 open proposals per person; the event names the proposal and its target only.',
    audiences: ['teacher', 'admin', 'learner', 'agent'],
    input: obj(
      {
        target: oneOf([...CORRECTION_TARGETS]),
        id: ID,
        field: oneOf([...CORRECTION_FIELDS]),
        proposed: text(MAX_CORRECTION_TEXT),
        reason: text(MAX_CORRECTION_TEXT),
        lang: oneOf([...PEDAGOGY_LANGS]),
        release: VERSION,
      },
      ['target', 'id', 'field', 'proposed', 'reason'],
    ),
    output: obj(
      {
        id: str({ pattern: CORRECTION_ID_PATTERN }),
        release: VERSION,
        target: oneOf([...CORRECTION_TARGETS]),
        targetId: ID,
        field: oneOf([...CORRECTION_FIELDS]),
        status: oneOf(['proposed']),
      },
      ['id', 'release', 'target', 'targetId', 'field', 'status'],
    ),
    errors: ['input.constraint', 'state.not_found'],
    emits: ['CorrectionProposed'],
    runs: 'server',
    examples: [
      {
        title: 'A better English name',
        audience: 'teacher',
        input: {
          target: 'term',
          id: 'revised-bloom-taxonomy',
          field: 'name',
          lang: 'en',
          proposed: 'Bloom’s taxonomy (revised, 2001)',
          reason: 'Teachers know it by the year of the revision.',
        },
        output: {
          id: 'pc_7f3a9c21',
          release: '1.0.0',
          target: 'term',
          targetId: 'revised-bloom-taxonomy',
          field: 'name',
          status: 'proposed',
        },
      },
    ],
  }),
  query({
    name: 'pedagogy.list_my_corrections',
    context: 'C17',
    summary:
      'The corrections the person proposed, newest first, with where each stands: proposed, approved into a release, or rejected. Nobody reads another person’s proposals here.',
    audiences: ['teacher', 'admin', 'learner', 'agent'],
    input: obj({ status: oneOf(['proposed', 'approved', 'rejected']), limit: int({ minimum: 1, maximum: 100 }) }, []),
    output: obj(
      {
        items: arr(
          obj(
            {
              id: str({ pattern: CORRECTION_ID_PATTERN }),
              release: VERSION,
              target: oneOf([...CORRECTION_TARGETS]),
              targetId: ID,
              field: oneOf([...CORRECTION_FIELDS]),
              proposed: text(MAX_CORRECTION_TEXT),
              reason: text(MAX_CORRECTION_TEXT),
              lang: oneOf([...PEDAGOGY_LANGS]),
              proposedAt: WHEN,
              status: oneOf(['proposed', 'approved', 'rejected']),
              decidedAt: WHEN,
            },
            ['id', 'release', 'target', 'targetId', 'field', 'proposed', 'reason', 'proposedAt', 'status'],
          ),
          { maxItems: 100 },
        ),
      },
      ['items'],
    ),
    errors: [],
    runs: 'server',
    examples: [{ title: 'My open proposals', audience: 'teacher', input: { status: 'proposed' } }],
  }),
];
