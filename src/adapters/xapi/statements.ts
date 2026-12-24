/**
 * xAPI 1.0.3 / cmi5 statements of a subject's learning record (docs/INTERACTIVE_XAPI.md, docs/activities-dev/xapi.md,
 * ADR 001 D12, ADR 021): pure functions, no network, no LRS.
 *
 *   statements(input, opts) → Result<[statement]>   input: { attempts, answers?, pack?: {id, title, language}, chapters? }
 *     attempts: each attempt at an interactive exercise, in its last version · answers: each answer to an ordinary exercise
 *     (both from the learning log: NoemaCore.learning.xapi(subject), src/features/study/domain/events/xapi.ts)
 *   exportFile(input, opts) → Result<{ format: 'noema.xapi-export/v1', … statements }> (src/contracts/schemas/noema.xapi-export.v1.schema.json)
 *
 * opts: { actor: { name?, account: { homePage, name } } (never an email: mbox / mbox_sha1sum / openid are never written),
 *         activityBase, registration?: UUID | registrationSeed?: any, locale?, profile?: 'xapi' | 'cmi5',
 *         granularity?: 'chapter' | 'activity' (cmi5: the AU of a statement), extBase?, now? }
 * Every id is a UUID v5 of the content (re-export gives the same statements: idempotent at the LRS).
 */
/* i18n-ignore-start */ // IRIs, verbs and protocol words, not text for learners
import { NoemaError } from '../../kernel/errors.ts';
import { err, ok, type Result } from '../../kernel/result.ts';
import {
  ACT_TYPE,
  CMI5_CAT,
  CMI5_SESSION,
  duration,
  enc,
  EXT_BASE,
  INTERACTION,
  IRI_RE,
  iso,
  lang,
  list,
  MOVEON_CAT,
  num,
  or,
  plain,
  rec,
  SITE,
  stable,
  str,
  UUID_RE,
  VERBS,
  VERSION,
  type Loose,
  type Verb,
} from './common.ts';
import { uuid5 } from './uuid.ts';

export interface XapiOptions {
  readonly actor?:
    | { readonly name?: string | undefined; readonly account?: { readonly homePage?: string; readonly name?: string } | undefined }
    | undefined;
  readonly activityBase?: string | undefined;
  readonly registration?: string | undefined;
  readonly registrationSeed?: unknown;
  readonly locale?: string | undefined;
  readonly profile?: 'xapi' | 'cmi5' | undefined;
  readonly granularity?: 'chapter' | 'activity' | undefined;
  readonly extBase?: string | undefined;
  readonly now?: number | undefined;
}
export interface XapiInputLike {
  readonly attempts?: unknown;
  readonly answers?: unknown;
  readonly pack?: unknown;
  readonly chapters?: unknown;
}

export interface Activity {
  readonly objectType: 'Activity';
  readonly id: string;
  readonly definition?: {
    readonly type: string;
    readonly name: Record<string, string>;
    readonly interactionType?: string;
    readonly extensions?: Record<string, unknown>;
  };
}
export interface Statement {
  readonly id: string;
  readonly actor: Actor;
  readonly verb: { readonly id: string; readonly display: Record<string, string> };
  readonly object: Activity;
  readonly context: {
    readonly registration: string;
    readonly contextActivities: { parent?: Activity[]; grouping?: Activity[]; category?: { objectType: 'Activity'; id: string }[] };
    readonly language: string;
    extensions?: Record<string, unknown>;
  };
  result?: Record<string, unknown>;
  timestamp?: string;
  version?: string;
}
interface Actor {
  readonly objectType: 'Agent';
  readonly account: { readonly homePage: string; readonly name: string };
  name?: string;
}
export interface ExportFile {
  readonly format: 'noema.xapi-export/v1';
  readonly xapiVersion: string;
  readonly profile: 'xapi' | 'cmi5';
  readonly pack: { readonly id: string; readonly activityBase: string };
  readonly registration: string;
  readonly statements: Statement[];
  generated?: string;
}

