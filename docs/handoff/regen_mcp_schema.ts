/* Regenerates the connector's tool contract mirror (src/contracts/schemas/noema.mcp-tools.v1.schema.json) for ONE tool,
   keeping every other tool's $defs as they are. Usage, from the repo root:
     TOOL=noema_glossary_lookup node --experimental-strip-types docs/handoff/regen_mcp_schema.ts && npx prettier --write src/contracts/schemas/noema.mcp-tools.v1.schema.json */
import fs from 'node:fs';
import path from 'node:path';
const root = process.cwd();
const { TOOLS } = (await import(path.join(root, 'src/connector/tools/index.ts'))) as {
  TOOLS: { definition: { name: string; description: string; inputSchema: object } }[];
};
const file = path.join(root, 'src/contracts/schemas/noema.mcp-tools.v1.schema.json');
const j = JSON.parse(fs.readFileSync(file, 'utf8')) as { $defs: Record<string, unknown> };
const only = process.env.TOOL ?? '';
const defs: Record<string, unknown> = {};
for (const { definition: t } of TOOLS)
  defs[t.name] = j.$defs[t.name] && t.name !== only ? j.$defs[t.name] : { description: t.description, ...t.inputSchema };
j.$defs = defs;
fs.writeFileSync(file, JSON.stringify(j, null, 2) + '\n');
