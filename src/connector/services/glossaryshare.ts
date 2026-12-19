/* 📇 The app's glossary on the connector's side (docs/GLOSSARY.md "The app's glossary", cloud/supabase.sql §21):
     contributePack  every card of a saved pack (or of a saved translation) goes into the app's glossary: each card's Wikidata
                     item is checked against Wikidata first (a mismatch is not stored: the card goes in by its word, as a
                     provisional entry, and the answer says which item names what)
     lookup          what the app's glossary has for a new pack's terms: an item's entry when the agent sent its Wikidata item,
                     else every meaning of the word, compactly (the agent picks); every entry whole in a file the sandbox
                     downloads (glossary_shared.py copies the chosen ones into the pack, each linked: shared {id, hash})
     backfill        contributes the packs saved before §21 (or while it was missing), a few at a time, with a cursor
   The glossary is a convenience, never a gate: a database without §21 still saves packs, and every function says what it skipped. */
import type { Pack } from '../engine/api.ts';
import type { ToolContext } from '../tool.ts';
import { message } from '../util.ts';
import { notInstalled } from './rag.ts';
import { trNamed, trPath } from './packfiles.ts';
import type { GlossaryContributed, GlossaryEntryRow } from './rows.ts';
import { checkQids } from './wikidata.ts';
import { VAULT_LOCALES } from './admin.ts';

export const NOT_INSTALLED =
  "the app's glossary is not installed on this database yet (cloud/supabase.sql §21: run the script again — it is safe to re-run)";
/** the lookup files kept per learner (older ones are removed) */
export const KEEP_LOOKUPS = 10;
const LOOKUP_DIR = (uid: string): string => `${uid}/glossary/`;
/** a file of its own for every lookup: two lookups at once never overwrite each other's */
export const lookupPath = (uid: string, now = Date.now(), rand = Math.random()): string =>
  `${LOOKUP_DIR(uid)}lookup-${String(now)}-${rand.toString(36).slice(2, 8) || '0'}.json`;
const packPath = (uid: string, sid: string): string => `${uid}/packs/${sid}.json`;
/** the objects a storage listing returns at most */
const LIST_PAGE = 1000;
const FIELD_ID = /^(Q[0-9]{1,12}|b_[a-z]{2}|u_[0-9a-f]{12})$/;

/** the pack with each translation's glossary words beside it (the translation files of the account) */
async function withGlossaryWords(ctx: ToolContext, sid: string, p: Pack): Promise<Record<string, unknown>> {
  const translations: Record<string, unknown> = {};
  for (const loc of trNamed(p)) {
    const f = await ctx.storage.json<{ glossary?: unknown }>(trPath(ctx.uid, sid, loc)).catch(() => null);
    if (f?.glossary) translations[loc] = { glossary: f.glossary };
  }
  for (const [loc, t] of Object.entries(p.translations ?? {})) if (!(loc in translations) && 'glossary' in t) translations[loc] = t;
  return { ...(p as unknown as Record<string, unknown>), translations };
}

/** the pack's field, an id of the vault's field graph: `given` (an argument), the subject's `field`, else the one accepted field
    whose name (any language) or alias is the name of the pack's field (its ontology's root) → {id, how} ('' when none) */
