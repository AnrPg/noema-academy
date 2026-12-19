/* The app's own glossary (docs/GLOSSARY.md "The app's glossary"): one internal glossary for the whole app, grown by every
   pack anyone saves (cloud/supabase.sql §21, noema_glossary; never shown in the app as such). Every card a pack brings goes
   into it first; a new pack looks its terms up there before writing a card and takes the card that already exists — COPIED
   into the pack with a link (`shared: {id, hash}`), so each pack stays whole on its own (it opens, imports and exports alone)
   and the link says which cards are one idea across packs (the app keeps one memory for them).
   ONE ENTRY PER MEANING. A word can mean different things: an acronym above all (ORC = origin recognition complex in
   biology, ORC = Optimal Reactive Control elsewhere), a symbol (P = power, pressure, probability), a term across fields
   (cell in biology, in electrochemistry). The meaning is found in two tiers:
     1. its Wikidata item (`qid`, Q…) when the card names one: THE meaning, the same in every language and spelling, checked
        against Wikidata before it is stored (the connector); a lookup that sends it gets that entry back and reads nothing else
     2. otherwise its word: a lookup gets every meaning the word has, compactly, and the agent (the LLM) picks one or none
   An entry without a Wikidata item is PROVISIONAL, stored under its text sense; when a card later brings its item, the two
   become one (cloud/supabase.sql §21 keeps the old key and id as aliases, so every pack's link still works):
     acronym   a:<the acronym, exact case>|<its expansion, folded>          (the expansion IS the meaning)
     symbol    s:<the symbol, exact case>|<what it stands for, folded>|<the field id>
     term      t:<the term, folded>|<the field id>
   The field is an id of the vault's field graph (noema_vault_fields: Q…, b_…, u_…; docs/VAULT.md §1b), never free text: the
   subject's `field`, else the field whose name is the root of the pack's ontology (the connector resolves it).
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
  /** the text sense (a:/s:/t:), also when the card names its Wikidata item */
  readonly sense: string;
  /** the Wikidata item the card names (format checked here; the connector checks it against Wikidata) */
  readonly qid: string | null;
  readonly kind: 'term' | 'acronym' | 'symbol';
  readonly term: string;
  readonly expansion: string | null;
  /** the field id (noema_vault_fields), '' when the pack names none */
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
/** a Wikidata item */
export const QID_RE = /^Q[0-9]{1,12}$/;
/** an id of the vault's field graph (cloud/supabase.sql §13b noema_vault_fields.id) */
export const FIELD_ID_RE = /^(Q[0-9]{1,12}|b_[a-z]{2}|u_[0-9a-f]{12})$/;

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

/** the field a pack's cards belong to, as the subject names it: its `field` (an id of noema_vault_fields), or '' */
export function fieldIdOf(pack: unknown): string {
  const f = obj(obj(pack)['subject'])['field'];
  return isStr(f) && FIELD_ID_RE.test(f.trim()) ? f.trim() : '';
}

/** the NAME of a pack's field, to find its id when the subject names none: the label of its ontology's root (else the root's
    id, else the subject's title) */
export function fieldNameOf(pack: unknown): string {
  const p = obj(pack),
    o = obj(p['ontology']),
    root = o['root'];
  const n = list(o['nodes'])
    .filter(isObj)
    .find(x => x['id'] === root);
  const f = n && isStr(n['label']) ? n['label'] : isStr(root) ? root : obj(p['subject'])['title'];
  return isStr(f) ? f.trim().slice(0, 120) : '';
}

/** the text sense of an entry: an acronym by its expansion, a symbol by what it stands for and the field (an id), a term by
    the field (an id) */
export function senseOf(kind: string, term: string, expansion: string | null | undefined, field: string, category?: string): string {
  const f = field.trim();
  const x =
    kind === 'acronym'
      ? `a:${term.trim()}|${foldWord(expansion ?? '') || '?'}`
      : kind === 'symbol'
        ? `s:${term.trim()}|${foldWord(expansion ?? category ?? '') || '?'}|${f}`
        : `t:${foldWord(term)}|${f}`;
  return x.slice(0, SHARE.maxSense);
}

/** the entries of a pack's cards for the app's glossary: every own card of the glossary (the app's derived cards are not
    taken), with its words in each translation the pack carries ({locale: {glossary: {entries}}} or {locale: {entries}}).
    field: the pack's field id (noema_vault_fields), when the caller resolved it; else the subject's own `field` */
