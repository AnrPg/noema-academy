/**
 * The pages of the vocabulary over the older course runtime (formerly engine/lang/20_cards.js and 30_vocab.js, their
 * models): a node's ideas, a concept's flag card, the field map, ⏱️ name them all, ⚙️ the course's settings (D18, D19,
 * D21) and the peculiarities of a language (D18).
 */
import type {
  ConceptPage,
  FieldPage,
  KnowsModel,
  NativeModel,
  NodePage,
  PeculiarPage,
  RailLangs,
  RecallModel,
  SettingsModel,
  TileModel,
} from '../../ports/lang-screens/words.ts';
import type { RailModel } from '../../ports/lang-screens/course.ts';
import type { LegacyCourse, LegacyLangRuntime, LegacyLearner, LegacyLexeme, LegacyNode } from './runtime.ts';
import type { CardTools, Known } from './words-card.ts';
import { hasDepthData } from './words-card.ts';
import type { NotesTools } from './words-notes.ts';

interface WorldLang {
  readonly code: string;
  readonly name?: string;
  readonly family: string;
}
interface World {
  readonly languages?: readonly WorldLang[];
  readonly phenomena: Readonly<Record<string, readonly Phenomenon[]>>;
}
interface Phenomenon {
  readonly id: string;
  readonly area: string;
  readonly title: string;
  readonly kind?: string;
  readonly what: string;
  readonly examples?: readonly { readonly text: string; readonly translit?: string; readonly note?: string }[];
  readonly notes?: readonly unknown[];
  readonly when?: string;
}
interface KnowEntry {
  code?: string;
  name?: string;
  type?: string;
  family?: string;
  level?: string;
}
interface KnownFull extends Known {
  readonly nodes: Readonly<Record<string, string>>;
  /** the words learned (recognition) */
  readonly R: ReadonlySet<string>;
}

declare module './runtime.ts' {
  interface LegacyLangRuntime {
    /** runs a session (50_session.js, until its port) */
    runSession(plan: unknown, opts?: { only?: string }): void;
    /** the course's settings of the account (a:settings) */
    accSettings(): Record<string, unknown>;
    putAccSettings(patch: Record<string, unknown>): void;
    /** D21: a language studied or not (false: refused) */
    toggleStudy(code: string, on: boolean): boolean;
    /** D19: the explanation locale again (after the native language or the speaker changed) */
    applyExplanationLocale(): void;
    explanationLocales(): string[];
    uiLangName(code: string): string;
    /** “Which languages do you want to study?” in a sheet (30_vocab.js, kept for 99z_frame.js) */
    studySheet(): void;
    /** the vowel marks per language (90_script.js, until its port) */
    marksSettings(): Node | null;
    /** an answer field with its keyboards (90_script.js, until its port) */
    scriptInput(code: string, o: { cls?: string; placeholder?: string }): { el: Node; input: HTMLInputElement };
    /** the languages that decide what is familiar (D18, R1) */
    knowsL(without?: string | null): unknown[];
    LLIST(items: readonly string[]): string;
  }
  interface LangCore {
    readonly TYPES: readonly string[];
    planSession(C: LegacyCourse, L: LegacyLearner, o: Record<string, unknown>): unknown;
    forLearner(
      C: LegacyCourse,
      code: string,
      knows: unknown[],
    ): {
      new: { p: { id: string } }[];
      familiar: { p: { id: string }; from: string[] }[];
      knownProfiles: string[];
    };
    stripMarks(code: string, s: string): string;
    nfc(s: string): string;
    pinyinMarksToNumbers(s: string): string;
  }
}

