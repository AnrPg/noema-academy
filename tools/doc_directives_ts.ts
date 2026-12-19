/* The texts of the connector that reach the model, as JSON on stdout, for tools/doc_directives.py (the register of directives,
   docs/audits/directives.json): the server instructions, every tool's description and the descriptions in its input schema,
   what a tool adds to each of its answers (after), and every prompt's text (with its arguments left empty).
   Run: node --experimental-strip-types --no-warnings tools/doc_directives_ts.ts */
import { TOOLS } from '../src/connector/tools/index.ts';
import { INSTRUCTIONS } from '../src/connector/protocol.ts';
import { PROMPTS } from '../src/connector/prompts.ts';

type Piece = { source: string; key: string; text: string };
const out: Piece[] = [{ source: 'src/connector/protocol.ts', key: 'INSTRUCTIONS', text: INSTRUCTIONS }];

/** every "description" inside a JSON schema, with its path */
function schemaTexts(node: unknown, path: string, into: { key: string; text: string }[]): void {
  if (!node || typeof node !== 'object') return;
  const o = node as Record<string, unknown>;
  if (typeof o.description === 'string' && path) into.push({ key: path, text: o.description });
  for (const [k, v] of Object.entries(o))
    if (k !== 'description' && v && typeof v === 'object') schemaTexts(v, path ? `${path}.${k}` : k, into);
}

for (const t of TOOLS) {
  const d = t.definition;
  const file = 'src/connector/tools/' + d.name.replace(/^noema_/, '') + '.ts';
  out.push({ source: file, key: `${d.name}.description`, text: d.description });
  if (t.after) out.push({ source: file, key: `${d.name}.after`, text: t.after }); // moved out of the description: it comes with each answer
  const s: { key: string; text: string }[] = [];
  schemaTexts(d.inputSchema, '', s);
  for (const x of s) out.push({ source: file, key: `${d.name}.inputSchema.${x.key}`, text: x.text });
}
for (const p of PROMPTS) {
  out.push({ source: 'src/connector/prompts.ts', key: `${p.name}.description`, text: p.description });
  for (const a of p.arguments) out.push({ source: 'src/connector/prompts.ts', key: `${p.name}.arguments.${a.name}`, text: a.description });
  out.push({ source: 'src/connector/prompts.ts', key: `${p.name}.text`, text: p.text({}) });
}
process.stdout.write(JSON.stringify(out));
