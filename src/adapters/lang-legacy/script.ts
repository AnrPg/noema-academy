/**
 * 🔤 Scripts and input (docs/LANGUAGES.md §5.5, §6.1, §8) over the older course runtime: the lane's model, the card of a
 * letter or character, a new letter's introduction, the drills' queues, the answer field's keyboards and pinyin input, the
 * vowel-mark levels (ScriptPort, src/ports/lang-screens/script.ts). The models are what engine/lang/90_script.js built; the
 * rules stay in langcore (scriptModule, scriptState, scriptItems, checkTyped, strokeMatch, pinyinCandidates …).
 */
import type { CourseLang, RailModel, WordPort } from '../../ports/lang-screens/course.ts';
import type {
  GlyphCard,
  GlyphIntro,
  KeyboardModel,
  MarkLevelsPort,
  PracticeItem,
  ScriptItem,
  ScriptLane,
  ScriptPort,
  ScriptStep,
  TypedCheck,
  TypingPort,
} from '../../ports/lang-screens/script.ts';
import type { LangCore, LegacyCourse, LegacyLangRuntime, LegacyLearner, LegacyLexeme } from './runtime.ts';

/** A letter, mark or character of a script module (langcore scriptModule). */
export interface LegacyGlyph {
  readonly key: string;
  readonly type: 'letter' | 'mark' | 'char';
  readonly name?: string;
  readonly translit?: string;
  readonly sound?: string;
  readonly what?: string;
  readonly note?: string;
  readonly joins?: string;
  readonly kind?: string;
  readonly forms?: Readonly<Record<string, string>>;
  readonly readings?: readonly string[];
  readonly wordReadings?: readonly string[];
  readonly meaning?: string;
  readonly trad?: readonly string[];
  readonly ids?: string;
  readonly radical?: string;
  readonly strokes?: number;
  readonly medians?: readonly unknown[];
  readonly etymology?: { readonly type?: string; readonly hint?: string };
}
/** A script module (langcore scriptModule): the letters (ar, he) or the characters (zh) of a language. */
export interface LegacyScriptModule {
  readonly kind: 'letters' | 'chars';
  readonly items: Readonly<Record<string, LegacyGlyph | undefined>>;
  readonly markInfo?: Readonly<Record<string, { readonly name?: string; readonly kind?: string } | undefined>>;
  readonly look?: Readonly<Record<string, readonly string[] | undefined>>;
  readonly words?: Readonly<Record<string, readonly string[] | undefined>>;
  readonly keyboard?: { readonly rows: readonly string[]; readonly marks?: readonly string[]; readonly punct?: readonly string[] } | null;
}
/** The learner's script stage (langcore scriptState). */
export interface LegacyScriptState {
  readonly items: Readonly<Record<string, string>>;
  readonly groups: readonly {
    readonly id: string;
    readonly title: string;
    readonly items: readonly string[];
    readonly state: string;
    readonly known: number;
  }[];
  readonly open: readonly string[];
  readonly stage: number;
  readonly stages: number;
  readonly known: number;
  readonly total: number;
  readonly introduced: number;
  readonly complete: boolean;
}

/**
 * The runtime as this group reads it: the shared names (runtime.ts) and those of its own (a narrower view than an
 * augmentation, so the other groups' fakes of the runtime need not grow).
 */
