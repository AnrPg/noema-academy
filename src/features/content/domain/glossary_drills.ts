/* noema-academy — the drills of a glossary card, built by code from what the author researched (user rule 2026-12-17, docs/GLOSSARY.md
   "The drill kit"). The model writes only what needs research and judgement — the card's summary and explanation, and per card
   a kit: a paraphrase of what it is (gist) and of what it does (does), each with plausible wrong ones of a similar length, an
   example with wrong ones, near terms to choose among and a short cue — and buildDrills writes >= 6 drills per card from it and
   from the pack's own structure (an acronym's expansion and parts, the class the ontology puts the card under). So the option
   lengths are balanced, the answer is never in its question, one drill's answer is never in another's question and the drills
   differ, by construction; what the code cannot repair (a gist that names its term, a wrong option much shorter than the
   right one) comes back as a note naming the kit field to rewrite. Pure. */
import { RELATIONS, lexiconOf } from './glossary_model.ts';
import { fold } from './termmatch.ts';
import { isObj, isStr, list, obj, objs, type Obj } from './util.ts';

/** a text field, '' when it is missing or not a text (never the word "undefined") */
const s = (v: unknown): string => (isStr(v) ? v : '');

/** what the author writes for one card (glossary.kit.json → cards[id]) */
export interface DrillKit {
  /** what it is, in one line of the author's own words (not a copy of short): the right option of "What is X?" */
  readonly gist: string;
  /** >= 3 plausible wrong gists, each about as long as gist (more are welcome: the closest in length are used) */
  readonly wrongGists: readonly string[];
  /** what it does or why it matters, in one line: the right option of "What does X do?" */
  readonly does: string;
  readonly wrongDoes: readonly string[];
  /** one concrete example or instance, without the term in it */
  readonly example?: string;
  readonly wrongExamples?: readonly string[];
  /** >= 3 terms of the field a learner could mistake for it (the wrong options of "Which term…?") */
  readonly nearTerms: readonly string[];
  /** a hint of <= 14 words for the typed drill ("Name the …"), different from gist and does */
  readonly cue: string;
  /** an acronym: >= 2 wrong expansions in the form of the right one (until they are written, the other acronyms' expansions) */
  readonly wrongExpansions?: readonly string[];
}

/** the kit's limits (the checks of a lesson's choices: leaks.ts) */
export const KIT = {
  /** the options of a choice: the right one and this many wrong ones at most */
  options: 4,
  /** a wrong option shorter than this share of the right one makes the right one stand out: the note asks a longer one */
  shortest: 0.6,
  /** the right option longer than the longest wrong one by this share (and 15 characters) stands out: the note asks a shorter one */
  longest: 1.3,
  /** a cue of at most this many words */
  cueWords: 14,
  /** a typed answer of at most this many words (QUALITY.glossary.drillWords) */
  typedWords: 3,
} as const;