interface Setup {
  readonly actor: Actor;
  readonly base: string;
  readonly registration: string;
  readonly X: (k: string) => string;
  readonly EXS: ReadonlyMap<string, { readonly ex: Loose; readonly chapter: string }>;
  readonly CHS: ReadonlyMap<string, Loose>;
  readonly locale: string;
  readonly pack: Loose;
  readonly profile: 'xapi' | 'cmi5';
  readonly granularity: 'chapter' | 'activity';
}

const invalid = (message: string): NoemaError => new NoemaError('input.invalid', message);

function setup(input: XapiInputLike | null | undefined, opts: XapiOptions | null | undefined): Result<Setup> {
  const o = opts ?? {};
  const a = rec(o.actor) ?? {},
    acc = rec(a['account']) ?? {};
  const home = acc['homePage'],
    who = acc['name'];
  if (typeof home !== 'string' || !IRI_RE.test(home) || typeof who !== 'string' || !who)
    return err(invalid('NoemaXAPI: opts.actor.account {homePage (IRI), name} is required (an account, never an email)'));
  const actor: Actor = { objectType: 'Agent', account: { homePage: home, name: who } };
  const name = a['name'];
  if (typeof name === 'string' && name && !/@/.test(name)) actor.name = name; // a display name; an address is never written
  const pack = rec(input?.pack) ?? {};
  let base = or(o.activityBase, SITE + '/xapi/' + enc(or(pack['id'], 'pack')) + '/');
  if (!base.endsWith('/')) base += '/';
  if (!IRI_RE.test(base)) return err(invalid('NoemaXAPI: opts.activityBase must be an absolute IRI'));
  const registration =
    typeof o.registration === 'string' && UUID_RE.test(o.registration)
      ? o.registration.toLowerCase()
      : uuid5('registration|' + stable(o.registrationSeed !== undefined ? o.registrationSeed : [home, who, base]));
  const ext = or(o.extBase, EXT_BASE);
  // what the exercises are: id → { ex, chapter }
  const EXS = new Map<string, { ex: Loose; chapter: string }>(),
    CHS = new Map<string, Loose>();
  for (const c0 of list(input?.chapters)) {
    const c = rec(c0),
      cid = str(c?.['id']);
    if (!c || cid === undefined) continue;
    CHS.set(cid, c);
    for (const e0 of list(c['exercises'])) {
      const e = rec(e0),
        eid = str(e?.['id']);
      if (e && eid !== undefined) EXS.set(eid, { ex: e, chapter: cid });
    }
  }
  return ok({
    actor,
    base,
    registration,
    X: (k: string) => ext + k,
    EXS,
    CHS,
    locale: lang(o.locale || pack['language']),
    pack,
    profile: o.profile === 'cmi5' ? 'cmi5' : 'xapi',
    granularity: o.granularity === 'activity' ? 'activity' : 'chapter',
  });
}

const chapterOf = (C: Setup, id: string): string | null => C.EXS.get(id)?.chapter || (/^(ch\d+)-/.exec(id) ?? [])[1] || null;
const verb = (v: Verb): Statement['verb'] => ({ id: VERBS[v], display: { 'en-US': v } });
const langMap = (l: string, s: string): Record<string, string> => ({ [l]: s });
function exerciseObject(C: Setup, exId: string, fallbackType: string | null): Activity {
  const ex = C.EXS.get(exId)?.ex ?? null,
    type = or(ex?.['type'], '') || fallbackType || null;
  const def: { type: string; name: Record<string, string>; interactionType?: string; extensions?: Record<string, unknown> } = {
    type: type === 'sim' ? ACT_TYPE.sim : ACT_TYPE.interaction,
    name: langMap(C.locale, (ex && plain(ex['q'])) || exId),
  };
  if (type && type !== 'sim') def.interactionType = INTERACTION[type] ?? 'other';
  if (type) def.extensions = { [C.X('exercise-type')]: type };
  return { objectType: 'Activity', id: C.base + 'exercise/' + enc(exId), definition: def };
}
const chapterTitle = (C: Setup, ch: string): string => or(C.CHS.get(ch)?.['title'], ch);
const chapterRef = (C: Setup, ch: string): Activity => ({
  objectType: 'Activity',
  id: C.base + 'chapter/' + enc(ch),
  definition: { type: ACT_TYPE.chapter, name: langMap(C.locale, chapterTitle(C, ch)) },
});
const courseRef = (C: Setup): Activity => ({
  objectType: 'Activity',
  id: C.base,
  definition: { type: ACT_TYPE.course, name: langMap(C.locale, or(C.pack['title'], or(C.pack['id'], 'noema-academy pack'))) },
});
const byActivity = (C: Setup, exId: string | null): exId is string => C.granularity === 'activity' && !!exId;
const auId = (C: Setup, ch: string | null, exId: string | null): string => C.base + 'au/' + enc(byActivity(C, exId) ? exId : ch || 'pack');
const auObject = (C: Setup, ch: string | null, exId: string | null): Activity => ({
  objectType: 'Activity',
  id: auId(C, ch, exId),
  definition: {
    type: ACT_TYPE.lesson,
    name: langMap(C.locale, byActivity(C, exId) ? plain(C.EXS.get(exId)?.ex['q']) || exId : ch ? chapterTitle(C, ch) : 'pack'),
  },
});

