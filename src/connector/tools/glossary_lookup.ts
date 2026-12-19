/* noema_glossary_lookup — what the app's own glossary already has for a new pack's terms (docs/GLOSSARY.md "The app's glossary",
   cloud/supabase.sql §21): look the terms up before writing their cards, and copy the ones that fit (with glossary_shared.py:
   each copy keeps a link `shared`, so the app keeps one memory per idea across packs). Two tiers: a term sent with its Wikidata
   item gets that item's entry back, ready; any other term gets every meaning its word has, compactly, and the agent picks. */
import { argStr, fail, text, type Tool } from '../tool.ts';
import { backfill, fieldOfPack, lookup, lookupPath, NOT_INSTALLED, pruneLookups, type Meaning } from '../services/glossaryshare.ts';
import { notInstalled } from '../services/rag.ts';
import { message } from '../util.ts';

const MAX_TERMS = 600;
/** the answers the chat shows (the rest is in the file) */
const SHOWN = 120;

const meaningLine = (m: Meaning, names: Map<string, string>): string =>
  `${m.id.slice(0, 8)} ${m.expansion ? `“${m.expansion}” ` : ''}[${names.get(m.field) ?? (m.field || '—')}${m.qid ? ' ' + m.qid : ''}] ${m.short}${m.uses ? ` (uses ${String(m.uses)})` : ''}`;

