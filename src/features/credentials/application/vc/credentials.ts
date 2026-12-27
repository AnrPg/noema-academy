/**
 * Certificates, verifiable credentials, micro-credentials and wallet offers on the operation bus (plan C1-CRED,
 * docs/adr/104, 105): cred.define_micro, list_micro, award_micro, issue_certificate, verify_certificate, issue_vc,
 * offer_to_wallet, get_credential_offer, revoke, public_verify. Every call runs as the signed-in person in one unit of
 * work, so row-level security applies (src/contracts/authz.ts) and a change commits with its event (ADR 013), its audit
 * entry and the holder's notification.
 *
 *  · Who: the office (owner, admin, staff) or a role that manages enrolments in the unit defines micro-credentials,
 *    awards them, issues and revokes credentials; a holder reads their own (in every institution, also after leaving:
 *    "for life"), offers them to their wallet; a guardian reads their child's; every member reads the definitions.
 *  · A credential is issued once: an Open Badges 3.0 credential with a Data Integrity proof and a VC-JWT (issue.ts), a
 *    random place in the institution's Bitstring Status List, the EDC mapping when asked, and the PDF with its QR code
 *    (the check address) when asked; the PDF is made again from what was kept, byte for byte.
 *  · Evidence for a micro-credential's criteria: the gradebook entries tagged with an outcome (their mean against the
 *    class's mastery threshold), the approved diagnoses of exams, and the courses completed with their final grade.
 *  · A wallet offer is OID4VCI 1.0's pre-authorized code with a transaction code; only their SHA-256 are kept.
 *  · A refusal by a rule is input.constraint with params.rule (words: `inst.cred.problem.<rule>`, i18n/inst-cred).
 *  · Behind the tenant's switch `credentials`; cred.public_verify (and the public endpoints) never read it, so whatever
 *    was issued stays checkable.
 */
import { NoemaError } from '../../../../kernel/errors.ts';
import { err, ok, type Result } from '../../../../kernel/result.ts';
import { sha256Hex } from '../../../../kernel/bytes.ts';
import { catalogEvent, type CloudEvent } from '../../../../contracts/events/cloudevents.ts';
import {
  CERTIFICATE_WORDS,
  CRED_LIMITS as CL,
  WALLET_CONFIGURATIONS,
  PRE_AUTHORIZED_GRANT,
  type Achievement,
  type Award,
  type AwardMode,
  type CertificateWord,
  type Credential,
  type CredentialFormat,
  type CredentialLanguage,
  type CredRefusal,
  type Criterion,
  type CriterionResult,
  type MicroCredential,
  type MicroSource,
  type PublicFacts,
  type RevokeReason,
  type WalletConfiguration,
  type WalletOffer,
} from '../../../../contracts/credentials.ts';
import { SIGNING_PREFIX } from '../../../../contracts/graduation.ts';
import type { ScaleDef } from '../../../../contracts/gradebook.ts';
import { holds, type Tenant } from '../../../../contracts/tenancy.ts';
import { defaultOrgSettings } from '../../../../contracts/org.ts';
import type { DocumentPrinter } from '../../../../ports/printer.ts';
import type { Signer } from '../../../../ports/signer.ts';
import type { TenancyTx, TenancyUnitOfWork } from '../../../../ports/tenancy.ts';
import type { VcCrypto } from '../../../../ports/vc.ts';
import { audited, check, personFacts, unitFacts } from '../../../identity/application/access.ts';
import { authorize } from '../../../identity/domain/authorize.ts';
import { featureOn, switchedOff } from '../../../org/application/features.ts';
import { localDay } from '../../../org/domain/calendar.ts';
import type { CallContext, OperationBus } from '../../../platform/application/operation-bus.ts';
import { readProgrammeProgress } from '../../../enrolment/application/programmes.ts';
import { tell } from '../../../communication/application/notify.ts';
import { finalGrade, outcomeProgress } from '../../../gradebook/domain/book.ts';
import { BUILTIN_SCALES, toLabel } from '../../../gradebook/domain/scales.ts';
import { threshold } from '../../domain/rules/evaluate.ts';
import { edcMapping, initials, issuerUrl, openBadge, sameName, statusListUrl, urnUuid, type Json } from '../../domain/vc/credential.ts';
import { certificateDocument, credentialIdInPdf } from '../../domain/vc/certificate.ts';
import { verdict, weigh, type LearnerFacts, type OutcomeFacts } from '../../domain/vc/criteria.ts';
import { base64url, utf8 } from '../../domain/vc/encoding.ts';
import type { Words } from '../rules/rules.ts';
import { jwtHolds, locate, proofHolds, secure, signingKid } from './issue.ts';

export interface CredentialDeps {
  readonly transact: TenancyUnitOfWork;
  readonly now: () => number;
  readonly newId: () => string;
  readonly random: (n: number) => Uint8Array;
  /** signs credentials; null: none configured (issuing answers dependency.unavailable) */
  readonly signer: Signer | null;
  readonly printer: DocumentPrinter;
  readonly vc: VcCrypto;
  /** reviewed words by locale (i18n/inst-cred/<locale>.arb) */
  readonly words: Words;
  /** this server's public address (the issuer ids, status lists and wallet endpoints live under it) */
  readonly apiBase: string;
  /** where a certificate is checked: this, then its code */
  readonly checkBase: string;
}

/** a caller who is nobody (the public check): only the database's own functions answer them */
const NOBODY = 'anonymous';
const MANAGERS = ['owner', 'admin'] as const;
const iso = (t: number): string => new Date(t).toISOString();
const day = (t: number): string => new Date(t).toISOString().slice(0, 10);
const notFound = (entity: string, id?: string): NoemaError =>
  new NoemaError('state.not_found', `no ${entity}${id ? ` ${id}` : ''}`, { params: { entity, ...(id ? { id } : {}) } });
const stale = (entity: string): NoemaError =>
  new NoemaError('state.stale_revision', `the ${entity} moved on: read it again`, { params: { entity } });
const forbidden = (action: string, reason = 'not_allowed'): NoemaError =>
  new NoemaError('auth.forbidden', `${action} refused (${reason})`, { params: { action, reason } });
const credRule = (rule: CredRefusal, message: string, params: Record<string, unknown> = {}): NoemaError =>
  new NoemaError('input.constraint', message, { params: { rule, ...params } });
const noSigner = (): NoemaError =>
  new NoemaError('dependency.unavailable', 'no key signs credentials on this server', {
    params: { rule: 'no_signing_key', dependency: 'signing_keys' },
  });
const toBase64 = (b: Uint8Array): string => Buffer.from(b).toString('base64');

interface IssueInput {
  readonly tenantId: string;
  readonly personIds: readonly string[];
  readonly courseId?: string;
  readonly programmeId?: string;
  readonly microId?: string;
  readonly name?: string;
  readonly description?: string;
  readonly criteria?: string;
  readonly ects?: number;
  readonly eqfLevel?: number;
  readonly language: CredentialLanguage;
  readonly validUntil?: string;
  readonly formats?: readonly CredentialFormat[];
  readonly edc?: boolean;
}

