/**
 * THE SPACES OF AN INSTITUTION (docs/adr/073): which kind of space a person has in a tenant (a workspace for its staff, the
 * light workspace of a tutor's practice, the school space of a learner, Family for a guardian), the sections each kind of
 * space has (the frame's own tabs: the rail on a computer, the bar at the foot on a phone), which section a screen of the
 * registry (registry.ts) belongs to, and the words that follow the kind of institution (terms, with the institution's own).
 *
 * A screen joins a section through its id or its area, declared once here; a screen named nowhere belongs to the section
 * of its parent (its crumbs), else to Today. A section none of whose screens the person may open is not shown.
 */
import type { Role } from '../../../contracts/tenancy.ts';
import { ORG_TERMS, type OrgTerm, type OrgTermOverride } from '../../../contracts/org.ts';
import type { IconName } from '../../kit/icons.ts';
import { opens, type InstArea, type InstRegistry, type InstScreenDef, type InstTenant } from './registry.ts';

export const SPACE_KINDS = ['work', 'tutor', 'school', 'family'] as const;
export type SpaceKind = (typeof SPACE_KINDS)[number];

const STAFF: readonly Role[] = ['owner', 'admin', 'teacher', 'staff'];

/** the kind of space a person with these roles has in a tenant of this kind (null: none — no role there) */
export function spaceKindOf(t: Pick<InstTenant, 'roles' | 'kind'>): SpaceKind | null {
  if (t.roles.some(r => STAFF.includes(r))) return t.kind === 'tutor' ? 'tutor' : 'work';
  if (t.roles.includes('learner')) return 'school';
  if (t.roles.includes('guardian')) return 'family';
  return null;
}

/** the words that follow the kind of institution (org settings `terms`, docs/adr/073 §Words) */
export const TERMS = ORG_TERMS;
export type Term = OrgTerm;
/** an institution's own word for a term in one language (org.get_settings `terms`) */
export type TermOverride = Pick<OrgTermOverride, 'locale' | 'word'> & { readonly term: string };

/** what turns a key into words (the area's i18n) */
export interface TermWords {
  t(key: string, params?: Readonly<Record<string, unknown>>): string;
  has(key: string): boolean;
}

/**
 * The word for a term in a tenant: the institution's own word in this language, else the word of its kind
 * (`inst.term.<term>.<kind>`), else the general one (`inst.term.<term>`).
 */
export function termWord(
  words: TermWords,
  term: string,
  kind: InstTenant['kind'] | undefined,
  locale: string,
  own: readonly TermOverride[] = [],
): string {
  const lang = locale.split('-')[0] ?? locale;
  const mine = own.find(o => o.term === term && (o.locale === locale || o.locale === lang))?.word.trim();
  if (mine) return mine;
  const byKind = kind ? `inst.term.${term}.${kind}` : '';
  return words.t(byKind && words.has(byKind) ? byKind : `inst.term.${term}`);
}

/** a section of a space */
export interface SectionDef {
  readonly key: string;
  /** a line icon of the frame's art (src/ui/art/icons.ts) */
  readonly icon: string;
  /** its name: an i18n key, or a term (docs/adr/073 §Words) */
  readonly label: { readonly key: string } | { readonly term: Term };
  /** a shorter name for the narrow foot bar, an i18n key (phase-4 review S3-15: "Work & exams" → "Work") */
  readonly short?: string;
  /** the screens it holds: by id … */
  readonly ids?: readonly string[];
  /** … and by area */
  readonly areas?: readonly InstArea[];
  /** its sub-tabs, in order (absent: the nav entries of its screens) */
  readonly subs?: readonly string[];
  /**
   * its sub-tabs on a phone (phase-3 review S3R3-13): one row of equal columns, each an icon over a short name (an i18n
   * key, a word of the full name, which stays the link's accessible name), by screen id; absent: the row wraps
   */
  readonly tabs?: Readonly<Record<string, { readonly icon: IconName; readonly short?: string }>>;
  /**
   * its sub-tabs in groups (phase 4, the mockup's Organisation: Setup · People; phase 5 adds Academic, docs/adr/103, the
   * owner's choice "Inside Organisation"): a picker of the group, then the group's sub-tabs only; a sub-tab joins the
   * first group naming its id or its area, else the first group
   */
  readonly groups?: readonly SubGroup[];
  /**
   * screens this section holds for a person with none of `unless`'s roles, before their own section (review 1 S2-16: a
   * teacher's course catalogue sits under Teaching, not in an Organisation that would hold it alone)
   */
  readonly lent?: { readonly ids: readonly string[]; readonly unless: readonly Role[] };
}

