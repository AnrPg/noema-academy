/**
 * A small JSON Schema 2020-12 checker for operation inputs at run time (the device's operation bus, the connector).
 * The contracts build compiles the data formats with ajv ahead of time (tools/contracts.mjs); operation inputs are small
 * and live in TypeScript descriptors, so they use this subset instead: type (object, array, string, number, integer,
 * boolean, null, or a list of them), properties, required, additionalProperties (false), items, enum, const, minimum,
 * maximum, minLength, maxLength, pattern, minItems, maxItems, description, default, examples, $comment, title.
 * A unit test compiles every descriptor's schemas with ajv's strict mode too, so they are real JSON Schema.
 */
import type { JsonSchema } from './descriptor.ts';

export interface SchemaIssue {
  readonly path: string;
  readonly rule: string;
}

export const SUBSET_KEYWORDS: ReadonlySet<string> = new Set([
  'type',
  'properties',
  'required',
  'additionalProperties',
  'items',
  'enum',
  'const',
  'minimum',
  'maximum',
  'minLength',
  'maxLength',
  'pattern',
  'minItems',
  'maxItems',
  'description',
  'default',
  'examples',
  '$comment',
  'title',
]);

const typeOf = (v: unknown): string =>
  v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v === 'number' ? (Number.isInteger(v) ? 'integer' : 'number') : typeof v;

const typeMatches = (want: string, got: string): boolean => want === got || (want === 'number' && got === 'integer');

const asSchema = (x: unknown): JsonSchema | null => (x && typeof x === 'object' && !Array.isArray(x) ? (x as JsonSchema) : null);

/** The keywords of a schema (deep) that this subset does not know: [] = the schema is in the subset. */
export function unknownKeywords(schema: JsonSchema, at = ''): string[] {
  const out: string[] = [];
  for (const k of Object.keys(schema)) if (!SUBSET_KEYWORDS.has(k)) out.push(`${at}/${k}`);
  const props = asSchema(schema['properties']);
  if (props)
    for (const [k, s] of Object.entries(props)) {
      const sub = asSchema(s);
      if (sub) out.push(...unknownKeywords(sub, `${at}/properties/${k}`));
    }
  const items = asSchema(schema['items']);
  if (items) out.push(...unknownKeywords(items, `${at}/items`));
  return out;
}

/** The issues of a value against a schema ([] = valid). Paths are JSON Pointers. */
export function checkValue(schema: JsonSchema, value: unknown, path = ''): SchemaIssue[] {
  const out: SchemaIssue[] = [];
  const t = typeOf(value);
  const types =
    schema['type'] === undefined ? null : Array.isArray(schema['type']) ? (schema['type'] as string[]) : [schema['type'] as string];
  if (types && !types.some(w => typeMatches(w, t))) return [{ path: path || '/', rule: 'type' }];
  if (Array.isArray(schema['enum']) && !(schema['enum'] as unknown[]).some(e => JSON.stringify(e) === JSON.stringify(value)))
    out.push({ path: path || '/', rule: 'enum' });
  if ('const' in schema && JSON.stringify(schema['const']) !== JSON.stringify(value)) out.push({ path: path || '/', rule: 'const' });
  if (typeof value === 'number') {
    if (typeof schema['minimum'] === 'number' && value < schema['minimum']) out.push({ path: path || '/', rule: 'minimum' });
    if (typeof schema['maximum'] === 'number' && value > schema['maximum']) out.push({ path: path || '/', rule: 'maximum' });
  }
  if (typeof value === 'string') {
    const n = Array.from(value).length;
    if (typeof schema['minLength'] === 'number' && n < schema['minLength']) out.push({ path: path || '/', rule: 'minLength' });
    if (typeof schema['maxLength'] === 'number' && n > schema['maxLength']) out.push({ path: path || '/', rule: 'maxLength' });
    if (typeof schema['pattern'] === 'string' && !new RegExp(schema['pattern'], 'u').test(value))
      out.push({ path: path || '/', rule: 'pattern' });
  }
  if (Array.isArray(value)) {
    if (typeof schema['minItems'] === 'number' && value.length < schema['minItems']) out.push({ path: path || '/', rule: 'minItems' });
    if (typeof schema['maxItems'] === 'number' && value.length > schema['maxItems']) out.push({ path: path || '/', rule: 'maxItems' });
    const items = asSchema(schema['items']);
    if (items) value.forEach((v, i) => out.push(...checkValue(items, v, `${path}/${String(i)}`)));
  }
  if (t === 'object') {
    const o = value as Record<string, unknown>;
    const props = asSchema(schema['properties']) ?? {};
    for (const r of (schema['required'] as string[] | undefined) ?? []) if (!(r in o)) out.push({ path: `${path}/${r}`, rule: 'required' });
    for (const [k, v] of Object.entries(o)) {
      const sub = asSchema(props[k]);
      if (sub) out.push(...checkValue(sub, v, `${path}/${k}`));
      else if (schema['additionalProperties'] === false) out.push({ path: `${path}/${k}`, rule: 'additionalProperties' });
    }
  }
  return out;
}
