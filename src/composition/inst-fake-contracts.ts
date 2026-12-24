/**
 * The server contracts agreed in the phase-2 review's second round that the screens already use (the screens' brief,
 * "server pieces the screens need"), answered by the fake API wherever noema-api in this tree does not answer them yet —
 * so the screens' tests and gates run against the contract, and step aside by themselves once the real operations are in
 * (each shim first asks the operation registry whether the server already has it):
 *
 *   iam.list_members `q`               a name search: the members whose name holds the words (case ignored)
 *   comm.get_push_state                {tenantId, endpoint} → {subscribed, accountMatches}
 *   comm.get_notifications             each notification's `subject` (a short title: the assignment's or the class's);
 *                                      its `link` is left out (the screen finds the address from the kind and ids)
 *   iam.get_people                     also the name of a learner's or guardian's own private tutor
 *   assign.list_submissions            each learner's `excused` (the teacher excused them: neither late nor missing)
 *
 * The client side of a new operation (its kind and its method on the typed client) is src/composition/inst-agreed.ts.
 */
import { OPERATIONS } from '../contracts/operations/catalog/index.ts';
import type { MemoryTenancy } from '../adapters/memory/tenancy.ts';
import { AGREED_KINDS } from './inst-agreed.ts';

type Json = Record<string, unknown>;
const op = (name: string) => OPERATIONS.find(o => o.name === name);
const props = (schema: unknown): Json => (schema as { properties?: Json } | undefined)?.properties ?? {};

/** does the server's contract of `name` know the input field `field` */
const hasInput = (name: string, field: string): boolean => field in props(op(name)?.input);
/** does a notification of comm.get_notifications carry `field` */
const notificationHas = (field: string): boolean => {
  const out = props(op('comm.get_notifications')?.output);
  return field in props((out['notifications'] as { items?: unknown } | undefined)?.items);
};

/** does a row of assign.list_submissions carry `field` */
const submissionHas = (field: string): boolean => {
  const out = props(op('assign.list_submissions')?.output);
  return field in props((out['submissions'] as { items?: unknown } | undefined)?.items);
};

const personOf = (req: Request): string => (req.headers.get('authorization') ?? '').replace(/^Bearer fake(-service)?:/, '');

const envelope = (data: unknown): Response =>
  new Response(JSON.stringify({ data, reasons: [], nextActions: [], warnings: [] }), {
    status: 200,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });

/** a query's input from its URL (GET ?input=) */
function inputOf(url: URL): Json {
  try {
    const v: unknown = JSON.parse(url.searchParams.get('input') ?? '{}');
    return v && typeof v === 'object' ? (v as Json) : {};
  } catch {
    return {};
  }
}

/** the real answer's envelope with its data changed (no ETag: the copy kept would not be this one) */
async function rewrite(r: Response, f: (data: Json) => Json): Promise<Response> {
  if (!r.ok) return r;
  const body = (await r.json()) as Json;
  const headers = new Headers(r.headers);
  headers.delete('etag');
  return new Response(JSON.stringify({ ...body, data: f((body['data'] ?? {}) as Json) }), { status: r.status, headers });
}

/** the fake API's fetch, with the agreed contracts answered where the server does not answer them yet */
export function agreedContracts(real: (req: Request) => Promise<Response>, store: MemoryTenancy): (req: Request) => Promise<Response> {
  const db = (): MemoryTenancy['db']['t'] => store.db.t;
  return async req => {
    const url = new URL(req.url);
    const path = url.pathname;
    if (req.method === 'GET' && path === '/v1/iam/list-members' && !hasInput('iam.list_members', 'q')) {
      const input = inputOf(url);
      const q = typeof input['q'] === 'string' ? input['q'].trim().toLocaleLowerCase() : '';
      if (!q) return real(req);
      const rest = { ...input };
      delete rest['q'];
      url.searchParams.set('input', JSON.stringify(rest));
      const r = await real(new Request(url, { method: 'GET', headers: req.headers }));
      return rewrite(r, d => ({
        ...d,
        items: ((d['items'] ?? []) as { displayName?: string }[]).filter(m => (m.displayName ?? '').toLocaleLowerCase().includes(q)),
      }));
    }
    if (path === '/v1/comm/get-push-state' && AGREED_KINDS['comm.get_push_state']) {
      const input = inputOf(url);
      const who = personOf(req);
      const subs = db().pushSubs.filter(s => s.endpoint === input['endpoint']);
      return envelope({ subscribed: subs.length > 0, accountMatches: subs.some(s => s.personId === who) });
    }
    if (req.method === 'GET' && path === '/v1/comm/get-notifications' && (!notificationHas('subject') || !notificationHas('link'))) {
      const r = await real(req);
      return rewrite(r, d => ({
        ...d,
        notifications: ((d['notifications'] ?? []) as Json[]).map(n => ({ ...aboutOf(db(), n), ...n })),
      }));
    }
    if (req.method === 'GET' && path === '/v1/iam/get-people') {
      const input = inputOf(url);
      const who = personOf(req);
      const tenant = typeof input['tenantId'] === 'string' ? input['tenantId'] : '';
      const want = Array.isArray(input['personIds']) ? (input['personIds'] as string[]) : [];
      const tutors = new Set(
        [...db().tutorClients.values()]
          .filter(c => c.tenantId === tenant && (c.learnerId === who || c.guardianId === who))
          .map(c => c.tutorId),
      );
      const r = await real(req);
      if (!tutors.size) return r;
      return rewrite(r, d => {
        const items = (d['items'] ?? []) as { personId: string; displayName: string }[];
        const add = want
          .filter(id => tutors.has(id) && !items.some(x => x.personId === id))
          .flatMap(id => {
            const name = db().names.get(`${tenant}|${id}`);
            return name ? [{ personId: id, displayName: name }] : [];
          });
        return { ...d, items: [...items, ...add] };
      });
    }
    if (req.method === 'GET' && path === '/v1/assign/list-submissions' && !submissionHas('excused')) {
      const input = inputOf(url);
      const r = await real(req);
      return rewrite(r, d => ({
        ...d,
        submissions: ((d['submissions'] ?? []) as Json[]).map(x => ({
          ...x,
          excused: db().variants.some(
            v => v.assignmentId === input['assignmentId'] && v.learnerId === x['learnerId'] && v.excused === true,
          ),
        })),
      }));
    }
    return real(req);
  };
}

/** a notification's subject and link from its kind and ids (what the server is to send: no personal free text) */
function aboutOf(t: MemoryTenancy['db']['t'], n: Json): { subject?: string } {
  const p = (n['params'] ?? {}) as Record<string, unknown>;
  const s = (k: string): string => (typeof p[k] === 'string' ? p[k] : '');
  const title = t.assignments.get(s('assignmentId'))?.title ?? t.spaces.get(s('classId'))?.title;
  return title ? { subject: title } : {};
}
