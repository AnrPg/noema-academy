/**
 * MessagingStore in memory, as cloud/sql/institutions/048_messaging.sql: the generated row rules (policyOf, with
 * inConversation, announcedTo and sendsAnnouncement answered below as inst.person_in_conversation,
 * inst.person_announced_to and inst.person_sends_announcement do), the
 * unique pair of a conversation, the forward-only read mark, and the security-definer answers inst.comm_audience and
 * inst.comm_pair_facts worked out from the tables. Its tables live in the memory tenancy's
 * (src/adapters/memory/tenancy.ts), so a unit of work's rollback undoes them.
 */
import { policyOf, rowAllowed, type Relation, type RowFacts } from '../../contracts/authz.ts';
import type { Membership } from '../../contracts/tenancy.ts';
import type { Enrolment } from '../../contracts/enrolment.ts';
import type { ClassSpace } from '../../contracts/classroom.ts';
import type { ClassStaff, OrgUnit, UnitRole } from '../../contracts/school.ts';
import type { UnderAge } from '../../contracts/consent.ts';
import type { RelationTuple } from '../../ports/access.ts';
import {
  DEFAULT_GUARDIAN_RULES,
  type Announcement,
  type AnnounceTarget,
  type Conversation,
  type GuardianRules,
  type Message,
  type MessagingRules,
  type PairFacts,
} from '../../contracts/messaging.ts';
import type { Audience, DueAnnouncement, DueAnnouncements, MessagingStore } from '../../ports/messaging.ts';
import { descendantsOf } from './school.ts';
import type { FeatureSwitch } from '../../contracts/features.ts';
import { featureKey } from './features.ts';

export interface Recipient {
  readonly tenantId: string;
  readonly announcementId: string;
  readonly personId: string;
  readonly publishedBy: string;
}
export interface ReadMark {
  readonly tenantId: string;
  readonly conversationId: string;
  readonly personId: string;
  readonly readAt: number;
}

export interface MessagingTables {
  announcements: Map<string, Announcement>;
  announcementRecipients: Recipient[];
  conversations: Map<string, Conversation>;
  conversationMessages: Message[];
  /** key: conversation \u0000 person */
  conversationReads: Map<string, ReadMark>;
  messagingRules: Map<string, MessagingRules>;
  /** key: tenant \u0000 guardian \u0000 ward */
  guardianRules: Map<string, GuardianRules>;
  /** the worker's tries of a scheduled announcement after a passing error (inst.announcements attempts, retry_at) */
  announcementRetries: Map<string, { readonly attempts: number; readonly retryAt: number }>;
}

/** What the answers read besides the messaging tables (the memory tenancy's). */
interface World extends MessagingTables {
  members: Map<string, Membership>;
  relations: RelationTuple[];
  underAge: Map<string, UnderAge>;
  enrolments: Enrolment[];
  spaces: Map<string, ClassSpace>;
  classStaff: ClassStaff[];
  orgUnits: Map<string, OrgUnit>;
  unitRoles: UnitRole[];
}

export const emptyMessagingTables = (): MessagingTables => ({
  announcements: new Map(),
  announcementRecipients: [],
  conversations: new Map(),
  conversationMessages: [],
  conversationReads: new Map(),
  messagingRules: new Map(),
  guardianRules: new Map(),
  announcementRetries: new Map(),
});

export const copyMessagingTables = (t: MessagingTables): MessagingTables => ({
  announcements: new Map(t.announcements),
  announcementRecipients: [...t.announcementRecipients],
  conversations: new Map(t.conversations),
  conversationMessages: [...t.conversationMessages],
  conversationReads: new Map(t.conversationReads),
  messagingRules: new Map(t.messagingRules),
  guardianRules: new Map(t.guardianRules),
  announcementRetries: new Map(t.announcementRetries),
});

const STAFF = ['owner', 'admin', 'staff', 'teacher'];
const gKey = (tenant: string, guardian: string, ward: string): string => `${tenant}\u0000${guardian}\u0000${ward}`;
const refused = (what: string): Promise<never> => Promise.reject(new Error(`row-level security refuses ${what}`));

