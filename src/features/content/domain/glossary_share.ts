/* The app's own glossary (docs/GLOSSARY.md "The app's glossary"): one internal glossary for the whole app, grown by every
   pack anyone saves (cloud/supabase.sql §21, noema_glossary; never shown in the app as such). Every card a pack brings goes
   into it first; a new pack looks its terms up there before writing a card and takes the card that already exists — COPIED
   into the pack with a link (`shared: {id, hash}`), so each pack stays whole on its own (it opens, imports and exports alone)
   and the link says which cards are one idea across packs (the app keeps one memory for them).
   ONE ENTRY PER MEANING (`sense`). A word can mean different things: an acronym above all (ORC = origin recognition complex
   in biology, ORC = Optimal Reactive Control elsewhere), a symbol (P = power, pressure, probability), a term across fields
   (cell in biology, in electrochemistry). So an entry is keyed by what the word means, not by the word:
     acronym   a:<the acronym, exact case>|<its expansion, folded>          (the expansion IS the meaning)
     symbol    s:<the symbol, exact case>|<what it stands for, folded>|<the field, folded>
     term      t:<the term, folded>|<the field, folded>                       (the field: the root of the pack's ontology)
     any kind  q:<Wikidata item, Q…> when the card names one: THE meaning, the same in every language and spelling; it also
               is a key (x:/w: below), so a lookup that already knows the item reads nothing else
   A lookup finds every entry whose words match (`keys`, below) and says for each how it fits the asking pack: `same` (same
   expansion / same field), `other` (another meaning or another field: never taken without a choice).
   The keys are the same whichever side computes them (the connector when it saves, the sandbox when it looks up):
     x:<word>   exact, case kept — an acronym, a symbol, any word of one or two characters (ORC ≠ orc, K ≠ k); a lookup
                also tries every word exactly (mRNA, m/s)
     w:<word>   folded — no accents, lower case, spaces and dashes as one space, the trailing plural s dropped as a second key */
import { ACRONYM_RE, TREE_RELS, type GlossaryEntry, type Ontology } from './glossary_model.ts';
import { fold, notAWord } from './termmatch.ts';
import { isObj, isStr, lang0, list, obj, type Obj } from './util.ts';

/** a copied card's link to its entry in the app's glossary */
export interface SharedRef {
  /** the entry's id (noema_glossary.id) */
  readonly id: string;
  /** the entry's cardHash when it was copied: a different hash now means one of the two changed since */
  readonly hash: string;
}
/** where a card sits in its pack's map: the classes above it and its other links, with the labels the map gives them */
export interface CardPlace {
  readonly up: readonly { readonly rel: string; readonly to: string; readonly label?: string; readonly def?: string }[];
  readonly links: readonly { readonly rel: string; readonly to: string; readonly out: boolean }[];
}
/** one entry for the app's glossary (noema_glossary without its id, counters and stamps) */
export interface ShareRow {
  readonly card_id: string;
  readonly sense: string;
  readonly kind: 'term' | 'acronym' | 'symbol';
  readonly term: string;
  readonly expansion: string | null;
  readonly field: string;
  readonly lang: string;
  readonly keys: string[];
  readonly card: Obj;
  readonly i18n: Record<string, Obj>;
  readonly onto: CardPlace;
  readonly hash: string;
  /** the entry it was copied from (its link), if it was */
  readonly from: string | null;
}
/** what a lookup asks for: a term with what it means in the asking pack (an acronym's expansion, a symbol's meaning) */
export interface LookupItem {
  readonly term: string;
  readonly kind?: 'term' | 'acronym' | 'symbol';
  readonly expansion?: string;
  /** the Wikidata item of the meaning, when the agent knows it: finds the entry directly */
  readonly qid?: string;
}

export const SHARE = { maxKeys: 64, maxKey: 200, maxTerms: 600, maxSense: 400 } as const;

const exactWord = (w: string): boolean => w.length <= 2 || ACRONYM_RE.test(w);
export const foldWord = (w: string): string =>
  fold(w)
    .toLowerCase()
    .replace(/[\s\u2010-\u2015_-]+/gu, ' ')
    .replace(/[^\p{L}\p{N} ]/gu, '')
    .trim();

/** the keys one written word is found by (a lookup and an index compute the same) */
export function wordKeys(w: string, exact = exactWord(w.trim())): string[] {
  const t = w.trim();
  if (!t) return [];
  if (exact) return ['x:' + t.slice(0, SHARE.maxKey - 2)];
  const f = foldWord(t).slice(0, SHARE.maxKey - 2);
  if (!f) return [];
  const out = ['w:' + f];
  // the trailing plural s of a Latin-script word (fragments → fragment); Greek forms are not folded here
  if (/[a-z]{3}s$/.test(f) && !/ss$/.test(f)) out.push('w:' + f.slice(0, -1));
  return out;
}

