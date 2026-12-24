/* noema-academy — 👥 shared curricula (docs/CURRICULUM.md §8): the rules of the shared map, without the network.
   The owner shares a curriculum — 🌍 public (anyone finds it in “Explore curricula” and joins) or with people by e-mail
   (they accept the invitation). Everybody who joined studies the SAME map with their OWN progress (their own account),
   and the prepared steps are COMMON:
     • any participant may prepare a step that nobody has prepared yet (with their own AI: API key, Gemini or their
       Claude app) — first come, first served: the step is reserved while it is prepared (a lease), then published;
     • everybody sees it (⚡ with the author's name) and gets it when they study it;
     • a prepared step is never overwritten by someone else: only its author may replace it (the owner may remove it,
       and then it can be prepared again). The database enforces this (cloud/supabase.sql §10), not only this code.
   Only the owner changes the map (steps, links, chapter plans); their changes reach the members by themselves.

   Storage:  table noema_curricula_shared   the map (record = the curriculum without anybody's progress), public flag
             table noema_curriculum_members  invitations and members (by e-mail)
             table noema_curriculum_steps    one row per prepared / reserved step (author, status, where its pack is)
             bucket noema-curricula          <cid>/steps/<author>/<step>.json (+ <step>/src-… its source files)
                                             <cid>/files/<file>.<ext> the curriculum's material (owner's files)
   Locally the shared curriculum is an ordinary curriculum record with the SAME id everywhere (so the step subjects have
   the same ids, and every person's progress is keyed the same way in their own account), plus
             c.shared = { id, role: 'owner'|'member', owner, ownerName, public, version, at, hash, files }
             c.remote = { <step>: { status: 'ready'|'preparing', author, by, mine, version, at, until, path, meta } }

   The REST rules of a step and the app's side are application/share.ts; the connector runs the same rules, so a step
   prepared in someone's Claude app is reserved and published exactly the same way. */
import { clone, type Edge, type Roadmap } from './model.ts';
import { textsOr, type Translate } from './texts.ts';

export const BUCKET = 'noema-curricula';
export const SHARE_LEASE = 4 * 3600e3;
export const TABLES = {
  cur: '/rest/v1/noema_curricula_shared',
  mem: '/rest/v1/noema_curriculum_members',
  steps: '/rest/v1/noema_curriculum_steps',
} as const;
/* what stays with each person (their own settings, progress and AI work) — everything else is the shared map */
export const LOCAL = [
  'log',
  'usage',
  'prefetch',
  'nodeBudget',
  'provider',
  'model',
  'autoApprove',
  'shared',
  'remote',
  'error',
  'errorInfo',
  'updated',
  'proposals', // 🪜 proposals: the owner's to decide
] as const;
export const NODE_LOCAL = ['pack', 'reviewed', 'planWish', 'replan', 'assignedAt', 'planFrom', 'groupPlan'] as const; // 📦 an attached subject is the learner's own
export const NODE_PLAN = ['chapters', 'learningGoals', 'plannedAt', 'replanAt'] as const; // a step's chapter plan (= PLAN_KEYS): with an attached subject, the learner's own
const has = (list: readonly string[], k: string): boolean => list.includes(k);

type Rec = Record<string, unknown>;
type NodeRec = Rec;
/** A map as the owner shares it, or as a member's copy holds it: a Roadmap's JSON (only its nodes and edges are read here). */
export type MapRecord = Rec & { nodes?: Record<string, NodeRec>; edges?: Edge[]; files?: Rec };

