/**
 * The grammar of the course (src/ports/lang-screens/grammar.ts) over the older course runtime: the card of a function in
 * one language with its blocks, notes, sentences and the same point in the other languages (formerly engine/lang/45_grammar.js
 * grammarCard, blocks, notesView, aiNotes, acrossLanguages, typologyCard, overviewCard, learnerView), the feasibility light
 * and the 📐 lane (70_grammar2.js feasText, feasibilityBar, kindsOf, laneRow, grammarLaneHome, VIEWS.grammar).
 */
import type { RailModel } from '../../ports/lang-screens/course.ts';
import type { ExPiece, ExText } from '../../ports/lang-screens/exercises.ts';
import type {
  AcrossRow,
  FeasBar,
  GramBlock,
  GramCard,
  GrammarPort,
  LaneHome,
  LaneRowModel,
  LearnerView,
  TypologyCard,
} from '../../ports/lang-screens/grammar.ts';
import type { ViewAct } from '../../ports/lang-screens/views.ts';
import { richIn } from './exercises.ts';
import type { Feasibility, LaneEntry, RunsOf } from './runs.ts';
import { stepLabel } from './runs.ts';
import type { LegacyCourse, LegacyLangRuntime, LegacyLearner } from './runtime.ts';

type Typology = unknown;
interface LegacyGrammar {
  readonly status?: string;
  readonly summary?: string;
  readonly typology?: { readonly type?: string; readonly why?: string; readonly alsoShows?: string };
  readonly blocks?: readonly RawBlock[];
  readonly procedure?: { readonly askYourself?: readonly string[] };
  readonly traps?: readonly string[];
  readonly notes?: readonly unknown[];
  readonly seeAlso?: readonly { readonly lang: string; readonly fn?: string; readonly note?: string }[];
  readonly facts?: readonly { readonly label: string; readonly value: string }[];
  readonly peculiarities?: readonly { readonly title: string; readonly text: string }[];
  readonly pathNote?: string;
}
interface RawBlock {
  readonly t?: string;
  readonly text?: string;
  readonly ordered?: boolean;
  readonly items?: readonly unknown[];
  readonly head?: readonly string[];
  readonly rows?: readonly (readonly string[])[];
  readonly caption?: string;
  readonly kind?: string;
  readonly title?: string;
  readonly questions?: readonly string[];
  readonly label?: string;
  readonly notes?: readonly unknown[];
  readonly typology?: Typology;
}
interface KnownLang {
  readonly code?: string;
  readonly name?: string;
  readonly supported?: boolean;
}
interface Note {
  readonly for?: string;
  readonly ai?: boolean;
}