const active = (w: World, tenant: string, person: string): Membership | null => {
  const m = w.members.get(`${tenant}|${person}`);
  return m && m.status === 'active' ? m : null;
};
const related = (w: World, tenant: string, subject: string, relation: Relation, object: string): boolean =>
  w.relations.some(r => r.tenantId === tenant && r.subjectId === subject && r.relation === relation && r.objectId === object);
const guardianRulesOf = (w: World, tenant: string, guardian: string, ward: string) =>
  w.guardianRules.get(gKey(tenant, guardian, ward)) ?? { tenantId: tenant, guardianId: guardian, wardId: ward, ...DEFAULT_GUARDIAN_RULES };

/** inst.person_in_conversation: one of its two (an active member), or a watching guardian of its minor */
export function inConversationFor(db: { t: World }, person: string): NonNullable<RowFacts['inConversation']> {
  return (tenant, id, party) => {
    const c = db.t.conversations.get(id);
    if (!c || c.tenantId !== tenant || !active(db.t, tenant, person)) return false;
    if (c.partyA === person || c.partyB === person) return true;
    if (party || c.minorId === null) return false;
    return related(db.t, tenant, person, 'guardian_of', c.minorId) && guardianRulesOf(db.t, tenant, person, c.minorId).sees;
  };
}

/** inst.person_announced_to: the announcement reached the person (an active member) */
export function announcedToFor(db: { t: World }, person: string): NonNullable<RowFacts['announcedTo']> {
  return (tenant, id) =>
    !!active(db.t, tenant, person) &&
    db.t.announcementRecipients.some(r => r.tenantId === tenant && r.announcementId === id && r.personId === person);
}

/**
 * inst.person_sends_announcement: the announcement is scheduled or going now, and the person (an active member) made it,
 * manages the tenant, may announce in its unit or teaches its class
 */
export function sendsAnnouncementIn(w: World, tenant: string, id: string, f: RowFacts): boolean {
  const a = w.announcements.get(id);
  if (!a || a.tenantId !== tenant || (a.status !== 'scheduled' && a.status !== 'published') || !f.holds(tenant)) return false;
  return (
    a.createdBy === f.person ||
    f.holds(tenant, ['owner', 'admin']) ||
    (a.unitId !== null && f.mayInUnit(tenant, a.unitId, 'announcement.publish')) ||
    (a.classId !== null && f.inClass(tenant, a.classId, true))
  );
}

/** the classes a learner is in now, and the people who teach each class (inst.comm_* in 048) */
const learnerClasses = (w: World, tenant: string, person: string): string[] =>
  w.enrolments
    .filter(e => e.tenantId === tenant && e.personId === person && e.role === 'learner' && e.classId !== null && e.until === null)
    .map(e => e.classId as string);
const teachersOf = (w: World, tenant: string, classId: string): string[] => {
  const c = w.spaces.get(classId);
  return [
    ...(c && c.tenantId === tenant ? [c.createdBy] : []),
    ...w.enrolments
      .filter(e => e.tenantId === tenant && e.classId === classId && e.role === 'teacher' && e.until === null)
      .map(e => e.personId),
    ...w.classStaff.filter(s => s.tenantId === tenant && s.classId === classId && s.role === 'coteacher').map(s => s.personId),
  ];
};
const teaches = (w: World, tenant: string, teacher: string, learner: string): boolean =>
  related(w, tenant, teacher, 'teacher_of', learner) ||
  learnerClasses(w, tenant, learner).some(c => teachersOf(w, tenant, c).includes(teacher));
const wardsOf = (w: World, tenant: string, guardian: string): string[] =>
  w.relations.filter(r => r.tenantId === tenant && r.subjectId === guardian && r.relation === 'guardian_of').map(r => r.objectId);
const guardiansOf = (w: World, tenant: string, ward: string): string[] =>
  w.relations
    .filter(r => r.tenantId === tenant && r.objectId === ward && r.relation === 'guardian_of' && !!active(w, tenant, r.subjectId))
    .map(r => r.subjectId);