export function shareRows(pack: unknown, field?: string): ShareRow[] {
  const p = obj(pack);
  const g = obj(p['glossary']);
  const lang = lang0(obj(p['subject'])['language']) || 'en';
  const fid = field !== undefined && FIELD_ID_RE.test(field) ? field : fieldIdOf(p);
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
    const qid = isStr(e['wikidata']) && QID_RE.test(e['wikidata']) ? e['wikidata'] : undefined;
    const keys = cardKeys({
      kind,
      term,
      aliases: list(e['aliases']).filter(isStr),
      ...(expansion ? { expansion } : {}),
      ...(qid ? { wikidata: qid } : {}),
    });
    if (!keys.length) continue;
    // its words in every language the pack has: the card itself in the pack's own (another learner's entry of the same
    // meaning in another language takes them as a new locale), and each translation's words, which find it too
    const i18n: Record<string, Obj> = { ...(words.get(id) ?? {}), [lang]: e };
    const all = new Set(keys);
    for (const [loc, t] of Object.entries(i18n)) {
      if (loc === lang) continue;
      // a translated card needs only its id: its aliases and expansion count without a term of its own (the base term then)
      const tx = isStr(t['expansion']) ? t['expansion'] : null;
      const tt = isStr(t['term']) && t['term'].trim() ? t['term'] : term;
      for (const k of cardKeys({ kind, term: tt, aliases: list(t['aliases']).filter(isStr), ...(tx ? { expansion: tx } : {}) })) all.add(k);
    }
    out.push({
      card_id: id,
      sense: senseOf(kind, term, expansion, fid, isStr(e['category']) ? e['category'] : undefined),
      qid: qid ?? null,
      kind,
      term: term.trim(),
      expansion,
      field: fid,
      lang,
      keys: [...all].slice(0, SHARE.maxKeys),
      card: e,
      i18n,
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
      ...(isStr(o['qid']) && QID_RE.test(o['qid'].trim()) ? { qid: o['qid'].trim() } : {}),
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

/** an entry as a lookup reads it (noema_glossary_find) */
export interface FoundEntry {
  readonly id: string;
  readonly kind: string;
  readonly expansion: string | null;
  readonly field: string;
  readonly qid?: string | null;
  readonly keys: readonly string[];
}

/** how an entry fits what a pack asked: same (the same meaning: the Wikidata item, else an acronym's or symbol's expansion
    when the item gives one, else the field) or other */
export function fitOf(entry: Omit<FoundEntry, 'id' | 'keys'>, item: LookupItem, field: string): 'same' | 'other' {
  if (item.qid && entry.qid) return item.qid === entry.qid ? 'same' : 'other';
  if ((entry.kind === 'acronym' || entry.kind === 'symbol') && item.expansion)
    return entry.expansion && foldWord(item.expansion) === foldWord(entry.expansion) ? 'same' : 'other';
  return field !== '' && entry.field === field ? 'same' : 'other';
}

/** what a lookup answers for one item: `match` — the entry of its Wikidata item (ready to copy); else `meanings` — every entry
    its words find (most used first, as found), with `likely` the one meaning in the pack's field (or of its expansion) when
    there is exactly one */
export function matchItems(
  entries: readonly FoundEntry[],
  look: { readonly of: Record<string, LookupItem[]>; readonly items: readonly LookupItem[] },
  field: string,
): { item: LookupItem; match: string | null; meanings: string[]; likely: string | null }[] {
  const byItem = new Map<LookupItem, string[]>();
  for (const e of entries)
    for (const k of e.keys)
      for (const it of look.of[k] ?? []) {
        const l = byItem.get(it) ?? [];
        if (!l.includes(e.id)) l.push(e.id);
        byItem.set(it, l);
      }
  const of = new Map(entries.map(e => [e.id, e] as const));
  return look.items.map(item => {
    const plain: LookupItem = {
      term: item.term,
      ...(item.kind ? { kind: item.kind } : {}),
      ...(item.expansion ? { expansion: item.expansion } : {}),
    };
    const meanings = byItem.get(item) ?? [];
    const match = item.qid ? (meanings.find(id => of.get(id)?.qid === item.qid) ?? null) : null;
    const same = meanings.filter(id => {
      const e = of.get(id);
      return e !== undefined && fitOf(e, plain, field) === 'same';
    });
    return { item, match, meanings, likely: !match && same.length === 1 ? (same[0] ?? null) : null };
  });
}
