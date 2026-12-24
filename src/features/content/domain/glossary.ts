/* noema-academy — the glossary rule (pack.glossary, CONTENT_SPEC.md Q11, docs/GLOSSARY.md): every pack has a card for every term,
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
                          ideas of the field, one connected map
   and since QUALITY.glossary.ontologySince (user rule 2026-12-17, docs/GLOSSARY.md §2):
     [ontology.hierarchy] a real classification of the field: a root, every card under a class (is_a…), every class reaching the
                          root, levels below the root, no class with a flat list of children, no is_a cycle
     [ontology.domain]    the map is the field's, not the pack's: no chapter, unit or lesson as a node; every broader idea defined
     [ontology.relations] interconnected: several kinds of relation, cross-links beyond the tree
     [glossary.research]  every card teaches the idea on its own, researched beyond the pack's sources (refs), never "in this
                          lesson"; whole words, never a stem
   and since QUALITY.glossary.mergeSince (user rule 2026-12-17: fewer, better cards; 2026-12-18: [glossary.notword] no card
   for what is not a word — a DNA / RNA or peptide sequence, a number):
     [glossary.merge]     two cards never name one idea — a word of one (term, alias, expansion) is a word or plural of the
                          other, or both stand for one concept of the maps: one card, the other words its aliases */
import { chapterAcronyms, chapterText } from './gradual.ts';
import { ACRONYM_RE, KINDS, RELATIONS, TREE_RELS, entryWords, labelOf, lexiconOf, type GlossaryEntry } from './glossary_model.ts';
import { QUALITY, type QualityCheck } from './rules.ts';
import { fold, notAWord, ROMAN, SEQUENCE, termRe, withoutSequences } from './termmatch.ts';
import { isObj, isStr, list, obj, objs, s, type Obj } from './util.ts';

export interface GlossaryIssue {
  readonly check: string;
  readonly msg: string;
  /** a check newer than the rule: an error only for packs built since this time (QUALITY.glossary.ontologySince) */
  readonly since?: string;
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
  const late = (check: string, msg: string): void => {
    out.push({ check, msg: `[${check}] ${msg}`, since: G.ontologySince });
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
    else if (notAWord(x.term, x.kind === 'acronym' && isStr(x.expansion) ? x.expansion : undefined))
      out.push({
        check: 'glossary.notword',
        since: G.mergeSince,
        msg: `[glossary.notword] ${at}: “${x.term}” is ${notAWord(x.term, x.kind === 'acronym' && isStr(x.expansion) ? x.expansion : undefined)}, not a term or an acronym — no card for it: write it in the text (5′-GATC-3′); a site or motif named after its sequence gets its card under that name (CpG island, TATA box), the sequence in its explanation`,
      });
    for (const a of list(x.aliases).filter(isStr))
      if (notAWord(a))
        out.push({
          check: 'glossary.notword',
          since: G.mergeSince,
          msg: `[glossary.notword] ${at}: the alias “${a}” is ${notAWord(a)}, not a word: put it in the explanation`,
        });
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
    // a card copied from the app's glossary keeps its link whole (docs/GLOSSARY.md "The app's glossary"); a Wikidata item is a Q number
    if (x.shared !== undefined) {
      const l = obj(x.shared);
      if (
        !isStr(l.id) ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(l.id) ||
        !isStr(l.hash) ||
        l.hash.length < 6 ||
        l.hash.length > 64
      )
        add(
          'glossary.cards',
          `${at}: shared is the link to the app's glossary entry it was copied from — {id: the entry's id, hash: its hash}, as noema_glossary_lookup gives it`,
        );
    }
    if (x.wikidata !== undefined && (!isStr(x.wikidata) || !/^Q[0-9]{1,12}$/.test(x.wikidata)))
      add('glossary.cards', `${at}: wikidata is the Q number of the meaning's Wikidata item (Q12345), or leave it out`);
  }

  // [glossary.merge] one idea, one card (since mergeSince): the words of every card, folded, and the concepts it stands for
  {
    const byConcept = new Map<string, string>(),
      told = new Set<string>();
    const merge = (a: string, b: string, why: string): void => {
      const k = [a, b].sort().join(' ');
      if (a === b || told.has(k)) return;
      told.add(k);
      out.push({
        check: 'glossary.merge',
        msg: `[glossary.merge] the cards ${b} and ${a} name one idea (${why}): make them one card — the other words its aliases (an acronym keeps its expansion), every concept id in its concepts, the links (ref, related, confusedWith, the ontology's relations) moved to the card that stays`,
        since: G.mergeSince,
      });
    };
    // a symbol (p and P, m and ms) is its exact characters; a word is matched as the text matches it — its plural, a Greek
    // word in any case or number (sameWord) — among the cards whose words begin alike
    const exact = new Map<string, string>(),
      byStart = new Map<string, { w: string; id: string }[]>();
    for (const e of entries) {
      if (e.derived) continue;
      for (const c of e.concepts ?? []) {
        const o = byConcept.get(c);
        if (o) merge(e.id, o, `both stand for the concept ${c}`);
        else byConcept.set(c, e.id);
      }
      const mine = new Set<string>();
      for (const raw of [e.term, ...(e.aliases ?? []), ...(e.expansion ? [e.expansion] : [])]) {
        const w = raw.trim();
        if (!w || /[*…]$/.test(w) || mine.has(w)) continue;
        mine.add(w);
        if (e.kind === 'symbol' || w.length <= 2) {
          const o = exact.get(w);
          if (o && o !== e.id) merge(e.id, o, `“${w}” is a symbol of both`);
          else exact.set(w, e.id);
          continue;
        }
        const k = norm(w).slice(0, 3);
        const peers = byStart.get(k) ?? [];
        for (const p of peers) if (p.id !== e.id && (sameWord(p.w, w) || sameWord(w, p.w))) merge(e.id, p.id, `“${w}” is a word of both`);
        peers.push({ w, id: e.id });
        byStart.set(k, peers);
      }
    }
  }