/** a group of a section's sub-tabs: its name (an i18n key), its screens by id and by area */
export interface SubGroup {
  readonly key: string;
  readonly label: string;
  readonly ids: readonly string[];
  readonly areas?: readonly InstArea[];
}

/** the group a sub-tab belongs to: the first naming its id, else its area, else the first group */
export const groupOf = (groups: readonly SubGroup[], screen: Pick<InstScreenDef, 'id' | 'area'>): SubGroup | undefined =>
  groups.find(g => g.ids.includes(screen.id)) ?? groups.find(g => g.areas?.includes(screen.area)) ?? groups[0];

const today = (label = 'inst.space.sec.today'): SectionDef => ({
  key: 'today',
  icon: 'sun',
  label: { key: label },
  areas: ['home'],
  // a launch from a learning platform opens here, whoever the person is (docs/adr/103)
  ids: ['admin.me', 'lms.launch'],
  subs: ['home.overview', 'admin.me'],
});
const teaching: SectionDef = {
  key: 'teaching',
  icon: 'edit',
  label: { key: 'inst.space.sec.teaching' },
  areas: ['teach', 'catalog', 'training'],
  // phase 4: the school library (docs/adr/078), shared material and its approvals, is the Teaching section's own; it
  // opens from the Teaching page's tile (no sub-tab: the row of four stays whole on a phone)
  ids: ['course.library'],
  subs: ['teach.home', 'teach.plans', 'catalog.home', 'training.home'],
  lent: { ids: ['prog.catalogue'], unless: ['owner', 'admin', 'staff'] },
  tabs: {
    'teach.home': { icon: 'today' },
    'teach.plans': { icon: 'edit', short: 'inst.space.tab.plans' },
    'catalog.home': { icon: 'book', short: 'inst.space.tab.catalog' },
    'training.home': { icon: 'target', short: 'inst.space.tab.training' },
    // phase-4 review S3-21: a sub-tab only for staff who do not teach (they have no Teaching page and its tile)
    'course.library': { icon: 'book', short: 'inst.space.tab.library' },
  },
};
const messages: SectionDef = {
  key: 'messages',
  icon: 'bell',
  label: { key: 'inst.space.sec.messages' },
  ids: ['notify.inbox', 'notify.settings'],
  // phase 4: announcements, conversations, office hours, the public profile (docs/adr/082, 088)
  areas: ['comm'],
  // phase-4 review S3-15: one row of icons on a phone, as Teaching's
  tabs: {
    'notify.inbox': { icon: 'bell', short: 'inst.space.tab.inbox' },
    'comm.messages': { icon: 'chat', short: 'inst.space.tab.chats' },
    'comm.announce': { icon: 'flag', short: 'inst.space.tab.news' },
    'comm.office': { icon: 'today', short: 'inst.space.tab.hours' },
    'comm.profile': { icon: 'user', short: 'inst.space.tab.profile' },
  },
};
/** phase-4 review S3-15, S3-17: "Work & exams" (the mockup's name), one row of icons on a phone */
const WORK_TABS: SectionDef['tabs'] = {
  'assign.classes': { icon: 'doc', short: 'inst.space.tab.tasks' },
  'assign.mine': { icon: 'doc', short: 'inst.space.tab.tasks' },
  'exam.list': { icon: 'target', short: 'inst.space.tab.exams' },
  'exam.mine': { icon: 'target', short: 'inst.space.tab.exams' },
  'load.week': { icon: 'progress', short: 'inst.space.tab.load' },
  'load.mine': { icon: 'progress', short: 'inst.space.tab.load' },
  'load.units': { icon: 'level', short: 'inst.space.tab.years' },
  'load.oral': { icon: 'chat', short: 'inst.space.tab.oral' },
};
const classes: SectionDef = {
  key: 'classes',
  icon: 'school',
  label: { term: 'classes' },
  areas: ['class'],
  // a class's list from its learning platform (docs/adr/103)
  ids: ['lms.classlist'],
};
const lessons: SectionDef = {
  key: 'lessons',
  icon: 'book',
  label: { term: 'lessons' },
  ids: ['tutor.mine', 'tutor.lessons', 'tutor.lessonReport'],
};
// an exam's released results and the learner's diagnosis are a learner's or a family's grades (phase 4, docs/adr/089, 090)
const grades: SectionDef = {
  key: 'grades',
  icon: 'report',
  label: { key: 'inst.space.sec.grades' },
  areas: ['grades'],
  ids: ['exam.results', 'exam.result'],
};
/** phase 4: each person's week of lessons and their calendar feed (docs/adr/080, 085), in its own section of a workspace */
const timetable: SectionDef = { key: 'timetable', icon: 'clock', label: { key: 'inst.space.sec.timetable' }, ids: ['course.timetable'] };
/**
 * the school's reports (UI-4, docs/adr/095, 096, 097): the reports' tabs, learning across the school, the course
 * evaluations, the exports and the learning record store, and the counsellor's wellbeing alerts (its entry only for the
 * two wellbeing roles: InstScreenDef.shows); its sub-tabs in the order of their nav entries
 */
