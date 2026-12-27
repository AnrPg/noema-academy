/**
 * THE INSTITUTIONS AREA'S SCREEN REGISTRY (docs/adr/054, docs/handoff/ui2-screens.md): what a screen module declares so the
 * area (area.ts) can route to it, put it in the area's nav and show it only to the roles that may use it. A module of
 * screens (one per area, e.g. src/features/tutoring/ui/inst.ts) exports a list of InstScreenDef; the composition root of
 * the lazy piece (src/composition/inst-screens.ts) lists the modules once, so a new screen never edits shared code.
 *
 *   export const TUTOR_SCREENS: readonly InstScreenDef[] = [
 *     { id: 'tutor.clients', area: 'tutor', path: 'tutor', tag: 'noema-inst-tutor-clients', element: TutorClients,
 *       title: 'inst.tutor.clients.title', roles: ['owner', 'teacher'], nav: { label: 'inst.tutor.nav', icon: 'user', order: 10 } },
 *     { id: 'tutor.client', area: 'tutor', path: 'tutor/client/:clientId', tag: 'noema-inst-tutor-client', element: TutorClient,
 *       title: 'inst.tutor.client.title', roles: ['owner', 'teacher'], parent: 'tutor.clients' },
 *   ];
 *
 * Paths are under #/inst/ (the shell's page "inst"): 'tutor' is #/inst/tutor, ':name' one segment, ':name?' an optional
 * last one, '*rest' the rest (src/ui/router/routes.ts). The first matching screen in the registry's order wins.
 */
import type { Role } from '../../../contracts/tenancy.ts';
import type { NoemaOpsClient } from '../../../contracts/generated/ops-sdk.ts';
import { defineRoutes, splitHash, type Query } from '../../router/routes.ts';
import type { IconName } from '../../kit/icons.ts';

/**
 * The areas of UI-2 and UI-3 and the area's own home. Each area of UI-2 has its i18n component (i18n/inst-<area>/); the
 * three of phase 3 sit behind ONE nav entry, Teaching (#/inst/teaching, the area "teach"), whose screens are lesson
 * plans (i18n/inst-plan); "catalog" (the pedagogy catalogue, i18n/inst-pedagogy) and "training" (teacher training,
 * i18n/inst-tdev) have no nav entry of their own: their screens open from the Teaching page's tiles
 * (src/ui/screens/inst/teaching.ts) and name a Teaching screen as their parent.
 * Phase 4 (UI-4): "school" (a school's setup: structure and roles, calendar, branding, rooms, sign-in, import; i18n
 * inst-school and inst-sso) and "enrol" (applications, the student record, changing an enrolment; i18n inst-enrol) sit in
 * the staff workspace's Organisation section (spaces.ts).
 * Phase 4's "course" (courses and timetable:
 * the school library, a course copied to a new term, a class's syllabus, groups, live lessons and attendance, the timetable
 * and the calendar feed; docs/adr/078, 080, 081, 085; i18n/inst-course) has its screens in the sections of the spaces.
 * Phase 4's "comm" (announcements,
 * conversations, office hours, public profiles; i18n/inst-comm) and "load" (the homework load and oral checks; words in
 * i18n/inst-assign) are areas of their own, each with its piece.
 */
export const INST_AREAS = [
  'home',
  'tutor',
  'class',
  'assign',
  'grades',
  'admin',
  'notify',
  'teach',
  'catalog',
  'training',
  'school',
  'enrol',
  'course',
  'comm',
  'load',
  'exam',
  'reports',
  // phase 5 (docs/adr/103): programmes and registration (i18n/inst-prog), the learning platforms (LTI, i18n/inst-lms)
  'prog',
  'lms',
  // phase 5, second part (docs/adr/103): graduation and transcripts (i18n/inst-grad), certificates and credentials
  // (i18n/inst-credentials), quality assurance (i18n/inst-quality)
  'grad',
  'cred',
  'qa',
] as const;
export type InstArea = (typeof INST_AREAS)[number];
/** The lazy pieces of screens that are not an area's own (InstScreenDef.piece). */
export const INST_PIECES = ['prog-setup'] as const;
/** What the frame loads for a screen: its area's piece, or its own (build/inst-<area or piece>.js). */
export type InstScreenPiece = InstArea | (typeof INST_PIECES)[number];

/** The tenant the person works in now, with their roles in it (iam.list_my_memberships). */
export interface InstTenant {
  readonly id: string;
  readonly name: string;
  readonly kind: 'tutor' | 'centre' | 'school' | 'university' | null;
  readonly roles: readonly Role[];
}

/** The kinds of tenant (org.create_tenant); a screen may be for some kinds only (InstScreenDef.kinds). */
export type InstTenantKind = NonNullable<InstTenant['kind']>;

/**
 * The names of the people of the tenant now chosen (iam.get_people, docs/adr/054 §Names): a screen reads the names of the
 * people it shows (`load`, batched by 50, kept per tenant and person while the area lives) and draws `name(id)`; a person
 * the server does not name to the caller (not visible to them, or no name yet) has none. A screen never draws an id.
 */
