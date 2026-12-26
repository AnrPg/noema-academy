/**
 * The policy decision point (plan I1-AUTHZ, docs/adr/015, decision Α3): ONE function decides every action on an
 * institution's data, from three kinds of rule —
 *   · RBAC: the built-in roles and the permissions each holds (BUILTIN_ROLES), tenant-wide; and roles given in a unit of a
 *     school (S1-HIER, docs/adr/075): a built-in unit role or one the tenant defines, holding in that unit and every unit
 *     below it, never above or beside it (facts.unit: the roles given in the resource's unit and the units above it);
 *   · ReBAC: relations between people (teacher_of, guardian_of, co_teacher) for actions on a person;
 *   · ABAC: the tenant's state (suspended: read only; switched off: managers only), the purpose of a look at a learner,
 *     the clock (a service principal and its grants expire).
 * The answer carries its reasons, so `explainAccess` can say why someone may or may not do something. A foreign tenant is
 * always "no". Pure: the caller loads the facts (memberships, relations, grants) through the stores, under row-level
 * security that is generated from the same rules (src/contracts/authz.ts).
 */
import { ACTIONS, isWellbeingAction, type Action, type Relation, type UnitAction } from '../../../contracts/authz.ts';
import type { Membership, Role, Tenant } from '../../../contracts/tenancy.ts';

export { ACTIONS, RELATIONS } from '../../../contracts/authz.ts';
export type { Action, Relation } from '../../../contracts/authz.ts';

/** Actions that change nothing (still allowed in a suspended tenant). */
const READS: ReadonlySet<Action> = new Set(['tenant.read', 'member.list', 'role.list', 'learner.view', 'audit.read']);
/** Actions about one person of the tenant: they need a purpose (why look), and allow the person themselves to read. */
const ABOUT_A_PERSON: ReadonlySet<Action> = new Set(['learner.view', 'learner.assess']);
export const PURPOSES = ['teaching', 'assessment', 'care', 'support', 'self'] as const;
export type Purpose = (typeof PURPOSES)[number];

/** A permission a role holds: everywhere in the tenant, or only towards people it stands in one of these relations to. */
export interface Permission {
  readonly action: Action;
  readonly via?: readonly Relation[];
}
export interface RoleDefinition {
  readonly role: Role;
  /** one line, English (connector and API texts, docs/i18n.md §3) */
  readonly summary: string;
  readonly permissions: readonly Permission[];
}

const all = (as: readonly Action[]): Permission[] => as.map(action => ({ action }));
export const BUILTIN_ROLES: readonly RoleDefinition[] = Object.freeze([
  // the wellbeing actions are held only by the two unit roles that read wellbeing alerts (docs/adr/097), never tenant-wide
  {
    role: 'owner',
    summary: 'Answers for the tenant: everything an admin does, and signs the DPA.',
    permissions: all(ACTIONS.filter(a => !isWellbeingAction(a))),
  },
  {
    role: 'admin',
    summary: 'Runs the tenant: its settings, people, relations, consents, service principals and grants (the owner alone signs the DPA).',
    permissions: all(ACTIONS.filter(a => a !== 'dpa.sign' && !isWellbeingAction(a))),
  },
  {
    role: 'teacher',
    summary: 'Teaches: sees and assesses the learners they teach, and those of a teacher they co-teach with; reserves rooms.',
    permissions: [
      ...all(['tenant.read', 'role.list', 'resource.reserve']),
      { action: 'learner.view', via: ['teacher_of', 'co_teacher'] },
      { action: 'learner.assess', via: ['teacher_of', 'co_teacher'] },
    ],
  },
  {
    role: 'staff',
    summary:
      'Office work: sees the tenant and who belongs to it, reserves rooms, and keeps applications, enrolments and the office part of learners’ records.',
    permissions: all(['tenant.read', 'role.list', 'member.list', 'resource.reserve', 'enrolment.manage']),
  },
  { role: 'learner', summary: 'Learns: sees the tenant and their own data.', permissions: all(['tenant.read', 'role.list']) },
  {
    role: 'guardian',
    summary: 'Cares for a learner: sees the learners they are guardian of.',
    permissions: [...all(['tenant.read', 'role.list']), { action: 'learner.view', via: ['guardian_of'] }],
  },
]);

export interface RelationFact {
  readonly subjectId: string;
  readonly relation: Relation;
  readonly objectId: string;
}
export interface ServicePrincipalFact {
  readonly id: string;
  readonly status: 'active' | 'disabled';
  readonly expiresAt: number | null;
  /** whether the sponsor still manages the tenant */
  readonly sponsorActive: boolean;
}
export interface GrantFact {
  readonly actions: readonly string[];
  readonly expiresAt: number | null;
  readonly revokedAt: number | null;
}

