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
import {
  ACHIEVEMENT_TYPES,
  AWARD_MODES,
  AWARD_STATES,
  CREDENTIAL_FORMATS,
  CREDENTIAL_KINDS,
  CRED_ID,
  CRED_LIMITS as CL,
  MICRO_SOURCES,
  OFFER_STATES,
  REVOKE_REASONS,
  WALLET_CONFIGURATIONS,
} from '../../credentials.ts';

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
  revokedAt: WHEN,
  revokeReason: oneOf([...REVOKE_REASONS]),
  supersededBy: TRANSCRIPT_ID,
  /** mine: whose it is, as the transcript says (docs/adr/102) */
  tenantId: TENANT_ID,
  institution: str(),
  programmeName: str(),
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
      'A transcript of records: as it will print for a learner and programme now (the snapshot and, with pdf, the PDF marked as a preview), an issued one (its snapshot and signed PDF again, the same bytes as issued), the transcripts issued to a learner, the person’s own (mine: every institution’s, also those left, for life; one of them with its PDF), or (batch, the office) the programme’s learners each ready or not by their audit. The learner, their guardian and the office, its staff included (a preview of any learner’s, the batch).',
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
        mine: bool(),
      },
      [],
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
      { title: 'My transcripts, of every institution', audience: 'learner', input: { mine: true } },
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
    summary: `Issue signed transcripts of records for one learner or a batch (up to ${String(GL.maxBatch)}): each a snapshot of the record now in a language, signed with the institution's key (Ed25519) and printed as a PDF the same snapshot always gives byte for byte; with onlyMet, a learner whose audit is not met is skipped with the reason. The office, its staff included (owner, admin, staff).`,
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
  command({
    name: 'cred.revoke_transcript',
    context: 'C9',
    summary: `Revoke an issued transcript, for good, with a reason (issued in error, misconduct, replaced, withdrawn, other), a note and, when it is replaced, the later transcript of the same learner and programme that replaces it: its bit is set in the institution's status list (shared with the credentials), so its check page and every verifier show it revoked (and replaced) within ${String(CL.revocationVisibleMs / 60_000)} minutes; the learner is told. The office's managers (owner, admin): its staff issue but do not revoke.`,
    audiences: ['admin'],
    input: obj(
      {
        tenantId: TENANT_ID,
        transcriptId: TRANSCRIPT_ID,
        reason: oneOf([...REVOKE_REASONS]),
        note: str({ maxLength: CL.maxNote }),
        supersededBy: TRANSCRIPT_ID,
      },
      ['tenantId', 'transcriptId', 'reason'],
    ),
    output: obj(
      { transcriptId: TRANSCRIPT_ID, revokedAt: WHEN, reason: oneOf([...REVOKE_REASONS]), supersededBy: TRANSCRIPT_ID, visibleBy: WHEN },
      ['transcriptId', 'revokedAt', 'reason', 'visibleBy'],
    ),
    errors: [...errors, 'auth.forbidden'],
    emits: ['TranscriptRevoked'],
    risk: { aiActHighRisk: false, humanOversight: 'approve' },
    nextActions: ['cred.preview_transcript'],
    examples: [
      {
        title: 'Replace Anna’s transcript after a grade was corrected',
        audience: 'admin',
        input: { tenantId: 'tn_abc123', transcriptId: 'tr_abcdefgh', reason: 'replaced', supersededBy: 'tr_ijklmnop' },
      },
    ],
    runs: 'server',
  }),
];

/* ── C1-CRED: certificates, verifiable credentials, micro-credentials, wallets (docs/adr/104, 105) ─────────────────── */

