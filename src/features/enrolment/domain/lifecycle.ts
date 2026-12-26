/**
 * The enrolment lifecycle as a state machine (plan S1-ENR, docs/adr/077). Pure: the application loads the enrolment and
 * the classes, asks here, and keeps what the answer says.
 *
 *   active ──suspend──▶ suspended ──resume──▶ active
 *   active | suspended ──withdraw──▶ withdrawn
 *   active ──graduate──▶ graduated
 *   active ──transfer──▶ transferred (to another part of the school: a new enrolment continues it; out: it ends)
 *   active ──change_section──▶ moved (a new enrolment in the other section continues it)
 *   withdrawn | graduated | transferred | moved | dropped ──archive──▶ archived
 *   (a course section's enrolment is dropped by enrol.drop_section, U1-PROG: domain/registration.ts)
 *
 * Every change needs a reason. Anything else is refused with a rule that says, in plain words, why and what to do instead
 * (`inst.enrol.problem.<rule>`, i18n/inst-enrol; the English here is the error's message).
 */
import {
  isRunning,
  type Enrolment,
  type EnrolmentState,
  type EnrolRule,
  type LifecycleAction,
  ENROL_LIMITS,
} from '../../../contracts/enrolment.ts';

export type Transition =
  | { readonly ok: true; readonly to: EnrolmentState; readonly ends: boolean; readonly continues: boolean }
  | { readonly ok: false; readonly rule: EnrolRule; readonly message: string };

const STATE_WORDS: Readonly<Record<EnrolmentState, string>> = {
  active: 'active',
  suspended: 'suspended',
  withdrawn: 'withdrawn',
  graduated: 'graduated',
  transferred: 'transferred',
  moved: 'moved to another section',
  dropped: 'dropped',
  archived: 'archived',
};
const ACTION_WORDS: Readonly<Record<LifecycleAction, string>> = {
  suspend: 'suspended',
  resume: 'resumed',
  withdraw: 'withdrawn',
  graduate: 'graduated',
  transfer: 'transferred',
  change_section: 'moved to another section',
  archive: 'archived',
};

const refuse = (rule: EnrolRule, message: string): Transition => ({ ok: false, rule, message });
const go = (to: EnrolmentState, continues = false): Transition => ({ ok: true, to, ends: !isRunning(to), continues });

/** A reason as kept: trimmed, one to ENROL_LIMITS.maxReason characters; null when there is none. */
export function cleanReason(reason: string | undefined): string | null {
  const r = (reason ?? '').replace(/\s+/g, ' ').trim();
  return r.length ? r.slice(0, ENROL_LIMITS.maxReason) : null;
}

/**
 * What `action` does to an enrolment in state `from` (of a person with role `role`): the state it goes to, or the rule
 * that refuses it. `toInside`: a transfer to a class of this school (a new enrolment continues it).
 */
export function transition(
  e: Pick<Enrolment, 'state' | 'role'>,
  action: LifecycleAction,
  reason: string | undefined,
  toInside = false,
): Transition {
  if (e.role !== 'learner') return refuse('not_learner', `Only a learner's enrolment has this lifecycle; this one is a ${e.role}'s.`);
  if (cleanReason(reason) === null) return refuse('reason_missing', 'Say why: every change of an enrolment needs a reason.');
  const from = e.state;
  const doing = ACTION_WORDS[action];
  if (from === 'archived') return refuse('archived', 'This enrolment is archived: nothing in it changes any more.');
  if (!isRunning(from)) {
    if (action === 'archive') return go('archived');
    return refuse(
      'ended',
      `This enrolment has ended (${STATE_WORDS[from]}), so it can't be ${doing}. Enrol the learner again if they come back.`,
    );
  }
  switch (action) {
    case 'archive':
      return refuse(
        'still_running',
        `This enrolment is still ${STATE_WORDS[from]}: withdraw, graduate or transfer the learner before it is archived.`,
      );
    case 'suspend':
      return from === 'suspended' ? refuse('already_suspended', 'This enrolment is suspended already.') : go('suspended');
    case 'resume':
      return from === 'suspended'
        ? go('active')
        : refuse('not_suspended', `Only a suspended enrolment can be resumed; this one is ${STATE_WORDS[from]}.`);
    case 'withdraw':
      return go('withdrawn');
    case 'graduate':
    case 'transfer':
    case 'change_section':
      if (from === 'suspended')
        return refuse('suspended_first', `A suspended enrolment can't be ${doing}: resume it first, then try again.`);
      if (action === 'graduate') return go('graduated');
      if (action === 'transfer') return go('transferred', toInside);
      return go('moved', true);
  }
}

/** The actions an enrolment allows now (for the screens: the buttons that are not greyed out). */
export function allowedActions(e: Pick<Enrolment, 'state' | 'role'>): LifecycleAction[] {
  const all: LifecycleAction[] = ['suspend', 'resume', 'withdraw', 'graduate', 'transfer', 'change_section', 'archive'];
  return all.filter(a => transition(e, a, 'x').ok);
}

/**
 * A change of section stays within one part of the school: both classes' units under the same parent. A class not placed
 * in the tree is not held to it (the school has not drawn its parts there). Null: allowed.
 */
export function sectionProblem(
  fromClassId: string | null,
  toClassId: string,
  fromParent: string | null | undefined,
  toParent: string | null | undefined,
): { rule: EnrolRule; message: string } | null {
  if (fromClassId === toClassId) return { rule: 'same_class', message: 'The learner is in that class already.' };
  if (fromParent && toParent && fromParent !== toParent)
    return {
      rule: 'other_part',
      message: 'The two classes are in different parts of the school: transfer the learner instead of changing their section.',
    };
  return null;
}

/** A suspension's end must lie ahead. */
export function untilProblem(until: number | undefined, now: number): { rule: EnrolRule; message: string } | null {
  return until !== undefined && until <= now ? { rule: 'until_past', message: 'A suspension ends in the future, not in the past.' } : null;
}