/** a learner under 18: a learner (no staff role) marked under age, or with an active guardian in the tenant */
const minor = (w: World, tenant: string, person: string, today: string): boolean => {
  const m = active(w, tenant, person);
  if (!m || !m.roles.includes('learner') || m.roles.some(r => STAFF.includes(r))) return false;
  const u = w.underAge.get(`${tenant}|${person}`);
  return (!!u && (u.adultOn === null || u.adultOn > today)) || guardiansOf(w, tenant, person).length > 0;
};

/** inst.comm_pair_facts */
export function pairFactsIn(w: World, tenant: string, me: string, other: string, today: string): PairFacts {
  const mine = active(w, tenant, me);
  const theirs = active(w, tenant, other);
  const meMinor = minor(w, tenant, me, today);
  const otherMinor = minor(w, tenant, other, today);
  const minors = [...(meMinor ? [me] : []), ...(otherMinor ? [other] : [])];
  const share = learnerClasses(w, tenant, me);
  return {
    myRoles: mine ? mine.roles : [],
    otherRoles: theirs ? theirs.roles : [],
    iTeachOther: teaches(w, tenant, me, other),
    otherTeachesMe: teaches(w, tenant, other, me),
    shareClass: learnerClasses(w, tenant, other).some(c => share.includes(c)),
    iGuardOther: related(w, tenant, me, 'guardian_of', other),
    otherGuardsMe: related(w, tenant, other, 'guardian_of', me),
    iTeachOthersWard: wardsOf(w, tenant, other).some(x => teaches(w, tenant, me, x)),
    otherTeachesMyWard: wardsOf(w, tenant, me).some(x => teaches(w, tenant, other, x)),
    meMinor,
    otherMinor,
    guardians: minors.flatMap(ward =>
      guardiansOf(w, tenant, ward).map(g => {
        const r = guardianRulesOf(w, tenant, g, ward);
        return { guardianId: g, wardId: ward, staffContact: r.staffContact, peers: r.peers, sees: r.sees };
      }),
    ),
  };
}

/** inst.comm_audience: who an announcement to `target` reaches now (active members), staff first, then learners, guardians */
export function audienceIn(w: World, target: AnnounceTarget, max: number): Audience {
  const t = target.tenantId;
  const isActive = (p: string): boolean => !!active(w, t, p);
  const members = [...w.members.values()].filter(m => m.tenantId === t && m.status === 'active');
  let classes: string[];
  let units: string[] = [];
  if (target.scope === 'class') classes = target.classId ? [target.classId] : [];
  else if (target.scope === 'unit' && target.unitId) {
    units = descendantsOf({ t: w }, t, target.unitId).map(s => s.unitId);
    classes = units.map(u => w.orgUnits.get(u)?.classId ?? null).filter((c): c is string => c !== null);
  } else classes = [...w.spaces.values()].filter(c => c.tenantId === t).map(c => c.id);
  const school = target.scope === 'school';
  const staff = new Set<string>();
  const learners = new Set<string>();
  const guardians = new Set<string>();
  if (target.audience.includes('staff')) {
    if (school) for (const m of members) if (m.roles.some(r => STAFF.includes(r))) staff.add(m.personId);
    for (const c of school ? [] : classes) for (const p of teachersOf(w, t, c)) if (isActive(p)) staff.add(p);
    for (const r of w.unitRoles)
      if (r.tenantId === t && r.revokedAt === null && units.includes(r.unitId) && isActive(r.personId)) staff.add(r.personId);
  }
  const inScope = new Set<string>();
  if (school) for (const m of members) if (m.roles.includes('learner')) inScope.add(m.personId);
  for (const e of w.enrolments)
    if (
      e.tenantId === t &&
      e.role === 'learner' &&
      e.until === null &&
      e.classId !== null &&
      classes.includes(e.classId) &&
      isActive(e.personId)
    )
      inScope.add(e.personId);
  if (target.audience.includes('learners')) for (const p of inScope) if (!staff.has(p)) learners.add(p);
  if (target.audience.includes('guardians'))
    for (const r of w.relations)
      if (r.tenantId === t && r.relation === 'guardian_of' && inScope.has(r.objectId) && isActive(r.subjectId))
        if (!staff.has(r.subjectId) && !learners.has(r.subjectId)) guardians.add(r.subjectId);
  const cut = (s: Set<string>, room: number): string[] => [...s].sort().slice(0, Math.max(0, room));
  const a = cut(staff, max + 1);
  const b = cut(learners, max + 1 - a.length);
  const c = cut(guardians, max + 1 - a.length - b.length);
  return { staff: a, learners: b, guardians: c };
}