/** every key of a card: its term (exact for an acronym or a symbol), its aliases and its expansion */
export function cardKeys(e: Pick<GlossaryEntry, 'kind' | 'term' | 'aliases' | 'expansion'> & { readonly wikidata?: string }): string[] {
  const out = new Set<string>();
  if (e.wikidata) out.add('q:' + e.wikidata);
  const exact = e.kind !== 'term';
  for (const k of wordKeys(e.term, exact || exactWord(e.term.trim()))) out.add(k);
  for (const a of e.aliases ?? []) for (const k of wordKeys(a)) out.add(k);
  if (e.expansion) for (const k of wordKeys(e.expansion, false)) out.add(k);
  return [...out].slice(0, SHARE.maxKeys);
}

/** a stable JSON (keys sorted) — the hash does not depend on the order an author wrote the keys in */
const stable = (v: unknown): string =>
  Array.isArray(v)
    ? '[' + v.map(stable).join(',') + ']'
    : isObj(v)
      ? '{' +
        Object.keys(v)
          .sort()
          .map(k => JSON.stringify(k) + ':' + stable(v[k]))
          .join(',') +
        '}'
      : JSON.stringify(v ?? null);

/** the card's content hash (FNV-1a 32 and a 31-multiplier hash, base 36): its words and drills, never its id or its link */
export function cardHash(card: unknown): string {
  const rest = Object.fromEntries(Object.entries(obj(card)).filter(([k]) => k !== 'id' && k !== 'shared'));
  const t = stable(rest);
  let h1 = 0x811c9dc5,
    h2 = 0;
  for (let i = 0; i < t.length; i++) {
    const c = t.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 16777619) >>> 0;
    h2 = (h2 * 31 + c) >>> 0;
  }
  return (h1.toString(36).padStart(7, '0') + h2.toString(36).padStart(7, '0')).slice(0, 14);
}

/** where a card sits in a map */
export function placeOf(onto: Ontology | Obj | undefined, id: string): CardPlace {
  const o = obj(onto);
  const nodes = new Map(
    list(o['nodes'])
      .filter(isObj)
      .map(n => [String(n['id']), n] as const),
  );
  const up: { rel: string; to: string; label?: string; def?: string }[] = [];
  const links: { rel: string; to: string; out: boolean }[] = [];
  for (const r of list(o['relations']).filter(isObj)) {
    const rel = String(r['rel']),
      from = String(r['from']),
      to = String(r['to']);
    if (from === id && TREE_RELS.has(rel)) {
      const n = nodes.get(to);
      up.push({
        rel,
        to,
        ...(n && isStr(n['label']) ? { label: n['label'] } : {}),
        ...(n && isStr(n['def']) ? { def: n['def'] } : {}),
      });
    } else if (from === id) links.push({ rel, to, out: true });
    else if (to === id) links.push({ rel, to: from, out: false });
  }
  return { up, links: links.slice(0, 40) };
}

/** a shared link as the card carries it, or null */
export function sharedOf(card: unknown): SharedRef | null {
  const l = obj(obj(card)['shared']);
  return isStr(l['id']) && isStr(l['hash']) ? { id: l['id'], hash: l['hash'] } : null;
}

/** the field a pack's cards belong to: the label of its ontology's root (else the root's id, else the subject's title) */
export function fieldOf(pack: unknown): string {
  const p = obj(pack),
    o = obj(p['ontology']),
    root = o['root'];
  const n = list(o['nodes'])
    .filter(isObj)
    .find(x => x['id'] === root);
  const f = n && isStr(n['label']) ? n['label'] : isStr(root) ? root : obj(p['subject'])['title'];
  return isStr(f) ? f.trim().slice(0, 120) : '';
}

/** what an entry means: the key of one meaning (an acronym by its expansion, a symbol by what it stands for and the field, a
    term by the field) */
export function senseOf(
  kind: string,
  term: string,
  expansion: string | null | undefined,
  field: string,
  category?: string,
  qid?: string,
): string {
  if (qid) return `q:${qid}`;
  const f = foldWord(field);
  const x =
    kind === 'acronym'
      ? `a:${term.trim()}|${foldWord(expansion ?? '') || '?'}`
      : kind === 'symbol'
        ? `s:${term.trim()}|${foldWord(expansion ?? category ?? '') || '?'}|${f}`
        : `t:${foldWord(term)}|${f}`;
  return x.slice(0, SHARE.maxSense);
}