/** Scholarly letters as typed in plain Latin (as the search folds them: src/features/search/domain/fold.ts). */
const PLAIN_LATIN: Readonly<Record<string, string>> = {
  's\u030c': 'sh',
  'c\u030c': 'ch',
  'z\u030c': 'zh',
  'k\u0331': 'kh',
  'h\u0331': 'kh',
  'h\u032e': 'kh',
  't\u0331': 'th',
  'd\u0331': 'dh',
  'g\u0307': 'gh',
  'g\u0331': 'gh',
  'g\u030c': 'j',
  'j\u030c': 'j',
};
const LEARNT = ['learning', 'known', 'mastered'];
const MET = ['seen', 'learning', 'known_r', 'known_p', 'mastered'];
const PEC_AREAS = [
  'script',
  'orthography',
  'phonology',
  'morphology',
  'syntax',
  'lexicon',
  'semantics',
  'pragmatics',
  'culture',
  'numbers',
];

export interface VocabTools {
  node(id: string): NodePage | null;
  learnNode(id: string): void;
  concept(id: string): ConceptPage | null;
  field(id: string, tier: number): FieldPage | null;
  recall(field: string): RecallModel | null;
  settings(): SettingsModel | null;
  peculiar(code: string): PeculiarPage | null;
  /** 🏋️ deepen: the words of a node the learner has met in a language that have depth data */
  deepenCount(node: string, code: string): number;
}

