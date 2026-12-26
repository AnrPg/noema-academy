/**
 * Roster connectors over the network (plan S1-SSO, docs/adr/079, ADR 021: an anti-corruption layer each), through the
 * server's pinned fetch (https to public addresses only):
 *
 *  · OneRoster 1.2 REST (1EdTech): OAuth 2 client credentials at the source's token URL (client id and the sealed secret),
 *    then GET <base>/ims/oneroster/rostering/v1p2/{users,classes,enrollments}, 100 at a time (limit/offset).
 *  · Google Classroom: a service account with domain-wide delegation (its JSON key, sealed; `subject` the admin it acts
 *    for): a signed JWT (RS256) for an access token, then courses, their students and teachers (pageToken).
 *  · Microsoft School Data Sync: SDS puts the school's roster into Microsoft 365 Education, read through Microsoft Graph's
 *    education API with an Entra app's client credentials: /education/users, /education/classes and each class's members
 *    and teachers (@odata.nextLink).
 *
 * A source that cannot be reached, or answers 5xx, is dependency.unavailable (rule source_unreachable); one that refuses
 * the credentials is auth.forbidden (rule source_refused).
 */
import { NoemaError } from '../../kernel/errors.ts';
import { err, ok, type AsyncResult } from '../../kernel/result.ts';
import { fromBase64, toBase64, utf8Bytes } from '../../kernel/bytes.ts';
import {
  roleOf,
  type Roster,
  type RosterClass,
  type RosterEnrolment,
  type RosterGuardian,
  type RosterPerson,
  type RosterProblem,
  type SourceSettings,
} from '../../contracts/roster.ts';
import type { ToolFetch } from '../tool-http/rest.ts';

const PAGE = 100;
/** the most pages one list reads (a runaway server stops here) */
const MAX_PAGES = 500;

const unreachable = (what: string): NoemaError =>
  new NoemaError('dependency.unavailable', `the roster source does not answer: ${what}`, {
    retryable: true,
    params: { rule: 'source_unreachable' },
  });
const refused = (status: number): NoemaError =>
  new NoemaError('auth.forbidden', `the roster source refused the credentials (${String(status)})`, {
    params: { rule: 'source_refused', status },
  });

interface Http {
  get(url: string, token: string): Promise<unknown>;
  form(url: string, form: Record<string, string>, basic?: string): Promise<unknown>;
}

function http(fetch: ToolFetch): Http {
  const read = async (url: string, init: Parameters<ToolFetch>[1]): Promise<unknown> => {
    let res: Awaited<ReturnType<ToolFetch>>;
    try {
      res = await fetch(url, init);
    } catch (e) {
      throw unreachable(e instanceof Error ? e.message : 'fetch failed');
    }
    if (res.status === 401 || res.status === 403) throw refused(res.status);
    if (res.status < 200 || res.status >= 300) throw unreachable(`HTTP ${String(res.status)}`);
    try {
      return JSON.parse(await res.text()) as unknown;
    } catch {
      throw unreachable('not JSON');
    }
  };
  return {
    get: (url, token) => read(url, { method: 'GET', headers: { authorization: `Bearer ${token}`, accept: 'application/json' } }),
    form: (url, form, basic) =>
      read(url, {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          accept: 'application/json',
          ...(basic ? { authorization: `Basic ${basic}` } : {}),
        },
        body: new URLSearchParams(form).toString(),
      }),
  };
}

type J = Record<string, unknown>;
const obj = (v: unknown): J => (v && typeof v === 'object' && !Array.isArray(v) ? (v as J) : {});
const arr = (v: unknown): J[] => (Array.isArray(v) ? v.map(obj) : []);
const s = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');
const tokenOf = (v: unknown): string => {
  const t = s(obj(v)['access_token']);
  if (!t) throw unreachable('no access token');
  return t;
};

async function guard(run: () => Promise<Roster>): AsyncResult<Roster> {
  try {
    return ok(await run());
  } catch (e) {
    return err(NoemaError.from(e));
  }
}