/** A role given to the asker in the resource's unit or a unit above it (depth: how many steps above; 0 the unit itself). */
export interface UnitGrantFact {
  readonly unitId: string;
  readonly depth: number;
  /** a built-in unit role (admin, teacher, staff) or a custom role's id */
  readonly role: string;
  readonly actions: readonly UnitAction[];
}
/** A role given to the asker in a unit that is not above the resource's (below it or beside it): it does not reach. */
export interface UnitElsewhereFact {
  readonly unitId: string;
  readonly role: string;
  readonly actions: readonly UnitAction[];
}

export interface AccessFacts {
  /** the tenant, as the asker may read it (null: not found for them) */
  readonly tenant: Pick<Tenant, 'id' | 'status' | 'enabled'> | null;
  /** the asker's membership in it (people) */
  readonly membership: Membership | null;
  /** the tenant's relations the asker may see */
  readonly relations: readonly RelationFact[];
  /** for a service principal: itself and its grants */
  readonly servicePrincipal?: ServicePrincipalFact | null;
  readonly grants?: readonly GrantFact[];
  /**
   * For a resource in a unit (S1-HIER): the roles given to the asker that hold there (in it and above it), those given
   * elsewhere (to explain why they do not reach), and whether the person the action is about is a learner of the unit's
   * subtree. Absent: no unit roles count (the tenant has no units, or its school feature is off).
   */
  readonly unit?: {
    readonly unitId: string;
    readonly grants: readonly UnitGrantFact[];
    readonly elsewhere: readonly UnitElsewhereFact[];
    readonly learnerInUnit: boolean;
  };
}

export interface Asker {
  readonly id: string;
  readonly kind: 'person' | 'service';
}
export interface Resource {
  readonly tenantId: string;
  /** the person the action is about (learner.view, learner.assess) */
  readonly personId?: string;
  /** the unit of a school the action is in (S1-HIER): roles given there and above count */
  readonly unitId?: string;
}
export interface AccessContext {
  readonly now: number;
  readonly purpose?: Purpose;
}

export type ReasonCode =
  | 'not_member'
  | 'tenant_suspended'
  | 'tenant_disabled'
  | 'role'
  | 'relation'
  | 'self'
  | 'no_permission'
  | 'no_relation'
  | 'purpose_missing'
  | 'grant'
  | 'no_grant'
  | 'principal_disabled'
  | 'principal_expired'
  | 'sponsor_gone'
  /** a role given in the unit or a unit above it allows it (S1-HIER) */
  | 'unit_role'
  /** a role given in the unit or above allows it, but the person is no learner of that part of the school */
  | 'not_in_unit'
  /** a role that would allow it is given in a unit below or beside: it does not reach this unit */
  | 'role_elsewhere';
export interface AccessReason {
  readonly code: ReasonCode;
  readonly role?: Role;
  /** the relations that link the asker to the person (e.g. ["co_teacher", "teacher_of"]) */
  readonly path?: readonly Relation[];
  /** a unit role's reason: the role (built-in name or custom role id), the unit it was given in and its steps above */
  readonly unitRole?: string;
  readonly fromUnitId?: string;
  readonly depth?: number;
}
export interface Decision {
  readonly allow: boolean;
  readonly action: Action;
  readonly reasons: readonly AccessReason[];
}

const no = (action: Action, ...reasons: AccessReason[]): Decision => ({ allow: false, action, reasons });

/** The chain of relations from the asker to `object` through one of `via` (co_teacher goes through another teacher). */
function relationPath(asker: string, object: string, via: readonly Relation[], rels: readonly RelationFact[]): Relation[] | null {
  const has = (s: string, r: Relation, o: string): boolean => rels.some(x => x.subjectId === s && x.relation === r && x.objectId === o);
  for (const r of via) {
    if (r === 'co_teacher') {
      for (const c of rels)
        if (c.subjectId === asker && c.relation === 'co_teacher' && has(c.objectId, 'teacher_of', object))
          return ['co_teacher', 'teacher_of'];
    } else if (has(asker, r, object)) return [r];
  }
  return null;
}

