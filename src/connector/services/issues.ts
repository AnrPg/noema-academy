/* The issues of a pack as an agent fixes them: grouped by chapter, each group naming the files to edit, so a refused pack is
   repaired in place (only those files, then make_pack.py and the upload again) and nothing that is right is made again. */
/** "ch03: [rule] msg", "ch03-e004 …", "translations el ch03 …" → { ch03: [ … ] } (the issues of the pack as a whole under "pack") */
export function byChapter(issues: readonly string[]): Map<string, string[]> {
  const m = new Map<string, string[]>();
  for (const x of issues) {
    const k = /^(?:\S*?translations?\S*\s+(?:[\w-]+\s+)?)?(ch\d+)\b/.exec(x) ?? /\b(ch\d+)(?:-[a-z]\d+)?\b/.exec(x.slice(0, 80));
    const key = k?.[1] ?? 'pack',
      text = x.startsWith(`${key}: `) ? x.slice(key.length + 2) : x;
    m.set(key, [...(m.get(key) ?? []), text]);
  }
  return m;
}

/** the ids of a chapter's parts in an issue: exercises, sections, blocks, learnables (ch03-e004, ch03-s02, ch03-l03…) */
const PART_ID = /\bch\d+-[a-z]+\d+\b/g;

/**
 * The same issue on many parts as one line, nothing dropped: issues that differ only in the parts' ids become the text once
 * with ◇ in place of the id and every id after it ("… — ◇ = ch03-e004, ch03-e009"); the same text again is counted (×N).
 * Every other issue stays as it is, in the order first seen.
 */
export function foldIssues(items: readonly string[]): string[] {
  const groups = new Map<string, { first: string; ids: string[]; n: number }>();
  for (const it of items) {
    const ids = it.match(PART_ID) ?? [];
    const key = ids.length ? it.replace(PART_ID, '◇') : it;
    const g = groups.get(key);
    if (g) {
      g.n++;
      g.ids.push(ids.join(' / '));
    } else groups.set(key, { first: it, ids: [ids.join(' / ')], n: 1 });
  }
  return [...groups].map(([key, g]) =>
    g.n === 1 ? g.first : g.ids[0] && new Set(g.ids).size > 1 ? `${key} — ◇ = ${g.ids.join(', ')}` : `${g.first} (×${String(g.n)})`,
  );
}

/**
 * The issues as an agent fixes them: per chapter, the files to edit, then EVERY issue (the same issue on many parts folded
 * into one line, foldIssues). `limit` only when the caller asks for fewer: an agent told to fix all needs to see all.
 */
export function issueReport(
  errors: readonly string[],
  warnings: readonly string[],
  opts: { warnings: boolean; limit?: number | undefined; more?: string },
): string {
  const out: string[] = [];
  const limit = opts.limit ?? Infinity;
  let n = 0;
  const list = (title: string, xs: readonly string[]): void => {
    for (const [ch, items] of byChapter(xs)) {
      out.push(
        `\n## ${title} — ${ch} (${items.length})${ch === 'pack' ? ' — subject.json / the pack as a whole' : ` — edit only ${ch}'s files: chapters/${ch}.json, map/${ch}.json (concepts, known), translations/<locale>/${ch}.json, as each issue says`}`,
      );
      for (const it of foldIssues(items)) {
        if (n++ >= limit) {
          out.push(`… the rest not shown (limit ${String(limit)})${opts.more ?? ''}`);
          return;
        }
        out.push(`- ${it}`);
      }
    }
  };
  list('Errors', errors);
  if (opts.warnings) list('Warnings', warnings);
  return out.join('\n');
}

/** how many issues each rule has ("[rule.id]" in the text; the rest under "other"), most first: the shape of a long list in one line */
export function ruleCounts(issues: readonly string[]): string {
  const m = new Map<string, number>();
  for (const x of issues) {
    const r = /\[([\w.*-]+)\]/.exec(x)?.[1] ?? 'other';
    m.set(r, (m.get(r) ?? 0) + 1);
  }
  return `\nBy rule: ${[...m]
    .sort((a, b) => b[1] - a[1])
    .map(([r, n]) => `${r} ${String(n)}`)
    .join(' · ')}`;
}

/** a refusal of the upload: how many, the issues by chapter, and how to repair without redoing anything */
export function refusal(errors: readonly string[]): string {
  return (
    `The pack has ${errors.length} error(s), so it was not saved. Fix only what is listed, in the files named (your work folder; if it is gone: unpack.py --repair on the pack), rebuild with make_pack.py and upload again — everything else stays as it is:` +
    issueReport(errors, [], { warnings: false })
  );
}

/** a list for a reply, every item shown (folded as issueReport does): "\n- a\n- b" */
export const bulletList = (items: readonly string[]): string =>
  foldIssues(items)
    .map(x => `\n- ${x}`)
    .join('');

/** a saved pack's warnings for the reply: all of them, by chapter (nothing hidden: they are what the agent improves next) */
export const warningReport = (warnings: readonly string[]): string =>
  warnings.length ? `\n⚠️ ${String(warnings.length)} warning(s):${issueReport([], warnings, { warnings: true })}` : '';