const reports: SectionDef = { key: 'reports', icon: 'star', label: { key: 'inst.space.sec.reports' }, areas: ['reports'] };
const ORG_IDS = ['admin.setup', 'admin.settings', 'admin.members', 'admin.terms', 'notify.hooks'];
/** phase 4 (UI-4): the school's setup and its people, in the mockup's two groups of the Organisation section; phase 5
 * (docs/adr/103): the learning platforms join Setup, and the academic pages make two groups (review 1 S2-16: one
 * Academic group held 12 sub-tabs): programmes and registration; graduation and credentials; quality assurance (the
 * accreditation office's exports, a block of their own as in the mockups — review 2 S2-R2-14) */
const ORG_SETUP = ['admin.setup', 'school.tree', 'school.calendar', 'school.brand', 'school.rooms', 'school.signin'];
const ORG_PEOPLE = ['admin.members', 'enrol.apps', 'enrol.learners', 'school.roster'];
/** phase-4 review S3-15: the settings and the webhooks in a group of their own, so Setup is the mockup's six */
const ORG_SETTINGS = ['admin.settings', 'notify.hooks'];
const org: SectionDef = {
  key: 'org',
  icon: 'gear',
  label: { key: 'inst.space.sec.org' },
  ids: ORG_IDS,
  areas: ['admin', 'school', 'enrol', 'prog', 'lms', 'grad', 'cred', 'qa'],
  // no list of sub-tabs: they come in the order of the nav, so "Get started" still leaves it once the setup is done
  groups: [
    { key: 'setup', label: 'inst.space.group.setup', ids: ORG_SETUP, areas: ['lms'] },
    { key: 'people', label: 'inst.space.group.people', ids: ORG_PEOPLE },
    { key: 'settings', label: 'inst.space.group.settings', ids: ORG_SETTINGS },
    { key: 'programmes', label: 'inst.space.group.programmes', ids: [], areas: ['prog'] },
    { key: 'graduation', label: 'inst.space.group.graduation', ids: [], areas: ['grad', 'cred'] },
    { key: 'quality', label: 'inst.space.group.quality', ids: [], areas: ['qa'] },
  ],
};
/** a learner's registration and catalogue, their degree audit, what-if, transcript and a credential's page sit under
 * Grades (docs/adr/103, the owner's choice "All under Grades"; their list of credentials is in My learning), in three
 * groups of sub-tabs (review 1 S2-16: eight sub-tabs wrapped to four rows on a phone): grades, registration, my degree */
const LEARNER_PROG_IDS = ['prog.register', 'prog.catalogue', 'prog.mine', 'prog.programme', 'cred.mine'];
const LEARNER_GROUPS: readonly SubGroup[] = [
  { key: 'marks', label: 'inst.space.group.marks', ids: [], areas: ['grades'] },
  { key: 'registration', label: 'inst.space.group.registration', ids: ['prog.catalogue', 'prog.register'] },
  { key: 'degree', label: 'inst.space.group.degree', ids: ['prog.mine', 'prog.programme', 'cred.mine'], areas: ['grad'] },
];
const COMPLIANCE_IDS = ['admin.consent', 'admin.data', 'admin.audit', 'admin.oversight'];