/** The map everybody shares: the curriculum without anybody's settings, progress or preparation state. */
export function strip(c: MapRecord): MapRecord {
  const r: MapRecord = {};
  for (const k of Object.keys(c)) if (!has(LOCAL, k)) r[k] = c[k];
  const nodes: Record<string, NodeRec> = {};
  for (const [id, n] of Object.entries(c.nodes ?? {})) {
    const x: NodeRec = { ...n };
    if (isAssigned(n) && n['groupPlan']) {
      // 📦 my own subject teaches it: the group gets the step's shared plan, not mine
      for (const k of NODE_PLAN) Reflect.deleteProperty(x, k);
      Object.assign(x, n['groupPlan']);
    }
    for (const k of NODE_LOCAL) Reflect.deleteProperty(x, k);
    nodes[id] = x;
  }
  r.nodes = nodes;
  return clone(r);
}
const isAssigned = (n: NodeRec | undefined): boolean => {
  const p = n?.['pack'];
  return !!p && typeof p === 'object' && !!(p as Rec)['assigned'];
};
/** A short hash of a JSON value (FNV-1a and the length). */
export function hash(o: unknown): string {
  const s = (JSON.stringify(o) as string | undefined) ?? 'undefined';
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h.toString(36) + ':' + s.length.toString(36);
}
/** The owner's new map → this person's copy: their settings and each step's local state stay. */
export function merge(local: MapRecord | null | undefined, rec: MapRecord): MapRecord {
  const out: MapRecord = { ...clone(rec) };
  for (const k of LOCAL) if (local && local[k] !== undefined) out[k] = local[k];
  const nodes: Record<string, NodeRec> = {};
  for (const [id, n] of Object.entries(rec.nodes ?? {})) {
    const old = local?.nodes?.[id];
    const x = clone(n);
    if (old) for (const k of NODE_LOCAL) if (old[k] !== undefined) x[k] = old[k];
    if (isAssigned(old)) {
      // 📦 my own subject teaches it: I keep my plan, the group's waits aside
      const gp: Rec = {};
      for (const k of NODE_PLAN) {
        if (n[k] !== undefined) gp[k] = clone(n[k]);
        if (old?.[k] !== undefined) x[k] = old[k];
        else Reflect.deleteProperty(x, k);
      }
      x['groupPlan'] = gp;
    }
    nodes[id] = x;
  }
  out.nodes = nodes;
  if (local?.['id']) out['id'] = local['id'];
  return out;
}

/* ---------- 🔔 the owner's changes, offered to a member: they take what they want (docs/CURRICULUM.md §8) ---------- */
const TOP_INFO = ['title', 'goal', 'scope', 'depth', 'language', 'goalId', 'description'];
const nodeInfo = (n: NodeRec | undefined): Rec => {
  const r: Rec = {};
  for (const [k, v] of Object.entries(n ?? {})) if (!has(NODE_LOCAL, k) && !has(NODE_PLAN, k) && k !== 'material') r[k] = v;
  return r;
};
const planSig = (n: NodeRec | undefined): Rec => ({ chapters: n?.['chapters'] ?? null, learningGoals: n?.['learningGoals'] ?? null });
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const edgeKey = (e: Edge): string => e.from + '>' + e.to;
const topInfo = (o: Rec | undefined): Rec => {
  const r: Rec = {};
  for (const k of TOP_INFO) if (o?.[k] !== undefined) r[k] = o[k];
  return r;
};
const text = (v: unknown): string => (typeof v === 'string' ? v : '');
export type ChangeKind = 'map' | 'add' | 'info' | 'plan' | 'mat' | 'del' | 'links';
export interface MapChange {
  key: string;
  sig: string;
  kind: ChangeKind;
  nid?: string;
  text: string;
  own?: boolean;
}
/** What the newest shared map would change in my copy → [{ key, sig, kind, nid, text, own }], without what I said no to
    (unless it changed again since). own: the step is taught by my own subject — taking its plan brings the group's step back. */