  // [glossary.research] every card teaches the idea on its own, from research beyond the pack's sources
  const own = new Set(
    JSON.stringify(pack.sources ?? null)
      .match(/https?:\/\/[^"\s]+/g)
      ?.map(u => u.replace(/\/$/, '')) ?? [],
  );
  const LESSON_TALK =
    /\b(?:this|our) (?:lesson|chapter|unit|course)\b|\bthe (?:lesson|chapter)\b|\bas we (?:saw|said|learned)\b|(?:αυτό το|στο|το) (?:μάθημα|κεφάλαιο)|(?:этом|этого|этот) (?:урок|глав)|(?:dieser|diesem|dieses) (?:Lektion|Kapitel)|(?:cette|ce) (?:leçon|chapitre)/iu;
  for (const [i, x] of raw.entries()) {
    const at = `glossary.entries[${String(i)}]${isStr(x.id) ? ` (${x.id})` : ''}`;
    const refs = objs(x.refs).filter(r => isStr(r.url) && /^https?:\/\//.test(r.url));
    const outside = refs.filter(r => !own.has(s(r.url).replace(/\/$/, '')));
    if (outside.length < G.refs)
      late(
        'glossary.research',
        `${at}: refs — research the term itself, beyond the pack's sources and the lesson, and list where you read it ({title, url}, >= ${String(G.refs)}: a textbook, a review, an encyclopedia, a standard, the field's own reference ontology); the card teaches the idea whole even where the lesson only names it`,
      );
    for (const w of [s(x.term), ...list(x.aliases).filter(isStr)])
      if (/[*…]$/.test(w.trim()))
        late('glossary.research', `${at}: "${w}" is a stem — write the whole word the learner reads (a stem belongs in map.concepts)`);
    if (LESSON_TALK.test(`${s(x.short)} ${s(x.explain)}`))
      late(
        'glossary.research',
        `${at}: the card speaks of the lesson ("this lesson", "this chapter"…) — a card teaches the idea on its own, as an encyclopedia would`,
      );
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
      for (const m of withoutSequences(t).matchAll(/(?<![\p{L}\p{N}])[\p{Lu}0-9][\p{L}0-9-]*(?![\p{L}\p{N}])/gu))
        if (ACRONYM_RE.test(m[0]) && m[0] !== e.term && !ROMAN.test(m[0]) && !SEQUENCE.test(m[0])) inside.add(m[0]);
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
    // an example sequence or a number in the text (Dam methylates GATC) asks no card: nobody researches it (user rule 2026-12-18)
    if (told.has(k) || notAWord(what)) return;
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
  shapeOf(pack, lex, cardIds, late);
  return out;
}

/** the shape of the map (since QUALITY.glossary.ontologySince): a classification of the field, deep and branched, defined and
    interconnected — the style of the reference ontologies of each field (docs/GLOSSARY.md §1) */
function shapeOf(pack: Obj, lex: ReturnType<typeof lexiconOf>, cardIds: ReadonlySet<string>, late: (c: string, m: string) => void): void {
  const G = QUALITY.glossary;
  const onto = lex.ontology;
  const list20 = (xs: readonly string[]): string => `${xs.slice(0, 20).join(', ')}${xs.length > 20 ? ` … +${String(xs.length - 20)}` : ''}`;
  const tree = onto.relations.filter(r => TREE_RELS.has(r.rel));
  const up = new Map<string, string[]>(),
    down = new Map<string, string[]>();
  for (const r of tree) {
    up.set(r.from, [...(up.get(r.from) ?? []), r.to]);
    down.set(r.to, [...(down.get(r.to) ?? []), r.from]);
  }
  const all = [...new Set([...cardIds, ...onto.nodes.map(n => n.id)])];
  // [ontology.domain] the field's classes, not the pack's chapters (one chapter named after a class of the field is fine; a map
  // whose classes are the chapters is not)
  const chTitles = objs(pack.chapters)
    .map(c => fold(s(c.title)).toLowerCase().trim())
    .filter(Boolean);
  const labels = new Set(onto.nodes.map(n => fold(n.label).toLowerCase().trim()));
  const mirrored = chTitles.filter(x => labels.has(x)).length;
  if (mirrored >= 2 && mirrored * 2 >= chTitles.length)
    late(
      'ontology.domain',
      `${String(mirrored)} of the ${String(chTitles.length)} chapter titles are classes of the map — the map classifies the FIELD as its experts do (the classes, wholes and processes of the domain), never the way the pack is taught; the per-chapter view of the app shows which cards each chapter uses`,
    );
  for (const n of onto.nodes) {
    if (/^(?:chapter|unit|lesson|section|module|week)$/i.test(n.kind ?? '') || n.id.startsWith('@'))
      late(
        'ontology.domain',
        `node ${n.id} (${n.label}) is a chapter or unit of the pack — the map classifies the FIELD as its experts do, never the way the pack is taught`,
      );
    if (wordCount(n.def ?? '') < G.nodeDefWords)
      late(
        'ontology.domain',
        `node ${n.id} (${n.label}): def — define the class in >= ${String(G.nodeDefWords)} words, genus and differentia ("a <broader class> that <what sets it apart>"), as a reference ontology defines every class`,
      );
  }
  // [ontology.hierarchy] a root, every card classified, every class reaching the root, depth, branching, no cycle
  const root = onto.root;
  if (!root) {
    late(
      'ontology.hierarchy',
      'root — name the most general idea of the field (the science or discipline) as the root of the classification',
    );
    return;
  }
  const unplaced = [...cardIds].filter(id => !(up.get(id) ?? []).length);
  if (unplaced.length)
    late(
      'ontology.hierarchy',
      `cards with no place in the classification: ${list20(unplaced)} — give each the class it is a kind of (is_a), the whole it is part of (part_of), or what it is an example or member of (instance_of, member_of)`,
    );
  const depth = new Map<string, number>([[root, 0]]);
  const queue = [root];
  while (queue.length) {
    const x = queue.shift() as string;
    for (const y of down.get(x) ?? [])
      if (!depth.has(y)) {
        depth.set(y, (depth.get(x) ?? 0) + 1);
        queue.push(y);
      }
  }
  // every node outside the classification: a broader idea joined only by a cross-link, or a branch that never reaches the root
  const stray = all.filter(id => id !== root && !depth.has(id) && !unplaced.includes(id));
  if (stray.length)
    late(
      'ontology.hierarchy',
      `${list20(stray)}: their is_a / part_of chain never reaches the root ${root} — attach the top class of each branch to the root or to a broader class`,
    );
  const deepest = Math.max(0, ...depth.values());
  if (deepest < G.minDepth)
    late(
      'ontology.hierarchy',
      `the classification is ${String(deepest)} level${deepest === 1 ? '' : 's'} deep, needs >= ${String(G.minDepth)}: root → branches of the field → classes → the terms (and subclasses where the field has them) — a flat list under a few headings is not an ontology`,
    );
  const wide = all.filter(id => (down.get(id) ?? []).length > G.maxChildren);
  for (const id of wide)
    late(
      'ontology.hierarchy',
      `${id} (${labelOf(lex, id)}) has ${String((down.get(id) ?? []).length)} children directly, at most ${String(G.maxChildren)}: group them under intermediate classes of the field (what kinds of ${labelOf(lex, id)} are there?)`,
    );
  // an is_a cycle
  const isa = new Map<string, string[]>();
  for (const r of onto.relations) if (r.rel === 'is_a') isa.set(r.from, [...(isa.get(r.from) ?? []), r.to]);
  const state = new Map<string, number>();
  const cyc = (x: string): boolean => {
    if (state.get(x) === 1) return true;
    if (state.get(x) === 2) return false;
    state.set(x, 1);
    const hit = (isa.get(x) ?? []).some(cyc);
    state.set(x, 2);
    return hit;
  };
  const loop = [...isa.keys()].find(cyc);
  if (loop) late('ontology.hierarchy', `is_a goes round in a circle through ${loop}: a class cannot be a kind of its own kind`);
  // [ontology.relations] interconnected
  const kinds = new Set(onto.relations.map(r => r.rel));
  if (kinds.size < G.relKinds)
    late(
      'ontology.relations',
      `${String(kinds.size)} kinds of relation (${[...kinds].join(', ')}), needs >= ${String(G.relKinds)}: besides the classification, how the field's things work together — part_of, located_in / occurs_in, has_input / has_output, precedes, regulates / positively_regulates / negatively_regulates, catalyzes, binds, requires, implies, contrasts_with… (the kinds the field needs)`,
    );
  // the cards with a cross-link (not the count of links: five links among broader ideas link no card)
  const crossed = new Set(onto.relations.filter(r => !TREE_RELS.has(r.rel)).flatMap(r => [r.from, r.to]));
  const cross = [...cardIds].filter(id => crossed.has(id)).length;
  const need = Math.ceil(G.crossLinks * cardIds.size);
  if (cross < need)
    late(
      'ontology.relations',
      `${String(cross)} of ${String(cardIds.size)} cards have a relation beyond the classification, needs >= ${String(need)} (${String(G.crossLinks * 100)} %): link the cards across branches — what each takes part in, needs, produces, regulates, binds, is confused with`,
    );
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
