/**
 * The polyglot layer and production (src/ports/lang-screens/polyprod.ts) over the older course runtime: the ⇄ compare lane,
 * the polyglot drills, the ✍️ writing and 📖 reading lanes and the 🎓 language tutor, moved here from engine/lang/80_poly.js
 * and 85_prod.js as they were (the rules stay in the runtime, N). The AI calls go through the learner's own key on this device
 * (the in-lesson Claude, NoemaCore.languages.claude: lesson-ai.ts); every text it writes is tokenized and checked against
 * the course's form index there.
 */
import type { ExercisePort } from '../../ports/lang-screens/exercises.ts';
import type {
  AiReadText,
  BridgeWord,
  CmpFn,
  CmpFrame,
  CmpLane,
  CmpStrip,
  ConceptBridges,
  LangChip,
  PolyDrill,
  PolyItem,
  PolyProdPort,
  ProdRunModel,
  ReadLane,
  ReadText,
  TutorCtx,
  TutorModel,
  TutorMsg,
  WordBridges,
  WriteLane,
} from '../../ports/lang-screens/polyprod.ts';
import { polyText, type CompareFn, type Known, type Opts, type ParallelGroup } from './polyprod-text.ts';
import type { LegacyCourse, LegacyLangRuntime, LegacyLearner } from './runtime.ts';

export type { LegacyBridge, LegacyCheck, PolyCore, PolyRuntime } from './polyprod-text.ts';

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const BRIDGE_SIGN: Readonly<Record<string, string>> = { cognate: '🌉', loan: '🔁', falseFriend: '⚠️' };
const VIA = ['root', 'etymology', 'source', 'pitfall'];
const POLY_SIGN: Readonly<Record<string, string>> = {
  which_language: '🔤',
  cognate_bridge: '🌉',
  parallel_translate: '🔀',
  parallel_align: '🧷',
  compare_rule: '⚖️',
};
/** How a language has a grammar point, when not with a form of its own: ≈ periphrastic, — absent (formerly 45_grammar.js
    STATUS_LABEL). */
const statusLabel = (rt: Pick<LegacyLangRuntime, 'LT'>, s: string): string =>
  s === 'periphrastic' ? '≈ ' + rt.LT('lang.gram.periphrastic') : s === 'absent' ? '— ' + rt.LT('lang.gram.absent') : s;
const STATUS_MARK: Readonly<Record<string, string>> = { realized: '✓', periphrastic: '≈', absent: '—' };
const TUTOR_INTENTS = ['explain', 'compare', 'quiz', 'chat'];
const INTENT_SIGN: Readonly<Record<string, string>> = { explain: '📘', compare: '⇄', quiz: '❓', chat: '💬' };

/** Writing sets (✍️): their id, sign and how to make their items. */
interface WriteSet {
  readonly id: string;
  readonly icon: string;
  make(C: LegacyCourse, L: LegacyLearner, c: string, k: Known): readonly PolyItem[];
}

interface Shell {
  menuButton(items: readonly { label: string; icon: string; run(): void }[], o: { cls: string; label: string; content: Node }): HTMLElement;
}

interface TutorState {
  open: boolean;
  ctx: Required<Pick<TutorCtx, 'intent'>> & { lang: string; fn: string | null; node: string | null };
  busy: boolean;
}

