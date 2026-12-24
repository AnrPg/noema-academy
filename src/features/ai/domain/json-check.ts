/**
 * A small JSON-Schema checker (the subset the app's schemas use: type, enum, const, string lengths and pattern, number
 * bounds, array sizes and items, required, properties, additionalProperties). Its findings go back to the model in the
 * repair prompts, so they are English and short; at most about 40 are collected.
 */
/* i18n-ignore-start */ // its findings go back to the model (repair prompts): English
export type Schema = { readonly [key: string]: unknown };

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

function typeOk(t: unknown, v: unknown): boolean {
  if (!t) return true;
  switch (t) {
    case 'array':
      return Array.isArray(v);
    case 'object':
      return isObj(v);
    case 'integer':
      return Number.isInteger(v);
    case 'number':
      return typeof v === 'number' && Number.isFinite(v);
    default:
      return typeof v === t;
  }
}

/** The problems of `v` against `schema`, each as "<path>: <what>". */
export function checkJson(schema: Schema | null | undefined, v: unknown, path = '$', out: string[] = []): string[] {
  if (!schema || out.length > 40) return out;
  const t = schema['type'];
  if (!typeOk(t, v)) {
    out.push(`${path}: expected ${String(t)}`);
    return out;
  }
  const en = schema['enum'];
  if (Array.isArray(en) && !en.includes(v)) out.push(`${path}: must be one of ${en.join(', ')}`);
  if (schema['const'] !== undefined && v !== schema['const']) out.push(`${path}: must be ${JSON.stringify(schema['const'])}`);
  const num = (k: string): number | undefined => (typeof schema[k] === 'number' ? schema[k] : undefined);
  if (t === 'string' && typeof v === 'string') {
    const min = num('minLength'),
      max = num('maxLength'),
      pat = schema['pattern'];
    if (min && v.trim().length < min) out.push(`${path}: too short`);
    if (max && v.length > max) out.push(`${path}: longer than ${max} characters`);
    if (typeof pat === 'string' && !new RegExp(pat).test(v)) out.push(`${path}: must match ${pat}`);
  }
  if ((t === 'integer' || t === 'number') && typeof v === 'number') {
    const min = num('minimum'),
      max = num('maximum');
    if (min !== undefined && v < min) out.push(`${path}: ≥ ${min}`);
    if (max !== undefined && v > max) out.push(`${path}: ≤ ${max}`);
  }
  if (t === 'array' && Array.isArray(v)) {
    const min = num('minItems'),
      max = num('maxItems'),
      items = schema['items'];
    if (min && v.length < min) out.push(`${path}: needs ≥ ${min} items`);
    if (max && v.length > max) out.push(`${path}: at most ${max} items`);
    if (isObj(items)) v.forEach((x, i) => checkJson(items, x, `${path}[${i}]`, out));
  }
  if (t === 'object' && isObj(v)) {
    const req = schema['required'],
      props = isObj(schema['properties']) ? schema['properties'] : {},
      extra = schema['additionalProperties'];
    if (Array.isArray(req)) for (const r of req) if (v[String(r)] === undefined) out.push(`${path}.${String(r)}: missing`);
    for (const [k, x] of Object.entries(v)) {
      const p = props[k];
      if (isObj(p)) checkJson(p, x, `${path}.${k}`, out);
      else if (extra === false) out.push(`${path}.${k}: unknown field`);
      else if (isObj(extra)) checkJson(extra, x, `${path}.${k}`, out);
    }
  }
  return out;
}
/* i18n-ignore-end */
