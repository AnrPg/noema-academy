/**
 * SCIM 2.0 (RFC 7643, 7644) as a roster source (plan S1-SSO, docs/adr/079), pure: an identity provider (Entra ID,
 * Google, Okta, a SAML IdP's provisioning) pushes Users and Groups; each request changes the roster the source's
 * ExternalIdMap holds (rosterOfMap), and the application plans and applies it like any import. A User is a person (its
 * id is its externalId, else its userName), a Group a class (its id its externalId, else one made for it), a Group's
 * members its enrolments (as teachers when the person's role is teacher or staff). `active: false` or DELETE removes a
 * person (their membership made by the source ends); a PATCH that sets `active: true` again brings them back.
 *
 * Supported: POST, GET (one, or a list with `filter` userName/externalId/displayName eq "…", startIndex, count), PUT,
 * PATCH (add, replace, remove; the paths active, userName, name.givenName, name.familyName, emails, userType, roles,
 * displayName, members, members[value eq "…"]) and DELETE of /Users and /Groups; /ServiceProviderConfig,
 * /ResourceTypes and /Schemas. Nothing else of the standard (bulk, sort, etag, change password) is.
 */
import {
  EXTERNAL_ID_PATTERN,
  roleOf,
  type ExternalIdEntry,
  type Roster,
  type RosterPerson,
  type RosterRole,
} from '../../../contracts/roster.ts';

export const SCIM_USER = 'urn:ietf:params:scim:schemas:core:2.0:User';
export const SCIM_GROUP = 'urn:ietf:params:scim:schemas:core:2.0:Group';
export const SCIM_LIST = 'urn:ietf:params:scim:api:messages:2.0:ListResponse';
export const SCIM_ERROR = 'urn:ietf:params:scim:api:messages:2.0:Error';
export const SCIM_PATCH = 'urn:ietf:params:scim:api:messages:2.0:PatchOp';
/** the most resources one list answers */
export const SCIM_MAX_PAGE = 200;

const ID = new RegExp(EXTERNAL_ID_PATTERN);
type J = Record<string, unknown>;
const obj = (v: unknown): J => (v && typeof v === 'object' && !Array.isArray(v) ? (v as J) : {});
const str = (v: unknown): string => (typeof v === 'string' ? v : '');

export interface ScimFailure {
  readonly status: number;
  readonly scimType?: string;
  readonly detail: string;
}
export const scimError = (f: ScimFailure): J => ({
  schemas: [SCIM_ERROR],
  status: String(f.status),
  ...(f.scimType ? { scimType: f.scimType } : {}),
  detail: f.detail,
});

export type ScimResult =
  | { readonly ok: true; readonly roster: Roster; readonly id: string; readonly created: boolean }
  | { readonly ok: false; readonly error: ScimFailure };
const fail = (status: number, detail: string, scimType?: string): ScimResult => ({
  ok: false,
  error: { status, detail, ...(scimType ? { scimType } : {}) },
});

/* ── reading a User ─────────────────────────────────────────────────────────────────────────────────────────────── */
interface UserFields {
  userName: string;
  givenName: string;
  familyName: string;
  email: string | null;
  role: RosterRole;
  active: boolean;
}

function emailOf(emails: unknown, userName: string): string | null {
  const list = Array.isArray(emails) ? emails.map(obj) : [];
  const primary = list.find(e => e['primary'] === true) ?? list.find(e => str(e['type']) === 'work') ?? list[0];
  const v = str(primary?.['value']) || (userName.includes('@') ? userName : '');
  return v ? v.trim().toLowerCase() : null;
}

function roleFrom(u: J, fallback: RosterRole): RosterRole {
  const roles = Array.isArray(u['roles']) ? u['roles'].map(obj) : [];
  const named = [str(u['userType']), ...roles.map(r => str(r['value']))].map(roleOf).find(r => r !== null);
  return named ?? fallback;
}