export interface InstPeople {
  load(ids: readonly (string | null | undefined)[]): Promise<void>;
  /** the person's display name, or null */
  name(id: string): string | null;
  /** keeps a name the person just set (iam.set_display_name), without a new read */
  set(id: string, name: string): void;
  /** how many people's names could not be read (a failed iam.get_people): the area offers Try again */
  failed(): number;
  /** reads the names that failed again */
  retry(): Promise<void>;
}

/** What every screen gets from the area when it is mounted (its `ctx` property). */
export interface InstContext {
  /** the typed client of noema-api (one method per operation: ops.reportGetDashboard({ tenantId }) …) */
  readonly ops: NoemaOpsClient;
  /** the tenant now chosen in the switcher */
  readonly tenant: InstTenant;
  /** the signed-in person's id (the token's subject) */
  readonly person: string;
  /** the route's parameters (':clientId' → params.clientId) and the address's query (after ?) */
  readonly params: Readonly<Record<string, string>>;
  readonly query: Query;
  /** the i18n key of the screen's name (its registry `title`): the heading of its failed or not-found state (S3R3-08) */
  readonly title?: string;
  /** the id of the screen open (its registry `id`): the kit's instViews goes to it with ?view= */
  readonly screen?: string;
  /** true when the person has one of these roles in the tenant */
  can(...roles: readonly Role[]): boolean;
  /** the address of a screen of the registry, e.g. href('tutor.client', { clientId }) */
  href(screenId: string, params?: Readonly<Record<string, string>>, query?: Query): string;
  /** goes to an address of the app (#/…) */
  go(hash: string): void;
  /** a short message at the foot of the screen (Noema.toast) — words already translated; a new one replaces the last */
  toast(text: string): void;
  /** the names of the tenant's people (iam.get_people, cached) */
  readonly people: InstPeople;
  /** every tenant the person is in (for words such as another tenant's name), and choosing one of them */
  readonly tenants: readonly InstTenant[];
  switchTo(tenantId: string): void;
  /** reads the person's memberships again (after joining), then chooses `tenantId` when given */
  refresh(tenantId?: string): Promise<void>;
  /**
   * a term's word in this tenant as a name ("Homerooms"): the institution's own word (Edit Ontology terms, org.get_settings),
   * else its kind's, else the general one (docs/adr/073 §Words). The area reads the own words once and redraws the screen
   * when they arrive or change (S3-02, S3-22); a screen's words come through the kit's instWord / instWords. Absent in a
   * test's hand-made context: the kind's words.
   */
  term?(term: string): string;
}

/** The elements of an area's screens, by tag (src/features/<feature>/ui/inst-elements.ts), handed over by its lazy piece. */
export type InstElements = Readonly<Record<string, CustomElementConstructor>>;
/** Where build/inst-<area>.js leaves its elements: globalThis[INST_AREA_KEY + area] (src/composition/inst-area-piece.ts). */
export const INST_AREA_KEY = '__noemaInstArea:';

/** A screen of the area. The element is a NoemaScreen (light DOM) with a `ctx` property: src/ui/screens/inst/screen.ts InstScreen. */
export interface InstScreenDef {
  /** unique, '<area>.<name>' */
  readonly id: string;
  readonly area: InstArea;
  /** the path under #/inst/ ('' is the area's home, #/inst) */
  readonly path: string;
  /** the custom element's tag ('noema-inst-…'), defined by the area once */
  readonly tag: string;
  /**
   * its element when build/inst.js carries it (the area's home); the areas' elements come with their lazy piece
   * build/inst-<area>.js (InstElements), which the frame loads the first time a screen of that area opens
   */
  readonly element?: CustomElementConstructor;
  /**
   * the lazy piece its element comes with when it is not its area's own: build/inst-<piece>.js, which leaves its elements
   * at globalThis[INST_AREA_KEY + piece] — a screen set up once a term (the registration window, a CASE import) need not
   * weigh on the area's everyday piece (phase-5 review 2 S2-R2-13)
   */
  readonly piece?: InstScreenPiece;
  /** the i18n key of its title (the crumb) */
  readonly title: string;
  /** who sees it: a person with any of these roles in the tenant (the server still checks every operation) */
  readonly roles: readonly Role[];
  /** an entry of the area's nav (screens without one are reached from another screen) */
  readonly nav?: {
    readonly label: string;
    readonly icon: IconName;
    readonly order: number;
    readonly sub?: string;
    /** its words as a sub-tab of its section (docs/adr/073), when they differ from `label`: the Teaching page is the
     * Teaching section's "Overview" */
    readonly tab?: string;
    readonly badge?: InstNavBadge;
  };
  /** the screen above it in the crumbs (a list above its item) */
  readonly parent?: string;
  /** only in tenants of these kinds (absent: every kind), e.g. the tutor's screens in a practice or a centre */
  readonly kinds?: readonly InstTenantKind[];
  /**
   * true: its element is also drawn on Today (the area's home, #/inst), under the overview's tiles, for the people who may
   * open it (its roles and kinds), with Today's context and `data-place="today"` (docs/adr/073 §Today): a feature's own
   * part of the overview (the lessons to reflect on, docs/adr/099). Its area's piece is loaded for it; the part draws
   * nothing when it has nothing to say.
   */
  readonly today?: true;
  /**
   * true: a person without any membership may open it too (the invitation's page, the way in): their context names no
   * tenant (NO_TENANT, roles [])
   */
  readonly open?: true;
  /**
   * asked once per person and tenant when its roles alone do not say who may use it (a unit's role, e.g. the school
   * counsellor's wellbeing alerts, docs/adr/097): its nav entry is shown only once this answers true (a failed ask: false).
   * The server still checks every operation; the screen opened by its address shows the server's refusal.
   */
  readonly shows?: (ctx: InstContext) => Promise<boolean>;
}