declare module './runtime.ts' {
  interface LegacyLangRuntime {
    LE(key: string, params?: Record<string, unknown>): string;
    LLIST(items: readonly string[]): string;
    LNUM(n: number): string;
    knowsL(without?: string | null): readonly KnownLang[];
    nativeL(): (KnownLang & { readonly code?: string }) | null;
    langName(code: string): string;
    langDisplay(code: string): string;
    profileOf(code: string): { readonly name?: string } | null;
    /** a course address as the address bar holds it */
    aspectOf(fn: string): string | null;
    aspectText(fn: string): string;
    /** a note's markdown, comparison notes as the course draws them (46_notes.js, until its port) */
    mdView(text: string, o: { forLang: string | null; inline: boolean }): Node;
    notesSections(notes: readonly unknown[] | undefined, c: string, o: { compact: boolean }): Node[];
    contrastView(r: unknown, o: { fid?: string | null; compact?: boolean; tail?: Node | null }): Node[];
    contrastL(notes: readonly unknown[] | undefined, page: string | null, seeAlso?: readonly unknown[]): unknown;
    scriptRuns(s: unknown, forLang?: string | null): Node[];
    /** the side-by-side strip and today's languages (80_poly.js, until its port) */
    polyFnStrip(fn: string): Node | null;
    /** the tutor's intents for a page (85_prod.js, until its port) */
    tutorRow(ctx: { lang: string; fn?: string; node?: string }, intents: readonly string[]): HTMLElement;
    railModel(cid: string | null, current: string, onPick: (code: string) => void): RailModel | null;
    h(tag: string, attrs?: Record<string, unknown>, ...kids: unknown[]): HTMLElement;
    /** the old views by name (10_shell.js); VIEWS.fn: what 85_prod.js and 95_claude.js add under a function's page */
    readonly VIEWS: Readonly<
      Record<string, ((v: HTMLElement, r: { name: string; arg: string | null; arg2: string | null }) => void) | undefined>
    >;
  }
  interface LangCore {
    familiarFrom(C: LegacyCourse, typology: unknown, knows: readonly KnownLang[]): readonly string[];
    forLearner(
      C: LegacyCourse,
      code: string,
      knows: readonly KnownLang[],
    ): {
      readonly unknownLangs: readonly string[];
      readonly knownProfiles: readonly string[];
      readonly new: readonly LearnerItem[];
      readonly familiar: readonly LearnerItem[];
    } | null;
    selectSentences(
      C: LegacyCourse,
      code: string,
      o: object,
    ): (Sentence & { readonly unknown: readonly string[]; readonly gloss: string })[];
    feasibility(C: LegacyCourse, L: LegacyLearner, code: string, fn: string): Feasibility;
    readonly POS_LABEL: Readonly<Record<string, string>>;
    contrastFor(notes: readonly unknown[], native: unknown): unknown;
    nativeRule(native: unknown, langs: unknown): string;
    ruleLangs(C: LegacyCourse, L: LegacyLearner, native: unknown): unknown;
  }
}
interface Sentence {
  readonly id: string;
  readonly text: string;
}
interface LearnerItem {
  readonly p: { readonly kind?: string; readonly title: string; readonly what?: string };
  readonly notes: readonly { readonly title: string; readonly value: string; readonly note?: string }[];
  readonly from: readonly string[];
}

const KIND_KEYS = [
  'inflect',
  'gender',
  'measure',
  'meaning',
  'build',
  'transform',
  'quiz',
  'paradigm',
  'analyze',
  'morph',
  'root',
  'agree',
  'contrast',
  'parse',
  'gloss',
  'proofread',
  'combine',
  'word',
];
const FN_SIGN: Readonly<Record<string, string>> = { new: '○', practicing: '◑', solid: '●', mastered: '★' };
const firstSentence = (s: string | undefined): string => (/^.*?[.!?](\s|$)/.exec(s ?? '')?.[0] ?? s ?? '').trim();

