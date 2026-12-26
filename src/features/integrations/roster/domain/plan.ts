/**
 * The plan of a roster import (plan S1-SSO, docs/adr/084): the difference between what a source says now (a canonical
 * Roster) and what the ExternalIdMap says was applied from it. Pure: the same roster against the same map gives the
 * same plan and the same digest, so applying a plan, then planning the same roster again, plans nothing.
 *
 *  · clean(): one record per external id (the first; a repeat is a problem), enrolments and guardians only between
 *    records the roster has, names trimmed, e-mails in lower case.
 *  · plan(): per kind, a record the map lacks is added, a removed one comes back (restore), a changed one is updated
 *    with its fields from → to, an active entry the roster lacks is removed. Changes go classes, people, enrolments,
 *    guardians, each by external id.
 */
import { sha256Hex } from '../../../../kernel/bytes.ts';
import {
  ROSTER_LIMITS,
  SYNC_HOLD,
  type ExternalIdEntry,
  type MapKind,
  type PlanCounts,
  type PlannedChange,
  type Roster,
  type RosterPerson,
  type RosterProblem,
  type RosterPlan,
} from '../../../../contracts/roster.ts';

const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,253}\.[^\s@]{2,63}$/;
const tidy = (s: string): string => s.replace(/\s+/g, ' ').trim().slice(0, ROSTER_LIMITS.maxName);

/** The canonical roster cleaned: duplicates, dangling links and bad fields become problems. */
export function clean(r: Roster): Roster {
  const problems: RosterProblem[] = [...r.problems];
  const people = new Map<string, RosterPerson>();
  for (const p of r.people) {
    if (people.has(p.externalId)) {
      problems.push({ at: p.externalId, code: 'duplicate_id' });
      continue;
    }
    const given = tidy(p.givenName);
    const family = tidy(p.familyName);
    if (!given && !family) {
      problems.push({ at: p.externalId, code: 'missing_field', field: 'name' });
      continue;
    }
    const email = p.email ? p.email.trim().toLowerCase() : null;
    if (email !== null && !EMAIL.test(email)) {
      problems.push({ at: p.externalId, code: 'bad_email', field: 'email' });
      continue;
    }
    if (p.role !== 'learner' && email === null) {
      problems.push({ at: p.externalId, code: 'missing_field', field: 'email' });
      continue;
    }
    people.set(p.externalId, { ...p, givenName: given, familyName: family, email, grade: p.grade ? tidy(p.grade) : null });
  }
  const classes = new Map<string, Roster['classes'][number]>();
  for (const c of r.classes) {
    if (classes.has(c.externalId)) problems.push({ at: c.externalId, code: 'duplicate_id' });
    else if (!tidy(c.title)) problems.push({ at: c.externalId, code: 'missing_field', field: 'title' });
    else classes.set(c.externalId, { ...c, title: tidy(c.title) });
  }
  const enrolments = new Map<string, Roster['enrolments'][number]>();
  for (const e of r.enrolments) {
    const k = `${e.classExternalId}|${e.personExternalId}`;
    const person = people.get(e.personExternalId);
    if (!classes.has(e.classExternalId)) problems.push({ at: k, code: 'unknown_class' });
    else if (!person) problems.push({ at: k, code: 'unknown_person' });
    else if (enrolments.has(k)) problems.push({ at: k, code: 'duplicate_id' });
    else enrolments.set(k, { ...e, role: person.role === 'teacher' || person.role === 'staff' ? 'teacher' : e.role });
  }
  const guardians = new Map<string, Roster['guardians'][number]>();
  for (const g of r.guardians) {
    const k = `${g.guardianExternalId}|${g.learnerExternalId}`;
    const guardian = people.get(g.guardianExternalId);
    const learner = people.get(g.learnerExternalId);
    if (!guardian || guardian.role !== 'guardian' || !learner || learner.role !== 'learner')
      problems.push({ at: k, code: 'unknown_person' });
    else if (!guardians.has(k)) guardians.set(k, g);
  }
  return {
    people: [...people.values()],
    classes: [...classes.values()],
    enrolments: [...enrolments.values()],
    guardians: [...guardians.values()],
    problems,
  };
}

/** Whether a cleaned roster is within the limits a run may hold. */
export const tooLarge = (r: Roster): boolean =>
  r.people.length > ROSTER_LIMITS.maxPeople ||
  r.classes.length > ROSTER_LIMITS.maxClasses ||
  r.enrolments.length > ROSTER_LIMITS.maxEnrolments;

/** A record as the map keeps it: its fields by name, and the label reports show. */
export interface Record_ {
  readonly kind: MapKind;
  readonly externalId: string;
  readonly label: string;
  readonly values: Readonly<Record<string, string | null>>;
}

