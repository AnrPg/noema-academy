/* noema-lite — the glossary rule (pack.glossary, CONTENT_SPEC.md Q11, docs/GLOSSARY.md): every pack has a card for every term,
   acronym and symbol its lessons use, every acronym expanded with every part explained, drills of each card's own, and an
   ontology that places every card in its field. Deterministic: it reads the chapters' knowledge maps (map.concepts, map.known),
   the terms blocks and the acronyms of the text the way the Q0 checks read them (gradual.ts), so a term the lesson uses without
   a card is found even when nobody declared it. Each message starts with the check's id:
     [glossary.present]   the pack has its glossary (glossary.json → pack.glossary) and its ontology (ontology.json)
     [glossary.cards]     every card is whole: unique id, kind, term, a summary (short), an explanation (explain), links that exist
     [glossary.coverage]  every concept, known concept (not everyday life), terms-block term and acronym of the text has a card
     [glossary.acronyms]  an acronym has its expansion and its parts; a part that is an acronym or a term has its own card
     [glossary.drills]    every card has its own drills, none with the answer in its question
     [glossary.drillForm] many drills per card, at least half of them choices, a typed answer of a few words (the leak
                          checks of leaks.ts read the choices as they read a lesson's)
     [ontology.map]       every card is a node with a relation, relations of the known kinds between nodes that exist, broader
                          ideas of the field, one connected map */
import { chapterAcronyms, chapterText } from './gradual.ts';
import { ACRONYM_RE, KINDS, RELATIONS, entryWords, lexiconOf, type GlossaryEntry } from './glossary_model.ts';
import { QUALITY, type QualityCheck } from './rules.ts';
import { fold, ROMAN, termRe } from './termmatch.ts';
import { isObj, isStr, list, obj, objs, s, type Obj } from './util.ts';

export interface GlossaryIssue {
  readonly check: string;
  readonly msg: string;
}

const norm = (x: string): string =>
  fold(x.replace(/\*$/, ''))
    .toLowerCase()
    .replace(/[\s\-–—_]+/g, ' ')
    .trim();
/** the forms a word may take in the text that still name the same card (a plural, a stem) */
const sameWord = (a: string, b: string): boolean => {
  const x = norm(a),
    y = norm(b);
  if (!x || !y) return false;
  if (x === y || x + 's' === y || y + 's' === x || x + 'es' === y || y + 'es' === x) return true;
  if (a.trim().endsWith('*')) return y.startsWith(x);
  if (b.trim().endsWith('*')) return x.startsWith(y);
  // a Greek word in another case or number: the term's own pattern (gradual.ts) reads the whole other word
  const r = termRe(a.trim());
  return r !== null && (r.exec(fold(b.trim()))?.[0].length ?? -1) === fold(b.trim()).length;
};
const words = (x: Obj): string[] => [...list(x.terms), ...list(x.units), ...list(x.symbols)].filter(isStr);
const wordCount = (t: string): number => t.split(/\s+/).filter(w => /[\p{L}\p{N}]/u.test(w)).length;
const leaks = (q: string, a: string): boolean => {
  const qa = norm(a);
  return qa.length >= 4 && norm(q).includes(qa);
};

/** the card that stands for a concept of a map (its id in the card's concepts, or one of its words as the card's word) */
function cardFor(entries: readonly GlossaryEntry[], concept: Obj): GlossaryEntry | undefined {
  const id = s(concept.id ?? '');
  const ws = words(concept);
  return (
    entries.find(e => e.concepts?.includes(id)) ??
    entries.find(e => entryWords(e).some(w => ws.some(c => sameWord(c, w) || sameWord(w, c))))
  );
}

