/* noema-academy — Q5d, pictures that constrain the answer (user rule 2026-12-20; tools/CONTENT_SPEC.md Q5d, docs/VISUAL.md §5
   rule 9). A picture exercise exists only if what stays visible once its mask is on shows what is asked and leaves one answer,
   found from the picture and what was taught: never the arbitrary place of a box in a grid, never numbered steps whose flow
   cannot be seen. The checks read the chapter with the pack's pictures (media.json items):
     visual.cue         every answer names its cue (cues['<region id>']), the visible thing that leads to it
     visual.layout      every picture with placement exercises says whether its layout means something; on an arbitrary
                        layout every cue names the visible parts that carry it (cues[...].at)
     visual.masked-cue  those parts exist and stay visible in that exercise
     visual.swap        no two answers share a cue (swapping them would contradict nothing)
     visual.derived     a variant of a picture: its own id and file, derivedFrom, derivedWhy, the original's credit and licence
     plot.axes          a graph states its axes (title, unit, log)
     visual.tap-size    the answers of hotspot / sequence can be tapped on a phone
     visual.blind       review/chNN.json visual: every picture exercise solved from its rendered picture (scripts/visual_render.js)
   Errors for packs with subject.authoring.rules >= 5, warnings for older ones (QUALITY.checks minRules). */
import { QUALITY, type QualityCheck } from './rules.ts';
import { isObj, isStr, list, obj, objs, qv, s, type Obj } from './util.ts';
import type { QualityIssue } from './quality.ts';