export function changes(local: MapRecord, rec: MapRecord, declined: Readonly<Record<string, string>> = {}, t0?: Translate): MapChange[] {
  const rt = textsOr(t0);
  const mine = strip(local),
    out: MapChange[] = [];
  const add = (key: string, val: unknown, x: Omit<MapChange, 'key' | 'sig'>): void => {
    const sig = hash(val ?? null);
    if (declined[key] !== sig) out.push({ key, sig, ...x });
  };
  if (!same(topInfo(mine), topInfo(rec)))
    add('map', topInfo(rec), {
      kind: 'map',
      text:
        text(rec['title'] || rec['goal']) !== text(mine['title'] || mine['goal'])
          ? rt('roadmap.share.ch.renamed', { title: text(rec['title'] || rec['goal']) })
          : rt('roadmap.share.ch.described'),
    });
  for (const [id, r] of Object.entries(rec.nodes ?? {})) {
    const l = mine.nodes?.[id],
      own = isAssigned(local.nodes?.[id]);
    if (!l) {
      add('add:' + id, r, { kind: 'add', nid: id, text: rt('roadmap.share.ch.added', { title: text(r['title']) }) });
      continue;
    }
    if (!same(nodeInfo(l), nodeInfo(r)))
      add('info:' + id, nodeInfo(r), {
        kind: 'info',
        nid: id,
        text:
          text(l['title']) !== text(r['title'])
            ? rt('roadmap.share.ch.stepRenamed', { old: text(l['title']), title: text(r['title']) })
            : rt('roadmap.share.ch.stepDescribed', { title: text(r['title']) }),
      });
    if (!same(planSig(l), planSig(r)))
      add('plan:' + id, planSig(r), {
        kind: 'plan',
        nid: id,
        own,
        text: rt(own ? 'roadmap.share.ch.planOwn' : 'roadmap.share.ch.plan', { title: text(r['title']) }),
      });
    if (!same(l['material'], r['material']))
      add('mat:' + id, r['material'] ?? null, { kind: 'mat', nid: id, text: rt('roadmap.share.ch.material', { title: text(r['title']) }) });
  }
  for (const [id, n] of Object.entries(mine.nodes ?? {}))
    if (!rec.nodes?.[id])
      add('del:' + id, 'gone', { kind: 'del', nid: id, text: rt('roadmap.share.ch.removed', { title: text(n['title']) }) });
  const le = new Set((mine.edges ?? []).map(edgeKey)),
    re = new Set((rec.edges ?? []).map(edgeKey));
  if (le.size !== re.size || [...re].some(k => !le.has(k)))
    add('links', [...re].sort(), { kind: 'links', text: rt('roadmap.share.ch.links') });
  return out;
}
/** My copy with the changes I take (keys of changes()) → { c, declined: { key: sig } for the ones I leave }. Everything of
    mine stays (progress, settings, my own subjects on steps); the group's plan of a step I teach with my own subject is kept
    aside (n.groupPlan) whether or not I take it. */
export function take(
  local: MapRecord,
  rec: MapRecord,
  keys: readonly string[] = [],
  list: readonly MapChange[] = [],
  now: number,
): { c: MapRecord; declined: Record<string, string> } {
  const pick = new Set(keys),
    c = clone(local),
    at = new Date(now).toISOString();
  for (const k of Object.keys(rec)) if (!has(LOCAL, k) && !['nodes', 'edges', 'files', ...TOP_INFO].includes(k)) c[k] = clone(rec[k]); // the rest of the map's state, as it is
  if (pick.has('map'))
    for (const k of TOP_INFO) {
      if (rec[k] !== undefined) c[k] = clone(rec[k]);
      else Reflect.deleteProperty(c, k);
    }
  c.files = { ...(local.files ?? {}), ...clone(rec.files ?? {}) };
  const nodes: Record<string, NodeRec> = (c.nodes ??= {});
  for (const [id, r] of Object.entries(rec.nodes ?? {})) {
    const x = nodes[id];
    if (!x) {
      if (pick.has('add:' + id)) nodes[id] = clone(r);
      continue;
    }
    if (pick.has('info:' + id)) {
      for (const k of Object.keys(nodeInfo(x))) Reflect.deleteProperty(x, k);
      Object.assign(x, clone(nodeInfo(r)));
    }
    if (pick.has('mat:' + id)) {
      if (r['material']) x['material'] = clone(r['material']);
      else Reflect.deleteProperty(x, 'material');
    }
    const gp: Rec = {};
    for (const k of NODE_PLAN) if (r[k] !== undefined) gp[k] = clone(r[k]);
    const toPlan = (): void => {
      for (const k of NODE_PLAN) Reflect.deleteProperty(x, k);
      Object.assign(x, gp);
    };
    if (isAssigned(x)) {
      if (pick.has('plan:' + id)) {
        // back to the group's version of the step
        toPlan();
        x['pack'] = null;
        x['assignedAt'] = at;
        for (const k of ['groupPlan', 'replan', 'planFrom', 'reviewed']) Reflect.deleteProperty(x, k);
      } else x['groupPlan'] = gp;
    } else if (pick.has('plan:' + id)) toPlan();
  }
  for (const id of Object.keys(local.nodes ?? {})) if (!rec.nodes?.[id] && pick.has('del:' + id)) Reflect.deleteProperty(nodes, id);
  // links: the group's when taken (plus mine to steps the group does not have), else mine plus those of a step I took
  const here = (id: string): boolean => !!nodes[id],
    took = (id: string): boolean => pick.has('add:' + id),
    mineE = new Set((local.edges ?? []).map(edgeKey));
  c.edges = pick.has('links')
    ? (rec.edges ?? [])
        .filter(e => here(e.from) && here(e.to))
        .map(e => clone(e))
        .concat((local.edges ?? []).filter(e => here(e.from) && here(e.to) && !(rec.nodes?.[e.from] && rec.nodes[e.to])))
    : (local.edges ?? [])
        .filter(e => here(e.from) && here(e.to))
        .concat(
          (rec.edges ?? [])
            .filter(e => (took(e.from) || took(e.to)) && here(e.from) && here(e.to) && !mineE.has(edgeKey(e)))
            .map(e => clone(e)),
        );
  const declined: Record<string, string> = {};
  for (const ch of list) if (!pick.has(ch.key)) declined[ch.key] = ch.sig;
  return { c, declined };
}

