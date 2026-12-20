/* noema-lite — the check of a whole pack. Its shape is its contract (noema.pack.v3; strict: every chapter's too,
   noema.chapter.v1#chapter, and every exercise's); then what a schema cannot say: unique ids, sections and pictures that
   exist, the quantity rules (balance.ts) or the quality rules (quality.ts), the languages (translation.ts), the activities. */
import { checkBalance } from './balance.ts';
import { checkExercise, shapeOf } from './exercise.ts';
import { checkQuality } from './quality.ts';
import { checkLeaks } from './leaks.ts';
import { checkGlossary } from './glossary.ts';
import { botIssues } from './bots.ts';
import { engineSpread, engineUses, gameUses, isGame } from './activities/registry.ts';
import { QUALITY } from './rules.ts';
import { pausable, ruleGate } from './switches.ts';
import { checkI18n, type Counted } from './translation.ts';
import { checkPictures, checkVisual } from './visual.ts';
import { animationUses, checkMultimediaItem, mediaSearchIssues, multimediaRefs } from './multimedia.ts';
import { isObj, list, obj, objs, s, type Report } from './util.ts';

export const TYPES: ReadonlySet<string> = new Set([
  'mcq',
  'tf',
  'odd',
  'order',
  'match',
  'bucket',
  'cloze',
  'spotbug',
  'calc',
  'scenario',
  'free',
  'write',
  'flaw',
  'case',
  'predict',
  'tree',
  'inquiry',
  'debate',
  'sim',
  'img_hotspot',
  'img_sequence',
  'img_reveal',
  'img_drag',
  'img_label',
  'img_select',
  'img_occlusion',
]);
export const BLOCKS: ReadonlySet<string> = new Set([
  'p',
  'list',
  'code',
  'diagram',
  'table',
  'callout',
  'compare',
  'flow',
  'reveal',
  'ask',
  'terms',
  'figure',
  'interactive',
  'media',
  'animation',
]);
export const ID_RE = /^[a-z0-9][a-z0-9-]{1,60}$/;

export interface PackCheckOptions {
  /** also check every chapter's and exercise's own contract (packs generated in the browser, where nothing else validated them) */
  readonly strict?: boolean;
  /** the minimum of the quantity rules per chapter: a number → errors; default the pack's subject.authoring.minPerKind (none → warnings, 0 = off) */
  readonly balance?: number | null;
  /** the connector: a pack built since QUALITY.since (or with no builtAt) must have subject.authoring.rules >= QUALITY.version;
      one built since QUALITY.gradual.since rules >= QUALITY.gradual.rules, its quality issues errors whatever authoring.by says */
  readonly requireQuality?: boolean;
  /** run the no-knowledge bots as a gate (leak.bots) without requireQuality; requireQuality runs them anyway */
  readonly bots?: boolean;
}

