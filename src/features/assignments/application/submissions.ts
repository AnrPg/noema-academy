/**
 * Submissions on the operation bus (plan A1-ASG, part 2, docs/adr/036): assign.start_submission, assign.upload_part,
 * assign.submit, assign.get_submission and assign.list_submissions, in the caller's unit of work.
 *
 *  · Only the learner works on their own submission, for a published assignment addressed to them in a class they are
 *    in; row-level security and the triggers of 014_submissions.sql hold the same rules.
 *  · A part's bytes never pass through the API: the learner gets a signed, resumable upload straight to the file store,
 *    and the hand-in checks that what arrived is no larger than what was announced, of the same type.
 *  · The hand-in happens once. Work done without a connection is handed in later from the device's outbox with the
 *    device's time, which counts when believable (src/features/assignments/domain/submission.ts); a hand-in sent again
 *    with the same key answers as the first time.
 *  · The late policy decides: late with a penalty, or refused once closed.
 *  · A teacher may ask for handed-in work again (assign.request_resubmission, docs/adr/038): what was handed in stays as
 *    an earlier version, and the learner works on the next one, with its own parts and the due time the teacher gave
 *    (none: never late).
 *  · Group work (docs/adr/039): a group hands in one submission; any member starts it, sends parts and hands it in, and
 *    every member reads it.
 * Every change and refusal is audited; events carry ids only.
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { err, ok } from '../../../kernel/result.ts';
import type { CloudEvent } from '../../../contracts/events/cloudevents.ts';
import type { Assignment, AssignmentVariant, Extension } from '../../../contracts/assignments.ts';
import {
  isMediaPart,
  MAX_PARTS,
  partPath,
  SUBMISSIONS_BUCKET,
  type ItemResult,
  type PartKind,
  type Submission,
  type SubmissionPart,
  type SubmissionVersion,
} from '../../../contracts/submissions.ts';
import { holds, MANAGERS } from '../../../contracts/tenancy.ts';
import type { FileStore } from '../../../ports/files.ts';
import type { TenancyTx, TenancyUnitOfWork } from '../../../ports/tenancy.ts';
import { audited } from '../../identity/application/access.ts';
import type { CallContext, OperationBus } from '../../platform/application/operation-bus.ts';
import { addressedTo, effectiveDue, effectiveItems, lateness, mayReadAssignments, phaseOf, type Lateness } from '../domain/assignment.ts';
import { countedTime, partProblem, resultsProblem, uploadMatches } from '../domain/submission.ts';
import { timeZoneOf } from './workload.ts';

export interface SubmissionDeps {
  readonly transact: TenancyUnitOfWork;
  readonly now: () => number;
  readonly newId: () => string;
  /** the store of the parts' files; null: parts cannot be sent (text and results still can) */
  readonly files: FileStore | null;
}

/** how long a link to read a part stays valid */
const DOWNLOAD_TTL_SEC = 600;

const iso = (t: number): string => new Date(t).toISOString();
const safeId = (prefix: string, raw: string): string => `${prefix}${raw.replace(/[^A-Za-z0-9_-]/g, '')}`;

const partView = (p: SubmissionPart, url: string | null): Record<string, unknown> => ({
  id: p.id,
  kind: p.kind,
  name: p.name,
  mime: p.mime,
  size: p.size,
  status: p.status,
  createdAt: iso(p.createdAt),
  ...(p.uploadedAt !== null ? { uploadedAt: iso(p.uploadedAt) } : {}),
  ...(url ? { url } : {}),
});

const versionView = (v: SubmissionVersion, parts: readonly Record<string, unknown>[]): Record<string, unknown> => ({
  version: v.version,
  text: v.text,
  results: v.results,
  parts,
  ...(v.receivedAt !== null ? { receivedAt: iso(v.receivedAt) } : {}),
  ...(v.submittedAt !== null ? { submittedAt: iso(v.submittedAt) } : {}),
  ...(v.timeSource !== null ? { timeSource: v.timeSource } : {}),
  offline: v.offline,
  late: v.late,
  penalty: v.penalty,
  reopenedAt: iso(v.reopenedAt),
  reason: v.reason,
});

/** the event of a hand-in: one for each version (version 1 keeps the id it always had) */
export const receivedId = (s: Pick<Submission, 'id' | 'version'>): string =>
  s.version === 1 ? `ev_received_${s.id}` : `ev_received_${s.id}_v${String(s.version)}`;