/* ── OneRoster 1.2 REST ──────────────────────────────────────────────────────────────────────────────────────────── */
export function readOneRosterRest(
  fetch: ToolFetch,
  st: Extract<SourceSettings, { kind: 'oneroster_rest' }>,
  secret: string,
): AsyncResult<Roster> {
  const h = http(fetch);
  return guard(async () => {
    const basic = toBase64(utf8Bytes(`${st.clientId}:${secret}`));
    const token = tokenOf(
      await h.form(
        st.tokenUrl,
        { grant_type: 'client_credentials', scope: 'https://purl.imsglobal.org/spec/or/v1p2/scope/roster.readonly' },
        basic,
      ),
    );
    const base = `${st.baseUrl.replace(/\/+$/, '')}/ims/oneroster/rostering/v1p2`;
    const all = async (what: 'users' | 'classes' | 'enrollments'): Promise<J[]> => {
      const out: J[] = [];
      for (let page = 0; page < MAX_PAGES; page++) {
        const got = arr(obj(await h.get(`${base}/${what}?limit=${String(PAGE)}&offset=${String(page * PAGE)}`, token))[what]);
        out.push(...got);
        if (got.length < PAGE) break;
      }
      return out;
    };
    const live = (x: J): boolean => s(x['status']).toLowerCase() !== 'tobedeleted';
    const problems: RosterProblem[] = [];
    const people: RosterPerson[] = [];
    const guardians: RosterGuardian[] = [];
    for (const u of (await all('users')).filter(live)) {
      if (u['enabledUser'] === false || s(u['enabledUser']).toLowerCase() === 'false') continue;
      const roles = arr(u['roles']);
      const primary = roles.find(r => s(r['roleType']).toLowerCase() === 'primary') ?? roles[0];
      const role = roleOf(s(primary?.['role'] ?? u['role']));
      const id = s(u['sourcedId']);
      if (!role) {
        problems.push({ at: `users/${id}`, code: 'bad_role', field: 'role' });
        continue;
      }
      people.push({
        externalId: id,
        role,
        givenName: s(u['preferredFirstName']) || s(u['givenName']),
        familyName: s(u['preferredLastName']) || s(u['familyName']),
        email: s(u['email']) || null,
        grade: s(Array.isArray(u['grades']) ? (u['grades'] as unknown[])[0] : u['grades']) || null,
      });
      if (role === 'guardian')
        for (const a of arr(u['agents'])) guardians.push({ guardianExternalId: id, learnerExternalId: s(a['sourcedId']) });
    }
    const classes: RosterClass[] = (await all('classes')).filter(live).map(c => ({ externalId: s(c['sourcedId']), title: s(c['title']) }));
    const enrolments: RosterEnrolment[] = [];
    for (const e of (await all('enrollments')).filter(live)) {
      const role = roleOf(s(e['role']));
      if (role === 'learner' || role === 'teacher')
        enrolments.push({ classExternalId: s(obj(e['class'])['sourcedId']), personExternalId: s(obj(e['user'])['sourcedId']), role });
    }
    return { people, classes, enrolments, guardians, problems };
  });
}

