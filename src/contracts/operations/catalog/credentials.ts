/**
 * Graduation rules, the degree audit, what-if and transcripts (plan U1-GRAD, docs/adr/101, 102), on the server
 * (noema-api), contexts C10 and C9. The office (or a role that manages enrolments in the programme's unit) keeps a
 * programme's rule as a tree, publishes it as a version for the intakes from a year on, and issues signed transcripts;
 * a learner (their guardian, the office, a role that sees them) reads their audit against the version of their intake
 * year, tries changes in a what-if that writes nothing, and keeps a few scenarios. Behind the tenant's switches
 * `graduation` and `programmes`. The trees and the explanation trees are checked by the domain (a recursive shape the
 * schemas' subset does not state).
 */
import { command, query } from '../define.ts';
import { arr, bool, int, num, obj, oneOf, open, str } from '../schemas.ts';
import type { OperationDescriptor } from '../descriptor.ts';
import { PROGRAMME_ID } from '../../programmes.ts';
import { SCALE_ID_PATTERN } from '../../gradebook.ts';
import { GRAD_ID, GRAD_LIMITS as GL, TRANSCRIPT_LANGUAGES } from '../../graduation.ts';

const TENANT_ID = str({ pattern: '^tn_[A-Za-z0-9_-]{6,64}$' });
const RULE_ID = str({ pattern: GRAD_ID.rule });
const TRANSCRIPT_ID = str({ pattern: GRAD_ID.transcript });
const SCENARIO_ID = str({ pattern: GRAD_ID.scenario });
const PROGRAMME = str({ pattern: PROGRAMME_ID.programme });
const COURSE_ID = str({ pattern: PROGRAMME_ID.course });
const SCALE = str({ pattern: SCALE_ID_PATTERN });
const PERSON = str({ minLength: 1, maxLength: 200 });
const WHEN = str({ pattern: '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$' });
const YEAR = int({ minimum: GL.minYear, maximum: GL.maxYear });
const REVISION = int({ minimum: 0 });
const LANGUAGE = oneOf([...TRANSCRIPT_LANGUAGES]);
const GRADE = str({ minLength: 1, maxLength: GL.maxGrade, pattern: '\\S' });
const text = (max: number) => str({ minLength: 1, maxLength: max, pattern: '\\S' });
const errors = ['state.not_found', 'state.stale_revision', 'input.constraint'] as const;

const TREE = open(
  'a rule tree: a node {kind, id?, label?, …} of all_of/any_of {children}, at_least {n, children}, course_passed {courseId}, course_grade {courseId, min, scale}, all_passed {from}, min_ects {min, from?, caps?: [{from, max}]}, max_ects {max, from}, min_average {min, scale, from?, weighting: ects|plain}, in_programme {programmeId}; a set of courses {courses?, programmeId?, kind?, unitId?, codePrefixes?, level?}',
);
const EXPLAINED = open(
  'the explanation tree: each node {id, kind, label?, met, measure, have, need, progress (basis points), shown?, counted (course ids), missing, children?}',
);
const MISSING = open('what is missing: {kind: course|grade|ects|over|average|programme|choose, node, …}');