const submissionView = (s: Submission, parts: readonly Record<string, unknown>[]): Record<string, unknown> => ({
  id: s.id,
  tenantId: s.tenantId,
  classId: s.classId,
  assignmentId: s.assignmentId,
  learnerId: s.learnerId,
  status: s.status,
  startedAt: iso(s.startedAt),
  text: s.text,
  results: s.results,
  parts,
  ...(s.receivedAt !== null ? { receivedAt: iso(s.receivedAt) } : {}),
  ...(s.deviceAt !== null ? { deviceAt: iso(s.deviceAt) } : {}),
  ...(s.submittedAt !== null ? { submittedAt: iso(s.submittedAt) } : {}),
  ...(s.timeSource !== null ? { timeSource: s.timeSource } : {}),
  offline: s.offline,
  late: s.late,
  penalty: s.penalty,
  version: s.version,
  ...(s.dueAt !== null ? { dueAt: iso(s.dueAt) } : {}),
  ...(s.groupId !== null ? { groupId: s.groupId, members: s.members } : {}),
});

interface Ref {
  readonly tenantId: string;
  readonly assignmentId: string;
}

export function handleSubmissionOperations(bus: OperationBus, d: SubmissionDeps): void {
  const event = (ctx: CallContext, type: string, subject: string, tenant: string, data: unknown, id = d.newId()): CloudEvent => ({
    specversion: '1.0',
    id,
    source: '/noema/assign',
    type,
    subject,
    time: iso(d.now()),
    datacontenttype: 'application/json',
    tenantid: tenant,
    ...(ctx.correlationId ? { correlationid: ctx.correlationId } : {}),
    data,
  });
  const denied = (tx: TenancyTx, ctx: CallContext, now: number, tenantId: string, action: string, target: string | null, reason: string) =>
    tx.audit.append({ tenantId, action, target, outcome: 'denied', reasons: [reason], correlationId: ctx.correlationId ?? null }, now);
  const noTenant = (): NoemaError => new NoemaError('state.not_found', 'no tenant', { params: { entity: 'tenant' } });
  const noAssignment = (id: string): NoemaError =>
    new NoemaError('state.not_found', `no assignment ${id}`, { params: { entity: 'assignment' } });
  const noSubmission = (): NoemaError => new NoemaError('state.not_found', 'no submission', { params: { entity: 'submission' } });
  const forbidden = (action: string, reason: string): NoemaError =>
    new NoemaError('auth.forbidden', `${action} refused (${reason})`, { params: { action, reason } });
  const rule = (r: string, message: string): NoemaError => new NoemaError('input.constraint', message, { params: { rule: r } });

  const learnersOf = async (tx: TenancyTx, classId: string): Promise<string[]> =>
    (await tx.classroom.members(classId)).filter(e => e.role === 'learner' && e.until === null).map(e => e.personId);

  /** every learner's own due time and items of an assignment, its variants and extensions read once */
  const dues = async (tx: TenancyTx, a: Assignment) => {
    const [vs, xs, tz] = await Promise.all([tx.assign.variants(a.id), tx.assign.extensions(a.id), timeZoneOf(tx, a.tenantId)]);
    return (learner: string) => {
      const v: AssignmentVariant | null = vs.find(y => y.learnerId === learner) ?? null;
      const x: Extension | null = xs.find(y => y.learnerId === learner) ?? null;
      return { due: effectiveDue(a, v, x, tz), items: effectiveItems(a, v), extension: x?.dueAt ?? null, excused: v?.excused === true };
    };
  };
  /** the learner's own: v, x, due time and items of an assignment published to them in a class they are in */
  const mine = async (tx: TenancyTx, a: Assignment, learner: string) => (await dues(tx, a))(learner);
  /**
   * The due time of a version: version 1 the assignment's (with the variant's days and an extension); a later one its
   * own, or an extension granted later still (S2-21: an extension always counts); none: never late.
   */
  const versionDue = (due: number, s: Submission | null, extension: number | null): number | null =>
    s && s.version > 1 ? (s.dueAt === null ? null : Math.max(s.dueAt, extension ?? -Infinity)) : due;
  /** whether a version takes work at `at` by its due time (none: always) */
  const lateOf = (a: Assignment, me: { due: number; extension: number | null }, s: Submission | null, at: number): Lateness => {
    const due = versionDue(me.due, s, me.extension);
    return due === null ? { late: false, days: 0, accepted: true, penalty: 0 } : lateness(a.latePolicy, due, at);
  };

  /**
   * The learner working on their own submission: a member of an active, switched-on tenant, the assignment published
   * to them in a class they are in, their data not being erased. Anything else reads as no such assignment.
   */
  const asLearner = async (tx: TenancyTx, ctx: CallContext, now: number, action: string, input: Ref) => {
    const person = ctx.principal.id;
    const writable = await tx.classroom.writable(input.tenantId);
    const [tenant, m] = await Promise.all([tx.tenancy.getTenant(input.tenantId), tx.tenancy.myMembership(input.tenantId)]);
    const no = mayReadAssignments(person, tenant, m);
    if (no === 'not_member' || !tenant) return { error: noTenant() } as const;
    if (no || tenant.status !== 'active' || !tenant.enabled) {
      await denied(tx, ctx, now, input.tenantId, action, input.assignmentId, 'tenant_suspended');
      return { error: forbidden(action, 'tenant_suspended') } as const;
    }
    const a = await tx.assign.get(input.assignmentId);
    const visible =
      !!a &&
      a.tenantId === input.tenantId &&
      a.status === 'published' &&
      addressedTo(a, person) &&
      (await learnersOf(tx, a.classId)).includes(person);
    if (!a || !visible) {
      await denied(tx, ctx, now, input.tenantId, action, input.assignmentId, 'not_found');
      return { error: noAssignment(input.assignmentId) } as const;
    }
    if (!writable) {
      await denied(tx, ctx, now, input.tenantId, action, a.id, 'erasing');
      return { error: rule('erasing', 'your data in this tenant is being erased') } as const;
    }
    return { assignment: a, ...(await mine(tx, a, person)) } as const;
  };

  /** the learner's submission, started now if it was not (an offline hand-in may be the first the server hears of it) */
  const started = async (tx: TenancyTx, ctx: CallContext, a: Assignment, now: number) => {
    const person = ctx.principal.id;
    const was = await tx.submit.of(a.id, person);
    if (was) return { submission: was, event: null } as const;
    // in a group of the assignment, the group's one submission (docs/adr/039)
    const group = (await tx.assign.groups(a.id)).find(g => g.members.includes(person)) ?? null;
    const s: Submission = {
      id: safeId('sb_', d.newId()),
      tenantId: a.tenantId,
      classId: a.classId,
      assignmentId: a.id,
      learnerId: person,
      status: 'started',
      startedAt: now,
      clientKey: null,
      text: '',
      results: [],
      receivedAt: null,
      deviceAt: null,
      submittedAt: null,
      timeSource: null,
      offline: false,
      late: false,
      penalty: 0,
      version: 1,
      dueAt: null,
      groupId: group?.id ?? null,
      members: group ? [...group.members] : null,
    };
    if (!(await tx.submit.start(s))) {
      const now2 = await tx.submit.of(a.id, person);
      if (now2) return { submission: now2, event: null } as const;
      throw new Error('submission not started');
    }
    await audited(tx, ctx, now, a.tenantId, 'assign.start_submission', s.id, [a.id]);
    const e = event(
      ctx,
      'noema.assign.SubmissionStarted.v1',
      s.id,
      a.tenantId,
      { submissionId: s.id, assignmentId: a.id, tenantId: a.tenantId },
      `ev_started_${s.id}`,
    );
    await tx.outbox.append([e]);
    return { submission: s, event: e } as const;
  };

  /** the parts of a version as the person sees them: links to read the uploaded ones */
  const partsOf = async (tx: TenancyTx, s: Submission, links: boolean, version = s.version) => {
    const parts = (await tx.submit.parts(s.id)).filter(p => p.version === version);
    return Promise.all(
      parts.map(async p =>
        partView(
          p,
          links && d.files && p.status === 'uploaded' ? await d.files.signDownload(SUBMISSIONS_BUCKET, p.path, DOWNLOAD_TTL_SEC) : null,
        ),
      ),
    );
  };

  bus.handle('assign.start_submission', async (input: Ref, ctx) => {
    const now = d.now();
    return d.transact(ctx.principal.id, async tx => {
      const me = await asLearner(tx, ctx, now, 'assign.start_submission', input);
      if ('error' in me) return err(me.error);
      const a = me.assignment;
      const was = await tx.submit.of(a.id, ctx.principal.id);
      if (was)
        return ok({
          data: { ...submissionView(was, await partsOf(tx, was, false)), already: true },
          events: [`ev_started_${was.id}`],
        });
      if (phaseOf(a, me.due, now) === 'closed') {
        await denied(tx, ctx, now, a.tenantId, 'assign.start_submission', a.id, 'closed');
        return err(rule('closed', 'the assignment no longer takes work'));
      }
      const s = await started(tx, ctx, a, now);
      return ok({ data: { ...submissionView(s.submission, []), already: false }, events: [`ev_started_${s.submission.id}`] });
    });
  });

  bus.handle('assign.upload_part', async (input: Ref & { kind: PartKind; name: string; mime: string; size: number }, ctx) => {
    const now = d.now();
    return d.transact(ctx.principal.id, async tx => {
      const me = await asLearner(tx, ctx, now, 'assign.upload_part', input);
      if ('error' in me) return err(me.error);
      const a = me.assignment;
      if (!d.files) return err(rule('files_unavailable', 'files cannot be sent here: hand in text and results only'));
      const problem = partProblem(input.kind, input.mime, input.size);
      if (problem)
        return err(rule(problem, problem === 'part_type' ? `a ${input.kind} cannot be of type ${input.mime}` : 'a part is at most 250 MB'));
      // photos, audio and video of the learner need their consent to `media` (a guardian's, for a minor: DPIA §6 A1-ASG)
      if (isMediaPart(input.kind, input.mime) && !(await tx.consent.allows(a.tenantId, ctx.principal.id, 'media'))) {
        await denied(tx, ctx, now, a.tenantId, 'assign.upload_part', a.id, 'no_consent');
        return err(rule('no_consent', 'photos, audio and video need your consent to media first (iam.record_consent)'));
      }
      const was = await tx.submit.of(a.id, ctx.principal.id);
      if (was && was.version > 1 ? !lateOf(a, me, was, now).accepted : phaseOf(a, me.due, now) === 'closed') {
        await denied(tx, ctx, now, a.tenantId, 'assign.upload_part', a.id, 'closed');
        return err(rule('closed', 'the assignment no longer takes work'));
      }
      const s = await started(tx, ctx, a, now);
      if (s.submission.status !== 'started') return err(rule('handed_in', 'the work was handed in already'));
      const parts = (await tx.submit.parts(s.submission.id)).filter(p => p.version === s.submission.version);
      if (parts.length >= MAX_PARTS) return err(rule('too_many_parts', `a submission has at most ${String(MAX_PARTS)} parts`));
      const id = safeId('sp_', d.newId());
      const base = { tenantId: a.tenantId, learnerId: ctx.principal.id, id, name: input.name };
      const part: SubmissionPart = {
        ...base,
        classId: a.classId,
        submissionId: s.submission.id,
        kind: input.kind,
        mime: input.mime.toLowerCase(),
        size: input.size,
        path: partPath(base, d.newId()),
        status: 'pending',
        createdAt: now,
        uploadedAt: null,
        version: s.submission.version,
      };
      await tx.submit.addPart(part);
      const upload = await d.files.signUpload(SUBMISSIONS_BUCKET, part.path, now);
      await audited(tx, ctx, now, a.tenantId, 'assign.upload_part', part.id, [s.submission.id]);
      const e = event(ctx, 'noema.assign.PartUploaded.v1', part.id, a.tenantId, {
        partId: part.id,
        submissionId: s.submission.id,
        tenantId: a.tenantId,
      });
      await tx.outbox.append([e]);
      return ok({
        data: {
          submissionId: s.submission.id,
          part: partView(part, null),
          upload: {
            endpoint: upload.endpoint,
            bucket: upload.bucket,
            path: upload.path,
            token: upload.token,
            expiresAt: iso(upload.expiresAt),
            chunkSize: upload.chunkSize,
          },
        },
        events: [...(s.event ? [s.event.id] : []), e.id],
      });
    });
  });

  bus.handle(
    'assign.submit',
    async (
      input: Ref & { clientKey: string; deviceAt?: string; text?: string; results?: readonly ItemResult[]; partIds?: readonly string[] },
      ctx,
    ) => {
      const now = d.now();
      return d.transact(ctx.principal.id, async tx => {
        const me = await asLearner(tx, ctx, now, 'assign.submit', input);
        if ('error' in me) return err(me.error);
        const a = me.assignment;
        const was = await tx.submit.of(a.id, ctx.principal.id);
        if (was?.status === 'submitted') {
          // the same hand-in again (the device's outbox retried): the first answer
          if (was.clientKey === input.clientKey)
            return ok({
              data: { ...submissionView(was, await partsOf(tx, was, false)), already: true },
              events: [receivedId(was)],
            });
          return err(rule('handed_in', 'the work was handed in already'));
        }
        // a hand-in of an earlier version sent again after the teacher asked for the work again: it arrived the first time
        const earlier = was && was.version > 1 ? (await tx.submit.versions(was.id)).find(v => v.clientKey === input.clientKey) : undefined;
        if (was && earlier)
          return ok({
            data: { ...submissionView(was, await partsOf(tx, was, false)), already: true },
            events: [receivedId({ id: was.id, version: earlier.version })],
          });
        const results = (input.results ?? []).map(r => ({ item: r.item, correct: r.correct }));
        const bad = resultsProblem(me.items, results);
        if (bad) return err(rule(bad, bad === 'unknown_item' ? 'a result names an item not in your work' : 'an item has two results'));
        const deviceAt = input.deviceAt !== undefined ? Date.parse(input.deviceAt) : null;
        // the device's time is not believed before the newest part it hands in was sent (online, so at a known time)
        const sent = was && input.partIds?.length ? (await tx.submit.parts(was.id)).filter(p => input.partIds?.includes(p.id)) : [];
        const notBefore = Math.max(a.publishedAt ?? -Infinity, ...sent.map(p => p.createdAt));
        const counted = countedTime(deviceAt, now, Number.isFinite(notBefore) ? notBefore : null);
        const late = lateOf(a, me, was, counted.at);
        if (!late.accepted) {
          await denied(tx, ctx, now, a.tenantId, 'assign.submit', a.id, 'closed');
          return err(rule('closed', 'the assignment no longer takes work'));
        }
        const s = await started(tx, ctx, a, now);
        // the parts named must be this version's, and their files must have arrived as announced
        const parts = (await tx.submit.parts(s.submission.id)).filter(p => p.version === s.submission.version);
        const named = [...new Set(input.partIds ?? [])];
        for (const id of named) {
          const p = parts.find(x => x.id === id);
          if (!p) return err(rule('unknown_part', `no part ${id} in this submission`));
          if (p.status === 'uploaded') continue;
          if (!d.files) return err(rule('files_unavailable', 'files cannot be checked here'));
          const stored = await d.files.info(SUBMISSIONS_BUCKET, p.path);
          if (!uploadMatches(p, stored)) return err(rule('part_missing', `the file of part ${id} has not arrived as announced`));
          await tx.submit.markUploaded(p.id, now);
        }
        const handed: Submission = {
          ...s.submission,
          status: 'submitted',
          clientKey: input.clientKey,
          text: input.text ?? '',
          results,
          receivedAt: now,
          deviceAt,
          submittedAt: counted.at,
          timeSource: counted.source,
          offline: counted.offline,
          late: late.late,
          penalty: late.penalty,
        };
        if (!(await tx.submit.handIn(handed))) return err(rule('handed_in', 'the work was handed in already'));
        await audited(tx, ctx, now, a.tenantId, 'assign.submit', s.submission.id, [
          a.id,
          ...(handed.version > 1 ? [`v${String(handed.version)}`] : []),
          counted.source,
          ...(counted.offline ? ['offline'] : []),
          ...(late.late ? ['late'] : []),
        ]);
        const e = event(
          ctx,
          'noema.assign.SubmissionReceived.v1',
          s.submission.id,
          a.tenantId,
          { submissionId: s.submission.id, assignmentId: a.id, version: handed.version, tenantId: a.tenantId },
          receivedId(handed),
        );
        await tx.outbox.append([e]);
        return ok({
          data: { ...submissionView(handed, await partsOf(tx, handed, false)), already: false },
          events: [...(s.event ? [s.event.id] : []), e.id],
        });
      });
    },
  );

  /** a teacher of the assignment's class or a manager, while a member; refusals audited */
  const asTeacher = async (tx: TenancyTx, ctx: CallContext, now: number, action: string, input: Ref) => {
    const [tenant, m] = await Promise.all([tx.tenancy.getTenant(input.tenantId), tx.tenancy.myMembership(input.tenantId)]);
    if (!m || !tenant) return { error: noTenant() } as const;
    const a = await tx.assign.get(input.assignmentId);
    if (!a || a.tenantId !== input.tenantId) {
      await denied(tx, ctx, now, input.tenantId, action, input.assignmentId, 'not_found');
      return { error: noAssignment(input.assignmentId) } as const;
    }
    const standing = await tx.classroom.standing(input.tenantId, a.classId);
    // a manager still reads once the tenant is switched off (as assignments are read)
    const no = mayReadAssignments(ctx.principal.id, tenant, m) ?? (standing.teacher || holds(m, MANAGERS) ? null : 'not_allowed');
    if (no) {
      await denied(tx, ctx, now, input.tenantId, action, a.id, no);
      return { error: no === 'not_member' ? noTenant() : forbidden(action, no) } as const;
    }
    return { assignment: a } as const;
  };

  /** the earlier versions, the oldest first, each with its parts */
  const versionsOf = async (tx: TenancyTx, s: Submission) =>
    Promise.all((await tx.submit.versions(s.id)).map(async v => versionView(v, await partsOf(tx, s, true, v.version))));

  bus.handle('assign.get_submission', async (input: Ref & { learnerId?: string }, ctx) => {
    const now = d.now();
    const person = ctx.principal.id;
    return d.transact(person, async tx => {
      const learner = input.learnerId ?? person;
      if (learner === person) {
        const [tenant, m] = await Promise.all([tx.tenancy.getTenant(input.tenantId), tx.tenancy.myMembership(input.tenantId)]);
        const no = mayReadAssignments(person, tenant, m);
        if (no) return err(no === 'not_member' ? noTenant() : forbidden('assign.get_submission', no));
        const a = await tx.assign.get(input.assignmentId);
        if (!a || a.tenantId !== input.tenantId) return err(noAssignment(input.assignmentId));
        const s = await tx.submit.of(a.id, person);
        if (!s) return err(noSubmission());
        return ok({ data: { ...submissionView(s, await partsOf(tx, s, true)), versions: await versionsOf(tx, s) } });
      }
      const t = await asTeacher(tx, ctx, now, 'assign.get_submission', input);
      if ('error' in t) return err(t.error);
      const s = await tx.submit.of(t.assignment.id, learner);
      if (!s) return err(noSubmission());
      // a teacher's look at a learner's files is on record
      await audited(tx, ctx, now, input.tenantId, 'assign.get_submission', s.id, [learner]);
      return ok({ data: { ...submissionView(s, await partsOf(tx, s, true)), versions: await versionsOf(tx, s) } });
    });
  });

  bus.handle('assign.list_submissions', async (input: Ref, ctx) => {
    const now = d.now();
    return d.transact(ctx.principal.id, async tx => {
      const t = await asTeacher(tx, ctx, now, 'assign.list_submissions', input);
      if ('error' in t) return err(t.error);
      const a = t.assignment;
      const [learners, list] = await Promise.all([learnersOf(tx, a.classId), tx.submit.forAssignment(a.id)]);
      // a group's one submission stands for each of its members
      const by = new Map(list.flatMap(s => (s.members ?? [s.learnerId]).map(l => [l, s] as const)));
      const ids = new Set([...learners.filter(l => addressedTo(a, l)), ...by.keys()]);
      // the variants, extensions and parts read once for the whole list (S2-16)
      const [own, parts] = await Promise.all([dues(tx, a), tx.submit.partsOf(list.map(x => x.id))]);
      const rows = [...ids].sort().map(l => {
        const s = by.get(l);
        const me = own(l);
        // excused: the teacher excused the learner from it (their variant), so "no work" is not "nothing yet" (R2-S2-09)
        if (!s) return { learnerId: l, status: 'none', excused: me.excused, dueAt: iso(me.due) };
        // an asked-again version has the due time the teacher gave, or a later extension (none: left out)
        const due = versionDue(me.due, s, me.extension);
        return {
          learnerId: l,
          status: s.status,
          excused: me.excused,
          ...(due !== null ? { dueAt: iso(due) } : {}),
          submissionId: s.id,
          ...(s.groupId !== null ? { groupId: s.groupId } : {}),
          version: s.version,
          parts: parts.filter(p => p.submissionId === s.id && p.version === s.version).length,
          ...(s.submittedAt !== null ? { submittedAt: iso(s.submittedAt) } : {}),
          ...(s.timeSource !== null ? { timeSource: s.timeSource } : {}),
          offline: s.offline,
          late: s.late,
          penalty: s.penalty,
        };
      });
      return ok({ data: { assignmentId: a.id, submissions: rows } });
    });
  });
}