/* ── Google Classroom ────────────────────────────────────────────────────────────────────────────────────────────── */
const b64url = (b: Uint8Array): string => toBase64(b).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** A service account's signed assertion (RFC 7523) for Google's token endpoint. */
export async function googleAssertion(key: { client_email: string; private_key: string; subject: string }, now: number): Promise<string> {
  const head = b64url(utf8Bytes(JSON.stringify({ alg: 'RS256', typ: 'JWT' })));
  const iat = Math.floor(now / 1000);
  const claims = b64url(
    utf8Bytes(
      JSON.stringify({
        iss: key.client_email,
        sub: key.subject,
        scope: [
          'https://www.googleapis.com/auth/classroom.courses.readonly',
          'https://www.googleapis.com/auth/classroom.rosters.readonly',
          'https://www.googleapis.com/auth/classroom.profile.emails',
        ].join(' '),
        aud: 'https://oauth2.googleapis.com/token',
        iat,
        exp: iat + 3600,
      }),
    ),
  );
  const pem = key.private_key.replace(/-----[A-Z ]+-----/g, '').replace(/\s+/g, '');
  const der = fromBase64(pem);
  if (!der) throw refused(0);
  const k = await crypto.subtle.importKey('pkcs8', new Uint8Array(der), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', k, new Uint8Array(utf8Bytes(`${head}.${claims}`))));
  return `${head}.${claims}.${b64url(sig)}`;
}

export function readGoogleClassroom(fetch: ToolFetch, secret: string, now: number): AsyncResult<Roster> {
  const h = http(fetch);
  return guard(async () => {
    let key: { client_email: string; private_key: string; subject: string };
    try {
      key = JSON.parse(secret) as typeof key;
    } catch {
      throw refused(0);
    }
    if (!key.client_email || !key.private_key || !key.subject) throw refused(0);
    const token = tokenOf(
      await h.form('https://oauth2.googleapis.com/token', {
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion: await googleAssertion(key, now),
      }),
    );
    const API = 'https://classroom.googleapis.com/v1';
    const pages = async (url: string, field: string): Promise<J[]> => {
      const out: J[] = [];
      let next = '';
      for (let i = 0; i < MAX_PAGES; i++) {
        const body = obj(
          await h.get(
            `${url}${url.includes('?') ? '&' : '?'}pageSize=${String(PAGE)}${next ? `&pageToken=${encodeURIComponent(next)}` : ''}`,
            token,
          ),
        );
        out.push(...arr(body[field]));
        next = s(body['nextPageToken']);
        if (!next) break;
      }
      return out;
    };
    const people = new Map<string, RosterPerson>();
    const classes: RosterClass[] = [];
    const enrolments: RosterEnrolment[] = [];
    const person = (p: J, role: 'learner' | 'teacher'): string => {
      const prof = obj(p['profile']);
      const id = s(p['userId']) || s(prof['id']);
      const name = obj(prof['name']);
      if (!people.has(id) || role === 'teacher')
        people.set(id, {
          externalId: id,
          role: people.get(id)?.role === 'teacher' ? 'teacher' : role,
          givenName: s(name['givenName']),
          familyName: s(name['familyName']),
          email: s(prof['emailAddress']) || null,
          grade: null,
        });
      return id;
    };
    for (const c of await pages(`${API}/courses?courseStates=ACTIVE`, 'courses')) {
      const id = s(c['id']);
      classes.push({ externalId: id, title: s(c['name']) + (s(c['section']) ? ` · ${s(c['section'])}` : '') });
      for (const t of await pages(`${API}/courses/${encodeURIComponent(id)}/teachers`, 'teachers'))
        enrolments.push({ classExternalId: id, personExternalId: person(t, 'teacher'), role: 'teacher' });
      for (const st of await pages(`${API}/courses/${encodeURIComponent(id)}/students`, 'students'))
        enrolments.push({ classExternalId: id, personExternalId: person(st, 'learner'), role: 'learner' });
    }
    return { people: [...people.values()], classes, enrolments, guardians: [], problems: [] };
  });
}

/* ── Microsoft School Data Sync (Microsoft Graph education) ─────────────────────────────────────────────────────── */
export function readMicrosoftSds(fetch: ToolFetch, st: Extract<SourceSettings, { kind: 'ms_sds' }>, secret: string): AsyncResult<Roster> {
  const h = http(fetch);
  return guard(async () => {
    const token = tokenOf(
      await h.form(`https://login.microsoftonline.com/${encodeURIComponent(st.directoryTenant)}/oauth2/v2.0/token`, {
        grant_type: 'client_credentials',
        client_id: st.clientId,
        client_secret: secret,
        scope: 'https://graph.microsoft.com/.default',
      }),
    );
    const G = 'https://graph.microsoft.com/v1.0';
    const pages = async (url: string): Promise<J[]> => {
      const out: J[] = [];
      let next: string = url;
      for (let i = 0; i < MAX_PAGES && next; i++) {
        const body = obj(await h.get(next, token));
        out.push(...arr(body['value']));
        next = s(body['@odata.nextLink']);
        // the next page is Graph's own address, nothing else
        if (next && !next.startsWith(`${G}/`)) throw unreachable('a next page elsewhere');
      }
      return out;
    };
    const problems: RosterProblem[] = [];
    const people: RosterPerson[] = [];
    for (const u of await pages(`${G}/education/users?$top=${String(PAGE)}`)) {
      const role = roleOf(s(u['primaryRole']));
      if (!role) {
        problems.push({ at: `users/${s(u['id'])}`, code: 'bad_role', field: 'primaryRole' });
        continue;
      }
      if (u['accountEnabled'] === false) continue;
      people.push({
        externalId: s(u['id']),
        role,
        givenName: s(u['givenName']),
        familyName: s(u['surname']),
        email: s(u['mail']) || s(u['userPrincipalName']) || null,
        grade: s(obj(u['student'])['grade']) || null,
      });
    }
    const classes: RosterClass[] = [];
    const enrolments: RosterEnrolment[] = [];
    for (const c of await pages(`${G}/education/classes?$top=${String(PAGE)}`)) {
      const id = s(c['id']);
      classes.push({ externalId: id, title: s(c['displayName']) });
      const teachers = new Set((await pages(`${G}/education/classes/${encodeURIComponent(id)}/teachers`)).map(t => s(t['id'])));
      for (const t of teachers) enrolments.push({ classExternalId: id, personExternalId: t, role: 'teacher' });
      for (const m of await pages(`${G}/education/classes/${encodeURIComponent(id)}/members`))
        if (!teachers.has(s(m['id']))) enrolments.push({ classExternalId: id, personExternalId: s(m['id']), role: 'learner' });
    }
    return { people, classes, enrolments, guardians: [], problems };
  });
}