const versionView = obj(
  {
    version: int({ minimum: 1 }),
    intakeYear: YEAR,
    evaluator: int({ minimum: 1 }),
    digest: str(),
    note: str(),
    publishedAt: WHEN,
    publishedBy: PERSON,
    /** learners of the programme bound to it now (the office and the programme's unit only) */
    learners: int({ minimum: 0 }),
  },
  ['version', 'intakeYear', 'evaluator', 'digest', 'publishedAt'],
);
const ruleView = obj(
  {
    id: RULE_ID,
    tenantId: TENANT_ID,
    programmeId: PROGRAMME,
    name: str(),
    draft: TREE,
    revision: int({ minimum: 1 }),
    updatedAt: WHEN,
    /** the draft differs from the latest version */
    draftChanged: bool(),
    versions: arr(versionView),
  },
  ['id', 'tenantId', 'programmeId', 'name', 'draft', 'revision', 'versions'],
);
const change = open('a change between two trees: {change: added|removed|changed|moved, id, …}');
const audit = obj(
  {
    programmeId: PROGRAMME,
    ruleId: RULE_ID,
    version: int({ minimum: 1 }),
    intakeYear: YEAR,
    evaluator: int({ minimum: 1 }),
    met: bool(),
    progress: int({ minimum: 0, maximum: 10_000 }),
    tree: EXPLAINED,
    missing: arr(MISSING),
    /** the ECTS still missing in the nodes that count ECTS (for a card: "76 ECTS left") */
    ectsLeft: num(),
    /** why there is no audit: the programme has no rule, or no version for the learner's intake year */
    unavailable: oneOf(['no_rule', 'no_version']),
  },
  ['programmeId', 'met', 'progress'],
);
const courseLine = obj(
  {
    courseId: COURSE_ID,
    code: str(),
    title: str(),
    ects: num(),
    termId: str(),
    state: str(),
    completed: bool(),
    grade: str(),
    scale: str(),
    hypothetical: bool(),
    /** the nodes it counts in */
    countedIn: arr(str()),
  },
  ['courseId', 'code', 'ects', 'completed', 'countedIn'],
);
const changes = obj(
  {
    programmeId: PROGRAMME,
    addProgrammes: arr(PROGRAMME, { maxItems: GL.maxScenarioProgrammes }),
    removeProgrammes: arr(PROGRAMME, { maxItems: GL.maxScenarioProgrammes }),
    planned: arr(obj({ courseId: COURSE_ID, grade: GRADE, scale: SCALE }, ['courseId']), { maxItems: GL.maxScenarioCourses }),
    grades: arr(obj({ courseId: COURSE_ID, grade: GRADE, scale: SCALE }, ['courseId', 'grade', 'scale']), {
      maxItems: GL.maxScenarioCourses,
    }),
  },
  [],
);
const scenarioView = obj(
  {
    id: SCENARIO_ID,
    personId: PERSON,
    name: str(),
    changes,
    revision: int({ minimum: 1 }),
    updatedAt: WHEN,
    /** with evaluate: the audit after the changes, in short */
    result: obj({ met: bool(), progress: int({ minimum: 0, maximum: 10_000 }), ectsLeft: num() }, ['met', 'progress', 'ectsLeft']),
  },
  ['id', 'personId', 'name', 'changes', 'revision', 'updatedAt'],
);
const snapshot = open(
  'what the transcript says: {format, institution, learnerName, programme, intakeYear, language, lines: [{courseId, code, title, ects, termId, grade, completedOn}], totals: {ects, average, scale}, audit, issuedOn, words}',
);
const issuedProps = {
  id: TRANSCRIPT_ID,
  personId: PERSON,
  programmeId: PROGRAMME,
  language: LANGUAGE,
  digest: str(),
  pdfDigest: str(),
  kid: str(),
  issuedAt: WHEN,
  issuedBy: PERSON,
};
const issuedView = obj(issuedProps, ['id', 'personId', 'programmeId', 'language', 'digest', 'pdfDigest', 'kid', 'issuedAt']);

