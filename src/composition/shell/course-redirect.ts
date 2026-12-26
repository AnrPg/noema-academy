/**
 * The one rule that opens a course's own address inside the frame (docs/LANGUAGES.md §8 Boot: every address keeps working).
 * A course always opens in the frame, at #/lang/<course>/…; an address of the older whole page (#/lesson/fd.01, #/grammar/de,
 * #/c/veg.carrot …: COURSE_VIEW_NAMES) opens there too, both when the page starts (langBoot) and when it is followed later
 * (the capture-phase hashchange listener). Pure: languages.ts hands it the address, the course and the frame's pages.
 */
import { COURSE_VIEW_NAMES } from '../../ports/lang-screens/views.ts';

/** A course's own address (#/grammar/de, #/lesson/s01 …: COURSE_VIEW_NAMES) without its #/, or null: another address. */
export function courseAddress(hash: string): string | null {
  const rest = hash.replace(/^#\/?/, ''),
    name = rest.split(/[/?]/)[0] ?? '';
  return (COURSE_VIEW_NAMES as readonly string[]).includes(name) ? (name === 'home' ? '' : rest) : null;
}

/** The address of a course in the frame (#/lang/<course>). */
export const courseHash = (courseId: string): string => '#/lang/' + encodeURIComponent(courseId);

/**
 * What an empty address means: 'keep' (the listener: an address followed later stays), 'bare' ('' and '#' open the course:
 * the start with the course the learner was in), 'root' (also '#/': the start with ?subject=lang:<id>).
 */
export type EmptyAddress = 'keep' | 'bare' | 'root';

/**
 * The address to replace `hash` with so that the course `courseId` opens inside the frame, or null: leave the address alone.
 * - an address of this course in the frame already (#/lang/<course>…) stays;
 * - a page of the frame (`isFramePage`: #/me, #/learn …, never a page of the open subject) keeps its address;
 * - a course's own address opens in the course (#/home → its home);
 * - an empty address opens the course as `empty` says.
 * The result never maps to itself again (#/lang is no course address), so a redirect cannot loop.
 */
export function courseRedirect(
  hash: string,
  courseId: string,
  isFramePage: (page: string) => boolean,
  empty: EmptyAddress = 'keep',
): string | null {
  const want = courseHash(courseId);
  if (hash === want || hash.startsWith(want + '/')) return null;
  if (hash === '' || hash === '#' || hash === '#/') return empty === 'root' || (empty === 'bare' && hash !== '#/') ? want : null;
  const own = courseAddress(hash);
  if (own === null) return null;
  const page = hash.replace(/^#\/?/, '').split(/[/?]/)[0] ?? '';
  if (isFramePage(page)) return null;
  return want + (own ? '/' + own : '');
}
