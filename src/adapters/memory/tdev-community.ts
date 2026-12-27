/**
 * CommunityStore in memory, as cloud/sql/institutions/062_tdev_community.sql: the generated row rules (policyOf), the
 * triggers (a record, an entry and a badge never change; an observation keeps who and what it is about and is answered
 * once; one group per subject; one badge per unit and criteria) and the security-definer answer inst.tdev_colleagues.
 * Its tables live in the memory tenancy's (src/adapters/memory/tenancy.ts), so a unit of work's rollback undoes them; the
 * erasure and the export of a person's rows are below (eraseTdevCommunity, exportTdevCommunity).
 */
import { policyOf, rowAllowed, type RowFacts } from '../../contracts/authz.ts';
import { holds, type Membership } from '../../contracts/tenancy.ts';
import type { Simulation } from '../../contracts/tdev.ts';
import type { LessonPlan } from '../../contracts/planning.ts';
import {
  BADGE_ID_PATTERN,
  OBSERVATION_ID_PATTERN,
  PRACTICE_GROUP_ID_PATTERN,
  PROGRESS_RECORD_ID_PATTERN,
  STUDY_ID_PATTERN,
  type GroupMember,
  type Observation,
  type PracticeGroup,
  type ProgressHead,
  type ProgressRecord,
  type StudyEntry,
  type TeacherBadge,
} from '../../contracts/tdev-community.ts';
import type { CommunityStore } from '../../ports/tdev-community.ts';
import { jsonb } from './jsonb.ts';

export interface CommunityTables {
  tdevStudies: StudyEntry[];
  tdevProgress: ProgressRecord[];
  /** key: tenant \u0000 person */
  tdevHeads: Map<string, ProgressHead>;
  tdevBadges: TeacherBadge[];
  tdevObservations: Map<string, Observation>;
  tdevGroups: PracticeGroup[];
  tdevGroupMembers: GroupMember[];
}

export const emptyCommunityTables = (): CommunityTables => ({
  tdevStudies: [],
  tdevProgress: [],
  tdevHeads: new Map(),
  tdevBadges: [],
  tdevObservations: new Map(),
  tdevGroups: [],
  tdevGroupMembers: [],
});

export const copyCommunityTables = (t: CommunityTables): CommunityTables => ({
  tdevStudies: [...t.tdevStudies],
  tdevProgress: [...t.tdevProgress],
  tdevHeads: new Map(t.tdevHeads),
  tdevBadges: [...t.tdevBadges],
  tdevObservations: new Map(t.tdevObservations),
  tdevGroups: [...t.tdevGroups],
  tdevGroupMembers: [...t.tdevGroupMembers],
});

/** What the store reads besides its own tables (the memory tenancy's). */
interface World extends CommunityTables {
  members: Map<string, Membership>;
  names: Map<string, string>;
  tdevSimulations: Simulation[];
  lessonPlans: Map<string, LessonPlan>;
}

const TRAINERS = ['owner', 'admin', 'teacher'] as const;
const k = (...parts: string[]): string => parts.join('\u0000');
const refused = (what: string): Promise<never> => Promise.reject(new Error(`row-level security refuses ${what}`));
const fails = (what: string): Promise<never> => Promise.reject(new Error(what));
const own = (x: { tenantId: string; personId: string }) => ({ tenant_id: x.tenantId, person_id: x.personId });
const obsRow = (o: Observation) => ({ tenant_id: o.tenantId, person_id: o.personId, observer_id: o.observerId, status: o.status });
const latest = (a: ProgressRecord, b: ProgressRecord): number => b.computedAt - a.computedAt || (a.id < b.id ? 1 : -1);
const stampOf = (xs: readonly number[]): readonly [number, number] => [xs.length, xs.length ? Math.max(...xs) : 0];