export interface ScriptRuntime extends LegacyLangRuntime {
  readonly N: LangCore & ScriptCore;
  explName(code: string): string;
  /** a short notice (70_grammar2.js, until its port) */
  toast(text: string): void;
  /** the widgets of the older runtime's item types (45_grammar.js, until its port): the script and speech exercises join them */
  readonly WIDGETS: Record<string, unknown>;
}
/** What the group uses of engine/langcore.js besides the shared names. */
export interface ScriptCore {
  scriptModule(C: LegacyCourse, code: string): LegacyScriptModule | null;
  scriptState(C: LegacyCourse, L: LegacyLearner, code: string): LegacyScriptState | null;
  scriptTypes(C: LegacyCourse, code: string): readonly string[];
  scriptItems(C: LegacyCourse, L: LegacyLearner, code: string, o: { type?: string; max?: number }): ScriptItem[];
  introduceGlyph(C: LegacyCourse, L: LegacyLearner, code: string, key: string, day: number): unknown;
  reviewGlyph(C: LegacyCourse, L: LegacyLearner, code: string, key: string, track: string, grade: string, day: number): unknown;
  itemState(C: LegacyCourse, L: LegacyLearner, code: string, lex: string, o: object): string;
  letterClusters(C: LegacyCourse, code: string, text: string): readonly { readonly letter?: string; readonly base: string }[];
  checkTyped(C: LegacyCourse, code: string, lex: string, typed: string, o?: { forms?: readonly string[] }): TypedCheck;
  strokeMatch(
    drawn: readonly (readonly [number, number])[],
    median: readonly (readonly [number, number])[],
  ): { ok: boolean; reversed: boolean };
  pinyinNumbersToMarks(s: string): string;
  pinyinCandidates(
    C: LegacyCourse,
    code: string,
    raw: string,
    o: { known: ReadonlySet<string> },
  ): { marks: string; candidates: { text: string; pinyin: string; gloss?: string }[] };
}

/** The sign and the frame's line icon of each drill (lang.script.drill.<type> names it). */
const SIGN: Readonly<Record<string, string>> = {
  glyph_form: '🔣',
  transliterate: '🔤',
  vowelize: '◌َ',
  tone_mark: '〽️',
  char_compose: '🧩',
  trace: '✍️',
  spell: '⌨️',
  learn: '🆕',
};
const ICON: Readonly<Record<string, string>> = { transliterate: 'book', vowelize: 'dots', tone_mark: 'dots' };
const MET = ['seen', 'learning', 'known_r', 'known_p', 'mastered'];
const LETTERS_DE = ['ä', 'ö', 'ü', 'ß', 'Ä', 'Ö', 'Ü'];

/** What a frame's ▾ menu takes (src/composition/shell/dom.ts MenuEntry). */
interface FrameShell {
  menuButton?(
    items: readonly { label: string; icon?: string; cls?: string; run(): void }[],
    o: { label: string; cls?: string; content?: Node | null },
  ): HTMLElement;
}

/** The answer field's model over the runtime (the script and the speech exercises share it). */
export function legacyTyping(rt: ScriptRuntime): TypingPort {
  const C = (): LegacyCourse => {
    if (!rt.UI.C) throw new Error('no course is open');
    return rt.UI.C;
  };
  return {
    inputLang(code) {
      const X = rt.LX(code);
      return { name: rt.info(code).name, dir: (X.language['dir'] as string | undefined) ?? 'ltr' };
    },
    keyboard(code): KeyboardModel {
      const X = rt.LX(code),
        M = rt.N.scriptModule(C(), code);
      if (code === 'de' || X.language['capitalizeFirst']) return { kind: 'special', keys: LETTERS_DE };
      if (M?.kind === 'letters' && M.keyboard) {
        const kb = M.keyboard,
          open = (rt.UI.prefs['kbd'] as Record<string, boolean> | undefined)?.[code] !== false;
        return {
          kind: 'letters',
          open,
          rows: kb.rows.map(r => r.split(' ').map(key => ({ key, title: M.items[key]?.name ?? '' }))),
          marks: (kb.marks ?? []).map(key => ({
            key,
            title:
              M.markInfo?.[key]?.name ??
              (key === '\u05c1' ? rt.LT('lang.script.shinDot') : key === '\u05c2' ? rt.LT('lang.script.sinDot') : ''),
          })),
          punct: kb.punct ?? [],
        };
      }
      if (code === 'zh' || X.language['romanization'] === 'pinyin') return { kind: 'pinyin' };
      return { kind: 'none' };
    },
    setKeyboardOpen(code, open) {
      rt.UI.prefs['kbd'] = { ...(rt.UI.prefs['kbd'] ?? {}), [code]: open };
      rt.save();
    },
    pinyin(code, raw) {
      const L = rt.UI.L;
      if (!L) throw new Error('no course is open');
      const known = (rt.N.known(C(), L, code) as unknown as { R: ReadonlySet<string> }).R;
      const r = rt.N.pinyinCandidates(C(), code, raw, { known });
      return { marks: r.marks, candidates: r.candidates.map(x => ({ text: x.text, pinyin: x.pinyin, gloss: x.gloss ?? '' })) };
    },
  };
}