/** checkPack(p, expectId, opts, activities) → { errors, warnings, counts }; activities: the activity checks (activities/registry.ts) */
export function checkPack(p: unknown, expectId: unknown, opts: PackCheckOptions, activities: (pack: unknown) => Report): Counted {
  const W: string[] = [];
  if (!isObj(p)) return { errors: ['not a JSON object'], warnings: W, counts: {} };
  const strict = opts.strict === true;
  const E = shapeOf('noema.pack.v3', p);
  const sj = obj(p.subject);
  if (expectId && sj.id !== expectId) E.push(`subject.id is "${s(sj.id)}" but you uploaded it as "${s(expectId)}"`);
  const media = obj(p.media);
  for (const [mid, m] of Object.entries(media)) if (isObj(m) && !m.alt) W.push(`media ${mid}: no alt text`);
  const srcIds = new Set<unknown>();
  for (const x of objs(obj(p.sources).sources)) {
    if (srcIds.has(x.id)) E.push(`duplicate source ${s(x.id)}`);
    srcIds.add(x.id);
  }
  const chapters = objs(p.chapters);
  for (const c of chapters)
    for (const r of list(c.sources))
      if (isObj(r) && r.id && srcIds.size && !srcIds.has(r.id)) W.push(`${s(c.id)}: cites unknown source "${s(r.id)}"`);
  const exIds = new Set<unknown>(),
    secIds = new Set<unknown>();
  let ex = 0,
    vis = 0,
    secN = 0;
  const used: Record<string, number> = {};
  for (const c of chapters) {
    if (strict) E.push(...shapeOf('noema.chapter.v1#chapter', { ...c, exercises: [] }, c.id));
    const mySecs = new Set<unknown>();
    for (const sec of objs(c.sections)) {
      secN++;
      if (secIds.has(sec.id)) E.push(`duplicate section ${s(sec.id)}`);
      secIds.add(sec.id);
      mySecs.add(sec.id);
      for (const b of objs(sec.blocks))
        if (b.t === 'figure' && !(typeof b.media === 'string' && media[b.media]))
          E.push(`${s(sec.id)}: figure media "${s(b.media)}" not in pack.media`);
    }
    for (const e of objs(c.exercises)) {
      ex++;
      if (exIds.has(e.id)) E.push(`duplicate exercise ${s(e.id)}`);
      exIds.add(e.id);
      if (!(typeof e.type === 'string' && TYPES.has(e.type))) continue;
      if (!secIds.has(e.section) || (strict && !mySecs.has(e.section)))
        E.push(`${s(e.id)}: section ${s(e.section)} not found in its chapter`);
      if (e.type.startsWith('img_')) {
        vis++;
        const mk = s(e.media);
        used[mk] = (used[mk] ?? 0) + 1;
        const m = media[mk];
        if (!m) {
          E.push(`${s(e.id)}: media "${mk}" not in pack.media`);
          continue;
        }
        const regs = list(Array.isArray(e.regions) ? e.regions : obj(m).regions);
        const R = new Set(regs.map(r => (isObj(r) ? r.id : undefined)));
        for (const a of [
          ...(e.type === 'img_hotspot' || e.type === 'img_sequence' ? [e.answer ?? []].flat() : []),
          ...[e.targets ?? []].flat(),
        ])
          if (!R.has(a)) E.push(`${s(e.id)}: region "${s(a)}" not found`);
      }
      if (strict) E.push(...checkExercise(e, media));
    }
  }
  const auth = obj(sj.authoring),
    qual = Number(auth.rules) >= QUALITY.version;
  if (opts.requireQuality && !qual && (!p.builtAt || s(p.builtAt) >= QUALITY.since))
    E.push(
      `subject.authoring.rules must be ${QUALITY.version} (and authoring.by "claude"): new packs meet the quality rules of tools/CONTENT_SPEC.md — start the subject with start_subject.py and rebuild with make_pack.py`,
    );
  // Q0 cannot be skipped through the connector: a pack built since QUALITY.gradual.since needs rules >= 3 and is held to
  // the errors of a Claude-made pack, whatever authoring.by says (only Claude uploads through the connector)
  const fresh = opts.requireQuality === true && (!p.builtAt || s(p.builtAt) >= QUALITY.gradual.since);
  if (fresh && !(Number(auth.rules) >= QUALITY.gradual.rules))
    E.push(
      `subject.authoring.rules must be ${QUALITY.gradual.rules}: new packs meet Q0, the gradual introduction (tools/CONTENT_SPEC.md) — start the subject with start_subject.py and rebuild with make_pack.py`,
    );
  if (qual) {
    const hard = fresh || auth.by === 'claude' || auth.by === 'gemini';
    chapters.forEach((c, k) => {
      for (const i of checkQuality(c, sj, { before: chapters.slice(0, k), after: chapters.slice(k + 1) }))
        (i.level === 'error' && hard ? E : W).push(i.msg);
      // Q5d: the pictures of its exercises constrain their answers (visual.ts)
      for (const i of checkVisual(c, media, Number(auth.rules) || 0)) (i.level === 'error' && hard ? E : W).push(i.msg);
    });
    const pics = new Set(chapters.flatMap(c => objs(c.exercises).map(e => s(e.media ?? ''))));
    for (const i of checkPictures(media, pics, Number(auth.rules) || 0)) (i.level === 'error' && hard ? E : W).push(i.msg);
  } else {
    const per = opts.balance ?? (auth.minPerKind as number | null | undefined);
    if (per !== 0) for (const c of chapters) for (const i of checkBalance(c, sj, { min: per ?? undefined })) (per ? E : W).push(i.msg);
  }
  // pack.engines: heterogeneous activities and simulations in every pack (each Roadmap node)
  if (qual) {
    const V = QUALITY.engines,
      uses = engineUses(p),
      sp = engineSpread(uses);
    const pc = (x: number): string => String(Math.round(x * 100)) + ' %';
    const mix = Object.entries(uses)
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([k, n]) => `${k} ×${String(n)}`)
      .join(', ');
    const why: string[] = [];
    if (sp.kinds < V.min)
      why.push(
        `${String(sp.kinds)} kind${sp.kinds === 1 ? '' : 's'} of engine, at least ${String(V.min)} (the floor; aim for ${String(V.aim)} or more)`,
      );
    if (sp.top && sp.top[1] > V.maxShare) why.push(`${sp.top[0]} has ${pc(sp.top[1])} of the uses, at most ${pc(V.maxShare)}`);
    if (sp.effective < V.minEffective)
      why.push(`the uses spread over ${sp.effective.toFixed(1)} kinds in effect, at least ${String(V.minEffective)}`);
    if (why.length) {
      const built = !p.builtAt || s(p.builtAt) >= V.since;
      const hard =
        V.level === 'error' &&
        ((opts.requireQuality === true && built) ||
          ((auth.by === 'claude' || auth.by === 'gemini') && !!p.builtAt && s(p.builtAt) >= V.since));
      // the switch of the minigame rules (switches.ts RULE_SWITCHES.minigames): off → a warning
      pausable(
        ruleGate.minigames,
        E,
        W,
      )(
        `[${V.id}] the activities and simulations are not varied enough (${mix || 'none'}): ${why.join('; ')}. Read the full list of engines (docs/INTERACTIVE_LIBRARY.md, docs/library/, docs/INTERACTIVE_ENGINES.md; the audit names the engines that fit each chapter) and give each idea where trying teaches the engine that fits it best, or ask for a missing one with noema_request_engine`,
        hard,
      );
    } else if (sp.kinds < V.aim)
      W.push(
        `[${V.id}] ${String(sp.kinds)} kinds of engine (${mix}): ${String(V.min)} is the floor, not the target — aim for ${String(V.aim)} or more. Look again at the ideas still taught by a kind used elsewhere (the audit names the engines that fit each chapter) and give each the engine whose model is that idea`,
      );
  }
  // pack.games: the activities of a new pack are educational minigames, not sliders feeding a plot
  if (qual) {
    const G = QUALITY.games,
      gu = gameUses(p);
    const after = (t: string): boolean => !p.builtAt || s(p.builtAt) >= t;
    const every = after(G.every); // since 2026-12-16 every chapter, not only one with an activity, needs a game and enough activities
    const why: string[] = [];
    const maps = new Map(objs(p.chapters).map(c => [s(c.id), c]));
    const noGame = (id: string): boolean => {
      const r = obj(obj(maps.get(id)).map).noGame;
      return typeof r === 'string' && r.trim().length >= G.reason;
    };
    const bare = gu.chapters.filter(c => (every || c.total > 0) && c.games < G.perChapter && !noGame(c.id)).map(c => c.id);
    if (bare.length) why.push(`no minigame in ${bare.join(', ')} (or say why none fits in its map.noGame)`);
    if (every) {
      const few = gu.chapters
        .map(c => ({ ...c, need: Math.max(G.minUses, Math.ceil(objs(obj(maps.get(c.id)).sections).length / G.perSections)) }))
        .filter(c => c.total < c.need)
        .map(c => `${c.id} ${String(c.total)}/${String(c.need)}`);
      if (few.length) why.push(`too few activities (uses/needed): ${few.join(', ')}`);
    }
    if (why.length) {
      const hard =
        G.level === 'error' &&
        after(G.since) &&
        (opts.requireQuality === true || ((auth.by === 'claude' || auth.by === 'gemini') && !!p.builtAt));
      pausable(
        ruleGate.minigames,
        E,
        W,
      )(
        `[${G.id}] ${why.join('; ')}. Every chapter gets an educational minigame (docs/INTERACTIVE_AUTHORING.md "Minigames"): a mini-app (html-app@1) with "game" {goal, teaches, play, world, levels}, a 2D or 3D world whose things act by the model of an engine of the library and answer what the learner does in it, a goal, levels and a reported score — or ask for a missing engine with noema_request_engine; its other activities are the engine that fits each idea best, varied and many (at least ${String(G.minUses)} per chapter and one per ${String(G.perSections)} sections)`,
        hard,
      );
    }
    const loose = objs(obj(p.activities).items)
      .filter(
        a =>
          isGame(a) &&
          !(Array.isArray(a.engines) && a.engines.length) &&
          !(Array.isArray(a.kits) && (a.kits.includes('physics2d') || a.kits.includes('physics3d'))),
      )
      .map(a => s(a.id));
    if (loose.length)
      W.push(
        `[${G.id}] the minigame${loose.length === 1 ? '' : 's'} ${loose.join(', ')} list${loose.length === 1 ? 's' : ''} no engine: let an engine of the library drive the world ("engines", noema.engine) or a physics kit ("kits": physics2d, physics3d) so that what happens in the game is the tested model, not hand-written rules — or ask for one with noema_request_engine`,
      );
  }
  // pack.glossary (user rule 2026-12-16, Q11): a card for every term, acronym and symbol of the lessons, every acronym's parts
  // explained, each card's own drills, and an ontology that places every card (glossary.ts, docs/GLOSSARY.md)
  if (qual) {
    const G = QUALITY.glossary;
    const issues = checkGlossary(p);
    if (issues.length) {
      const hard = (since: string): boolean =>
        G.level === 'error' &&
        (!p.builtAt || s(p.builtAt) >= since) &&
        (opts.requireQuality === true || ((auth.by === 'claude' || auth.by === 'gemini') && !!p.builtAt));
      // a newer check of the rule binds only packs built since its own time: the drills' form, the shape of the map and the
      // research of the cards (each issue's since); older packs get warnings
      // the switch of the rule (switches.ts RULE_SWITCHES.glossary): off → every issue a warning
      const put = pausable(ruleGate.glossary, E, W);
      for (const i of issues) put(`[${G.id}] ${i.msg}`, hard(i.since ?? (i.check === 'glossary.drillForm' ? G.drillsSince : G.since)));
    }
  }
  // answer leaks (docs/ANSWER_LEAKS.md): the deterministic checks of every choice, in every language of the pack — every pack
  // (checkLeaks makes errors only of new Claude- or Gemini-made packs; older packs get warnings)
  {
    const L = checkLeaks(p, { fresh: opts.requireQuality === true });
    E.push(...L.errors);
    W.push(...L.warnings);
  }
  // the no-knowledge bots as a gate, where a pack is checked before it is written or saved (make_pack.py, the upload): not
  // when the app opens a pack
  if (opts.requireQuality === true || opts.bots === true) {
    const B = botIssues(p, opts.requireQuality === true);
    E.push(...B.errors);
    W.push(...B.warnings);
  }
  // the multimedia (docs/MULTIMEDIA.md): every item of pack.multimedia, and every block and exercise that shows one
  const mm = obj(p.multimedia);
  for (const [mid, m] of Object.entries(mm)) {
    const r = checkMultimediaItem(mid, m);
    E.push(...r.errors);
    W.push(...r.warnings);
  }
  {
    const r = multimediaRefs(p);
    E.push(...r.errors);
    W.push(...r.warnings);
  }
  // pack.animations and pack.mediaSearch: an explained animation in every chapter, and the search for videos recorded in its map
  if (qual) {
    const after = (t: string): boolean => !p.builtAt || s(p.builtAt) >= t;
    const made = opts.requireQuality === true || ((auth.by === 'claude' || auth.by === 'gemini') && !!p.builtAt);
    const A = QUALITY.animations;
    const uses = animationUses(p, A.minChars);
    const none = uses.filter(c => c.animations < A.perChapter).map(c => c.id);
    const bare = uses.flatMap(c => c.bare);
    if (none.length || bare.length)
      (A.level === 'error' && after(A.since) && made ? E : W).push(
        `[${A.id}] ${[
          none.length ? `no animation in ${none.join(', ')}` : '',
          bare.length
            ? `not explained right after it (a p, list or callout of >= ${String(A.minChars)} characters): ${bare.join('; ')}`
            : '',
        ]
          .filter(Boolean)
          .join(
            '; ',
          )}. Every chapter (lesson) has at least ${String(A.perChapter)} animation where seeing it move teaches — an animation block showing an item of kind animation (media/multimedia.json: an animated SVG from tools/svgkit.py Anim, frames from its frames(), a short MP4/WebM, a GIF/WebP) — explained right after it: what moves, what to watch, what it shows (docs/MULTIMEDIA.md §4)`,
      );
    const M = QUALITY.mediaSearch;
    const miss = chapters
      .map(c => [s(c.id), mediaSearchIssues(c, mm, { reason: M.reason, queries: M.queries })] as const)
      .filter(([, i]) => i.length);
    if (miss.length)
      (M.level === 'error' && after(M.since) && made ? E : W).push(
        `[${M.id}] every chapter considers videos and other media and records its search in map.mediaSearch (the skill noema-media-scout, docs/MULTIMEDIA.md §5): ${miss
          .map(([id, i]) => `${id}: ${i.join('; ')}`)
          .join(' · ')}`,
      );
  }
  checkI18n(p, chapters, E, W);
  const A = activities(p);
  E.push(...A.errors);
  W.push(...A.warnings);
  // an activity's still picture (its fallback) stands in for the activity and is never exercised
  const stills = new Set(
    objs(obj(p.activities).items)
      .map(a => obj(a.fallback).media)
      .filter((x): x is string => typeof x === 'string'),
  );
  for (const mid of Object.keys(media))
    if ((used[mid] ?? 0) < 3 && !stills.has(mid)) W.push(`picture ${mid} has ${used[mid] ?? 0} exercises (aim for >= 3)`);
  return {
    errors: E,
    warnings: W,
    counts: {
      chapters: chapters.length,
      sections: secN,
      exercises: ex,
      visual: vis,
      media: Object.keys(media).length,
      ...(Object.keys(mm).length ? { multimedia: Object.keys(mm).length } : {}),
    },
  };
}