interface Lines {
  readonly what: (t: string) => string;
  readonly does: (t: string) => string;
  readonly which: (clue: string) => string;
  readonly example: (t: string) => string;
  readonly kind: (t: string) => string;
  readonly part: (t: string) => string;
  readonly member: (t: string) => string;
  readonly stands: (t: string) => string;
  readonly letter: (p: string, t: string) => string;
  readonly typed: (cue: string, n: number) => string;
  readonly hint: (cue: string) => string;
}
/** the questions in each language a pack is written in; another language: English, and a note */
const EN: Lines = {
  what: t => `What is ${t}?`,
  does: t => `What does ${t} do, or why does it matter?`,
  which: c => `Which term does this describe: “${c}”?`,
  example: t => `Which of these is an example of ${t}?`,
  kind: t => `${t} is a kind of which of these?`,
  part: t => `${t} is part of which of these?`,
  member: t => `${t} is a member or an instance of which of these?`,
  stands: t => `What does the acronym ${t} stand for?`,
  letter: (p, t) => `In the acronym ${t}, what does “${p}” stand for?`,
  typed: (c, n) => `Type the term (at most ${String(n)} words): ${c}`,
  hint: c => `Which term fits this hint: ${c}?`,
};
const LINES: Readonly<Record<string, Lines>> = {
  en: EN,
  el: {
    what: t => `Τι είναι ${t};`,
    does: t => `Τι κάνει ${t} ή γιατί έχει σημασία;`,
    which: c => `Ποιον όρο περιγράφει αυτό: «${c}»;`,
    example: t => `Ποιο από αυτά είναι παράδειγμα του όρου ${t};`,
    kind: t => `${t}: είδος ποιου από αυτά;`,
    part: t => `${t}: μέρος ποιου από αυτά;`,
    member: t => `${t}: μέλος ή περίπτωση ποιου από αυτά;`,
    stands: t => `Τι σημαίνει το ακρωνύμιο ${t};`,
    letter: (p, t) => `Στο ακρωνύμιο ${t}, τι σημαίνει το «${p}»;`,
    typed: (c, n) => `Γράψε τον όρο (έως ${String(n)} λέξεις): ${c}`,
    hint: c => `Ποιος όρος ταιριάζει σε αυτή την ένδειξη: ${c};`,
  },
  de: {
    what: t => `Was ist ${t}?`,
    does: t => `Was bewirkt ${t}, oder warum ist es wichtig?`,
    which: c => `Welchen Begriff beschreibt dies: „${c}“?`,
    example: t => `Welches davon ist ein Beispiel für ${t}?`,
    kind: t => `${t} ist eine Art von welchem davon?`,
    part: t => `${t} ist Teil von welchem davon?`,
    member: t => `${t} ist Mitglied oder Fall von welchem davon?`,
    stands: t => `Wofür steht die Abkürzung ${t}?`,
    letter: (p, t) => `Wofür steht „${p}“ in der Abkürzung ${t}?`,
    typed: (c, n) => `Schreibe den Begriff (höchstens ${String(n)} Wörter): ${c}`,
    hint: c => `Welcher Begriff passt zu diesem Hinweis: ${c}?`,
  },
  fr: {
    what: t => `Qu’est-ce que ${t} ?`,
    does: t => `Que fait ${t}, ou pourquoi est-ce important ?`,
    which: c => `Quel terme cette phrase décrit-elle : « ${c} » ?`,
    example: t => `Lequel de ces choix est un exemple de ${t} ?`,
    kind: t => `${t} est une sorte de quoi parmi ces choix ?`,
    part: t => `${t} fait partie de quoi parmi ces choix ?`,
    member: t => `${t} est un membre ou un cas de quoi parmi ces choix ?`,
    stands: t => `Que signifie le sigle ${t} ?`,
    letter: (p, t) => `Dans le sigle ${t}, que signifie « ${p} » ?`,
    typed: (c, n) => `Écris le terme (au plus ${String(n)} mots) : ${c}`,
    hint: c => `Quel terme correspond à cet indice : ${c} ?`,
  },
  ru: {
    what: t => `Что такое ${t}?`,
    does: t => `Что делает ${t} или почему это важно?`,
    which: c => `Какой термин описан здесь: «${c}»?`,
    example: t => `Что из этого — пример: ${t}?`,
    kind: t => `${t} — разновидность чего из этого?`,
    part: t => `${t} — часть чего из этого?`,
    member: t => `${t} — член или случай чего из этого?`,
    stands: t => `Что означает аббревиатура ${t}?`,
    letter: (p, t) => `Что означает «${p}» в аббревиатуре ${t}?`,
    typed: (c, n) => `Напиши термин (не больше ${String(n)} слов): ${c}`,
    hint: c => `Какой термин подходит к этой подсказке: ${c}?`,
  },
};

