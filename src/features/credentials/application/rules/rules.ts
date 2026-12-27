/**
 * Graduation rules, the degree audit, what-if and transcripts on the operation bus (plan U1-GRAD, docs/adr/101, 102):
 * cred.define_rule, get_rule, publish_rule_version, check_progress, what_if, save_scenario, list_scenarios,
 * preview_transcript, issue_transcript. Every call runs as the signed-in person in one unit of work, so row-level
 * security applies (src/contracts/authz.ts) and a change commits with its event (ADR 013) and its audit entry.
 *
 *  · Who: the office (owner, admin, staff) or a role that manages enrolments in the programme's unit keeps a programme's
 *    rule and publishes its versions. A learner reads their own audit, what-if and scenarios; a guardian reads their
 *    child's; a manager of the tenant (owner, admin: who reads every grade of the gradebook, docs/adr/045) reads any
 *    learner's, keeps scenarios with them, and previews and issues transcripts. Every member reads the rules.
 *  · The facts are read, with the caller's rights, from U1-PROG's read port (readProgrammeProgress: programmes,
 *    completed courses, ECTS) and from the gradebook (the final grade of each completed course's class).
 *  · A learner is bound to the version of their intake year (the year of their admission to the programme, in the
 *    institution's time zone); each version is read by the evaluator it was published with.
 *  · What-if changes the facts in memory and writes nothing. A transcript is a snapshot of the record, signed through
 *    the Signer port and printed through the DocumentPrinter; it is kept with its digests, and the same snapshot prints
 *    the same PDF again.
 *  · A refusal by a rule is input.constraint with params.rule (words: `inst.cred.problem.<rule>`, i18n/inst-cred).
 *  · Behind the tenant's switches `graduation` and `programmes` (docs/adr/016): off, refused with switched_off; data stays.
 */
import { NoemaError } from '../../../../kernel/errors.ts';
import { err, ok, type Result } from '../../../../kernel/result.ts';
import { sha256Hex, utf8Bytes } from '../../../../kernel/bytes.ts';
import { catalogEvent, type CloudEvent } from '../../../../contracts/events/cloudevents.ts';
import { CRED_LIMITS as CL, type RevokeReason } from '../../../../contracts/credentials.ts';
import type { ScaleDef } from '../../../../contracts/gradebook.ts';
import {
  EVALUATOR_VERSION,
  GRAD_LIMITS as GL,
  TRANSCRIPT_OFFICE,
  TRANSCRIPT_WORDS,
  type Audit,
  type GradFacts,
  type GradRefusal,
  type GradRule,
  type Missing,
  type RuleNode,
  type RuleVersion,
  type Scenario,
  type Transcript,
  type TranscriptLanguage,
  type TranscriptSignature,
  type TranscriptSnapshot,
  type TranscriptWord,
  type WhatIfChanges,
} from '../../../../contracts/graduation.ts';
import type { Course, Programme, ProgrammeProgress } from '../../../../contracts/programmes.ts';
import { holds, type Tenant } from '../../../../contracts/tenancy.ts';
import { defaultOrgSettings } from '../../../../contracts/org.ts';
import type { DocumentPrinter } from '../../../../ports/printer.ts';
import type { Signer } from '../../../../ports/signer.ts';
import type { TenancyTx, TenancyUnitOfWork } from '../../../../ports/tenancy.ts';
import { audited, check, personFacts, unitFacts } from '../../../identity/application/access.ts';
import { authorize } from '../../../identity/domain/authorize.ts';
import { featureOn, switchedOff } from '../../../org/application/features.ts';
import { localDay } from '../../../org/domain/calendar.ts';
import type { CallContext, OperationBus } from '../../../platform/application/operation-bus.ts';
import { readProgrammeProgress } from '../../../enrolment/application/programmes.ts';
import { tell } from '../../../communication/application/notify.ts';
import { finalGrade } from '../../../gradebook/domain/book.ts';
import { BUILTIN_SCALES } from '../../../gradebook/domain/scales.ts';
import { compareTrees } from '../../domain/rules/compare.ts';
import { boundVersion, compareAudits, evaluate, flatten, publishable, threshold } from '../../domain/rules/evaluate.ts';
import { applyChanges, factsOf } from '../../domain/rules/facts.ts';
import { digestOf, readTree, references } from '../../domain/rules/tree.ts';
import { signingInput, transcriptDocument, transcriptLines, weightedMean, type ClassGrade } from '../../domain/rules/transcript.ts';
import { toLabel } from '../../../gradebook/domain/scales.ts';
import { statusListUrl } from '../../domain/vc/credential.ts';

/** reviewed words by locale (i18n/inst-cred/<locale>.arb) */
export type Words = Readonly<Record<string, Readonly<Record<string, string>>>>;

export interface GraduationDeps {
  readonly transact: TenancyUnitOfWork;
  readonly now: () => number;
  readonly newId: () => string;
  /** signs transcripts; null: none configured (issue_transcript answers dependency.unavailable) */
  readonly signer: Signer | null;
  readonly printer: DocumentPrinter;
  readonly words: Words;
  /** where a transcript is checked: this, then its id */
  readonly checkBase: string;
  /** the API's public address, where the institution's status lists are served (a transcript's status entry) */
  readonly apiBase: string;
}

const MANAGERS = ['owner', 'admin'] as const;
const iso = (t: number): string => new Date(t).toISOString();
const safeId = (prefix: string, raw: string): string => `${prefix}${raw.replace(/[^A-Za-z0-9_-]/g, '')}`;
const notFound = (entity: string, id?: string): NoemaError =>
  new NoemaError('state.not_found', `no ${entity}${id ? ` ${id}` : ''}`, { params: { entity, ...(id ? { id } : {}) } });
const stale = (entity: string): NoemaError =>
  new NoemaError('state.stale_revision', `the ${entity} moved on: read it again`, { params: { entity } });
const forbidden = (action: string, reason = 'not_allowed'): NoemaError =>
  new NoemaError('auth.forbidden', `${action} refused (${reason})`, { params: { action, reason } });
const gradRule = (rule: GradRefusal, message: string, params: Record<string, unknown> = {}): NoemaError =>
  new NoemaError('input.constraint', message, { params: { rule, ...params } });
const noSigner = (): NoemaError =>
  new NoemaError('dependency.unavailable', 'no key signs transcripts on this server', {
    params: { rule: 'no_signing_key', dependency: 'signing_keys' },
  });
const toBase64 = (b: Uint8Array): string => Buffer.from(b).toString('base64');

/* ── views ────────────────────────────────────────────────────────────────────────────────────────────────────────── */

