/**
 * Applications and the waitlist (plan S1-ENR, docs/adr/077). Pure.
 *
 *   submitted ──offer──▶ offered ──(the family accepts the invitation)──▶ enrolled
 *   submitted | waitlisted ──waitlist──▶ waitlisted (the line is the order they joined it)
 *   submitted | waitlisted | offered ──decline──▶ declined
 *   offered ──(the offer runs out)──▶ lapsed
 *
 * An intake has places; an offer takes one until it is accepted or lapses. When a place frees up, the first on the
 * waitlist is offered it.
 */
import {
  isFinalApplication,
  type Application,
  type ApplicationDecision,
  type ApplicationStatus,
  type EnrolRule,
  type Intake,
} from '../../../contracts/enrolment.ts';

export type Decided =
  { readonly ok: true; readonly to: ApplicationStatus } | { readonly ok: false; readonly rule: EnrolRule; readonly message: string };

/** What a decision does to an application, given the places free in its intake now. */
export function decide(a: Pick<Application, 'status'>, decision: ApplicationDecision, free: number): Decided {
  if (isFinalApplication(a.status))
    return { ok: false, rule: 'application_closed', message: `This application is ${a.status} already: it takes no more decisions.` };
  if (decision === 'decline') return { ok: true, to: 'declined' };
  if (decision === 'waitlist') {
    if (a.status === 'waitlisted')
      return { ok: false, rule: 'already_waitlisted', message: 'This application is on the waitlist already.' };
    if (a.status === 'offered')
      return {
        ok: false,
        rule: 'application_closed',
        message: 'A place is offered to this family already: take the offer back (decline) first.',
      };
    return { ok: true, to: 'waitlisted' };
  }
  if (a.status === 'offered') return { ok: false, rule: 'application_closed', message: 'A place is offered to this family already.' };
  if (free <= 0)
    return { ok: false, rule: 'no_place', message: 'No place is free in this intake: put the application on the waitlist instead.' };
  return { ok: true, to: 'offered' };
}

/** Whether an offer has run out at `now`. */
export const offerLapsed = (a: Pick<Application, 'status' | 'offerExpiresAt'>, now: number): boolean =>
  a.status === 'offered' && a.offerExpiresAt !== null && a.offerExpiresAt <= now;

/** The waitlist of an intake, first in line first (the time it joined, then its id). */
export function waitlist(apps: readonly Application[], intakeId: string): Application[] {
  return apps
    .filter(a => a.intakeId === intakeId && a.status === 'waitlisted')
    .sort((x, y) => (x.waitlistedAt ?? 0) - (y.waitlistedAt ?? 0) || x.id.localeCompare(y.id));
}

/** The free places of an intake: its places less the running enrolments in it and the open offers. */
export const freePlaces = (i: Pick<Intake, 'places'>, taken: number): number => Math.max(0, i.places - taken);
