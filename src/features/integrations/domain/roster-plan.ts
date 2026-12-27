/**
 * The plan of a roster import (plan S1-SSO, docs/adr/079): the difference between what a source says now (a canonical
 * Roster) and what the ExternalIdMap says was applied from it. Pure: the same roster against the same map gives the
 * same plan and the same digest, so applying a plan, then planning the same roster again, plans nothing.
 *
 *  · clean(): one record per external id (the first; a repeat is a problem), enrolments and guardians only between
 *    records the roster has, names trimmed, e-mails in lower case.
 *  · plan(): per kind, a record the map lacks is added, a removed one comes back (restore), a changed one is updated
 *    with its fields from → to, an active entry the roster lacks is removed. Changes go classes, people, enrolments,
 *    guardians, each by external id. A person on the tenant's suppression list (the school took them out: phase-4
 *    reviews S1-06, S1-R2-06) is held instead of added, with their enrolments and guardian links: a held change is never carried
 *    out, it waits for a manager to readmit the person.
 */
import { sha256Hex } from '../../../kernel/bytes.ts';
import {
  EXTERNAL_ID_PATTERN,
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
} from '../../../contracts/roster.ts';

const ID = new RegExp(EXTERNAL_ID_PATTERN);
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,253}\.[^\s@]{2,63}$/;
const tidy = (s: string): string => s.replace(/\s+/g, ' ').trim().slice(0, ROSTER_LIMITS.maxName);

/** The canonical roster cleaned: duplicates, dangling links and bad fields become problems. */
export function clean(r: Roster): Roster {
  const problems: RosterProblem[] = [...r.problems];
  const people = new Map<string, RosterPerson>();
  for (const p of r.people) {
    if (!ID.test(p.externalId)) {
      problems.push({ at: p.externalId.slice(0, 40) || '?', code: 'bad_id' });
      continue;
    }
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
    if (!ID.test(c.externalId)) problems.push({ at: c.externalId.slice(0, 40) || '?', code: 'bad_id' });
    else if (classes.has(c.externalId)) problems.push({ at: c.externalId, code: 'duplicate_id' });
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
  tooMany({ people: r.people.length, classes: r.classes.length, enrolments: r.enrolments.length });

/** Whether so many people, classes and enrolments are past the limits a source may hold. */
export const tooMany = (n: { readonly people: number; readonly classes: number; readonly enrolments: number }): boolean =>
  n.people > ROSTER_LIMITS.maxPeople || n.classes > ROSTER_LIMITS.maxClasses || n.enrolments > ROSTER_LIMITS.maxEnrolments;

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

/**
 * The plan of a cleaned roster against the map entries of its source. onList: the external ids of the roster's people
 * the tenant's suppression list holds (RosterStore.held: phase-4 reviews S1-06, S1-R2-06).
 */
export function plan(r: Roster, map: readonly ExternalIdEntry[], onList: ReadonlySet<string> = new Set()): RosterPlan {
  const entries = new Map(map.map(e => [mapKey(e.kind, e.externalId), e]));
  const changes: PlannedChange[] = [];
  let unchanged = 0;
  const seen = new Set<string>();
  // the people the school took out, by their external id (on the list, and no entry in this source's map)
  const held = new Set(r.people.map(p => p.externalId).filter(id => onList.has(id) && !entries.has(mapKey('person', id))));
  const heldRecord = (rec: Record_): boolean => {
    if (rec.kind === 'person') return held.has(rec.externalId);
    if (rec.kind === 'class') return false;
    const [a = '', b = ''] = rec.externalId.split('|');
    return rec.kind === 'enrolment' ? held.has(b) : held.has(a) || held.has(b);
  };
  for (const rec of recordsOf(r)) {
    const k = mapKey(rec.kind, rec.externalId);
    seen.add(k);
    const e = entries.get(k);
    if (!e) {
      const action = heldRecord(rec) ? 'held' : 'add';
      changes.push({ kind: rec.kind, action, externalId: rec.externalId, internalId: null, label: rec.label });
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
    held: count('held'),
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

/**
 * The roster a source's map says is in force (its active entries): what a SCIM client pushed so far, so that one SCIM
 * request changes it and plans like any import. Records come back with the fields last applied.
 */
export function rosterOfMap(map: readonly ExternalIdEntry[]): Roster {
  const live = map.filter(e => e.state === 'active');
  const v = (e: ExternalIdEntry, k: string): string => e.values[k] ?? '';
  const people: RosterPerson[] = live
    .filter(e => e.kind === 'person')
    .map(e => ({
      externalId: e.externalId,
      role: (v(e, 'role') || 'learner') as RosterPerson['role'],
      givenName: v(e, 'givenName'),
      familyName: v(e, 'familyName'),
      email: e.values['email'] ?? null,
      grade: e.values['grade'] ?? null,
    }));
  const split = (id: string): [string, string] => {
    const i = id.indexOf('|');
    return [id.slice(0, i), id.slice(i + 1)];
  };
  return {
    people,
    classes: live.filter(e => e.kind === 'class').map(e => ({ externalId: e.externalId, title: v(e, 'title') })),
    enrolments: live
      .filter(e => e.kind === 'enrolment')
      .map(e => {
        const [c, p] = split(e.externalId);
        return { classExternalId: c, personExternalId: p, role: v(e, 'role') === 'teacher' ? ('teacher' as const) : ('learner' as const) };
      }),
    guardians: live
      .filter(e => e.kind === 'guardian')
      .map(e => {
        const [g, l] = split(e.externalId);
        return { guardianExternalId: g, learnerExternalId: l };
      }),
    problems: [],
  };
}
