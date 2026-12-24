/** One JSON value from a model's text: as it is, without a code fence, else the outermost {…} in it. */
import { NoemaError } from '../../../kernel/errors.ts';
import { err, ok, type Result } from '../../../kernel/result.ts';

const stripFence = (t: string): string =>
  t
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```\s*$/, '')
    .trim();

const tryParse = (s: string): { v: unknown } | null => {
  try {
    return { v: JSON.parse(s) as unknown };
  } catch {
    return null; // not JSON: the caller tries the next reading
  }
};

export function parseJsonText(text: unknown): Result<unknown> {
  const s = stripFence(typeof text === 'string' ? text : text == null ? '' : JSON.stringify(text));
  const whole = tryParse(s);
  if (whole) return ok(whole.v);
  const a = s.indexOf('{'),
    b = s.lastIndexOf('}');
  const inner = a >= 0 && b > a ? tryParse(s.slice(a, b + 1)) : null;
  return inner ? ok(inner.v) : err(new NoemaError('ai.not_json', 'The answer was not valid JSON.')); // i18n-ignore (the catalog's English words)
}