export function legacyPolyProd(base: LegacyLangRuntime, win: Window, exercises: ExercisePort): PolyProdPort {
  const T = polyText(base, win),
    { rt, W, course, learner, known, X, flag, lemma, err, report, chatLang, aiReady, ai, sentence, checked, note, mixed } = T;
  const word = (c: string, lex: string): BridgeWord => ({ code: c, flag: flag(c), lex, lemma: lemma(c, lex), gloss: rt.gloss(c, lex) });
  const bridgeLabel = (k: string): string => (BRIDGE_SIGN[k] ? BRIDGE_SIGN[k] + ' ' + rt.LT('lang.poly.bridge.' + k) : k);
  const viaLabel = (v: string): string => (VIA.includes(v) ? rt.LT('lang.poly.via.' + v) : v);

  const chips = (cur: readonly string[]): LangChip[] =>
    rt.activeLangs().map(c => ({ code: c, flag: flag(c), label: rt.info(c).label, on: cur.includes(c) }));
  const cmpLangs = (): string[] => {
    const act = rt.activeLangs(),
      p = ((rt.UI.prefs['cmpLangs'] as string[] | undefined) ?? []).filter(c => act.includes(c));
    return p.length >= 2 ? p : [...act];
  };
  const drills = () =>
    Object.keys(POLY_SIGN).map(t => ({
      type: t,
      label: rt.LT('lang.poly.drill.' + t),
      icon: t === 'parallel_translate' ? 'edit' : 'globe',
    }));
  const fnOrder = (): string[] => {
    const C = course(),
      at: Record<string, number> = {};
    C.order.forEach((nid, i) => {
      const f = C.nodes[nid]?.['functions'] as readonly string[] | Readonly<Record<string, readonly string[]>> | undefined;
      const list: readonly string[] = Array.isArray(f) ? (f as readonly string[]) : Object.values(f ?? {}).flat();
      for (const x of list) if (!(x in at)) at[x] = i;
    });
    return Object.keys(C.functions)
      .filter(f => f !== 'fn.overview')
      .sort((a, b) => (at[a] ?? 1e9) - (at[b] ?? 1e9));
  };
  const strip = (cf: CompareFn): CmpStrip => ({
    langs: cf.langs.map(c => ({ code: c, flag: flag(c), label: rt.info(c).label })),
    status: cf.rows.map(r => (r.status === 'realized' ? '✓ ' + rt.LT('lang.poly.ownForm') : statusLabel(rt, r.status))),
    features: cf.features.map(f => {
      const vals = cf.langs.map(c => f.values[c]?.value ?? null);
      return {
        title: f.title,
        differ: new Set(vals.filter(Boolean)).size > 1,
        cells: cf.langs.map(c => ({ text: f.values[c]?.title ?? null, fromProfile: f.values[c]?.from === 'profile' })),
      };
    }),
  });

  const writeSets: readonly WriteSet[] = [
    { id: 'translate', icon: '🔤', make: (C, L, c, k) => rt.N.translateItems(C, L, c, { k, max: 8 }) },
    { id: 'rewrite', icon: '🔁', make: (C, L, c, k) => rt.N.rewriteItems(C, L, c, { k, max: 6 }) },
    {
      id: 'compose',
      icon: '📝',
      make: (C, L, c, k) => {
        const t = rt.N.composeTask(C, L, c, { k });
        return t ? [t] : [];
      },
    },
    {
      id: 'register',
      icon: '🎭',
      make: (C, L, c, k) => rt.shuffle([...rt.N.registerItems(C, L, c, { k, max: 4 }), ...rt.N.dialogueItems(C, L, c, { k, max: 4 })]),
    },
    { id: 'numbers', icon: '🔢', make: (C, L, c, k) => rt.N.numberItems(C, L, c, { k, max: 10 }) },
    { id: 'clock', icon: '🕒', make: (C, L, c, k) => rt.N.clockItems(C, L, c, { k, max: 6 }) },
    { id: 'date', icon: '📅', make: (C, L, c, k) => rt.N.dateItems(C, L, c, { k, max: 8 }) },
  ];
  const laneLang = (code: string | null): string => (code && course().lang[code] ? code : (rt.UI.lang ?? rt.activeLangs()[0] ?? ''));
  const pickLang = (x: string, then: string): void => {
    rt.UI.lang = x;
    rt.UI.prefs['lang'] = x;
    rt.save();
    rt.go(then + x);
  };

  /* ---------- 🎓 the tutor ---------- */
  const TT: TutorState & { hist: Record<string, TutorMsg[]>; ids: Record<string, string>; times: Record<string, number[]> } = {
    open: false,
    ctx: { lang: '', fn: null, node: null, intent: 'chat' },
    busy: false,
    hist: {},
    ids: {},
    times: {},
  };
  const listeners = new Set<() => void>();
  const tell = (): void => {
    for (const fn of listeners) fn();
  };
  const tutorKey = (x: TutorState['ctx']): string => [x.lang, x.fn ?? x.node ?? 'course', x.intent].join('|');
  const intentMsg = (x: string): string => rt.LT('lang.tutor.msg.' + x);
  const tutorName = (): string => {
    try {
      return W.NoemaThemes ? W.NoemaThemes.tutor().n : '';
    } catch (e) {
      report(e, 'lang.tutor.name');
      return '';
    }
  };
  const ctxLabel = (x: TutorState['ctx']): string => {
    const C = course(),
      fn = x.fn ? C.functions[x.fn] : undefined,
      n = x.node ? C.nodes[x.node] : undefined;
    return `${flag(x.lang)} ${rt.info(x.lang).label}` + (fn ? ' · ' + fn.title : n ? ' · ' + n.title : '');
  };
  const persist = (key: string, x: TutorState['ctx'], hist: readonly TutorMsg[], provider: string | undefined): void => {
    const Cv = W.NoemaConvos;
    if (!Cv || !W.Noema?.idb) return;
    const id = (TT.ids[key] ??= Cv.newId()),
      at = TT.times[key] ?? [];
    Cv.put(rt.UI.acc, {
      id,
      kind: 'tutor',
      mode: 'lang-' + x.intent,
      subject: { id: 'lang:' + (rt.UI.id ?? ''), title: rt.courseTitle() },
      context: {
        type: x.fn ? 'function' : x.node ? 'node' : 'course',
        id: x.fn || x.node ? `${x.lang}:${x.fn ?? x.node ?? ''}` : null,
        label: ctxLabel(x),
      },
      model: { provider: provider === 'claude' ? 'anthropic' : 'google', name: null },
      messages: hist
        .map((m, i) => ({ m, t: at[i] ?? Date.now() }))
        .filter(({ m }) => m.role !== 'error')
        .map(({ m, t }) => ({ role: m.role, content: m.text, t })),
    }).catch((e: unknown) => {
      report(e, 'lang.tutor.keep');
    });
  };
  const sendTutor = async (text: string): Promise<void> => {
    if (TT.busy || !TT.open) return;
    const x = TT.ctx,
      key = tutorKey(x),
      c = x.lang,
      hist = (TT.hist[key] ??= []),
      at = (TT.times[key] ??= []);
    hist.push({ role: 'user', text, target: [], checks: [], note: null });
    at.push(Date.now());
    TT.busy = true;
    tell();
    try {
      const r = await ai().tutorReply(rt.UI.acc ?? '', course(), learner(), c, { ...x }, hist, {
          chatLang: chatLang(),
          tutorName: tutorName(),
          native: rt.nativeL(),
        }),
        target = r.target.slice(),
        checks = r.check;
      hist.push({
        role: 'assistant',
        text: str(r.reply),
        target,
        checks: checks.map(ch => checked(c, ch)),
        note: target.length
          ? note(c, { unknown: checks.flatMap(ch => ch.unknown), unlearned: rt.uniq(checks.flatMap(ch => ch.unlearned)) })
          : null,
      });
      at.push(Date.now());
      persist(key, x, hist, r.provider);
    } catch (e) {
      hist.push({ role: 'error', text: err(e) || String(e), target: [], checks: [], note: null });
      at.push(Date.now());
    } finally {
      TT.busy = false;
      tell();
    }
  };

  return {
    mixed,
    langLabel: c => `${flag(c)} ${rt.info(c).label}`,
    explainLang: () => course().explainLang,
    aiReady,
    saveKey(v) {
      if (W.Noema?.geminiKey) W.Noema.geminiKey.set(rt.UI.acc, v);
      else W.NoemaCore?.storage.kv.set('noema-device:geminiKey:' + (rt.UI.acc ?? ''), v);
    },
    async aiReadText(c) {
      const res = await ai().readerText(rt.UI.acc ?? '', course(), learner(), c, { chatLang: chatLang(), native: rt.nativeL() }); // only the sentences the tokenizer accepts
      rt.metNew.clear();
      for (const r of res.sentences) rt.noteNew(c, r.check.unlearned);
      const out: AiReadText = {
        title: str(res.title),
        rows: res.sentences.map(r => ({ sentence: checked(c, r.check), gloss: r.gloss })),
        kept: res.sentences.length,
        n: res.all,
      };
      return out;
    },

    cmpLane() {
      const C = course(),
        langs = cmpLangs(),
        enough = rt.activeLangs().length >= 2;
      const fns = fnOrder().filter(f => langs.filter(c => rt.LX(c).grammar[f]).length >= 2);
      const byFrame: Record<string, number> = {};
      for (const G of rt.N.parallelGroups(C)) if (langs.filter(c => G.by[c]).length >= 2) byFrame[G.frame] = (byFrame[G.frame] ?? 0) + 1;
      const frames = Object.keys(byFrame).sort((a, b) => (byFrame[b] ?? 0) - (byFrame[a] ?? 0));
      const B = rt.N.bridges(C).list.filter(b => langs.includes(b.a.lang) && langs.includes(b.b.lang));
      const lane: CmpLane = {
        enough,
        langs: chips(langs),
        drills: drills(),
        fns: fns.map(f => ({
          id: f,
          title: C.functions[f]?.title ?? f,
          marks: langs.map(c => {
            const g = rt.LX(c).grammar[f],
              st = g?.status ?? '';
            return {
              code: c,
              flag: flag(c),
              mark: g ? (STATUS_MARK[st] ?? '?') : '⏳',
              title: `${rt.info(c).label}: ${
                g
                  ? rt.LT('lang.poly.st.' + (['realized', 'periphrastic', 'absent'].includes(st) ? st : 'other'), { status: st })
                  : rt.LT('lang.state.unprepared')
              }`,
            };
          }),
        })),
        frames: frames.map(f => ({
          id: f,
          meaning: ((C['frames'] as Record<string, { meaning?: string } | undefined>)[f]?.meaning ?? '') || f,
          n: byFrame[f] ?? 0,
        })),
        bridges: ['falseFriend', 'loan', 'cognate']
          .map(kd => {
            const list = B.filter(b => b.kind === kd);
            return {
              kind: kd,
              label: bridgeLabel(kd),
              n: list.length,
              items: list.slice(0, 300).map(b => ({
                words: [word(b.a.lang, b.a.lex), word(b.b.lang, b.b.lex)] as const,
                via: b.via.map(viaLabel),
              })),
            };
          })
          .filter(x => x.n),
      };
      return lane;
    },
    cmpFn(fid) {
      const C = course();
      if (!C.functions[fid]) return null;
      const langs = cmpLangs(),
        cf = rt.N.compareFn(C, fid, langs);
      let best: ParallelGroup | null = null,
        bestN = 0;
      for (const G of rt.N.parallelGroups(C)) {
        const n = cf.langs.filter(c => (G.by[c] ?? []).some(x => (X(c).sentenceById[x.id]?.functions ?? []).includes(fid))).length;
        if (n > bestN) {
          best = G;
          bestN = n;
        }
      }
      const same = best && bestN >= 2 ? best : null;
      const example = (c: string): CmpFn['rows'][number]['example'] => {
        const k = known(c),
          id = same?.by[c]?.[0]?.id;
        const s = id ? X(c).sentenceById[id] : rt.N.selectSentences(C, c, { known: k.R, functions: [fid], maxUnknown: 'auto' })[0];
        if (!s) return null;
        const un = s.req.filter(l => !k.R.has(l));
        rt.noteNew(c, un);
        return { sentence: sentence(c, s, un), gloss: id ? null : s.gloss };
      };
      const out: CmpFn = {
        id: fid,
        title: cf.title,
        langs: chips(langs),
        same: same?.gloss ?? null,
        rows: cf.rows.map(r => ({
          code: r.lang,
          flag: flag(r.lang),
          label: rt.info(r.lang).label,
          status: r.status !== 'realized' ? statusLabel(rt, r.status) : null,
          first: mixed(r.lang, r.first),
          example: example(r.lang),
        })),
        missing: rt.LLIST(langs.filter(c => !cf.langs.includes(c)).map(c => rt.info(c).name)),
        strip: cf.features.length ? strip(cf) : null,
        seeAlso: cf.seeAlso.map(x => ({
          fromFlag: flag(x.from),
          flag: flag(x.lang),
          lang: x.lang,
          fn: x.fn !== fid ? x.fn : null,
          fnTitle: C.functions[x.fn]?.title ?? x.fn,
          note: mixed(x.lang, x.note),
        })),
      };
      return out;
    },
    cmpFrame(fid) {
      const C = course(),
        fr = (C['frames'] as Record<string, { meaning?: string } | undefined>)[fid];
      if (!fr) return null;
      const langs = cmpLangs(),
        kn = Object.fromEntries(langs.map(c => [c, known(c).R]));
      const groups = rt.N.parallelGroups(C).filter(G => G.frame === fid && langs.filter(c => G.by[c]).length >= 2);
      const out: CmpFrame = {
        id: fid,
        meaning: fr.meaning || fid,
        langs: chips(langs),
        n: groups.length,
        groups: groups.slice(0, 40).map(G => ({
          gloss: G.gloss,
          rows: langs.flatMap(c => {
            const s = X(c).sentenceById[G.by[c]?.[0]?.id ?? ''];
            if (!s) return [];
            const un = s.req.filter(l => !kn[c]?.has(l));
            rt.noteNew(c, un);
            return [{ code: c, flag: flag(c), sentence: sentence(c, s, un) }];
          }),
        })),
      };
      return out;
    },
    cmpConcept(cid) {
      const con = course().concepts[cid];
      return con ? { gloss: con.gloss, pic: rt.conceptPic(cid, 'lx-bigemoji') } : null;
    },
    conceptBridges(cid) {
      const C = course(),
        seen = new Set<string>(),
        rows: ConceptBridges['rows'][number][] = [];
      for (const c of C.languages)
        for (const lex of rt.LX(c).byConcept[cid] ?? [])
          for (const b of rt.N.bridgesOf(C, c, lex)) {
            const k = [b.a.lang + b.a.lex, b.b.lang + b.b.lex].sort().join('|');
            if (seen.has(k)) continue;
            seen.add(k);
            const senses = (rt.LX(b.other.lang).lex[b.other.lex]?.['senses'] as readonly string[] | undefined) ?? [];
            rows.push({
              kind: b.kind,
              label: bridgeLabel(b.kind),
              from: word(c, lex),
              to: word(b.other.lang, b.other.lex),
              gloss: senses.includes(cid) ? null : rt.gloss(b.other.lang, b.other.lex),
            });
          }
      return { rows };
    },
    toggleCmpLang(code) {
      const act = rt.activeLangs(),
        s = new Set(cmpLangs());
      if (s.has(code)) s.delete(code);
      else s.add(code);
      if (s.size < 2) return;
      rt.UI.prefs['cmpLangs'] = act.filter(x => s.has(x));
      rt.save();
      rt.render();
    },
    polyHome() {
      const act = rt.activeLangs(),
        cur = rt.todayLangs();
      return {
        today:
          act.length < 2 ? null : { langs: chips(cur).map(l => ({ ...l, name: rt.info(l.code).name })), partial: cur.length < act.length },
        drills: act.length > 1 ? drills().map(d => ({ ...d, sign: POLY_SIGN[d.type] ?? '' })) : null,
      };
    },
    toggleToday(c) {
      const act = rt.activeLangs(),
        s = new Set(rt.todayLangs());
      if (s.has(c)) s.delete(c);
      else s.add(c);
      if (!s.size) return;
      rt.UI.prefs['today'] = { day: rt.today(), langs: act.filter(x => s.has(x)) };
      rt.save();
      rt.render();
    },
    comparedLangs: () => cmpLangs(),
    fnStrip(fid) {
      const cf = rt.N.compareFn(course(), fid, course().languages);
      return cf.langs.length < 2 ? null : { strip: cf.features.length ? strip(cf) : null, n: cf.features.length };
    },
    wordBridges(c, lid) {
      const C = course(),
        bs = rt.N.bridgesOf(C, c, lid),
        kl = rt.N.knownLinks(C, c, lid, rt.knowsL());
      if (!bs.length && !kl.length) return null;
      const out: WordBridges = {
        n: rt.LNUM(bs.length + kl.length),
        bridges: bs.map(b => ({
          kind: b.kind,
          label: bridgeLabel(b.kind),
          word: word(b.other.lang, b.other.lex),
          via: b.via.map(viaLabel),
          note: b.note ? mixed(c, b.note) : null,
        })),
        known: kl.map(x => ({
          code: x.code,
          kind: x.kind,
          badge:
            x.kind === 'falseFriend'
              ? bridgeLabel('falseFriend')
              : x.kind === 'compare'
                ? '≈ ' + rt.LT('lang.poly.compareBadge')
                : '🔗 ' + rt.LT('lang.poly.linked'),
          name: rt.capFirst(rt.langName(x.code)),
          word: x.word,
          dir: T.dirOf(x.code),
          note: mixed(c, x.note),
        })),
      };
      return out;
    },

    polyTypes: () => rt.N.POLY_TYPES,
    polyDrill(type, arg) {
      const C = course(),
        langs = cmpLangs(),
        label = POLY_SIGN[type] ? POLY_SIGN[type] + ' ' + rt.LT('lang.poly.drill.' + type) : type;
      const frames = C['frames'] as Record<string, { meaning?: string } | undefined>;
      const fn = arg && C.functions[arg] ? arg : null,
        frame = arg && frames[arg] ? arg : null;
      const opts: Opts = {
        langs,
        k: Object.fromEntries(langs.map(c => [c, rt.N.known(C, learner(), c)])),
        knows: rt.knowsL(),
        max: 8,
      };
      if (fn) opts['fn'] = fn;
      if (frame) opts['frame'] = frame;
      const items = langs.length >= 2 || type === 'cognate_bridge' ? rt.N.polyItems(C, learner(), type, opts) : [];
      const out: PolyDrill = {
        type,
        label,
        title: label + (fn ? ' · ' + (C.functions[fn]?.title ?? fn) : frame ? ' · ' + ((frames[frame]?.meaning ?? '') || frame) : ''),
        back: fn ? '#/cmp/fn/' + encodeURIComponent(fn) : frame ? '#/cmp/frame/' + encodeURIComponent(frame) : '#/cmp',
        empty: items.length ? null : langs.length < 2 ? 'lang.poly.needsTwoDrill' : 'lang.poly.nothingYet',
        items,
      };
      return out;
    },
    polyRecord(it, ok) {
      if (it.fn && rt.LX(it.lang).grammar[it.fn]) rt.N.practiceFunction(course(), learner(), it.lang, it.fn, ok ? 1 : 0, 1, rt.today());
      rt.save();
    },
    itemFlags(it) {
      const C = course(),
        list = ((it['langs'] as string[] | undefined) ?? (it['options'] as string[] | undefined) ?? [it['from'] as string, it.lang]).filter(
          (c, j, a) => typeof c === 'string' && !!C.lang[c] && a.indexOf(c) === j,
        );
      return list.map(flag).join(' ');
    },
    exercises,
    current(it, wrap) {
      (rt.UI as unknown as { current: unknown }).current = it && wrap ? { kind: 'item', it } : it;
    },
    clearNew() {
      rt.metNew.clear();
    },
    newWords: title => rt.newWordsList(title),
    save(now) {
      rt.save(now);
    },

    writeLane(code) {
      const C = course(),
        L = learner(),
        c = laneLang(code),
        k = known(c);
      return {
        lang: rt.courseLang(c),
        known: k.R.size,
        sets: writeSets.map(s => ({
          id: s.id,
          icon: s.icon,
          title: rt.LT('lang.write.' + s.id),
          what: rt.LT('lang.write.' + s.id + 'What'),
          n: s.make(C, L, c, k).length,
        })),
      } satisfies WriteLane;
    },
    writeSet(code, id) {
      const set = writeSets.find(s => s.id === id);
      if (!set) return null;
      const c = laneLang(code);
      return {
        title: `${set.icon} ${rt.LT('lang.write.' + set.id)} · ${flag(c)} ${rt.info(c).label}`,
        back: '#/write/' + c,
        lang: c,
        items: set.make(course(), learner(), c, known(c)),
      } satisfies ProdRunModel;
    },
    prodRecord(it, ok) {
      const day = rt.today(),
        lex = it['lex'] as readonly string[] | undefined;
      if (it.fn) rt.N.practiceFunction(course(), learner(), it.lang, it.fn, ok ? 1 : 0, 1, day);
      if (lex?.length && lex[0] && rt.LX(it.lang).lex[lex[0]])
        rt.N.review(course(), learner(), it.lang, lex[0], 'r', ok ? 'good' : 'again', day); // the number / month word asked
      rt.save();
    },

    readLane(code) {
      const c = laneLang(code),
        texts = rt.N.readerTexts(course(), learner(), c, { k: known(c) });
      return {
        lang: rt.courseLang(c),
        texts: texts.slice(0, 40).map(t => ({ id: t.id, title: t.title, n: t.sentences.length, unknown: t.unknown.length })),
      } satisfies ReadLane;
    },
    readText(code, id) {
      const c = laneLang(code),
        k = known(c),
        t = rt.N.readerTexts(course(), learner(), c, { k }).find(x => x.id === id);
      if (!t) return null;
      rt.metNew.clear();
      return {
        id: t.id,
        title: t.title,
        rows: t.sentences.flatMap(sid => {
          const s = X(c).sentenceById[sid];
          if (!s) return [];
          const un = s.req.filter(l => !k.R.has(l));
          rt.noteNew(c, un);
          return [{ sentence: sentence(c, s, un), gloss: s.gloss }];
        }),
      } satisfies ReadText;
    },
    readQuestions(code, id) {
      const c = laneLang(code),
        k = known(c),
        t = rt.N.readerTexts(course(), learner(), c, { k }).find(x => x.id === id);
      if (!t) return null;
      return {
        title: '📖 ' + rt.LT('lang.read.questionsTitle', { title: t.title }),
        back: `#/read/${c}/${encodeURIComponent(t.id)}`,
        lang: c,
        items: rt.N.readerQuestions(course(), learner(), c, t, { n: 3 }).map((q): PolyItem => ({
          ...q,
          type: 'readq',
          lang: c,
          text: t.sentences,
        })),
      } satisfies ProdRunModel;
    },
    pickLang,
    laneRail: (code, then) =>
      rt.railModel(null, code, x => {
        pickLang(x, then);
      }),
    laneLang,
    dropdown(items, label) {
      const S = (win as Window & { NoemaShell?: Shell }).NoemaShell;
      const content = win.document.createElement('span');
      content.textContent = label + ' ▾';
      if (!S) throw new Error('no frame on this page (NoemaShell)');
      return S.menuButton(
        items.map(a => ({
          label: a.label,
          icon: a.icon ?? 'globe',
          run: () => {
            a.run();
          },
        })),
        { cls: 'btn ns-dropbtn', label, content },
      );
    },

    openTutor(x) {
      const lang = x.lang || rt.UI.lang || rt.activeLangs()[0] || '';
      TT.ctx = { lang, fn: x.fn ?? null, node: x.node ?? null, intent: x.intent ?? 'chat' };
      TT.open = true;
      tell();
      if (x.auto !== false && !(TT.hist[tutorKey(TT.ctx)] ?? []).length && aiReady()) void sendTutor(intentMsg(TT.ctx.intent));
    },
    closeTutor() {
      TT.open = false;
      tell();
    },
    tutor() {
      if (!TT.open) return null;
      const C = course(),
        x = TT.ctx,
        c = x.lang;
      const intents = TUTOR_INTENTS.filter(i =>
        i === 'chat' ? true : i === 'quiz' ? !!(x.node ?? x.fn) : i === 'compare' ? !!x.fn && C.languages.length > 1 : !!x.fn,
      ); // D21: comparing needs two languages studied
      const codes = rt.uniq(
        [
          C.explainLang,
          C['masterLang'] as string | undefined,
          rt.nativeL()?.code,
          (W.NoemaI18n?.locale ?? '').split('-')[0],
          ...rt.N.SUPPORTED_NATIVES,
        ].filter((v): v is string => !!v),
      );
      const m: TutorModel = {
        lang: c,
        intent: x.intent,
        label: ctxLabel(x),
        intents,
        known: known(c).R.size,
        langName: rt.info(c).name,
        chatLangs: codes.map(v => ({ code: v, label: '🗣 ' + rt.capFirst(rt.langName(v)) })),
        chatLang: chatLang(),
        msgs: TT.hist[tutorKey(x)] ?? [],
        busy: TT.busy,
      };
      return m;
    },
    tutorIntent(intent) {
      TT.ctx = { ...TT.ctx, intent };
      tell();
      if (!(TT.hist[tutorKey(TT.ctx)] ?? []).length) void sendTutor(intentMsg(intent));
    },
    setChatLang(code) {
      rt.UI.prefs['chatLang'] = code;
      rt.save();
    },
    sendTutor,
    tutorName,
    tutorFace() {
      try {
        if (!W.NoemaArt || !W.NoemaThemes) return null;
        const s = win.document.createElement('span');
        s.className = 'lx-tface';
        s.setAttribute('aria-hidden', 'true');
        s.innerHTML = W.NoemaArt.mascot(W.NoemaThemes.current());
        return s;
      } catch (e) {
        report(e, 'lang.tutor.face');
        return null;
      }
    },
    onTutor(fn) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
  };
}

/** The labels of the tutor's intents (with their sign). */
export const intentSign = (x: string): string => INTENT_SIGN[x] ?? '';