function userFields(u: J, fallback: RosterRole): UserFields | null {
  const userName = str(u['userName']).trim();
  if (!userName) return null;
  const name = obj(u['name']);
  return {
    userName,
    givenName: str(name['givenName']) || str(u['displayName']) || userName.split('@')[0] || userName,
    familyName: str(name['familyName']),
    email: emailOf(u['emails'], userName),
    role: roleFrom(u, fallback),
    active: u['active'] !== false && str(u['active']).toLowerCase() !== 'false',
  };
}

const personOf = (id: string, f: UserFields): RosterPerson => ({
  externalId: id,
  role: f.role,
  givenName: f.givenName,
  familyName: f.familyName,
  email: f.email,
  grade: null,
});

/** a person out of the roster: and their enrolments and guardian links */
const withoutPerson = (r: Roster, id: string): Roster => ({
  ...r,
  people: r.people.filter(p => p.externalId !== id),
  enrolments: r.enrolments.filter(e => e.personExternalId !== id),
  guardians: r.guardians.filter(g => g.guardianExternalId !== id && g.learnerExternalId !== id),
});
const withPerson = (r: Roster, p: RosterPerson): Roster => ({ ...r, people: [...r.people.filter(x => x.externalId !== p.externalId), p] });

/** the fields last applied of a person the map holds (active or removed) */
function storedUser(map: readonly ExternalIdEntry[], id: string): (UserFields & { userName: string }) | null {
  const e = map.find(x => x.kind === 'person' && x.externalId === id);
  if (!e) return null;
  const email = e.values['email'] ?? null;
  return {
    userName: e.values['userName'] ?? email ?? id,
    givenName: e.values['givenName'] ?? '',
    familyName: e.values['familyName'] ?? '',
    email,
    role: (e.values['role'] as RosterRole | undefined) ?? 'learner',
    active: e.state === 'active',
  };
}

/** POST /Users */
export function createUser(r: Roster, map: readonly ExternalIdEntry[], body: unknown, fallback: RosterRole): ScimResult {
  const u = obj(body);
  const f = userFields(u, fallback);
  if (!f) return fail(400, 'userName is required', 'invalidValue');
  const id = str(u['externalId']).trim() || f.userName.toLowerCase();
  if (!ID.test(id)) return fail(400, 'the id may hold no spaces or "|"', 'invalidValue');
  const taken = r.people.find(p => p.externalId === id || (f.email !== null && p.email === f.email));
  if (taken) return fail(409, 'a user with this userName or externalId exists', 'uniqueness');
  const existed = map.some(e => e.kind === 'person' && e.externalId === id);
  return { ok: true, roster: f.active ? withPerson(r, personOf(id, f)) : r, id, created: !existed };
}

/** PUT /Users/{id} */
export function replaceUser(r: Roster, map: readonly ExternalIdEntry[], id: string, body: unknown, fallback: RosterRole): ScimResult {
  if (!storedUser(map, id)) return fail(404, 'no such user');
  const f = userFields(obj(body), fallback);
  if (!f) return fail(400, 'userName is required', 'invalidValue');
  return { ok: true, roster: f.active ? withPerson(r, personOf(id, f)) : withoutPerson(r, id), id, created: false };
}

