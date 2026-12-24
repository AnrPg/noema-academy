/** The checks of the subset of xAPI 1.0.3 and cmi5 the writer emits: validate(statement) → [problem], validateAll(list) → [problem]. */
/* i18n-ignore-start */ // protocol words, not text for learners
import {
  ACT_TYPE,
  ADL,
  CMI5_CAT,
  CMI5_DEFINED,
  CMI5_SESSION,
  DUR_RE,
  IRI_RE,
  LANG_RE,
  list,
  MOVEON_CAT,
  num,
  rec,
  TS_RE,
  UUID_RE,
  type Loose,
} from './common.ts';

/** a scalar as the patterns read it (an object or a list never matches one) */
const txt = (x: unknown): string => (typeof x === 'string' ? x : typeof x === 'number' || typeof x === 'boolean' ? String(x) : '');
const iri = (x: unknown): boolean => IRI_RE.test(typeof x === 'string' ? x : '');
const categories = (c: Loose | null): unknown[] => list(rec(c?.['contextActivities'])?.['category']).map(x => rec(x)?.['id']);
const verbName = (id: string): string => id.slice(id.lastIndexOf('/') + 1);

export function validate(st: unknown): string[] {
  const P: string[] = [],
    bad = (m: string): void => {
      P.push(m);
    };
  const s = rec(st);
  if (!s) return ['not an object'];
  if (!UUID_RE.test(typeof s['id'] === 'string' ? s['id'] : '')) bad('id is not a UUID');
  const a = rec(s['actor']);
  if (!a) bad('no actor');
  else {
    for (const k of ['mbox', 'mbox_sha1sum', 'openid'])
      if (k in a) bad('actor has ' + k + ' (never an email or another personal identifier: use an account)');
    if (a['objectType'] && a['objectType'] !== 'Agent') bad('actor.objectType must be Agent');
    const acc = rec(a['account']);
    if (!acc || !iri(acc['homePage'] || '') || typeof acc['name'] !== 'string' || !acc['name'])
      bad('actor.account needs homePage (IRI) and name');
    if (a['name'] != null && (typeof a['name'] !== 'string' || /@/.test(a['name'])))
      bad('actor.name must be a display name, not an address');
    if (acc && Object.keys(acc).some(k => k !== 'homePage' && k !== 'name')) bad('actor.account: only homePage and name');
  }
  const v = rec(s['verb']);
  const vid = typeof v?.['id'] === 'string' ? v['id'] : '';
  if (!v || !iri(v['id'] || '')) bad('verb.id is not an IRI');
  else {
    const display = rec(v['display']);
    if (!display || !Object.keys(display).length) bad('verb.display is missing');
  }
  const o = rec(s['object']);
  if (!o || !iri(o['id'] || '')) bad('object.id is not an IRI');
  else if (o['objectType'] && o['objectType'] !== 'Activity') bad('object.objectType must be Activity');
  else if (o['definition']) {
    const d = rec(o['definition']) ?? {};
    if (d['type'] != null && !iri(d['type'])) bad('object.definition.type is not an IRI');
    const name = rec(d['name']);
    if (name && Object.keys(name).some(l => !LANG_RE.test(l))) bad('object.definition.name: a key is not a language tag');
    if (d['interactionType'] && d['type'] !== ACT_TYPE.interaction) bad('interactionType needs the cmi.interaction type');
    for (const k of Object.keys(rec(d['extensions']) ?? {})) if (!IRI_RE.test(k)) bad('definition extension key is not an IRI: ' + k);
  }
  const r0 = s['result'],
    r = rec(r0);
  if (r0 != null) {
    if (!r) bad('result is not an object');
    else {
      const sc = rec(r['score']);
      if (sc) {
        const { scaled, min, max, raw } = sc;
        if (scaled != null && !(num(scaled) && scaled >= -1 && scaled <= 1)) bad('result.score.scaled must be in [-1, 1]');
        if (min != null && max != null && !((min as number) < (max as number))) bad('result.score: min must be < max');
        if (raw != null && ((min != null && (raw as number) < (min as number)) || (max != null && (raw as number) > (max as number))))
          bad('result.score.raw outside [min, max]');
      }
      if (r['success'] != null && typeof r['success'] !== 'boolean') bad('result.success must be a boolean');
      if (r['completion'] != null && typeof r['completion'] !== 'boolean') bad('result.completion must be a boolean');
      if (r['duration'] != null && !DUR_RE.test(txt(r['duration']))) bad('result.duration is not an ISO 8601 duration');
      for (const k of Object.keys(rec(r['extensions']) ?? {})) if (!IRI_RE.test(k)) bad('result extension key is not an IRI: ' + k);
    }
  }
  const c = rec(s['context']);
  if (c) {
    if (c['registration'] != null && !UUID_RE.test(txt(c['registration']))) bad('context.registration is not a UUID');
    if (c['language'] != null && !LANG_RE.test(txt(c['language']))) bad('context.language is not a language tag');
    for (const k of Object.keys(rec(c['extensions']) ?? {})) if (!IRI_RE.test(k)) bad('context extension key is not an IRI: ' + k);
    for (const [k, l] of Object.entries(rec(c['contextActivities']) ?? {})) {
      if (!['parent', 'grouping', 'category', 'other'].includes(k)) bad('contextActivities.' + k + ' is not allowed');
      else if (!Array.isArray(l) || !list(l).every(x => !!x && iri(rec(x)?.['id'] || '')))
        bad('contextActivities.' + k + ' must be a list of activities');
    }
  }
  if (s['timestamp'] != null && !TS_RE.test(txt(s['timestamp']))) bad('timestamp is not ISO 8601 with a zone');
  if (s['version'] != null && !/^1\.0(\.\d+)?$/.test(txt(s['version']))) bad('version must be 1.0.x');
  // cmi5 (cmi5 spec §9): a defined statement carries the cmi5 category, a registration and the session id; the rest do not carry the category
  const name = verbName(vid);
  const cats = categories(c);
  const isCmi5 = cats.includes(CMI5_CAT),
    sess = rec(c?.['extensions'])?.[CMI5_SESSION] != null;
  if (isCmi5) {
    if (!(vid.startsWith(ADL) && CMI5_DEFINED.has(name))) bad('the cmi5 category on a verb cmi5 does not define (' + name + ')');
    if (!c?.['registration']) bad('cmi5: a registration is required');
    if (!sess) bad('cmi5: the sessionid extension is required');
    if (name === 'passed' && !(r && r['success'] === true)) bad('cmi5 passed: result.success must be true');
    if (name === 'failed' && !(r && r['success'] === false)) bad('cmi5 failed: result.success must be false');
    if (name === 'completed' && !(r && r['completion'] === true)) bad('cmi5 completed: result.completion must be true');
    if (['passed', 'failed', 'completed', 'terminated'].includes(name) && !(r && r['duration']))
      bad('cmi5 ' + name + ': result.duration is required');
    if ((name === 'passed' || name === 'failed') && r && r['completion'] != null) bad('cmi5 ' + name + ': no result.completion');
    if (cats.includes(MOVEON_CAT) && !['passed', 'failed', 'completed'].includes(name))
      bad('cmi5: the moveOn category only on passed, failed, completed');
    if (['passed', 'failed', 'completed'].includes(name) && !cats.includes(MOVEON_CAT))
      bad('cmi5 ' + name + ': the moveOn category is required');
  } else if (cats.includes(MOVEON_CAT)) bad('the moveOn category without the cmi5 category');
  return P;
}

