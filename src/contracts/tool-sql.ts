/* noema-academy — the read-only queries a tool task may declare (docs/adr/057 "Author-declared queries", docs/TOOL_TASKS.md §10).

   A Databricks task can ask for the result of a fixed SQL statement the AUTHOR wrote in the pack (never the learner, never an
   AI): "how many rows does main.sales.orders hold now?". The statement runs in the learner's own workspace with the learner's
   own token, so it must not change anything there. This pure check is the first of the guards (the others are in
   src/adapters/databricks/tool.ts: a warehouse that is already running, a row limit, a byte limit and a wait that cancels):

   · one statement, that starts with SELECT or WITH, at most 4000 characters, with no comment and no ";" but a last one;
   · the text is TOKENISED first (review T4): plain texts '…' and "…" without any backslash, ASCII words, numbers and
     symbols; refused outright: a backslash anywhere, a raw or prefixed text (r'…', R"…", x'…'), a triple quote, a
     backtick-quoted name (`…`, which also hides path reads such as json.`s3://…`), and any character outside ASCII that is
     not inside a text;
   · none of the words that write (INSERT, UPDATE, DELETE, MERGE, CREATE, DROP, COPY, CALL, EXECUTE, INTO…) as a bare word
     of the statement — a word inside a text, after a "." (t.comment) or called as a function (replace(…)) is not one;
   · none of the functions that reach outside the tables (secret(), http_request(), read_files() and every read_…, the ai_…
     functions, IDENTIFIER(…) which names a function or table by a text…), checked on the called name's last part.

   It refuses some harmless statements (a column named `update` cannot be written: backticks are refused); it is a guard,
   not a SQL parser. */

export interface ToolQuery {
  /** the result's id in the snapshot (sql.results[id=…]) */
  readonly id: string;
  /** the SELECT statement */
  readonly sql: string;
  /** how many rows to keep (at most the tool's queries.rows) */
  readonly rows?: number;
}

export const QUERY_ID_RE = /^[a-z][a-z0-9-]{0,40}$/;
export const SQL_MAX = 4000;

/** words that make a statement that starts with SELECT or WITH write or run something else (WITH … INSERT INTO, MERGE…),
    refused as bare words; the words of other statements (SET, USE, CACHE, COMMENT ON…) cannot follow a SELECT, so a column
    of that name is fine (review T21) */
const WRITE_WORDS = new Set([
  'insert',
  'update',
  'delete',
  'merge',
  'upsert',
  'into',
  'overwrite',
  'truncate',
  'create',
  'drop',
  'alter',
  'rename',
  'grant',
  'revoke',
  'copy',
  'call',
  'execute',
  'exec',
  'declare',
  'optimize',
  'vacuum',
  'refresh',
  'msck',
  'repair',
  'restore',
  'clone',
  'undrop',
  'uncache',
]);
/** functions that read secrets or files, call the network or a model, reach the JVM, or name something by a text */
const OUTSIDE_FUNCTIONS = new Set([
  'secret',
  'try_secret',
  'list_secrets',
  'http_request',
  'cloud_files_state',
  'vector_search',
  'java_method',
  'reflect',
  'try_reflect',
  'remote_query',
  'url_fetch',
  'identifier',
  'stream',
]);
/** …and any function whose name holds "secret" (review U8: list_secrets() lists the scopes and keys of the learner's secrets) */
const outsideFunction = (name: string): boolean =>
  OUTSIDE_FUNCTIONS.has(name) ||
  name.includes('secret') ||
  name.startsWith('ai_') ||
  name.startsWith('read_') ||
  name.startsWith('try_read_');

interface Token {
  readonly kind: 'word' | 'text' | 'number' | 'symbol';
  /** a word in lower case, a symbol as it is; a text's content is not kept */
  readonly v: string;
}

const isWordChar = (c: string): boolean => /^[A-Za-z0-9_]$/.test(c);

/** the statement's tokens, or why it cannot be read safely */
function tokenize(sql: string): Token[] | { why: string } {
  if (sql.includes('\\')) return { why: 'no backslash (an escape reads differently in a raw text)' };
  if (sql.includes('`')) return { why: 'no backtick-quoted names (`…`)' };
  if (sql.includes("'''") || sql.includes('"""')) return { why: 'no triple-quoted texts' };
  const out: Token[] = [];
  let i = 0;
  while (i < sql.length) {
    const c = sql[i] ?? '';
    if (c === ' ' || c === '\t' || c === '\n' || c === '\r') {
      i++;
      continue;
    }
    if (c === "'" || c === '"') {
      // a text right after a name is a prefixed one: r'…' (raw, no escapes), x'…'…
      if (i > 0 && isWordChar(sql[i - 1] ?? '')) return { why: "no prefixed texts (r'…', x'…')" };
      const end = sql.indexOf(c, i + 1);
      if (end < 0) return { why: 'a quoted text is not closed' };
      out.push({ kind: 'text', v: '' });
      i = end + 1;
      continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      let j = i + 1;
      while (j < sql.length && isWordChar(sql[j] ?? '')) j++;
      out.push({ kind: 'word', v: sql.slice(i, j).toLowerCase() });
      i = j;
      continue;
    }
    if (/[0-9]/.test(c)) {
      let j = i + 1;
      while (j < sql.length && /[A-Za-z0-9_.]/.test(sql[j] ?? '')) j++;
      out.push({ kind: 'number', v: sql.slice(i, j) });
      i = j;
      continue;
    }
    if (c.charCodeAt(0) > 126 || c.charCodeAt(0) < 32) return { why: 'only ASCII outside quoted texts' };
    const two = sql.slice(i, i + 2);
    if (two === '--' || two === '/*' || two === '*/' || c === '#') return { why: 'no comments' };
    if (c === '$' || c === '{' || c === '}') return { why: 'no variables or templates (${…}, {{…}})' };
    out.push({ kind: 'symbol', v: c });
    i++;
  }
  return out;
}