export function handleCredentialOperations(bus: OperationBus, d: CredentialDeps): void {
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
    rule: CredRefusal,
    message: string,
    params: Record<string, unknown> = {},
  ): Promise<Result<never>> => {
    await denied(tx, ctx, tenantId, op, target, rule);
    return err(credRule(rule, message, params));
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
  const randomId = (prefix: string, bytes = 16): string => `${prefix}${base64url(d.random(bytes))}`;
  /** the wallet's transaction code: each digit uniform (a byte of 250 or more is drawn again; phase-5 review S1-24) */
  const txDigits = (): string => {
    let out = '';
    while (out.length < CL.txCodeLength)
      for (const b of d.random(CL.txCodeLength)) if (b < 250 && out.length < CL.txCodeLength) out += String(b % 10);
    return out;
  };

  /** the gate: a member (else not found), the switch `credentials` on, a writer not being erased */
  const gate = async (tx: TenancyTx, ctx: CallContext, op: string, tenantId: string, write = false): Promise<Result<Tenant>> => {
    const member = await check(tx, ctx.principal.id, 'tenant.read', { tenantId }, { now: d.now() }, 'tenant', ctx.correlationId);
    if (!member.ok) return member;
    if (!(await featureOn(tx, tenantId, 'credentials'))) {
      await denied(tx, ctx, tenantId, op, null, 'switched_off');
      return err(switchedOff(op));
    }
    if (write && !(await tx.classroom.writable(tenantId)))
      return err(
        new NoemaError('input.constraint', 'Your data in this institution is being erased: nothing is written in your name now.', {
          params: { rule: 'erasing' },
        }),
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
  /** the holder themselves, their guardian (to read), or the office */
  const mayRead = async (tx: TenancyTx, ctx: CallContext, tenantId: string, personId: string, unitId: string | null): Promise<boolean> =>
    personId === ctx.principal.id ||
    (await office(tx, ctx.principal.id, tenantId, unitId)) ||
    (await isManager(tx, tenantId)) ||
    (await tx.access.relations(tenantId)).some(
      r => r.subjectId === ctx.principal.id && r.relation === 'guardian_of' && r.objectId === personId,
    );
  const timeZone = async (tx: TenancyTx, tenant: Tenant): Promise<string> =>
    ((await tx.org.settings(tenant.id)) ?? defaultOrgSettings(tenant.id, tenant.country)).timeZone;
  const scalesOf = async (tx: TenancyTx, tenantId: string): Promise<Record<string, ScaleDef>> => {
    const own = await tx.gradebook.scales(tenantId);
    return Object.fromEntries([...BUILTIN_SCALES, ...own].map(s => [s.id, s.def]));
  };
  const wordsFor = (language: string): Record<CertificateWord, string> => {
    const w = d.words[language] ?? {};
    const en = d.words['en'] ?? {};
    return Object.fromEntries(
      CERTIFICATE_WORDS.map(k => [k, w[`inst.cred.certificate.${k}`] ?? en[`inst.cred.certificate.${k}`] ?? k]),
    ) as Record<CertificateWord, string>;
  };
  const issuerOf = (tenant: Tenant): { id: string; name: string } => ({ id: issuerUrl(d.apiBase, tenant.id), name: tenant.name });
  const checkUrl = (id: string): string => `${d.checkBase}${id}`;

  /* ── evidence ─────────────────────────────────────────────────────────────────────────────────────────────────── */

  /** what the criteria read about a learner, with the caller's rights */
  /**
   * What every learner's evidence shares, read once per unit of work: the scales and each class's gradebook (phase-5
   * review S1-10: a page of candidates read them once, not once per learner).
   */
  const shared = new WeakMap<
    TenancyTx,
    { scales?: Promise<Record<string, ScaleDef>>; books: Map<string, ReturnType<TenancyTx['gradebook']['book']>> }
  >();
  const sharedOf = (tx: TenancyTx) => {
    let m = shared.get(tx);
    if (!m) shared.set(tx, (m = { books: new Map() }));
    return m;
  };
  const scalesIn = (tx: TenancyTx, tenantId: string): Promise<Record<string, ScaleDef>> => {
    const m = sharedOf(tx);
    return (m.scales ??= scalesOf(tx, tenantId));
  };
  const bookIn = (tx: TenancyTx, tenantId: string, classId: string): ReturnType<TenancyTx['gradebook']['book']> => {
    const m = sharedOf(tx);
    let b = m.books.get(classId);
    if (!b) m.books.set(classId, (b = tx.gradebook.book(tenantId, classId)));
    return b;
  };
  const learnerFacts = async (tx: TenancyTx, tenantId: string, personId: string, criteria: readonly Criterion[]): Promise<LearnerFacts> => {
    const outcomeIds = new Set(criteria.flatMap(c => (c.kind === 'outcome' ? [c.outcomeId] : [])));
    const courseIds = new Set(criteria.flatMap(c => (c.kind === 'course' ? [c.courseId] : [])));
    const outcomes: Record<string, { gradebook: OutcomeFacts['gradebook'][number][]; exams: OutcomeFacts['exams'][number][] }> = {};
    for (const o of outcomeIds) outcomes[o] = { gradebook: [], exams: [] };
    const scales = await scalesIn(tx, tenantId);
    if (outcomeIds.size) {
      const entries = await tx.gradebook.entriesOf(tenantId, personId);
      const byClass = new Map<string, typeof entries>();
      for (const e of entries) byClass.set(e.classId, [...(byClass.get(e.classId) ?? []), e]);
      for (const [classId, es] of byClass) {
        const book = await bookIn(tx, tenantId, classId);
        if (!book) continue;
        for (const p of outcomeProgress(es, book.mastery))
          outcomes[p.outcome]?.gradebook.push({ classId, entries: p.entries, mean: Math.round(p.mean), mastery: book.mastery });
      }
      for (const dx of await tx.examDiagnosis.diagnosesOf(tenantId, personId))
        if (dx.status === 'approved') for (const o of dx.outcomes) outcomes[o.outcomeId]?.exams.push({ examId: dx.examId, state: o.state });
    }
    const courses: Record<string, LearnerFacts['courses'][string]> = {};
    if (courseIds.size) {
      const progress = await tx.programmes.progress(tenantId, personId);
      for (const id of courseIds) {
        const rec = progress.courses.filter(r => r.courseId === id && r.completed).pop();
        if (!rec) {
          courses[id] = { completed: false, score: null, grade: null, scale: null };
          continue;
        }
        const book = await bookIn(tx, tenantId, rec.classId);
        const score = book ? finalGrade(book.categories, await tx.gradebook.entries(rec.classId, personId)).final : null;
        const def = book ? scales[book.scale] : undefined;
        courses[id] = { completed: true, score, grade: def && score !== null ? toLabel(def, score) : null, scale: book?.scale ?? null };
      }
    }
    return { outcomes, courses };
  };
  /**
   * Whether the caller reads every grade a learner's evidence rests on (phase-5 review S1-11): the learner, their
   * guardian, a manager, or a teacher of each class the learner is or was enrolled in (running, and those of the courses
   * completed) — the gradebook's readers (ADR 045). Anyone else would read an empty gradebook and find criteria unmet that
   * are met, so they get `grades_unreadable` instead. Criteria of courses completed without a minimum grade read no grade.
   * The learners' classes are read once for all of `people` (review 2 S1-R2-11: not two reads per learner).
   */
  const gradeReaders = (tx: TenancyTx, ctx: CallContext, tenantId: string, people: readonly string[]) => {
    let manager: Promise<boolean> | undefined;
    let wards: Promise<Set<string>> | undefined;
    let teaches: Promise<ReadonlyMap<string, { teacher: boolean }>> | undefined;
    let classes: Promise<ReadonlyMap<string, readonly string[]>> | undefined;
    return async (personId: string, criteria: readonly Criterion[]): Promise<boolean> => {
      if (personId === ctx.principal.id) return true;
      if (!criteria.some(c => c.kind === 'outcome' || c.minGrade !== undefined)) return true;
      if (await (manager ??= isManager(tx, tenantId))) return true;
      wards ??= tx.access
        .relations(tenantId)
        .then(rs => new Set(rs.filter(r => r.subjectId === ctx.principal.id && r.relation === 'guardian_of').map(r => r.objectId)));
      if ((await wards).has(personId)) return true;
      teaches ??= tx.classroom.standings(tenantId);
      classes ??= tx.credentials.learnerClasses(tenantId, people.includes(personId) ? people : [...people, personId]);
      const st = await teaches;
      const mine = (await classes).get(personId) ?? [];
      return mine.every(c => st.get(c)?.teacher === true);
    };
  };
  const weighFor = async (
    tx: TenancyTx,
    tenantId: string,
    personId: string,
    criteria: readonly Criterion[],
  ): Promise<CriterionResult[]> => {
    const facts = await learnerFacts(tx, tenantId, personId, criteria);
    const scales = await scalesIn(tx, tenantId);
    return weigh(criteria, facts, c => {
      const def = c.scale ? scales[c.scale] : undefined;
      return def && c.minGrade !== undefined ? threshold(def, c.minGrade) : null;
    });
  };

  /** a definition's criteria checked: its outcomes and courses are the tenant's, its grades in their scales */
  const checkCriteria = async (
    tx: TenancyTx,
    tenantId: string,
    criteria: readonly Criterion[],
  ): Promise<{ rule: CredRefusal; message: string; params: Record<string, unknown> } | null> => {
    if (!criteria.length) return { rule: 'criteria_empty', message: 'Add at least one criterion.', params: {} };
    const outcomeIds = [...new Set(criteria.flatMap(c => (c.kind === 'outcome' ? [c.outcomeId] : [])))];
    if (criteria.some(c => (c.kind === 'outcome' ? !c.outcomeId || !c.min : !c.courseId)))
      return { rule: 'criteria_empty', message: 'A criterion names an outcome (with its level) or a course.', params: {} };
    const known = new Set((await tx.plans.outcomesById(tenantId, outcomeIds)).map(o => o.id));
    const gone = outcomeIds.find(o => !known.has(o));
    if (gone) return { rule: 'outcome_unknown', message: `The outcome ${gone} is not the institution's.`, params: { outcomeId: gone } };
    const courseIds = [...new Set(criteria.flatMap(c => (c.kind === 'course' ? [c.courseId] : [])))];
    const courses = new Set((await tx.programmes.courses(tenantId, courseIds)).map(c => c.id));
    const noCourse = courseIds.find(c => !courses.has(c));
    if (noCourse)
      return { rule: 'course_unknown', message: `The course ${noCourse} is not in the catalogue.`, params: { courseId: noCourse } };
    const scales = await scalesOf(tx, tenantId);
    for (const c of criteria)
      if (c.kind === 'course' && c.minGrade !== undefined) {
        const def = c.scale ? scales[c.scale] : undefined;
        if (!def || threshold(def, c.minGrade) === null)
          return {
            rule: 'grade_not_in_scale',
            message: `${c.minGrade} is not a grade of the scale ${c.scale ?? '?'}.`,
            params: { grade: c.minGrade, scale: c.scale ?? null },
          };
      }
    return null;
  };

  /** the outcomes a definition's criteria name, with their words */
  const outcomesOf = async (tx: TenancyTx, tenantId: string, criteria: readonly Criterion[]) => {
    const ids = [...new Set(criteria.flatMap(c => (c.kind === 'outcome' ? [c.outcomeId] : [])))];
    return ids.length ? await tx.plans.outcomesById(tenantId, ids) : [];
  };
  /** the achievement a micro-credential's credential states */
  const microAchievement = async (tx: TenancyTx, m: MicroCredential): Promise<Achievement> => {
    const outs = await outcomesOf(tx, m.tenantId, m.criteria);
    const courses = await tx.programmes.courses(
      m.tenantId,
      m.criteria.flatMap(c => (c.kind === 'course' ? [c.courseId] : [])),
    );
    const parts = m.criteria.map(c => {
      if (c.kind === 'outcome') {
        const o = outs.find(x => x.id === c.outcomeId);
        return `${o?.code ? `${o.code} ` : ''}${o?.text ?? c.outcomeId} (${c.min})`;
      }
      const co = courses.find(x => x.id === c.courseId);
      return `${co ? `${co.code} ${co.title}` : c.courseId}${c.minGrade ? ` (≥ ${c.minGrade})` : ''}`;
    });
    return {
      name: m.name,
      description: m.description,
      criteria: parts.join('; ').slice(0, CL.maxCriteriaText),
      type: 'MicroCredential',
      ects: m.ects,
      eqfLevel: m.eqfLevel,
      outcomes: outs.map(o => ({ id: o.id, code: o.code, text: o.text })),
      microId: m.id,
      courseId: null,
      programmeId: null,
    };
  };

  /* ── issuing ──────────────────────────────────────────────────────────────────────────────────────────────────── */

  interface Issuing {
    readonly tenant: Tenant;
    readonly personId: string;
    readonly holderName: string;
    readonly kind: Credential['kind'];
    readonly achievement: Achievement;
    readonly language: CredentialLanguage;
    readonly formats: readonly CredentialFormat[];
    readonly validUntil: number | null;
    readonly awardId: string | null;
    readonly kid: string;
  }
  /** one credential made, signed, kept and told to its holder (the PDF's bytes when it has one) */
  const issueOne = async (
    tx: TenancyTx,
    ctx: CallContext,
    s: Issuing,
    signer: Signer,
  ): Promise<{ c: Credential; pdf: Uint8Array | null; ev: CloudEvent }> => {
    const now = d.now();
    const tz = await timeZone(tx, s.tenant);
    const issuer = issuerOf(s.tenant);
    const id = randomId('cr_');
    // one place, held for this unit of work (phase-5 review S1-14)
    const place = await tx.credentials.takePlace(s.tenant.id);
    {
      const a = s.achievement;
      const facts = {
        id,
        issuer,
        holderId: null,
        holderName: s.holderName,
        achievement: a,
        achievementId: `${issuer.id}/achievements/${a.microId ?? a.courseId ?? a.programmeId ?? urnUuid(`${s.tenant.id}:${a.name}`).slice(9)}`,
        language: s.language,
        validFrom: now,
        validUntil: s.validUntil,
        status: { listUrl: statusListUrl(d.apiBase, s.tenant.id, place.list), index: place.index },
      };
      const { vc, jwt } = await secure(signer, s.tenant.id, issuer.id, s.kid, openBadge(facts), now);
      const edc = s.formats.includes('edc') ? edcMapping({ ...facts, issuedAt: now }) : null;
      const words = s.formats.includes('pdf') ? wordsFor(s.language) : null;
      const pdf = words
        ? await d.printer.print(
            certificateDocument({
              id,
              kind: s.kind,
              institution: s.tenant.name,
              holderName: s.holderName,
              achievement: a,
              language: s.language,
              issuedOn: localDay(now, tz),
              validUntil: s.validUntil !== null ? localDay(s.validUntil, tz) : null,
              words,
              kid: s.kid,
              signature: jwt.split('.')[2] ?? '',
              checkUrl: checkUrl(id),
              preview: false,
            }),
          )
        : null;
      const c: Credential = {
        id,
        tenantId: s.tenant.id,
        unitId: null,
        personId: s.personId,
        holderName: s.holderName,
        kind: s.kind,
        achievement: a,
        language: s.language,
        formats: s.formats,
        statusList: place.list,
        statusIndex: place.index,
        validFrom: now,
        validUntil: s.validUntil,
        vc,
        jwt,
        edc,
        words,
        pdfDigest: pdf ? sha256Hex(pdf) : null,
        kid: s.kid,
        awardId: s.awardId,
        issuedBy: ctx.principal.id,
        issuedAt: now,
        revoked: null,
      };
      await tx.credentials.issue(c);
      await tell(tx, {
        tenantId: s.tenant.id,
        kind: 'cred.issued',
        params: { credentialId: id },
        source: `credential:${id}`,
        by: ctx.principal.id,
        at: now,
        to: [s.personId],
        newId: d.newId,
      });
      const ev = event(ctx, 'CredentialIssued', id, s.tenant.id, {
        tenantId: s.tenant.id,
        credentialId: id,
        kind: s.kind,
        ...(a.microId ? { microId: a.microId } : {}),
      });
      return { c, pdf, ev };
    }
  };

  /** what a credential's view shows (with the PDF when asked and kept) */
  const credentialView = async (
    tx: TenancyTx,
    c: Credential,
    institution: string,
    o: { pdf?: boolean; full?: boolean } = {},
  ): Promise<Record<string, unknown>> => {
    const now = d.now();
    const status = c.revoked ? 'revoked' : c.validUntil !== null && c.validUntil <= now ? 'expired' : 'valid';
    const out: Record<string, unknown> = {
      id: c.id,
      tenantId: c.tenantId,
      institution,
      personId: c.personId,
      holderName: c.holderName,
      kind: c.kind,
      achievement: Object.fromEntries(Object.entries(c.achievement).filter(([, v]) => v !== null)),
      language: c.language,
      formats: c.formats,
      validFrom: iso(c.validFrom),
      ...(c.validUntil !== null ? { validUntil: iso(c.validUntil) } : {}),
      issuedAt: iso(c.issuedAt),
      issuedBy: c.issuedBy,
      status,
      ...(c.revoked ? { revoked: { at: iso(c.revoked.at), reason: c.revoked.reason, note: c.revoked.note } } : {}),
      checkUrl: checkUrl(c.id),
      kid: c.kid,
      ...(c.pdfDigest ? { pdfDigest: c.pdfDigest } : {}),
    };
    if (o.full) {
      out['vc'] = c.vc;
      out['jwt'] = c.jwt;
      if (c.edc) out['edc'] = c.edc;
      out['signatureValid'] = d.signer ? await proofHolds(d.signer, c.tenantId, issuerUrl(d.apiBase, c.tenantId), c.vc) : false;
    }
    if (o.pdf && c.words && c.formats.includes('pdf')) {
      const pdf = await d.printer.print(
        certificateDocument({
          id: c.id,
          kind: c.kind,
          institution,
          holderName: c.holderName,
          achievement: c.achievement,
          language: c.language,
          issuedOn: await dayIn(tx, c.tenantId, c.issuedAt),
          validUntil: c.validUntil !== null ? await dayIn(tx, c.tenantId, c.validUntil) : null,
          words: c.words,
          kid: c.kid,
          signature: c.jwt.split('.')[2] ?? '',
          checkUrl: checkUrl(c.id),
          preview: false,
        }),
      );
      out['pdf'] = toBase64(pdf);
      out['reproduced'] = sha256Hex(pdf) === c.pdfDigest;
    }
    return out;
  };
  /** the day in the institution's time (the PDF prints it so), read in the caller's unit of work */
  const dayIn = async (tx: TenancyTx, tenantId: string, at: number): Promise<string> => {
    const tenant = await tx.tenancy.getTenant(tenantId);
    if (tenant) return localDay(at, await timeZone(tx, tenant));
    // a holder who has left, or a stranger: the institution's time as its public facts give it (phase-5 review S1-06)
    const pub = await tx.credentials.issuer(tenantId);
    return localDay(at, pub?.timeZone ?? defaultOrgSettings(tenantId, pub?.country ?? '').timeZone);
  };

  const microView = (
    m: MicroCredential,
    outs: readonly { id: string; code: string | null; text: string; subject: string | null }[],
    counts?: { issued: number; held: number },
  ): Record<string, unknown> => ({
    id: m.id,
    tenantId: m.tenantId,
    ...(m.unitId ? { unitId: m.unitId } : {}),
    name: m.name,
    description: m.description,
    source: m.source,
    criteria: m.criteria,
    awardMode: m.awardMode,
    ...(m.ects !== null ? { ects: m.ects } : {}),
    ...(m.eqfLevel !== null ? { eqfLevel: m.eqfLevel } : {}),
    language: m.language,
    formats: m.formats,
    status: m.status,
    revision: m.revision,
    updatedAt: iso(m.updatedAt),
    outcomes: outs.map(o => ({
      id: o.id,
      text: o.text,
      ...(o.code ? { code: o.code } : {}),
      ...(o.subject ? { subject: o.subject } : {}),
    })),
    ...(counts ?? {}),
  });
  const awardView = (a: Award, name?: string | null): Record<string, unknown> => ({
    id: a.id,
    microId: a.microId,
    personId: a.personId,
    ...(name ? { name } : {}),
    state: a.state,
    by: a.by,
    results: a.results,
    ...(a.credentialId ? { credentialId: a.credentialId } : {}),
    note: a.note,
    createdAt: iso(a.createdAt),
    ...(a.decidedAt !== null ? { decidedAt: iso(a.decidedAt) } : {}),
    ...(a.decidedBy ? { decidedBy: a.decidedBy } : {}),
    revision: a.revision,
  });

  /* ── micro-credentials ────────────────────────────────────────────────────────────────────────────────────────── */

  bus.handle(
    'cred.define_micro',
    async (
      input: {
        tenantId: string;
        microId?: string;
        revision?: number;
        unitId?: string;
        name: string;
        description?: string;
        source: MicroSource;
        criteria: Criterion[];
        awardMode: AwardMode;
        ects?: number;
        eqfLevel?: number;
        language: CredentialLanguage;
        formats?: CredentialFormat[];
        status?: 'active' | 'retired';
      },
      ctx,
    ) =>
      d.transact(ctx.principal.id, async tx => {
        const op = 'cred.define_micro';
        const g = await gate(tx, ctx, op, input.tenantId, true);
        if (!g.ok) return g;
        const was = input.microId ? (await tx.credentials.micros(input.tenantId, { ids: [input.microId] }))[0] : undefined;
        if (input.microId && !was && (input.revision ?? 0) > 0) return err(notFound('micro-credential', input.microId));
        const unitId = input.unitId ?? was?.unitId ?? null;
        // the office of the unit it belongs to now, and of the unit it moves to (phase-5 review S1-15)
        if (
          !(await office(tx, ctx.principal.id, input.tenantId, unitId)) ||
          (was && was.unitId !== unitId && !(await office(tx, ctx.principal.id, input.tenantId, was.unitId)))
        )
          return notAllowed(tx, ctx, input.tenantId, op, input.microId ?? null);
        if (input.source.kind === 'roadmap' && !(input.source.roadmapId && input.source.subjects.length))
          return refuse(tx, ctx, input.tenantId, op, input.microId ?? null, 'roadmap_subjects', 'Pick the Roadmap and its subjects.');
        if (input.source.kind === 'course' && !input.source.courseId)
          return refuse(tx, ctx, input.tenantId, op, input.microId ?? null, 'course_unknown', 'Name the module the criteria come from.');
        const criteria = input.criteria.map(normCriterion);
        const bad = await checkCriteria(tx, input.tenantId, criteria);
        if (bad) return refuse(tx, ctx, input.tenantId, op, input.microId ?? null, bad.rule, bad.message, bad.params);
        if (
          input.source.kind === 'course' &&
          input.source.courseId &&
          !(await tx.programmes.courses(input.tenantId, [input.source.courseId])).length
        )
          return refuse(tx, ctx, input.tenantId, op, input.microId ?? null, 'course_unknown', 'That module is not in the catalogue.', {
            courseId: input.source.courseId,
          });
        const expected = was ? (input.revision ?? -1) : 0;
        if (was && expected !== was.revision) return err(stale('micro-credential'));
        const formats: CredentialFormat[] = [...new Set<CredentialFormat>(['ob3', ...(input.formats ?? ['ob3', 'pdf'])])];
        const m: MicroCredential = {
          id: was?.id ?? input.microId ?? randomId('mc_', 9),
          tenantId: input.tenantId,
          unitId,
          name: input.name.trim(),
          description: (input.description ?? '').trim(),
          source: normSource(input.source),
          criteria,
          awardMode: input.awardMode,
          ects: input.ects ?? null,
          eqfLevel: input.eqfLevel ?? null,
          language: input.language,
          formats,
          status: input.status ?? 'active',
          updatedBy: ctx.principal.id,
          updatedAt: d.now(),
          revision: (was?.revision ?? 0) + 1,
        };
        if (!(await tx.credentials.saveMicro(m, expected))) return err(stale('micro-credential'));
        const events = await emit(tx, [
          event(ctx, 'MicroCredentialDefined', m.id, m.tenantId, {
            tenantId: m.tenantId,
            microId: m.id,
            revision: m.revision,
          }),
        ]);
        await audited(tx, ctx, d.now(), m.tenantId, op, m.id);
        return ok({ data: microView(m, await outcomesOf(tx, m.tenantId, m.criteria)), events });
      }),
  );

  bus.handle(
    'cred.list_micro',
    async (
      input: {
        tenantId: string;
        microId?: string;
        status?: 'active' | 'retired';
        candidates?: boolean;
        personId?: string;
        suggest?: MicroSource;
        after?: string;
      },
      ctx,
    ) =>
      d.transact(ctx.principal.id, async tx => {
        const op = 'cred.list_micro';
        const g = await gate(tx, ctx, op, input.tenantId);
        if (!g.ok) return g;
        const micros = (await tx.credentials.micros(input.tenantId, input.microId ? { ids: [input.microId] } : {})).filter(
          m => !input.status || m.status === input.status,
        );
        if (input.microId && !micros.length) return err(notFound('micro-credential', input.microId));
        const one = input.microId ? micros[0] : undefined;
        const mayOffice = await office(tx, ctx.principal.id, input.tenantId, one?.unitId ?? null);
        // counted by the store, not loaded (phase-5 review S1-10)
        const counts = new Map<string, { issued: number; held: number }>();
        if (mayOffice && micros.length)
          for (const c of await tx.credentials.microCounts(
            input.tenantId,
            micros.map(m => m.id),
          ))
            counts.set(c.microId, { issued: c.issued, held: c.held });
        const out: Record<string, unknown> = {
          micros: await Promise.all(micros.map(async m => microView(m, await outcomesOf(tx, m.tenantId, m.criteria), counts.get(m.id)))),
        };
        if (one && (input.candidates || input.personId)) {
          const page = input.personId || !mayOffice ? null : await learnersPage(tx, input.tenantId, input.after);
          const people = input.personId ? [input.personId] : (page?.people ?? []);
          if (page?.next) out['next'] = page.next;
          if (input.candidates && !mayOffice) return notAllowed(tx, ctx, input.tenantId, op, one.id);
          if (input.personId && !(await mayRead(tx, ctx, input.tenantId, input.personId, one.unitId)))
            return notAllowed(tx, ctx, input.tenantId, op, input.personId);
          const awards = await tx.credentials.awards(input.tenantId, { microId: one.id });
          const names = new Map((await tx.tenancy.people(input.tenantId, people)).map(p => [p.personId, p.displayName]));
          const reads = gradeReaders(tx, ctx, input.tenantId, people);
          const rows = [];
          for (const p of people) {
            if (!(await reads(p, one.criteria))) {
              const award = awards.find(a => a.personId === p && a.state !== 'declined') ?? awards.find(a => a.personId === p);
              rows.push({
                personId: p,
                ...(names.get(p) ? { name: names.get(p) } : {}),
                met: false,
                nearly: false,
                metCount: 0,
                results: [],
                rule: 'grades_unreadable' as const,
                ...(award ? { award: awardView(award, names.get(p)) } : {}),
              });
              continue;
            }
            const results = await weighFor(tx, input.tenantId, p, one.criteria);
            const v = verdict(results);
            const award = awards.find(a => a.personId === p && a.state !== 'declined') ?? awards.find(a => a.personId === p);
            rows.push({
              personId: p,
              ...(names.get(p) ? { name: names.get(p) } : {}),
              met: v.met,
              nearly: v.nearly,
              metCount: v.metCount,
              results,
              ...(award ? { award: awardView(award, names.get(p)) } : {}),
            });
          }
          if (input.personId) out['evidence'] = rows[0];
          else {
            out['candidates'] = rows.sort(
              (a, b) => Number(b.met) - Number(a.met) || Number(b.nearly) - Number(a.nearly) || b.metCount - a.metCount,
            );
            out['awards'] = awards.filter(a => a.state === 'held').map(a => awardView(a, names.get(a.personId)));
          }
        }
        if (input.suggest) {
          const s = input.suggest;
          let criteria: Criterion[] = [];
          let outs: Awaited<ReturnType<typeof outcomesOf>> = [];
          if (s.kind === 'course' && s.courseId) {
            const course = (await tx.programmes.courses(input.tenantId, [s.courseId]))[0];
            if (!course) return err(notFound('course', s.courseId));
            outs = await tx.plans.outcomes(input.tenantId, { subject: course.code, limit: CL.maxCriteria - 1 });
            criteria = [
              { kind: 'course', courseId: course.id },
              ...outs.map(o => ({ kind: 'outcome' as const, outcomeId: o.id, min: 'mastered' as const })),
            ];
          } else if (s.kind === 'roadmap') {
            for (const subject of s.subjects)
              outs = [...outs, ...(await tx.plans.outcomes(input.tenantId, { subject, limit: CL.maxCriteria }))];
            outs = outs.slice(0, CL.maxCriteria);
            criteria = outs.map(o => ({ kind: 'outcome' as const, outcomeId: o.id, min: 'mastered' as const }));
          }
          out['suggestion'] = {
            criteria,
            outcomes: outs.map(o => ({
              id: o.id,
              text: o.text,
              ...(o.code ? { code: o.code } : {}),
              ...(o.subject ? { subject: o.subject } : {}),
            })),
          };
        }
        return ok({ data: out });
      }),
  );

  /** one page of the tenant's active learners after a cursor (`<joined at>~<person>`), and the cursor of the next */
  const learnersPage = async (
    tx: TenancyTx,
    tenantId: string,
    after: string | undefined,
  ): Promise<{ people: string[]; next: string | null }> => {
    const m = after ? /^(\d{1,16})~(.+)$/.exec(after) : null;
    const rows = await tx.tenancy.members(tenantId, {
      role: 'learner',
      limit: CL.pageSize,
      ...(m ? { after: { at: Number(m[1]), personId: m[2] ?? '' } } : {}),
    });
    const last = rows[rows.length - 1];
    return {
      people: rows.filter(x => x.status === 'active').map(x => x.personId),
      next: rows.length === CL.pageSize && last ? `${String(last.createdAt)}~${last.personId}` : null,
    };
  };
  /** the people the office may award: learners of the tenant, by name */
  const learnerNames = async (tx: TenancyTx, tenantId: string, ids: readonly string[]): Promise<Map<string, string>> =>
    new Map((await tx.tenancy.people(tenantId, ids)).map(p => [p.personId, p.displayName]));

  bus.handle(
    'cred.award_micro',
    async (
      input: {
        tenantId: string;
        microId: string;
        action: 'award' | 'sweep' | 'confirm' | 'decline';
        personIds?: string[];
        awardIds?: string[];
        note?: string;
        after?: string;
      },
      ctx,
    ) =>
      d.transact(ctx.principal.id, async tx => {
        const op = 'cred.award_micro';
        const g = await gate(tx, ctx, op, input.tenantId, true);
        if (!g.ok) return g;
        const tenant = g.value;
        const m = (await tx.credentials.micros(input.tenantId, { ids: [input.microId] }))[0];
        if (!m) return err(notFound('micro-credential', input.microId));
        if (!(await office(tx, ctx.principal.id, input.tenantId, m.unitId))) return notAllowed(tx, ctx, input.tenantId, op, m.id);
        if (m.status === 'retired' && input.action !== 'decline')
          return refuse(tx, ctx, input.tenantId, op, m.id, 'micro_retired', 'This micro-credential is retired.');
        const signer = d.signer;
        const kid = signer ? await signingKid(signer, tenant.id) : null;
        if (input.action !== 'decline' && (!signer || !kid)) return err(noSigner());
        const achievement = await microAchievement(tx, m);
        const now = d.now();
        const awardsOut: Award[] = [];
        const credentialsOut: Record<string, unknown>[] = [];
        const skipped: Record<string, unknown>[] = [];
        const events: CloudEvent[] = [];
        const awards = await tx.credentials.awards(input.tenantId, { microId: m.id });
        const open = (p: string): Award | undefined => awards.find(a => a.personId === p && a.state !== 'declined');
        const issueTo = async (p: string, name: string, awardId: string): Promise<Credential> => {
          if (!signer || !kid) throw new Error('no signer');
          const r = await issueOne(
            tx,
            ctx,
            {
              tenant,
              personId: p,
              holderName: name,
              kind: 'micro',
              achievement,
              language: m.language,
              formats: m.formats,
              validUntil: null,
              awardId,
              kid,
            },
            signer,
          );
          events.push(r.ev);
          credentialsOut.push(await credentialView(tx, r.c, tenant.name));
          return r.c;
        };
        const changed = (a: Award): void => {
          awardsOut.push(a);
          events.push(
            event(ctx, 'MicroCredentialAwarded', a.id, a.tenantId, {
              tenantId: a.tenantId,
              microId: a.microId,
              awardId: a.id,
              state: a.state,
              by: a.by,
            }),
          );
        };

        let next: string | null = null;
        if (input.action === 'award' || input.action === 'sweep') {
          // a sweep: the learners named (the worker, for those an event names), else one page of the tenant's learners
          // after `after`, then `next` (phase-5 review S1-05, S1-10)
          const page = input.action === 'sweep' && !input.personIds ? await learnersPage(tx, input.tenantId, input.after) : null;
          next = page?.next ?? null;
          const people = page ? page.people : [...new Set(input.personIds ?? [])];
          if (input.action === 'award' && !people.length)
            return refuse(tx, ctx, input.tenantId, op, m.id, 'not_a_learner', 'Name the learners.');
          if (input.action === 'sweep' && m.awardMode === 'manual')
            return ok({ data: { awards: [], credentials: [], skipped: [] }, noop: true });
          const names = await learnerNames(tx, input.tenantId, people);
          const reads = gradeReaders(tx, ctx, input.tenantId, people);
          for (const p of people) {
            const name = names.get(p);
            if (!name) {
              skipped.push({ personId: p, rule: 'not_a_learner' });
              continue;
            }
            if (open(p)) {
              if (input.action === 'award') skipped.push({ personId: p, rule: 'already_awarded' });
              continue;
            }
            if (!(await reads(p, m.criteria))) {
              skipped.push({ personId: p, rule: 'grades_unreadable' });
              continue;
            }
            const results = await weighFor(tx, input.tenantId, p, m.criteria);
            if (!verdict(results).met) {
              if (input.action === 'award') skipped.push({ personId: p, rule: 'criteria_not_met', results });
              continue;
            }
            const hold = input.action === 'sweep' && m.awardMode === 'review';
            const awardId = randomId('aw_', 9);
            let a: Award = {
              id: awardId,
              tenantId: m.tenantId,
              microId: m.id,
              unitId: m.unitId,
              personId: p,
              state: hold ? 'held' : 'issued',
              by: input.action === 'sweep' ? 'auto' : 'person',
              results,
              credentialId: null,
              note: (input.note ?? '').slice(0, CL.maxNote),
              createdBy: ctx.principal.id,
              createdAt: now,
              decidedBy: hold ? null : ctx.principal.id,
              decidedAt: hold ? null : now,
              revision: 1,
            };
            // the award is claimed first (one open award per learner and micro-credential, the database's arbiter), then
            // its credential issued: a lost race issues nothing (phase-5 review S1-07)
            if (!(await tx.credentials.saveAward(a, 0))) {
              skipped.push({ personId: p, rule: 'already_awarded' });
              continue;
            }
            if (!hold) {
              const issued: Award = { ...a, credentialId: (await issueTo(p, name, awardId)).id, revision: 2 };
              if (!(await tx.credentials.saveAward(issued, 1))) throw new Error('an award claimed in this unit of work moved');
              a = issued;
            }
            changed(a);
          }
        } else {
          const ids = [...new Set(input.awardIds ?? [])];
          if (!ids.length) return refuse(tx, ctx, input.tenantId, op, m.id, 'award_decided', 'Name the awards to decide.');
          const names = await learnerNames(
            tx,
            input.tenantId,
            awards.map(a => a.personId),
          );
          for (const id of ids) {
            const a = awards.find(x => x.id === id);
            if (!a) {
              skipped.push({ awardId: id, rule: 'award_decided' });
              continue;
            }
            if (a.state !== 'held') {
              skipped.push({ awardId: id, personId: a.personId, rule: 'award_decided' });
              continue;
            }
            let next: Award = {
              ...a,
              state: input.action === 'confirm' ? 'issued' : 'declined',
              note: (input.note ?? a.note).slice(0, CL.maxNote),
              decidedBy: ctx.principal.id,
              decidedAt: now,
              revision: a.revision + 1,
            };
            // decided first (the revision read): another officer's decision in between is a skip, and nothing is issued
            // (phase-5 review S1-07)
            if (!(await tx.credentials.saveAward(next, a.revision))) {
              skipped.push({ awardId: id, personId: a.personId, rule: 'award_decided' });
              continue;
            }
            if (input.action === 'confirm') {
              const issued: Award = {
                ...next,
                credentialId: (await issueTo(a.personId, names.get(a.personId) ?? a.personId, a.id)).id,
                revision: next.revision + 1,
              };
              if (!(await tx.credentials.saveAward(issued, next.revision))) throw new Error('an award decided in this unit of work moved');
              next = issued;
            }
            changed(next);
          }
        }
        if (!events.length) return ok({ data: { awards: [], credentials: [], skipped, ...(next ? { next } : {}) }, noop: true });
        const ids = await emit(tx, events);
        await audited(tx, ctx, now, m.tenantId, op, m.id);
        const names = await learnerNames(
          tx,
          input.tenantId,
          awardsOut.map(a => a.personId),
        );
        return ok({
          data: {
            awards: awardsOut.map(a => awardView(a, names.get(a.personId))),
            credentials: credentialsOut,
            skipped,
            ...(next ? { next } : {}),
          },
          events: ids,
        });
      }),
  );

  /* ── certificates and credentials ─────────────────────────────────────────────────────────────────────────────── */

  /** what a certificate is for, and whether each learner qualifies (the reasons of those who do not) */
  const resolve = async (
    tx: TenancyTx,
    ctx: CallContext,
    op: string,
    input: Omit<IssueInput, 'personIds'>,
    people: readonly string[],
    met: ReadonlyMap<string, boolean | 'unreadable'>,
  ): Promise<
    Result<{
      achievement: Achievement;
      kind: Credential['kind'];
      unitId: string | null;
      fails: Map<string, { rule: CredRefusal; results?: CriterionResult[] }>;
    }>
  > => {
    const t = input.tenantId;
    const fails = new Map<string, { rule: CredRefusal; results?: CriterionResult[] }>();
    const extra = {
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...(input.criteria !== undefined ? { criteria: input.criteria } : {}),
    };
    if (input.microId) {
      const m = (await tx.credentials.micros(t, { ids: [input.microId] }))[0];
      if (!m) return refuse(tx, ctx, t, op, input.microId, 'micro_unknown', 'There is no such micro-credential.');
      if (m.status === 'retired') return refuse(tx, ctx, t, op, m.id, 'micro_retired', 'This micro-credential is retired.');
      const reads = gradeReaders(tx, ctx, t, people);
      for (const p of people) {
        if (!(await reads(p, m.criteria))) {
          fails.set(p, { rule: 'grades_unreadable' });
          continue;
        }
        const results = await weighFor(tx, t, p, m.criteria);
        if (!verdict(results).met) fails.set(p, { rule: 'criteria_not_met', results });
      }
      return ok({ achievement: { ...(await microAchievement(tx, m)), ...extra }, kind: 'micro', unitId: m.unitId, fails });
    }
    if (input.courseId) {
      const c = (await tx.programmes.courses(t, [input.courseId]))[0];
      if (!c)
        return refuse(tx, ctx, t, op, input.courseId, 'course_unknown', 'That course is not in the catalogue.', {
          courseId: input.courseId,
        });
      for (const p of people) {
        const { progress } = await readProgrammeProgress(tx, t, p);
        if (!progress.completed.includes(c.id)) fails.set(p, { rule: 'criteria_not_met' });
      }
      return ok({
        achievement: {
          name: input.name ?? `${c.code} ${c.title}`,
          description: input.description ?? c.title,
          criteria: input.criteria ?? `${c.code} ${c.title}`,
          type: 'Course',
          ects: input.ects ?? c.ects,
          eqfLevel: input.eqfLevel ?? null,
          outcomes: [],
          microId: null,
          courseId: c.id,
          programmeId: null,
        },
        kind: 'certificate',
        unitId: c.unitId,
        fails,
      });
    }
    if (input.programmeId) {
      const pg = (await tx.programmes.programmes(t, [input.programmeId]))[0];
      if (!pg)
        return refuse(tx, ctx, t, op, input.programmeId, 'programme_unknown', 'There is no such programme.', {
          programmeId: input.programmeId,
        });
      for (const p of people) {
        const v = met.get(p);
        if (v === 'unreadable') fails.set(p, { rule: 'grades_unreadable' });
        else if (!v) fails.set(p, { rule: 'criteria_not_met' });
      }
      return ok({
        achievement: {
          name: input.name ?? pg.name,
          description: input.description ?? pg.name,
          criteria: input.criteria ?? pg.name,
          type: 'Degree',
          ects: input.ects ?? pg.ects,
          eqfLevel: input.eqfLevel ?? null,
          outcomes: [],
          microId: null,
          courseId: null,
          programmeId: pg.id,
        },
        kind: 'certificate',
        unitId: pg.unitId,
        fails,
      });
    }
    if (!input.name || !input.criteria?.trim())
      return refuse(
        tx,
        ctx,
        t,
        op,
        null,
        'achievement_needed',
        'Say what the certificate is for: a course, a programme or a name and its criteria.',
      );
    return ok({
      achievement: {
        name: input.name.trim(),
        description: (input.description ?? '').trim(),
        criteria: input.criteria.trim(),
        type: 'Certificate',
        ects: input.ects ?? null,
        eqfLevel: input.eqfLevel ?? null,
        outcomes: [],
        microId: null,
        courseId: null,
        programmeId: null,
      },
      kind: 'certificate',
      unitId: null,
      fails,
    });
  };
  /** a programme's degree audit for each learner (cred.check_progress, as the caller) */
  const auditsMet = async (
    ctx: CallContext,
    tenantId: string,
    programmeId: string | undefined,
    people: readonly string[],
  ): Promise<Map<string, boolean | 'unreadable'>> => {
    const out = new Map<string, boolean | 'unreadable'>();
    if (!programmeId) return out;
    for (const p of people) {
      const r = await bus.call<{ audits: { programmeId: string; met: boolean }[] }>(
        'cred.check_progress',
        { tenantId, personId: p, programmeId },
        { principal: ctx.principal, ...(ctx.correlationId ? { correlationId: ctx.correlationId } : {}) },
      );
      // an audit the caller may not read (it reads the learner's grades): unreadable, not unmet (phase-5 review S1-11)
      out.set(
        p,
        r.ok
          ? r.value.data.audits.some(a => a.programmeId === programmeId && a.met)
          : r.error.code === 'auth.forbidden'
            ? 'unreadable'
            : false,
      );
    }
    return out;
  };

  const issueHandler = (op: 'cred.issue_certificate' | 'cred.issue_vc') => async (input: IssueInput, ctx: CallContext) => {
    const people = [...new Set(input.personIds)];
    const met = await auditsMet(ctx, input.tenantId, input.programmeId, people);
    return d.transact(ctx.principal.id, async tx => {
      const g = await gate(tx, ctx, op, input.tenantId, true);
      if (!g.ok) return g;
      const tenant = g.value;
      const r = await resolve(tx, ctx, op, input, people, met);
      if (!r.ok) return r;
      if (!(await office(tx, ctx.principal.id, tenant.id, r.value.unitId))) return notAllowed(tx, ctx, tenant.id, op, null);
      const signer = d.signer;
      const kid = signer ? await signingKid(signer, tenant.id) : null;
      if (!signer || !kid) return err(noSigner());
      const formats: CredentialFormat[] =
        op === 'cred.issue_certificate'
          ? [...new Set<CredentialFormat>(['pdf', 'ob3', ...(input.formats ?? [])])]
          : ['ob3', ...(input.edc ? (['edc'] as const) : [])];
      const validUntil = input.validUntil ? Date.parse(input.validUntil) : null;
      const names = await learnerNames(tx, tenant.id, people);
      const out: Record<string, unknown>[] = [];
      const skipped: Record<string, unknown>[] = [];
      const events: CloudEvent[] = [];
      for (const p of people) {
        const name = names.get(p);
        if (!name) {
          skipped.push({ personId: p, rule: 'not_a_learner' });
          continue;
        }
        const f = r.value.fails.get(p);
        if (f) {
          skipped.push({ personId: p, rule: f.rule, ...(f.results ? { results: f.results } : {}) });
          continue;
        }
        const one = await issueOne(
          tx,
          ctx,
          {
            tenant,
            personId: p,
            holderName: name,
            kind: r.value.kind,
            achievement: r.value.achievement,
            language: input.language,
            formats,
            validUntil,
            awardId: null,
            kid,
          },
          signer,
        );
        events.push(one.ev);
        const view = await credentialView(tx, one.c, tenant.name, { full: people.length === 1 });
        if (one.pdf && people.length === 1) view['pdf'] = toBase64(one.pdf);
        out.push(view);
      }
      if (!events.length) {
        const first = skipped[0] as { rule?: CredRefusal } | undefined;
        return refuse(tx, ctx, tenant.id, op, null, first?.rule ?? 'criteria_not_met', 'No learner qualifies.', { skipped });
      }
      const ids = await emit(tx, events);
      await audited(tx, ctx, d.now(), tenant.id, op, out.length === 1 ? String(out[0]?.['id']) : null);
      return ok({ data: { credentials: out, skipped }, events: ids });
    });
  };
  bus.handle('cred.issue_certificate', issueHandler('cred.issue_certificate'));
  bus.handle('cred.issue_vc', issueHandler('cred.issue_vc'));

  bus.handle(
    'cred.verify_certificate',
    async (
      input: {
        tenantId?: string;
        credentialId?: string;
        personId?: string;
        microId?: string;
        mine?: boolean;
        pdf?: boolean;
        draft?: Omit<IssueInput, 'personIds' | 'tenantId'> & { personId: string };
      },
      ctx,
    ) =>
      d.transact(ctx.principal.id, async tx => {
        const op = 'cred.verify_certificate';
        if (input.mine || !input.tenantId) {
          // a learner's credentials for life: every institution's, also those left and whatever its switch, read by
          // row-level security only; one of them in full, with its PDF (phase-5 review S1-06)
          const all = await tx.credentials.mine();
          if (input.credentialId) {
            const c = all.find(x => x.id === input.credentialId && (!input.tenantId || x.tenantId === input.tenantId));
            if (!c) return err(notFound('credential', input.credentialId));
            const name = (await tx.credentials.issuer(c.tenantId))?.name ?? '';
            return ok({ data: { credential: await credentialView(tx, c, name, { full: true, pdf: input.pdf ?? false }) } });
          }
          const names = new Map<string, string>();
          for (const c of all) if (!names.has(c.tenantId)) names.set(c.tenantId, (await tx.credentials.issuer(c.tenantId))?.name ?? '');
          return ok({ data: { credentials: await Promise.all(all.map(c => credentialView(tx, c, names.get(c.tenantId) ?? ''))) } });
        }
        const g = await gate(tx, ctx, op, input.tenantId);
        if (!g.ok) return g;
        const tenant = g.value;
        if (input.draft) {
          const dr = input.draft;
          const r = await resolve(tx, ctx, op, { ...dr, tenantId: tenant.id }, [dr.personId], new Map());
          if (!r.ok) return r;
          if (!(await office(tx, ctx.principal.id, tenant.id, r.value.unitId))) return notAllowed(tx, ctx, tenant.id, op, null);
          const name = (await learnerNames(tx, tenant.id, [dr.personId])).get(dr.personId);
          if (!name) return refuse(tx, ctx, tenant.id, op, dr.personId, 'not_a_learner', 'This person is not a learner here.');
          const tz = await timeZone(tx, tenant);
          const pdf = await d.printer.print(
            certificateDocument({
              id: 'cr_PREVIEW0000000000',
              kind: r.value.kind,
              institution: tenant.name,
              holderName: name,
              achievement: r.value.achievement,
              language: dr.language,
              issuedOn: localDay(d.now(), tz),
              validUntil: dr.validUntil ? localDay(Date.parse(dr.validUntil), tz) : null,
              words: wordsFor(dr.language),
              kid: '',
              signature: '',
              checkUrl: checkUrl(''),
              preview: true,
            }),
          );
          const fail = r.value.fails.get(dr.personId);
          return ok({
            data: {
              preview: {
                pdf: toBase64(pdf),
                holderName: name,
                achievement: Object.fromEntries(Object.entries(r.value.achievement).filter(([, v]) => v !== null)),
                ...(fail ? { rule: fail.rule } : {}),
              },
            },
          });
        }
        if (input.credentialId) {
          const c = (await tx.credentials.credentials(tenant.id, { ids: [input.credentialId] }))[0];
          if (!c) return err(notFound('credential', input.credentialId));
          return ok({ data: { credential: await credentialView(tx, c, tenant.name, { full: true, pdf: input.pdf ?? false }) } });
        }
        const personId = input.personId ?? (input.microId ? undefined : ctx.principal.id);
        if (personId && !(await mayRead(tx, ctx, tenant.id, personId, null))) return notAllowed(tx, ctx, tenant.id, op, personId);
        if (!personId && !(await office(tx, ctx.principal.id, tenant.id, null))) return notAllowed(tx, ctx, tenant.id, op, null);
        const list = await tx.credentials.credentials(tenant.id, {
          ...(personId ? { personId } : {}),
          ...(input.microId ? { microId: input.microId } : {}),
          limit: 1000,
        });
        return ok({ data: { credentials: await Promise.all(list.map(c => credentialView(tx, c, tenant.name))) } });
      }),
  );

  /* ── wallets ──────────────────────────────────────────────────────────────────────────────────────────────────── */

  bus.handle(
    'cred.offer_to_wallet',
    async (input: { tenantId: string; credentialId: string; configurations?: WalletConfiguration[]; txCode?: boolean }, ctx) =>
      d.transact(ctx.principal.id, async tx => {
        const op = 'cred.offer_to_wallet';
        // the holder offers their own for life: no membership and no switch asked, row-level security reads it (phase-5
        // review S1-06); anyone else is the office, through the gate
        const own = (await tx.credentials.credentials(input.tenantId, { ids: [input.credentialId] }))[0];
        const holder = own?.personId === ctx.principal.id;
        if (!holder) {
          const g = await gate(tx, ctx, op, input.tenantId, true);
          if (!g.ok) return g;
        }
        const c = own;
        if (!c) return err(notFound('credential', input.credentialId));
        if (!holder && !(await office(tx, ctx.principal.id, input.tenantId, c.unitId)))
          return notAllowed(tx, ctx, input.tenantId, op, c.id);
        const now = d.now();
        if (c.revoked) return refuse(tx, ctx, input.tenantId, op, c.id, 'revoked', 'This credential was revoked.');
        if (c.validUntil !== null && c.validUntil <= now)
          return refuse(tx, ctx, input.tenantId, op, c.id, 'expired', 'This credential has expired.');
        const code = base64url(d.random(32));
        const askTx = input.txCode !== false;
        const digits = askTx ? txDigits() : null;
        const configurations = [...new Set(input.configurations ?? [...WALLET_CONFIGURATIONS])];
        const o: WalletOffer = {
          id: randomId('of_'),
          tenantId: c.tenantId,
          credentialId: c.id,
          personId: c.personId,
          codeHash: sha256Hex(code),
          txCodeHash: digits ? sha256Hex(digits) : null,
          configurations,
          createdBy: ctx.principal.id,
          createdAt: now,
          expiresAt: now + CL.offerTtlMs,
          state: 'offered',
          tokenAt: null,
          issuedAt: null,
          holder: null,
          attempts: 0,
        };
        await tx.credentials.addOffer(o);
        const issuer = issuerUrl(d.apiBase, c.tenantId);
        const credentialOffer = {
          credential_issuer: issuer,
          credential_configuration_ids: configurations,
          grants: {
            [PRE_AUTHORIZED_GRANT]: {
              'pre-authorized_code': code,
              ...(digits ? { tx_code: { length: CL.txCodeLength, input_mode: 'numeric', description: wordsFor(c.language).code } } : {}),
            },
          },
        };
        const events = await emit(tx, [
          event(ctx, 'CredentialOfferedToWallet', o.id, o.tenantId, {
            tenantId: o.tenantId,
            credentialId: c.id,
            offerId: o.id,
          }),
        ]);
        await audited(tx, ctx, now, o.tenantId, op, c.id);
        return ok({
          data: {
            offerId: o.id,
            offerUri: `openid-credential-offer://?credential_offer_uri=${encodeURIComponent(`${issuer}/offers/${code}`)}`,
            credentialOffer,
            ...(digits ? { txCode: digits } : {}),
            expiresAt: iso(o.expiresAt),
          },
          events,
        });
      }),
  );

  bus.handle('cred.get_credential_offer', async (input: { tenantId: string; offerId?: string; credentialId?: string }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const op = 'cred.get_credential_offer';
      const offers = await tx.credentials.offers(input.tenantId, {
        ...(input.offerId ? { ids: [input.offerId] } : {}),
        ...(input.credentialId ? { credentialId: input.credentialId } : {}),
      });
      // the holder reads their own offers for life (phase-5 review S1-06); anyone else through the gate
      if (!offers.length || offers.some(o => o.personId !== ctx.principal.id)) {
        const g = await gate(tx, ctx, op, input.tenantId);
        if (!g.ok) return g;
      }
      if (input.offerId && !offers.length) return err(notFound('offer', input.offerId));
      const now = d.now();
      return ok({
        data: {
          offers: offers.map(o => ({
            offerId: o.id,
            credentialId: o.credentialId,
            state: o.state,
            configurations: o.configurations,
            createdAt: iso(o.createdAt),
            expiresAt: iso(o.expiresAt),
            expired: o.state === 'offered' && o.expiresAt <= now,
            ...(o.issuedAt !== null ? { issuedAt: iso(o.issuedAt) } : {}),
            ...(o.holder ? { holder: o.holder } : {}),
          })),
        },
      });
    }),
  );

  /* ── revocation ───────────────────────────────────────────────────────────────────────────────────────────────── */

  bus.handle('cred.revoke', async (input: { tenantId: string; credentialId: string; reason: RevokeReason; note?: string }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const op = 'cred.revoke';
      const g = await gate(tx, ctx, op, input.tenantId, true);
      if (!g.ok) return g;
      const c = (await tx.credentials.credentials(input.tenantId, { ids: [input.credentialId] }))[0];
      if (!c) return err(notFound('credential', input.credentialId));
      if (!(await office(tx, ctx.principal.id, input.tenantId, c.unitId))) return notAllowed(tx, ctx, input.tenantId, op, c.id);
      if (c.revoked) return refuse(tx, ctx, input.tenantId, op, c.id, 'already_revoked', 'It is already revoked.');
      const now = d.now();
      const r = { at: now, by: ctx.principal.id, reason: input.reason, note: (input.note ?? '').slice(0, CL.maxNote) };
      if (!(await tx.credentials.revoke(input.tenantId, c.id, r)))
        return refuse(tx, ctx, input.tenantId, op, c.id, 'already_revoked', 'It is already revoked.');
      await tell(tx, {
        tenantId: c.tenantId,
        kind: 'cred.revoked',
        params: { credentialId: c.id },
        source: `revoked:${c.id}`,
        by: ctx.principal.id,
        at: now,
        to: [c.personId],
        newId: d.newId,
      });
      const events = await emit(tx, [
        event(ctx, 'CredentialRevoked', c.id, c.tenantId, { tenantId: c.tenantId, credentialId: c.id, reason: input.reason }),
      ]);
      await audited(tx, ctx, now, c.tenantId, op, c.id);
      return ok({
        data: { credentialId: c.id, revokedAt: iso(now), reason: input.reason, visibleBy: iso(now + CL.revocationVisibleMs) },
        events,
      });
    }),
  );

  /* ── the public check ─────────────────────────────────────────────────────────────────────────────────────────── */

  bus.handle('cred.public_verify', async (input: { code?: string; credential?: string; pdf?: string; name?: string }) => {
    const now = d.now();
    const answer = (status: string, extra: Record<string, unknown> = {}) => ok({ data: { status, ...extra, checkedAt: iso(now) } });
    const unreadable = () =>
      err(new NoemaError('input.constraint', 'This file is not a credential we can read.', { params: { rule: 'file_unreadable' } }));
    // by its file: the PDF names its code; a credential (JSON or VC-JWT) names its issuer and status entry
    let code = input.code?.trim();
    let pdfDigest: string | null = null;
    let file: Json | null = null;
    if (input.pdf) {
      const bytes = Buffer.from(input.pdf, 'base64');
      if (bytes.length > CL.maxFileBytes) return unreadable();
      const id = credentialIdInPdf(new Uint8Array(bytes));
      if (!id) return unreadable();
      code = id;
      pdfDigest = sha256Hex(new Uint8Array(bytes));
    } else if (input.credential) {
      const text = input.credential.trim();
      if (text.startsWith('{')) {
        try {
          const v: unknown = JSON.parse(text);
          if (!v || typeof v !== 'object' || Array.isArray(v)) return unreadable();
          file = v as Json;
        } catch {
          return unreadable();
        }
      } else file = { jwt: text };
    }
    if (!code && !file)
      return err(new NoemaError('input.constraint', 'Give a code or a file.', { params: { rule: 'credential_unknown' } }));
    const signer = d.signer;
    return d.transact(NOBODY, async tx => {
      if (file) {
        const jwt = typeof file['jwt'] === 'string' ? file['jwt'] : null;
        const payload = jwt
          ? (() => {
              const parts = jwt.split('.');
              try {
                return JSON.parse(Buffer.from(parts[1] ?? '', 'base64url').toString('utf8')) as Json;
              } catch {
                return null;
              }
            })()
          : file;
        if (!payload) return unreadable();
        const where = locate(d.apiBase, payload);
        if (!where) return answer('not_found');
        const issuer = issuerUrl(d.apiBase, where.tenantId);
        const known = await tx.credentials.issuer(where.tenantId);
        if (!known) return answer('not_found');
        const genuine = signer
          ? jwt
            ? !!(await jwtHolds(signer, where.tenantId, issuer, jwt))
            : await proofHolds(signer, where.tenantId, issuer, payload)
          : false;
        const revoked =
          where.list !== null && where.index !== null
            ? ((await tx.credentials.revokedIndexes(where.tenantId, where.list)) ?? []).includes(where.index)
            : false;
        const until = typeof payload['validUntil'] === 'string' ? Date.parse(payload['validUntil']) : null;
        const subject = payload['credentialSubject'] as
          { identifier?: { identityHash?: string }[]; achievement?: { name?: string } } | undefined;
        const holder = subject?.identifier?.[0]?.identityHash ?? '';
        const status = !genuine ? 'invalid' : revoked ? 'revoked' : until !== null && until <= now ? 'expired' : 'valid';
        return answer(status, {
          kind: 'credential',
          issuer: known.name,
          ...(subject?.achievement?.name ? { title: subject.achievement.name } : {}),
          ...(holder ? { holderInitials: initials(holder) } : {}),
          ...(input.name && holder ? { nameMatches: sameName(holder, input.name) } : {}),
          ...(typeof payload['validFrom'] === 'string' ? { issuedOn: payload['validFrom'].slice(0, 10) } : {}),
          ...(until !== null ? { validUntil: day(until) } : {}),
          signatureValid: genuine,
        });
      }
      const f: PublicFacts | null = code ? await tx.credentials.publicFacts(code) : null;
      if (!f) return answer('not_found');
      let genuine = false;
      if (signer) {
        if (f.kind === 'credential' && f.vc) genuine = await proofHolds(signer, f.tenantId, issuerUrl(d.apiBase, f.tenantId), f.vc);
        if (f.kind === 'transcript' && f.transcript)
          genuine = await signer.verify(f.tenantId, utf8(`${SIGNING_PREFIX}${f.transcript.digest}`), {
            alg: 'EdDSA',
            kid: f.transcript.kid,
            value: f.transcript.value,
          });
      }
      const status =
        f.revokedAt !== null
          ? 'revoked'
          : !genuine
            ? 'invalid'
            : f.validUntil !== null && f.validUntil <= now
              ? 'expired'
              : pdfDigest !== null && pdfDigest !== f.pdfDigest
                ? 'invalid'
                : 'valid';
      return answer(status, {
        kind: f.kind,
        id: f.id,
        issuer: f.issuer,
        title: f.title,
        ...(f.holderName ? { holderInitials: initials(f.holderName) } : {}),
        ...(input.name && f.holderName ? { nameMatches: sameName(f.holderName, input.name) } : {}),
        issuedOn: await dayIn(tx, f.tenantId, f.issuedAt),
        ...(f.validUntil !== null ? { validUntil: await dayIn(tx, f.tenantId, f.validUntil) } : {}),
        ...(f.revokedAt !== null ? { revokedOn: await dayIn(tx, f.tenantId, f.revokedAt) } : {}),
        ...(f.revokeReason ? { revokeReason: f.revokeReason } : {}),
        ...(f.supersededBy ? { supersededBy: f.supersededBy } : {}),
        signatureValid: genuine,
        ...(pdfDigest !== null ? { matchesIssued: pdfDigest === f.pdfDigest } : {}),
      });
    });
  });
}

/** a criterion as kept: only the fields of its kind */
function normCriterion(c: Criterion): Criterion {
  if (c.kind === 'outcome') return { kind: 'outcome', outcomeId: c.outcomeId, min: c.min };
  return {
    kind: 'course',
    courseId: c.courseId,
    ...(c.minGrade !== undefined ? { minGrade: c.minGrade } : {}),
    ...(c.scale !== undefined ? { scale: c.scale } : {}),
  };
}
function normSource(s: MicroSource): MicroSource {
  if (s.kind === 'course') return { kind: 'course', courseId: s.courseId };
  if (s.kind === 'roadmap') return { kind: 'roadmap', roadmapId: s.roadmapId, subjects: [...s.subjects] };
  return { kind: 'outcomes' };
}
