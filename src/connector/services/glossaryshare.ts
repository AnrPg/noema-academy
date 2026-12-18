/* 📇 Glossary cards shared across packs (docs/GLOSSARY.md "Shared cards across packs", cloud/supabase.sql §21).
     indexPack   a saved pack's cards into the index (the saga step "glossary" of every upload): its own words, each
                 translation's words for them and their place in the pack's map; rows of cards it no longer has go
     lookup      the cards of the learner's OTHER packs that a list of terms finds, written to one file the sandbox downloads
                 (glossary_shared.py then copies the chosen ones into the new pack, each with its link `shared`)
     backfill    indexes every saved pack the index does not have yet (packs saved before §21, or while it was missing)
   The index is a convenience, never a gate: a database without §21 still saves packs, and every function says what it skipped. */
import type { Pack } from '../engine/api.ts';
import type { ToolContext } from '../tool.ts';
import { message } from '../util.ts';
import { notInstalled } from './rag.ts';
import { trNamed, trPath } from './packfiles.ts';
import type { GlossaryCardPut, GlossaryCardRow } from './rows.ts';

export const NOT_INSTALLED =
  'the index of shared glossary cards is not installed on this database yet (cloud/supabase.sql §21: run the script again — it is safe to re-run)';
export const lookupPath = (uid: string): string => `${uid}/glossary/lookup.json`;
const packPath = (uid: string, sid: string): string => `${uid}/packs/${sid}.json`;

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

/** a saved pack's cards into the index → a line for the upload's answer ('' when the pack has no cards) */
export async function indexPack(ctx: ToolContext, sid: string, p: Pack): Promise<string> {
  try {
    const rows = ctx.engine.content.shareRows(await withGlossaryWords(ctx, sid, p)) as GlossaryCardPut[];
    const n = await ctx.glossaryCards.replace(sid, rows);
    const copied = rows.filter(r => r.from_pack).length;
    return n
      ? `\n📇 ${String(n)} glossary card(s) indexed for the learner's other packs${copied ? ` (${String(copied)} copied from other packs, linked)` : ''}.`
      : '';
  } catch (e) {
    return notInstalled(e)
      ? `\n📇 Not indexed: ${NOT_INSTALLED}.`
      : `\n📇 The glossary cards were not indexed (${message(e).slice(0, 160)}); the pack is saved.`;
  }
}

export interface LookupMatch {
  term: string;
  pack: string;
  card: string;
  kind: string;
  cardTerm: string;
  short: string;
  hash: string;
  updated: string;
  copiedFrom: string | null;
}

/** the cards of the learner's other packs for these terms: every match, and the file the sandbox downloads */
export async function lookup(
  ctx: ToolContext,
  terms: readonly string[],
  except: string,
): Promise<{ matches: LookupMatch[]; rows: GlossaryCardRow[]; missing: string[] }> {
  const { keys, of } = ctx.engine.content.lookupKeys(terms);
  const rows = keys.length ? await ctx.glossaryCards.find(keys, except || undefined) : [];
  const matches: LookupMatch[] = [];
  const found = new Set<string>();
  for (const r of rows)
    for (const k of r.keys) {
      const term = of[k];
      if (term === undefined) continue;
      found.add(term);
      if (matches.some(m => m.term === term && m.pack === r.pack_id && m.card === r.card_id)) continue;
      const c = r.card;
      matches.push({
        term,
        pack: r.pack_id,
        card: r.card_id,
        kind: typeof c['kind'] === 'string' ? c['kind'] : 'term',
        cardTerm: typeof c['term'] === 'string' ? c['term'] : r.card_id,
        short: typeof c['short'] === 'string' ? c['short'] : '',
        hash: r.hash,
        updated: r.updated_at,
        copiedFrom: r.from_pack ? `${r.from_pack}/${r.from_card ?? ''}` : null,
      });
    }
  const missing = [...new Set(terms.map(t => t.trim()).filter(Boolean))].filter(t => !found.has(t));
  return { matches, rows, missing };
}

/** index every saved pack the index lacks (or all of them, with all) → [indexed, skipped, notes] */
export async function backfill(
  ctx: ToolContext,
  all: boolean,
  budgetMs = 20_000,
): Promise<{ done: string[]; left: string[]; notes: string[] }> {
  const t0 = Date.now();
  const have = await ctx.glossaryCards.packs();
  const files = await ctx.storage.list(`${ctx.uid}/packs/`, 1000);
  const ids = files.map(f => f.name).flatMap(n => (/^[^/]+\.json$/.test(n) && !/\.tr\.[^.]+\.json$/.test(n) ? [n.slice(0, -5)] : []));
  const todo = ids.filter(id => all || !(id in have));
  const done: string[] = [],
    notes: string[] = [];
  let i = 0;
  for (; i < todo.length && Date.now() - t0 < budgetMs; i++) {
    const sid = todo[i] as string;
    const p = await ctx.storage.json<Pack>(packPath(ctx.uid, sid)).catch(() => null);
    if (!p?.subject) {
      notes.push(`${sid}: not a pack file`);
      continue;
    }
    const line = await indexPack(ctx, sid, p);
    if (/Not indexed|were not indexed/.test(line)) notes.push(`${sid}:${line.replace(/^\n📇/, '')}`);
    else done.push(sid);
  }
  return { done, left: todo.slice(i), notes };
}
