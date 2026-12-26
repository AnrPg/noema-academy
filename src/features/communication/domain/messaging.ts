/**
 * The rules of a school's conversations and announcements (plan TH1-COMM, docs/adr/082), pure.
 *
 * Conversations keep the rules of docs/SOCIAL.md (src/features/social/domain/rules.ts: the length of a message, the rate,
 * anyone may answer) and add the institution's: who may converse with whom follows what each is in the tenant (staff,
 * guardian, learner), how they are related (teaches, guards, share a class), the school's rules (MessagingRules) and, for a
 * learner under 18, the rules of every guardian of theirs (GuardianRules), the strictest winning. The answer is the rule
 * in force (RuleInForce), which the screen shows on top of the conversation.
 *
 *   staff ↔ staff                 always
 *   staff ↔ adult learner         any staff; a learner starts only when the school lets learners start
 *   staff ↔ learner under 18      the contact in force: the school's minorContact (their teachers — and the school's
 *                                 management and office — or any staff), narrowed by each guardian (teachers only, or
 *                                 none); a learner starts only when the school lets learners start; their guardians read
 *                                 it unless they opted out
 *   guardian ↔ staff              the teachers of a ward of theirs, the school's management and office
 *   guardian ↔ learner            only their own ward
 *   learner ↔ learner             when the school allows it, learners of one class, and no guardian of a minor of the two
 *                                 said no
 *   guardian ↔ guardian           never (the school's channels are announcements)
 *
 * Messages are allowed at any hour (owner's decision, phase 4): school hours bound nothing here; the recipient's quiet
 * hours hold their e-mail and push (TH1-NOT).
 */
import {
  ANNOUNCE_AUDIENCES,
  COMM_LIMITS,
  type AnnounceAudience,
  type CommRule,
  type GuardianContact,
  type MessagingRules,
  type MinorContact,
  type PairFacts,
  type PartyKind,
  type RuleInForce,
} from '../../../contracts/messaging.ts';

const STAFF_ROLES: readonly string[] = ['owner', 'admin', 'staff', 'teacher'];
/** the school's management and office: they reach every learner a teacher of theirs could */
const OFFICE_ROLES: readonly string[] = ['owner', 'admin', 'staff'];

/** What a person is for the rules: staff when they hold a staff role, else a guardian, else a learner; null: no role. */
export function partyKind(roles: readonly string[]): PartyKind | null {
  if (roles.some(r => STAFF_ROLES.includes(r))) return 'staff';
  if (roles.includes('guardian')) return 'guardian';
  if (roles.includes('learner')) return 'learner';
  return null;
}

const NARROW: Readonly<Record<MinorContact | 'none', number>> = { none: 0, teachers: 1, staff: 2 };

/** The contact in force for a minor: the school's, narrowed by each guardian (the strictest wins), and who set it. */
export function minorContact(
  school: MinorContact,
  guardians: readonly { readonly staffContact: GuardianContact }[],
): { readonly contact: MinorContact | 'none'; readonly by: 'school' | 'guardian' } {
  let contact: MinorContact | 'none' = school;
  let by: 'school' | 'guardian' = 'school';
  for (const g of guardians) {
    if (g.staffContact === 'school') continue;
    if (NARROW[g.staffContact] < NARROW[contact]) {
      contact = g.staffContact;
      by = 'guardian';
    }
  }
  return { contact, by };
}

export interface PairInput {
  readonly me: string;
  readonly other: string;
  readonly facts: PairFacts;
  readonly school: MessagingRules;
  /** the other person has written in the conversation already (docs/SOCIAL.md: anyone may answer) */
  readonly answering: boolean;
}

/**
 * The rule in force between me and the other, and whether I may write to them now. Observers: the guardians of the minor
 * of a staff–minor conversation who did not opt out.
 */