/** checkGlossary(pack) → the issues of the glossary rule, each with its check's id (the pack's level decides error or warning) */
export function checkGlossary(pack: Obj): GlossaryIssue[] {
  const G = QUALITY.glossary;
  const out: GlossaryIssue[] = [];
  const add = (check: string, msg: string): void => {
    out.push({ check, msg: `[${check}] ${msg}` });
  };
  const chapters = objs(pack.chapters);
  const raw = objs(obj(pack.glossary).entries);
  if (!raw.length) {
    add(
      'glossary.present',
      'the pack has no glossary: glossary.json (→ pack.glossary) holds a card for every term, acronym and symbol the lessons use, and ontology.json (→ pack.ontology) the map of the field that places every card (tools/CONTENT_SPEC.md Q11)',
    );
    return out;
  }
  const lex = lexiconOf(pack, undefined, false);
  const entries = lex.entries;
  const ids = new Map<string, number>();
  for (const x of raw) ids.set(s(x.id), (ids.get(s(x.id)) ?? 0) + 1);
  const exists = (id: string): boolean => ids.has(id) || lex.ontology.nodes.some(n => n.id === id);

  // [glossary.cards] every card whole
  for (const [i, x] of raw.entries()) {
    const at = `glossary.entries[${String(i)}]${isStr(x.id) ? ` (${x.id})` : ''}`;
    if (!isStr(x.id) || !/^[a-z0-9][a-z0-9-]{0,60}$/.test(x.id)) add('glossary.cards', `${at}: id — lowercase letters, digits and -`);
    else if ((ids.get(x.id) ?? 0) > 1) add('glossary.cards', `${at}: the id is used by more than one card`);
    if (!KINDS.has(s(x.kind))) add('glossary.cards', `${at}: kind must be term, acronym or symbol`);
    if (!isStr(x.term)) add('glossary.cards', `${at}: term — the word as the lessons write it`);
    const sh = isStr(x.short) ? x.short.trim() : '';
    if (sh.length < G.shortMin || sh.length > G.shortMax)
      add(
        'glossary.cards',
        `${at}: short is the summary the drills test, ${String(G.shortMin)}–${String(G.shortMax)} characters (it has ${String(sh.length)})`,
      );
    const ex = isStr(x.explain) ? x.explain : '';
    if (wordCount(ex) < G.explainWords)
      add(
        'glossary.cards',
        `${at}: explain has ${String(wordCount(ex))} words, needs >= ${String(G.explainWords)} — what it is, why it matters, how it works, an example or real sizes, what it is confused with`,
      );
    else if (sh && norm(ex) === norm(sh)) add('glossary.cards', `${at}: explain only repeats short — explain it in depth`);
    for (const r of list(x.related).filter(isStr)) if (!exists(r)) add('glossary.cards', `${at}: related "${r}" is not a card or a node`);
    for (const c of objs(x.confusedWith)) {
      if (!isStr(c.id) || !ids.has(c.id)) add('glossary.cards', `${at}: confusedWith "${s(c.id)}" is not a card`);
      if (!isStr(c.why) || c.why.trim().length < 15)
        add('glossary.cards', `${at}: confusedWith ${s(c.id)} needs why (what separates them)`);
    }
  }

  // [glossary.acronyms] an acronym expanded, every part explained, a part with its own card when it is an acronym or a term
  const named = (e: GlossaryEntry, a: string): boolean => entryWords(e).some(w => w === a || w === a + 's' || w + 's' === a);
  /** the acronym's own card: kind acronym, so it gets the expansion and parts checks and its place in the appendix */
  const acronymCard = (a: string): GlossaryEntry | undefined => entries.find(e => e.kind === 'acronym' && named(e, a));
  for (const e of entries) {
    if (e.kind !== 'acronym') continue;
    const at = `glossary ${e.id} (${e.term})`;
    if (!e.expansion) add('glossary.acronyms', `${at}: an acronym needs its expansion (what the letters stand for)`);
    if (!e.parts?.length)
      add(
        'glossary.acronyms',
        `${at}: an acronym needs its parts — each letter or piece, what it stands for and what that is ({part, stands, what, ref})`,
      );
    for (const p of e.parts ?? []) {
      if (p.ref && !ids.has(p.ref)) add('glossary.acronyms', `${at}: part ${p.part} → ref "${p.ref}" is not a card`);
      if (!p.ref && !(p.what && wordCount(p.what) >= 4))
        add('glossary.acronyms', `${at}: part ${p.part} (${p.stands}) — say what it is (what, a sentence) or link its own card (ref)`);
    }
    const inside = new Set<string>();
    for (const t of [e.expansion ?? '', ...(e.parts ?? []).map(p => p.stands)])
      for (const m of t.matchAll(/(?<![\p{L}\p{N}])[\p{Lu}0-9][\p{L}0-9-]*(?![\p{L}\p{N}])/gu))
        if (ACRONYM_RE.test(m[0]) && m[0] !== e.term && !ROMAN.test(m[0])) inside.add(m[0]);
    for (const a of inside)
      if (!acronymCard(a) && !e.parts?.some(p => p.stands === a && p.ref))
        add(
          'glossary.acronyms',
          `${at}: its expansion uses the acronym ${a}, which has no card of its own — add one and link it (parts[].ref)`,
        );
  }

  // [glossary.coverage] every concept, known one, terms-block term and acronym of the lessons has a card
  const told = new Set<string>();
  const missing = (where: string, what: string, hint: string): void => {
    const k = norm(what);
    if (told.has(k)) return;
    told.add(k);
    add('glossary.coverage', `${where}: ${hint} “${what}” has no card in the glossary`);
  };
  const undeclared = QUALITY.checks.find(c => c.id === 'concept.undeclared') as QualityCheck;
  const inherited = objs(obj(obj(pack.subject).authoring).known);
  for (const c of chapters) {
    const cid = s(c.id),
      map = obj(c.map);
    for (const x of objs(map.concepts))
      if (words(x).length && !cardFor(entries, x)) missing(cid, words(x)[0] ?? s(x.id), `the concept ${s(x.id)}`);
    for (const x of objs(map.known))
      if (x.from !== 'everyday' && !/^ch\d+$/.test(s(x.from ?? '')) && words(x).length && !cardFor(entries, x))
        missing(cid, words(x)[0] ?? s(x.id), `the known concept ${s(x.id)} (from ${s(x.from)}: the learner may have forgotten it)`);
    for (const sec of objs(c.sections))
      for (const b of objs(sec.blocks))
        if (b.t === 'terms')
          for (const it of objs(b.items))
            if (isStr(it.term) && !entries.some(e => entryWords(e).some(w => sameWord(w, s(it.term)) || sameWord(s(it.term), w))))
              missing(s(sec.id), s(it.term), 'the term');
    for (const [where, a] of chapterAcronyms(c, undeclared))
      if (!acronymCard(a)) {
        const other = entries.find(e => named(e, a));
        if (other)
          add(
            'glossary.acronyms',
            `${where}: the acronym “${a}” has the card ${other.id} of kind ${other.kind}: make it kind acronym, with its expansion and parts`,
          );
        else missing(where, a, 'the acronym');
      }
    // what earlier Roadmap steps taught (subject.authoring.known) and this chapter uses
    if (inherited.length) {
      const text = chapterText(c);
      for (const x of inherited) {
        const rs = words(x)
          .map(termRe)
          .filter((r): r is RegExp => r !== null);
        if (rs.some(r => r.test(fold(text))) && !cardFor(entries, x))
          missing(cid, words(x)[0] ?? s(x.id), `${s(x.id)}, taught in an earlier step (${s(x.from ?? '')}),`);
      }
    }
  }

  // [glossary.drills] every card's own drills
  for (const e of entries) {
    const at = `glossary ${e.id} (${e.term})`;
    const ds = e.drills ?? [];
    if (ds.length < G.drills)
      add(
        'glossary.drills',
        `${at}: ${String(ds.length)} drills, needs >= ${String(G.drills)} of its own ({q, a, options?, why}) that test the card itself, independently of the lesson`,
      );
    const qs = new Set<string>();
    ds.forEach((d, i) => {
      if (qs.has(norm(d.q))) add('glossary.drills', `${at}: drills[${String(i)}] repeats another drill's question`);
      qs.add(norm(d.q));
      if (d.q.trim().length < 12) add('glossary.drills', `${at}: drills[${String(i)}]: the question is too short to stand alone`);
      if (leaks(d.q, d.a)) add('glossary.drills', `${at}: drills[${String(i)}]: the answer is written in the question`);
      if (d.options && !d.options.some(o => norm(o) === norm(d.a)))
        add('glossary.drills', `${at}: drills[${String(i)}]: the answer a is not among the options`);
    });
    // [glossary.drillForm] many drills, mostly tapped: choices with real options, typed answers of a few words
    if (ds.length >= G.drills && ds.length < G.drillsNew)
      add(
        'glossary.drillForm',
        `${at}: ${String(ds.length)} drills, needs >= ${String(G.drillsNew)} of its own, each asking something different about the card`,
      );
    // the drills as written: the model drops an options list of fewer than two (and a drill without q or a), the form counts it
    const rd = objs(raw.find(x => s(x.id) === e.id)?.drills);
    rd.forEach((d, i) => {
      if (!isStr(d.q) || !isStr(d.a) || !d.q.trim() || !d.a.trim())
        add('glossary.drills', `${at}: drills[${String(i)}] needs a question q and an answer a (text)`);
    });
    const optionsOf = (d: Obj): number => (Array.isArray(d.options) ? d.options.length : 0);
    const choices = rd.filter(d => optionsOf(d) > 0).length;
    if (rd.length && choices * 2 < rd.length)
      add(
        'glossary.drillForm',
        `${at}: ${String(choices)} of ${String(rd.length)} drills are choices: at least half answer with a tap (options with the answer among them)`,
      );
    rd.forEach((d, i) => {
      const n = optionsOf(d);
      if (Array.isArray(d.options) && !list(d.options).every(o => isStr(o) && o.trim()))
        add('glossary.drillForm', `${at}: drills[${String(i)}]: every option is a text`);
      if (n > 0 && n < G.drillOptions)
        add(
          'glossary.drillForm',
          `${at}: drills[${String(i)}] has ${String(n)} options, needs >= ${String(G.drillOptions)} (the answer and plausible wrong ones)`,
        );
      const a = isStr(d.a) ? d.a : '';
      if (!n && wordCount(a) > G.drillWords)
        add(
          'glossary.drillForm',
          `${at}: drills[${String(i)}]: a typed answer of ${String(wordCount(a))} words; ask for at most ${String(G.drillWords)} words, or give options to tap`,
        );
    });
  }

  // [ontology.map] every card placed in the map of the field
  const onto = lex.ontology;
  if (!isObj(pack.ontology) || !onto.relations.length) {
    add(
      'ontology.map',
      'the pack has no ontology: ontology.json (→ pack.ontology) {root, nodes: the broader ideas of the field, relations: [{from, rel, to}]} places every glossary card in its field',
    );
    return out;
  }
  const nodeIds = new Set([...ids.keys(), ...onto.nodes.map(n => n.id)]);
  for (const n of onto.nodes) if (ids.has(n.id)) add('ontology.map', `node ${n.id}: a card is a node by itself — leave it out of nodes`);
  if (onto.root && !nodeIds.has(onto.root)) add('ontology.map', `root "${onto.root}" is not a card or a node`);
  const extra = onto.nodes.filter(n => !ids.has(n.id)).length + entries.filter(e => e.domain).length;
  if (extra < G.domainNodes)
    add(
      'ontology.map',
      `${String(extra)} broader idea${extra === 1 ? '' : 's'} of the field, needs >= ${String(G.domainNodes)}: the science and branch the pack belongs to and the classes its terms are kinds or parts of, as nodes`,
    );
  const linked = new Set<string>();
  onto.relations.forEach((r, i) => {
    if (!(r.rel in RELATIONS))
      add('ontology.map', `relations[${String(i)}]: rel "${r.rel}" is not one of ${Object.keys(RELATIONS).join(', ')}`);
    for (const end of [r.from, r.to])
      if (!nodeIds.has(end)) add('ontology.map', `relations[${String(i)}]: "${end}" is not a card or a node`);
    if (r.from === r.to) add('ontology.map', `relations[${String(i)}]: ${r.from} is related to itself`);
    linked.add(r.from);
    linked.add(r.to);
  });
  const loose = entries.filter(e => !linked.has(e.id)).map(e => e.id);
  if (loose.length)
    add(
      'ontology.map',
      `cards in no relation: ${loose.slice(0, 20).join(', ')}${loose.length > 20 ? ` … +${String(loose.length - 20)}` : ''} — place each in the map (is_a, part_of, requires…)`,
    );
  // one connected map
  const adj = new Map<string, string[]>();
  for (const r of onto.relations) {
    adj.set(r.from, [...(adj.get(r.from) ?? []), r.to]);
    adj.set(r.to, [...(adj.get(r.to) ?? []), r.from]);
  }
  const seen = new Set<string>();
  const cardIds = new Set(entries.map(e => e.id));
  let parts = 0;
  for (const id of nodeIds) {
    if (seen.has(id) || (!adj.has(id) && cardIds.has(id))) continue; // a card in no relation is reported above; a broader node alone is a piece of its own
    parts++;
    const stack = [id];
    while (stack.length) {
      const x = stack.pop() as string;
      if (seen.has(x)) continue;
      seen.add(x);
      for (const y of adj.get(x) ?? []) if (!seen.has(y)) stack.push(y);
    }
  }
  if (parts > 1)
    add('ontology.map', `the map falls into ${String(parts)} separate pieces: join them through the broader ideas of the field into one`);
  return out;
}