export const tool: Tool = {
  afterIf: (args, answer) => argStr(args, 'action') !== 'backfill' && answer.includes('glossary.lookup.json'), // only a lookup that lists meanings
  after:
    "Read them in the context of this pack and choose: the same idea → keep it (likely) or --pick TERM=<entry id>; none fits → --skip TERM and write this pack's own card (it joins the glossary when the pack is saved).",
  definition: {
    name: 'noema_glossary_lookup',
    description:
      'What the app\'s own glossary already has for the terms of a new pack (docs/GLOSSARY.md "The app\'s glossary"; every card any pack brings goes into it). Call it in the pipeline step "glossary", BEFORE writing any card: items = every term, acronym and symbol of the term list (glossary.json after the step "ontology"), each {term, qid} with the Wikidata item (Q…) of the meaning when you know it — an item found is THE match, ready to copy, and you need read nothing else for it. A term without an item (or whose item is not in the glossary yet) gets EVERY meaning its word has, one line each: entry id (8 characters), expansion, [field], a short definition, uses; `likely` marks the one meaning in this pack\'s field. An acronym needs no expansion: its word finds every meaning (send its expansion as `expansion` to have the likely one marked by it). The answer gives a curl that downloads every entry whole to work/<id>/glossary.lookup.json; then python3 scripts/glossary_shared.py work/<id> --write copies the chosen ones, linked (shared: {id, hash}), in this pack\'s language. subject_id = the pack being built; its field (an id of the vault\'s fields: subject.json "field", find it with noema_vault_fields_find) marks the likely meanings. Action "backfill" puts the packs saved before the glossary existed into it (call it again with the cursor it gives until it says done).',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['lookup', 'backfill'], description: 'lookup (default) or backfill' },
        items: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              term: { type: 'string', description: 'the term, acronym or symbol as the pack writes it' },
              qid: { type: 'string', description: 'the Wikidata item of the meaning (Q…), when you know it' },
              kind: { type: 'string', enum: ['term', 'acronym', 'symbol'] },
              expansion: { type: 'string', description: "an acronym's expansion or what a symbol stands for (optional)" },
            },
            required: ['term'],
          },
          description: `lookup: every term, acronym and symbol of the new pack's term list (≤ ${String(MAX_TERMS)}), each {term, qid?}`,
        },
        subject_id: { type: 'string', description: 'lookup: the pack being built' },
        field: {
          type: 'string',
          description: "lookup: the pack's field, an id of the vault's fields (Q…, b_…, u_…), when its subject.json names none yet",
        },
        cursor: { type: 'string', description: 'backfill: where the last call stopped' },
      },
    },
  },
  async handler(args, ctx) {
    const action = argStr(args, 'action') || 'lookup';
    try {
      if (action === 'backfill') {
        const r = await backfill(ctx, argStr(args, 'cursor'));
        return text(
          `📇 ${String(r.done.length)} pack(s) into the app's glossary${r.done.length ? ': ' + r.done.join(', ') : ''}.` +
            (r.next ? `\nMore to go — call backfill again with cursor "${r.next}".` : '\nDone: every saved pack is in.') +
            (r.notes.length ? `\nSkipped:\n- ${r.notes.slice(0, 20).join('\n- ')}` : ''),
        );
      }
      if (action !== 'lookup') return fail(`action is lookup or backfill`);
      const items = (Array.isArray(args['items']) ? args['items'] : []).filter(
        t =>
          (typeof t === 'string' && t.trim() !== '') ||
          (typeof t === 'object' && t !== null && typeof (t as { term?: unknown }).term === 'string'),
      );
      if (!items.length) return fail('items: every term, acronym and symbol of the new pack’s term list, each {term, qid?}');
      if (items.length > MAX_TERMS) return fail(`items: at most ${String(MAX_TERMS)} — look them up in batches`);
      const sid = argStr(args, 'subject_id');
      const pack = sid ? await ctx.storage.json(`${ctx.uid}/packs/${sid}.json`).catch(() => null) : null;
      const field = await fieldOfPack(ctx, pack ?? {}, argStr(args, 'field'));
      const r = await lookup(ctx, items, field.id);
      const found = r.answers.filter(a => a.meanings.length);
      const fieldNote = field.id
        ? `Field: ${field.id} (${field.how}).`
        : 'No field known for this pack (subject_id unsaved and no field given): no meaning is marked likely — pass field (noema_vault_fields_find).';
      if (!found.length)
        return text(
          r.truncated
            ? `📇 The app's glossary has more entries for these words than one lookup reads: look them up in smaller batches.`
            : `📇 None of the ${String(r.answers.length)} term(s) is in the app's glossary yet: write every card (pipeline step "glossary"); they join it when the pack is saved.`,
        );
      // the names of the fields the meanings sit in (one call; their ids otherwise)
      const fids = [...new Set([...r.meanings.values()].map(m => m.field).filter(f => /^(Q\d+|b_[a-z]{2}|u_[0-9a-f]{12})$/.test(f)))];
      const names = new Map<string, string>();
      if (fids.length)
        for (const f of (await ctx.sb
          .request<{ id: string; en?: string }[] | null>(
            `/rest/v1/noema_vault_fields?select=id,en:names->>en&id=in.(${fids.slice(0, 200).join(',')})`,
          )
          .catch(() => null)) ?? [])
          if (f.en) names.set(f.id, f.en);
      const path = lookupPath(ctx.uid);
      await ctx.storage.writeJson(
        path,
        JSON.stringify({
          format: 'noema-glossary-lookup',
          v: 2,
          subject: sid,
          field: field.id,
          at: new Date().toISOString(),
          items: r.answers,
          entries: r.rows,
          truncated: r.truncated,
        }),
        { noCache: true },
      );
      await pruneLookups(ctx);
      const url = await ctx.storage.downloadUrl(path, 7200);
      const ready = found.filter(a => a.match);
      const open = found.filter(a => !a.match);
      const lines = [
        ...ready.map(a => `- ${a.term} = ${a.qid ?? ''} ✓ ${(a.match ?? '').slice(0, 8)} (ready)`),
        ...open.map(a => {
          const ms = a.meanings.map(id => r.meanings.get(id)).filter((m): m is Meaning => !!m);
          return (
            `- ${a.term}${a.likely ? ` — likely ${a.likely.slice(0, 8)}` : ''}:\n` +
            ms
              .slice(0, 6)
              .map(m => '    ' + meaningLine(m, names))
              .join('\n') +
            (ms.length > 6 ? `\n    +${String(ms.length - 6)} more (in the file)` : '')
          );
        }),
      ];
      const dir = `work/${sid || '<id>'}`;
      return text(
        `📇 ${String(found.length)} of ${String(r.answers.length)} term(s) are in the app's glossary (${String(ready.length)} by their Wikidata item). ${fieldNote}\n` +
          lines.slice(0, SHOWN).join('\n') +
          (lines.length > SHOWN ? `\n… ${String(lines.length - SHOWN)} more in the file` : '') +
          (r.truncated ? '\n⚠️ Some words have more entries than one lookup reads: look the rest up in smaller batches.' : '') +
          `\n\nChoose for each word: the same idea in this pack → keep the likely one or --pick "TERM=<entry id>"; none fits → --skip "TERM" (write this pack's own card). Then:\n\n` +
          `curl -sS -o ${dir}/glossary.lookup.json "${url}"\n` +
          `python3 scripts/glossary_shared.py ${dir}            # what it would copy, term by term\n` +
          `python3 scripts/glossary_shared.py ${dir} --write    # copy them, linked (shared), in this pack's language\n\n` +
          (r.truncated
            ? `The lookup was cut: a term without a line here may still be in the glossary — look the other ${String(r.answers.length - found.length)} term(s) up again in smaller batches before writing their cards.`
            : `Write the cards of the ${String(r.answers.length - found.length)} other term(s) as usual (with their Wikidata item, when you know it).`),
      );
    } catch (e) {
      return fail(
        notInstalled(e) ? `📇 ${NOT_INSTALLED}. Write every card as usual meanwhile.` : `📇 The lookup failed: ${message(e).slice(0, 200)}`,
      );
    }
  },
};