export function communityFor(db: { t: World }, f: RowFacts): CommunityStore {
  const P = {
    study: policyOf('tdev_studies'),
    prog: policyOf('tdev_progress'),
    head: policyOf('tdev_progress_heads'),
    badge: policyOf('tdev_badges'),
    obs: policyOf('tdev_observations'),
    group: policyOf('tdev_practice_groups'),
    member: policyOf('tdev_group_members'),
  };
  const me = f.person ?? '';
  return {
    addStudy(e) {
      if (!new RegExp(STUDY_ID_PATTERN).test(e.id)) return fails(`bad study id ${e.id}`);
      if (!rowAllowed(P.study.insert, own(e), f)) return refused('this study entry');
      if (db.t.tdevStudies.some(x => x.id === e.id)) return fails(`study ${e.id} exists`);
      db.t.tdevStudies = [...db.t.tdevStudies, Object.freeze({ ...e })];
      return Promise.resolve();
    },
    studies(tenantId) {
      return Promise.resolve(
        db.t.tdevStudies
          .filter(e => e.tenantId === tenantId && rowAllowed(P.study.select, own(e), f))
          .sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1)),
      );
    },
    progressStamp(tenantId, plans) {
      const runs = db.t.tdevSimulations.filter(s => s.tenantId === tenantId && s.personId === me && f.holds(tenantId));
      const studies = db.t.tdevStudies.filter(e => e.tenantId === tenantId && e.personId === me && f.holds(tenantId));
      const published = [...db.t.lessonPlans.values()].filter(
        p => p.tenantId === tenantId && p.madeBy === me && p.status === 'published' && f.holds(tenantId),
      );
      return Promise.resolve({
        runs: stampOf(runs.map(s => s.updatedAt)),
        studies: stampOf(studies.map(e => e.at)),
        plans: plans ? stampOf(published.map(p => p.publishedAt ?? 0)) : null,
      });
    },
    lockProgress() {
      // one transaction at a time in memory: nothing to wait for
      return Promise.resolve();
    },
    progressHead(tenantId) {
      const h = db.t.tdevHeads.get(k(tenantId, me));
      return Promise.resolve(h && rowAllowed(P.head.select, own(h), f) ? h : null);
    },
    saveProgressHead(h) {
      const had = db.t.tdevHeads.has(k(h.tenantId, h.personId));
      if (!rowAllowed(had ? (P.head.update ?? P.head.insert) : P.head.insert, own(h), f)) return refused('this progress head');
      db.t.tdevHeads.set(k(h.tenantId, h.personId), Object.freeze({ ...structuredClone(h), stamp: jsonb(h.stamp) }));
      return Promise.resolve();
    },
    addProgressRecords(rs) {
      for (const r of rs) {
        if (!new RegExp(PROGRESS_RECORD_ID_PATTERN).test(r.id)) return fails(`bad record id ${r.id}`);
        if (!rowAllowed(P.prog.insert, own(r), f)) return refused('this progress record');
        if (db.t.tdevProgress.some(x => x.id === r.id)) return fails(`record ${r.id} exists`);
      }
      db.t.tdevProgress = [
        ...db.t.tdevProgress,
        ...rs.map(r => Object.freeze({ ...structuredClone(r), state: jsonb(r.state), sources: jsonb(r.sources) })),
      ];
      return Promise.resolve();
    },
    progressRecords(tenantId) {
      const seen = new Set<string>();
      const out: ProgressRecord[] = [];
      for (const r of db.t.tdevProgress.filter(x => x.tenantId === tenantId && rowAllowed(P.prog.select, own(x), f)).sort(latest))
        if (!seen.has(r.unit)) {
          seen.add(r.unit);
          out.push(r);
        }
      return Promise.resolve(out.sort((a, b) => (a.unit < b.unit ? -1 : a.unit > b.unit ? 1 : 0)));
    },
    progressHistory(tenantId, unit, limit) {
      return Promise.resolve(
        db.t.tdevProgress
          .filter(x => x.tenantId === tenantId && x.unit === unit && rowAllowed(P.prog.select, own(x), f))
          .sort(latest)
          .slice(0, limit),
      );
    },
    addBadge(b) {
      if (!new RegExp(BADGE_ID_PATTERN).test(b.id)) return fails(`bad badge id ${b.id}`);
      if (!rowAllowed(P.badge.insert, own(b), f)) return refused('this badge');
      if (
        db.t.tdevBadges.some(
          x => x.id === b.id || (x.tenantId === b.tenantId && x.personId === b.personId && x.unit === b.unit && x.criteria === b.criteria),
        )
      )
        return fails('duplicate key value violates unique constraint "tdev_badges_once"');
      db.t.tdevBadges = [...db.t.tdevBadges, Object.freeze(structuredClone(b))];
      return Promise.resolve();
    },
    badges(tenantId) {
      return Promise.resolve(
        db.t.tdevBadges
          .filter(b => b.tenantId === tenantId && rowAllowed(P.badge.select, own(b), f))
          .sort((a, b) => a.issuedAt - b.issuedAt || (a.id < b.id ? -1 : 1)),
      );
    },
    addObservation(o) {
      if (!new RegExp(OBSERVATION_ID_PATTERN).test(o.id)) return fails(`bad observation id ${o.id}`);
      if (!rowAllowed(P.obs.insert, obsRow(o), f)) return refused('this observation');
      if (db.t.tdevObservations.has(o.id)) return fails(`observation ${o.id} exists`);
      // a request starts open, unanswered, at revision 1, and nobody observes themselves (062's trigger)
      if (o.revision !== 1 || o.notes.length || o.comment !== null || o.answeredAt !== null || o.observerId === o.personId)
        return fails('an observation starts as an open request of someone else');
      db.t.tdevObservations.set(o.id, Object.freeze(structuredClone(o)));
      return Promise.resolve();
    },
    observation(id) {
      const o = db.t.tdevObservations.get(id);
      return Promise.resolve(o && rowAllowed(P.obs.select, obsRow(o), f) ? o : null);
    },
    answerObservation(o, expected) {
      const was = db.t.tdevObservations.get(o.id);
      if (!was || !P.obs.update || !rowAllowed(P.obs.update, obsRow(was), f) || was.revision !== expected) return Promise.resolve(false);
      if (!rowAllowed(P.obs.updateCheck ?? P.obs.update, obsRow(o), f)) return refused('this answer');
      const keeps: (keyof Observation)[] = [
        'tenantId',
        'personId',
        'observerId',
        'kind',
        'classId',
        'lessonAt',
        'classTitle',
        'planId',
        'planTitle',
        'rubric',
        'rubricVersion',
        'requestedAt',
      ];
      if (keeps.some(c => o[c] !== was[c]) || JSON.stringify(o.focus) !== JSON.stringify(was.focus))
        return fails('an observation keeps who and what it is about');
      if (o.revision !== expected + 1 || o.answeredAt === null) return fails('an answer moves the revision on by one, with its time');
      if (o.status === 'declined' && (o.notes.length || o.comment !== null)) return fails('a declined observation has no notes');
      db.t.tdevObservations.set(o.id, Object.freeze(structuredClone(o)));
      return Promise.resolve(true);
    },
    observations(tenantId, limit) {
      return Promise.resolve(
        [...db.t.tdevObservations.values()]
          .filter(o => o.tenantId === tenantId && rowAllowed(P.obs.select, obsRow(o), f))
          .sort((a, b) => b.requestedAt - a.requestedAt || (a.id < b.id ? 1 : -1))
          .slice(0, limit),
      );
    },
    colleagues(tenantId, ids) {
      // inst.tdev_colleagues: answered only to an active member of the teaching staff
      if (!f.holds(tenantId, TRAINERS)) return Promise.resolve([]);
      const out = [...new Set(ids)]
        .sort()
        .map(id => db.t.members.get(`${tenantId}|${id}`))
        .filter((m): m is Membership => holds(m, TRAINERS))
        .map(m => ({ personId: m.personId, displayName: db.t.names.get(`${tenantId}|${m.personId}`) ?? null, roles: [...m.roles] }));
      return Promise.resolve(out);
    },
    findColleagues(tenantId, q, limit) {
      // inst.tdev_find_colleagues: answered only to an active member of the teaching staff
      const want = q.trim().toLowerCase();
      if (!want || !f.holds(tenantId, TRAINERS)) return Promise.resolve([]);
      const name = (id: string): string | null => db.t.names.get(`${tenantId}|${id}`) ?? null;
      const out = [...db.t.members.values()]
        .filter(m => m.tenantId === tenantId && m.personId !== me && holds(m, TRAINERS))
        .filter(m => (name(m.personId) ?? '').toLowerCase().includes(want))
        .map(m => ({ personId: m.personId, displayName: name(m.personId), roles: [...m.roles] }))
        .sort((a, b) =>
          (a.displayName ?? '') < (b.displayName ?? '')
            ? -1
            : (a.displayName ?? '') > (b.displayName ?? '')
              ? 1
              : a.personId < b.personId
                ? -1
                : 1,
        )
        .slice(0, limit);
      return Promise.resolve(out);
    },
    groups(tenantId) {
      return Promise.resolve(
        db.t.tdevGroups
          .filter(g => g.tenantId === tenantId && rowAllowed(P.group.select, { tenant_id: g.tenantId, created_by: g.createdBy }, f))
          .sort((a, b) => (a.subjectKey < b.subjectKey ? -1 : a.subjectKey > b.subjectKey ? 1 : 0)),
      );
    },
    addGroup(g) {
      if (!new RegExp(PRACTICE_GROUP_ID_PATTERN).test(g.id)) return fails(`bad group id ${g.id}`);
      if (!rowAllowed(P.group.insert, { tenant_id: g.tenantId, created_by: g.createdBy }, f)) return refused('this group');
      // as `on conflict do nothing`: a subject that has a group keeps it
      if (db.t.tdevGroups.some(x => x.id === g.id || (x.tenantId === g.tenantId && x.subjectKey === g.subjectKey)))
        return Promise.resolve(false);
      db.t.tdevGroups = [...db.t.tdevGroups, Object.freeze({ ...g })];
      return Promise.resolve(true);
    },
    join(m) {
      if (!rowAllowed(P.member.insert, own(m), f)) return refused('this membership of a group');
      if (!db.t.tdevGroups.some(g => g.id === m.groupId && g.tenantId === m.tenantId)) return fails('no such group');
      if (db.t.tdevGroupMembers.some(x => x.groupId === m.groupId && x.personId === m.personId)) return Promise.resolve(false);
      db.t.tdevGroupMembers = [...db.t.tdevGroupMembers, Object.freeze({ ...m })];
      return Promise.resolve(true);
    },
    leave(tenantId, groupId) {
      const del = P.member.delete;
      const i = db.t.tdevGroupMembers.findIndex(
        x => x.tenantId === tenantId && x.groupId === groupId && x.personId === me && !!del && rowAllowed(del, own(x), f),
      );
      if (i < 0) return Promise.resolve(false);
      db.t.tdevGroupMembers = db.t.tdevGroupMembers.filter((_, j) => j !== i);
      return Promise.resolve(true);
    },
    members(tenantId, groupId) {
      return Promise.resolve(
        db.t.tdevGroupMembers
          .filter(
            x => x.tenantId === tenantId && (groupId === undefined || x.groupId === groupId) && rowAllowed(P.member.select, own(x), f),
          )
          .sort((a, b) => a.joinedAt - b.joinedAt || (a.personId < b.personId ? -1 : 1)),
      );
    },
  };
}