export interface BuiltDrill {
  readonly q: string;
  readonly a: string;
  readonly options?: string[];
  readonly why?: string;
}
export interface DrillBuild {
  /** the glossary with the drills of every card the kit covers replaced (the others as they were) */
  readonly glossary: Obj;
  /** what the author should change in the kit, card by card ("cmg: wrongGists[1] is much shorter than gist — …") */
  readonly notes: string[];
  /** the cards whose drills were built */
  readonly built: string[];
}

const words = (t: string): number => t.split(/\s+/).filter(w => /[\p{L}\p{N}]/u.test(w)).length;
const key = (t: string): string =>
  fold(t)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
const len = (t: string): number => t.trim().length;
/** a stable number from a text: where the right option stands among the others (the app shuffles them again) */
const hash = (t: string): number => {
  let h = 2166136261;
  for (let i = 0; i < t.length; i++) h = Math.imul(h ^ t.charCodeAt(i), 16777619);
  return h >>> 0;
};
const strs = (v: unknown): string[] =>
  list(v)
    .filter(isStr)
    .map(x => x.trim())
    .filter(Boolean);
/** a text names the term (or an alias): the clue of "Which term…?" and an example must not */
const names = (text: string, ws: readonly string[]): boolean => {
  const t = ` ${key(text)} `;
  return ws.some(w => {
    const k = key(w);
    return k.length >= 2 && t.includes(` ${k} `);
  });
};

/** the wrong options closest in length to the right one, never one equal to it or to another, at most KIT.options - 1 */
function pick(right: string, wrong: readonly string[]): string[] {
  const k = key(right),
    seen = new Set([k]);
  const ok = wrong.filter(w => {
    const x = key(w);
    if (!x || seen.has(x)) return false;
    seen.add(x);
    return true;
  });
  // like the right one first: a number where it has one (leak.unique), then the closest in length (leak.longest)
  const num = /\d/.test(right);
  return ok
    .map((w, i) => ({ w, i, d: Math.abs(len(w) - len(right)) + (/\d/.test(w) === num ? 0 : 0.25 * len(right)) }))
    .sort((a, b) => a.d - b.d || a.i - b.i)
    .slice(0, KIT.options - 1)
    .sort((a, b) => a.i - b.i)
    .map(x => x.w);
}

/** a choice: the right option placed among the wrong ones at a stable position; null when there are fewer than 2 wrong ones */
function choice(q: string, right: string, wrong: readonly string[], why: string): BuiltDrill | null {
  const w = pick(right, wrong);
  if (w.length < 2) return null;
  const at = hash(q) % (w.length + 1);
  return { q, a: right, options: [...w.slice(0, at), right, ...w.slice(at)], why };
}

/** the length notes of one choice: a right option that stands out by its length (leak.longest), a wrong one far shorter */
function lengthNotes(field: string, wrongField: string, right: string, wrong: readonly string[]): string[] {
  const w = pick(right, wrong);
  if (!w.length) return [];
  const out: string[] = [];
  if (/\d/.test(right) && !w.some(x => /\d/.test(x)))
    out.push(`${field} has a number and no ${wrongField} has one: give one or two of them a number too, or say ${field} without it`);
  const max = Math.max(...w.map(len));
  if (len(right) > KIT.longest * max && len(right) - max >= 15)
    out.push(
      `${field} (${String(len(right))} characters) is much longer than every ${wrongField} (<= ${String(max)}): shorten it or lengthen them`,
    );
  for (const x of w)
    if (len(x) < KIT.shortest * len(right))
      out.push(
        `${wrongField} “${x}” (${String(len(x))} characters) is much shorter than ${field} (${String(len(right))}): give it the same care`,
      );
  return out;
}

/** the class the ontology puts a card under, its relation (is_a, part_of, member_of / instance_of) and the other classes to
    choose among (the other broader ideas of the map) */
