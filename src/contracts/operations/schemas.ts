/** Small builders for the JSON Schemas of operation descriptors (the subset of schema-check.ts). */
import type { JsonSchema } from './descriptor.ts';

export const str = (extra: JsonSchema = {}): JsonSchema => ({ type: 'string', ...extra });
export const int = (extra: JsonSchema = {}): JsonSchema => ({ type: 'integer', ...extra });
export const num = (extra: JsonSchema = {}): JsonSchema => ({ type: 'number', ...extra });
export const bool = (extra: JsonSchema = {}): JsonSchema => ({ type: 'boolean', ...extra });
export const arr = (items: JsonSchema, extra: JsonSchema = {}): JsonSchema => ({ type: 'array', items, ...extra });
export const oneOf = (values: readonly (string | number)[], extra: JsonSchema = {}): JsonSchema => ({ enum: [...values], ...extra });
/** An object with these properties; `required` lists the required ones; no other property is allowed. */
export const obj = (
  properties: { readonly [k: string]: JsonSchema },
  required: readonly string[] = [],
  extra: JsonSchema = {},
): JsonSchema => ({
  type: 'object',
  properties,
  ...(required.length ? { required: [...required] } : {}),
  additionalProperties: false,
  ...extra,
});
/** An object whose properties are open (a stub output, or free data). */
export const open = (description: string): JsonSchema => ({ type: 'object', description });
export const NONE: JsonSchema = obj({});