/** May `asker` do `action` on `resource`? With the reasons, whichever the answer. */
export function authorize(asker: Asker, action: Action, resource: Resource, facts: AccessFacts, ctx: AccessContext): Decision {
  const t = facts.tenant;
  if (!t || t.id !== resource.tenantId) return no(action, { code: 'not_member' });
  const about = ABOUT_A_PERSON.has(action);
  if (about && !ctx.purpose) return no(action, { code: 'purpose_missing' });
  if (t.status === 'suspended' && !READS.has(action)) return no(action, { code: 'tenant_suspended' });

  if (asker.kind === 'service') {
    const sp = facts.servicePrincipal;
    if (!sp) return no(action, { code: 'not_member' });
    if (sp.status !== 'active') return no(action, { code: 'principal_disabled' });
    if (sp.expiresAt !== null && sp.expiresAt <= ctx.now) return no(action, { code: 'principal_expired' });
    if (!sp.sponsorActive) return no(action, { code: 'sponsor_gone' });
    if (!t.enabled) return no(action, { code: 'tenant_disabled' });
    const live = (facts.grants ?? []).some(
      g => g.actions.includes(action) && g.revokedAt === null && (g.expiresAt === null || g.expiresAt > ctx.now),
    );
    return live ? { allow: true, action, reasons: [{ code: 'grant' }] } : no(action, { code: 'no_grant' });
  }

  const m = facts.membership;
  if (!m || m.status !== 'active' || m.personId !== asker.id) return no(action, { code: 'not_member' });
  const managing = m.roles.includes('owner') || m.roles.includes('admin');
  if (!t.enabled && !managing) return no(action, { code: 'tenant_disabled' });
  if (about && resource.personId === asker.id && READS.has(action)) return { allow: true, action, reasons: [{ code: 'self' }] };

  const missing: AccessReason[] = [];
  for (const role of m.roles) {
    const def = BUILTIN_ROLES.find(d => d.role === role);
    for (const p of def?.permissions ?? []) {
      if (p.action !== action) continue;
      if (!p.via) return { allow: true, action, reasons: [{ code: 'role', role }] };
      const path = resource.personId ? relationPath(asker.id, resource.personId, p.via, facts.relations) : null;
      if (path) return { allow: true, action, reasons: [{ code: 'relation', role, path }] };
      missing.push({ code: 'no_relation', role });
    }
  }
  // roles given in a unit: in the resource's unit or above it, never below or beside (S1-HIER, docs/adr/075)
  const u = facts.unit;
  if (u && resource.unitId === u.unitId) {
    for (const g of [...u.grants].sort((a, b) => a.depth - b.depth)) {
      if (!(g.actions as readonly string[]).includes(action)) continue;
      const reason: AccessReason = { code: 'unit_role', unitRole: g.role, fromUnitId: g.unitId, depth: g.depth };
      if (!about || (resource.personId && u.learnerInUnit)) return { allow: true, action, reasons: [reason] };
      missing.push({ ...reason, code: 'not_in_unit' });
    }
    for (const e of u.elsewhere)
      if ((e.actions as readonly string[]).includes(action))
        missing.push({ code: 'role_elsewhere', unitRole: e.role, fromUnitId: e.unitId });
  }
  return no(action, ...(missing.length ? missing : [{ code: 'no_permission' as const }]));
}

/** iam.explain_access: the decision and what it rests on (the asker's roles, and the relations they hold in the tenant). */
export function explainAccess(
  asker: Asker,
  action: Action,
  resource: Resource,
  facts: AccessFacts,
  ctx: AccessContext,
): Decision & { readonly roles: readonly Role[]; readonly relations: readonly RelationFact[] } {
  const d = authorize(asker, action, resource, facts, ctx);
  return {
    ...d,
    roles: facts.membership?.status === 'active' ? facts.membership.roles : [],
    relations: facts.relations.filter(r => r.subjectId === asker.id),
  };
}

/**
 * Which action each tenant-scoped operation needs (the gate tests/authz_matrix.js checks that every org.*, iam.* and
 * audit.* operation is listed here or in SELF_OPERATIONS).
 */