export function messagingFor(db: { t: World }, f: RowFacts): MessagingStore {
  const P = {
    ann: policyOf('announcements'),
    rcp: policyOf('announcement_recipients'),
    conv: policyOf('conversations'),
    msg: policyOf('conversation_messages'),
    read: policyOf('conversation_reads'),
    rules: policyOf('messaging_rules'),
    guard: policyOf('guardian_messaging_rules'),
  };
  const me = f.person ?? '';
  const annRow = (a: Pick<Announcement, 'id' | 'tenantId' | 'unitId' | 'classId' | 'createdBy' | 'updatedBy'>) => ({
    id: a.id,
    tenant_id: a.tenantId,
    unit_id: a.unitId,
    class_id: a.classId,
    created_by: a.createdBy,
    updated_by: a.updatedBy,
  });
  const convRow = (c: Conversation) => ({
    id: c.id,
    tenant_id: c.tenantId,
    party_a: c.partyA,
    party_b: c.partyB,
    created_by: c.createdBy,
  });
  const msgRow = (m: Message) => ({ tenant_id: m.tenantId, conversation_id: m.conversationId, author_id: m.authorId });
  const seeAnn = (a: Announcement | undefined): a is Announcement => !!a && rowAllowed(P.ann.select, annRow(a), f);
  const seeConv = (c: Conversation | undefined): c is Conversation => !!c && rowAllowed(P.conv.select, convRow(c), f);
  const seeMsg = (m: Message): boolean => rowAllowed(P.msg.select, msgRow(m), f);
  const newest =
    <T extends { id: string }>(at: (x: T) => number) =>
    (a: T, b: T) =>
      at(b) - at(a) || b.id.localeCompare(a.id);
  const after =
    <T extends { id: string }>(at: (x: T) => number, before?: { at: number; id: string }) =>
    (x: T) =>
      !before || at(x) < before.at || (at(x) === before.at && x.id < before.id);

  return {
    addAnnouncement(a) {
      if (!rowAllowed(P.ann.insert, annRow(a), f)) return refused('an announcement');
      if (db.t.announcements.has(a.id)) return Promise.reject(new Error('duplicate announcement'));
      db.t.announcements.set(a.id, a);
      return Promise.resolve();
    },
    announcement(tenantId, id) {
      const a = db.t.announcements.get(id);
      return Promise.resolve(seeAnn(a) && a.tenantId === tenantId ? a : null);
    },
    announcements(tenantId, q) {
      const received = new Set(
        db.t.announcementRecipients.filter(r => r.tenantId === tenantId && r.personId === me).map(r => r.announcementId),
      );
      const both = q.received === undefined && q.managed === undefined;
      const manages = (a: Announcement): boolean => rowAllowed(P.ann.update ?? { any: [] }, annRow(a), f);
      return Promise.resolve(
        [...db.t.announcements.values()]
          .filter(a => a.tenantId === tenantId && seeAnn(a))
          .filter(a => both || (q.received === true && received.has(a.id)) || (q.managed === true && manages(a)))
          .filter(after(a => a.sendAt, q.before))
          .sort(newest(a => a.sendAt))
          .slice(0, q.limit),
      );
    },
    saveAnnouncement(a, expected) {
      const was = db.t.announcements.get(a.id);
      if (
        !was ||
        was.revision !== expected ||
        !rowAllowed(P.ann.update ?? { any: [] }, annRow(was), f) ||
        !rowAllowed(P.ann.updateCheck ?? { any: [] }, annRow(a), f)
      )
        return Promise.resolve(false);
      db.t.announcements.set(a.id, a);
      return Promise.resolve(true);
    },
    audience(target, max) {
      const row = { id: '', tenant_id: target.tenantId, unit_id: target.unitId, class_id: target.classId, created_by: me, updated_by: me };
      if (!rowAllowed(P.ann.insert, row, f)) return refused('an audience');
      return Promise.resolve(audienceIn(db.t, target, max));
    },
    addRecipients(tenantId, announcementId, personIds, publishedBy) {
      if (!rowAllowed(P.rcp.insert, { tenant_id: tenantId, announcement_id: announcementId, published_by: publishedBy }, f))
        return refused('recipients');
      const had = new Set(db.t.announcementRecipients.filter(r => r.announcementId === announcementId).map(r => r.personId));
      for (const personId of new Set(personIds))
        if (!had.has(personId)) db.t.announcementRecipients.push({ tenantId, announcementId, personId, publishedBy });
      return Promise.resolve();
    },

    pairFacts(tenantId, otherId, today) {
      if (!active(db.t, tenantId, me)) return refused('pair facts');
      return Promise.resolve(pairFactsIn(db.t, tenantId, me, otherId, today));
    },
    conversationOf(tenantId, a, b) {
      const [x, y] = a < b ? [a, b] : [b, a];
      const c = [...db.t.conversations.values()].find(c => c.tenantId === tenantId && c.partyA === x && c.partyB === y);
      return Promise.resolve(seeConv(c) ? c : null);
    },
    conversation(tenantId, id) {
      const c = db.t.conversations.get(id);
      return Promise.resolve(seeConv(c) && c.tenantId === tenantId ? c : null);
    },
    conversations(tenantId, q) {
      return Promise.resolve(
        [...db.t.conversations.values()]
          .filter(c => c.tenantId === tenantId && seeConv(c))
          .filter(after(c => c.lastMessageAt, q.before))
          .sort(newest(c => c.lastMessageAt))
          .slice(0, q.limit),
      );
    },
    addConversation(c) {
      if (!rowAllowed(P.conv.insert, convRow(c), f)) return refused('a conversation');
      if ([...db.t.conversations.values()].some(x => x.tenantId === c.tenantId && x.partyA === c.partyA && x.partyB === c.partyB))
        return Promise.resolve(false);
      db.t.conversations.set(c.id, c);
      return Promise.resolve(true);
    },
    saveConversation(c, expected) {
      const was = db.t.conversations.get(c.id);
      if (!was || was.revision !== expected || !rowAllowed(P.conv.update ?? { any: [] }, convRow(was), f)) return Promise.resolve(false);
      db.t.conversations.set(c.id, c);
      return Promise.resolve(true);
    },
    addMessage(m) {
      if (!rowAllowed(P.msg.insert, msgRow(m), f)) return refused('a message');
      db.t.conversationMessages.push(m);
      return Promise.resolve();
    },
    messages(tenantId, conversationId, q) {
      return Promise.resolve(
        db.t.conversationMessages
          .filter(m => m.tenantId === tenantId && m.conversationId === conversationId && seeMsg(m))
          .filter(after(m => m.createdAt, q.before))
          .sort(newest(m => m.createdAt))
          .slice(0, q.limit),
      );
    },
    sentSince(tenantId, since) {
      return Promise.resolve(
        db.t.conversationMessages.filter(m => m.tenantId === tenantId && m.authorId === me && m.createdAt >= since).length,
      );
    },
    authors(tenantId, conversationId) {
      return Promise.resolve([
        ...new Set(
          db.t.conversationMessages
            .filter(m => m.tenantId === tenantId && m.conversationId === conversationId && seeMsg(m))
            .map(m => m.authorId),
        ),
      ]);
    },
    readMarks(tenantId, ids) {
      const out = new Map<string, number>();
      for (const id of ids) {
        const r = db.t.conversationReads.get(`${id}\u0000${me}`);
        if (r && r.tenantId === tenantId) out.set(id, r.readAt);
      }
      return Promise.resolve(out);
    },
    unread(tenantId, ids) {
      const out = new Map<string, number>();
      for (const id of ids) {
        const mark = db.t.conversationReads.get(`${id}\u0000${me}`)?.readAt ?? -1;
        out.set(
          id,
          db.t.conversationMessages.filter(
            m => m.tenantId === tenantId && m.conversationId === id && m.authorId !== me && m.createdAt > mark && seeMsg(m),
          ).length,
        );
      }
      return Promise.resolve(out);
    },
    markRead(tenantId, conversationId, at) {
      const row = { tenant_id: tenantId, conversation_id: conversationId, person_id: me };
      if (!rowAllowed(P.read.insert, row, f)) return refused('a read mark');
      const k = `${conversationId}\u0000${me}`;
      const was = db.t.conversationReads.get(k);
      db.t.conversationReads.set(k, { tenantId, conversationId, personId: me, readAt: Math.max(at, was?.readAt ?? 0) });
      return Promise.resolve();
    },

    rules(tenantId) {
      const r = db.t.messagingRules.get(tenantId);
      return Promise.resolve(r && rowAllowed(P.rules.select, { tenant_id: tenantId }, f) ? r : null);
    },
    saveRules(r, expected) {
      const was = db.t.messagingRules.get(r.tenantId);
      const row = { tenant_id: r.tenantId, updated_by: r.updatedBy };
      if ((was?.revision ?? 0) !== expected || !rowAllowed(was ? (P.rules.updateCheck ?? P.rules.insert) : P.rules.insert, row, f))
        return Promise.resolve(false);
      db.t.messagingRules.set(r.tenantId, r);
      return Promise.resolve(true);
    },
    guardianRules(tenantId) {
      return Promise.resolve(
        [...db.t.guardianRules.values()].filter(g => g.tenantId === tenantId && g.guardianId === me && f.holds(tenantId)),
      );
    },
    setGuardianRules(r) {
      const row = { tenant_id: r.tenantId, guardian_id: r.guardianId, ward_id: r.wardId };
      if (!rowAllowed(P.guard.insert, row, f)) return refused('guardian rules');
      db.t.guardianRules.set(gKey(r.tenantId, r.guardianId, r.wardId), r);
      return Promise.resolve();
    },
  };
}