/** PATCH /Users/{id} */
export function patchUser(r: Roster, map: readonly ExternalIdEntry[], id: string, body: unknown): ScimResult {
  const was = storedUser(map, id);
  if (!was) return fail(404, 'no such user');
  const ops = Array.isArray(obj(body)['Operations']) ? (obj(body)['Operations'] as unknown[]).map(obj) : null;
  if (!ops) return fail(400, 'a PatchOp needs Operations', 'invalidSyntax');
  const f: UserFields = { ...was };
  const set = (path: string, value: unknown, remove: boolean): boolean => {
    const p = path.toLowerCase();
    if (p === 'active') f.active = !remove && value !== false && str(value).toLowerCase() !== 'false';
    else if (p === 'username') f.userName = str(value) || f.userName;
    else if (p === 'name.givenname') f.givenName = remove ? '' : str(value);
    else if (p === 'name.familyname') f.familyName = remove ? '' : str(value);
    else if (p === 'name') {
      const n = obj(value);
      if ('givenName' in n) f.givenName = str(n['givenName']);
      if ('familyName' in n) f.familyName = str(n['familyName']);
    } else if (p.startsWith('emails')) {
      const v = Array.isArray(value) ? emailOf(value, '') : str(value).trim().toLowerCase();
      f.email = remove ? null : v || f.email;
    } else if (p === 'usertype' || p === 'roles')
      f.role = remove ? f.role : roleFrom(p === 'roles' ? { roles: value } : { userType: value }, f.role);
    else if (p === 'displayname' || p === 'externalid' || p.startsWith('urn:')) return true;
    else return false;
    return true;
  };
  for (const op of ops) {
    const kind = str(op['op']).toLowerCase();
    if (!['add', 'replace', 'remove'].includes(kind)) return fail(400, `op ${kind}`, 'invalidSyntax');
    const path = str(op['path']);
    if (path) {
      if (!set(path, op['value'], kind === 'remove')) return fail(400, `path ${path}`, 'invalidPath');
    } else
      for (const [k, v] of Object.entries(obj(op['value'])))
        if (!set(k, v, kind === 'remove')) return fail(400, `path ${k}`, 'invalidPath');
  }
  return { ok: true, roster: f.active ? withPerson(r, personOf(id, f)) : withoutPerson(r, id), id, created: false };
}

/** DELETE /Users/{id} */
export function deleteUser(r: Roster, map: readonly ExternalIdEntry[], id: string): ScimResult {
  if (!storedUser(map, id)) return fail(404, 'no such user');
  return { ok: true, roster: withoutPerson(r, id), id, created: false };
}

/* ── Groups ─────────────────────────────────────────────────────────────────────────────────────────────────────── */
const membersOf = (v: unknown): string[] => (Array.isArray(v) ? v.map(m => str(obj(m)['value'])).filter(Boolean) : []);

function withClass(r: Roster, id: string, title: string, members: readonly string[]): Roster {
  const people = new Map(r.people.map(p => [p.externalId, p]));
  const enrolments = members
    .filter(m => people.has(m))
    .map(m => {
      const role = people.get(m)?.role;
      return {
        classExternalId: id,
        personExternalId: m,
        role: role === 'teacher' || role === 'staff' ? ('teacher' as const) : ('learner' as const),
      };
    });
  return {
    ...r,
    classes: [...r.classes.filter(c => c.externalId !== id), { externalId: id, title }],
    enrolments: [...r.enrolments.filter(e => e.classExternalId !== id), ...enrolments],
  };
}
const withoutClass = (r: Roster, id: string): Roster => ({
  ...r,
  classes: r.classes.filter(c => c.externalId !== id),
  enrolments: r.enrolments.filter(e => e.classExternalId !== id),
});

/** POST /Groups (`newId`: the id of a group that brings no externalId) */
export function createGroup(r: Roster, map: readonly ExternalIdEntry[], body: unknown, newId: () => string): ScimResult {
  const g = obj(body);
  const title = str(g['displayName']).trim();
  if (!title) return fail(400, 'displayName is required', 'invalidValue');
  const id = str(g['externalId']).trim() || newId();
  if (!ID.test(id)) return fail(400, 'the id may hold no spaces or "|"', 'invalidValue');
  if (r.classes.some(c => c.externalId === id)) return fail(409, 'a group with this externalId exists', 'uniqueness');
  const existed = map.some(e => e.kind === 'class' && e.externalId === id);
  return { ok: true, roster: withClass(r, id, title, membersOf(g['members'])), id, created: !existed };
}

/** PUT /Groups/{id} */
export function replaceGroup(r: Roster, id: string, body: unknown): ScimResult {
  if (!r.classes.some(c => c.externalId === id)) return fail(404, 'no such group');
  const g = obj(body);
  const title = str(g['displayName']).trim();
  if (!title) return fail(400, 'displayName is required', 'invalidValue');
  return { ok: true, roster: withClass(r, id, title, membersOf(g['members'])), id, created: false };
}

