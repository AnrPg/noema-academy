/**
 * Where a notification leads, and what it is about (phase-2 review R2-S3-06, docs/adr/033): one map from a kind and its
 * ids to an address of the institution screens (`#/inst/…`), used by the inbox (comm.get_notifications `link`) and by
 * the push and e-mail deliveries, so a press opens the item itself. The subject is the title of the assignment or class
 * the notification is about, read by the person themselves (never a person's name or their free text).
 */
import type { NotifyKind } from '../../../contracts/notify.ts';

/** an id as the screens' routes take it (anything else leaves the link out) */
const ID = /^[A-Za-z0-9_-]{1,80}$/;

/**
 * The screen a notification opens, or null when it names nothing a screen shows (the inbox then is the place).
 * `tutor`: whether the reader is the private tutor of a tutor.reminder (their client's page, not the learner's lessons);
 * unknown (a delivery), the tutoring area's start.
 */
export function notificationLink(kind: NotifyKind, params: Readonly<Record<string, unknown>>, tutor?: boolean): string | null {
  const id = (k: string): string | null => {
    const v = params[k];
    return typeof v === 'string' && ID.test(v) ? v : null;
  };
  switch (kind) {
    case 'assign.published':
    case 'assign.graded':
    case 'assign.resubmit':
    case 'assign.peer_review': {
      const a = id('assignmentId');
      return a ? `#/inst/assign/mine/${a}` : null;
    }
    case 'class.posted': {
      const c = id('classId');
      return c ? `#/inst/class/${c}` : null;
    }
    case 'share.proposed':
    case 'share.ended': {
      const c = id('contractId');
      return c ? `#/inst/class/sharing/${c}` : null;
    }
    case 'enrol.joined':
      return '#/inst/class';
    case 'tutor.report': {
      const c = id('clientId');
      const r = id('reportId');
      return c && r ? `#/inst/tutor/lessons/${c}/report/${r}` : c ? `#/inst/tutor/lessons/${c}` : null;
    }
    case 'comm.announcement': {
      const a = id('announcementId');
      return a ? `#/inst/comm/announce?ann=${a}` : '#/inst/comm/announce';
    }
    // a scheduled announcement not sent, too late (phase-4 review S1-R2-14): the announcement, to schedule again
    case 'comm.announcement_missed': {
      const a = id('announcementId');
      return a ? `#/inst/comm/announce?ann=${a}` : '#/inst/comm/announce';
    }
    case 'comm.message': {
      const c = id('conversationId');
      return c ? `#/inst/comm/messages/${c}` : '#/inst/comm/messages';
    }
    case 'office.booked':
    case 'office.cancelled':
    case 'office.reminder': {
      const b = id('bookingId');
      return b ? `#/inst/comm/office/booking/${b}` : '#/inst/comm/office';
    }
    case 'grades.report': {
      const r = id('reportId');
      return r ? `#/inst/grades/report/${r}` : '#/inst/grades';
    }
    // a peer observation (docs/adr/100): the observation itself (the observer's form, or the answer to read), else the hub
    case 'tdev.observation': {
      const o = id('observationId');
      return o ? `#/inst/teaching/training/observe/${o}` : '#/inst/teaching/training/observe';
    }
    case 'tutor.reminder': {
      const c = id('clientId');
      if (!c || tutor === undefined) return '#/inst/tutor';
      return tutor ? `#/inst/tutor/client/${c}` : `#/inst/tutor/lessons/${c}`;
    }
    case 'wellbeing.escalated': {
      const a = id('alertId');
      return a ? `#/inst/wellbeing/alert/${a}` : '#/inst/wellbeing';
    }
    case 'wellbeing.contact':
      return null;
    // a child's card locked or the class's page paused (phase-4 review S1-R2-03): the children's cards, to unlock
    case 'sso.sign_in_held': {
      const c = id('classId');
      return c ? `#/inst/school/sign-in?tab=cards&class=${c}` : '#/inst/school/sign-in?tab=cards';
    }
    // a roster source that needs a manager (phase-4 review S1-R2-04): the import and its sources
    case 'roster.attention':
      return '#/inst/school/import';
    // a wellbeing role given or ended (phase-4 review S1-01): the unit's roles for a manager; for a counsellor, or the
    // holder of a role just given, the wellbeing alerts; nothing for the holder of one ended (`opens`, round 2)
    case 'wellbeing.role': {
      if (params['opens'] === 'alerts') return '#/inst/wellbeing';
      if (params['opens'] === 'none') return null;
      const u = id('unitId');
      return u ? `#/inst/school/structure/${u}` : '#/inst/school/structure';
    }
    // a credential issued or revoked (docs/adr/104, 105): the credential among the learner's, under Grades; a transcript
    // revoked (phase-5 review S1-09): the learner's transcript
    case 'cred.issued':
    case 'cred.revoked': {
      if (id('transcriptId')) return '#/inst/grad/transcript';
      const c = id('credentialId');
      return c ? `#/inst/grades/credentials/${c}` : '#/inst/grades/credentials';
    }
    // a learning platform registered or changed (phase-5 review S1-13): the institution's learning platforms
    case 'integ.lti_platform':
      return '#/inst/lms';
  }
}

/** Which record's title a notification is about: an assignment or a class (null: none to name). */
export function notificationSubjectOf(
  kind: NotifyKind,
  params: Readonly<Record<string, unknown>>,
): { readonly assignmentId: string } | { readonly classId: string } | null {
  const v = (k: string): string | null => (typeof params[k] === 'string' && ID.test(params[k]) ? params[k] : null);
  if (kind.startsWith('assign.')) {
    const a = v('assignmentId');
    return a ? { assignmentId: a } : null;
  }
  if (kind === 'class.posted') {
    const c = v('classId');
    return c ? { classId: c } : null;
  }
  return null;
}