export function ruleInForce(p: PairInput): RuleInForce {
  const f = p.facts;
  const base = { guardianSees: false, observers: [] as string[], outsideSchoolHours: 'allowed' as const };
  const no = (code: RuleInForce['code'], rule: CommRule, extra: Partial<RuleInForce> = {}): RuleInForce => ({
    ...base,
    code,
    allowed: false,
    rule,
    ...extra,
  });
  if (p.me === p.other) return no('none', 'self');
  const mine = partyKind(f.myRoles);
  const theirs = partyKind(f.otherRoles);
  if (!mine || !theirs) return no('none', 'not_member');

  if (mine === 'staff' && theirs === 'staff') return { ...base, code: 'staff', allowed: true };

  if ((mine === 'staff' && theirs === 'learner') || (mine === 'learner' && theirs === 'staff')) {
    const iAmStaff = mine === 'staff';
    const staffRoles = iAmStaff ? f.myRoles : f.otherRoles;
    const teaches = iAmStaff ? f.iTeachOther : f.otherTeachesMe;
    const office = staffRoles.some(r => OFFICE_ROLES.includes(r));
    const learnerStarts = !iAmStaff && !p.answering && !p.school.learnersMayStart;
    const minor = iAmStaff ? f.otherMinor : f.meMinor;
    if (!minor) {
      if (learnerStarts) return no('adult', 'learners_may_not_start');
      return { ...base, code: 'adult', allowed: true };
    }
    const learnerId = iAmStaff ? p.other : p.me;
    const guardians = f.guardians.filter(g => g.wardId === learnerId);
    const { contact, by } = minorContact(p.school.minorContact, guardians);
    const observers = guardians.filter(g => g.sees).map(g => g.guardianId);
    const minorBase = { contact, by, guardianSees: observers.length > 0, observers };
    if (contact === 'none') return no('minor', 'minor_no_staff', minorBase);
    if (contact === 'teachers' && !teaches && !office) return no('minor', 'minor_teachers_only', minorBase);
    if (learnerStarts) return no('minor', 'learners_may_not_start', minorBase);
    return { ...base, ...minorBase, code: 'minor', allowed: true };
  }

  if ((mine === 'guardian' && theirs === 'staff') || (mine === 'staff' && theirs === 'guardian')) {
    const staffRoles = mine === 'staff' ? f.myRoles : f.otherRoles;
    const teachesWard = mine === 'staff' ? f.iTeachOthersWard : f.otherTeachesMyWard;
    if (teachesWard || staffRoles.some(r => OFFICE_ROLES.includes(r))) return { ...base, code: 'guardian', allowed: true };
    return no('guardian', 'no_relation');
  }

  if ((mine === 'guardian' && theirs === 'learner') || (mine === 'learner' && theirs === 'guardian')) {
    return f.iGuardOther || f.otherGuardsMe ? { ...base, code: 'guardian', allowed: true } : no('guardian', 'no_relation');
  }

  if (mine === 'learner' && theirs === 'learner') {
    if (!p.school.learnersMayMessageLearners) return no('peers', 'peers_off');
    if (!f.shareClass) return no('peers', 'no_relation');
    const minors = new Set([...(f.meMinor ? [p.me] : []), ...(f.otherMinor ? [p.other] : [])]);
    if (f.guardians.some(g => minors.has(g.wardId) && !g.peers)) return no('peers', 'minor_peers_off', { by: 'guardian' });
    return { ...base, code: 'peers', allowed: true };
  }

  return no('none', 'no_relation');
}

/** The learner under 18 of a staff–minor pair (their guardians may read the conversation), else null. */
export function minorOfPair(me: string, other: string, f: PairFacts): string | null {
  const mine = partyKind(f.myRoles);
  const theirs = partyKind(f.otherRoles);
  if (mine === 'staff' && theirs === 'learner' && f.otherMinor) return other;
  if (mine === 'learner' && theirs === 'staff' && f.meMinor) return me;
  return null;
}

/** The key of a pair's one conversation: the two ids in order. */
export const pairOf = (x: string, y: string): readonly [string, string] => (x < y ? [x, y] : [y, x]);

/* ── announcements ─────────────────────────────────────────────────────────────────────────────────────────────────── */

/** An announcement's audience as kept: the known ones, once each, in ANNOUNCE_AUDIENCES order; null when empty. */
export function cleanAudience(raw: readonly string[]): AnnounceAudience[] | null {
  const out = ANNOUNCE_AUDIENCES.filter(a => raw.includes(a));
  return out.length ? out : null;
}

/** Why a scheduled time is refused (null: fine): in the past (less than a minute ahead) or more than a year ahead. */
export function sendAtProblem(at: number, now: number): CommRule | null {
  if (at < now + COMM_LIMITS.minAheadMs) return 'send_at_past';
  if (at > now + COMM_LIMITS.maxAheadMs) return 'send_at_far';
  return null;
}

/** An announcement's title or text as kept, or null when empty or too long. */
export function cleanText(raw: string, max: number): string | null {
  const t = raw.replace(/\r\n?/g, '\n').trim();
  return t.length >= 1 && t.length <= max ? t : null;
}
