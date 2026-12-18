/* Glossary cards shared across packs (docs/GLOSSARY.md "Shared cards across packs").
   Every pack the connector saves puts each of its cards into the account's index of cards (cloud/supabase.sql §21,
   noema_glossary_cards): one row per pack × card, with the words it is found by (`keys`), the card itself, its words in each
   translation (`i18n`) and its place in the pack's map (`onto`). A new pack looks its terms up there first: a card that
   another pack of the learner already has is COPIED into the new pack with a link to where it came from
   (`shared: {pack, card, hash}`), so each pack stays whole on its own (it opens, imports and exports alone) and the link says
   which cards are one idea across packs (the app keeps one memory for them).
   The keys are the same whichever side computes them (the connector when it saves, the sandbox when it looks up):
     x:<word>   exact, case kept — an acronym, a symbol, any word of one or two characters (ORC ≠ orc, K ≠ k)
     w:<word>   folded — no accents, lower case, spaces and dashes as one space, the trailing plural s dropped as a second key */
import { ACRONYM_RE, TREE_RELS, type GlossaryEntry, type Ontology } from './glossary_model.ts';
import { fold } from './termmatch.ts';
import { isObj, isStr, lang0, list, obj, type Obj } from './util.ts';

/** a copied card's link to the card it was copied from */
export interface SharedRef {
  readonly pack: string;
  readonly card: string;
  /** the source card's cardHash when it was copied: a different hash now means one of the two changed since */
  readonly hash: string;
}
/** where a card sits in its pack's map: the classes above it and its other links, with the labels the map gives them */
export interface CardPlace {
  readonly up: readonly { readonly rel: string; readonly to: string; readonly label?: string; readonly def?: string }[];
  readonly links: readonly { readonly rel: string; readonly to: string; readonly out: boolean }[];
}
/** one row of the index (noema_glossary_cards without the owner and the stamp) */
export interface ShareRow {
  readonly card_id: string;
  readonly lang: string;
  readonly keys: string[];
  readonly card: Obj;
  readonly i18n: Record<string, Obj>;
  readonly onto: CardPlace;
  readonly hash: string;
  readonly from_pack: string | null;
  readonly from_card: string | null;
}

export const SHARE = { maxKeys: 64, maxKey: 200, maxTerms: 600 } as const;

const exactWord = (w: string): boolean => w.length <= 2 || ACRONYM_RE.test(w);
const foldWord = (w: string): string =>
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
export function cardKeys(e: Pick<GlossaryEntry, 'kind' | 'term' | 'aliases' | 'expansion'>): string[] {
  const out = new Set<string>();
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
  const s = obj(obj(card)['shared']);
  return isStr(s['pack']) && isStr(s['card']) && isStr(s['hash']) ? { pack: s['pack'], card: s['card'], hash: s['hash'] } : null;
}

/** the rows of a pack's cards for the index: every own card of the glossary (the app's derived cards are not indexed), with its
    words in each translation the pack carries ({locale: {glossary: {entries}}} or {locale: {entries}}) */
export function shareRows(pack: unknown): ShareRow[] {
  const p = obj(pack);
  const g = obj(p['glossary']);
  const lang = lang0(obj(p['subject'])['language']) || 'en';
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
    if (!isStr(id) || !isStr(term) || !term.trim() || seen.has(id) || e['derived'] === true) continue;
    if (kind !== 'term' && kind !== 'acronym' && kind !== 'symbol') continue;
    seen.add(id);
    const keys = cardKeys({
      kind,
      term,
      aliases: list(e['aliases']).filter(isStr),
      ...(isStr(e['expansion']) ? { expansion: e['expansion'] } : {}),
    });
    if (!keys.length) continue;
    const sh = sharedOf(e);
    out.push({
      card_id: id,
      lang,
      keys,
      card: e,
      i18n: words.get(id) ?? {},
      onto: placeOf(obj(p['ontology']), id),
      hash: cardHash(e),
      from_pack: sh?.pack ?? null,
      from_card: sh?.card ?? null,
    });
  }
  return out;
}

/** the keys to look a list of terms up by, each with the term it came from (a lookup's request) */
export function lookupKeys(terms: readonly unknown[]): { keys: string[]; of: Record<string, string> } {
  const of: Record<string, string> = {};
  for (const t of terms.slice(0, SHARE.maxTerms)) if (isStr(t)) for (const k of wordKeys(t)) of[k] ??= t.trim();
  return { keys: Object.keys(of), of };
}