function classOf(id: string, ontology: Obj, labels: ReadonlyMap<string, string>): { rel: string; label: string; others: string[] } | null {
  const rels = objs(ontology.relations);
  const up = rels.find(r => r.from === id && RELATIONS[s(r.rel)]?.tree === true && labels.has(s(r.to)));
  if (!up) return null;
  const to = s(up.to),
    label = labels.get(to) ?? '';
  // the other classes: siblings of the parent first (the same depth of the field), then any other broader idea
  const grand = rels.filter(r => r.from === to && RELATIONS[s(r.rel)]?.tree === true).map(r => s(r.to));
  const sib = rels.filter(r => grand.includes(s(r.to)) && RELATIONS[s(r.rel)]?.tree === true && r.from !== to).map(r => s(r.from));
  // every class the card truly belongs to (all its parents and their ancestors, through every relation of the tree) is
  // also a right answer: never one of the wrong options
  const mine = new Set<string>(),
    stack = [id];
  while (stack.length) {
    const x = stack.pop() as string;
    for (const r of rels)
      if (r.from === x && RELATIONS[s(r.rel)]?.tree === true && !mine.has(s(r.to))) {
        mine.add(s(r.to));
        stack.push(s(r.to));
      }
  }
  // classes only: the broader ideas, and the cards something else is a kind or part of
  const classes = new Set([
    ...objs(ontology.nodes).map(n => s(n.id)),
    ...rels.filter(r => RELATIONS[s(r.rel)]?.tree === true).map(r => s(r.to)),
  ]);
  const others = [...new Set([...sib, ...classes])].filter(x => x !== id && !mine.has(x) && classes.has(x)).map(x => labels.get(x) ?? '');
  // one way of writing them all: a class name starts with a capital, as the map shows it (never only the right one in lower case)
  const cap = (t: string): string => t.charAt(0).toLocaleUpperCase() + t.slice(1);
  return { rel: s(up.rel), label: cap(label), others: others.filter(Boolean).map(cap) };
}

/** buildDrills(glossary, ontology, kit, lang, base?): the drills of every card the kit covers (glossary.kit.json: {cards: {id:
    kit}}). A translation: glossary = its overlay (translations/<locale>/glossary.json: the words in that language, its nodes),
    base = the pack's own glossary — the cards are read merged as the app reads them (kind, parts, ids from the base; the words
    from the overlay), and the overlay comes back with only its drills replaced. */