const CHECK = new Map(QUALITY.checks.map(c => [c.id, c]));
const C = (id: string): QualityCheck => {
  const c = CHECK.get(id);
  if (!c) throw new Error(`rules.ts QUALITY has no check ${id}`);
  return c;
};
/** the picture exercise types whose answers are parts of the picture, and the masks they put on */
const PLACE = new Set(['img_drag', 'img_label', 'img_select', 'img_occlusion', 'img_hotspot', 'img_sequence']);
const norm = (t: unknown): string =>
  s(t ?? '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** one cue: what leads to an answer (see) and the visible parts that show it (at); a plain string is { see } */
export interface Cue {
  readonly see: string;
  readonly at: readonly string[];
}
export function cueOf(x: unknown): Cue | null {
  if (isStr(x)) return { see: x, at: [] };
  if (!isObj(x) || !isStr(x.see)) return null;
  return { see: x.see, at: list(x.at).filter(isStr) };
}

/** the regions of an exercise's picture (its own, or the picture's) */
const regionsOf = (e: Obj, m: Obj): Obj[] => objs(Array.isArray(e.regions) ? e.regions : m.regions);
/** the answers of an exercise: the parts each needs a cue for */
export function answersOf(e: Obj, regs: readonly Obj[]): string[] {
  const t = s(e.type);
  if (t === 'img_hotspot' || t === 'img_sequence') return [e.answer ?? []].flat().filter(isStr);
  if (Array.isArray(e.targets)) return e.targets.filter(isStr);
  return regs.map(r => r.id).filter(isStr);
}
/** the parts the learner cannot see while answering: the answers under a mask, or every part (hotspot maskLabels) */
export function coveredOf(e: Obj, regs: readonly Obj[]): Set<string> {
  const t = s(e.type);
  if (t === 'img_hotspot') return new Set(e.maskLabels ? regs.map(r => r.id).filter(isStr) : []);
  if (t === 'img_sequence') return new Set();
  if (t === 'img_occlusion' || e.mask !== false) return new Set(answersOf(e, regs));
  return new Set();
}
/** the smaller side of a region's box, in image units */
function side(r: Obj): number {
  const n = (k: string): number => Number(r[k]) || 0;
  if (r.shape === 'circle') return 2 * n('r');
  if (r.shape === 'poly') {
    const P = list(r.points).filter(Array.isArray) as number[][];
    if (!P.length) return 0;
    const xs = P.map(p => Number(p[0])),
      ys = P.map(p => Number(p[1]));
    return Math.min(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  }
  return Math.min(n('w'), n('h'));
}

/** the mask's padding around a covered part, in picture units (study/ui/exercise/picture/stage.ts: shape(…, 2)) */
const MASK_PAD = 2;
const pts = (r: Obj): number[][] => list(r.points).filter(Array.isArray) as number[][];
/** a region's bounding box [x0, y0, x1, y1] */
function box(r: Obj): [number, number, number, number] {
  const n = (k: string): number => Number(r[k]) || 0;
  if (r.shape === 'circle') return [n('cx') - n('r'), n('cy') - n('r'), n('cx') + n('r'), n('cy') + n('r')];
  if (r.shape === 'poly') {
    const P = pts(r);
    if (!P.length) return [0, 0, 0, 0];
    const xs = P.map(p => Number(p[0])),
      ys = P.map(p => Number(p[1]));
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  }
  return [n('x'), n('y'), n('x') + n('w'), n('y') + n('h')];
}
/** is a point inside a mask (the region grown by MASK_PAD; a polygon as drawn)? */
function under(m: Obj, x: number, y: number): boolean {
  const n = (k: string): number => Number(m[k]) || 0;
  if (m.shape === 'circle') return Math.hypot(x - n('cx'), y - n('cy')) <= n('r') + MASK_PAD;
  if (m.shape === 'poly') {
    const P = pts(m);
    let inside = false;
    for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
      const xi = Number(P[i]?.[0]),
        yi = Number(P[i]?.[1]),
        xj = Number(P[j]?.[0]),
        yj = Number(P[j]?.[1]);
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }
  return x >= n('x') - MASK_PAD && x <= n('x') + n('w') + MASK_PAD && y >= n('y') - MASK_PAD && y <= n('y') + n('h') + MASK_PAD;
}
/** the mask that hides a part whole (its corners and centre under it), whatever the part's id */
export function hiddenBy(part: Obj, masks: readonly Obj[]): Obj | undefined {
  const [x0, y0, x1, y1] = box(part);
  const probe: [number, number][] = [
    [x0, y0],
    [x1, y0],
    [x0, y1],
    [x1, y1],
    [(x0 + x1) / 2, (y0 + y1) / 2],
  ];
  return masks.find(m => probe.every(([x, y]) => under(m, x, y)));
}
/** the pictures a chapter shows: in its exercises and in its figure blocks */
export function picturesOf(chapter: unknown): Set<string> {
  const ch = obj(chapter);
  const ids = [
    ...objs(ch.exercises).map(e => e.media),
    ...objs(ch.sections).flatMap(x =>
      objs(x.blocks)
        .filter(b => b.t === 'figure')
        .map(b => b.media),
    ),
  ];
  return new Set(ids.filter(isStr));
}

/** the pictures of a pack: every check of a picture itself (variant, axes), once per pack, at their level */
/** only: the pictures to check (a chapter's own); default every picture of the pack */
export function checkPictures(media: unknown, used: ReadonlySet<string>, rules: number, only?: ReadonlySet<string>): QualityIssue[] {
  const M = obj(media),
    out: QualityIssue[] = [];
  const add = (rule: string, msg: string): void => {
    const chk = C(rule);
    out.push({ level: chk.minRules && rules < chk.minRules ? 'warn' : chk.level, rule, msg: `[${rule}] ${msg}` });
  };
  for (const [mid, raw] of Object.entries(M)) {
    if (!isObj(raw) || (only && !only.has(mid))) continue;
    const m = raw;
    // a variant: its own file, the original unchanged, what changed, the same credit and licence
    if (m.derivedFrom !== undefined) {
      const from = s(m.derivedFrom),
        o = isObj(M[from]) ? M[from] : null;
      if (!o || from === mid) add('visual.derived', `media ${qv(mid)}: derivedFrom ${qv(from)} is not another picture of the pack`);
      else {
        const seen = new Set([mid]);
        for (let k: unknown = from; isStr(k) && isObj(M[k]); k = (M[k] as Obj).derivedFrom) {
          if (seen.has(k)) {
            add('visual.derived', `media ${qv(mid)}: derivedFrom goes round in a circle`);
            break;
          }
          seen.add(k);
        }
        if ((isStr(m.file) && isStr(o.file) && m.file === o.file) || (isStr(m.sha) && isStr(o.sha) && m.sha === o.sha))
          add('visual.derived', `media ${qv(mid)}: a variant is a changed copy with its own file, not ${qv(from)} itself unchanged`);
        for (const k of ['credit', 'license'])
          if (s(m[k] ?? '') !== s(o[k] ?? ''))
            add('visual.derived', `media ${qv(mid)}: ${k} ${qv(m[k] ?? '')} differs from the original's ${qv(o[k] ?? '')}`);
      }
      if (!(isStr(m.derivedWhy) && m.derivedWhy.trim().length >= (C('visual.derived').minChars ?? 0)))
        add('visual.derived', `media ${qv(mid)}: derivedWhy must say what was changed for the exercise and why`);
    }
    // a graph states its axes
    if (m.origin === 'plot' && used.has(mid)) {
      const ax = obj(m.axes);
      for (const k of ['x', 'y']) {
        const a = obj(ax[k]);
        if (!isStr(a.title) || !a.title.trim() || typeof a.unit !== 'string')
          add('plot.axes', `media ${qv(mid)}: axes.${k} needs its title and unit ('' for a pure number)`);
      }
    }
  }
  return out;
}

/** checkVisual(chapter, media, rules) → the Q5d issues of one chapter with its pictures, at their level */
export function checkVisual(chapter: unknown, media: unknown, rules: number): QualityIssue[] {
  const ch = obj(chapter),
    cid = ch.id == null ? '?' : s(ch.id),
    M = obj(media);
  const out: QualityIssue[] = [];
  const add = (rule: string, msg: string): void => {
    const chk = C(rule);
    out.push({ level: chk.minRules && rules < chk.minRules ? 'warn' : chk.level, rule, msg: `${cid}: [${rule}] ${msg}` });
  };
  const exs = objs(ch.exercises).filter(e => s(e.type ?? '').startsWith('img_'));
  const minCue = C('visual.cue').minChars ?? 0,
    minWhy = C('visual.layout').minChars ?? 0,
    minTap = C('visual.tap-size').min ?? 0;
  const layoutSaid = new Set<string>();
  for (const e of exs) {
    const eid = s(e.id ?? '?'),
      t = s(e.type),
      mid = s(e.media ?? ''),
      m = isObj(M[mid]) ? M[mid] : null;
    if (!m || !PLACE.has(t)) continue;
    const regs = regionsOf(e, m),
      byId = new Map(regs.map(r => [s(r.id ?? ''), r]));
    const answers = answersOf(e, regs),
      covered = coveredOf(e, regs),
      masks = regs.filter(r => covered.has(s(r.id ?? ''))),
      cues = obj(e.cues);
    // the picture says whether its layout means something
    const layout = m.layout;
    if (!layoutSaid.has(mid)) {
      layoutSaid.add(mid);
      if (layout !== 'meaningful' && layout !== 'arbitrary')
        add(
          'visual.layout',
          `media ${qv(mid)} (used by ${eid}): say in media.json whether its layout means something — layout 'meaningful' with layoutWhy, or 'arbitrary'`,
        );
      else if (layout === 'meaningful' && !(isStr(m.layoutWhy) && m.layoutWhy.trim().length >= minWhy))
        add(
          'visual.layout',
          `media ${qv(mid)}: layout 'meaningful' needs layoutWhy — what the position, order, connection or shape of its parts tells`,
        );
    }
    const seen = new Map<string, string>();
    for (const a of answers) {
      const r = byId.get(a),
        c = cueOf(cues[a]);
      if (!c || c.see.trim().length < minCue) {
        add(
          'visual.cue',
          `${eid}: answer ${qv(a)} has no cue — in cues[${qv(a)}] say what visible thing leads to it and to no other (>= ${minCue} characters)`,
        );
        continue;
      }
      const lab = norm(r?.label ?? '');
      if (lab && norm(c.see) === lab)
        add('visual.cue', `${eid}: the cue of ${qv(a)} is only its own name: say what on the picture shows it`);
      if (layout === 'arbitrary' && !c.at.length)
        add(
          'visual.layout',
          `${eid}: ${qv(mid)} has an arbitrary layout, so the place of ${qv(a)} tells nothing — name the visible parts that show its answer (cues[${qv(a)}].at), ask about what the parts contain, or draw a variant whose structure means something (derivedFrom)`,
        );
      for (const p of c.at) {
        const part = byId.get(p);
        if (!part) add('visual.masked-cue', `${eid}: the cue of ${qv(a)} points at ${qv(p)}, which is not a region of ${qv(mid)}`);
        else if (covered.has(p) || p === a)
          add(
            'visual.masked-cue',
            `${eid}: the cue of ${qv(a)} is ${qv(p)}, which is hidden while the learner answers (under the mask or an answer itself)`,
          );
        else {
          const m = hiddenBy(part, masks);
          if (m) add('visual.masked-cue', `${eid}: the cue of ${qv(a)} is ${qv(p)}, which lies under the mask of ${qv(m.id)}`);
        }
      }
      const key = norm(c.see) + '|' + [...c.at].sort().join(',');
      const twin = seen.get(key);
      if (twin !== undefined)
        add('visual.swap', `${eid}: ${qv(twin)} and ${qv(a)} have the same cue, so swapping them contradicts nothing on the picture`);
      else seen.set(key, a);
      // the answers of a tap can be tapped on a phone
      if ((t === 'img_hotspot' || t === 'img_sequence') && r) {
        const W = Number(m.w) || 0,
          px = W ? (side(r) * 320) / W : Infinity;
        if (px < minTap)
          add(
            'visual.tap-size',
            `${eid}: ${qv(a)} is ${String(Math.round(px))} px on its shorter side on a 320 px phone (need >= ${String(minTap)})`,
          );
      }
    }
  }
  // the visual blind solve: every picture exercise solved from its rendered picture
  if (exs.some(e => PLACE.has(s(e.type)) || e.type === 'img_reveal')) {
    const rows = new Map(objs(obj(ch.review).visual).map(v => [s(v.id ?? ''), v]));
    const missing: string[] = [],
      open: string[] = [];
    for (const e of exs) {
      const v = rows.get(s(e.id ?? ''));
      if (!v) missing.push(s(e.id ?? '?'));
      else if (!(v.decided === true && v.unique === true && v.matches === true) && v.fixed !== true) open.push(s(e.id ?? '?'));
    }
    if (missing.length)
      add(
        'visual.blind',
        `${String(missing.length)} picture exercise(s) not solved from the rendered picture (review/${cid}.json visual; scripts/visual_render.js): ${missing.slice(0, 8).join(', ')}`,
      );
    if (open.length)
      add('visual.blind', `the visual blind solve found exercises the picture does not decide, not fixed: ${open.slice(0, 8).join(', ')}`);
  }
  return out;
}