export async function fieldOfPack(ctx: ToolContext, p: unknown, given = ''): Promise<{ id: string; how: string }> {
  if (FIELD_ID.test(given)) return { id: given, how: 'given' };
  const own = ctx.engine.content.fieldIdOf(p);
  if (own) return { id: own, how: 'subject.field' };
  const name = ctx.engine.content.fieldNameOf(p);
  const w = name
    .replace(/[*,()"\\]/g, ' ')
    .trim()
    .slice(0, 60);
  if (w.length < 2) return { id: '', how: '' };
  // the accepted fields named so in any locale or by an alias, case aside (§21); a database from before it: the names by locale
  type FieldRow = { id: string; names: Record<string, string>; aliases?: string[] };
  const rows = await ctx.sb
    .request<FieldRow[] | null>('/rest/v1/rpc/noema_glossary_field_named', { method: 'POST', body: { p_name: w } })
    .catch(async (e: unknown) => {
      if (!notInstalled(e)) return null;
      const or = VAULT_LOCALES.map(l => `names->>${l}.ilike.${w}`).join(',');
      return ctx.sb
        .request<FieldRow[] | null>(
          `/rest/v1/noema_vault_fields?select=id,names,aliases&status=eq.accepted&or=(${encodeURIComponent(or)})&limit=10`,
        )
        .catch(() => null);
    });
  const f = ctx.engine.content.foldWord;
  const want = f(name);
  const hits = (rows ?? []).filter(r => [...Object.values(r.names), ...(r.aliases ?? [])].some(n => f(n) === want));
  return hits.length === 1 && hits[0] ? { id: hits[0].id, how: `the field named “${name}”` } : { id: '', how: '' };
}

const words = (card: Record<string, unknown>): string[] =>
  [card['term'], ...(Array.isArray(card['aliases']) ? (card['aliases'] as unknown[]) : []), card['expansion']].filter(
    (w): w is string => typeof w === 'string' && w.trim() !== '',
  );

/** a pack's cards into the app's glossary → a line for the answer ('' when the pack has no cards) */
export async function contributePack(ctx: ToolContext, sid: string, p: Pack): Promise<string> {
  try {
    const field = await fieldOfPack(ctx, p);
    const all = ctx.engine.content.shareRows(await withGlossaryWords(ctx, sid, p), field.id || undefined);
    // a pack without cards still reconciles its uses (the ones of the cards it dropped go)
    if (!all.length) {
      await ctx.glossary.contribute(sid, []);
      return '';
    }
    // the Wikidata items, checked: a card whose item is not one of its words goes in by its word only
    const withQ = all.filter(r => r.qid).map(r => ({ qid: r.qid as string, words: words(r.card) }));
    const checked = await checkQids(ctx.env.fetch, withQ, ctx.engine.content.foldWord);
    const refused: string[] = [];
    let unchecked = 0;
    // an item that was refused (or could not be checked) leaves the contributed card too, and its hash is that card's (the
    // saved pack is not changed)
    const byWord = (r: (typeof all)[number]): typeof r => {
      const card = Object.fromEntries(Object.entries(r.card).filter(([k]) => k !== 'wikidata'));
      return {
        ...r,
        qid: null,
        keys: r.keys.filter(k => !k.startsWith('q:')),
        card,
        // and from its words in every language (a translation's copy of the item goes too)
        i18n: Object.fromEntries(
          Object.entries({ ...r.i18n, [r.lang]: card }).map(([l, w]) => [
            l,
            Object.fromEntries(Object.entries(w).filter(([k]) => k !== 'wikidata')),
          ]),
        ),
        hash: ctx.engine.content.cardHash(card),
      };
    };
    const rows = all.map(r => {
      if (!r.qid) return r;
      if (!checked) {
        unchecked++;
        return byWord(r);
      }
      const c = checked.get(r.qid + '\u0000' + words(r.card).join('\u0000')) ?? checked.get(r.qid);
      if (c?.ok) return r;
      refused.push(
        `${r.card_id} (${r.term}): ${r.qid} is ${c?.labels.length ? '“' + c.labels.slice(0, 3).join('” / “') + '”' : 'no item of Wikidata'}`,
      );
      return byWord(r);
    });
    // without a field, a card without an item has no meaning to be stored under: it is left out (and said)
    const send = rows.filter(r => r.qid || r.field);
    const nofield = rows.length - send.length;
    const got: GlossaryContributed[] = await ctx.glossary.contribute(sid, send);
    const n = (s: string): number => got.filter(g => g.status === s).length;
    const bad = got.filter(g => g.status.startsWith('invalid'));
    const parts = [
      `${String(n('new'))} new`,
      `${String(n('known'))} known`,
      ...(n('linked') ? [`${String(n('linked'))} linked to their Wikidata item`] : []),
      ...(n('refreshed') ? [`${String(n('refreshed'))} refreshed`] : []),
    ];
    return (
      `\n📇 ${String(got.length - bad.length)} card(s) into the app's glossary: ${parts.join(', ')}` +
      (bad.length
        ? `; ${String(bad.length)} invalid: ${bad
            .slice(0, 5)
            .map(b => `${b.card_id} (${b.status.replace(/^invalid: /, '')})`)
            .join('; ')}${bad.length > 5 ? '…' : ''}`
        : '') +
      '.' +
      (refused.length
        ? `\n   Wikidata items that do not name the card (stored by the word only — fix the card's wikidata or drop it): ${refused.slice(0, 8).join('; ')}${refused.length > 8 ? '…' : ''}`
        : '') +
      (unchecked ? `\n   Wikidata could not be reached: ${String(unchecked)} card(s) stored by their word only (save again later).` : '') +
      (nofield
        ? `\n   ${String(nofield)} card(s) without a Wikidata item left out: the pack names no field — set subject.json "field" to an id of the vault's fields (noema_vault_fields_find) and save again.`
        : '')
    );
  } catch (e) {
    return notInstalled(e)
      ? `\n📇 Not in the app's glossary: ${NOT_INSTALLED}.`
      : `\n📇 The cards did not go into the app's glossary (${message(e).slice(0, 160)}); the pack is saved.`;
  }
}

/** one entry as a lookup's answer shows it (the whole entry is in the file) */
export interface Meaning {
  id: string;
  term: string;
  kind: string;
  expansion: string | null;
  short: string;
  field: string;
  qid: string | null;
  uses: number;
}
export interface LookupAnswer {
  term: string;
  qid: string | null;
  /** the entry of the Wikidata item the agent sent: THE match */
  match: string | null;
  /** the one meaning in the pack's field (or of the expansion sent), when there is exactly one */
  likely: string | null;
  meanings: string[];
}

const short = (c: Record<string, unknown>): string => {
  const s = typeof c['short'] === 'string' ? c['short'].trim() : '';
  return s.length > 110 ? s.slice(0, 109) + '…' : s;
};

/** what the app's glossary has for these items (in the pack's field) → per item its match or its meanings, every entry found */
export async function lookup(
  ctx: ToolContext,
  items: readonly unknown[],
  field: string,
): Promise<{ answers: LookupAnswer[]; meanings: Map<string, Meaning>; rows: GlossaryEntryRow[]; truncated: boolean }> {
  const look = ctx.engine.content.lookupKeys(items);
  const found = look.keys.length ? await ctx.glossary.find(look.keys) : { rows: [], truncated: false };
  const matched = ctx.engine.content.matchItems(found.rows, look, field);
  const meanings = new Map(
    found.rows.map(
      r =>
        [
          r.id,
          {
            id: r.id,
            term: r.term,
            kind: r.kind,
            expansion: r.expansion,
            short: short(r.card),
            field: r.field,
            qid: r.qid ?? null,
            uses: r.uses,
          },
        ] as const,
    ),
  );
  const answers = matched.map(m => ({
    term: m.item.term,
    qid: m.item.qid ?? null,
    match: m.match,
    // a cut result cannot show that one meaning is the only one in the field
    likely: found.truncated ? null : m.likely,
    meanings: m.meanings,
  }));
  return { answers, meanings, rows: found.rows, truncated: found.truncated };
}

/** the lookup files of a learner beyond the last `keep` go (best effort) */
export async function pruneLookups(ctx: ToolContext, keep = KEEP_LOOKUPS): Promise<void> {
  const dir = LOOKUP_DIR(ctx.uid);
  const files = (await ctx.storage.list(dir, 1000, 'lookup-').catch(() => []))
    .map(f => f.name)
    .filter(n => /^lookup-\d+-[0-9a-z]+\.json$/.test(n))
    .sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]));
  const old = files.slice(keep).map(n => dir + n);
  if (old.length) await ctx.storage.remove(old).catch(() => undefined);
}