export function legacyScript(rt: ScriptRuntime, words: WordPort, typing: TypingPort, win: Window): ScriptPort {
  const C = (): LegacyCourse => {
    if (!rt.UI.C) throw new Error('no course is open');
    return rt.UI.C;
  };
  const L = (): LegacyLearner => {
    if (!rt.UI.L) throw new Error('no course is open');
    return rt.UI.L;
  };
  const dirOf = (code: string): string => (rt.LX(code).language['dir'] as string | undefined) ?? 'ltr';
  const stateLabel = (st: string): string => rt.STATE_LABEL[st] ?? st;
  const lang = (code: string): CourseLang => rt.courseLang(code);
  /** Does a word hold this letter (with or without dagesh or dots) or this vowel mark? */
  const hasGlyph = (code: string, x: LegacyLexeme, key: string): boolean =>
    rt.N.scriptModule(C(), code)?.items[key]?.type === 'mark'
      ? rt.N.nfc(x.lemma).includes(key)
      : rt.N.letterClusters(C(), code, x.lemma).some(cl => cl.letter === key || cl.base === key);
  const lexes = (code: string): LegacyLexeme[] => Object.values(rt.LX(code).lex);
  const lexId = (x: LegacyLexeme): string => (x['id'] as string | undefined) ?? '';
  const formsOf = (it: LegacyGlyph): [string, string][] => Object.entries(it.forms ?? {}).filter(([, f]) => !!f);
  const drillLabel = (t: string): string => rt.LT('lang.script.drill.' + t);

  const port: ScriptPort = {
    ...words,
    ...typing,
    lane(code): ScriptLane | null {
      const c0 = rt.UI.C?.lang[code] ? code : rt.UI.lang;
      if (!c0 || !rt.UI.C?.lang[c0]) return null;
      const c = c0,
        M = rt.N.scriptModule(C(), c),
        X = rt.LX(c);
      if (c !== rt.UI.lang) {
        rt.UI.lang = c;
        rt.UI.prefs['lang'] = c;
        rt.save();
      }
      const rail: RailModel | null = rt.railModel(null, c, x => {
        rt.go('#/script/' + x);
      });
      const types = rt.N.scriptTypes(C(), c);
      const drills = types.map(t => ({ type: t, sign: SIGN[t] ?? '', label: drillLabel(t), icon: ICON[t] ?? 'doc' }));
      const about = M ? M.kind : 'spelling';
      if (!M) {
        const script = (X.language['script'] as string | undefined) ?? '';
        const key = c === 'de' ? 'lang.expl.script.de' : script === 'Latn' ? 'lang.expl.script.latin' : 'lang.expl.script.other';
        return {
          lang: lang(c),
          dir: dirOf(c),
          rail,
          about,
          drills,
          explanation: rt.LE(key, { lang: rt.explName(c), script }),
          stage: null,
          groups: [],
        };
      }
      const ss = rt.N.scriptState(C(), L(), c);
      if (!ss) return null;
      const fresh =
        M.kind === 'letters'
          ? ss.groups
              .filter(g => ss.open.includes(g.id))
              .flatMap(g => g.items)
              .filter(x => ss.items[x] === 'ready').length
          : 0;
      const firstNew = ss.groups.findIndex(x => x.state === 'new');
      const groups = ss.groups
        .map((g, gi) => ({ g, gi, open: ss.open.includes(g.id) }))
        // characters: the groups near the learner only
        .filter(({ g, gi, open }) => !(M.kind === 'chars' && !open && g.state === 'new' && gi > firstNew + 2))
        .map(({ g, open }) => ({
          id: g.id,
          title: g.title,
          open,
          later: !open && g.state === 'new',
          known: g.known,
          tiles: g.items.map(key => {
            const it = M.items[key],
              st = ss.items[key] ?? 'ready';
            return {
              key,
              shown: it?.type === 'mark' ? '◌' + key : key,
              reading: M.kind === 'chars' ? ((it?.readings ?? it?.wordReadings ?? [])[0] ?? '') : it?.translit || '·',
              sub: M.kind === 'chars' ? ((it?.meaning ?? '').split(/[;,]/)[0] ?? '') : (it?.name ?? ''),
              state: st,
              stateLabel: stateLabel(st),
              title: `${it?.name ?? it?.meaning ?? ''} — ${stateLabel(st)}`,
            };
          }),
        }));
      return {
        lang: lang(c),
        dir: dirOf(c),
        rail,
        about,
        drills,
        explanation: null,
        stage: {
          n: ss.stage,
          of: ss.stages,
          known: ss.known,
          total: ss.total,
          met: ss.introduced,
          complete: ss.complete,
          pct: ss.total ? Math.round((ss.known / ss.total) * 100) : 0,
          fresh: Math.min(fresh, 6),
        },
        groups,
      };
    },
    language: lang,
    card(code, key): GlyphCard | null {
      const M = rt.N.scriptModule(C(), code),
        it = M?.items[key];
      if (!M || !it) return null;
      const st = rt.N.scriptState(C(), L(), code)?.items[key] ?? 'ready',
        X = rt.LX(code);
      const ids =
        M.kind === 'chars'
          ? (M.words?.[key] ?? []).slice(0, 12)
          : lexes(code)
              .filter(x => !x['prefix'] && hasGlyph(code, x, key))
              .slice(0, 10)
              .map(lexId);
      const field = (k: string): string => rt.LT('lang.script.field.' + k);
      const facts: [string, unknown][] =
        M.kind === 'chars'
          ? [
              ['reading', [...(it.readings ?? []), ...(it.wordReadings ?? [])].join(' · ')],
              ['meaning', it.meaning],
              ['traditional', (it.trad ?? []).join(' ')],
              ['parts', it.ids],
              ['radical', it.radical],
              ['strokes', it.medians?.length || it.strokes],
              ['built', [it.etymology?.type, it.etymology?.hint].filter(Boolean).join(': ')],
            ]
          : [
              ['name', it.name],
              ['transliteration', it.translit],
              ['sound', it.sound && `[${it.sound}]`],
              ['what', it.what],
              ['joins', it.joins && (['dual', 'right', 'none'].includes(it.joins) ? rt.LT('lang.script.joins.' + it.joins) : it.joins)],
              ['note', it.note],
            ];
      return {
        key,
        kind: M.kind,
        lang: code,
        dir: dirOf(code),
        title: it.name ?? it.meaning ?? key,
        state: st,
        stateLabel: stateLabel(st),
        shown: it.type === 'mark' ? '◌' + key : key,
        facts: facts.filter(([, v]) => !!v).map(([k, v]) => ({ label: field(k), value: String(v) })),
        forms: M.kind === 'letters' && Object.keys(it.forms ?? {}).length > 1 ? Object.entries(it.forms ?? {}) : [],
        words: ids
          .map(id => X.lex[id])
          .filter((x): x is LegacyLexeme => !!x)
          .map(x => ({ lex: lexId(x), lemma: x.lemma, gloss: rt.gloss(code, lexId(x)) })),
        trace: (!!it.medians || M.kind === 'letters') && it.type !== 'mark',
      };
    },
    intro(code, key): GlyphIntro | null {
      const M = rt.N.scriptModule(C(), code),
        it = M?.items[key];
      if (!M || !it) return null;
      const ex = lexes(code)
        .filter(x => !x['prefix'] && hasGlyph(code, x, key) && x['translit'])
        .sort((a, b) => a.lemma.length - b.lemma.length)[0];
      const forms = formsOf(it);
      return {
        key,
        lang: lang(code),
        dir: dirOf(code),
        mark: it.type === 'mark',
        shown: it.type === 'mark' ? '◌' + key : key,
        name: it.name ?? '',
        translit: it.translit || '—',
        sound: it.sound ?? '',
        what: it.what ?? '',
        forms: forms.length > 1 ? forms : [],
        note: it.note ?? '',
        lookalikes: (M.look?.[key] ?? []).map(b => [b, M.items[b]?.name ?? ''] as const),
        example: ex
          ? { lex: lexId(ex), lemma: ex.lemma, translit: (ex['translit'] as string | undefined) ?? '', gloss: rt.gloss(code, lexId(ex)) }
          : null,
      };
    },
    introduce(code, key) {
      rt.N.introduceGlyph(C(), L(), code, key, rt.today());
      rt.save();
    },
    drill(code, type, only = null): ScriptStep[] {
      const queue: ScriptStep[] = [];
      if (type === 'learn') {
        const ss = rt.N.scriptState(C(), L(), code),
          M = rt.N.scriptModule(C(), code);
        if (!ss || !M) return [];
        const day = rt.today();
        const fresh = ss.groups
          .filter(g => ss.open.includes(g.id))
          .flatMap(g => g.items)
          .filter(x => ss.items[x] === 'ready')
          .slice(0, 6);
        for (const key of fresh) queue.push({ intro: key });
        const L2 = structuredClone(L()); // the questions as if the letters were met
        for (const key of fresh) rt.N.introduceGlyph(C(), L2, code, key, day);
        const its = rt.N.scriptItems(C(), L2, code, { type: 'transliterate', max: 60 }).filter(
          x => !!x.glyph && fresh.includes(x.glyph) && x.kind === 'letter',
        );
        for (const key of fresh) {
          const x = its.find(y => y.glyph === key);
          if (x) queue.push({ item: x });
        }
        if (M.kind === 'letters')
          for (const x of rt.N.scriptItems(C(), L2, code, { type: 'glyph_form', max: 30 })
            .filter(y => !!y.glyph && fresh.includes(y.glyph))
            .slice(0, 3))
            queue.push({ item: x });
        return queue;
      }
      let its = rt.N.scriptItems(C(), L(), code, { ...(type ? { type } : {}), max: only ? 400 : 10 });
      if (only) its = its.filter(x => x.glyph === only).slice(0, 1);
      for (const x of its) queue.push({ item: x });
      return queue;
    },
    current(c) {
      rt.UI.current = c;
    },
    record(it, ok) {
      const day = rt.today(),
        g = ok ? 'good' : 'again';
      try {
        if (it.glyph && it.track) rt.N.reviewGlyph(C(), L(), it.lang, it.glyph, it.track, g, day);
        if (it.lex && it.track && MET.includes(rt.N.itemState(C(), L(), it.lang, it.lex, {})))
          rt.N.review(C(), L(), it.lang, it.lex, it.track, g, day);
      } catch (e) {
        reportError(win, e, 'lang.script.record');
      }
      rt.save();
    },
    save: now => {
      rt.save(now);
    },
    stop(code) {
      rt.save(true);
      rt.go('#/script/' + code);
      rt.render();
    },
    go: hash => {
      rt.go(hash);
    },
    practice(items: readonly PracticeItem[], label: string): Node {
      const S = (win as Window & { NoemaShell?: FrameShell }).NoemaShell;
      const content = win.document.createElement('span');
      content.textContent = label + ' ▾';
      if (!S?.menuButton) return content;
      return S.menuButton(
        items.map(a => ({
          label: a.label,
          ...(a.icon ? { icon: a.icon } : {}),
          ...(a.cls ? { cls: a.cls } : {}),
          run: () => {
            a.run();
          },
        })),
        { cls: 'btn ns-dropbtn', label, content },
      );
    },
    inline(code, text) {
      const f = win.document.createDocumentFragment();
      f.append(...rt.wordsIn(code, text));
      return f;
    },
    picture: (concept, cls) => rt.conceptPic(concept, cls),
    glyphName: (code, key) => rt.N.scriptModule(C(), code)?.items[key]?.name ?? key,
    markInfo(code, mark) {
      const m = rt.N.scriptModule(C(), code)?.markInfo?.[mark];
      return { name: m?.name ?? '', kind: m?.kind ?? 'vowel' };
    },
    checkTyped: (code, lex, typed, forms) => rt.N.checkTyped(C(), code, lex, typed, forms ? { forms } : {}),
    nfc: s => rt.N.nfc(s),
    toneMarks: s => rt.N.pinyinNumbersToMarks(s),
    strokeMatch: (drawn, median) => rt.N.strokeMatch(drawn, median),
    ...legacyMarkLevels(rt),
  };
  return port;
}