/** why a declared statement is refused (null: it is a single read-only SELECT) */
export function sqlProblem(sql: unknown): string | null {
  if (typeof sql !== 'string' || !sql.trim()) return 'sql is a SELECT statement';
  if (sql.length > SQL_MAX) return `sql has at most ${String(SQL_MAX)} characters`;
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(sql)) return 'sql holds a control character';
  const toks = tokenize(sql);
  if (!Array.isArray(toks)) return `sql: ${toks.why}`;
  const body = toks.length && toks[toks.length - 1]?.v === ';' && toks[toks.length - 1]?.kind === 'symbol' ? toks.slice(0, -1) : toks;
  if (body.some(t => t.kind === 'symbol' && t.v === ';')) return 'sql is one statement (no ";" inside)';
  const first = body[0];
  if (!(first?.kind === 'word' && (first.v === 'select' || first.v === 'with'))) return 'sql starts with SELECT or WITH';
  for (const [k, t] of body.entries()) {
    const before = body[k - 1];
    const after = body[k + 1];
    // a quoted text is a string literal only: one called or next to "." would be a name where a workspace reads "…" as an
    // identifier (ansi.doubleQuotedIdentifiers: "secret"(…), json."s3://…"), and it is never valid SQL otherwise (review U8)
    if (t.kind === 'text') {
      if (after?.kind === 'symbol' && (after.v === '(' || after.v === '.'))
        return 'sql: a quoted text is a value, never a name (no "…"( or "…".)';
      if (before?.kind === 'symbol' && before.v === '.') return 'sql: a quoted text is a value, never a name (no ."…")';
      continue;
    }
    if (t.kind !== 'word') continue;
    const qualified = before?.kind === 'symbol' && before.v === '.';
    const called = after?.kind === 'symbol' && after.v === '(';
    if (called && outsideFunction(t.v)) return `sql only reads tables: ${t.v}() is not allowed`;
    if (!qualified && !called && WRITE_WORDS.has(t.v)) return `sql only reads: ${t.v.toUpperCase()} is not allowed`;
  }
  return null;
}

/** the problems of a task's "queries" for a tool that may run `max` queries of at most `rows` rows ([] = fine) */
export function queryProblems(qs: unknown, lim: { readonly max: number; readonly rows: number } | undefined): string[] {
  if (qs === undefined || qs === null) return [];
  if (!lim) return ['this tool runs no queries'];
  if (!Array.isArray(qs) || qs.length < 1 || qs.length > lim.max) return [`queries is a list of 1–${String(lim.max)} {id, sql, rows?}`];
  const E: string[] = [];
  const ids = new Set<string>();
  (qs as unknown[]).forEach((q, i) => {
    const w = `queries[${String(i)}]`;
    if (q === null || typeof q !== 'object' || Array.isArray(q)) {
      E.push(`${w} is {id, sql, rows?}`);
      return;
    }
    const o = q as Record<string, unknown>;
    for (const k of Object.keys(o)) if (!['id', 'sql', 'rows'].includes(k)) E.push(`${w}: unknown field ${k}`);
    if (!(typeof o.id === 'string' && QUERY_ID_RE.test(o.id))) E.push(`${w}.id is lower-case letters, digits and - (a letter first)`);
    else if (ids.has(o.id)) E.push(`${w}: id ${o.id} is used twice`);
    else ids.add(o.id);
    const why = sqlProblem(o.sql);
    if (why) E.push(`${w}: ${why}`);
    if (o.rows !== undefined && !(Number.isInteger(o.rows) && (o.rows as number) >= 1 && (o.rows as number) <= lim.rows))
      E.push(`${w}.rows is a whole number in 1–${String(lim.rows)}`);
  });
  return E;
}

/** the queries of a task as the adapter takes them (the valid ones only; call queryProblems first) */
export function readQueries(qs: unknown): ToolQuery[] {
  if (!Array.isArray(qs)) return [];
  return (qs as unknown[]).flatMap(q => {
    if (q === null || typeof q !== 'object') return [];
    const o = q as Record<string, unknown>;
    return typeof o.id === 'string' && typeof o.sql === 'string'
      ? [{ id: o.id, sql: o.sql, ...(typeof o.rows === 'number' ? { rows: o.rows } : {}) }]
      : [];
  });
}
