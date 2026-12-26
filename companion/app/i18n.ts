/* The window's words: the catalogue of the learner's language (dist/i18n/<locale>.json), English per missing key, and a
   small ICU formatter for what i18n/companion uses: {name}, {n, plural, …} with # and =N, {x, select, …}, and '' for '. */

export type Messages = Record<string, string>;
export type Values = Record<string, string | number>;

/** The 15 UI languages (tools/i18n/icu.js). */
export const LOCALES = ['en', 'el', 'ru', 'fr', 'ar-EG', 'de', 'hi', 'zh-Hans', 'zh-Hant', 'ja', 'it', 'es-ES', 'sq', 'pt-PT', 'tr'];

/** The catalogue for an OS locale such as "de-AT", "zh_TW", "pt-BR", "ar-SA" (the same choice as the Rust tray, lib.rs). */
export function pickLocale(os: string | null | undefined): string {
  const tag = (os || 'en').replace(/_/g, '-').split('.')[0];
  const exact = LOCALES.find(l => l.toLowerCase() === tag.toLowerCase());
  if (exact) return exact;
  const [lang, ...rest] = tag.toLowerCase().split('-');
  if (lang === 'zh') return rest.some(r => ['hant', 'tw', 'hk', 'mo'].includes(r)) ? 'zh-Hant' : 'zh-Hans';
  const byLang: Record<string, string> = { pt: 'pt-PT', es: 'es-ES', ar: 'ar-EG' };
  if (byLang[lang]) return byLang[lang];
  return LOCALES.find(l => l === lang) || 'en';
}

export const isRtl = (loc: string) => loc.startsWith('ar');

type Node = string | { arg: string; kind: 'plain' } | { arg: string; kind: 'plural' | 'select'; offset: number; cases: Record<string, Node[]> };

/** Parses one ICU message (the subset above). Throws on a malformed message. */
export function parse(msg: string): Node[] {
  let i = 0;
  const parseText = (inPlural: boolean, depth: number): Node[] => {
    const out: Node[] = [];
    let text = '';
    const flush = () => { if (text) { out.push(text); text = ''; } };
    while (i < msg.length) {
      const c = msg[i];
      if (c === "'") {
        if (msg[i + 1] === "'") { text += "'"; i += 2; continue; }
        if ('{}#|'.includes(msg[i + 1] ?? '')) {
          const end = msg.indexOf("'", i + 1);
          if (end < 0) throw new Error('unclosed quote');
          text += msg.slice(i + 1, end); i = end + 1; continue;
        }
        text += c; i++; continue;
      }
      if (c === '}') { if (depth === 0) throw new Error('unexpected }'); break; }
      if (c === '#' && inPlural) { flush(); out.push({ arg: '#', kind: 'plain' }); i++; continue; }
      if (c === '{') { flush(); i++; out.push(parseArg(depth)); continue; }
      text += c; i++;
    }
    flush();
    return out;
  };
  const word = () => { const m = /^\s*([^\s,{}]+)\s*/.exec(msg.slice(i)); if (!m) throw new Error('expected a word at ' + i); i += m[0].length; return m[1]; };
  const parseArg = (depth: number): Node => {
    const arg = word();
    if (msg[i] === '}') { i++; return { arg, kind: 'plain' }; }
    if (msg[i] !== ',') throw new Error('expected , or } at ' + i);
    i++;
    const kind = word();
    if (kind !== 'plural' && kind !== 'select') throw new Error('unsupported argument type ' + kind);
    if (msg[i] !== ',') throw new Error('expected , at ' + i);
    i++;
    const cases: Record<string, Node[]> = {};
    let offset = 0;
    for (;;) {
      while (/\s/.test(msg[i] ?? '')) i++;
      if (msg[i] === '}') { i++; break; }
      const key = word();
      if (key.startsWith('offset:')) { offset = Number(key.slice(7)); continue; }
      if (msg[i] !== '{') throw new Error('expected { at ' + i);
      i++;
      cases[key] = parseText(kind === 'plural', depth + 1);
      if (msg[i] !== '}') throw new Error('unclosed case ' + key);
      i++;
    }
    if (!cases.other) throw new Error(`{${arg}} has no 'other'`);
    return { arg, kind, offset, cases };
  };
  const nodes = parseText(false, 0);
  if (i < msg.length) throw new Error('unexpected } at ' + i);
  return nodes;
}

export function format(msg: string, values: Values, locale: string): string {
  const rules = new Intl.PluralRules(locale);
  const num = new Intl.NumberFormat(locale);
  const run = (nodes: Node[], hash: number | null): string =>
    nodes.map(n => {
      if (typeof n === 'string') return n;
      if (n.kind === 'plain') {
        if (n.arg === '#') return hash == null ? '#' : num.format(hash);
        const v = values[n.arg];
        return v == null ? `{${n.arg}}` : typeof v === 'number' ? num.format(v) : v;
      }
      const v = values[n.arg];
      if (n.kind === 'select') return run(n.cases[String(v)] ?? n.cases.other, hash);
      const x = Number(v) - n.offset;
      return run(n.cases['=' + Number(v)] ?? n.cases[rules.select(x)] ?? n.cases.other, x);
    }).join('');
  try {
    return run(parse(msg), null);
  } catch {
    return msg;
  }
}

/** A translator: the locale's message, else English, else the key itself. */
export function translator(locale: string, mine: Messages, en: Messages) {
  return (key: string, values: Values = {}) => {
    const m = mine[key];
    if (m != null) return format(m, values, locale);
    const e = en[key];
    return e != null ? format(e, values, 'en') : key;
  };
}
