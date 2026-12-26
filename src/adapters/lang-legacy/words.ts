/**
 * The group "words" of the legacy adapter (P2 of the redesign): WordsPort (src/ports/lang-screens/words.ts) over the older
 * course runtime — the cards (words-card.ts), the vocabulary's pages (words-vocab.ts), the depth items (words-deep.ts) and
 * the notes (words-notes.ts). Every save goes through the runtime's own calls (save, review, deepRecord, the settings).
 */
import type { DeepItem, WordsPort } from '../../ports/lang-screens/words.ts';
import type { LegacyLangRuntime } from './runtime.ts';
import type { PortsNow } from './parts.ts';
import { cardTools } from './words-card.ts';
import { deepTools } from './words-deep.ts';
import { notesTools, type RawContrast } from './words-notes.ts';
import { vocabTools } from './words-vocab.ts';

interface KnowEntry {
  code?: string;
  name?: string;
  type?: string;
  family?: string;
  level?: string;
}

/** What the words need of the frame: a sheet over the course. */
interface FrameShell {
  sheet?(title: string, build: (body: HTMLElement, close: () => void) => void): () => void;
}

export function legacyWords(rt: LegacyLangRuntime, P: PortsNow, doc: Document): WordsPort {
  const T = notesTools(rt),
    K = cardTools(rt, T, P, doc),
    V = vocabTools(rt, K, T, P, doc),
    D = deepTools(rt, K, T);
  const settings = (): Record<string, unknown> => {
    if (!rt.UI.L) throw new Error('no course is open');
    return rt.UI.L.settings;
  };
  const knows = (): KnowEntry[] => {
    const S = settings();
    const list = (S['knows'] as KnowEntry[] | undefined) ?? [];
    S['knows'] = list;
    return list;
  };
  const keyOf = (k: KnowEntry): string => k.code ?? k.name ?? '';
  const described = (v: { code: string } | { name: string; type: string; family?: string }): KnowEntry =>
    'code' in v ? { code: v.code } : { name: v.name, type: v.type, ...(v.family ? { family: v.family } : {}) };
  return {
    node: id => V.node(id),
    learnNode: id => {
      V.learnNode(id);
    },
    concept: id => V.concept(id),
    card: (code, lex, concept) => K.card(code, lex, concept ?? null),
    compare: cid => K.compare(cid),
    paramLine: (code, lex) => K.paramLine(code, lex),
    paramRows: (code, params) => K.paramRows(code, params),
    tile: (code, at) => (rt.UI.C?.lang[code] ? K.tile(code, at) : null),
    field: (id, tier) => V.field(id, tier),
    setPeek(on) {
      rt.UI.prefs['peek'] = on;
      rt.save();
      rt.render();
    },
    recall: id => V.recall(id),
    settings: () => V.settings(),
    setStudy: (code, on) => rt.toggleStudy(code, on),
    setDepth(code, depth) {
      const S = settings();
      S['depth'] = { ...(S['depth'] ?? {}), [code]: depth };
      rt.save();
    },
    setNumber(key, value) {
      settings()[key] = value;
      rt.save();
    },
    setToggle(key, on) {
      rt.UI.prefs[key] = on;
      rt.save();
    },
    setSpeaker(locale) {
      const S = settings();
      if (locale) S['speaker'] = locale;
      else delete S['speaker'];
      rt.save();
      rt.applyExplanationLocale();
      rt.render();
    },
    setNative(v) {
      rt.putAccSettings({ native: v ? described(v) : undefined });
      rt.applyExplanationLocale();
      rt.render();
    },
    addKnown(v) {
      const e = described(v);
      if ('code' in v && knows().some(k => k.code === v.code)) return;
      knows().push({ ...e, level: 'native' });
      rt.save();
    },
    setKnownLevel(key, level) {
      const k = knows().find(x => keyOf(x) === key);
      if (!k) return;
      k.level = level;
      rt.save();
    },
    removeKnown(key) {
      const list = knows(),
        i = list.findIndex(x => keyOf(x) === key);
      if (i >= 0) list.splice(i, 1);
      rt.save();
    },
    setAiNotes(on) {
      settings()['aiNotes'] = on;
      rt.save();
    },
    studyAll() {
      const S = (globalThis as { NoemaShell?: FrameShell }).NoemaShell;
      if (!S?.sheet) throw new Error('no frame on this page (NoemaShell)'); // a course always opens inside the frame
      S.sheet(rt.LT('lang.study.menu'), (body, close) =>
        rt.screenPart(body, 'study-chooser', 'lx-studypart', {
          course: rt.UI.id,
          onDone: () => {
            close();
            rt.restudy();
          },
        }),
      );
    },
    askNative: () => !rt.nativeL() && !rt.UI.prefs['nativeAsked'] && !!rt.UI.C?.data.world,
    nativeLater() {
      rt.UI.prefs['nativeAsked'] = true;
      rt.save();
    },
    peculiar: code => V.peculiar(code),
    setPeculiarFilter(f) {
      rt.UI.prefs['pecFilter'] = f;
      rt.save();
    },
    notes: (notes, code, seeAlso, fid) => T.notes(notes, code, seeAlso ?? [], fid ?? null),
    contrast: (sorted, fid) => T.contrast(sorted as RawContrast, fid ?? null),
    runs: (text, forLang) => T.runs(text, forLang ?? null),
    md: (text, forLang) => T.md(text, forLang ?? null),
    rich: (_code, text) => T.rich(text),
    deepWord: (code, lex) => D.deepWord(code, lex),
    deepNode: (node, code) => D.deepNode(node, code),
    deepSet: p => D.deepSet(p),
    deepView: it => D.deepView(it),
    deepRecord: (it, ok, perLex) => {
      D.deepRecord(it, ok, perLex);
    },
    deepCurrent(it: DeepItem | null) {
      rt.UI.current = it ? { kind: 'deep', it } : null;
    },
    deepStart() {
      rt.metNew.clear();
    },
    deepEnd: () => rt.newWordsList(),
    noteNew(code, lex) {
      rt.noteNew(code, lex);
    },
    saveNow() {
      rt.save(true);
    },
    deepLabel: kind => D.deepLabel(kind),
    deepenCount: (node, code) => V.deepenCount(node, code),
    profilesReady: code => D.profilesReady(code),
    href: inner => rt.toHash(inner),
    backOr(hash) {
      const h = doc.defaultView?.history;
      if (h && h.length > 1) h.back();
      else rt.go(hash);
    },
  };
}