const versionView = (v: RuleVersion, learners?: number): Record<string, unknown> => ({
  version: v.version,
  intakeYear: v.intakeYear,
  evaluator: v.evaluator,
  digest: v.digest,
  note: v.note,
  publishedAt: iso(v.publishedAt),
  publishedBy: v.publishedBy,
  ...(learners !== undefined ? { learners } : {}),
});
const ruleView = (r: GradRule, versions: readonly RuleVersion[], learners?: ReadonlyMap<number, number>): Record<string, unknown> => {
  const last = versions[versions.length - 1];
  return {
    id: r.id,
    tenantId: r.tenantId,
    programmeId: r.programmeId,
    name: r.name,
    draft: r.draft,
    revision: r.revision,
    updatedAt: iso(r.updatedAt),
    draftChanged: !last || last.digest !== digestOf(r.draft),
    versions: versions.map(v => versionView(v, learners?.get(v.version))),
  };
};

/** The ECTS still missing: the `ects` items, and of a choice the n cheapest options. */
export function ectsLeft(missing: readonly Missing[]): number {
  let n = 0;
  for (const m of missing)
    if (m.kind === 'ects') n += m.ects;
    else if (m.kind === 'choose')
      n += m.options
        .map(o => ectsLeft(o.missing))
        .sort((a, b) => a - b)
        .slice(0, m.n)
        .reduce((s, x) => s + x, 0);
  return n;
}

const auditView = (
  programmeId: string,
  r: { rule: GradRule; version: RuleVersion; intakeYear: number; audit: Audit } | { unavailable: 'no_rule' | 'no_version' },
): Record<string, unknown> =>
  'unavailable' in r
    ? { programmeId, met: false, progress: 0, unavailable: r.unavailable }
    : {
        programmeId,
        ruleId: r.rule.id,
        version: r.version.version,
        intakeYear: r.intakeYear,
        evaluator: r.version.evaluator,
        met: r.audit.met,
        progress: r.audit.progress,
        tree: r.audit.tree,
        missing: r.audit.missing,
        ectsLeft: ectsLeft(r.audit.missing),
      };

const scenarioView = (s: Scenario, result?: { met: boolean; progress: number; ectsLeft: number }): Record<string, unknown> => ({
  id: s.id,
  personId: s.personId,
  name: s.name,
  changes: s.changes,
  revision: s.revision,
  updatedAt: iso(s.updatedAt),
  ...(result ? { result } : {}),
});
const issuedView = (t: Transcript): Record<string, unknown> => ({
  id: t.id,
  personId: t.personId,
  programmeId: t.programmeId,
  language: t.snapshot.language,
  digest: t.digest,
  pdfDigest: t.pdfDigest,
  kid: t.signature.kid,
  issuedAt: iso(t.issuedAt),
  issuedBy: t.issuedBy,
  ...(t.revoked ? { revokedAt: iso(t.revoked.at), revokeReason: t.revoked.reason } : {}),
  ...(t.supersededBy ? { supersededBy: t.supersededBy } : {}),
});

/* ── the operations ───────────────────────────────────────────────────────────────────────────────────────────────── */