/**
 * Erasure (as 006_retention.sql): the person's study entries, progress records and head, badges and memberships of groups
 * go, and the observations of their own lessons; an observation they were asked for and did not answer goes too, one they
 * answered stays for the teacher observed with the observer anonymised; a group they created stays, anonymised.
 */
export function eraseTdevCommunity(
  t: CommunityTables,
  tenant: string,
  who: string,
  anon: string,
): { erased: Record<string, number>; anonymised: Record<string, number> } {
  const drop = <T>(xs: T[], gone: (x: T) => boolean): [T[], number] => {
    const kept = xs.filter(x => !gone(x));
    return [kept, xs.length - kept.length];
  };
  const erased: Record<string, number> = {};
  const anonymised: Record<string, number> = {};
  [t.tdevStudies, erased['tdev_studies']] = drop(t.tdevStudies, x => x.tenantId === tenant && x.personId === who);
  [t.tdevProgress, erased['tdev_progress']] = drop(t.tdevProgress, x => x.tenantId === tenant && x.personId === who);
  erased['tdev_progress_heads'] = t.tdevHeads.delete(k(tenant, who)) ? 1 : 0;
  [t.tdevBadges, erased['tdev_badges']] = drop(t.tdevBadges, x => x.tenantId === tenant && x.personId === who);
  [t.tdevGroupMembers, erased['tdev_group_members']] = drop(t.tdevGroupMembers, x => x.tenantId === tenant && x.personId === who);
  let gone = 0;
  let anonObs = 0;
  for (const [id, o] of [...t.tdevObservations]) {
    if (o.tenantId !== tenant) continue;
    if (o.personId === who || (o.observerId === who && o.status === 'requested')) {
      t.tdevObservations.delete(id);
      gone++;
    } else if (o.observerId === who) {
      t.tdevObservations.set(id, { ...o, observerId: anon });
      anonObs++;
    }
  }
  erased['tdev_observations'] = gone;
  anonymised['tdev_observations_observer_id'] = anonObs;
  let groups = 0;
  t.tdevGroups = t.tdevGroups.map(g => (g.tenantId === tenant && g.createdBy === who ? (groups++, { ...g, createdBy: anon }) : g));
  anonymised['tdev_practice_groups_created_by'] = groups;
  return { erased, anonymised };
}