/** the saved packs after `cursor` (in the order of their ids) into the app's glossary, within a time budget → what was done
    and the cursor to go on from ('' when every pack is in) */
export async function backfill(
  ctx: ToolContext,
  cursor = '',
  budgetMs = 20_000,
): Promise<{ done: string[]; next: string; notes: string[] }> {
  const t0 = Date.now();
  const done: string[] = [],
    notes: string[] = [];
  const after = cursor ? cursor + '.json' : '';
  let last = '',
    first = true;
  // the saved packs page by page, in the listing's order (by name), from the cursor on: the listing goes on to its real end,
  // and the call stops only by its time budget (then `next` says where to go on)
  for (let off = 0; ; off += LIST_PAGE) {
    const page = await ctx.storage.list(`${ctx.uid}/packs/`, LIST_PAGE, '', off);
    const names = page.map(f => f.name).filter(n => /^[^/]+\.json$/.test(n) && !/\.tr\.[^.]+\.json$/.test(n) && n > after);
    for (const n of names) {
      if (!first && Date.now() - t0 >= budgetMs) return { done, next: last, notes };
      first = false;
      const sid = n.slice(0, -5);
      last = sid;
      const p = await ctx.storage.json<Pack>(packPath(ctx.uid, sid)).catch(() => null);
      if (!p?.subject) {
        notes.push(`${sid}: not a pack file`);
        continue;
      }
      const line = await contributePack(ctx, sid, p);
      if (/Not in the app's glossary|did not go into/.test(line)) {
        notes.push(`${sid}:${line.replace(/^\n📇/, '')}`);
        if (/Not in the app's glossary/.test(line)) return { done, next: '', notes };
      } else done.push(sid);
    }
    if (page.length < LIST_PAGE) return { done, next: '', notes };
  }
}