export function handleGraduationOperations(bus: OperationBus, d: GraduationDeps): void {
  // the type and source from the catalogue by the event's name (phase-5 review 2 S1-R2-07)
  const event = (ctx: CallContext, name: string, subject: string, tenant: string, data: unknown): CloudEvent => ({
    specversion: '1.0',
    id: d.newId(),
    ...catalogEvent(name),
    subject,
    time: iso(d.now()),
    datacontenttype: 'application/json',
    tenantid: tenant,
    ...(ctx.correlationId ? { correlationid: ctx.correlationId } : {}),
    data,
  });
  const emit = async (tx: TenancyTx, es: readonly CloudEvent[]): Promise<string[]> => {
    if (es.length) await tx.outbox.append([...es]);
    return es.map(e => e.id);
  };
  const denied = (tx: TenancyTx, ctx: CallContext, tenantId: string, op: string, target: string | null, reason: string) =>
    tx.audit.append(
      { tenantId, action: op, target, outcome: 'denied', reasons: [reason], correlationId: ctx.correlationId ?? null },
      d.now(),
    );
  const refuse = async (
    tx: TenancyTx,
    ctx: CallContext,
    tenantId: string,
    op: string,
    target: string | null,
    rule: GradRefusal,
    message: string,
    params: Record<string, unknown> = {},
  ): Promise<Result<never>> => {
    await denied(tx, ctx, tenantId, op, target, rule);
    return err(gradRule(rule, message, params));
  };
  const notAllowed = async (
    tx: TenancyTx,
    ctx: CallContext,
    tenantId: string,
    op: string,
    target: string | null,
  ): Promise<Result<never>> => {
    await denied(tx, ctx, tenantId, op, target, 'not_allowed');
    return err(forbidden(op));
  };

  /** the gate: a member (else not found), the switches `programmes` and `graduation` on, a writer not being erased */
  const gate = async (tx: TenancyTx, ctx: CallContext, op: string, tenantId: string, write = false): Promise<Result<Tenant>> => {
    const member = await check(tx, ctx.principal.id, 'tenant.read', { tenantId }, { now: d.now() }, 'tenant', ctx.correlationId);
    if (!member.ok) return member;
    for (const f of ['programmes', 'graduation'] as const)
      if (!(await featureOn(tx, tenantId, f))) {
        await denied(tx, ctx, tenantId, op, null, 'switched_off');
        return err(switchedOff(op));
      }
    if (write && !(await tx.classroom.writable(tenantId)))
      return refuse(
        tx,
        ctx,
        tenantId,
        op,
        null,
        'erasing',
        'Your data in this institution is being erased: nothing is written in your name now.',
      );
    return ok(member.value.tenant as Tenant);
  };
  /** the caller may manage enrolments tenant-wide or in the unit (a role given there or above) */
  const office = async (tx: TenancyTx, person: string, tenantId: string, unitId: string | null): Promise<boolean> => {
    const now = d.now();
    const own = await personFacts(tx, tenantId);
    const me = { id: person, kind: 'person' as const };
    if (authorize(me, 'enrolment.manage', { tenantId }, own, { now }).allow) return true;
    if (!unitId) return false;
    const unit = await unitFacts(tx, tenantId, unitId, person);
    return !!unit && authorize(me, 'enrolment.manage', { tenantId, unitId }, { ...own, unit }, { now }).allow;
  };
  const isManager = async (tx: TenancyTx, tenantId: string): Promise<boolean> => holds(await tx.tenancy.myMembership(tenantId), MANAGERS);
  /** the office that previews, lists and issues transcripts, its staff included (TRANSCRIPT_OFFICE, ADR 102) */
  const inOffice = async (tx: TenancyTx, tenantId: string): Promise<boolean> =>
    holds(await tx.tenancy.myMembership(tenantId), TRANSCRIPT_OFFICE);
  /**
   * whose audit the caller reads: themselves; their ward (read only); any learner for a manager, and (`office`: a
   * transcript's preview) for the office's staff
   */
  const whose = async (
    tx: TenancyTx,
    ctx: CallContext,
    op: string,
    tenantId: string,
    personId: string | undefined,
    write = false,
    office = false,
  ): Promise<Result<string>> => {
    const who = personId ?? ctx.principal.id;
    if (who === ctx.principal.id) return ok(who);
    if (await (office ? inOffice : isManager)(tx, tenantId)) return ok(who);
    if (
      !write &&
      (await tx.access.relations(tenantId)).some(
        r => r.subjectId === ctx.principal.id && r.relation === 'guardian_of' && r.objectId === who,
      )
    )
      return ok(who);
    return notAllowed(tx, ctx, tenantId, op, who);
  };
  const timeZone = async (tx: TenancyTx, tenant: Tenant): Promise<string> =>
    ((await tx.org.settings(tenant.id)) ?? defaultOrgSettings(tenant.id, tenant.country)).timeZone;

  /** the scales of the institution: the built-in ones and its own */
  const scalesOf = async (tx: TenancyTx, tenantId: string): Promise<Record<string, ScaleDef>> => {
    const own = await tx.gradebook.scales(tenantId);
    return Object.fromEntries([...BUILTIN_SCALES, ...own].map(s => [s.id, s.def]));
  };

  /** check a tree's references: its courses and programmes are the tenant's, its scales known, its grades in them */
  const checkTree = async (
    tx: TenancyTx,
    tenantId: string,
    tree: RuleNode,
  ): Promise<{ rule: GradRefusal; message: string; params: Record<string, unknown> } | null> => {
    const refs = references(tree);
    const courses = new Set((await tx.programmes.courses(tenantId, refs.courses)).map(c => c.id));
    const gone = refs.courses.find(c => !courses.has(c));
    if (gone) return { rule: 'node_unknown_course', message: `The course ${gone} is not in the catalogue.`, params: { courseId: gone } };
    const progs = new Set((await tx.programmes.programmes(tenantId, refs.programmes)).map(p => p.id));
    const noProg = refs.programmes.find(p => !progs.has(p));
    if (noProg) return { rule: 'node_unknown_programme', message: `There is no programme ${noProg}.`, params: { programmeId: noProg } };
    const scales = await scalesOf(tx, tenantId);
    const noScale = refs.scales.find(s => !scales[s]);
    if (noScale) return { rule: 'node_unknown_scale', message: `There is no scale ${noScale}.`, params: { scale: noScale } };
    for (const g of refs.grades) {
      const def = scales[g.scale];
      if (def && threshold(def, g.min) === null)
        return {
          rule: 'grade_not_in_scale',
          message: `${g.min} is not a grade of the scale ${g.scale}.`,
          params: { grade: g.min, scale: g.scale },
        };
    }
    return null;
  };

  /* ── the facts ─────────────────────────────────────────────────────────────────────────────────────────────────── */

  interface Loaded {
    readonly progress: ProgrammeProgress;
    readonly courses: readonly Course[];
    readonly programmes: readonly Programme[];
    readonly grades: Readonly<Record<string, ClassGrade>>;
    readonly scales: Readonly<Record<string, ScaleDef>>;
    readonly facts: GradFacts;
  }
  /** what the evaluator reads about a learner, with the caller's rights (the programmes named added to the catalogue) */
  const load = async (tx: TenancyTx, tenantId: string, personId: string, also: readonly string[] = []): Promise<Loaded> => {
    const { progress } = await readProgrammeProgress(tx, tenantId, personId);
    const [courses, scales] = await Promise.all([tx.programmes.courses(tenantId), scalesOf(tx, tenantId)]);
    const ids = [...new Set([...progress.programmes.map(m => m.programmeId), ...also])];
    const rules = ids.length ? await tx.graduation.rules(tenantId, { programmeIds: ids }) : [];
    const named = rules.flatMap(r => references(r.draft).programmes);
    const programmes = await tx.programmes.programmes(tenantId, [...new Set([...ids, ...named])]);
    const grades: Record<string, ClassGrade> = {};
    const done = [...new Set(progress.courses.filter(r => r.completed).map(r => r.classId))];
    // the record's grades: the learner, their guardian and the office read them (RECORD_GRADE_READERS, ADR 102)
    const entries = await tx.gradebook.recordEntries(tenantId, personId, done);
    for (const classId of done) {
      const book = await tx.gradebook.book(tenantId, classId);
      grades[classId] = book
        ? {
            score: finalGrade(
              book.categories,
              entries.filter(e => e.classId === classId),
            ).final,
            scale: scales[book.scale] ?? null,
          }
        : { score: null, scale: null };
    }
    const facts = factsOf({
      progress,
      courses,
      programmes,
      scores: Object.fromEntries(Object.entries(grades).map(([k, g]) => [k, g.score])),
      scales,
      at: d.now(),
    });
    return { progress, courses, programmes, grades, scales, facts };
  };
  /** the year a learner was admitted to a programme (their running admission, else the last), in the tenant's time */
  const intakeYear = (progress: ProgrammeProgress, programmeId: string, tz: string): number | null => {
    const ms = progress.programmes.filter(m => m.programmeId === programmeId);
    const m = ms.find(x => x.until === null) ?? ms[ms.length - 1];
    return m ? Number(localDay(m.from, tz).slice(0, 4)) : null;
  };
  /** the programme's rule, the learner's version and its audit over these facts */
  const auditOf = async (
    tx: TenancyTx,
    tenantId: string,
    programmeId: string,
    year: number | null,
    facts: GradFacts,
  ): Promise<{ rule: GradRule; version: RuleVersion; intakeYear: number; audit: Audit } | { unavailable: 'no_rule' | 'no_version' }> => {
    const rule = (await tx.graduation.rules(tenantId, { programmeIds: [programmeId] }))[0];
    if (!rule) return { unavailable: 'no_rule' };
    const version = year === null ? null : boundVersion(await tx.graduation.versions(tenantId, [rule.id]), year);
    if (!version || year === null) return { unavailable: 'no_version' };
    // the tree's scales may be the tenant's own: the facts carry every scale
    const audit = evaluate(version.evaluator, version.tree, facts);
    if (!audit) throw new Error(`evaluator ${String(version.evaluator)} of ${rule.id} v${String(version.version)} is not in this build`);
    return { rule, version, intakeYear: year, audit };
  };
  /** the learner's courses as the audit screens list them, with the nodes each counts in */
  const courseLines = (l: Loaded, facts: GradFacts, audits: readonly Audit[]): Record<string, unknown>[] => {
    const leaves = audits.flatMap(a => flatten(a.tree).filter(e => !e.children));
    const countedIn = (id: string): string[] => [...new Set(leaves.filter(e => e.counted.includes(id)).map(e => e.id))];
    const byId = new Map(l.courses.map(c => [c.id, c]));
    const out: Record<string, unknown>[] = [];
    const seen = new Set<string>();
    for (const r of l.progress.courses) {
      const g = l.grades[r.classId];
      const hyp = facts.courses.find(c => c.courseId === r.courseId && c.hypothetical);
      out.push({
        courseId: r.courseId,
        code: r.code,
        ...(byId.get(r.courseId) ? { title: byId.get(r.courseId)?.title } : {}),
        ects: r.ects,
        ...(r.termId !== null ? { termId: r.termId } : {}),
        state: r.state,
        completed: r.completed || !!hyp,
        ...(r.completed && g?.scale && g.score !== null ? { grade: toLabel(g.scale, g.score) } : {}),
        ...(hyp ? { hypothetical: true } : {}),
        countedIn: countedIn(r.courseId),
      });
      seen.add(r.courseId);
    }
    for (const c of facts.courses)
      if (c.hypothetical && !seen.has(c.courseId))
        out.push({
          courseId: c.courseId,
          code: c.code,
          ...(byId.get(c.courseId) ? { title: byId.get(c.courseId)?.title } : {}),
          ects: c.ects,
          state: 'planned',
          completed: true,
          hypothetical: true,
          countedIn: countedIn(c.courseId),
        });
    return out;
  };

  /* ── rules ─────────────────────────────────────────────────────────────────────────────────────────────────────── */

  bus.handle(
    'cred.define_rule',
    async (input: { tenantId: string; ruleId?: string; revision?: number; programmeId: string; name: string; tree: unknown }, ctx) =>
      d.transact(ctx.principal.id, async tx => {
        const op = 'cred.define_rule';
        const now = d.now();
        const g = await gate(tx, ctx, op, input.tenantId, true);
        if (!g.ok) return g;
        const programme = (await tx.programmes.programmes(input.tenantId, [input.programmeId]))[0];
        if (!programme) return err(notFound('programme', input.programmeId));
        if (!(await office(tx, ctx.principal.id, input.tenantId, programme.unitId)))
          return notAllowed(tx, ctx, input.tenantId, op, input.ruleId ?? null);
        const read = readTree(input.tree);
        if (!read.ok)
          return refuse(
            tx,
            ctx,
            input.tenantId,
            op,
            input.ruleId ?? null,
            'tree_invalid',
            `The rule's tree is not valid at ${read.path} (${read.problem}).`,
            {
              path: read.path,
              problem: read.problem,
            },
          );
        const bad = await checkTree(tx, input.tenantId, read.tree);
        if (bad) return refuse(tx, ctx, input.tenantId, op, input.ruleId ?? null, bad.rule, bad.message, bad.params);
        const was = input.ruleId ? (await tx.graduation.rules(input.tenantId, { ids: [input.ruleId] }))[0] : undefined;
        if (input.ruleId && !was) return err(notFound('rule', input.ruleId));
        if (was && input.revision !== was.revision) return err(stale('rule'));
        const r: GradRule = {
          id: was?.id ?? safeId('rl_', d.newId()),
          tenantId: input.tenantId,
          programmeId: programme.id,
          unitId: programme.unitId,
          name: input.name.trim(),
          draft: read.tree,
          updatedBy: ctx.principal.id,
          updatedAt: now,
          revision: (was?.revision ?? 0) + 1,
        };
        const w = await tx.graduation.saveRule(r, was?.revision ?? 0);
        if (w === 'programme_taken')
          return refuse(
            tx,
            ctx,
            input.tenantId,
            op,
            r.id,
            'programme_has_rule',
            `The programme ${programme.code} has a rule already: change that one.`,
            {
              programmeId: programme.id,
            },
          );
        if (w === 'stale') return err(stale('rule'));
        await audited(tx, ctx, now, r.tenantId, op, r.id);
        const events = await emit(tx, [
          event(ctx, 'CredentialRuleDefined', r.id, r.tenantId, {
            tenantId: r.tenantId,
            ruleId: r.id,
            programmeId: r.programmeId,
            revision: r.revision,
          }),
        ]);
        return ok({ data: ruleView(r, await tx.graduation.versions(r.tenantId, [r.id])), events });
      }),
  );

  /** how many learners of the programme each version binds now (the office only) */
  const boundCounts = async (
    tx: TenancyTx,
    tenant: Tenant,
    rule: GradRule,
    versions: readonly RuleVersion[],
  ): Promise<Map<number, number>> => {
    const tz = await timeZone(tx, tenant);
    const out = new Map(versions.map(v => [v.version, 0]));
    const learners = new Map<string, number>();
    let after: { at: number; personId: string } | undefined;
    for (;;) {
      const page = await tx.tenancy.members(tenant.id, { role: 'learner', limit: 500, ...(after ? { after } : {}) });
      for (const m of page) {
        if (m.status !== 'active') continue;
        const running = (await tx.programmes.members(tenant.id, m.personId)).find(
          x => x.programmeId === rule.programmeId && x.until === null,
        );
        if (running) learners.set(m.personId, Number(localDay(running.from, tz).slice(0, 4)));
      }
      const last = page[page.length - 1];
      if (page.length < 500 || !last) break;
      after = { at: last.createdAt, personId: last.personId };
    }
    for (const year of learners.values()) {
      const v = boundVersion(versions, year);
      if (v) out.set(v.version, (out.get(v.version) ?? 0) + 1);
    }
    return out;
  };

  bus.handle(
    'cred.get_rule',
    async (
      input: { tenantId: string; ruleId?: string; programmeId?: string; version?: number; compareFrom?: number; compareTo?: number },
      ctx,
    ) =>
      d.transact(ctx.principal.id, async tx => {
        const op = 'cred.get_rule';
        const g = await gate(tx, ctx, op, input.tenantId);
        if (!g.ok) return g;
        if (!input.ruleId && !input.programmeId) {
          const rules = await tx.graduation.rules(input.tenantId);
          const versions = await tx.graduation.versions(
            input.tenantId,
            rules.map(r => r.id),
          );
          return ok({
            data: {
              rules: rules.map(r => ({
                id: r.id,
                programmeId: r.programmeId,
                name: r.name,
                versions: versions.filter(v => v.ruleId === r.id).length,
                revision: r.revision,
              })),
            },
          });
        }
        const rule = (
          await tx.graduation.rules(input.tenantId, input.ruleId ? { ids: [input.ruleId] } : { programmeIds: [input.programmeId ?? ''] })
        )[0];
        if (!rule || (input.programmeId && rule.programmeId !== input.programmeId))
          return err(notFound('rule', input.ruleId ?? input.programmeId));
        const versions = await tx.graduation.versions(input.tenantId, [rule.id]);
        const counts = (await office(tx, ctx.principal.id, input.tenantId, rule.unitId))
          ? await boundCounts(tx, g.value, rule, versions)
          : undefined;
        const treeOf = (n: number): RuleNode | null => (n === 0 ? rule.draft : (versions.find(v => v.version === n)?.tree ?? null));
        const out: Record<string, unknown> = { rule: ruleView(rule, versions, counts) };
        if (input.version !== undefined) {
          const v = versions.find(x => x.version === input.version);
          if (!v)
            return refuse(tx, ctx, input.tenantId, op, rule.id, 'version_unknown', `The rule has no version ${String(input.version)}.`, {
              version: input.version,
            });
          out['version'] = { version: v.version, intakeYear: v.intakeYear, evaluator: v.evaluator, tree: v.tree };
        }
        if (input.compareFrom !== undefined || input.compareTo !== undefined) {
          const last = versions[versions.length - 1]?.version ?? 0;
          const from = input.compareFrom ?? last;
          const to = input.compareTo ?? 0;
          const a = treeOf(from);
          const b = treeOf(to);
          if (!a || !b) {
            const missing = a ? to : from;
            return refuse(tx, ctx, input.tenantId, op, rule.id, 'version_unknown', `The rule has no version ${String(missing)}.`, {
              version: missing,
            });
          }
          out['compare'] = { from, to, changes: compareTrees(a, b) };
        }
        return ok({ data: out });
      }),
  );

  bus.handle(
    'cred.publish_rule_version',
    async (input: { tenantId: string; ruleId: string; revision: number; intakeYear: number; note?: string }, ctx) =>
      d.transact(ctx.principal.id, async tx => {
        const op = 'cred.publish_rule_version';
        const now = d.now();
        const g = await gate(tx, ctx, op, input.tenantId, true);
        if (!g.ok) return g;
        const rule = (await tx.graduation.rules(input.tenantId, { ids: [input.ruleId] }))[0];
        if (!rule) return err(notFound('rule', input.ruleId));
        if (!(await office(tx, ctx.principal.id, input.tenantId, rule.unitId))) return notAllowed(tx, ctx, input.tenantId, op, rule.id);
        if (rule.revision !== input.revision) return err(stale('rule'));
        // the draft is checked again: a course or programme it names may be gone since
        const bad = await checkTree(tx, input.tenantId, rule.draft);
        if (bad) return refuse(tx, ctx, input.tenantId, op, rule.id, bad.rule, bad.message, bad.params);
        const versions = await tx.graduation.versions(input.tenantId, [rule.id]);
        if (!publishable(versions, input.intakeYear))
          return refuse(
            tx,
            ctx,
            input.tenantId,
            op,
            rule.id,
            'intake_year_bound',
            `Learners of ${String(input.intakeYear)} are bound to a version already: publish for a year after the last one.`,
            { intakeYear: input.intakeYear, years: versions.map(v => v.intakeYear) },
          );
        const v: RuleVersion = {
          tenantId: input.tenantId,
          ruleId: rule.id,
          unitId: rule.unitId,
          version: (versions[versions.length - 1]?.version ?? 0) + 1,
          intakeYear: input.intakeYear,
          evaluator: EVALUATOR_VERSION,
          tree: rule.draft,
          digest: digestOf(rule.draft),
          note: input.note?.trim() ?? '',
          publishedBy: ctx.principal.id,
          publishedAt: now,
        };
        if ((await tx.graduation.publish(v)) === 'taken') return err(stale('rule'));
        await audited(tx, ctx, now, v.tenantId, op, rule.id, [`v${String(v.version)}`]);
        const events = await emit(tx, [
          event(ctx, 'RuleVersionPublished', rule.id, v.tenantId, {
            tenantId: v.tenantId,
            ruleId: rule.id,
            programmeId: rule.programmeId,
            version: v.version,
            intakeYear: v.intakeYear,
            evaluator: v.evaluator,
          }),
        ]);
        return ok({ data: versionView(v), events });
      }),
  );

  /* ── the audit and what-if ─────────────────────────────────────────────────────────────────────────────────────── */

  bus.handle('cred.check_progress', async (input: { tenantId: string; personId?: string; programmeId?: string }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const op = 'cred.check_progress';
      const g = await gate(tx, ctx, op, input.tenantId);
      if (!g.ok) return g;
      const w = await whose(tx, ctx, op, input.tenantId, input.personId);
      if (!w.ok) return w;
      const l = await load(tx, input.tenantId, w.value);
      const tz = await timeZone(tx, g.value);
      const ids = input.programmeId ? [input.programmeId] : l.facts.programmes;
      if (input.programmeId && !l.progress.programmes.some(m => m.programmeId === input.programmeId))
        return refuse(tx, ctx, input.tenantId, op, w.value, 'not_admitted', 'The learner is not admitted to this programme.', {
          programmeId: input.programmeId,
        });
      const audits = [];
      for (const p of ids) audits.push({ p, r: await auditOf(tx, input.tenantId, p, intakeYear(l.progress, p, tz), l.facts) });
      return ok({
        data: {
          personId: w.value,
          audits: audits.map(a => auditView(a.p, a.r)),
          courses: courseLines(
            l,
            l.facts,
            audits.flatMap(a => ('audit' in a.r ? [a.r.audit] : [])),
          ),
        },
      });
    }),
  );

  /** now and after a change, for a learner (writes nothing) */
  const whatIf = async (
    tx: TenancyTx,
    ctx: CallContext,
    op: string,
    tenant: Tenant,
    personId: string,
    changes: WhatIfChanges,
  ): Promise<
    Result<{
      now: Record<string, unknown>;
      after: Record<string, unknown>;
      compare: unknown[];
      courses: unknown[];
      result: { met: boolean; progress: number; ectsLeft: number };
    }>
  > => {
    const also = [...(changes.addProgrammes ?? []), ...(changes.programmeId ? [changes.programmeId] : [])];
    const l = await load(tx, tenant.id, personId, also);
    const known = new Set(l.programmes.map(p => p.id));
    const unknown = also.find(p => !known.has(p));
    if (unknown)
      return refuse(tx, ctx, tenant.id, op, personId, 'node_unknown_programme', `There is no programme ${unknown}.`, {
        programmeId: unknown,
      });
    const tz = await timeZone(tx, tenant);
    const current = l.facts.programmes[0] ?? null;
    const programmeId = changes.programmeId ?? current;
    if (!programmeId) return refuse(tx, ctx, tenant.id, op, personId, 'not_admitted', 'The learner is not admitted to a programme.');
    const applied = applyChanges(l.facts, changes, l.scales);
    if (!applied.ok)
      return refuse(tx, ctx, tenant.id, op, personId, applied.problem.rule, 'The change names something unknown.', { ...applied.problem });
    // in another programme they would be admitted now: the version of this year's intake
    const year = intakeYear(l.progress, programmeId, tz) ?? Number(localDay(d.now(), tz).slice(0, 4));
    const now = current
      ? await auditOf(tx, tenant.id, current, intakeYear(l.progress, current, tz), l.facts)
      : ({ unavailable: 'no_rule' } as const);
    const after = await auditOf(tx, tenant.id, programmeId, year, applied.facts);
    if ('unavailable' in after)
      return refuse(
        tx,
        ctx,
        tenant.id,
        op,
        personId,
        after.unavailable,
        after.unavailable === 'no_rule' ? 'The programme has no graduation rule.' : 'No version of the rule is for this intake year.',
        {
          programmeId,
        },
      );
    return ok({
      now: auditView(current ?? programmeId, now),
      after: auditView(programmeId, after),
      compare: 'audit' in now ? compareAudits(now.audit, after.audit) : [],
      courses: courseLines(l, applied.facts, [after.audit]),
      result: { met: after.audit.met, progress: after.audit.progress, ectsLeft: ectsLeft(after.audit.missing) },
    });
  };

  bus.handle('cred.what_if', async (input: { tenantId: string; personId?: string; scenarioId?: string; changes?: WhatIfChanges }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const op = 'cred.what_if';
      const g = await gate(tx, ctx, op, input.tenantId);
      if (!g.ok) return g;
      const w = await whose(tx, ctx, op, input.tenantId, input.personId);
      if (!w.ok) return w;
      let changes = input.changes ?? {};
      if (input.scenarioId) {
        const s = (await tx.graduation.scenarios(input.tenantId, w.value)).find(x => x.id === input.scenarioId);
        if (!s) return err(notFound('scenario', input.scenarioId));
        changes = s.changes;
      }
      const r = await whatIf(tx, ctx, op, g.value, w.value, changes);
      if (!r.ok) return r;
      return ok({
        data: { personId: w.value, now: r.value.now, after: r.value.after, compare: r.value.compare, courses: r.value.courses },
      });
    }),
  );

  bus.handle(
    'cred.save_scenario',
    async (
      input: {
        tenantId: string;
        personId?: string;
        scenarioId?: string;
        revision?: number;
        name?: string;
        changes?: WhatIfChanges;
        delete?: boolean;
      },
      ctx,
    ) =>
      d.transact(ctx.principal.id, async tx => {
        const op = 'cred.save_scenario';
        const now = d.now();
        const g = await gate(tx, ctx, op, input.tenantId, true);
        if (!g.ok) return g;
        const w = await whose(tx, ctx, op, input.tenantId, input.personId, true);
        if (!w.ok) return w;
        const mine = await tx.graduation.scenarios(input.tenantId, w.value);
        const was = input.scenarioId ? mine.find(s => s.id === input.scenarioId) : undefined;
        if (input.scenarioId && !was) return err(notFound('scenario', input.scenarioId));
        if (was && input.revision !== was.revision) return err(stale('scenario'));
        if (input.delete) {
          if (!was) return err(notFound('scenario'));
          if (!(await tx.graduation.deleteScenario(input.tenantId, was.id, was.revision))) return err(stale('scenario'));
          await audited(tx, ctx, now, input.tenantId, op, was.id, ['deleted']);
          const events = await emit(tx, [
            event(ctx, 'WhatIfScenarioSaved', was.id, input.tenantId, {
              tenantId: input.tenantId,
              scenarioId: was.id,
              personId: w.value,
              deleted: true,
            }),
          ]);
          return ok({ data: { deleted: true }, events });
        }
        if (!input.name || !input.changes)
          return err(
            new NoemaError('input.invalid', 'a scenario has a name and its changes', { params: { path: '/name', rule: 'required' } }),
          );
        if (!was && mine.length >= GL.maxScenarios)
          return refuse(
            tx,
            ctx,
            input.tenantId,
            op,
            w.value,
            'too_many_scenarios',
            `Keep at most ${String(GL.maxScenarios)} scenarios: delete one first.`,
            {
              max: GL.maxScenarios,
            },
          );
        // the changes must make sense now (programmes and courses that exist, grades of their scales)
        const tried = await whatIf(tx, ctx, op, g.value, w.value, input.changes);
        if (!tried.ok) return tried;
        const s: Scenario = {
          id: was?.id ?? safeId('ws_', d.newId()),
          tenantId: input.tenantId,
          personId: w.value,
          name: input.name.trim(),
          changes: input.changes,
          updatedBy: ctx.principal.id,
          updatedAt: now,
          revision: (was?.revision ?? 0) + 1,
        };
        if (!(await tx.graduation.saveScenario(s, was?.revision ?? 0))) return err(stale('scenario'));
        await audited(tx, ctx, now, s.tenantId, op, s.id);
        const events = await emit(tx, [
          event(ctx, 'WhatIfScenarioSaved', s.id, s.tenantId, {
            tenantId: s.tenantId,
            scenarioId: s.id,
            personId: s.personId,
            revision: s.revision,
          }),
        ]);
        return ok({ data: { scenario: scenarioView(s, tried.value.result), deleted: false }, events });
      }),
  );

  bus.handle('cred.list_scenarios', async (input: { tenantId: string; personId?: string; evaluate?: boolean }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const op = 'cred.list_scenarios';
      const g = await gate(tx, ctx, op, input.tenantId);
      if (!g.ok) return g;
      const w = await whose(tx, ctx, op, input.tenantId, input.personId);
      if (!w.ok) return w;
      const list = await tx.graduation.scenarios(input.tenantId, w.value);
      const out = [];
      for (const s of list) {
        if (!input.evaluate) {
          out.push(scenarioView(s));
          continue;
        }
        const r = await whatIf(tx, ctx, op, g.value, w.value, s.changes);
        out.push(scenarioView(s, r.ok ? r.value.result : undefined));
      }
      return ok({ data: { personId: w.value, scenarios: out } });
    }),
  );

  /* ── transcripts ───────────────────────────────────────────────────────────────────────────────────────────────── */

  const wordsFor = (language: TranscriptLanguage): Record<TranscriptWord, string> => {
    const own = d.words[language] ?? {};
    const en = d.words['en'] ?? {};
    return Object.fromEntries(
      TRANSCRIPT_WORDS.map(k => [k, own[`inst.cred.transcript.${k}`] ?? en[`inst.cred.transcript.${k}`] ?? k]),
    ) as Record<TranscriptWord, string>;
  };
  /** the snapshot of a learner's record for a programme now */
  const snapshotOf = async (
    tx: TenancyTx,
    tenant: Tenant,
    personId: string,
    programmeId: string,
    language: TranscriptLanguage,
    scale: string | undefined,
  ): Promise<
    Result<{
      snapshot: TranscriptSnapshot;
      programme: Programme;
      met: boolean | null;
      ectsLeft: number | null;
      unavailable?: 'no_rule' | 'no_version';
    }>
  > => {
    const l = await load(tx, tenant.id, personId, [programmeId]);
    const programme = l.programmes.find(p => p.id === programmeId);
    if (!programme) return err(notFound('programme', programmeId));
    if (!l.progress.programmes.some(m => m.programmeId === programmeId))
      return err(gradRule('not_admitted', 'The learner is not admitted to this programme.', { programmeId }));
    const tz = await timeZone(tx, tenant);
    const year = intakeYear(l.progress, programmeId, tz);
    const a = await auditOf(tx, tenant.id, programmeId, year, l.facts);
    const avgScale =
      scale ?? ('audit' in a ? flatten(a.audit.tree).find(e => e.kind === 'min_average')?.shown?.scale : undefined) ?? 'percent';
    const def = l.scales[avgScale];
    if (!def) return err(gradRule('node_unknown_scale', `There is no scale ${avgScale}.`, { scale: avgScale }));
    const lines = transcriptLines(l.progress, l.courses, l.grades, at => localDay(at, tz));
    const mean = weightedMean(
      lines.map(x => {
        const rec = l.progress.courses.filter(r => r.courseId === x.courseId && r.completed).pop();
        return { ects: x.ects, score: rec ? (l.grades[rec.classId]?.score ?? null) : null };
      }),
    );
    const name = (await tx.tenancy.people(tenant.id, [personId]))[0]?.displayName ?? personId;
    const scaleName = BUILTIN_SCALES.find(s => s.id === avgScale)?.name ?? (await tx.gradebook.scale(avgScale))?.name ?? avgScale;
    const snapshot: TranscriptSnapshot = {
      format: 1,
      tenantId: tenant.id,
      institution: tenant.name,
      personId,
      learnerName: name,
      programme: { id: programme.id, code: programme.code, name: programme.name, ects: programme.ects },
      intakeYear: year,
      language,
      lines,
      totals: { ects: lines.reduce((s, x) => s + x.ects, 0), average: mean === null ? null : toLabel(def, mean), scale: scaleName },
      audit: 'audit' in a ? { ruleId: a.rule.id, version: a.version.version, met: a.audit.met } : null,
      issuedOn: localDay(d.now(), tz),
      words: wordsFor(language),
      status: null,
    };
    return ok({
      snapshot,
      programme,
      met: 'audit' in a ? a.audit.met : null,
      ectsLeft: 'audit' in a ? ectsLeft(a.audit.missing) : null,
      ...('unavailable' in a ? { unavailable: a.unavailable } : {}),
    });
  };
  const PREVIEW: TranscriptSignature = { alg: 'EdDSA', kid: 'preview', value: 'PREVIEW' };
  const printOf = async (s: TranscriptSnapshot, digest: string, sig: TranscriptSignature, id: string | null): Promise<Uint8Array> =>
    d.printer.print(transcriptDocument(s, digest, sig, `${d.checkBase}${id ?? 'preview'}`));
  /** an issued transcript: its snapshot, and its signed PDF made again (the same bytes), its signature checked again */
  const issuedTranscript = async (t: Transcript, withPdf: boolean): Promise<Record<string, unknown>> => {
    const pdf = await printOf(t.snapshot, t.digest, t.signature, t.id);
    const valid = d.signer ? await d.signer.verify(t.tenantId, utf8Bytes(signingInput(t.digest)), t.signature) : false;
    return {
      id: t.id,
      snapshot: t.snapshot,
      digest: t.digest,
      ...(withPdf ? { pdf: toBase64(pdf) } : {}),
      pdfDigest: t.pdfDigest,
      reproduced: sha256Hex(pdf) === t.pdfDigest && digestOf(t.snapshot) === t.digest,
      signatureValid: valid,
      preview: false,
    };
  };

  bus.handle(
    'cred.preview_transcript',
    async (
      input: {
        tenantId?: string;
        personId?: string;
        programmeId?: string;
        transcriptId?: string;
        language?: TranscriptLanguage;
        scale?: string;
        pdf?: boolean;
        batch?: boolean;
        mine?: boolean;
      },
      ctx,
    ) =>
      d.transact(ctx.principal.id, async tx => {
        const op = 'cred.preview_transcript';
        if (input.mine || !input.tenantId) {
          // the person's own transcripts for life (docs/adr/102): every institution's, also those left and whatever its
          // switch, read by row-level security only; one of them with its signed PDF made again
          const all = await tx.graduation.mineTranscripts();
          if (input.transcriptId) {
            const t = all.find(x => x.id === input.transcriptId && (!input.tenantId || x.tenantId === input.tenantId));
            if (!t) return err(notFound('transcript', input.transcriptId));
            return ok({ data: { transcript: await issuedTranscript(t, input.pdf ?? false) } });
          }
          return ok({
            data: {
              issued: all.map(t => ({
                ...issuedView(t),
                tenantId: t.tenantId,
                institution: t.snapshot.institution,
                programmeName: t.snapshot.programme.name,
              })),
            },
          });
        }
        const tenantId = input.tenantId;
        const g = await gate(tx, ctx, op, tenantId);
        if (!g.ok) return g;
        // the office's list: every learner of the programme, ready or not
        if (input.batch) {
          if (!input.programmeId)
            return err(
              new NoemaError('input.invalid', 'a batch names its programme', { params: { path: '/programmeId', rule: 'required' } }),
            );
          if (!(await inOffice(tx, tenantId))) return notAllowed(tx, ctx, tenantId, op, input.programmeId);
          const programmeId = input.programmeId;
          const learners: string[] = [];
          let after: { at: number; personId: string } | undefined;
          for (;;) {
            const page = await tx.tenancy.members(tenantId, { role: 'learner', limit: 500, ...(after ? { after } : {}) });
            for (const m of page)
              if (
                m.status === 'active' &&
                (await tx.programmes.members(tenantId, m.personId)).some(x => x.programmeId === programmeId && x.until === null)
              )
                learners.push(m.personId);
            const last = page[page.length - 1];
            if (page.length < 500 || !last) break;
            after = { at: last.createdAt, personId: last.personId };
          }
          const names = new Map((await tx.tenancy.people(tenantId, learners)).map(p => [p.personId, p.displayName]));
          const issued = await tx.graduation.transcripts(tenantId, { programmeId });
          const tz = await timeZone(tx, g.value);
          const rows = [];
          for (const p of learners.sort()) {
            const l = await load(tx, tenantId, p);
            const a = await auditOf(tx, tenantId, programmeId, intakeYear(l.progress, programmeId, tz), l.facts);
            const last = issued.find(t => t.personId === p);
            rows.push({
              personId: p,
              ...(names.get(p) ? { name: names.get(p) } : {}),
              met: 'audit' in a ? a.audit.met : false,
              ectsEarned: l.progress.ectsEarned,
              ...('audit' in a ? { ectsLeft: ectsLeft(a.audit.missing) } : { unavailable: a.unavailable }),
              ...(last ? { lastIssued: iso(last.issuedAt) } : {}),
            });
          }
          return ok({ data: { batch: rows } });
        }
        // an issued one: its snapshot, and its signed PDF made again
        if (input.transcriptId) {
          const t = (await tx.graduation.transcripts(tenantId, { ids: [input.transcriptId] }))[0];
          if (!t) return err(notFound('transcript', input.transcriptId));
          return ok({ data: { transcript: await issuedTranscript(t, input.pdf ?? false) } });
        }
        const w = await whose(tx, ctx, op, tenantId, input.personId, false, true);
        if (!w.ok) return w;
        // a guardian reads what was issued; the preview of a record now is the learner's and the office's
        const issued = await tx.graduation.transcripts(tenantId, { personId: w.value });
        const mayPreview = w.value === ctx.principal.id || (await inOffice(tx, tenantId));
        const programmeId =
          input.programmeId ??
          (await readProgrammeProgress(tx, tenantId, w.value)).progress.programmes.find(m => m.until === null)?.programmeId;
        if (!mayPreview || !programmeId) return ok({ data: { issued: issued.map(issuedView) } });
        const s = await snapshotOf(tx, g.value, w.value, programmeId, input.language ?? 'en', input.scale);
        if (!s.ok) {
          const rule = s.error.params['rule'];
          await denied(tx, ctx, tenantId, op, w.value, typeof rule === 'string' ? rule : s.error.code);
          return s;
        }
        const digest = digestOf(s.value.snapshot);
        const pdf = input.pdf ? await printOf(s.value.snapshot, digest, PREVIEW, null) : null;
        return ok({
          data: {
            transcript: {
              snapshot: s.value.snapshot,
              digest,
              ...(pdf ? { pdf: toBase64(pdf), pdfDigest: sha256Hex(pdf) } : {}),
              preview: true,
            },
            issued: issued.map(issuedView),
          },
        });
      }),
  );

  bus.handle(
    'cred.issue_transcript',
    async (
      input: {
        tenantId: string;
        programmeId: string;
        personIds: string[];
        language: TranscriptLanguage;
        scale?: string;
        onlyMet?: boolean;
      },
      ctx,
    ) =>
      d.transact(ctx.principal.id, async tx => {
        const op = 'cred.issue_transcript';
        const now = d.now();
        const g = await gate(tx, ctx, op, input.tenantId, true);
        if (!g.ok) return g;
        if (!(await inOffice(tx, input.tenantId))) return notAllowed(tx, ctx, input.tenantId, op, input.programmeId);
        if (!d.signer) {
          await denied(tx, ctx, input.tenantId, op, input.programmeId, 'no_signing_key');
          return err(noSigner());
        }
        const out: Record<string, unknown>[] = [];
        const skipped: { personId: string; rule: string }[] = [];
        const events: CloudEvent[] = [];
        for (const personId of [...new Set(input.personIds)]) {
          const s = await snapshotOf(tx, g.value, personId, input.programmeId, input.language, input.scale);
          if (!s.ok) {
            if (s.error.code === 'state.not_found') return s;
            skipped.push({ personId, rule: String(s.error.params['rule'] ?? s.error.code) });
            continue;
          }
          if (input.onlyMet && s.value.met !== true) {
            skipped.push({ personId, rule: s.value.unavailable ?? 'requirements_open' });
            continue;
          }
          const id = safeId('tr_', d.newId());
          // its place in the institution's status list, shared with the credentials, signed in its snapshot: a
          // transcript is revoked as a credential is (phase-5 review S1-09)
          const place = await tx.credentials.takePlace(input.tenantId);
          const snapshot: TranscriptSnapshot = {
            ...s.value.snapshot,
            status: { statusListCredential: statusListUrl(d.apiBase, input.tenantId, place.list), statusListIndex: place.index },
          };
          const digest = digestOf(snapshot);
          const signed = await d.signer.sign(input.tenantId, utf8Bytes(signingInput(digest)));
          const signature: TranscriptSignature = { alg: 'EdDSA', kid: signed.kid, value: signed.value };
          const pdf = await printOf(snapshot, digest, signature, id);
          const t: Transcript = {
            id,
            tenantId: input.tenantId,
            personId,
            programmeId: input.programmeId,
            unitId: s.value.programme.unitId,
            snapshot,
            digest,
            signature,
            pdfDigest: sha256Hex(pdf),
            issuedBy: ctx.principal.id,
            issuedAt: now,
            status: place,
            revoked: null,
            supersededBy: null,
          };
          await tx.graduation.issue(t);
          await audited(tx, ctx, now, input.tenantId, op, id);
          events.push(
            event(ctx, 'TranscriptIssued', id, input.tenantId, {
              tenantId: input.tenantId,
              transcriptId: id,
              personId,
              programmeId: input.programmeId,
            }),
          );
          out.push({ ...issuedView(t), ...(input.personIds.length === 1 ? { pdf: toBase64(pdf) } : {}) });
        }
        const ids = await emit(tx, events);
        // nobody ready: nothing issued, nothing to tell (noop)
        return ok({ data: { transcripts: out, skipped }, events: ids, ...(ids.length ? {} : { noop: true }) });
      }),
  );

  // a transcript revoked, for good, with a reason (and the one that replaces it): its bit in the institution's status
  // list is set, so its check page and every verifier show it revoked; its learner is told (phase-5 review S1-09)
  bus.handle(
    'cred.revoke_transcript',
    async (input: { tenantId: string; transcriptId: string; reason: RevokeReason; note?: string; supersededBy?: string }, ctx) =>
      d.transact(ctx.principal.id, async tx => {
        const op = 'cred.revoke_transcript';
        const g = await gate(tx, ctx, op, input.tenantId, true);
        if (!g.ok) return g;
        if (!(await isManager(tx, input.tenantId))) return notAllowed(tx, ctx, input.tenantId, op, input.transcriptId);
        const t = (await tx.graduation.transcripts(input.tenantId, { ids: [input.transcriptId] }))[0];
        if (!t) return err(notFound('transcript', input.transcriptId));
        if (t.revoked) return refuse(tx, ctx, input.tenantId, op, t.id, 'already_revoked', 'It is already revoked.');
        // the replacement: another transcript of the same learner and programme, issued and in force
        const next = input.supersededBy ? (await tx.graduation.transcripts(input.tenantId, { ids: [input.supersededBy] }))[0] : undefined;
        if (
          input.supersededBy &&
          (!next || next.id === t.id || next.personId !== t.personId || next.programmeId !== t.programmeId || next.revoked)
        )
          return refuse(
            tx,
            ctx,
            input.tenantId,
            op,
            t.id,
            'supersede_unknown',
            'The replacement is not a transcript of this learner in force.',
            {
              supersededBy: input.supersededBy,
            },
          );
        const now = d.now();
        const r = { at: now, by: ctx.principal.id, reason: input.reason, note: (input.note ?? '').slice(0, CL.maxNote) };
        if (!(await tx.graduation.revokeTranscript(input.tenantId, t.id, r, next?.id ?? null)))
          return refuse(tx, ctx, input.tenantId, op, t.id, 'already_revoked', 'It is already revoked.');
        await tell(tx, {
          tenantId: t.tenantId,
          kind: 'cred.revoked',
          params: { transcriptId: t.id },
          source: `revoked:${t.id}`,
          by: ctx.principal.id,
          at: now,
          to: [t.personId],
          newId: d.newId,
        });
        const ids = await emit(tx, [
          event(ctx, 'TranscriptRevoked', t.id, t.tenantId, {
            tenantId: t.tenantId,
            transcriptId: t.id,
            reason: input.reason,
            ...(next ? { supersededBy: next.id } : {}),
          }),
        ]);
        await audited(tx, ctx, now, t.tenantId, op, t.id);
        return ok({
          data: {
            transcriptId: t.id,
            revokedAt: iso(now),
            reason: input.reason,
            ...(next ? { supersededBy: next.id } : {}),
            visibleBy: iso(now + CL.revocationVisibleMs),
          },
          events: ids,
        });
      }),
  );
}