export const CREDENTIAL_RULE_OPERATIONS: readonly OperationDescriptor[] = [
  command({
    name: 'cred.define_rule',
    context: 'C10',
    summary: `Define a programme's graduation rule as a tree, or change its draft from the revision read: all of, any of, at least n of; a course passed, a course with a minimum grade (in a scale), every course of a set passed, at least or at most so many ECTS from a set (overall, a group, a level by the code's first digit, a unit, a programme's compulsory or electives; with caps), a minimum average in a scale (ECTS-weighted or plain), admitted to a programme (a specialisation). Up to ${String(GL.maxNodes)} nodes, ${String(GL.maxDepth)} levels; a node without a key gets one. One rule per programme. Published versions never change: publish the draft as a new version. The office, or a role that manages enrolments in the programme's unit.`,
    audiences: ['admin'],
    input: obj({ tenantId: TENANT_ID, ruleId: RULE_ID, revision: REVISION, programmeId: PROGRAMME, name: text(GL.maxName), tree: TREE }, [
      'tenantId',
      'programmeId',
      'name',
      'tree',
    ]),
    output: ruleView,
    errors: [...errors],
    emits: ['CredentialRuleDefined'],
    expectedRevision: true,
    nextActions: ['cred.publish_rule_version', 'cred.get_rule'],
    examples: [
      {
        title: 'BSc: every compulsory course, 240 ECTS, average 5 of 10',
        audience: 'admin',
        input: {
          tenantId: 'tn_abc123',
          programmeId: 'pg_bscmath',
          name: 'BSc Mathematics',
          tree: {
            kind: 'all_of',
            children: [
              { kind: 'all_passed', id: 'compulsory', from: { programmeId: 'pg_bscmath', kind: 'compulsory' } },
              { kind: 'min_ects', id: 'total', min: 240 },
              { kind: 'min_average', id: 'average', min: '5', scale: 'gr10', weighting: 'ects' },
            ],
          },
        },
      },
    ],
    runs: 'server',
  }),
  query({
    name: 'cred.get_rule',
    context: 'C10',
    summary:
      'A graduation rule with its draft and every published version (its intake year, evaluator, digest and, for the office, how many learners are bound to it); a version’s tree; and the changes between two of them (the draft or version numbers: "compare with last year"). Without a rule or programme: the institution’s rules. Any member reads them.',
    audiences: ['admin', 'teacher', 'learner', 'guardian', 'agent'],
    input: obj(
      {
        tenantId: TENANT_ID,
        ruleId: RULE_ID,
        programmeId: PROGRAMME,
        version: int({ minimum: 1 }),
        compareFrom: int({ minimum: 0 }),
        compareTo: int({ minimum: 0 }),
      },
      ['tenantId'],
    ),
    output: obj(
      {
        rules: arr(
          obj({ id: RULE_ID, programmeId: PROGRAMME, name: str(), versions: int({ minimum: 0 }), revision: int() }, [
            'id',
            'programmeId',
            'name',
          ]),
        ),
        rule: ruleView,
        version: obj({ version: int({ minimum: 1 }), intakeYear: YEAR, evaluator: int(), tree: TREE }, [
          'version',
          'intakeYear',
          'evaluator',
          'tree',
        ]),
        compare: obj({ from: int({ minimum: 0 }), to: int({ minimum: 0 }), changes: arr(change) }, ['from', 'to', 'changes']),
      },
      [],
    ),
    errors: ['state.not_found', 'input.constraint'],
    examples: [
      { title: 'The rules of my programme', audience: 'learner', input: { tenantId: 'tn_abc123', programmeId: 'pg_bscmath' } },
      {
        title: 'Compare 2027’s draft with version 2',
        audience: 'admin',
        input: { tenantId: 'tn_abc123', ruleId: 'rl_bscmath', compareFrom: 2, compareTo: 0 },
      },
    ],
    runs: 'server',
    mcp: true,
  }),
  command({
    name: 'cred.publish_rule_version',
    context: 'C10',
    summary:
      'Publish a rule’s draft (at the revision read) as a new version for the learners admitted from an intake year on, read by today’s evaluator for ever. A version never moves a learner already bound: its year comes after every published one (or before every one, for intakes that had none). The office, or a role that manages enrolments in the programme’s unit.',
    audiences: ['admin'],
    input: obj({ tenantId: TENANT_ID, ruleId: RULE_ID, revision: int({ minimum: 1 }), intakeYear: YEAR, note: text(500) }, [
      'tenantId',
      'ruleId',
      'revision',
      'intakeYear',
    ]),
    output: versionView,
    errors: [...errors],
    emits: ['RuleVersionPublished'],
    expectedRevision: true,
    nextActions: ['cred.check_progress'],
    examples: [
      {
        title: 'Publish the rules for the 2027 intake',
        audience: 'admin',
        input: { tenantId: 'tn_abc123', ruleId: 'rl_bscmath', revision: 3, intakeYear: 2027, note: 'Electives A from 24 to 30 ECTS' },
      },
    ],
    runs: 'server',
  }),
  query({
    name: 'cred.check_progress',
    context: 'C10',
    summary:
      'The degree audit: for each programme of the learner with a rule, the version of their intake year evaluated over their completed courses and gradebook grades — met or not, the progress, every requirement as an explanation tree (what it has, needs, the courses that count) and what is missing, the same answer the final check gives; and their courses with the requirements each counts in. For oneself; a guardian, the office and whoever may see the learner for them.',
    audiences: ['learner', 'guardian', 'admin', 'teacher', 'agent'],
    input: obj({ tenantId: TENANT_ID, personId: PERSON, programmeId: PROGRAMME }, ['tenantId']),
    output: obj({ personId: PERSON, audits: arr(audit), courses: arr(courseLine) }, ['personId', 'audits', 'courses']),
    errors: ['state.not_found', 'input.constraint'],
    examples: [{ title: 'What am I missing?', audience: 'learner', input: { tenantId: 'tn_abc123' } }],
    runs: 'server',
    mcp: true,
  }),
  query({
    name: 'cred.what_if',
    context: 'C10',
    summary:
      'What if: the audit now and after a change tried — another programme or specialisation, courses planned (with a grade assumed or none), grades assumed — side by side, requirement by requirement. Writes nothing. A saved scenario is named by its id. Who may read the audit.',
    audiences: ['learner', 'guardian', 'admin', 'teacher', 'agent'],
    input: obj({ tenantId: TENANT_ID, personId: PERSON, scenarioId: SCENARIO_ID, changes }, ['tenantId']),
    output: obj(
      {
        personId: PERSON,
        now: audit,
        after: audit,
        compare: arr(
          obj({ id: str(), now: open('met, have, need, progress'), after: open('met, have, need, progress'), changed: bool() }, [
            'id',
            'changed',
          ]),
        ),
        courses: arr(courseLine),
      },
      ['personId', 'now', 'after', 'compare', 'courses'],
    ),
    errors: ['state.not_found', 'input.constraint'],
    examples: [
      {
        title: 'With the Security specialisation and CS330',
        audience: 'learner',
        input: { tenantId: 'tn_abc123', changes: { addProgrammes: ['pg_bscsec'], planned: [{ courseId: 'co_cs330a' }] } },
      },
    ],
    runs: 'server',
    mcp: true,
  }),
  command({
    name: 'cred.save_scenario',
    context: 'C10',
    summary: `Keep a what-if scenario to compare later (up to ${String(GL.maxScenarios)} a learner), change one from the revision read, or delete it. For oneself; whoever may see the learner (an adviser) for them.`,
    audiences: ['learner', 'admin', 'teacher'],
    input: obj(
      {
        tenantId: TENANT_ID,
        personId: PERSON,
        scenarioId: SCENARIO_ID,
        revision: REVISION,
        name: text(GL.maxLabel),
        changes,
        delete: bool(),
      },
      ['tenantId'],
    ),
    output: obj({ scenario: scenarioView, deleted: bool() }, ['deleted']),
    errors: [...errors],
    emits: ['WhatIfScenarioSaved'],
    expectedRevision: true,
    nextActions: ['cred.list_scenarios', 'cred.what_if'],
    examples: [
      {
        title: 'Keep "Security"',
        audience: 'learner',
        input: { tenantId: 'tn_abc123', name: 'Security', changes: { addProgrammes: ['pg_bscsec'] } },
      },
    ],
    runs: 'server',
  }),
  query({
    name: 'cred.list_scenarios',
    context: 'C10',
    summary:
      'A learner’s saved what-if scenarios, newest first; with evaluate, each with its audit in short (met, progress, ECTS left) to compare them as cards. Who may read the audit.',
    audiences: ['learner', 'guardian', 'admin', 'teacher'],
    input: obj({ tenantId: TENANT_ID, personId: PERSON, evaluate: bool() }, ['tenantId']),
    output: obj({ personId: PERSON, scenarios: arr(scenarioView) }, ['personId', 'scenarios']),
    errors: ['state.not_found'],
    examples: [{ title: 'My scenarios', audience: 'learner', input: { tenantId: 'tn_abc123', evaluate: true } }],
    runs: 'server',
  }),
  query({
    name: 'cred.preview_transcript',
    context: 'C9',
    summary:
      'A transcript of records: as it will print for a learner and programme now (the snapshot and, with pdf, the PDF marked as a preview), an issued one (its snapshot and signed PDF again, the same bytes as issued), the transcripts issued to a learner, or (batch, the office) the programme’s learners each ready or not by their audit. The learner, their guardian and the office.',
    audiences: ['learner', 'guardian', 'admin'],
    input: obj(
      {
        tenantId: TENANT_ID,
        personId: PERSON,
        programmeId: PROGRAMME,
        transcriptId: TRANSCRIPT_ID,
        language: LANGUAGE,
        scale: SCALE,
        pdf: bool(),
        batch: bool(),
      },
      ['tenantId'],
    ),
    output: obj(
      {
        transcript: obj(
          {
            id: TRANSCRIPT_ID,
            snapshot,
            digest: str(),
            pdf: str({ description: 'the PDF, base64' }),
            pdfDigest: str(),
            /** an issued transcript: the PDF made again has the digest kept when it was issued */
            reproduced: bool(),
            signatureValid: bool(),
            preview: bool(),
          },
          ['snapshot', 'digest', 'preview'],
        ),
        issued: arr(issuedView),
        batch: arr(
          obj(
            {
              personId: PERSON,
              name: str(),
              met: bool(),
              ectsEarned: num(),
              ectsLeft: num(),
              unavailable: oneOf(['no_rule', 'no_version']),
              lastIssued: WHEN,
            },
            ['personId', 'met', 'ectsEarned'],
          ),
        ),
      },
      [],
    ),
    errors: ['state.not_found', 'input.constraint', 'dependency.unavailable'],
    examples: [
      { title: 'My transcript', audience: 'learner', input: { tenantId: 'tn_abc123', pdf: true } },
      {
        title: 'Graduates of the BSc, ready or not',
        audience: 'admin',
        input: { tenantId: 'tn_abc123', programmeId: 'pg_bscmath', batch: true },
      },
    ],
    runs: 'server',
  }),
  command({
    name: 'cred.issue_transcript',
    context: 'C9',
    summary: `Issue signed transcripts of records for one learner or a batch (up to ${String(GL.maxBatch)}): each a snapshot of the record now in a language, signed with the institution's key (Ed25519) and printed as a PDF the same snapshot always gives byte for byte; with onlyMet, a learner whose audit is not met is skipped with the reason. The office, or a role that manages enrolments in the programme's unit.`,
    audiences: ['admin'],
    input: obj(
      {
        tenantId: TENANT_ID,
        programmeId: PROGRAMME,
        personIds: arr(PERSON, { minItems: 1, maxItems: GL.maxBatch }),
        language: LANGUAGE,
        scale: SCALE,
        onlyMet: bool(),
      },
      ['tenantId', 'programmeId', 'personIds', 'language'],
    ),
    output: obj(
      {
        transcripts: arr(
          obj({ ...issuedProps, pdf: str({ description: 'the signed PDF, base64 (one learner only)' }) }, [
            'id',
            'personId',
            'digest',
            'pdfDigest',
          ]),
        ),
        skipped: arr(obj({ personId: PERSON, rule: str() }, ['personId', 'rule'])),
      },
      ['transcripts', 'skipped'],
    ),
    errors: [...errors, 'dependency.unavailable'],
    emits: ['TranscriptIssued'],
    nextActions: ['cred.preview_transcript'],
    examples: [
      {
        title: 'Issue Anna’s transcript in English',
        audience: 'admin',
        input: { tenantId: 'tn_abc123', programmeId: 'pg_bscmath', personIds: ['p_42'], language: 'en' },
      },
    ],
    runs: 'server',
  }),
];