/** ⚙️ the vowel marks per language over the runtime (the learner's UI.prefs.markLevel). */
export function legacyMarkLevels(rt: LegacyLangRuntime): MarkLevelsPort {
  return {
    markLevels() {
      const C = rt.UI.C;
      if (!C) throw new Error('no course is open');
      const levels = (rt.UI.prefs['markLevel'] as Record<string, string> | undefined) ?? {};
      return C.languages
        .filter(c => rt.LX(c).language['vowelMarks'])
        .map(c => ({ code: c, flag: rt.info(c).flag, label: rt.info(c).label, name: rt.info(c).name, level: levels[c] ?? 'full' }));
    },
    setMarkLevel(code, level) {
      rt.UI.prefs['markLevel'] = { ...(rt.UI.prefs['markLevel'] ?? {}), [code]: level };
      rt.save();
    },
  };
}

/** ⚙️ the vowel marks per language (noema-lang-mark-levels), or null when no language of the course has them (the
    settings page of the words group: words-vocab.ts). Formerly engine/lang/90_script.js marksSettings. */
export function markLevelsEl(rt: LegacyLangRuntime, doc: Document): HTMLElement | null {
  const port = legacyMarkLevels(rt);
  return port.markLevels().length ? courseEl(doc, 'noema-lang-mark-levels', { port }) : null;
}

