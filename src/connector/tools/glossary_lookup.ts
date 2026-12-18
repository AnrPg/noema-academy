/* noema_glossary_lookup — the glossary cards the learner's other packs already have (docs/GLOSSARY.md "Shared cards across
   packs", cloud/supabase.sql §21): look a new pack's terms up before writing their cards, and copy the ones that fit (with
   glossary_shared.py: each copy keeps a link `shared`, so the app keeps one memory per idea across packs). */
import { argFlag, argStr, fail, text, type Tool } from '../tool.ts';
import { backfill, lookup, lookupPath, NOT_INSTALLED } from '../services/glossaryshare.ts';
import { notInstalled } from '../services/rag.ts';
import { message } from '../util.ts';

const MAX_TERMS = 600;

export const tool: Tool = {
  definition: {
    name: 'noema_glossary_lookup',
    description:
      'The glossary cards the learner’s OTHER packs already have, for the terms of a new pack (docs/GLOSSARY.md "Shared cards across packs"). Call it in the pipeline step "glossary", BEFORE writing any card: terms = every term, acronym and symbol of the term list (glossary.json after the step "ontology", with their aliases and expansions), subject_id = the pack being built. It answers which terms another pack already has a card for (that pack, its card, a summary) and a curl that downloads every match whole (the card, its words in each translation, its place in that pack’s map) to work/<id>/glossary.lookup.json; then python3 scripts/glossary_shared.py work/<id> --write copies each card that names the same idea into the pack, linked (shared: {pack, card, hash}), with its translations. Copy a card only when it is the same idea in the same sense; adapt its words where this pack needs, keep the link. Every pack the connector saves is indexed by itself; action "backfill" indexes the packs saved before the index existed (run it once if a lookup finds nothing although older packs have these terms).',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['lookup', 'backfill'], description: 'lookup (default) or backfill' },
        terms: {
          type: 'array',
          items: { type: 'string' },
          description: `lookup: every term, acronym, symbol, alias and expansion of the new pack's term list (≤ ${String(MAX_TERMS)})`,
        },
        subject_id: { type: 'string', description: 'lookup: the pack being built (its own cards are left out)' },
        all: { type: 'boolean', description: 'backfill: index every saved pack again, not only those the index lacks' },
      },
    },
  },
  async handler(args, ctx) {
    const action = argStr(args, 'action') || 'lookup';
    try {
      if (action === 'backfill') {
        const r = await backfill(ctx, argFlag(args, 'all'));
        return text(
          `📇 Indexed ${String(r.done.length)} pack(s)${r.done.length ? ': ' + r.done.join(', ') : ''}.` +
            (r.left.length
              ? `\n${String(r.left.length)} more to go (${r.left.slice(0, 10).join(', ')}${r.left.length > 10 ? '…' : ''}) — call backfill again.`
              : '\nEvery saved pack is in the index.') +
            (r.notes.length ? `\nSkipped:\n- ${r.notes.slice(0, 20).join('\n- ')}` : ''),
        );
      }
      if (action !== 'lookup') return fail(`action is lookup or backfill`);
      const terms = (Array.isArray(args['terms']) ? args['terms'] : []).filter(
        (t): t is string => typeof t === 'string' && t.trim() !== '',
      );
      if (!terms.length) return fail('terms: every term, acronym and symbol of the new pack’s term list (with aliases and expansions)');
      if (terms.length > MAX_TERMS) return fail(`terms: at most ${String(MAX_TERMS)} — look them up in batches`);
      const sid = argStr(args, 'subject_id');
      const r = await lookup(ctx, terms, sid);
      if (!r.matches.length)
        return text(
          `📇 None of the ${String(terms.length)} term(s) has a card in the learner’s other packs: write every card (pipeline step "glossary"). If older packs use these terms, run action "backfill" once, then look up again.`,
        );
      const path = lookupPath(ctx.uid);
      await ctx.storage.writeJson(
        path,
        JSON.stringify({
          format: 'noema-glossary-lookup',
          subject: sid,
          at: new Date().toISOString(),
          terms,
          matches: r.matches,
          cards: r.rows,
        }),
        { noCache: true },
      );
      const url = await ctx.storage.downloadUrl(path, 7200);
      const byTerm = new Map<string, typeof r.matches>();
      for (const m of r.matches) byTerm.set(m.term, [...(byTerm.get(m.term) ?? []), m]);
      const lines = [...byTerm].slice(0, 80).map(
        ([t, ms]) =>
          `- ${t}: ` +
          ms
            .slice(0, 4)
            .map(m => `${m.pack}/${m.card} “${m.cardTerm}” (${m.kind}) — ${m.short.slice(0, 110)}${m.short.length > 110 ? '…' : ''}`)
            .join(' · ') +
          (ms.length > 4 ? ` · +${String(ms.length - 4)} more` : ''),
      );
      return text(
        `📇 ${String(byTerm.size)} of ${String(new Set(terms).size)} term(s) already have a card in another pack of the learner:\n${lines.join('\n')}${byTerm.size > 80 ? '\n…' : ''}\n\n` +
          `Download every match whole (valid 2 h), then copy the cards that name the SAME idea:\n\n` +
          `curl -sS -o work/${sid || '<id>'}/glossary.lookup.json "${url}"\n` +
          `python3 scripts/glossary_shared.py work/${sid || '<id>'}            # what it would copy, term by term\n` +
          `python3 scripts/glossary_shared.py work/${sid || '<id>'} --write    # copy them, linked (shared), with their translations\n\n` +
          `A term with cards in more than one pack: --pick <term>=<pack>/<card>. A card in another sense than this pack’s: --skip <term> and write this pack's own. ` +
          `Write the cards of the ${String(r.missing.length)} other term(s) as usual.`,
      );
    } catch (e) {
      return fail(
        notInstalled(e) ? `📇 ${NOT_INSTALLED}. Write every card as usual meanwhile.` : `📇 The lookup failed: ${message(e).slice(0, 200)}`,
      );
    }
  },
};
