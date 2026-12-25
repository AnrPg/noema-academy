/**
 * The unit tree of a school (plan S1-HIER, docs/adr/080), pure: where a unit of each kind may sit, the order the tree is
 * listed in (parents before children, by name), the path from the root, and what a unit's fields must be. The database
 * keeps the same rules for whoever writes (042_school.sql, inst.org_unit_check); these answer first, with a rule the
 * screens can word (i18n/inst-school, inst.school.problem.<rule>).
 */
import { SCHOOL_LIMITS, type OrgUnit, type SchoolRule, type UnitKind } from '../../../contracts/school.ts';

export interface NewUnit {
  readonly kind: UnitKind;
  readonly parent: OrgUnit | null;
  /** whether the tenant has a root already */
  readonly hasRoot: boolean;
  /** how many units sit above the parent (0: the parent is the root) */
  readonly parentDepth: number;
  readonly classId: string | null;
  readonly units: number;
}

/** Why a new unit cannot go there (null: it can). */
export function placementProblem(n: NewUnit): SchoolRule | null {
  if (n.units >= SCHOOL_LIMITS.maxUnits) return 'too_many_units';
  if (n.kind === 'school') return n.parent ? 'root_kind' : n.hasRoot ? 'root_exists' : null;
  if (!n.parent) return n.hasRoot ? 'root_kind' : 'no_root';
  if (n.parent.status !== 'active') return 'parent_archived';
  if (n.parent.kind === 'class') return 'parent_class';
  if (n.parentDepth + 1 > SCHOOL_LIMITS.maxDepth) return 'too_deep';
  if (n.kind === 'class' && !n.classId) return 'class_needs_class';
  if (n.kind !== 'class' && n.classId) return 'class_needs_class';
  return null;
}

/** Why a unit cannot move under `to` (null: it can): never the root, never below itself, never under a class. */
export function moveProblem(
  u: OrgUnit,
  to: OrgUnit,
  toAncestors: readonly string[],
  toDepth: number,
  subtreeHeight: number,
): SchoolRule | null {
  if (u.parentId === null) return 'move_root';
  if (u.status !== 'active') return 'unit_archived';
  if (to.status !== 'active') return 'parent_archived';
  if (to.kind === 'class') return 'parent_class';
  if (to.id === u.id || toAncestors.includes(u.id)) return 'cycle';
  if (toDepth + 1 + subtreeHeight > SCHOOL_LIMITS.maxDepth) return 'too_deep';
  return null;
}

/** Why a unit cannot be archived (null: it can). */
export function archiveProblem(u: OrgUnit, activeChildren: number): SchoolRule | null {
  if (u.parentId === null) return 'archive_root';
  if (u.status !== 'active') return 'unit_archived';
  return activeChildren > 0 ? 'has_active_children' : null;
}

/** A name or code as kept: trimmed, inner white space folded to one space. */
export const cleanName = (s: string): string => s.trim().replace(/\s+/g, ' ');

/** The units in the tree's order: each parent before its children, siblings by name, with each one's depth. */
export function treeOrder(units: readonly OrgUnit[]): { readonly unit: OrgUnit; readonly depth: number }[] {
  const byParent = new Map<string | null, OrgUnit[]>();
  const ids = new Set(units.map(u => u.id));
  for (const u of units) {
    // a unit whose parent is not listed (archived, hidden) is shown at the top
    const p = u.parentId !== null && ids.has(u.parentId) ? u.parentId : null;
    byParent.set(p, [...(byParent.get(p) ?? []), u]);
  }
  for (const list of byParent.values()) list.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  const out: { unit: OrgUnit; depth: number }[] = [];
  const walk = (parent: string | null, depth: number): void => {
    for (const u of byParent.get(parent) ?? []) {
      out.push({ unit: u, depth });
      walk(u.id, depth + 1);
    }
  };
  walk(null, 0);
  return out;
}