/** The item types of the script exercises (§6.1): noema-lang-script-ex draws and records them. */
export const SCRIPT_TYPES = ['glyph_form', 'transliterate', 'char_compose', 'vowelize', 'tone_mark', 'spell', 'trace'] as const;

/** An element of the course made at once, its properties set; `done` (when given) hears its lang-ex-done {ok} before the
    event bubbles on to the run. */
export function courseEl(doc: Document, tag: string, props: Readonly<Record<string, unknown>>, done?: (ok: boolean) => void): HTMLElement {
  const el = doc.createElement(tag);
  Object.assign(el, props);
  if (done)
    el.addEventListener(
      'lang-ex-done',
      e => {
        done(!!(e as CustomEvent<{ ok?: boolean } | null>).detail?.ok);
      },
      { once: true },
    );
  return el;
}

/** A step of the session's letters (§5.5): a new letter's introduction (“Got it” meets it), or a script exercise.
    Formerly engine/lang/90_script.js scriptStep. */
export function scriptStepEl(
  doc: Document,
  port: ScriptPort,
  a: { readonly lang?: string | undefined; readonly intro?: unknown; readonly it?: unknown },
  done: (ok: boolean) => void,
): HTMLElement {
  return typeof a.intro === 'string' && a.intro
    ? courseEl(doc, 'noema-lang-glyph-intro', { port, code: a.lang ?? '', glyph: a.intro }, done)
    : courseEl(doc, 'noema-lang-script-ex', { port, item: a.it ?? null }, done);
}

/** The script exercises as widgets of the older runtime (45_grammar.js exItem → WIDGETS[type]: the older files' runs and
    the exercises' legacy task draw them, until those have their ports). Formerly registered by engine/lang/90_script.js. */
export function registerScriptWidgets(widgets: Record<string, unknown>, doc: Document, port: ScriptPort): void {
  for (const type of SCRIPT_TYPES)
    widgets[type] = (it: unknown, done: (ok: boolean) => void): HTMLElement =>
      courseEl(doc, 'noema-lang-script-ex', { port, item: it }, done);
}

/** Reports an error the learner need not see (NoemaCore.errors, else the console). */
export function reportError(win: Window, e: unknown, where: string, severity: 'debug' | 'info' | 'warning' | 'error' = 'warning'): void {
  const core = (win as Window & { NoemaCore?: { errors?: { report(e: unknown, o: object): void } } }).NoemaCore;
  if (core?.errors) core.errors.report(e, { where, severity });
  else console.warn(where, e);
}
