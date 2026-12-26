/**
 * The student record (plan S1-ENR, docs/adr/077): its parts cleaned before they are sealed, and what an accommodation
 * means for an assessment. Pure.
 *
 *  · details: the office's part (names, date of birth, contact, home languages, emergency contacts);
 *  · accommodations: structured, so an exam (S1-ASM) applies them — extra time in percent, text size in percent, a reader,
 *    a scribe, … — each saying what of the measured skill it may change (`alters`);
 *  · the individual plan: needs, goals, strategies, the next review.
 * A value that breaks a rule comes back as a problem with the field's path (rule details_invalid, accommodation_invalid,
 * plan_invalid).
 */
import {
  ACCOMMODATION_KINDS,
  ACCOMMODATION_SETTINGS,
  CONSTRUCTS,
  DEFAULT_ALTERS,
  ENROL_LIMITS as L,
  GUARDIAN_RELATIONSHIPS,
  PLAN_KINDS,
  type Accommodation,
  type ApplicationDetails,
  type Construct,
  type EnrolRule,
  type GuardianContact,
  type IndividualPlan,
  type StudentDetails,
} from '../../../contracts/enrolment.ts';

export type Cleaned<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly rule: EnrolRule; readonly path: string };

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** a real day: 2019-02-31 matches the pattern but is no day */
const isDay = (s: unknown): s is string => {
  if (typeof s !== 'string' || !DAY.test(s)) return false;
  const t = Date.parse(`${s}T00:00:00Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === s;
};
const line = (v: unknown, max: number): string | null => {
  if (typeof v !== 'string') return null;
  const t = v.replace(/\s+/g, ' ').trim();
  return t.length && t.length <= max ? t : null;
};
const block = (v: unknown, max: number): string | null => {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  return t.length && t.length <= max ? t : null;
};

class Bad extends Error {
  readonly path: string;
  constructor(path: string) {
    super(path);
    this.path = path;
  }
}
/** an optional field: absent stays absent; present must pass */
const opt = <T>(o: Record<string, unknown>, k: string, f: (v: unknown) => T | null, path: string): T | undefined => {
  if (o[k] === undefined) return undefined;
  const v = f(o[k]);
  if (v === null) throw new Bad(`${path}${k}`);
  return v;
};
const run = <T>(rule: EnrolRule, f: () => T): Cleaned<T> => {
  try {
    return { ok: true, value: f() };
  } catch (e) {
    if (e instanceof Bad) return { ok: false, rule, path: e.path };
    throw e;
  }
};
const obj = (v: unknown, path: string): Record<string, unknown> => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Bad(path);
  return v as Record<string, unknown>;
};
const list = <T>(v: unknown, max: number, each: (x: unknown, i: number) => T, path: string): T[] => {
  if (!Array.isArray(v) || v.length > max) throw new Bad(path);
  return v.map(each);
};
/** drop undefined keys, so a sealed value is the same JSON for the same content */
type Tidy<T> = { [K in keyof T as undefined extends T[K] ? never : K]: T[K] } & {
  [K in keyof T as undefined extends T[K] ? K : never]?: Exclude<T[K], undefined>;
};
const tidy = <T extends object>(o: T): Tidy<T> => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Tidy<T>;

export function cleanDetails(v: unknown): Cleaned<StudentDetails> {
  return run('details_invalid', () => {
    const o = obj(v, '');
    const phone = (x: unknown): string | null => {
      const t = line(x, 40);
      return t && /^[+0-9 ()./-]{3,40}$/.test(t) ? t : null;
    };
    return tidy({
      legalName: opt(o, 'legalName', x => line(x, L.maxName), ''),
      preferredName: opt(o, 'preferredName', x => line(x, L.maxName), ''),
      dateOfBirth: opt(o, 'dateOfBirth', x => (isDay(x) ? x : null), ''),
      studentNumber: opt(o, 'studentNumber', x => line(x, 40), ''),
      address: opt(o, 'address', x => block(x, 400), ''),
      phone: opt(o, 'phone', phone, ''),
      email: opt(o, 'email', x => (typeof x === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x) && x.length <= 254 ? x : null), ''),
      homeLanguages: opt(
        o,
        'homeLanguages',
        x => list(x, L.maxList, (y, i) => line(y, 60) ?? bad(`homeLanguages/${String(i)}`), 'homeLanguages'),
        '',
      ),
      emergencyContacts: opt(
        o,
        'emergencyContacts',
        x =>
          list(
            x,
            L.maxList,
            (y, i) => {
              const c = obj(y, `emergencyContacts/${String(i)}`);
              const p = `emergencyContacts/${String(i)}/`;
              return tidy({
                name: line(c['name'], L.maxName) ?? bad(`${p}name`),
                phone: phone(c['phone']) ?? bad(`${p}phone`),
                relationship: opt(c, 'relationship', z => line(z, 60), p),
              });
            },
            'emergencyContacts',
          ),
        '',
      ),
      notes: opt(o, 'notes', x => block(x, L.maxNotes), ''),
    });
  });
}

function bad(path: string): never {
  throw new Bad(path);
}

export function cleanContact(v: unknown): Cleaned<GuardianContact> {
  return run('details_invalid', () => {
    const o = obj(v, 'contact');
    return tidy({
      name: line(o['name'], L.maxName) ?? bad('contact/name'),
      phone: opt(o, 'phone', x => line(x, 40), 'contact/'),
      email: opt(o, 'email', x => (typeof x === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x) ? x : null), 'contact/'),
      address: opt(o, 'address', x => block(x, 400), 'contact/'),
    });
  });
}

export function cleanApplicationDetails(v: unknown): Cleaned<ApplicationDetails> {
  return run('details_invalid', () => {
    const o = obj(v, '');
    const l = obj(o['learner'], 'learner');
    const g = obj(o['guardian'], 'guardian');
    const rel = g['relationship'];
    if (typeof rel !== 'string' || !(GUARDIAN_RELATIONSHIPS as readonly string[]).includes(rel)) bad('guardian/relationship');
    return tidy({
      learner: tidy({
        name: line(l['name'], L.maxName) ?? bad('learner/name'),
        dateOfBirth: opt(l, 'dateOfBirth', x => (isDay(x) ? x : null), 'learner/'),
        currentSchool: opt(l, 'currentSchool', x => line(x, L.maxName), 'learner/'),
      }),
      guardian: tidy({
        name: line(g['name'], L.maxName) ?? bad('guardian/name'),
        relationship: rel as ApplicationDetails['guardian']['relationship'],
        phone: opt(g, 'phone', x => line(x, 40), 'guardian/'),
        email: opt(g, 'email', x => (typeof x === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x) ? x : null), 'guardian/'),
      }),
      notes: opt(o, 'notes', x => block(x, L.maxNotes), ''),
    });
  });
}

const inRange = (min: number, max: number) => (x: unknown) =>
  typeof x === 'number' && Number.isInteger(x) && x >= min && x <= max ? x : null;
const oneOfList =
  <T extends string>(vals: readonly T[]) =>
  (x: unknown): T | null =>
    typeof x === 'string' && (vals as readonly string[]).includes(x) ? (x as T) : null;

/**
 * Accommodations as kept. Each gets an id (`newId` for one without), its kind's amount where the kind has one (extra time
 * 5–200 %, text 110–400 %, breaks 1–30 min per hour), where it applies (default: exams and classwork) and what it may
 * change of the measured skill (default: DEFAULT_ALTERS of its kind).
 */
export function cleanAccommodations(v: unknown, newId: () => string): Cleaned<Accommodation[]> {
  return run('accommodation_invalid', () =>
    list(
      v,
      L.maxAccommodations,
      (x, i) => {
        const p = `${String(i)}/`;
        const o = obj(x, String(i));
        const kind = oneOfList(ACCOMMODATION_KINDS)(o['kind']) ?? bad(`${p}kind`);
        const need = (k: string, f: (y: unknown) => unknown): void => {
          if (o[k] === undefined) bad(`${p}${k}`);
          if (f(o[k]) === null) bad(`${p}${k}`);
        };
        if (kind === 'extra_time') need('extraTimePercent', inRange(5, 200));
        if (kind === 'larger_text') need('textScalePercent', inRange(110, 400));
        if (kind === 'rest_breaks') need('breakMinutesPerHour', inRange(1, 30));
        if (kind === 'assistive_technology') need('tool', y => line(y, L.maxName));
        if (kind === 'other' || kind === 'alternative_format') need('description', y => block(y, L.maxText));
        const from = opt(o, 'from', y => (isDay(y) ? y : null), p);
        const until = opt(o, 'until', y => (isDay(y) ? y : null), p);
        if (from && until && until < from) bad(`${p}until`);
        const id = o['id'];
        return tidy({
          id: typeof id === 'string' && /^ac_[A-Za-z0-9_-]{6,64}$/.test(id) ? id : `ac_${newId().replace(/[^A-Za-z0-9_-]/g, '')}`,
          kind,
          extraTimePercent: kind === 'extra_time' ? (o['extraTimePercent'] as number) : undefined,
          textScalePercent: kind === 'larger_text' ? (o['textScalePercent'] as number) : undefined,
          breakMinutesPerHour: kind === 'rest_breaks' ? (o['breakMinutesPerHour'] as number) : undefined,
          tool: opt(o, 'tool', y => line(y, L.maxName), p),
          description: opt(o, 'description', y => block(y, L.maxText), p),
          appliesTo: [
            ...new Set(
              opt(
                o,
                'appliesTo',
                y => list(y, 2, (z, j) => oneOfList(ACCOMMODATION_SETTINGS)(z) ?? bad(`${p}appliesTo/${String(j)}`), `${p}appliesTo`),
                p,
              ) ?? [...ACCOMMODATION_SETTINGS],
            ),
          ],
          alters: [
            ...new Set(
              opt(
                o,
                'alters',
                y => list(y, CONSTRUCTS.length, (z, j) => oneOfList(CONSTRUCTS)(z) ?? bad(`${p}alters/${String(j)}`), `${p}alters`),
                p,
              ) ?? DEFAULT_ALTERS[kind],
            ),
          ],
          from,
          until,
          basis: opt(o, 'basis', y => block(y, L.maxText), p),
        });
      },
      '',
    ),
  );
}

export function cleanPlan(v: unknown): Cleaned<IndividualPlan> {
  return run('plan_invalid', () => {
    const o = obj(v, '');
    return tidy({
      kind: oneOfList(PLAN_KINDS)(o['kind']) ?? bad('kind'),
      needs: block(o['needs'], L.maxText) ?? bad('needs'),
      goals: list(
        o['goals'] ?? [],
        L.maxGoals,
        (x, i) => {
          const g = obj(x, `goals/${String(i)}`);
          return tidy({
            text: block(g['text'], L.maxText) ?? bad(`goals/${String(i)}/text`),
            by: opt(g, 'by', y => (isDay(y) ? y : null), `goals/${String(i)}/`),
          });
        },
        'goals',
      ),
      strategies: list(o['strategies'] ?? [], L.maxGoals, (x, i) => block(x, L.maxText) ?? bad(`strategies/${String(i)}`), 'strategies'),
      reviewOn: opt(o, 'reviewOn', y => (isDay(y) ? y : null), ''),
      contact: opt(o, 'contact', y => line(y, L.maxName), ''),
    });
  });
}

/** The accommodations that hold on `day` (YYYY-MM-DD) in a setting. */
export const accommodationsOn = (list: readonly Accommodation[], day: string, setting: 'exams' | 'classwork'): Accommodation[] =>
  list.filter(a => a.appliesTo.includes(setting) && (!a.from || a.from <= day) && (!a.until || a.until >= day));

/**
 * For an assessment that measures `measures`: each accommodation that holds, and whether it changes what is measured
 * (the flag S1-ASM shows and a person decides on: a reader in a reading test, a scribe in a spelling test).
 */
export function measurementFlags(
  list: readonly Accommodation[],
  measures: readonly Construct[],
): { readonly accommodation: Accommodation; readonly changesWhatIsMeasured: boolean; readonly constructs: Construct[] }[] {
  return list.map(a => {
    const constructs = a.alters.filter(c => measures.includes(c));
    return { accommodation: a, changesWhatIsMeasured: constructs.length > 0, constructs };
  });
}
