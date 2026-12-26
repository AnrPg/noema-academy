/**
 * The public profile of a member of the staff (plan S1-OFF, docs/adr/086), pure: the checks of its parts, who sees each,
 * the rows the database keeps for the others to read, and the view one audience gets.
 *
 *  · Every part has a level: off (the person alone), school (its staff and learners), families (every member, guardians
 *    too) or public (anyone with the link). A wider level includes the narrower audiences. Until the person changes it,
 *    every part is off except the name and the role, which the school sees; the name is never off.
 *  · A personal e-mail address or phone number is shown only when the person switches it on; contact otherwise goes
 *    through the app's conversations (the part `contact`, which holds nothing but the switch).
 */
import {
  DEFAULT_PROFILE_LEVELS,
  OFFICE_LIMITS as L,
  PROFILE_PARTS,
  type OfficeRule,
  type ProfileAudience,
  type ProfileLevel,
  type ProfilePart,
  type ProfilePartRow,
  type ProfileValues,
  type StaffProfile,
} from '../../../contracts/office.ts';

const RANK: Readonly<Record<ProfileLevel, number>> = { off: 0, school: 1, families: 2, public: 3 };
const NEED: Readonly<Record<ProfileAudience, number>> = { school: 1, families: 2, public: 3 };

/** Whether an audience sees a part of this level (a wider level includes the narrower audiences). */
export const sees = (level: ProfileLevel, audience: ProfileAudience): boolean => level !== 'off' && RANK[level] >= NEED[audience];

/** The audience a member is, by their roles: the school (staff, learners) or the families (guardians only); null: none. */
export function audienceOf(roles: readonly string[]): ProfileAudience | null {
  if (roles.some(r => ['owner', 'admin', 'staff', 'teacher', 'learner'].includes(r))) return 'school';
  if (roles.includes('guardian')) return 'families';
  return null;
}

/** The parts that hold no value of their own: read live (office hours) or only a switch (contact through the app). */
export const LIVE_PARTS: readonly ProfilePart[] = ['officeHours', 'contact'];

export const emptyValues = (name: string, roles: readonly string[]): ProfileValues => ({
  name,
  role: { roles: [...roles], title: null },
  photo: null,
  subjects: [],
  bio: null,
  email: null,
  phone: null,
  qualifications: [],
  languages: [],
  classes: { term: null, list: [] },
});

export const defaultLevels = (): Record<ProfilePart, ProfileLevel> => ({ ...DEFAULT_PROFILE_LEVELS });

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE = /^\+?[0-9][0-9 ()-]{4,30}$/;
const LANGUAGE = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;
/** a photo is a file of the tenant's vault or an https address (as a school's logo, docs/adr/076) */
const PHOTO = /^(https:\/\/[^\s]+|vault:[^\s]+)$/;
const listOk = (xs: readonly string[], max = L.maxItem): boolean =>
  xs.length <= L.maxItems && xs.every(x => x.trim().length >= 1 && x.length <= max);

/** Why a profile is refused (null: fine). A part switched on with nothing in it is refused too. */
export function profileProblem(levels: Readonly<Record<ProfilePart, ProfileLevel>>, v: ProfileValues): OfficeRule | null {
  if (levels.name === 'off') return 'name_level';
  if (!v.name.trim() || v.name.length > L.maxName) return 'part_value';
  if (v.role.title !== null && (!v.role.title.trim() || v.role.title.length > L.maxTitle)) return 'part_value';
  if (v.photo !== null && (!PHOTO.test(v.photo) || v.photo.length > L.maxPhoto)) return 'photo';
  if (v.email !== null && (!EMAIL.test(v.email) || v.email.length > L.maxEmail)) return 'email';
  if (v.phone !== null && (!PHONE.test(v.phone) || v.phone.length > L.maxPhone)) return 'phone';
  if (!v.languages.every(x => LANGUAGE.test(x)) || v.languages.length > L.maxItems) return 'language';
  if (!listOk(v.subjects) || !listOk(v.qualifications)) return 'part_value';
  if (v.bio !== null && (!v.bio.trim() || v.bio.length > L.maxBio)) return 'part_value';
  const empty: Partial<Record<ProfilePart, boolean>> = {
    photo: v.photo === null,
    subjects: v.subjects.length === 0,
    bio: v.bio === null,
    email: v.email === null,
    phone: v.phone === null,
    qualifications: v.qualifications.length === 0,
    languages: v.languages.length === 0,
  };
  if (PROFILE_PARTS.some(p => levels[p] !== 'off' && empty[p] === true)) return 'part_value';
  return null;
}

/** A part's value as published (the live parts hold none). */
export function valueOf(part: ProfilePart, v: ProfileValues): unknown {
  switch (part) {
    case 'name':
      return v.name;
    case 'role':
      return v.role;
    case 'photo':
      return v.photo;
    case 'subjects':
      return v.subjects;
    case 'bio':
      return v.bio;
    case 'email':
      return v.email;
    case 'phone':
      return v.phone;
    case 'qualifications':
      return v.qualifications;
    case 'languages':
      return v.languages;
    case 'classes':
      return v.classes;
    case 'officeHours':
    case 'contact':
      return null;
  }
}

/** The rows the database keeps for others to read: one per part that is not off. */
export function partRows(p: Pick<StaffProfile, 'tenantId' | 'personId' | 'levels' | 'values'>): ProfilePartRow[] {
  return PROFILE_PARTS.filter(part => p.levels[part] !== 'off').map(part => ({
    tenantId: p.tenantId,
    personId: p.personId,
    part,
    level: p.levels[part] as Exclude<ProfileLevel, 'off'>,
    value: valueOf(part, p.values),
  }));
}

/** Whether any part is public (then the profile has a link). */
export const anyPublic = (levels: Readonly<Record<ProfilePart, ProfileLevel>>): boolean => PROFILE_PARTS.some(p => levels[p] === 'public');

/** The parts an audience sees, as name → value (live parts as true: the screen reads them live). */
export function viewFor(rows: readonly ProfilePartRow[], audience: ProfileAudience): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const r of rows) if (sees(r.level, audience)) out[r.part] = LIVE_PARTS.includes(r.part) ? true : r.value;
  return out;
}
