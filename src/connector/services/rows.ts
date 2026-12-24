/* The two indexes the app shows 👁 and 文A from, one row per entry (cloud/supabase.sql §17):
     noema_source_files  (subject_id, source_id) → the file's meta { name, type, size, sha256?, added, cloud, chunks?, ref?, via? }
     noema_bridges       (pack_id, pair)         → the bridge's summary { v, status, coverage, entries, source, … }
   Each entry is its own row, so saves running at the same time (several agents, several devices) never drop each other's entry;
   the server stamps updated_at strictly later on every change. Read by NoemaCloud (src/composition/cloud.ts) (rowSync) into the app's local caches. */
import type { Supabase } from './supabase.ts';

export interface SourceFileMeta {
  name: string;
  type: string;
  size: number;
  added: string;
  cloud: boolean;
  sha256?: string;
  chunks?: number;
  ref?: { subj: string; src: string };
  via?: string;
}
export interface BridgeSummary {
  v: string;
  status: unknown;
  coverage: number | null;
  everyday: number | null;
  chapters: number | null;
  of: unknown;
  previews: number;
  entries: number;
  at: number;
  via?: string;
  source?: string;
}
interface SourceFileRow {
  subject_id: string;
  source_id: string;
  meta: SourceFileMeta;
  updated_at: string;
}
interface BridgeRow {
  pack_id: string;
  pair: string;
  meta: BridgeSummary;
  updated_at: string;
}

const enc = encodeURIComponent;
const upsert = { Prefer: 'resolution=merge-duplicates,return=minimal' };

export class SourceFiles {
  private readonly sb: Supabase;
  private readonly uid: string;
  constructor(sb: Supabase, uid: string) {
    this.sb = sb;
    this.uid = uid;
  }
  /** The files of one subject: { sourceId: meta }. */
  async of(subject: string): Promise<Record<string, SourceFileMeta>> {
    const rows = await this.sb.request<SourceFileRow[] | null>(
      `/rest/v1/noema_source_files?select=source_id,meta&subject_id=eq.${enc(subject)}`,
    );
    return Object.fromEntries((rows ?? []).map(r => [r.source_id, r.meta]));
  }
  /** Add or replace entries of one subject (one request, every row on its own: the others stay). */
  async put(subject: string, entries: Record<string, SourceFileMeta>): Promise<void> {
    const body = Object.entries(entries).map(([source_id, meta]) => ({ user_id: this.uid, subject_id: subject, source_id, meta }));
    if (body.length)
      await this.sb.request('/rest/v1/noema_source_files?on_conflict=user_id,subject_id,source_id', {
        method: 'POST',
        body,
        headers: upsert,
      });
  }
}

export class Bridges {
  private readonly sb: Supabase;
  private readonly uid: string;
  constructor(sb: Supabase, uid: string) {
    this.sb = sb;
    this.uid = uid;
  }
  /** The account's bridges: { pack: { pair: summary } } (one pack or all). */
  async all(pack?: string): Promise<Record<string, Record<string, BridgeSummary>>> {
    const rows = await this.sb.request<BridgeRow[] | null>(
      `/rest/v1/noema_bridges?select=pack_id,pair,meta&order=pack_id,pair${pack ? '&pack_id=eq.' + enc(pack) : ''}`,
    );
    const out: Record<string, Record<string, BridgeSummary>> = {};
    for (const r of rows ?? []) (out[r.pack_id] ??= {})[r.pair] = r.meta;
    return out;
  }
  async put(pack: string, pair: string, meta: BridgeSummary): Promise<void> {
    await this.sb.request('/rest/v1/noema_bridges?on_conflict=user_id,pack_id,pair', {
      method: 'POST',
      body: [{ user_id: this.uid, pack_id: pack, pair, meta }],
      headers: upsert,
    });
  }
  async remove(pack: string, pair: string): Promise<void> {
    await this.sb.request(`/rest/v1/noema_bridges?pack_id=eq.${enc(pack)}&pair=eq.${enc(pair)}`, { method: 'DELETE' });
  }
}

/* 📇 The app's glossary (cloud/supabase.sql §21, docs/GLOSSARY.md "The app's glossary"): one glossary for the whole app, one
   entry per meaning, read and written only through its two functions. A database without it (§21 not run yet) still saves
   packs: the calls fail with "not installed", and the callers say so. */
export interface GlossaryEntryRow {
  id: string;
  sense: string;
  /** its Wikidata item (null: provisional, found by its word only) */
  qid: string | null;
  provisional: boolean;
  kind: 'term' | 'acronym' | 'symbol';
  term: string;
  expansion: string | null;
  field: string;
  lang: string;
  keys: string[];
  card: Record<string, unknown>;
  i18n: Record<string, Record<string, unknown>>;
  onto: { up?: unknown[]; links?: unknown[] };
  hash: string;
  uses: number;
  updated_at: string;
}
/** what a contribution did to one card: new, linked, refreshed, known, or invalid: <why> */
export interface GlossaryContributed {
  card_id: string;
  id: string | null;
  status: string;
}
/** PostgREST array literal: every element double-quoted, " and \ escaped */
export const pgArray = (xs: readonly string[]): string => '{' + xs.map(x => '"' + x.replace(/["\\]/g, m => '\\' + m) + '"').join(',') + '}';

export const GLOSSARY = { rowsPerCall: 400, keysPerCall: 200, entriesPerCall: 1000 } as const;

export class AppGlossary {
  private readonly sb: Supabase;
  constructor(sb: Supabase) {
    this.sb = sb;
  }
  /** a pack's cards into the app's glossary (in calls of 400; the pack's uses become exactly these cards) → each card's result */
  async contribute(pack: string, rows: readonly { card_id: string }[]): Promise<GlossaryContributed[]> {
    const keep = rows.map(r => r.card_id);
    const out: GlossaryContributed[] = [];
    for (let i = 0; i === 0 || i < rows.length; i += GLOSSARY.rowsPerCall) {
      const got = await this.sb.request<GlossaryContributed[] | null>('/rest/v1/rpc/noema_glossary_contribute', {
        method: 'POST',
        body: { p_pack: pack, p_rows: rows.slice(i, i + GLOSSARY.rowsPerCall), p_keep: keep },
      });
      out.push(...(got ?? []));
    }
    return out;
  }
  /** every entry these keys find (every key asked, in calls of 200; an entry once) → the entries, and whether a call was cut
      at its limit (then some entries of those keys were left out: the caller says so, never "missing") */
  async find(keys: readonly string[]): Promise<{ rows: GlossaryEntryRow[]; truncated: boolean }> {
    const seen = new Map<string, GlossaryEntryRow>();
    let truncated = false;
    for (let i = 0; i < keys.length; i += GLOSSARY.keysPerCall) {
      const got =
        (await this.sb.request<(Omit<GlossaryEntryRow, 'uses'> & { uses: number | string })[] | null>('/rest/v1/rpc/noema_glossary_find', {
          method: 'POST',
          body: { p_keys: keys.slice(i, i + GLOSSARY.keysPerCall), p_limit: GLOSSARY.entriesPerCall },
        })) ?? [];
      if (got.length >= GLOSSARY.entriesPerCall) truncated = true;
      for (const r of got) if (!seen.has(r.id)) seen.set(r.id, { ...r, uses: Number(r.uses) || 0 });
    }
    return { rows: [...seen.values()], truncated };
  }
}