/** the translation's glossary: every card of the pack in its language (short and explain at least), nothing that is not a card */
export function checkTrGlossary(t: Obj, pack: Obj): string[] {
  const own = objs(obj(pack.glossary).entries);
  if (!own.length) return [];
  const tr = objs(obj(t.glossary).entries);
  const E: string[] = [];
  const ids = new Set(own.map(x => s(x.id)));
  const have = new Map(tr.map(x => [s(x.id), x]));
  const miss = own.filter(x => {
    const y = have.get(s(x.id));
    return !y || !isStr(y.short) || !isStr(y.explain);
  });
  if (miss.length)
    E.push(
      `[glossary.translated] glossary cards not translated (short and explain at least): ${miss
        .slice(0, 12)
        .map(x => s(x.id))
        .join(', ')}${miss.length > 12 ? ` … +${String(miss.length - 12)}` : ''}`,
    );
  for (const x of tr) if (!ids.has(s(x.id))) E.push(`[glossary.translated] glossary card "${s(x.id)}" is not a card of the pack`);
  for (const x of tr) {
    const o = own.find(y => s(y.id) === s(x.id));
    if (!o) continue;
    if (Array.isArray(x.parts) && list(x.parts).length !== list(o.parts).length)
      E.push(`[glossary.translated] ${s(x.id)}: parts must be the pack's, in the same order (only the words change)`);
    if (Array.isArray(x.drills) && list(x.drills).length !== list(o.drills).length)
      E.push(`[glossary.translated] ${s(x.id)}: drills must be the pack's, in the same order (only the words change)`);
  }
  return E;
}