export function buildDrills(glossary: unknown, ontology: unknown, kit: unknown, lang = 'en', base?: unknown): DrillBuild {
  const G = obj(glossary),
    O = obj(ontology),
    K = obj(obj(kit).cards);
  // a translation: the base cards with the overlay's words (translateEntries), the map's labels in that language
  const lex = base !== undefined && base !== null ? lexiconOf({ glossary: base, ontology }, glossary, false) : null;
  const entries: Obj[] = lex ? lex.entries.map(e => ({ ...e })) : objs(G.entries);
  const L = LINES[lang.split('-')[0]?.toLowerCase() ?? 'en'] ?? EN;
  const notes: string[] = [];
  if (!LINES[lang.split('-')[0]?.toLowerCase() ?? ''])
    notes.push(`no question lines for “${lang}” yet: the questions are in English — translate them`);
  // the labels of every node of the map: the broader ideas (in this language: glossary.nodes of a translation) and the cards
  const labels = new Map<string, string>();
  for (const n of [...objs(O.nodes), ...objs(G.nodes), ...(lex ? lex.ontology.nodes : [])])
    if (isStr(n.id) && isStr(n.label)) labels.set(n.id, n.label);
  for (const e of entries) if (isStr(e.id) && isStr(e.term)) labels.set(e.id, e.term);
  const allTerms = entries.map(e => s(e.term)).filter(Boolean);
  const expansions = entries.filter(e => e.kind === 'acronym' && isStr(e.expansion)).map(e => s(e.expansion));
  const built: string[] = [];
  const out = entries.map(e => {
    const id = s(e.id),
      k = K[id];
    if (!isObj(k)) return e;
    const at = (m: string): void => {
      notes.push(`${id}: ${m}`);
    };
    const term = s(e.term),
      ws = [term, ...strs(e.aliases), ...(isStr(e.expansion) ? [e.expansion] : [])];
    const kitOf: DrillKit = {
      gist: s(k.gist).trim(),
      wrongGists: strs(k.wrongGists),
      does: s(k.does).trim(),
      wrongDoes: strs(k.wrongDoes),
      ...(isStr(k.example) && k.example.trim() ? { example: k.example.trim() } : {}),
      wrongExamples: strs(k.wrongExamples),
      nearTerms: strs(k.nearTerms),
      cue: s(k.cue).trim(),
      wrongExpansions: strs(k.wrongExpansions),
    };
    // what the kit lacks, said once, with the field to write
    if (!kitOf.gist) at('gist — what it is, in one line of your own words (not a copy of short)');
    if (kitOf.wrongGists.length < 3)
      at(`wrongGists — ${String(kitOf.wrongGists.length)} of >= 3 plausible wrong gists, each about as long as gist`);
    if (!kitOf.does) at('does — what it does or why it matters, in one line');
    if (kitOf.wrongDoes.length < 3)
      at(`wrongDoes — ${String(kitOf.wrongDoes.length)} of >= 3 plausible wrong ones, each about as long as does`);
    if (kitOf.nearTerms.length < 3)
      at(`nearTerms — ${String(kitOf.nearTerms.length)} of >= 3 terms of the field a learner could mistake for ${term}`);
    if (!kitOf.cue) at(`cue — a hint of <= ${String(KIT.cueWords)} words for the typed drill`);
    else if (words(kitOf.cue) > KIT.cueWords) at(`cue has ${String(words(kitOf.cue))} words: at most ${String(KIT.cueWords)}`);
    // the texts that would give the answer away
    for (const [f, v] of [
      ['gist', kitOf.gist],
      ['does', kitOf.does],
      ['cue', kitOf.cue],
      ['example', kitOf.example ?? ''],
    ] as const)
      if (v && names(v, ws)) at(`${f} names the term (${term}) — write it without the term or its aliases`);
    const short = s(e.short),
      explain = s(e.explain);
    for (const [f, v] of [
      ['gist', kitOf.gist],
      ['does', kitOf.does],
    ] as const)
      if (v && (key(short).includes(key(v)) || key(explain).includes(key(v))))
        at(`${f} copies the card's text — paraphrase it, so the right option is not the one that repeats the card`);
    if (key(kitOf.gist) && key(kitOf.gist) === key(kitOf.does)) at('gist and does say the same: does is what it does or why it matters');
    notes.push(
      ...lengthNotes('gist', 'wrongGists', kitOf.gist, kitOf.wrongGists).map(m => `${id}: ${m}`),
      ...lengthNotes('does', 'wrongDoes', kitOf.does, kitOf.wrongDoes).map(m => `${id}: ${m}`),
      ...(kitOf.example ? lengthNotes('example', 'wrongExamples', kitOf.example, kitOf.wrongExamples ?? []).map(m => `${id}: ${m}`) : []),
    );
    const ds: BuiltDrill[] = [];
    const add = (d: BuiltDrill | null): void => {
      if (d && !ds.some(x => key(x.q) === key(d.q))) ds.push(d);
    };
    const near = kitOf.nearTerms.filter(t => !ws.some(w => key(w) === key(t)));
    if (kitOf.gist) add(choice(L.what(term), kitOf.gist, kitOf.wrongGists, short));
    if (kitOf.does) add(choice(L.does(term), kitOf.does, kitOf.wrongDoes, short));
    // the card's own summary as the clue, its term masked, so this question repeats no other drill's answer
    // every word of the card masked at word boundaries — a one-letter symbol (F, p) exactly, in its own case
    const clue = ws
      .map(w => w.trim())
      .filter(Boolean)
      .sort((a, b) => b.length - a.length)
      .reduce((t, w) => {
        const esc = w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        return t.replace(new RegExp(`(?<![\\p{L}\\p{N}])${esc}(?![\\p{L}\\p{N}])`, w.length <= 2 ? 'gu' : 'giu'), '…');
      }, short);
    if (clue.trim())
      add(choice(L.which(clue.trim()), term, near.length >= 2 ? near : [...near, ...allTerms.filter(t => t !== term)], short));
    if (kitOf.example) {
      if ((kitOf.wrongExamples ?? []).length < 2) at('wrongExamples — >= 2 plausible wrong examples, about as long as example');
      add(choice(L.example(term), kitOf.example, kitOf.wrongExamples ?? [], short));
    }
    const cls = classOf(id, O, labels);
    if (cls && cls.others.length >= 2)
      add(
        choice(
          (cls.rel === 'is_a' ? L.kind : cls.rel === 'part_of' ? L.part : L.member)(term),
          cls.label,
          cls.others,
          `${term} ${RELATIONS[cls.rel]?.fwd ?? cls.rel} ${cls.label}.`,
        ),
      );
    if (e.kind === 'acronym' && isStr(e.expansion)) {
      // the wrong expansions are the author's: borrowed from the pack's other acronyms they rarely look like the right one
      // (its numbers, its own acronyms), and the leak checks would find it
      const wrong = kitOf.wrongExpansions?.length ? kitOf.wrongExpansions : expansions.filter(x => key(x) !== key(s(e.expansion)));
      if ((kitOf.wrongExpansions?.length ?? 0) < 2)
        at(
          `wrongExpansions — >= 2 plausible wrong expansions in the form of “${e.expansion}” (its numbers and acronyms, a similar length)`,
        );
      add(choice(L.stands(term), e.expansion, wrong, `${term} = ${e.expansion}`));
      const parts = objs(e.parts).filter(p => isStr(p.part) && isStr(p.stands));
      for (const p of parts.slice(0, 2)) {
        const others = [...parts.filter(x => x !== p).map(x => s(x.stands)), ...near];
        add(choice(L.letter(s(p.part), term), s(p.stands), others, `${s(p.part)} = ${s(p.stands)}`));
      }
    }
    // the one typed drill: the term from the cue, when the term is short enough to type
    if (kitOf.cue && words(term) <= KIT.typedWords) add({ q: L.typed(kitOf.cue, KIT.typedWords), a: term, why: short });
    // a term too long to type: the cue as a choice among the near terms instead
    else if (kitOf.cue) add(choice(L.hint(kitOf.cue), term, near.length >= 2 ? near : allTerms.filter(t => t !== term), short));
    if (ds.length < 6)
      at(`${String(ds.length)} drills could be built, needs >= 6: fill the kit (gist, does, example, nearTerms, cue and their wrong ones)`);
    built.push(id);
    return { ...e, drills: ds };
  });
  for (const id of Object.keys(K)) if (!entries.some(e => e.id === id)) notes.push(`${id}: the kit has a card the glossary does not`);
  if (!lex) return { glossary: { ...G, entries: out }, notes, built };
  // a translation: the overlay as it was, with only the drills of the cards built
  const drillsOf = new Map(out.map(e => [s(e.id), e.drills]));
  const ov = objs(G.entries);
  for (const id of built)
    if (!ov.some(e => e.id === id)) notes.push(`${id}: the translation has no card for it — add it (same id) and run again`);
  return {
    glossary: { ...G, entries: ov.map(e => (built.includes(s(e.id)) ? { ...e, drills: drillsOf.get(s(e.id)) } : e)) },
    notes,
    built: built.filter(id => ov.some(e => e.id === id)),
  };
}