export const OPERATION_ACTIONS: { readonly [operation: string]: Action } = Object.freeze({
  'org.get_tenant': 'tenant.read',
  'org.update_tenant': 'tenant.update',
  'org.get_settings': 'tenant.read',
  'org.update_settings': 'tenant.update',
  'org.get_setup': 'tenant.update',
  // the tenant's feature switches (docs/adr/016): any member reads them, a manager sets one
  'org.get_features': 'tenant.read',
  'org.set_feature': 'tenant.update',
  'iam.create_service_principal': 'service_principal.manage',
  'iam.disable_service_principal': 'service_principal.manage',
  'iam.issue_grant': 'grant.issue',
  'iam.revoke_grant': 'grant.issue',
  // the people directory (S1-04): any member lists and names (the store answers only whom they may see); a manager
  // changes roles, memberships and relations
  'iam.list_members': 'tenant.read',
  'iam.get_people': 'tenant.read',
  'iam.list_relations': 'tenant.read',
  'iam.set_member_role': 'member.manage',
  'iam.remove_member': 'member.manage',
  'iam.add_relation': 'relation.manage',
  'iam.remove_relation': 'relation.manage',
  'audit.search': 'audit.read',
  'audit.verify_chain': 'audit.read',
  // the oversight queue: any member lists (managers all, anyone else their own); a manager decides
  'audit.list_oversight': 'tenant.read',
  'audit.decide_oversight': 'oversight.decide',
  // a manager asks a guardian (a learner may ask for themselves: the consent rules below)
  'iam.request_guardian_consent': 'consent.manage',
  'audit.get_dpa': 'tenant.read',
  'audit.sign_dpa': 'dpa.sign',
  // retention periods: any member reads them, a manager sets them (M2-RET)
  'audit.get_retention': 'tenant.read',
  'audit.set_retention': 'retention.manage',
  // a school's structure (S1-HIER, docs/adr/075, 076): any member reads the tree, a unit, its calendar and the rooms; a
  // change is checked in the unit it is about (the parent for a new unit, the unit itself, the room's unit), so a role
  // given there or above allows it; defining a role is a manager's
  'org.get_tree': 'tenant.read',
  'org.get_unit': 'tenant.read',
  'org.create_unit': 'unit.manage',
  'org.move_unit': 'unit.manage',
  'org.archive_unit': 'unit.manage',
  'org.get_calendar': 'tenant.read',
  'org.define_calendar': 'calendar.manage',
  'org.open_term': 'calendar.manage',
  'org.close_term': 'calendar.manage',
  'org.add_resource': 'resource.manage',
  'org.list_resources': 'tenant.read',
  'org.find_free_resource': 'tenant.read',
  'org.list_reservations': 'tenant.read',
  'org.reserve_resource': 'resource.reserve',
  // the person who reserved cancels their own; anyone else needs resource.manage in the room's unit
  'org.cancel_reservation': 'resource.reserve',
  'iam.define_role': 'member.manage',
  'iam.assign_role': 'role.assign',
  'iam.revoke_role': 'role.assign',
  // a school's sign-in (S1-SSO, docs/adr/079): its connections and SCIM tokens are a manager's; a class's children's
  // cards are read and changed by its teachers or a manager (any member passes here, the class's standing and the row
  // rules of child_credentials decide)
  'iam.configure_sso': 'tenant.update',
  'iam.get_sso_status': 'tenant.update',
  'iam.test_sso': 'tenant.update',
  'iam.issue_child_credentials': 'tenant.read',
  'iam.print_login_cards': 'tenant.read',
  'iam.reset_child_credential': 'tenant.read',
  // webhooks: the tenant's managers (P0-HOOK)
  'hooks.subscribe': 'webhook.manage',
  'hooks.unsubscribe': 'webhook.manage',
  'hooks.list': 'webhook.manage',
  'hooks.replay': 'webhook.manage',
});
/**
 * Operations about the asker themselves or about no tenant: their own rules (create a tenant, list or switch theirs, the
 * role list; a learner's consents are given, withdrawn and read by the learner or a guardian of theirs, and read by the
 * tenant's managers: src/features/identity/domain/consent.ts; erasure and export likewise:
 * src/features/compliance/domain/retention.ts).
 */
export const SELF_OPERATIONS: readonly string[] = Object.freeze([
  'org.create_tenant',
  'iam.list_my_memberships',
  'iam.switch_membership',
  'iam.list_roles',
  // the caller's own name in a tenant, and why the caller may or may not do something (S1-04)
  'iam.set_display_name',
  'iam.explain_access',
  'iam.record_consent',
  'iam.withdraw_consent',
  'iam.get_consents',
  // erasure and export (M2-RET): the person themselves, a guardian of a learner marked under age, or a manager
  // (erasure.request; src/features/compliance/domain/retention.ts)
  'audit.request_erasure',
  'audit.get_erasure',
  // an open request that stopped (phase-2 review S1-13): whoever sees it (the person who asked, or a manager)
  'audit.resume_erasure',
  'audit.request_export',
  // before anyone is signed in (S1-SSO, docs/adr/079): which sign-in an address uses, a class's sign-in page, a child's
  // sign-in with a card; they name no tenant until the answer
  'iam.find_sso',
  'iam.child_sign_in_page',
  'iam.child_sign_in',
]);