/** PATCH /Groups/{id} */
export function patchGroup(r: Roster, id: string, body: unknown): ScimResult {
  const c = r.classes.find(x => x.externalId === id);
  if (!c) return fail(404, 'no such group');
  const ops = Array.isArray(obj(body)['Operations']) ? (obj(body)['Operations'] as unknown[]).map(obj) : null;
  if (!ops) return fail(400, 'a PatchOp needs Operations', 'invalidSyntax');
  let title = c.title;
  const members = new Set(r.enrolments.filter(e => e.classExternalId === id).map(e => e.personExternalId));
  for (const op of ops) {
    const kind = str(op['op']).toLowerCase();
    const path = str(op['path']);
    const one = /^members\[value eq "([^"]+)"\]$/i.exec(path);
    if (kind === 'remove' && one?.[1]) members.delete(one[1]);
    else if (path.toLowerCase() === 'members' || (!path && Array.isArray(obj(op['value'])['members']))) {
      const list = membersOf(path ? op['value'] : obj(op['value'])['members']);
      if (kind === 'replace') members.clear();
      if (kind === 'remove') {
        if (!list.length) members.clear();
        for (const m of list) members.delete(m);
      } else for (const m of list) members.add(m);
    } else if (path.toLowerCase() === 'displayname' && kind !== 'remove') title = str(op['value']).trim() || title;
    else if (!path && kind !== 'remove' && str(obj(op['value'])['displayName'])) title = str(obj(op['value'])['displayName']).trim();
    else if (path.toLowerCase() === 'externalid') continue;
    else return fail(400, `path ${path}`, 'invalidPath');
  }
  return { ok: true, roster: withClass(r, id, title, [...members]), id, created: false };
}

/** DELETE /Groups/{id} */
export function deleteGroup(r: Roster, id: string): ScimResult {
  if (!r.classes.some(c => c.externalId === id)) return fail(404, 'no such group');
  return { ok: true, roster: withoutClass(r, id), id, created: false };
}

/* ── what a request names ────────────────────────────────────────────────────────────────────────────────────────── */
/**
 * The entries one request can touch (phase-4 reviews S1-09, S1-R2-12): a User's ids (the path's, its externalId, its
 * userName) and addresses, so that a taken id or address is found; a Group's ids and every member its body names. The
 * application plans the change on the part of the map they touch (RosterStore.mapSlice), not on the whole roster.
 */
export function namedBy(
  users: boolean,
  id: string | undefined,
  body: unknown,
  groupId: string,
): { readonly people: string[]; readonly emails: string[]; readonly classes: string[] } {
  const b = obj(body);
  const people = new Set<string>();
  const emails = new Set<string>();
  const classes = new Set<string>();
  const ext = str(b['externalId']).trim();
  if (users) {
    if (id !== undefined) people.add(id);
    if (ext) people.add(ext);
    const userName = str(b['userName']).trim();
    if (userName) people.add(userName.toLowerCase());
    const email = emailOf(b['emails'], userName);
    if (email) emails.add(email);
    for (const e of Array.isArray(b['emails']) ? b['emails'].map(obj) : [])
      if (str(e['value'])) emails.add(str(e['value']).trim().toLowerCase());
  } else {
    if (id !== undefined) classes.add(id);
    else classes.add(ext || groupId);
    for (const m of membersOf(b['members'])) people.add(m);
    for (const op of Array.isArray(b['Operations']) ? (b['Operations'] as unknown[]).map(obj) : []) {
      const one = /^members\[value eq "([^"]+)"\]$/i.exec(str(op['path']));
      if (one?.[1]) people.add(one[1]);
      for (const m of [...membersOf(op['value']), ...membersOf(obj(op['value'])['members'])]) people.add(m);
    }
  }
  return { people: [...people].filter(x => ID.test(x)), emails: [...emails], classes: [...classes].filter(x => ID.test(x)) };
}