/** The person's export (as inst.export_parts): their entries, records, head, badges, observations and memberships of groups. */
export function exportTdevCommunity(
  t: CommunityTables,
  tenant: string,
  s: string,
): Record<
  | 'tdev_studies'
  | 'tdev_progress'
  | 'tdev_progress_heads'
  | 'tdev_badges'
  | 'tdev_observations'
  | 'tdev_practice_groups'
  | 'tdev_group_members',
  Record<string, unknown>[]
> {
  const inT = (x: { tenantId: string }) => x.tenantId === tenant;
  const copy = <T extends object>(xs: Iterable<T>, keep: (x: T) => boolean): Record<string, unknown>[] =>
    [...xs].filter(keep).map(x => structuredClone(x) as unknown as Record<string, unknown>);
  return {
    tdev_studies: copy(t.tdevStudies, x => inT(x) && x.personId === s),
    tdev_progress: copy(t.tdevProgress, x => inT(x) && x.personId === s),
    tdev_progress_heads: copy(t.tdevHeads.values(), x => inT(x) && x.personId === s),
    tdev_badges: copy(t.tdevBadges, x => inT(x) && x.personId === s),
    tdev_observations: copy(t.tdevObservations.values(), x => inT(x) && (x.personId === s || x.observerId === s)),
    tdev_practice_groups: copy(t.tdevGroups, x => inT(x) && x.createdBy === s),
    tdev_group_members: copy(t.tdevGroupMembers, x => inT(x) && x.personId === s),
  };
}