interface AttemptIn {
  readonly exId: string;
  readonly a: Loose;
  readonly t0: number;
}
/** the attempts, in the order they started (then by exercise) */
function attemptsOf(input: XapiInputLike | null | undefined): AttemptIn[] {
  const out: [string, Loose][] = [];
  for (const x of list(input?.attempts)) {
    const a = rec(x),
      ex = str(a?.['exercise']);
    if (a && ex !== undefined) out.push([ex, a]);
  }
  const t0 = (a: Loose): number => {
    const ev = list(a['events'])
      .map(rec)
      .filter((e): e is Loose => !!e && num(e['t']));
    const r = rec(a['result']);
    return num(a['t0'])
      ? a['t0']
      : ev.length
        ? Math.min(...ev.map(e => e['t'] as number))
        : r && num(r['t'])
          ? r['t']
          : num(a['t'])
            ? a['t']
            : 0;
  };
  return out.map(([k, a]) => ({ exId: k, a, t0: t0(a) })).sort((x, y) => x.t0 - y.t0 || (x.exId < y.exId ? -1 : x.exId > y.exId ? 1 : 0));
}

/** what a result says beyond its score: the detail text and, for the checks grader, every check met or not ({label, ok}) */
function resultExt(C: Setup, r: Loose, ext: Record<string, unknown>): Record<string, unknown> {
  const detail = r['detail'];
  if (typeof detail === 'string' && detail) ext[C.X('detail')] = detail;
  if (Array.isArray(r['checks']))
    ext[C.X('checks')] = list(r['checks'])
      .map(rec)
      .filter((c): c is Loose => !!c)
      .map(c => ({ label: typeof c['label'] === 'string' ? c['label'] : null, ok: !!c['ok'] }));
  return ext;
}

interface PushOptions {
  readonly t: unknown;
  readonly result?: Record<string, unknown>;
  readonly ctxExt?: Record<string, unknown>;
  readonly parents?: Activity[];
  readonly category?: string[];
  readonly session?: string;
  readonly key: string;
}

