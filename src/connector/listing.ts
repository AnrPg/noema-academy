/* The compact tool list of the endpoint /mcp/compact (docs/CLAUDE_CONNECTOR.md "The compact endpoint"): each tool's
   definition cut to its opening words, the rest of its text moved word for word into its answers. /mcp (Claude) keeps the
   full texts.

   Why: OpenAI Codex hides a plugin's MCP tools once the tool definitions it has collected pass a fixed byte budget (64,000
   bytes shared by every plugin, 8,000 per tool — openai/codex issue 44308), silently, and counts them in name order, so the
   connector's full texts (≈ 80 kB) left noema_save_roadmap_translation, noema_start_upload and other tools out of Codex.
   The Codex plugin (tools/plugins.py) connects to /mcp/compact instead.

   Nothing is lost: the source keeps every sentence (tools/doc_directives.py still finds each one there), and the text cut
   here comes back with each answer of the tool and with a refusal of its arguments (router.ts withMore). */
import type { Tool, ToolDefinition } from './tool.ts';
import type { JsonSchema } from './validate.ts';

/** a tool's description in the compact list: its opening sentences up to this many characters (a longer first sentence is
 *  cut at a word, with …) */
export const DESCRIPTION_CHARS = 160;
/** an argument's description in the compact list: its opening sentences up to this many characters (none when its first
 *  sentence is longer: all of it moves to the answers) */
export const ARGUMENT_CHARS = 40;
/** the bytes the whole compact tools/list must stay under (listing.test.ts): a little over half of Codex's 64,000, which
 *  the learner's other plugins share */
export const LIST_BUDGET = 38_000;

/** the sentences of a text: a break after . ! ? (not e.g. / i.e.) (or a closing quote/bracket after them) before a capital, digit, quote or bracket */
export function sentences(text: string): string[] {
  return text
    .split(/(?<!\b(?:e\.g|i\.e)\.)(?<=[.!?][)"'”’]?)\s+(?=[A-Z0-9"“'‘(\[⚠❌✅🌐🧭Α-ΩА-Я])/u)
    .map(s => s.trim())
    .filter(Boolean);
}

/** [kept, moved]: the opening sentences of a text that fit in `max` characters (at least the first), and the rest */
export function cut(text: string, max: number, strict = false): [string, string] {
  const s = sentences(text);
  let n = strict && (s[0]?.length ?? 0) > max ? 0 : 1,
    len = n ? (s[0]?.length ?? 0) : 0;
  for (let next = s[n]; next !== undefined && len + 1 + next.length <= max; next = s[++n]) len += 1 + next.length;
  return [s.slice(0, n).join(' '), s.slice(n).join(' ')];
}

const MORE = ' (More in its answer.)';

/** a text cut at a word to at most `max` characters, with … */
const clip = (t: string, max: number): string =>
  t.length <= max ? t : t.slice(0, t.lastIndexOf(' ', max - 1)).replace(/[\s,;:—-]+$/, '') + '…';

function cutSchema(schema: JsonSchema, path: string, moved: string[]): JsonSchema {
  const out: JsonSchema = { ...schema };
  if (schema.description) {
    const [keep, rest] = cut(schema.description, ARGUMENT_CHARS, true);
    if (keep) out.description = keep;
    else delete out.description;
    if (rest) moved.push(`${path}: ${rest}`);
  }
  if (schema.properties)
    out.properties = Object.fromEntries(
      Object.entries(schema.properties).map(([k, v]) => [k, cutSchema(v, path ? `${path}.${k}` : k, moved)]),
    );
  if (schema.items) out.items = cutSchema(schema.items, `${path}[]`, moved);
  return out;
}

export interface Listed {
  /** what tools/list shows */
  definition: ToolDefinition;
  /** the tool's text cut from the listing, word for word: added to each answer ('' when nothing was cut) */
  more: string;
}

/** a tool as tools/list shows it, and the text its answers carry instead */
export function listed(tool: Tool): Listed {
  const d = tool.definition,
    args: string[] = [];
  let [keep, rest] = cut(d.description, DESCRIPTION_CHARS);
  if (keep.length > DESCRIPTION_CHARS) [keep, rest] = [clip(keep, DESCRIPTION_CHARS), d.description];
  const inputSchema = cutSchema(d.inputSchema, '', args);
  const more = [rest, args.length ? 'Arguments — ' + args.join(' · ') : ''].filter(Boolean).join('\n');
  return { definition: { ...d, description: more ? keep + MORE : keep, inputSchema }, more };
}