/* ── resources ──────────────────────────────────────────────────────────────────────────────────────────────────── */
export function userResource(map: readonly ExternalIdEntry[], id: string, base: string): J | null {
  const u = storedUser(map, id);
  if (!u) return null;
  const e = map.find(x => x.kind === 'person' && x.externalId === id);
  return {
    schemas: [SCIM_USER],
    id,
    externalId: id,
    userName: u.userName,
    name: { givenName: u.givenName, familyName: u.familyName },
    displayName: `${u.givenName} ${u.familyName}`.trim(),
    ...(u.email ? { emails: [{ value: u.email, type: 'work', primary: true }] } : {}),
    userType: u.role,
    active: u.active,
    meta: {
      resourceType: 'User',
      location: `${base}/Users/${encodeURIComponent(id)}`,
      ...(e ? { lastModified: new Date(e.updatedAt).toISOString() } : {}),
    },
  };
}

export function groupResource(r: Roster, map: readonly ExternalIdEntry[], id: string, base: string): J | null {
  const c = r.classes.find(x => x.externalId === id);
  if (!c) return null;
  const e = map.find(x => x.kind === 'class' && x.externalId === id);
  return {
    schemas: [SCIM_GROUP],
    id,
    externalId: id,
    displayName: c.title,
    members: r.enrolments
      .filter(x => x.classExternalId === id)
      .map(x => ({ value: x.personExternalId, $ref: `${base}/Users/${encodeURIComponent(x.personExternalId)}` })),
    meta: {
      resourceType: 'Group',
      location: `${base}/Groups/${encodeURIComponent(id)}`,
      ...(e ? { lastModified: new Date(e.updatedAt).toISOString() } : {}),
    },
  };
}

/** A list's filter: `<attribute> eq "<value>"` (null: none; false: one we do not support). */
export function filterOf(raw: string | null): { readonly attribute: string; readonly value: string } | null | false {
  if (!raw?.trim()) return null;
  const m = /^\s*([A-Za-z.]+)\s+eq\s+"((?:[^"\\]|\\.)*)"\s*$/i.exec(raw);
  return m?.[1] && m[2] !== undefined ? { attribute: m[1].toLowerCase(), value: m[2].replace(/\\(.)/g, '$1') } : false;
}

export const listResponse = (all: readonly J[], startIndex: number, count: number): J => {
  const start = Math.max(1, Math.trunc(startIndex) || 1);
  const n = Math.min(SCIM_MAX_PAGE, Math.max(0, Number.isFinite(count) ? Math.trunc(count) : SCIM_MAX_PAGE));
  const page = all.slice(start - 1, start - 1 + n);
  return { schemas: [SCIM_LIST], totalResults: all.length, startIndex: start, itemsPerPage: page.length, Resources: page };
};

export const serviceProviderConfig = (docs: string): J => ({
  schemas: ['urn:ietf:params:scim:schemas:core:2.0:ServiceProviderConfig'],
  documentationUri: docs,
  patch: { supported: true },
  bulk: { supported: false, maxOperations: 0, maxPayloadSize: 0 },
  filter: { supported: true, maxResults: SCIM_MAX_PAGE },
  changePassword: { supported: false },
  sort: { supported: false },
  etag: { supported: false },
  authenticationSchemes: [{ type: 'oauthbearertoken', name: 'Bearer token', description: 'The SCIM token iam.configure_sso issued' }],
});

export const resourceTypes = (base: string): J =>
  listResponse(
    [
      {
        schemas: ['urn:ietf:params:scim:schemas:core:2.0:ResourceType'],
        id: 'User',
        name: 'User',
        endpoint: '/Users',
        schema: SCIM_USER,
        meta: { location: `${base}/ResourceTypes/User`, resourceType: 'ResourceType' },
      },
      {
        schemas: ['urn:ietf:params:scim:schemas:core:2.0:ResourceType'],
        id: 'Group',
        name: 'Group',
        endpoint: '/Groups',
        schema: SCIM_GROUP,
        meta: { location: `${base}/ResourceTypes/Group`, resourceType: 'ResourceType' },
      },
    ],
    1,
    SCIM_MAX_PAGE,
  );