export function vocabTools(rt: LegacyLangRuntime, K: CardTools, T: NotesTools): VocabTools {
  const C = (): LegacyCourse => {
    if (!rt.UI.C) throw new Error('no course is open');
    return rt.UI.C;
  };
  const L = (): LegacyLearner => {
    if (!rt.UI.L) throw new Error('no course is open');
    return rt.UI.L;
  };
  const known = (c: string): KnownFull => rt.N.known(C(), L(), c) as KnownFull;
  const shown = (): string => rt.UI.lang ?? rt.activeLangs()[0] ?? '';
  const world = (): World | undefined => C().data.world as World | undefined;
  /** the page's language picked on the rail (or the frame's strip): stored, the page drawn again */
  const pickLang = (x: string): void => {
    rt.UI.lang = x;
    rt.UI.prefs['lang'] = x;
    rt.save();
    rt.render();
  };
  const railOf = (r: RailModel | null): RailLangs | null => r;
  const node = (id: string): LegacyNode | undefined => C().nodes[id];
  const lexOf = (c: string, id: string): LegacyLexeme | undefined => rt.LX(c).lex[id];
  const deepenCount = (nid: string, c: string): number => {
    const k = known(c),
      byNode = (rt.LX(c)['byNode'] as Record<string, string[]> | undefined)?.[nid] ?? [];
    return byNode.filter(id => MET.includes(k.state[id] ?? '') && hasDepthData(lexOf(c, id) ?? {})).length;
  };
  const fold = (code: string, s: string): string =>
    rt.N.stripMarks(code, rt.N.nfc(s))
      .toLowerCase()
      .normalize('NFKD')
      .replace(/([sczkhtdgj])([\u030c\u0331\u032e\u0307])/g, (m, b: string, d: string) => PLAIN_LATIN[b + d] ?? m)
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[\s'’\-·]+/g, '')
      .replace(/ß/g, 'ss');
  /** Every way the learner may type a word: any form, without vowel marks, full spelling, transliteration, pinyin with or without tones. */
  const spellings = (code: string, x: LegacyLexeme): Set<string> => {
    const vals = (o: unknown): string[] => Object.values((o ?? {}) as Record<string, string>);
    const out = new Set(
      [x.lemma, ...vals(x['forms']), ...vals(x['plene']), ...((x['alts'] as string[] | undefined) ?? [])].map(s => fold(code, s)),
    );
    const translit = x['translit'] as string | undefined,
      pinyin = x['pinyin'] as string | undefined,
      trad = x['trad'] as string | undefined;
    if (translit) out.add(fold(code, translit));
    if (pinyin) {
      out.add(fold(code, pinyin));
      out.add(fold(code, rt.N.pinyinMarksToNumbers(pinyin).replace(/\d/g, '')));
    }
    if (trad) out.add(fold(code, trad));
    return out;
  };
  const senses = (x: LegacyLexeme): readonly string[] => (x['senses'] as string[] | undefined) ?? [];

  return {
    deepenCount,
    node(id) {
      const n = node(id);
      if (!n || n.kind === 'lesson') return null;
      const c = shown(),
        X = rt.LX(c),
        k = known(c),
        ns = k.nodes[n.id] ?? '';
      const lex = ((X['byNode'] as Record<string, string[]> | undefined)?.[n.id] ?? []).filter(
        i => !senses(lexOf(c, i) ?? { lemma: '' }).length,
      );
      const field = n['field'] as string | undefined,
        dn = deepenCount(n.id, c);
      const tiles = [
        ...((n['concepts'] as string[] | undefined) ?? []).map(cid => K.tile(c, { cid }, k)),
        ...lex.map(l => K.tile(c, { lex: l }, k)),
      ].filter((t): t is TileModel => !!t);
      return {
        id: n.id,
        title: n.title,
        lang: { code: c, name: rt.info(c).name },
        rail: railOf(rt.railModel(null, c, pickLang)),
        learn: ['open', ...LEARNT].includes(ns),
        fieldMap: n.kind === 'field' && field ? `#/field/${encodeURIComponent(field)}/${String(n['tier'])}` : null,
        recall: n.kind === 'field' && field && LEARNT.includes(ns) ? '#/recall/' + encodeURIComponent(field) : null,
        deepen: dn ? { n: dn, href: `#/deepen/${encodeURIComponent(n.id)}/${c}` } : null,
        unwritten: !(X['prepared'] as Record<string, unknown>)[n.id],
        tiles,
      };
    },
    learnNode(id) {
      const c = shown();
      rt.runSession(rt.N.planSession(C(), L(), { day: rt.today(), minutes: 15, languages: [c] }), { only: id });
    },
    concept(cid) {
      const con = C().concepts[cid];
      if (!con) return null;
      const c = shown(),
        X = rt.LX(c),
        owner = (X['owner'] as Record<string, string>)[cid] ?? (C()['owner'] as Record<string, string>)[cid],
        n = owner ? node(owner) : undefined;
      const absent = (X['absent'] as Record<string, { reason: string; use?: string } | undefined>)[cid];
      const order = (n?.['concepts'] as string[] | undefined) ?? [],
        at = order.indexOf(cid),
        nx = at >= 0 ? order[at + 1] : undefined;
      return {
        concept: cid,
        gloss: con.gloss,
        pic: K.pic(cid),
        node: n ? { id: n.id, title: n.title } : null,
        wikidata: (con['wikidata'] as string | undefined) ?? null,
        code: c,
        rail: railOf(rt.railModel(cid, c, pickLang)),
        absent: absent ? { flag: rt.info(c).flag, lang: rt.info(c).name, reason: absent.reason, use: absent.use ?? null } : null,
        unwritten: !absent && n && !(X['prepared'] as Record<string, unknown>)[n.id] ? rt.info(c).name : null,
        words: X.byConcept[cid] ?? [],
        others: C().languages.length > 1,
        next: !n
          ? null
          : nx
            ? { kind: 'word', href: '#/c/' + encodeURIComponent(nx), gloss: C().concepts[nx]?.gloss ?? nx }
            : { kind: 'last', href: '#/node/' + n.id, lesson: n.title },
      };
    },
    field(fid, tier) {
      const field = C().data.fields.find(f => f.field === fid) as
        | {
            field: string;
            title: string;
            concepts: { id: string; subgroup?: string; tier: number; rank: number }[];
            subgroups?: { id: string; title: string }[];
          }
        | undefined;
      if (!field) return null;
      const c = shown(),
        k = known(c),
        all = field.concepts;
      const groups = (field.subgroups ?? [{ id: null, title: '' }]).map(sg => {
        const items = all
          .filter(x => (sg.id == null || x.subgroup === sg.id) && (!tier || x.tier === tier))
          .sort((a, b) => a.tier - b.tier || a.rank - b.rank);
        return {
          title: sg.title,
          emoji: rt.SUB_EMOJI[sg.id ?? ''] ?? '',
          tiles: items.map(x => K.tile(c, { cid: x.id }, k)).flatMap((t, i) => (t ? [{ ...t, tier: items[i]?.tier ?? null }] : [])),
        };
      });
      return {
        id: fid,
        title: field.title,
        code: c,
        rail: railOf(rt.railModel(null, c, pickLang)),
        tier,
        total: all.length,
        peek: !!rt.UI.prefs['peek'],
        groups: groups.filter(g => g.tiles.length),
      };
    },
    recall(fid) {
      const field = C().data.fields.find(f => f.field === fid);
      if (!field) return null;
      const c = shown(),
        X = rt.LX(c),
        k = known(c),
        inf = rt.info(c);
      const concepts = C().concepts as Readonly<Record<string, { field?: string }>>;
      const words = Object.values(X.lex).filter(x => senses(x).some(s => concepts[s]?.field === fid));
      return {
        field: { id: fid, title: field.title },
        code: c,
        lang: { flag: inf.flag, label: inf.label, name: inf.name },
        total: words.length,
        input: () => rt.scriptInput(c, { cls: 'lx-recallin', placeholder: rt.LT('lang.recall.placeholder', { lang: inf.name }) }),
        find(typed, found) {
          const t = fold(c, typed);
          if (!t) return { kind: 'none' };
          const id = (x: LegacyLexeme): string => (x['id'] as string | undefined) ?? '';
          const hit = words.find(x => !found.has(id(x)) && spellings(c, x).has(t));
          if (hit) return { kind: 'hit', id: id(hit), lemma: hit.lemma, gloss: K.gloss(c, id(hit)) };
          return { kind: words.some(x => spellings(c, x).has(t)) ? 'already' : 'none' };
        },
        finish(got) {
          const id = (x: LegacyLexeme): string => (x['id'] as string | undefined) ?? '';
          const taught = words.filter(x => k.R.has(id(x))),
            named = got.filter(g => k.R.has(g)),
            gotSet = new Set(got);
          for (const g of named) rt.N.review(C(), L(), c, g, 'p', 'good', rt.today()); // naming a learned word: a correct production review
          rt.save(true);
          return {
            got: got.length,
            taught: taught.length,
            named: named.length,
            bonus: got.length - named.length,
            missed: words
              .filter(x => !gotSet.has(id(x)))
              .map(x => K.tile(c, { cid: senses(x)[0] ?? null }, k))
              .filter((t): t is TileModel => !!t),
          };
        },
      };
    },
    settings() {
      if (!rt.UI.C || !rt.UI.L) return null;
      const S = L().settings,
        Cc = C(),
        all = (Cc['allLanguages'] as string[] | undefined) ?? Cc.languages;
      const depth = (S['depth'] as Record<string, number> | undefined) ?? {};
      const cmp = (a: string, b: string): number => {
        const I = (globalThis as { NoemaI18n?: { fmt: { compare(a: string, b: string): number } } }).NoemaI18n;
        return I ? I.fmt.compare(a, b) : a.localeCompare(b);
      };
      const W = world(),
        nm = (l: WorldLang): string => rt.capFirst(rt.langName(l.code) || l.name || l.code);
      const langs = (W?.languages ?? []).slice().sort((a, b) => cmp(nm(a), nm(b)));
      const fams = [...new Set((W?.languages ?? []).map(l => l.family))];
      const cur = (rt.accSettings()['native'] as KnowEntry | undefined) ?? null;
      const knownNative = !!cur?.code && langs.some(l => l.code === cur.code);
      const typeNames = Object.fromEntries(
        ((Cc.data['typology'] as { types?: { id: string; name: string }[] } | undefined)?.types ?? []).map(t => [t.id, t.name]),
      );
      const native: NativeModel = {
        langs: langs.map(l => ({ code: l.code, label: `${nm(l)} — ${l.family}` })),
        value: cur ? (knownNative ? (cur.code ?? '') : '=') : '',
        other: cur && !knownNative ? (cur.name ?? cur.code ?? '') : null,
        types: rt.N.TYPES.map(t => ({ id: t, name: typeNames[t] ?? t })),
        families: fams.slice().sort(cmp),
      };
      const kl = (S['knows'] as KnowEntry[] | undefined) ?? [];
      const knows: KnowsModel = {
        rows: kl.map(x => ({
          key: x.code ?? x.name ?? '',
          name: x.code ? rt.capFirst(rt.langName(x.code)) : (x.name ?? ''),
          inferred: x.code ? null : (x.type ?? '?') + (x.family ? ', ' + x.family : ''),
          level: x.level ?? 'native',
        })),
        langs: langs.map(l => ({ code: l.code, label: `${nm(l)} — ${l.family}` })),
        families: fams.slice().sort(),
        aiNotes: !!S['aiNotes'],
      };
      const locs = rt.explanationLocales();
      const course = Cc.data['course'] as { defaults?: { dailyMinutes?: number } } | undefined;
      return {
        study: all.map(c => ({
          code: c,
          flag: rt.info(c).flag,
          label: rt.info(c).label,
          name: rt.info(c).name,
          on: Cc.languages.includes(c),
          depth: Cc.languages.includes(c) ? (depth[c] ?? 3) : null,
        })),
        kept: Cc.languages.length < all.length,
        native,
        speaker:
          locs.length < 2
            ? null
            : {
                value: (S['speaker'] as string | undefined) ?? '',
                options: locs.map(l => ({ code: l, name: rt.capFirst(rt.uiLangName(l)) })),
              },
        knows,
        batch: (S['batch'] as number | undefined) || 12,
        minutes: {
          value: (S['minutes'] as number | undefined) || course?.defaults?.dailyMinutes || 20,
          def: course?.defaults?.dailyMinutes || 20,
        },
        toggles: {
          marks: rt.UI.prefs['marks'] !== false,
          translit: rt.UI.prefs['translit'] !== false,
          pinyin: rt.UI.prefs['pinyin'] !== false,
        },
        marks: rt.marksSettings(),
        explainName: rt.info(Cc.explainLang).name,
      };
    },
    peculiar(code) {
      const Cc = C(),
        c = code && Cc.lang[code] ? code : shown(),
        W = world(),
        inf = rt.info(c);
      const filter = ((rt.UI.prefs['pecFilter'] as string | undefined) ?? 'all') as PeculiarPage['filter'];
      const base = {
        lang: { code: c, flag: inf.flag, label: inf.label, name: inf.name },
        rail: railOf(
          rt.railModel(null, c, x => {
            rt.go('#/peculiar/' + x);
          }),
        ),
        catalogue: !!W,
        nNew: 0,
        nFam: 0,
        from: '',
        filter,
        areas: [],
      };
      if (!W) return base;
      const r2 = rt.N.forLearner(Cc, c, rt.knowsL()),
        isNew = new Set(r2.new.map(x => x.p.id)),
        fam = new Map(r2.familiar.map(x => [x.p.id, x.from]));
      const byArea = new Map<string, Phenomenon[]>();
      for (const p of W.phenomena[c] ?? []) {
        if ((filter === 'new' && !isNew.has(p.id)) || (filter === 'familiar' && !fam.has(p.id))) continue;
        byArea.set(p.area, [...(byArea.get(p.area) ?? []), p]);
      }
      return {
        ...base,
        nNew: r2.new.length,
        nFam: r2.familiar.length,
        from: rt.LLIST(r2.knownProfiles.map(x => rt.langName(x))),
        areas: [...byArea].map(([area, ps]) => ({
          area,
          label: PEC_AREAS.includes(area) ? rt.LT('lang.pec.area.' + area) : area,
          items: ps.map(p => ({
            id: p.id,
            title: p.title,
            lacks: p.kind === 'lacks',
            isNew: isNew.has(p.id),
            familiarFrom: fam.has(p.id) ? rt.LLIST((fam.get(p.id) ?? []).map(x => rt.langName(x))) : '',
            what: T.rich(p.what),
            examples: (p.examples ?? []).map(e => ({ text: T.rich(e.text), translit: e.translit ?? '', note: e.note ?? '' })),
            notes: T.notes(p.notes, c),
            when: p.when ?? '',
          })),
        })),
      };
    },
  };
}
