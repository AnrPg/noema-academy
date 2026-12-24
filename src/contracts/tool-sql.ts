/* noema-academy — the read-only queries a tool task may declare (docs/adr/057 "Author-declared queries", docs/TOOL_TASKS.md §10).

   A Databricks task can ask for the result of a fixed SQL statement the AUTHOR wrote in the pack (never the learner, never an
   AI): "how many rows does main.sales.orders hold now?". The statement runs in the learner's own workspace with the learner's
   own token, so it must not change anything there. This pure check is the first of the guards (the others are in
   src/adapters/databricks/tool.ts: a warehouse that is already running, a row limit, a byte limit and a wait that cancels):

   · one statement, that starts with SELECT or WITH, at most 4000 characters, with no comment and no ";" but a last one;
   · none of the words that write, change settings or call out (INSERT, MERGE, CREATE, SET, COPY, CALL, EXECUTE…), wherever
     they stand outside a quoted text or a quoted name;
   · none of the functions that reach outside the tables (secret(), http_request(), read_files(), the ai_… functions…).

   It refuses some harmless statements (a column named `update` must be quoted); it is a guard, not a SQL parser. */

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

/** words that write, change the session or the catalogue, or run something else, in any dialect Databricks SQL accepts */
const WRITE_WORDS = [
  'insert',
  'update',
  'delete',
  'merge',
  'upsert',
  'create',
  'drop',
  'alter',
  'truncate',
  'replace',
  'rename',
  'grant',
  'revoke',
  'deny',
  'copy',
  'optimize',
  'vacuum',
  'refresh',
  'call',
  'execute',
  'exec',
  'set',
  'reset',
  'use',
  'msck',
  'repair',
  'cache',
  'uncache',
  'analyze',
  'restore',
  'clone',
  'load',
  'unload',
  'declare',
  'into',
  'put',
  'remove',
  'undrop',
  'comment',
  'apply',
  'sync',
  'fsck',
];
/** functions that read secrets or files, call the network or a model, or reach the JVM */
const OUTSIDE_FUNCTIONS = [
  'secret',
  'try_secret',
  'http_request',
  'read_files',
  'read_kafka',
  'read_kinesis',
  'read_pubsub',
  'read_pulsar',
  'read_statestore',
  'read_state_metadata',
  'cloud_files_state',
  'vector_search',
  'java_method',
  'reflect',
  'try_reflect',
  'remote_query',
  'url_fetch',
];

/** the statement with its quoted texts and quoted names blanked, or why it cannot be read */
function blankQuoted(sql: string): string | { why: string } {
  let out = '';
  let i = 0;
  while (i < sql.length) {
    const c = sql[i] ?? '';
    if (c === "'" || c === '"' || c === '`') {
      let j = i + 1;
      let closed = false;
      while (j < sql.length) {
        const d = sql[j] ?? '';
        if (d === '\\' && c !== '`') {
          j += 2;
          continue;
        }
        if (d === c) {
          if (sql[j + 1] === c) {
            j += 2;
            continue;
          }
          closed = true;
          break;
        }
        j++;
      }
      if (!closed) return { why: 'a quoted text or name is not closed' };
      out += c === '`' ? ' q ' : " '' ";
      i = j + 1;
      continue;
    }
    out += c;
    i++;
  }
  return out;
}

/** why a declared statement is refused (null: it is a single read-only SELECT) */
export function sqlProblem(sql: unknown): string | null {
  if (typeof sql !== 'string' || !sql.trim()) return 'sql is a SELECT statement';
  if (sql.length > SQL_MAX) return `sql has at most ${String(SQL_MAX)} characters`;
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(sql)) return 'sql holds a control character';
  const blank = blankQuoted(sql);
  if (typeof blank !== 'string') return `sql: ${blank.why}`;
  if (/--|\/\*|\*\/|#/.test(blank)) return 'sql: no comments';
  const body = blank.replace(/;\s*$/, '');
  if (body.includes(';')) return 'sql is one statement (no ";" inside)';
  if (body.includes('$') || body.includes('{') || body.includes('}')) return 'sql: no variables or templates (${…}, {{…}})';
  const words = body.toLowerCase().match(/[a-z_][a-z0-9_]*/g) ?? [];
  if (words[0] !== 'select' && words[0] !== 'with') return 'sql starts with SELECT or WITH';
  for (const w of words) if (WRITE_WORDS.includes(w)) return `sql only reads: ${w.toUpperCase()} is not allowed`;
  const calls = body.toLowerCase().match(/[a-z_][a-z0-9_.]*\s*\(/g) ?? [];
  for (const c of calls) {
    const name = c.replace(/\s*\($/, '');
    const last = name.slice(name.lastIndexOf('.') + 1);
    if (OUTSIDE_FUNCTIONS.includes(last) || last.startsWith('ai_')) return `sql only reads tables: ${last}() is not allowed`;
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
