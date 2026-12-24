/* 📇 The Wikidata items of glossary cards, checked before a card goes into the app's glossary (docs/GLOSSARY.md "The app's
   glossary"): an item is THE meaning of an entry there, so a wrong one would hand a pack the card of another idea. A card's
   item stands when one of its labels or aliases, in any language, is one of the card's words (its term, an alias, its
   expansion), folded (no accents, case, dashes). Wikidata's public API (wbgetentities), 50 items a call; no key, no learner data. */
const API = 'https://www.wikidata.org/w/api.php';
const PER_CALL = 50;

export interface QidCheck {
  /** a label or alias of the item is one of the card's words */
  readonly ok: boolean;
  /** the item's labels (English first, at most 6), to tell the author what it names */
  readonly labels: readonly string[];
}

interface WbEntity {
  missing?: string;
  labels?: Record<string, { value?: string }>;
  aliases?: Record<string, { value?: string }[]>;
}

/** every item's names (labels and aliases, any language) — null when Wikidata cannot be reached */
export async function itemNames(
  fetchFn: typeof fetch,
  qids: readonly string[],
): Promise<Map<string, { names: string[]; labels: string[] }> | null> {
  const out = new Map<string, { names: string[]; labels: string[] }>();
  const ids = [...new Set(qids)].filter(q => /^Q[0-9]{1,12}$/.test(q));
  for (let i = 0; i < ids.length; i += PER_CALL) {
    const url = `${API}?action=wbgetentities&format=json&props=labels%7Caliases&ids=${ids.slice(i, i + PER_CALL).join('%7C')}`;
    let body: { entities?: Record<string, WbEntity> };
    try {
      const r = await fetchFn(url, { headers: { accept: 'application/json', 'user-agent': 'noema-academy-connector/1.0' } });
      if (!r.ok) return null;
      body = (await r.json()) as typeof body;
    } catch {
      return null;
    }
    for (const [q, e] of Object.entries(body.entities ?? {})) {
      if (e.missing !== undefined) continue;
      const labels = Object.entries(e.labels ?? {})
        .sort(([a], [b]) => (a === 'en' ? -1 : b === 'en' ? 1 : 0))
        .map(([, l]) => l.value ?? '')
        .filter(Boolean);
      const aliases = Object.values(e.aliases ?? {}).flatMap(l => l.map(a => a.value ?? '').filter(Boolean));
      out.set(q, { names: [...labels, ...aliases], labels: [...new Set(labels)].slice(0, 6) });
    }
  }
  return out;
}

/** each card's item against its words (`fold`: the glossary's folding) → qid → check; null when Wikidata cannot be reached */
export async function checkQids(
  fetchFn: typeof fetch,
  cards: readonly { readonly qid: string; readonly words: readonly string[] }[],
  fold: (w: string) => string,
): Promise<Map<string, QidCheck> | null> {
  if (!cards.length) return new Map();
  const names = await itemNames(
    fetchFn,
    cards.map(c => c.qid),
  );
  if (!names) return null;
  const out = new Map<string, QidCheck>();
  for (const c of cards) {
    const n = names.get(c.qid);
    const have = new Set((n?.names ?? []).map(fold).filter(Boolean));
    const ok = c.words.some(w => have.has(fold(w)));
    const prev = out.get(c.qid);
    // one item, several cards: each card is checked on its own (the key is the item and the card's words)
    out.set(c.qid + '\u0000' + c.words.join('\u0000'), { ok, labels: n?.labels ?? [] });
    if (!prev) out.set(c.qid, { ok, labels: n?.labels ?? [] });
  }
  return out;
}