export function legacyGrammar(
  rt: LegacyLangRuntime,
  runs: RunsOf['port'],
): Omit<GrammarPort, 'word' | 'openWord' | 'translit' | 'setTranslit' | 'hint'> {
  const C = (): LegacyCourse => {
    if (!rt.UI.C) throw new Error('no course is open');
    return rt.UI.C;
  };
  const L = (): LegacyLearner => {
    if (!rt.UI.L) throw new Error('no course is open');
    return rt.UI.L;
  };
  const has = (c: string): boolean => !!C().lang[c];
  const t = (_c: string, s: unknown): ExPiece[] =>
    richIn(has, s).map(p => (typeof p === 'object' && 'w' in p ? { ...p, inline: true } : p));
  const G = (c: string, fid: string): LegacyGrammar | undefined => rt.LX(c).grammar[fid];
  const fnTitle = (fid: string): string => C().functions[fid]?.title ?? fid;
  const statusLabel = (s: string | undefined): string | null =>
    s === 'periphrastic' ? '≈ ' + rt.LT('lang.gram.periphrastic') : s === 'absent' ? '— ' + rt.LT('lang.gram.absent') : null;
  const fnState = (s: string): string => (FN_SIGN[s] ? FN_SIGN[s] + ' ' + rt.LT('lang.fn.' + s) : s);
  const aiStore = (): Record<string, Note[]> => (rt.UI.prefs['aiNotes'] as Record<string, Note[]> | undefined) ?? {};
  const inSession = (): boolean => !!document.querySelector('.lx-session');

  /** The light of one function in one language (§7.3): 🟢 ready · 🟡 thin (n sentences) · 🔒 needs node X. */
  const feasText = (f: Feasibility): string => {
    if (f.state === 'ready') return '🟢 ' + (f.usesBank ? rt.LT('lang.feas.readyN', { n: f.sentences }) : rt.LT('lang.feas.ready'));
    if (f.state === 'thin') return '🟡 ' + rt.LT('lang.feas.thin', { n: f.sentences });
    if (f.state === 'absent') return '— ' + rt.LT('lang.gram.absent');
    const miss = Object.entries(f.needs ?? {})
      .filter(([, [have, need]]) => have < need)
      .map(([pos, [have, need]]) => rt.LT('lang.feas.missPosN', { have, need, pos, posWord: (rt.N.POS_LABEL[pos] ?? pos).split(' ')[0] }));
    const nid = f.unlockBy?.[0],
      node = nid ? (C().nodes[nid] as { title: string; step?: number; stage?: string } | undefined) : undefined;
    return (
      '🔒 ' +
      (node
        ? rt.LT('lang.feas.needsNode', { node: (node.step != null ? stepLabel(node) + ' ' : '') + node.title })
        : rt.LT('lang.feas.needsWords')) +
      (miss.length ? ` (${rt.LLIST(miss)})` : '')
    );
  };
  const kindsOf = (c: string, fid: string): string => {
    const kinds = rt.uniq(rt.N.exercises(C(), L(), c, fid, { auto: true, max: 60 }).map(it => it.kind));
    return kinds.length
      ? rt.LT('lang.glane.exercises', { kinds: kinds.map(k => (KIND_KEYS.includes(k) ? rt.LT('lang.kind.' + k) : k)).join(' · ') })
      : '';
  };
  /** On a grammar card: the light, the state and ▶ practise (not inside a running lesson). */
  const feasBar = (c: string, fid: string, compact: boolean): FeasBar | null => {
    const g = G(c, fid);
    if (!g || g.status === 'absent' || C().functions[fid]?.['category'] === 'overview') return null;
    const f = rt.N.feasibility(C(), L(), c, fid),
      st = rt.N.functionState(C(), L(), c, fid);
    const can = (f.state === 'ready' || f.state === 'thin') && !inSession();
    return {
      fn: fid,
      lang: c,
      state: f.state,
      light: feasText(f),
      fnState: fnState(st),
      can,
      kinds: !compact && can ? kindsOf(c, fid) : '',
    };
  };

  /** D18: Claude / Gemini write notes for the learner's languages that the course has none for — only on request, with their key. */
  const aiNotes = async (c: string, fid: string, wanted: readonly KnownLang[], btn: HTMLButtonElement): Promise<void> => {
    const g = G(c, fid),
      nat = rt.nativeL();
    btn.disabled = true;
    btn.textContent = '✨ ' + rt.LT('lang.gram.writing');
    try {
      const LLM = (globalThis as { NoemaLLM?: { json(o: object): Promise<{ data: { notes?: Note[] } }> } }).NoemaLLM;
      if (!LLM || !g) throw new Error(rt.LT('lang.gram.failed'));
      const r = await LLM.json({
        acc: rt.UI.acc,
        name: 'notes',
        schema: {
          type: 'object',
          required: ['notes'],
          properties: {
            notes: {
              type: 'array',
              items: {
                type: 'object',
                required: ['for', 'rel', 'text'],
                properties: {
                  for: { type: 'string' },
                  rel: { type: 'string', enum: ['same', 'similar', 'different', 'new', 'trap'] },
                  text: { type: 'string' },
                },
              },
            },
          },
        },
        /* i18n-ignore-start (a prompt for the AI: stays English) */
        prompt: `You write short comparison notes for a language course. The point: "${fnTitle(fid)}" in ${rt.langDisplay(c)}.
What the course says:
${g.summary ?? ''}

For each of these languages the learner speaks, write ONE note (1–2 sentences, concrete, correct; give a word or form of that language when it helps) saying how the same point looks there and what transfers, what is new or what misleads: ${wanted.map(k => (k.name ?? rt.profileOf(k.code ?? '')?.name ?? rt.langDisplay(k.code ?? '')) + (k.code ? ` (code ${k.code})` : '')).join('; ')}.
Use "for" = the code given (or the name when there is none). rel = same | similar | different | new | trap. If you are not sure about a language, leave it out.
Format of a text: one short sentence stays a sentence; two or more points are a list ("- " at the start of each line); an example goes on its own line starting with "→ "; **bold** for the one key word or sentence, *italic* for words cited; no headings, links or HTML.
Write the notes in the language with code "${C().explainLang}". ${rt.N.nativeRule(nat, rt.N.ruleLangs(C(), L(), nat))}`,
        /* i18n-ignore-end */
      });
      const notes = (r.data.notes ?? []).map(x => ({ ...x, ai: true }));
      const key = c + '|' + fid;
      rt.UI.prefs['aiNotes'] = { ...aiStore(), [key]: [...(aiStore()[key] ?? []), ...notes] };
      rt.save();
      btn.replaceWith(...rt.contrastView(rt.N.contrastFor(notes, nat), { compact: true }));
    } catch (e) {
      const I = (globalThis as { NoemaI18n?: { err(e: unknown): string } }).NoemaI18n;
      btn.disabled = false;
      btn.textContent = '✨ ' + ((I ? I.err(e) : e instanceof Error ? e.message : '') || rt.LT('lang.gram.failed'));
    }
  };
  /** Comparison notes (R1): the course's, the ones Claude / Gemini wrote, and the button to ask for the native language's. */
  const notesOf = (c: string, notes: readonly unknown[] | undefined, fid: string, seeAlso: readonly unknown[] = []): Node[] => {
    const all = [...(notes ?? []), ...(aiStore()[c + '|' + fid] ?? [])] as Note[];
    const nat = rt.nativeL();
    const LLM = (globalThis as { NoemaLLM?: { pick?: (acc: string | null) => unknown } }).NoemaLLM;
    const wantAI = !!L().settings['aiNotes'] && !!LLM?.pick?.(rt.UI.acc);
    const missing = nat && !all.some(n => (n.ai || nat.supported) && (n.for === nat.code || n.for === nat.name)) ? [nat] : []; // D18: Claude / Gemini may write one for the learner's own language
    let tail: HTMLElement | null = null;
    if (wantAI && missing.length) {
      const b = rt.h(
        'button',
        {
          class: 'btn small',
          onclick: (e: Event) => {
            void aiNotes(c, fid, missing, e.currentTarget as HTMLButtonElement);
          },
        },
        '✨ ' + rt.LT('lang.gram.notesFor', { langs: rt.LLIST(missing.map(k => k.name ?? rt.langName(k.code ?? ''))) }),
      );
      tail = b;
    }
    return rt.contrastView(rt.contrastL(all, c, seeAlso), { fid, tail });
  };
  const block = (c: string, b: RawBlock): GramBlock | null => {
    const notes = rt.notesSections(b.notes, c, { compact: true }),
      from = rt.N.familiarFrom(C(), b.typology, rt.knowsL(c));
    const extra = { notes, familiarFrom: from.length ? rt.LLIST([...from]) : '' };
    const items = (b.items ?? []) as unknown[];
    switch (b.t) {
      case 'p':
        return { t: 'p', text: t(c, b.text), ...extra };
      case 'list':
        return { t: 'list', ordered: !!b.ordered, items: items.map(x => t(c, x)), ...extra };
      case 'table':
        return {
          t: 'table',
          head: b.head ? b.head.map(x => t(c, x)) : null,
          rows: (b.rows ?? []).map(r => r.map(x => t(c, x))),
          caption: b.caption ?? null,
          ...extra,
        };
      case 'callout':
        return { t: 'callout', kind: b.kind ?? 'key', title: b.title ?? null, text: t(c, b.text), ...extra };
      case 'compare':
        return {
          t: 'compare',
          items: (items as { title?: string; points?: string[] }[]).map(it => ({
            title: t(c, it.title),
            points: (it.points ?? []).map(x => rt.mdView(x, { forLang: c, inline: true })),
          })),
          ...extra,
        }; // R2
      case 'flow':
        return { t: 'flow', items: items.map(x => t(c, x)), ...extra };
      case 'ask':
        return { t: 'ask', title: b.title ?? rt.LE('lang.expl.askYourself'), questions: (b.questions ?? []).map(x => t(c, x)), ...extra };
      case 'terms':
        return { t: 'terms', items: (items as { term: string; def: string }[]).map(x => ({ term: x.term, def: t(c, x.def) })), ...extra };
      case 'reveal':
        return { t: 'reveal', label: b.label ?? '', text: t(c, b.text), ...extra };
    }
    return b.text ? { t: 'p', text: t(c, b.text), ...extra } : null;
  };
  /** The same teaching point in every course language: status + the first sentence, each a link to that language's page. */
  const across = (fid: string, current: string): AcrossRow[] | null => {
    if (C().languages.length < 2) return null; // D21: one language studied
    return C().languages.map(c => {
      const g = G(c, fid),
        inf = rt.info(c);
      return {
        code: c,
        flag: inf.flag,
        label: inf.label,
        on: c === current,
        status: g ? (g.status !== 'realized' ? (statusLabel(g.status) ?? '') : '') : null,
        first: g ? t(c, firstSentence(g.summary)) : null,
      };
    });
  };
  const learnerView = (c: string): LearnerView | null => {
    const knows = rt.knowsL(),
      r = rt.N.forLearner(C(), c, knows);
    if (!r || !knows.length) return null;
    const what = (x: LearnerItem): ExText => t(c, x.p.what ?? '');
    const title = (x: LearnerItem): string => (x.p.kind === 'lacks' ? '∅ ' + x.p.title : x.p.title);
    const langs = rt.LLIST(r.knownProfiles.map(k => rt.langName(k))) || '—';
    return {
      line: r.unknownLangs.length
        ? rt.LT('lang.gram.computedNoProfile', { langs, unknown: rt.LLIST(r.unknownLangs), nNew: r.new.length, nFam: r.familiar.length })
        : rt.LT('lang.gram.computed', { langs, nNew: r.new.length, nFam: r.familiar.length }),
      newTitle: '✨ ' + rt.LT('lang.gram.newForYou', { n: r.new.length }),
      famTitle: '🤝 ' + rt.LT('lang.gram.familiarFromYours', { n: r.familiar.length }),
      news: r.new.map(x => ({
        title: title(x),
        what: what(x),
        notes: x.notes.map(n => ({ title: n.title, value: n.value, note: n.note ?? '' })),
      })),
      familiar: r.familiar.map(x => ({
        title: title(x),
        what: what(x),
        asIn: rt.LT('lang.gram.asIn', { langs: rt.LLIST(x.from.map(k => rt.langName(k))) }),
      })),
    };
  };
  const overview = (c: string, fid: string, g: LegacyGrammar): GramCard => {
    const T = C().data['typology'] as { types: { id: string; name: string }[] } | undefined,
      type = T?.types.find(x => x.id === g.typology?.type);
    const notes = notesOf(c, g.notes, 'fn.overview', g.seeAlso ?? []);
    return {
      kind: 'overview',
      fn: fid,
      lang: c,
      title: `${rt.info(c).flag} ${rt.LT('lang.gram.atAGlance', { lang: rt.info(c).name })}`,
      summary: t(c, g.summary),
      facts: (g.facts ?? []).map(f => [f.label, t(c, f.value)] as const),
      type: rt.LE('lang.expl.type', { type: type?.name ?? g.typology?.type }),
      why: t(c, g.typology?.why),
      also: g.typology?.alsoShows ? [rt.LE('lang.expl.also') + ' ', ...t(c, g.typology.alsoShows)] : null,
      peculiarities: (g.peculiarities ?? []).map(p => ({ title: p.title, text: t(c, p.text) })),
      pathNote: g.pathNote ? t(c, g.pathNote) : null,
      notes,
      library: { label: '📚 ' + rt.LT('lang.gram.library', { lang: rt.info(c).name }), href: '#/peculiar/' + c },
      learner: learnerView(c),
      others: C()
        .languages.filter(x => x !== c)
        .map(x => ({ code: x, label: rt.info(x).flag + ' ' + rt.info(x).label })),
    };
  };
  const card = (c: string, fid: string, o: { readonly compact?: boolean } = {}): GramCard => {
    const compact = !!o.compact,
      g = G(c, fid),
      fn = C().functions[fid] ?? { title: fid };
    if (!g)
      return {
        kind: 'missing',
        fn: fid,
        lang: c,
        title: fn.title,
        note: '⏳ ' + rt.LT('lang.card.unwrittenIn', { lang: rt.info(c).name }),
      };
    if (fn['category'] === 'overview') return overview(c, fid, g);
    const k = rt.N.known(C(), L(), c) as { readonly R?: unknown };
    const ex = rt.N.selectSentences(C(), c, { known: k.R, functions: [fid], maxUnknown: 'auto' }).slice(0, compact ? 3 : 8);
    for (const s of ex) rt.noteNew(c, s.unknown);
    const from = Array.isArray(g.typology) ? rt.N.familiarFrom(C(), g.typology, rt.knowsL(c)) : [];
    const asp = rt.aspectOf(fid);
    const seeAlso = g.seeAlso ?? [];
    const notes = notesOf(
      c,
      g.notes,
      fid,
      seeAlso.filter(x => x.lang !== c),
    ); // R1: the links to the other course languages sit with their notes
    const X = rt.LX(c);
    return {
      kind: 'point',
      fn: fid,
      lang: c,
      flag: rt.info(c).flag,
      title: fn.title,
      aspect: asp,
      aspectLabel: asp ? rt.aspectText(fid) : '',
      status: g.status !== 'realized' ? statusLabel(g.status) : null,
      familiar: from.length ? '✓ ' + rt.LT('lang.gram.worksAsIn', { from: rt.LLIST([...from]) }) : '',
      feas: feasBar(c, fid, compact),
      summary: t(c, g.summary),
      blocks: (g.blocks ?? []).map(b => block(c, b)).filter((b): b is GramBlock => !!b),
      askYourself: (g.procedure?.askYourself ?? []).map(x => t(c, x)),
      traps: (g.traps ?? []).map(x => rt.mdView(x, { forLang: c, inline: true })),
      examples: ex.map(s => ({
        text: rt.sentenceView(c, s, s.unknown),
        tr: s.gloss,
        fresh: s.unknown.length ? s.unknown.map(l => (X.lex[l]?.lemma ?? l) + ' = ' + rt.gloss(c, l)).join(' · ') : null,
      })),
      notes,
      seeAlso: seeAlso
        .filter(x => x.lang === c)
        .map(x => ({
          label: rt.info(x.lang).flag + ' ' + (C().functions[x.fn ?? fid]?.title ?? x.fn ?? ''),
          href: `#/fn/${encodeURIComponent(x.fn ?? fid)}/${x.lang}`,
          note: x.note ? rt.mdView(x.note, { forLang: c, inline: true }) : null,
        })),
      across: across(fid, c),
      strip: rt.polyFnStrip(fid), // P6: the comparison strip, the compare lane
    };
  };
  /** Lesson S00: the four types of languages (shared) and this language at a glance (D11). */
  const typology = (): TypologyCard | null => {
    const T = C().data['typology'] as
      | {
          intro: string;
          spectrum?: string;
          notes?: unknown[];
          types: {
            id: string;
            name: string;
            summary: string;
            learnFirst?: string;
            languages?: string;
            examples: { lang: string; text: string; tr?: string; analysis?: string }[];
          }[];
        }
      | undefined;
    if (!T) return null;
    return {
      title: '🧬 ' + rt.LE('lang.expl.fourWays'),
      intro: T.intro,
      types: T.types.map(x => ({
        id: x.id,
        name: x.name,
        flags: C()
          .languages.filter(c => rt.LX(c)['typology'] === x.id)
          .map(c => rt.info(c).flag)
          .join(' '),
        summary: x.summary,
        learnFirst: x.learnFirst ? '🧭 ' + rt.LE('lang.expl.learnFirst') + ' ' + x.learnFirst : null,
        examples: x.examples.map(e => ({
          flag: rt.info(e.lang).flag,
          text: has(e.lang) ? [{ w: e.text, lang: e.lang }] : [{ span: e.text, lang: e.lang, dir: 'ltr' as const }],
          tr: e.tr ?? null,
          analysis: wrap(rt.scriptRuns(e.analysis, e.lang)),
        })),
        languages: x.languages ? rt.LE('lang.expl.languages') + ' ' + x.languages : null,
      })),
      spectrum: T.spectrum ? { label: rt.LE('lang.expl.spectrum'), text: T.spectrum } : null,
      notes: rt.contrastView(rt.contrastL(T.notes, null), {}), // R1: the four types seen from the learner's languages and the ones they learn
    };
  };
  const wrap = (nodes: readonly Node[]): Node => {
    const f = document.createDocumentFragment();
    f.append(...nodes);
    return f;
  };
  const shown = (code: string | null): string => (code && C().lang[code] ? code : (rt.UI.lang ?? C().languages[0] ?? ''));
  const pick = (to: (x: string) => string) => (x: string) => {
    rt.UI.lang = x;
    rt.UI.prefs['lang'] = x;
    rt.save();
    rt.go(to(x));
  };
  const laneRow = (c: string, x: LaneEntry): LaneRowModel => {
    const lesson = x.lesson ? (C().nodes[x.lesson] as { step?: number; stage?: string } | undefined) : undefined;
    return {
      fn: x.fn,
      title: x.title,
      state: x.state,
      fnState: fnState(x.state),
      step: lesson?.step != null ? stepLabel(lesson) : '',
      feas: x.feasibility.state,
      light: feasText(x.feasibility),
      can: ['ready', 'thin'].includes(x.feasibility.state),
    };
  };
  const toPractise = (lane: readonly LaneEntry[]): LaneEntry[] =>
    lane
      .filter(x => x.state !== 'mastered' && ['ready', 'thin'].includes(x.feasibility.state))
      .sort((a, b) => ['practicing', 'new', 'solid'].indexOf(a.state) - ['practicing', 'new', 'solid'].indexOf(b.state));

  /** what the other files' wraps of VIEWS.fn add under the page (95_claude.js), drawn by them into a box of its own */
  const foreign = (fid: string, c: string): Node[] => {
    const box = rt.h('div');
    rt.VIEWS.fn?.(box, { name: 'fn', arg: fid, arg2: c });
    return [...box.childNodes];
  };

  return {
    card,
    typology,
    fnPage(fid, code) {
      if (!C().functions[fid]) return null;
      const c = shown(code);
      const acts: ViewAct[] =
        fid === 'fn.overview'
          ? []
          : [...rt.tutorRow({ lang: c, fn: fid }, ['explain', 'compare', 'quiz']).querySelectorAll('button')].map(b => ({
              label: b.textContent.replace(/\p{Extended_Pictographic}\uFE0F?\s*/gu, '').trim() || b.title,
              icon: 'chat',
              sub: rt.LT('lang.frame.tutor'),
              run: () => {
                b.click();
              },
            }));
      return {
        lang: c,
        rail: rt.railModel(
          null,
          c,
          pick(x => `#/fn/${encodeURIComponent(fid)}/${x}`),
        ),
        acts,
        foreign: foreign(fid, c),
      };
    },
    lane(code) {
      const c = shown(code),
        lane = rt.N.grammarLane(C(), L(), c),
        inf = rt.info(c);
      return {
        lang: c,
        label: `${inf.flag} ${inf.label}`,
        name: inf.name,
        rail: rt.railModel(
          null,
          c,
          pick(x => '#/grammar/' + x),
        ),
        rows: lane.map(x => laneRow(c, x)),
        mixed: toPractise(lane).length > 0,
      };
    },
    laneHome(): LaneHome[] {
      const out: LaneHome[] = [];
      for (const c of rt.activeLangs()) {
        const lane = rt.N.grammarLane(C(), L(), c);
        if (!lane.length) continue;
        const n = (s: string): number => lane.filter(x => x.state === s).length,
          ready = toPractise(lane),
          inf = rt.info(c);
        out.push({
          lang: c,
          name: `${inf.flag} ${inf.label}`,
          counts: [
            rt.LT('lang.glane.points', { n: lane.length }),
            ...['new', 'practicing', 'solid', 'mastered'].map(s => `${fnState(s)} ${rt.LNUM(n(s))}`),
          ].join(' · '),
          mixed: ready.length > 0,
          rows: ready.slice(0, 3).map(x => laneRow(c, x)),
        });
      }
      return out;
    },
    practiseFn: (c, fid) => {
      runs.practiseFn(c, fid);
    },
    practiseMixed: c => {
      runs.practiseMixed(c);
    },
    explainLang: () => C().explainLang,
    rail: (current, onPick) => rt.railModel(null, current, onPick),
    go: h => {
      rt.go(h);
    },
    back: () => {
      if (history.length > 1) history.back();
      else rt.go('#/');
    },
    setLang: c => {
      rt.UI.lang = c;
      rt.UI.prefs['lang'] = c;
      rt.save();
      rt.render();
    },
    menu: acts => {
      rt.frameMenu(acts);
    },
  };
}
