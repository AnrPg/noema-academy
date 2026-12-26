/**
 * The rules of a conversation (docs/SOCIAL.md §1, §4) as pure functions, for every conversation of the app: the learners'
 * own (whose server, cloud/supabase.sql §12, applies them in SQL) and a school's (src/features/communication, docs/adr/082),
 * which applies them in the application and adds the institution's rules on top.
 *  · A message is its text without the blanks around it, at least one character and at most SOCIAL_LIMITS.maxBody.
 *  · A person sends at most SOCIAL_LIMITS.messagesPerMinute messages a minute.
 *  · Who may start a conversation is decided by a setting (a person's, or the institution's); anyone may always answer a
 *    conversation the other person started, once it holds a message of theirs.
 */
import { SOCIAL_LIMITS } from '../../../contracts/messaging.ts';

export { SOCIAL_LIMITS } from '../../../contracts/messaging.ts';

/** A message's text as it is kept, or null when it is empty or too long. */
export function messageBody(raw: string): string | null {
  const body = raw.replace(/\r\n?/g, '\n').trim();
  return body.length >= 1 && body.length <= SOCIAL_LIMITS.maxBody ? body : null;
}

/** Whether a person who sent `sentInLastMinute` messages in the last minute may send one more. */
export const withinRate = (sentInLastMinute: number): boolean => sentInLastMinute < SOCIAL_LIMITS.messagesPerMinute;

/**
 * Whether `me` answers rather than starts: the other person has written in the conversation already (a setting that keeps
 * me from starting one does not keep me from answering).
 */
export const answers = (me: string, authors: readonly string[]): boolean => authors.some(a => a !== me);