/** The worker's due announcements over the memory tenancy's tables (inst.comm_due_announcements, inst.comm_announcement_failed). */
/** What the worker's queue reads besides the messaging tables: the switches (inst.comm_due_announcements). */
export interface DueAnnouncementsWorld extends MessagingTables {
  featureSwitches: Map<string, FeatureSwitch>;
  platformSettings: Map<string, unknown>;
}

export function memoryDueAnnouncementsOver(db: { t: DueAnnouncementsWorld }): DueAnnouncements {
  const at = (a: Announcement): number => db.t.announcementRetries.get(a.id)?.retryAt ?? a.sendAt;
  const commOn = (tenant: string): boolean =>
    db.t.platformSettings.get('comm.enabled') !== false && db.t.featureSwitches.get(featureKey(tenant, 'comm'))?.enabled !== false;
  return {
    due(now, limit) {
      return Promise.resolve(
        [...db.t.announcements.values()]
          .filter(a => a.status === 'scheduled' && at(a) <= now && commOn(a.tenantId))
          .sort((a, b) => at(a) - at(b) || a.id.localeCompare(b.id))
          .slice(0, Math.max(1, Math.min(limit, 500)))
          .map((a): DueAnnouncement => ({
            tenantId: a.tenantId,
            id: a.id,
            createdBy: a.createdBy,
            attempts: db.t.announcementRetries.get(a.id)?.attempts ?? 0,
          })),
      );
    },
    retry(tenantId, id, when, retryAt) {
      const a = db.t.announcements.get(id);
      if (a && a.tenantId === tenantId && a.status === 'scheduled') {
        db.t.announcementRetries.set(id, { attempts: (db.t.announcementRetries.get(id)?.attempts ?? 0) + 1, retryAt });
        db.t.announcements.set(id, { ...a, updatedAt: when });
      }
      return Promise.resolve();
    },
    failed(tenantId, id, at) {
      const a = db.t.announcements.get(id);
      if (a && a.tenantId === tenantId && a.status === 'scheduled')
        db.t.announcements.set(id, { ...a, status: 'failed', updatedAt: at, revision: a.revision + 1 });
      return Promise.resolve();
    },
  };
}