const MICRO_ID = str({ pattern: CRED_ID.micro });
const CREDENTIAL_ID = str({ pattern: CRED_ID.credential });
const AWARD_ID = str({ pattern: CRED_ID.award });
const OFFER_ID = str({ pattern: CRED_ID.offer });
const OUTCOME_ID = str({ minLength: 1, maxLength: 80 });
/** a page's cursor over the tenant's learners (S1-10) */
const AFTER = str({ pattern: '^\\d{1,16}~.{1,200}$' });
const FORMATS = arr(oneOf([...CREDENTIAL_FORMATS]), { minItems: 1, maxItems: 3 });
const credErrors = ['state.not_found', 'state.stale_revision', 'input.constraint', 'auth.forbidden'] as const;
const APPROVE = { aiActHighRisk: false, humanOversight: 'approve' } as const;

const criterion = obj(
  {
    kind: oneOf(['outcome', 'course']),
    outcomeId: OUTCOME_ID,
    min: oneOf(['mastered', 'developing']),
    courseId: COURSE_ID,
    minGrade: GRADE,
    scale: SCALE,
  },
  ['kind'],
);
const source = obj(
  {
    kind: oneOf([...MICRO_SOURCES]),
    courseId: COURSE_ID,
    roadmapId: str({ minLength: 1, maxLength: 80 }),
    subjects: arr(str({ minLength: 1, maxLength: 80 }), { maxItems: CL.maxSubjects }),
  },
  ['kind'],
);
const outcomeView = obj({ id: OUTCOME_ID, code: str(), text: str(), subject: str() }, ['id', 'text']);
const microView = obj(
  {
    id: MICRO_ID,
    tenantId: TENANT_ID,
    unitId: str(),
    name: str(),
    description: str(),
    source,
    criteria: arr(criterion),
    awardMode: oneOf([...AWARD_MODES]),
    ects: num(),
    eqfLevel: int({ minimum: 1, maximum: 8 }),
    language: LANGUAGE,
    formats: FORMATS,
    status: oneOf(['active', 'retired']),
    revision: int({ minimum: 1 }),
    updatedAt: WHEN,
    /** the outcomes its criteria name, with their words */
    outcomes: arr(outcomeView),
    /** how many were issued, and how many wait for review */
    issued: int({ minimum: 0 }),
    held: int({ minimum: 0 }),
  },
  ['id', 'tenantId', 'name', 'source', 'criteria', 'awardMode', 'language', 'formats', 'status', 'revision'],
);
const evidence = open(
  'what a criterion found: {source: gradebook, classId, entries, mean, mastery} | {source: exam, examId, state} | {source: course, completed, grade, scale}',
);
const result = obj(
  {
    index: int({ minimum: 0 }),
    criterion,
    met: bool(),
    state: oneOf(['mastered', 'developing', 'not_yet', 'no_evidence']),
    evidence: arr(evidence),
  },
  ['index', 'criterion', 'met', 'state', 'evidence'],
);
const awardView = obj(
  {
    id: AWARD_ID,
    microId: MICRO_ID,
    personId: PERSON,
    name: str(),
    state: oneOf([...AWARD_STATES]),
    by: oneOf(['person', 'auto']),
    results: arr(result),
    credentialId: CREDENTIAL_ID,
    note: str(),
    createdAt: WHEN,
    decidedAt: WHEN,
    decidedBy: PERSON,
    revision: int({ minimum: 1 }),
  },
  ['id', 'microId', 'personId', 'state', 'by', 'results', 'createdAt', 'revision'],
);
const candidate = obj(
  {
    personId: PERSON,
    name: str(),
    met: bool(),
    /** every criterion but one met */
    nearly: bool(),
    metCount: int({ minimum: 0 }),
    results: arr(result),
    /** the award they have (held, issued, declined), if any */
    award: awardView,
    /** not weighed: the caller does not read the learner's grades (a teacher of each of their classes, a manager) */
    rule: oneOf(['grades_unreadable']),
  },
  ['personId', 'met', 'nearly', 'metCount', 'results'],
);
const achievementView = obj(
  {
    name: str(),
    description: str(),
    criteria: str(),
    type: oneOf([...ACHIEVEMENT_TYPES]),
    ects: num(),
    eqfLevel: int(),
    outcomes: arr(obj({ id: OUTCOME_ID, code: str(), text: str() }, ['id', 'text'])),
    microId: MICRO_ID,
    courseId: COURSE_ID,
    programmeId: PROGRAMME,
  },
  ['name', 'type'],
);
const credentialView = obj(
  {
    id: CREDENTIAL_ID,
    tenantId: TENANT_ID,
    institution: str(),
    personId: PERSON,
    holderName: str(),
    kind: oneOf([...CREDENTIAL_KINDS]),
    achievement: achievementView,
    language: LANGUAGE,
    formats: FORMATS,
    validFrom: WHEN,
    validUntil: WHEN,
    issuedAt: WHEN,
    issuedBy: PERSON,
    status: oneOf(['valid', 'revoked', 'expired']),
    revoked: obj({ at: WHEN, reason: oneOf([...REVOKE_REASONS]), note: str() }, ['at', 'reason']),
    /** where anyone checks it (the QR on the PDF) */
    checkUrl: str(),
    kid: str(),
    /** the signed Open Badges 3.0 credential (Data Integrity, eddsa-jcs-2022) and the same as a VC-JWT */
    vc: open('the OpenBadgeCredential (W3C VC 2.0) with its DataIntegrityProof'),
    jwt: str(),
    /** the European Learning Model mapping (unsigned) */
    edc: open('the ELM 3 EuropeanDigitalCredential mapping'),
    pdf: str({ description: 'the PDF, base64' }),
    pdfDigest: str(),
    /** checked again now: the signature, and the PDF made again has the digest kept */
    signatureValid: bool(),
    reproduced: bool(),
  },
  ['id', 'tenantId', 'personId', 'kind', 'achievement', 'language', 'formats', 'validFrom', 'issuedAt', 'status', 'checkUrl'],
);
const draftInput = {
  courseId: COURSE_ID,
  programmeId: PROGRAMME,
  microId: MICRO_ID,
  name: text(CL.maxName),
  description: str({ maxLength: CL.maxDescription }),
  criteria: str({ maxLength: CL.maxCriteriaText }),
  ects: num({ minimum: 0.1, maximum: CL.maxEcts }),
  eqfLevel: int({ minimum: 1, maximum: 8 }),
  language: LANGUAGE,
  validUntil: WHEN,
};
const issueInput = {
  tenantId: TENANT_ID,
  personIds: arr(PERSON, { minItems: 1, maxItems: CL.maxBatch }),
  ...draftInput,
};
const issueOutput = obj(
  {
    credentials: arr(credentialView),
    skipped: arr(obj({ personId: PERSON, rule: str(), results: arr(result) }, ['personId', 'rule'])),
  },
  ['credentials', 'skipped'],
);
const publicAnswer = obj(
  {
    /** the answer first: valid, revoked, expired, not found, or not genuine (a signature that does not hold) */
    status: oneOf(['valid', 'revoked', 'expired', 'not_found', 'invalid']),
    kind: oneOf(['credential', 'transcript']),
    id: str(),
    issuer: str(),
    title: str(),
    /** the holder's initials only; with `name` given, whether it matches */
    holderInitials: str(),
    nameMatches: bool(),
    issuedOn: str(),
    validUntil: str(),
    revokedOn: str(),
    revokeReason: oneOf([...REVOKE_REASONS]),
    /** a revoked transcript: the code of the transcript that replaces it */
    supersededBy: TRANSCRIPT_ID,
    /** the signature checked again by the institution's published key */
    signatureValid: bool(),
    /** a file given: it is the credential the institution issued (not changed) */
    matchesIssued: bool(),
    checkedAt: WHEN,
  },
  ['status', 'checkedAt'],
);