export const personLabel = (p: Pick<RosterPerson, 'givenName' | 'familyName'>): string => `${p.givenName} ${p.familyName}`.trim();

/** Every record of a roster, as the map would keep it. */
export function recordsOf(r: Roster): Record_[] {
  const people = new Map(r.people.map(p => [p.externalId, p]));
  const name = (id: string): string => {
    const p = people.get(id);
    return p ? personLabel(p) : id;
  };
  const titles = new Map(r.classes.map(c => [c.externalId, c.title]));
  return [
    ...r.classes.map(c => ({ kind: 'class' as const, externalId: c.externalId, label: c.title, values: { title: c.title } })),
    ...r.people.map(p => ({
      kind: 'person' as const,
      externalId: p.externalId,
      label: personLabel(p),
      values: { role: p.role, givenName: p.givenName, familyName: p.familyName, email: p.email, grade: p.grade },
    })),
    ...r.enrolments.map(e => ({
      kind: 'enrolment' as const,
      externalId: `${e.classExternalId}|${e.personExternalId}`,
      label: `${name(e.personExternalId)} · ${titles.get(e.classExternalId) ?? e.classExternalId}`,
      values: { role: e.role },
    })),
    ...r.guardians.map(g => ({
      kind: 'guardian' as const,
      externalId: `${g.guardianExternalId}|${g.learnerExternalId}`,
      label: `${name(g.guardianExternalId)} → ${name(g.learnerExternalId)}`,
      values: {},
    })),
  ];
}

const ORDER: Readonly<Record<MapKind, number>> = { class: 0, person: 1, enrolment: 2, guardian: 3 };
const mapKey = (kind: MapKind, externalId: string): string => `${kind}\u0000${externalId}`;

/** The plan of a cleaned roster against the map entries of its source. */
export function plan(r: Roster, map: readonly ExternalIdEntry[]): RosterPlan {
  const entries = new Map(map.map(e => [mapKey(e.kind, e.externalId), e]));
  const changes: PlannedChange[] = [];
  let unchanged = 0;
  const seen = new Set<string>();
  for (const rec of recordsOf(r)) {
    const k = mapKey(rec.kind, rec.externalId);
    seen.add(k);
    const e = entries.get(k);
    if (!e) {
      changes.push({ kind: rec.kind, action: 'add', externalId: rec.externalId, internalId: null, label: rec.label });
      continue;
    }
    const fields: Record<string, { from: string | null; to: string | null }> = {};
    for (const f of new Set([...Object.keys(rec.values), ...Object.keys(e.values)])) {
      const from = e.values[f] ?? null;
      const to = rec.values[f] ?? null;
      if (from !== to) fields[f] = { from, to };
    }
    const changed = Object.keys(fields).length > 0;
    if (e.state === 'removed')
      changes.push({
        kind: rec.kind,
        action: 'restore',
        externalId: rec.externalId,
        internalId: e.internalId,
        label: rec.label,
        ...(changed ? { fields } : {}),
      });
    else if (changed)
      changes.push({ kind: rec.kind, action: 'update', externalId: rec.externalId, internalId: e.internalId, label: rec.label, fields });
    else unchanged++;
  }
  for (const e of map)
    if (e.state === 'active' && !seen.has(mapKey(e.kind, e.externalId)))
      changes.push({ kind: e.kind, action: 'remove', externalId: e.externalId, internalId: e.internalId, label: e.label });
  changes.sort((a, b) => ORDER[a.kind] - ORDER[b.kind] || (a.externalId < b.externalId ? -1 : a.externalId > b.externalId ? 1 : 0));
  const count = (a: PlannedChange['action']): number => changes.filter(c => c.action === a).length;
  const counts: PlanCounts = {
    add: count('add'),
    update: count('update'),
    remove: count('remove'),
    restore: count('restore'),
    unchanged,
    problems: r.problems.length,
  };
  return { changes, counts, digest: sha256Hex(JSON.stringify(changes)) };
}

/**
 * Why a sync must wait for a person (null: it may apply by itself): it removes more people or enrolments than SYNC_HOLD
 * allows of what the source brought before.
 */
export function holdReason(p: RosterPlan, map: readonly ExternalIdEntry[]): string | null {
  const active = map.filter(e => e.state === 'active' && (e.kind === 'person' || e.kind === 'enrolment')).length;
  const removed = p.changes.filter(c => c.action === 'remove' && (c.kind === 'person' || c.kind === 'enrolment')).length;
  if (removed === 0) return null;
  if (removed > SYNC_HOLD.max || removed > Math.ceil(active * SYNC_HOLD.share)) return 'removes_too_much';
  return null;
}