/** The tenant of a context for an `open` screen when the person belongs to none yet. */
export const NO_TENANT: InstTenant = Object.freeze({ id: '', name: '', kind: null, roles: Object.freeze([]) });

/**
 * A number beside a nav entry (e.g. the unread notifications): read when the tenant is chosen and again when a screen
 * asks for it (it dispatches INST_BADGES_EVENT); hidden when 0. `label` is an i18n key with {n} for screen readers.
 */
export interface InstNavBadge {
  count(ctx: InstContext): Promise<number>;
  readonly label: string;
  /** the words under its number on the overview's tile (an i18n key with {n}; absent: the entry's label) */
  readonly tile?: string;
}

/** a screen dispatches this (bubbling) after a change that moves a nav badge, so the area reads the badges again */
/** the event a screen dispatches (bubbling) after it saved the institution's words: the area reads them again (docs/adr/073) */
export const INST_TERMS_EVENT = 'inst-terms';
export const INST_BADGES_EVENT = 'noema-inst-badges';

export interface InstMatch {
  readonly screen: InstScreenDef;
  readonly params: Readonly<Record<string, string>>;
  readonly query: Query;
}

export interface InstRegistry {
  readonly screens: readonly InstScreenDef[];
  /** the screen of an address (#/inst/…), or null */
  match(hash: string): InstMatch | null;
  href(screenId: string, params?: Readonly<Record<string, string>>, query?: Query): string;
  /** the nav entries a person with these roles sees in a tenant of this kind, in order */
  nav(roles: readonly Role[], kind?: InstTenant['kind']): readonly InstScreenDef[];
  get(screenId: string): InstScreenDef | undefined;
}

export const sees = (s: Pick<InstScreenDef, 'roles'>, roles: readonly Role[]): boolean => s.roles.some(r => roles.includes(r));
/** is the screen for a tenant of this kind (a tenant of no known kind shows every screen) */
export const fits = (s: Pick<InstScreenDef, 'kinds'>, kind: InstTenant['kind'] | undefined): boolean =>
  !s.kinds || !kind || s.kinds.includes(kind);
/** may a person with these roles, in a tenant of this kind, open the screen */
export const opens = (s: InstScreenDef, t: Pick<InstTenant, 'roles' | 'kind'>): boolean => sees(s, t.roles) && fits(s, t.kind);

/** The registry over every module's screens; refuses two screens with one id or one tag. */
export function instRegistry(modules: readonly (readonly InstScreenDef[])[]): InstRegistry {
  const screens = modules.flat();
  const ids = new Set<string>(),
    tags = new Set<string>();
  for (const s of screens) {
    if (ids.has(s.id)) throw new Error(`two institution screens are named ${s.id}`);
    if (tags.has(s.tag)) throw new Error(`two institution screens use the tag ${s.tag}`);
    if (!s.id.startsWith(s.area + '.')) throw new Error(`the screen ${s.id} must start with its area (${s.area}.)`);
    if (!/^noema-inst-[a-z0-9-]+$/.test(s.tag)) throw new Error(`the screen ${s.id}: its tag must be noema-inst-…`);
    ids.add(s.id);
    tags.add(s.tag);
  }
  const routes = defineRoutes(Object.fromEntries(screens.map(s => [s.id, ('/inst/' + s.path).replace(/\/+$/, '')])));
  const byId = new Map(screens.map(s => [s.id, s]));
  return {
    screens,
    match(hash) {
      const m = routes.match(hash);
      const screen = m ? byId.get(m.name) : undefined;
      return m && screen ? { screen, params: m.params, query: m.query } : null;
    },
    href(screenId, params = {}, query) {
      return routes.href(screenId, params, query);
    },
    nav(roles, kind) {
      return screens.filter(s => s.nav && sees(s, roles) && fits(s, kind)).sort((a, b) => (a.nav?.order ?? 0) - (b.nav?.order ?? 0));
    },
    get: id => byId.get(id),
  };
}

/** '#/inst/…' → true (the shell's page "inst") */
export const isInstHash = (hash: string): boolean => splitHash(hash).path[0] === 'inst';