export const CREDENTIAL_OPERATIONS: readonly OperationDescriptor[] = [
  command({
    name: 'cred.define_micro',
    context: 'C10',
    summary: `Define a micro-credential, or change one from the revision read: its criteria from learning outcomes (mastered, or at least developing), from a module (a course completed, with a minimum grade, and its outcomes) or from a Roadmap's subjects; up to ${String(CL.maxCriteria)} criteria; how it is awarded (manual; review: who meets them waits for a person; auto: issued once met); ECTS, EQF level, language and formats (the digital credential always; the PDF and the EDC mapping when named). Retire one to stop awarding it. The office, or a role that manages enrolments in its unit.`,
    audiences: ['admin'],
    input: obj(
      {
        tenantId: TENANT_ID,
        microId: MICRO_ID,
        revision: REVISION,
        unitId: str({ minLength: 1, maxLength: 80 }),
        name: text(CL.maxName),
        description: str({ maxLength: CL.maxDescription }),
        source,
        criteria: arr(criterion, { maxItems: CL.maxCriteria }),
        awardMode: oneOf([...AWARD_MODES]),
        ects: num({ minimum: 0.1, maximum: CL.maxEcts }),
        eqfLevel: int({ minimum: 1, maximum: 8 }),
        language: LANGUAGE,
        formats: FORMATS,
        status: oneOf(['active', 'retired']),
      },
      ['tenantId', 'name', 'source', 'criteria', 'awardMode', 'language'],
    ),
    output: microView,
    errors: [...credErrors],
    emits: ['MicroCredentialDefined'],
    expectedRevision: true,
    nextActions: ['cred.list_micro', 'cred.award_micro'],
    examples: [
      {
        title: 'Data analysis, from two outcomes, held for review',
        audience: 'admin',
        input: {
          tenantId: 'tn_abc123',
          name: 'Data analysis with Python',
          source: { kind: 'outcomes' },
          criteria: [
            { kind: 'outcome', outcomeId: 'lo_stats1', min: 'mastered' },
            { kind: 'outcome', outcomeId: 'lo_py2', min: 'developing' },
          ],
          awardMode: 'review',
          ects: 2,
          eqfLevel: 6,
          language: 'en',
          formats: ['ob3', 'pdf'],
        },
      },
    ],
    runs: 'server',
  }),
  query({
    name: 'cred.list_micro',
    context: 'C10',
    summary:
      'The micro-credentials (with how many were issued and wait for review); one of them with, for the office, its candidates — who meets the criteria, who nearly does, each with the evidence per criterion — and its awards waiting for review; one learner’s evidence against it; or (suggest) the criteria a module or a Roadmap’s subjects would give, with their outcomes, to start a definition from. Every member reads the definitions; candidates and evidence: the office, a learner their own.',
    audiences: ['admin', 'teacher', 'learner', 'guardian', 'agent'],
    input: obj(
      {
        tenantId: TENANT_ID,
        microId: MICRO_ID,
        status: oneOf(['active', 'retired']),
        candidates: bool(),
        personId: PERSON,
        suggest: source,
        after: AFTER,
      },
      ['tenantId'],
    ),
    output: obj(
      {
        micros: arr(microView),
        candidates: arr(candidate),
        /** more learners after this page: ask again with after */
        next: AFTER,
        awards: arr(awardView),
        evidence: candidate,
        suggestion: obj({ criteria: arr(criterion), outcomes: arr(outcomeView) }, ['criteria', 'outcomes']),
      },
      ['micros'],
    ),
    errors: ['state.not_found', 'input.constraint', 'auth.forbidden'],
    examples: [
      { title: 'Who meets "Data analysis"?', audience: 'admin', input: { tenantId: 'tn_abc123', microId: 'mc_data01', candidates: true } },
      {
        title: 'Criteria from the module CS101',
        audience: 'admin',
        input: { tenantId: 'tn_abc123', suggest: { kind: 'course', courseId: 'co_cs101a' } },
      },
    ],
    runs: 'server',
    mcp: true,
  }),
  command({
    name: 'cred.award_micro',
    context: 'C10',
    summary: `Award a micro-credential: to learners named (who meet every criterion, weighed now; up to ${String(CL.maxBatch)}), or by a sweep over its candidates (${String(CL.pageSize)} learners a call, then \`next\`; the worker also sweeps every automatic one daily and for a learner whose grades change) — in review mode each who meets them waits for a person, in auto mode each is issued — or confirm or decline awards waiting for review (with a note). An award issues the credential in the micro-credential's formats, signed with the institution's key, and tells the learner. The office, or a role that manages enrolments in its unit.`,
    audiences: ['admin'],
    input: obj(
      {
        tenantId: TENANT_ID,
        microId: MICRO_ID,
        action: oneOf(['award', 'sweep', 'confirm', 'decline']),
        personIds: arr(PERSON, { minItems: 1, maxItems: CL.maxBatch }),
        awardIds: arr(AWARD_ID, { minItems: 1, maxItems: CL.maxBatch }),
        note: str({ maxLength: CL.maxNote }),
        after: AFTER,
      },
      ['tenantId', 'microId', 'action'],
    ),
    output: obj(
      {
        awards: arr(awardView),
        credentials: arr(credentialView),
        skipped: arr(obj({ personId: PERSON, awardId: AWARD_ID, rule: str(), results: arr(result) }, ['rule'])),
        /** a sweep with more learners after this page: sweep again with after */
        next: AFTER,
      },
      ['awards', 'credentials', 'skipped'],
    ),
    errors: [...credErrors, 'dependency.unavailable'],
    emits: ['CredentialIssued', 'MicroCredentialAwarded'],
    risk: APPROVE,
    nextActions: ['cred.list_micro', 'cred.verify_certificate'],
    examples: [
      {
        title: 'Hold everyone who meets it for review',
        audience: 'admin',
        input: { tenantId: 'tn_abc123', microId: 'mc_data01', action: 'sweep' },
      },
      {
        title: 'Confirm two awards',
        audience: 'admin',
        input: { tenantId: 'tn_abc123', microId: 'mc_data01', action: 'confirm', awardIds: ['aw_000001', 'aw_000002'] },
      },
    ],
    runs: 'server',
  }),
  command({
    name: 'cred.issue_certificate',
    context: 'C10',
    summary: `Issue certificates — the PDF with its QR code and the digital credential (Open Badges 3.0, signed; the EDC mapping when asked) together — to one learner or a batch (up to ${String(CL.maxBatch)}): for a course completed, a programme whose degree audit is met, a micro-credential met, or an achievement named with its criteria. Each gets its own code, its place in the institution's status list and a check address; a learner who does not qualify is skipped with the reason. Preview first with cred.verify_certificate (draft). The office, or a role that manages enrolments in the unit.`,
    audiences: ['admin'],
    input: obj({ ...issueInput, formats: FORMATS }, ['tenantId', 'personIds', 'language']),
    output: issueOutput,
    errors: [...credErrors, 'dependency.unavailable'],
    emits: ['CredentialIssued'],
    risk: APPROVE,
    nextActions: ['cred.verify_certificate', 'cred.offer_to_wallet'],
    examples: [
      {
        title: 'Certificates for CS101, in Greek',
        audience: 'admin',
        input: { tenantId: 'tn_abc123', personIds: ['p_42', 'p_43'], courseId: 'co_cs101a', language: 'el' },
      },
    ],
    runs: 'server',
  }),
  query({
    name: 'cred.verify_certificate',
    context: 'C10',
    summary:
      'A credential in full — its PDF made again (the same bytes as issued), its signed Open Badges credential and VC-JWT, its EDC mapping, its status, its signature checked again; a learner’s credentials (mine: every institution’s, also those left, for life); a tenant’s (the office: of a learner, of a micro-credential); or a draft certificate previewed (a PDF marked as a preview, nothing written). The holder, their guardian and the office.',
    audiences: ['learner', 'guardian', 'admin', 'agent'],
    input: obj(
      {
        tenantId: TENANT_ID,
        credentialId: CREDENTIAL_ID,
        personId: PERSON,
        microId: MICRO_ID,
        mine: bool(),
        pdf: bool(),
        draft: obj({ ...draftInput, personId: PERSON }, ['personId', 'language']),
      },
      [],
    ),
    output: obj(
      {
        credential: credentialView,
        credentials: arr(credentialView),
        preview: obj({ pdf: str(), holderName: str(), achievement: achievementView }, ['pdf']),
      },
      [],
    ),
    errors: ['state.not_found', 'input.constraint', 'auth.forbidden', 'dependency.unavailable'],
    examples: [
      { title: 'My credentials', audience: 'learner', input: { mine: true } },
      {
        title: 'One credential with its PDF',
        audience: 'learner',
        input: { tenantId: 'tn_abc123', credentialId: 'cr_abcdefghijklmnop', pdf: true },
      },
    ],
    runs: 'server',
    mcp: true,
  }),
  command({
    name: 'cred.issue_vc',
    context: 'C10',
    summary: `Issue the digital credential only — Open Badges 3.0 as a W3C Verifiable Credential 2.0, with a Data Integrity proof (eddsa-jcs-2022) and as a VC-JWT, and the EDC mapping when asked — to one learner or a batch (up to ${String(CL.maxBatch)}), for what cred.issue_certificate issues for (no PDF). The office, or a role that manages enrolments in the unit.`,
    audiences: ['admin'],
    input: obj({ ...issueInput, edc: bool() }, ['tenantId', 'personIds', 'language']),
    output: issueOutput,
    errors: [...credErrors, 'dependency.unavailable'],
    emits: ['CredentialIssued'],
    risk: APPROVE,
    nextActions: ['cred.offer_to_wallet', 'cred.verify_certificate'],
    examples: [
      {
        title: 'A digital badge for a workshop',
        audience: 'admin',
        input: {
          tenantId: 'tn_abc123',
          personIds: ['p_42'],
          name: 'Lab safety workshop',
          criteria: 'Attended the four-hour workshop and passed its check.',
          language: 'en',
        },
      },
    ],
    runs: 'server',
  }),
  command({
    name: 'cred.offer_to_wallet',
    context: 'C10',
    summary: `Offer a credential to the holder's digital wallet over OpenID for Verifiable Credential Issuance 1.0 (pre-authorized code): the offer (openid-credential-offer://…, to show as a QR code) and a transaction code to type in the wallet, both good for ${String(CL.offerTtlMs / 60_000)} minutes; the wallet gets a copy bound to its key, in the format it asks (ldp_vc or jwt_vc_json). The holder, or the office for them.`,
    audiences: ['learner', 'admin'],
    input: obj(
      {
        tenantId: TENANT_ID,
        credentialId: CREDENTIAL_ID,
        configurations: arr(oneOf([...WALLET_CONFIGURATIONS]), { minItems: 1, maxItems: 2 }),
        txCode: bool(),
      },
      ['tenantId', 'credentialId'],
    ),
    output: obj(
      {
        offerId: OFFER_ID,
        offerUri: str(),
        credentialOffer: open('the Credential Offer object (OID4VCI 1.0 §4.1.1)'),
        txCode: str({ description: 'the transaction code, shown once' }),
        expiresAt: WHEN,
      },
      ['offerId', 'offerUri', 'credentialOffer', 'expiresAt'],
    ),
    errors: [...credErrors],
    emits: ['CredentialOfferedToWallet'],
    nextActions: ['cred.get_credential_offer'],
    examples: [{ title: 'To my wallet', audience: 'learner', input: { tenantId: 'tn_abc123', credentialId: 'cr_abcdefghijklmnop' } }],
    runs: 'server',
  }),
  query({
    name: 'cred.get_credential_offer',
    context: 'C10',
    summary:
      'Where a wallet offer stands — offered, taken by a wallet (token), or issued to it (and to which key) — or a credential’s offers, newest first. The holder and the office.',
    audiences: ['learner', 'admin'],
    input: obj({ tenantId: TENANT_ID, offerId: OFFER_ID, credentialId: CREDENTIAL_ID }, ['tenantId']),
    output: obj(
      {
        offers: arr(
          obj(
            {
              offerId: OFFER_ID,
              credentialId: CREDENTIAL_ID,
              state: oneOf([...OFFER_STATES]),
              configurations: arr(oneOf([...WALLET_CONFIGURATIONS])),
              createdAt: WHEN,
              expiresAt: WHEN,
              expired: bool(),
              issuedAt: WHEN,
              holder: str(),
            },
            ['offerId', 'credentialId', 'state', 'createdAt', 'expiresAt', 'expired'],
          ),
        ),
      },
      ['offers'],
    ),
    errors: ['state.not_found', 'auth.forbidden'],
    examples: [{ title: 'Did my wallet take it?', audience: 'learner', input: { tenantId: 'tn_abc123', offerId: 'of_abcdefghijklmnop' } }],
    runs: 'server',
  }),
  command({
    name: 'cred.revoke',
    context: 'C10',
    summary: `Revoke a credential, for good, with a reason (issued in error, misconduct, replaced, withdrawn, other) and a note: its bit is set in the institution's status list, so every copy — the PDF's check page, wallets, verifiers — shows it revoked within ${String(CL.revocationVisibleMs / 60_000)} minutes; the holder is told. The office, or a role that manages enrolments in the unit.`,
    audiences: ['admin'],
    input: obj(
      { tenantId: TENANT_ID, credentialId: CREDENTIAL_ID, reason: oneOf([...REVOKE_REASONS]), note: str({ maxLength: CL.maxNote }) },
      ['tenantId', 'credentialId', 'reason'],
    ),
    output: obj({ credentialId: CREDENTIAL_ID, revokedAt: WHEN, reason: oneOf([...REVOKE_REASONS]), visibleBy: WHEN }, [
      'credentialId',
      'revokedAt',
      'reason',
      'visibleBy',
    ]),
    errors: [...credErrors],
    emits: ['CredentialRevoked'],
    risk: APPROVE,
    examples: [
      {
        title: 'Issued to the wrong learner',
        audience: 'admin',
        input: { tenantId: 'tn_abc123', credentialId: 'cr_abcdefghijklmnop', reason: 'issued_in_error', note: 'Wrong person' },
      },
    ],
    runs: 'server',
  }),
  query({
    name: 'cred.public_verify',
    context: 'C10',
    anonymous: true,
    summary:
      'The public check of a certificate, credential or transcript, for anyone: by its code (the QR on the PDF), or by its file (the credential’s JSON or VC-JWT, or the PDF, base64). The answer first — valid, revoked (when and why), expired, not found, or not genuine — then the institution, what it is for and when, and only the holder’s initials (with `name`, whether a name given matches). The signature is checked again against the institution’s published key.',
    audiences: ['public', 'learner', 'guardian', 'teacher', 'admin', 'agent'],
    input: obj(
      {
        code: str({ minLength: 6, maxLength: 80 }),
        credential: str({ minLength: 2, maxLength: CL.maxFileBytes }),
        pdf: str({ minLength: 4, maxLength: Math.ceil((CL.maxFileBytes * 4) / 3) + 4 }),
        name: str({ minLength: 1, maxLength: CL.maxName }),
      },
      [],
    ),
    output: publicAnswer,
    errors: ['input.constraint'],
    examples: [
      { title: 'The QR on a certificate', audience: 'public', input: { code: 'cr_abcdefghijklmnop' } },
      { title: 'Is it Anna’s?', audience: 'public', input: { code: 'cr_abcdefghijklmnop', name: 'Anna Papadopoulou' } },
    ],
    runs: 'server',
    mcp: true,
  }),
];