/** every statement, plus the rules across them: unique ids; cmi5 per AU and registration: passed / completed at most once, no failed after passed */
export function validateAll(statements: unknown): string[] {
  if (!Array.isArray(statements)) return ['not a list'];
  const P: string[] = [],
    ids = new Set<unknown>(),
    seen = new Map<string, Set<string>>();
  list(statements).forEach((x, i) => {
    const at = '#' + String(i) + ': ';
    for (const p of validate(x)) P.push(at + p);
    const st = rec(x);
    if (st?.['id']) {
      if (ids.has(st['id'])) P.push(at + 'duplicate id ' + txt(st['id']));
      ids.add(st['id']);
    }
    const c = rec(st?.['context']);
    if (!st || !categories(c).includes(CMI5_CAT)) return;
    const vid = String(rec(st['verb'])?.['id']),
      oid = String(rec(st['object'])?.['id']);
    const name = verbName(vid),
      k = String(c?.['registration']) + ' ' + oid;
    let s = seen.get(k);
    if (!s) seen.set(k, (s = new Set()));
    if ((name === 'passed' || name === 'completed') && s.has(name)) P.push(at + 'cmi5: a second ' + name + ' for ' + oid);
    if (name === 'failed' && s.has('passed')) P.push(at + 'cmi5: failed after passed for ' + oid);
    s.add(name);
  });
  return P;
}
/* i18n-ignore-end */