function build(C: Setup, input: XapiInputLike | null | undefined): Statement[] {
  const out: Statement[] = [];
  const cmi5 = C.profile === 'cmi5';
  // cmi5: per AU, what it said already (passed / completed once per registration; failed never after passed)
  const auState = new Map<string, { passed?: boolean; failed?: boolean; completed?: boolean }>();
  function push(v: Verb, object: Activity, { t, result, ctxExt, parents, category, session, key }: PushOptions): void {
    const ctx: Statement['context'] = { registration: C.registration, contextActivities: {}, language: C.locale };
    if (parents?.length) ctx.contextActivities.parent = parents;
    ctx.contextActivities.grouping = [courseRef(C)];
    if (category?.length) ctx.contextActivities.category = category.map(id => ({ objectType: 'Activity' as const, id }));
    const ex: Record<string, unknown> = { ...ctxExt };
    if (session) ex[CMI5_SESSION] = session;
    if (Object.keys(ex).length) ctx.extensions = ex;
    const st: Statement = {
      id: uuid5('statement|' + C.registration + '|' + v + '|' + object.id + '|' + key),
      actor: C.actor,
      verb: verb(v),
      object,
      context: ctx,
    };
    if (result) st.result = result;
    const ts = iso(t);
    if (ts) st.timestamp = ts;
    st.version = VERSION;
    out.push(st);
  }
  const score = (s: number): { scaled: number; raw: number; min: number; max: number } => ({ scaled: s, raw: s, min: 0, max: 1 });

  for (const { exId, a, t0 } of attemptsOf(input)) {
    const ch = chapterOf(C, exId),
      obj = exerciseObject(C, exId, 'sim');
    const att = typeof a['id'] === 'string' && a['id'] ? a['id'] : uuid5('attempt|' + exId + '|' + stable([a['seed'], t0]));
    const events = list(a['events'])
      .map(rec)
      .filter((e): e is Loose => !!e && typeof e['name'] === 'string');
    const r0 = rec(a['result']),
      r = r0 && num(r0['score']) ? r0 : null;
    const lastT = events[events.length - 1]?.['t'];
    const end = r && num(r['t']) ? r['t'] : num(lastT) ? lastT : num(a['t']) ? a['t'] : t0;
    const rT = r && r['t'] ? r['t'] : end; // the old `r.t || end`
    const hints = Number.isInteger(a['hints']) && (a['hints'] as number) >= 0 ? (a['hints'] as number) : 0;
    const base: Record<string, unknown> = { [C.X('attempt-id')]: att };
    if (a['seed'] != null) base[C.X('seed')] = a['seed'];
    const parents = ch ? [chapterRef(C, ch)] : [];
    const key = (k: string): string => att + '|' + k;
    const eventExt = (e: Loose, i: number): Record<string, unknown> => ({
      ...base,
      [C.X('event-name')]: e['name'],
      [C.X('event-index')]: i,
      ...(e['data'] !== undefined ? { [C.X('event-data')]: e['data'] } : {}),
    });
    if (!cmi5) {
      push('attempted', obj, { t: t0, parents, ctxExt: { ...base, [C.X('hints-used')]: hints }, key: key('start') });
      events.forEach((e, i) => {
        push('interacted', obj, { t: e['t'], parents, key: key('ev' + String(i)), ctxExt: eventExt(e, i) });
      });
      if (r) {
        const s = Math.max(0, Math.min(1, r['score'] as number));
        const res = {
          score: score(s),
          success: !!r['passed'],
          completion: true,
          duration: duration(end - t0),
          extensions: resultExt(C, r, { [C.X('hints-used')]: hints }),
        };
        push(r['passed'] ? 'passed' : 'failed', obj, { t: rT, parents, ctxExt: base, result: res, key: key('result') });
      }
      continue;
    }
    // cmi5: a session per attempt; the defined statements are about the AU, the interactions about the exercise inside it
    const au = auObject(C, ch, exId),
      session = uuid5('session|' + C.registration + '|' + att);
    let st = auState.get(au.id);
    if (!st) auState.set(au.id, (st = {}));
    const auParents = C.granularity === 'activity' && ch ? [chapterRef(C, ch)] : [];
    push('initialized', au, { t: t0, parents: auParents, category: [CMI5_CAT], session, ctxExt: base, key: key('init') });
    events.forEach((e, i) => {
      push('interacted', obj, { t: e['t'], parents: [au], session, key: key('ev' + String(i)), ctxExt: eventExt(e, i) });
    });
    if (r) {
      const s = Math.max(0, Math.min(1, r['score'] as number)),
        dur = duration(end - t0);
      const ext = resultExt(C, r, { [C.X('hints-used')]: hints });
      // the exercise's own outcome, as a cmi5 "allowed" statement (no cmi5 category)
      push('answered', obj, {
        t: rT,
        parents: [au],
        session,
        ctxExt: base,
        key: key('answer'),
        result: { score: score(s), success: !!r['passed'], completion: true, duration: dur, extensions: ext },
      });
      const moveOn = { parents: auParents, category: [CMI5_CAT, MOVEON_CAT], session, ctxExt: base };
      if (r['passed'] && !st.passed) {
        st.passed = true;
        push('passed', au, { ...moveOn, t: rT, key: key('passed'), result: { score: score(s), success: true, duration: dur } });
      } else if (!r['passed'] && !st.passed && !st.failed) {
        st.failed = true;
        push('failed', au, { ...moveOn, t: rT, key: key('failed'), result: { score: score(s), success: false, duration: dur } });
      }
      if (!st.completed) {
        st.completed = true;
        push('completed', au, { ...moveOn, t: rT, key: key('completed'), result: { completion: true, duration: dur } });
      }
    }
    push('terminated', au, {
      t: end,
      parents: auParents,
      category: [CMI5_CAT],
      session,
      ctxExt: base,
      key: key('end'),
      result: { duration: duration(end - t0) },
    });
  }

  // the ordinary exercises: every answer → one "answered" at its own time (its id: the answer's, so the same answer is the same statement)
  const tOf = (r: Loose): number => (num(r['t']) ? r['t'] : 0);
  const answers = list(input?.answers)
    .map(rec)
    .filter((r): r is Loose => !!r && typeof r['id'] === 'string' && typeof r['exercise'] === 'string' && typeof r['ok'] === 'boolean')
    .sort(
      (a, b) => tOf(a) - tOf(b) || ((a['id'] as string) < (b['id'] as string) ? -1 : (a['id'] as string) > (b['id'] as string) ? 1 : 0),
    );
  for (const r of answers) {
    const exId = r['exercise'] as string;
    const ch = chapterOf(C, exId),
      obj = exerciseObject(C, exId, null);
    const ext: Record<string, unknown> = {
      [C.X('answers-count')]: Number.isInteger(r['n']) ? r['n'] : 1,
      [C.X('correct-count')]: Number.isInteger(r['okCount']) ? r['okCount'] : r['ok'] ? 1 : 0,
    };
    if (typeof r['conf'] === 'string') ext[C.X('confidence')] = r['conf'];
    if (Number.isInteger(r['hints']) && (r['hints'] as number) > 0) ext[C.X('hints-used')] = r['hints'];
    const ms = r['ms'];
    const result = {
      success: r['ok'],
      completion: true,
      extensions: ext,
      ...(Number.isInteger(ms) && (ms as number) >= 0 ? { duration: duration(ms) } : {}),
    };
    const k = 'ans|' + (r['id'] as string);
    if (cmi5)
      push('answered', obj, {
        t: r['t'],
        parents: [auObject(C, ch, exId)],
        session: uuid5('session|' + C.registration + '|answers|' + String(C.granularity === 'activity' ? exId : ch)),
        result,
        key: k,
      });
    else push('answered', obj, { t: r['t'], parents: ch ? [chapterRef(C, ch)] : [], result, key: k });
  }
  return out;
}

export function statements(input: XapiInputLike | null | undefined, opts: XapiOptions | null | undefined): Result<Statement[]> {
  const C = setup(input, opts);
  return C.ok ? ok(build(C.value, input)) : C;
}

/** the file the app offers to download (src/contracts/schemas/noema.xapi-export.v1.schema.json) */
export function exportFile(input: XapiInputLike | null | undefined, opts: XapiOptions | null | undefined): Result<ExportFile> {
  const S = setup(input, opts);
  if (!S.ok) return S;
  const C = S.value;
  const f: ExportFile = {
    format: 'noema.xapi-export/v1',
    xapiVersion: VERSION,
    profile: C.profile,
    pack: { id: or(C.pack['id'], ''), activityBase: C.base },
    registration: C.registration,
    statements: build(C, input),
  };
  const g = iso(opts?.now);
  if (num(opts?.now) && g !== null) f.generated = g;
  return ok(f);
}
/* i18n-ignore-end */