/** the sections of each kind of space, in the frame's order (docs/adr/073 §Sections) */
export const SECTIONS: Readonly<Record<SpaceKind, readonly SectionDef[]>> = {
  work: [
    today(),
    classes,
    { key: 'clients', icon: 'people', label: { term: 'clients' }, areas: ['tutor'] },
    {
      key: 'work',
      icon: 'doc',
      label: { key: 'inst.space.sec.work' },
      short: 'inst.space.sec.workShort',
      areas: ['assign', 'load', 'exam'],
      tabs: WORK_TABS,
    },
    grades,
    teaching,
    messages,
    timetable,
    org,
    reports,
    { key: 'compliance', icon: 'lock', label: { key: 'inst.space.sec.compliance' }, ids: COMPLIANCE_IDS },
  ],
  tutor: [
    today(),
    {
      key: 'calendar',
      icon: 'clock',
      label: { key: 'inst.space.sec.calendar' },
      ids: ['tutor.calendar', 'tutor.hours', 'course.timetable'],
    },
    { key: 'clients', icon: 'people', label: { term: 'clients' }, areas: ['tutor'] },
    classes,
    {
      key: 'work',
      icon: 'doc',
      label: { key: 'inst.space.sec.work' },
      short: 'inst.space.sec.workShort',
      areas: ['assign', 'load', 'exam'],
      tabs: WORK_TABS,
    },
    grades,
    teaching,
    messages,
    {
      key: 'practice',
      icon: 'gear',
      label: { key: 'inst.space.sec.practice' },
      ids: [...ORG_IDS, ...COMPLIANCE_IDS],
      areas: ['admin', 'lms'],
    },
  ],
  school: [
    today(),
    // a learner's week and calendar feed sit beside their classes (phase 4, docs/adr/080, 085)
    { ...classes, ids: ['class.sharing', 'class.contract', 'course.timetable', 'reports.answer', 'lms.classlist'] },
    { key: 'work', icon: 'doc', label: { key: 'inst.space.sec.myWork' }, areas: ['assign', 'load'], ids: ['exam.mine'], tabs: WORK_TABS },
    { ...grades, ids: LEARNER_PROG_IDS, areas: ['grades', 'prog', 'grad'], groups: LEARNER_GROUPS },
    lessons,
    messages,
  ],
  // a guardian's calendar feed (their children's lessons and due dates, docs/adr/085) sits under Children
  family: [
    { ...today('inst.space.sec.children'), ids: ['admin.me', 'course.timetable'] },
    lessons,
    { ...grades, ids: ['cred.mine'] },
    { ...classes, icon: 'school' },
    messages,
  ],
};

/**
 * the section of a kind of space that a screen belongs to (its own, else its parent's, else Today); with the person's
 * roles, a section that lends a screen to people without some roles holds it first (SectionDef.lent)
 */
export function sectionOf(
  reg: Pick<InstRegistry, 'get'>,
  kind: SpaceKind,
  screen: InstScreenDef | undefined,
  roles?: readonly Role[],
): SectionDef {
  const list = SECTIONS[kind];
  const seen = new Set<string>();
  for (let s = screen; s && !seen.has(s.id); s = s.parent ? reg.get(s.parent) : undefined) {
    seen.add(s.id);
    const id = s.id;
    const lent = roles && list.find(x => x.lent?.ids.includes(id) && !roles.some(r => x.lent?.unless.includes(r)));
    if (lent) return lent;
    const byId = list.find(x => x.ids?.includes(id));
    if (byId) return byId;
    const area = s.area;
    const byArea = list.find(x => x.areas?.includes(area));
    if (byArea) return byArea;
  }
  return list[0] as SectionDef;
}

/** a section as the person sees it: its screens they may open, its first one (where its tab goes) and its sub-tabs */
export interface SpaceSection {
  readonly def: SectionDef;
  readonly first: InstScreenDef;
  /** the sub-tabs (two or more), else empty */
  readonly subs: readonly InstScreenDef[];
}

/**
 * The sections of the space a person has in a tenant: each with the screens of `entries` (the nav entries they see,
 * already narrowed by the area: setup done, a practice without classes) that belong to it and the sub-tabs it names;
 * sections with nothing to open are left out.
 */
export function spaceSections(
  reg: Pick<InstRegistry, 'get' | 'screens'>,
  tenant: Pick<InstTenant, 'roles' | 'kind'>,
  entries: readonly InstScreenDef[],
): readonly SpaceSection[] {
  const kind = spaceKindOf(tenant);
  if (!kind) return [];
  const out: SpaceSection[] = [];
  for (const def of SECTIONS[kind]) {
    const mine = entries.filter(e => sectionOf(reg, kind, e, tenant.roles) === def);
    const named = (def.subs ?? [])
      .map(id => reg.get(id))
      .filter(
        (s): s is InstScreenDef =>
          !!s && opens(s, tenant) && sectionOf(reg, kind, s, tenant.roles) === def && (!s.shows || entries.includes(s)),
      );
    // a section's own list first, then its nav entries it does not name, each once
    const subs = def.subs ? [...named, ...mine.filter(e => !named.includes(e))] : mine;
    const first = subs[0];
    if (!first) continue;
    out.push({ def, first, subs: subs.length > 1 ? subs : [] });
  }
  return out;
}