/* ---------- the steps' rows ---------- */
/** A row of noema_curriculum_steps. */
export interface StepRow {
  curriculum?: string;
  node_id?: string;
  status?: string;
  author?: string;
  author_name?: string;
  pack_id?: string | null;
  version?: string | null;
  path?: string | null;
  meta?: Rec | null;
  claimed_until?: string | null;
  updated_at?: string | null;
}
/** One participant's view of a shared step (c.remote[<step>]). */
export interface RemoteView {
  status: string | undefined;
  author: string | undefined;
  by: string;
  mine: boolean;
  version: string | null;
  at: string | null;
  until: string | null;
  path: string | null;
  packId: string | null;
  meta: Rec;
}
/** Step rows → c.remote. A reservation that ran out counts as nothing (anybody may take it over). */
export function remoteOf(rows: readonly StepRow[] | null | undefined, me: string | null, now: number): Record<string, RemoteView> {
  const r: Record<string, RemoteView> = {};
  for (const x of rows ?? []) {
    if (x.status !== 'ready' && !(Date.parse(x.claimed_until ?? '') > now)) continue;
    r[x.node_id ?? ''] = {
      status: x.status,
      author: x.author,
      by: x.author_name ?? '',
      mine: x.author === me,
      version: x.version || null,
      at: x.updated_at || null,
      until: x.claimed_until || null,
      path: x.path || null,
      packId: x.pack_id || null,
      meta: x.meta ?? {},
    };
  }
  return r;
}
type Shareable = Pick<Roadmap, 'shared'> & { remote?: Record<string, { status?: string | undefined; mine?: boolean }> | null };
/** Is this step someone else's business? (prepared by anybody — get it instead — or being prepared by someone else) */
export const taken = (c: Shareable | null | undefined, nid: string): boolean => {
  const x = c?.shared ? c.remote?.[nid] : undefined;
  return !!x && (x.status === 'ready' || !x.mine);
};
export const isMember = (c: Pick<Roadmap, 'shared'> | null | undefined): boolean => c?.shared?.role === 'member' && !c.shared.ended;
export const stepPath = (cid: string, author: string, nid: string): string => `${cid}/steps/${author}/${nid}.json`;
export const filePath = (cid: string, fid: unknown, name: unknown): string =>
  `${cid}/files/${String(fid).replace(/[^a-zA-Z0-9_-]/g, '_')}.${/\.([a-z0-9]{1,8})$/.exec(((name as string | undefined) ?? '').toLowerCase())?.[1] ?? 'bin'}`;
/** A refused insert because the row is there already. */
export const duplicate = (e: unknown): boolean =>
  /duplicate|23505|already exists|conflict|409/i.test(e instanceof Error ? e.message : String(e));
