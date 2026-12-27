/**
 * Assignments' rules (plan A1-ASG, docs/adr/035): who may do what, the Factory that makes a draft from a pack or from a
 * bank, the state machine (draft → published → closed) and the late policy as a Strategy. Pure: no time is read here,
 * the caller passes it.
 */
import { holds, MANAGERS, type Membership, type Tenant } from '../../../contracts/tenancy.ts';
import {
  DAY_MS,
  laterOnCalendar,
  DEFAULT_LATE_POLICY,
  type Assignment,
  type AssignmentSource,
  type AssignmentVariant,
  type Extension,
  type LatePolicy,
  type WorkKind,
} from '../../../contracts/assignments.ts';
import type { ClassStanding } from '../../../ports/classroom.ts';

export type AssignRefusal = 'not_member' | 'tenant_suspended' | 'not_allowed';

const member = (asker: string, tenant: Tenant | null, m: Membership | null): m is Membership =>
  !!tenant && m?.personId === asker && m.status === 'active' && m.tenantId === tenant.id;

/** Make or run a class's assignments: a teacher of the class or a manager, while the tenant is active and switched on. */
export function mayRunAssignments(asker: string, tenant: Tenant | null, m: Membership | null, s: ClassStanding): AssignRefusal | null {
  if (!member(asker, tenant, m) || !tenant) return 'not_member';
  if (tenant.status !== 'active' || !tenant.enabled) return 'tenant_suspended';
  return holds(m, MANAGERS) || s.teacher ? null : 'not_allowed';
}

/** Read assignments: a member; once the tenant is switched off, only a manager. */
export function mayReadAssignments(asker: string, tenant: Tenant | null, m: Membership | null): AssignRefusal | null {
  if (!member(asker, tenant, m) || !tenant) return 'not_member';
  return tenant.enabled || holds(m, MANAGERS) ? null : 'tenant_suspended';
}

export interface Draft {
  readonly id: string;
  readonly tenantId: string;
  readonly classId: string;
  readonly title: string;
  readonly instructions?: string;
  readonly learners?: readonly string[] | null;
  readonly dueAt: number;
  readonly latePolicy?: LatePolicy;
  readonly points?: number | null;
  readonly by: string;
  readonly at: number;
  /** drafted by an agent: the call's correlation id (docs/adr/041) */
  readonly aiDraftRef?: string;
  /** how long it is expected to take, and homework or a test (S1-ASG, docs/adr/086) */
  readonly estimatedMinutes?: number | null;
  readonly workKind?: WorkKind;
}

/** Factory: a draft from a study pack (a chapter, a section, chosen exercises; none: the whole pack) or from a bank. */
export const assignmentFrom = {
  pack(
    d: Draft,
    pack: { readonly packId: string; readonly chapter?: number; readonly section?: string; readonly items?: readonly string[] },
  ): Assignment {
    return make(d, {
      kind: 'pack',
      packId: pack.packId,
      chapter: pack.chapter ?? null,
      section: pack.section ?? null,
      items: dedupe(pack.items ?? []),
    });
  },
  bank(d: Draft, items: readonly string[]): Assignment {
    return make(d, { kind: 'bank', items: dedupe(items) });
  },
};

const dedupe = (xs: readonly string[]): string[] => [...new Set(xs)];

function make(d: Draft, source: AssignmentSource): Assignment {
  return {
    id: d.id,
    tenantId: d.tenantId,
    classId: d.classId,
    title: d.title.trim(),
    instructions: d.instructions ?? '',
    source,
    learners: d.learners && d.learners.length ? dedupe(d.learners) : null,
    dueAt: d.dueAt,
    latePolicy: d.latePolicy ?? DEFAULT_LATE_POLICY,
    points: d.points ?? null,
    status: 'draft',
    createdBy: d.by,
    createdAt: d.at,
    publishedAt: null,
    aiDraft: d.aiDraftRef !== undefined ? { ref: d.aiDraftRef, approvedBy: null, approvedAt: null } : null,
    estimatedMinutes: d.estimatedMinutes ?? null,
    workKind: d.workKind ?? 'homework',
  };
}

/** Why a draft cannot be made (null: it can): a title made only of spaces, a due time already past, a section without
 *  its chapter. */
export function draftProblem(a: Assignment, now: number): 'title' | 'due_in_past' | 'section_without_chapter' | null {
  if (!a.title) return 'title';
  if (a.dueAt <= now) return 'due_in_past';
  if (a.source.kind === 'pack' && a.source.section !== null && a.source.chapter === null) return 'section_without_chapter';
  return null;
}

/** Is the assignment addressed to this learner (the whole class, or them by name)? */
export const addressedTo = (a: Assignment, learnerId: string): boolean => a.learners === null || a.learners.includes(learnerId);

/** The learner's own due time: an extension's, else the assignment's moved on by the variant's extra days on the
 *  tenant's calendar (`timeZone`: the same time of day, also across a daylight-saving change; S2-21). */
export function effectiveDue(a: Assignment, v: AssignmentVariant | null, x: Extension | null, timeZone: string): number {
  if (x) return x.dueAt;
  return laterOnCalendar(a.dueAt, v?.extraDays ?? 0, timeZone);
}

/** The learner's own items: the variant's, else the assignment's. */
export const effectiveItems = (a: Assignment, v: AssignmentVariant | null): readonly string[] => v?.items ?? a.source.items;

export interface Lateness {
  readonly late: boolean;
  /** days late, counting a part of a day as one (0 when on time) */
  readonly days: number;
  /** a submission at this time is taken */
  readonly accepted: boolean;
  /** what the grade loses, in percent (0 to 100) */
  readonly penalty: number;
}

/** Strategy: what each late policy makes of a submission at `at` for a learner due at `due`. */
const LATE_STRATEGIES: {
  readonly [K in LatePolicy['kind']]: (p: Extract<LatePolicy, { kind: K }>, days: number) => Omit<Lateness, 'late' | 'days'>;
} = {
  accept: () => ({ accepted: true, penalty: 0 }),
  penalty: (p, days) => ({ accepted: true, penalty: Math.min(p.max, p.perDay * days, 100) }),
  closed: () => ({ accepted: false, penalty: 0 }),
};

export function lateness(policy: LatePolicy, due: number, at: number): Lateness {
  if (at <= due) return { late: false, days: 0, accepted: true, penalty: 0 };
  const days = Math.ceil((at - due) / DAY_MS);
  const rule = LATE_STRATEGIES[policy.kind] as (p: LatePolicy, days: number) => Omit<Lateness, 'late' | 'days'>;
  return { late: true, days, ...rule(policy, days) };
}

/** State machine, as a learner sees it at `now`: draft, open, late (past due, still taken) or closed. */
export type Phase = 'draft' | 'open' | 'late' | 'closed';
export function phaseOf(a: Assignment, due: number, now: number): Phase {
  if (a.status === 'draft') return 'draft';
  if (now <= due) return 'open';
  return lateness(a.latePolicy, due, now).accepted ? 'late' : 'closed';
}

/** A late policy that makes sense: a penalty per day of 1 to 100 percent, at most 1 to 100 percent in all. */
export function latePolicyProblem(p: LatePolicy): 'penalty_range' | null {
  if (p.kind !== 'penalty') return null;
  const okPct = (n: number) => Number.isInteger(n) && n >= 1 && n <= 100;
  return okPct(p.perDay) && okPct(p.max) && p.max >= p.perDay ? null : 'penalty_range';
}