/** the entries of a pack's cards for the app's glossary: every own card of the glossary (the app's derived cards are not
    taken), with its words in each translation the pack carries ({locale: {glossary: {entries}}} or {locale: {entries}}) */
export function shareRows(pack: unknown): ShareRow[] {
  const p = obj(pack);
  const g = obj(p['glossary']);
  const lang = lang0(obj(p['subject'])['language']) || 'en';
  const field = fieldOf(p);
  const tr = obj(p['translations']);
  const words = new Map<string, Record<string, Obj>>();
  for (const [loc, t] of Object.entries(tr)) {
    const tg = obj(obj(t)['glossary']);
    const entries = list(tg['entries'] ?? obj(t)['entries']).filter(isObj);
    for (const e of entries) {
      if (!isStr(e['id'])) continue;
      const m = words.get(e['id']) ?? {};
      m[loc] = e;
      words.set(e['id'], m);
    }
  }
  const out: ShareRow[] = [];
  const seen = new Set<string>();
  for (const e of list(g['entries']).filter(isObj)) {
    const id = e['id'],
      term = e['term'],
      kind = e['kind'];
    if (!isStr(id) || !/^[a-z0-9][a-z0-9-]{0,119}$/.test(id) || !isStr(term) || !term.trim() || seen.has(id) || e['derived'] === true)
      continue;
    if (notAWord(term)) continue; // an example sequence or a number is no entry of the glossary
    if (kind !== 'term' && kind !== 'acronym' && kind !== 'symbol') continue;
    seen.add(id);
    const expansion = isStr(e['expansion']) ? e['expansion'] : null;
    const qid = isStr(e['wikidata']) && /^Q[0-9]{1,12}$/.test(e['wikidata']) ? e['wikidata'] : undefined;
    const keys = cardKeys({
      kind,
      term,
      aliases: list(e['aliases']).filter(isStr),
      ...(expansion ? { expansion } : {}),
      ...(qid ? { wikidata: qid } : {}),
    });
    if (!keys.length) continue;
    out.push({
      card_id: id,
      sense: senseOf(kind, term, expansion, field, isStr(e['category']) ? e['category'] : undefined, qid),
      kind,
      term: term.trim(),
      expansion,
      field,
      lang,
      keys,
      card: e,
      i18n: words.get(id) ?? {},
      onto: placeOf(obj(p['ontology']), id),
      hash: cardHash(e),
      from: sharedOf(e)?.id ?? null,
    });
  }
  return out;
}

/** a lookup's request → its keys, each with every item it came from (two spellings of one word both get their matches) */
export function lookupKeys(items: readonly unknown[]): { keys: string[]; of: Record<string, LookupItem[]>; items: LookupItem[] } {
  const of: Record<string, LookupItem[]> = {};
  const all: LookupItem[] = [];
  for (const raw of items.slice(0, SHARE.maxTerms)) {
    const o = isStr(raw) ? { term: raw } : obj(raw);
    if (!isStr(o['term'])) continue;
    const it: LookupItem = {
      term: o['term'].trim(),
      ...(o['kind'] === 'term' || o['kind'] === 'acronym' || o['kind'] === 'symbol' ? { kind: o['kind'] } : {}),
      ...(isStr(o['expansion']) ? { expansion: o['expansion'].trim() } : {}),
      ...(isStr(o['qid']) && /^Q[0-9]{1,12}$/.test(o['qid'].trim()) ? { qid: o['qid'].trim() } : {}),
    };
    all.push(it);
    // the word folded, and exactly as written (mRNA, m/s are indexed exactly), and an acronym's expansion
    const ks = new Set([
      ...(it.qid ? ['q:' + it.qid] : []),
      ...wordKeys(it.term),
      ...wordKeys(it.term, true),
      ...(it.expansion ? wordKeys(it.expansion, false) : []),
    ]);
    for (const k of ks) (of[k] ??= []).push(it);
  }
  return { keys: Object.keys(of), of, items: all };
}

/** how an entry fits what a pack asked: same (the same meaning: the Wikidata item, else an acronym's or symbol's expansion, else a
    term's field) or other */
export function fitOf(
  entry: { kind: string; expansion: string | null; field: string; sense?: string },
  item: LookupItem,
  field: string,
): 'same' | 'other' {
  if (item.qid && entry.sense === `q:${item.qid}`) return 'same';
  if (entry.kind === 'acronym' || entry.kind === 'symbol')
    return item.expansion && entry.expansion && foldWord(item.expansion) === foldWord(entry.expansion) ? 'same' : 'other';
  return foldWord(entry.field) === foldWord(field) ? 'same' : 'other';
}
