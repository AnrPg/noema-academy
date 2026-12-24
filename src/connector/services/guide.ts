/* The sections of the content contract (noema_authoring_guide): each part split at its # and ## headings, so an agent fetches
   the one section a step needs instead of the whole contract (docs/audits/token-usage-2026-12.md, finding 2). The text of a
   section is the doc's own text, unchanged. */

/** A part bigger than this (characters) is answered with its index of sections: clients cut a longer tool answer short. */
export const WHOLE_PART_MAX = 120_000;

export interface GuideSection {
  id: string;
  title: string;
  text: string;
}

const slug = (s: string): string =>
  s
    .toLowerCase()
    .replace(/[`*_[\]()"“”'’]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'section';

/** a part's text → its sections at # and ## headings (headings inside code fences are text); the text before the first
    heading is a section of its own ("<part>/start") */
export function sectionsOf(part: string, text: string): GuideSection[] {
  const out: GuideSection[] = [],
    seen = new Map<string, number>();
  let title = '',
    buf: string[] = [],
    fence = false;
  const push = (): void => {
    const body = buf.join('\n');
    if (!body.trim()) return;
    const base = `${part}/${title ? slug(title) : 'start'}`,
      n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    out.push({ id: n > 1 ? `${base}-${String(n)}` : base, title: title || '(before the first heading)', text: body });
  };
  for (const line of text.split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence;
    const m = fence ? null : /^#{1,2}\s+(.+?)\s*#*\s*$/.exec(line);
    if (m) {
      push();
      title = m[1] ?? '';
      buf = [line];
    } else buf.push(line);
  }
  push();
  return out;
}

/** the index of the given parts: every section's id, title and size */
export function guideIndex(parts: Record<string, string>, only?: string): string {
  const names = only ? [only] : Object.keys(parts);
  const lines = [
    `The noema-academy content contract, as an index${only ? ` of part "${only}"` : ''}: fetch only what the current step needs — noema_authoring_guide with section "<id>" returns that section in full (the doc's own text); with part "<name>" a whole part when it is under ${String(Math.round(WHOLE_PART_MAX / 1000))}k characters. With the toolkit or the skill the same text is in references/ (scripts/pipeline.py next names each step's doc).`,
  ];
  if (!only)
    lines.push(
      'Before writing any content read part "workflow" (the steps) and part "content" (the contract, Q0 first) in full, and part "visual" before the pictures; part "interactive" is too big for one answer, so it comes as an index: fetch every section its rules and the steps name.',
    );
  for (const p of names) {
    const t = parts[p];
    if (!t) continue;
    lines.push('', `## ${p} — ${String(t.length)} characters`);
    for (const s of sectionsOf(p, t)) lines.push(`- ${s.id} (${String(s.text.length)})`);
  }
  return lines.join('\n');
}

/** one section by id, from any part */
export function guideSection(parts: Record<string, string>, id: string): GuideSection | undefined {
  const p = id.split('/')[0] ?? '';
  const t = parts[p];
  return t ? sectionsOf(p, t).find(s => s.id === id) : undefined;
}

/** The content rules of every pack (docs/CONNECTOR_RULES.md), handed over with detect and resume: they left the server instructions, which every turn carries. The language-course flows (L…) follow docs/LANGUAGE_RULES.md instead. */
export function rulesPart(rules: string | undefined, flow: string): string {
  // the language flows have rules of their own; flow 10 (a corpus → a map) builds no pack: its steps hand out the rules later
  return rules && !flow.startsWith('L') && flow !== '10'
    ? `\n\n---\n\nThe content rules of this flow — read them all before the first step:\n\n${rules}`
    : '';
}
