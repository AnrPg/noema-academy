/* code@1, the code workshop: the pure parts of the SQL view (no DOM), shared by the runner and the view. sandbox.ts sqlInfo builds the
   plan's tree with planTree; sqlview.ts (the view) reads each step's meaning with planHint and writes a name as SQL reads it with
   ident. Unit tests in sqlview.test.ts. A runner never imports the view itself (docs/adr/056-code-workshop.md). */
import type { PlanNode } from './types.ts';

/** one row of EXPLAIN QUERY PLAN (id, parent, notused, detail) */
export interface PlanRow {
  readonly id: number;
  readonly parent: number;
  readonly detail: string;
}

/** the plan's rows as a tree: a row hangs under the row whose id is its parent; a parent of 0 (or one not in the plan) makes a root.
    The order of the rows is kept (SQLite gives a parent before its children). */
export function planTree(rows: readonly PlanRow[]): PlanNode[] {
  interface Mut {
    id: number;
    detail: string;
    children: Mut[];
  }
  const byId = new Map<number, Mut>();
  const roots: Mut[] = [];
  for (const r of rows) {
    const n: Mut = { id: r.id, detail: r.detail, children: [] };
    const p = r.parent !== 0 && r.parent !== r.id ? byId.get(r.parent) : undefined;
    (p ? p.children : roots).push(n);
    if (!byId.has(r.id)) byId.set(r.id, n);
  }
  return roots;
}

/** what kind of step it is (the colour of its mark): reads everything, jumps by an index, sorts, a part of the query, other */
export type PlanKind = 'scan' | 'index' | 'sort' | 'sub' | 'other';

/** a step's meaning: its kind, and the hint's key (engine.act.code.sql.hint.<key>) with its values; no key: no hint */
export interface PlanHint {
  readonly kind: PlanKind;
  readonly key?: string;
  readonly vars: Readonly<Record<string, string>>;
}

const H = (kind: PlanKind, key?: string, vars: Record<string, string> = {}): PlanHint => (key ? { kind, key, vars } : { kind, vars });

/** the meaning of one step of SQLite's plan (its detail text, SQLite 3.36 and later, and the older "TABLE" wording) */
export function planHint(detail: string): PlanHint {
  const d = detail.trim();
  let m: RegExpExecArray | null;
  if (/^SCAN CONSTANT ROW/.test(d)) return H('other', 'constant');
  if ((m = /^SCAN (?:TABLE )?(\S+)(?: AS (\S+))?(?: USING (COVERING )?INDEX (\S+))?/.exec(d))) {
    const table = m[2] ?? m[1] ?? '';
    if (m[4]) return H(m[3] ? 'index' : 'scan', m[3] ? 'scanCovering' : 'scanIndex', { table, index: m[4] });
    return H('scan', 'scan', { table });
  }
  if ((m = /^SEARCH (?:TABLE )?(\S+)(?: AS (\S+))? USING (.*)$/.exec(d))) {
    const table = m[2] ?? m[1] ?? '';
    const how = m[3] ?? '';
    if (/^INTEGER PRIMARY KEY/.test(how) || /^PRIMARY KEY/.test(how)) return H('index', 'searchRowid', { table });
    if (/^AUTOMATIC /.test(how)) return H('scan', 'autoIndex', { table });
    const ix = /^(COVERING )?INDEX (\S+)/.exec(how);
    if (ix) return H('index', ix[1] ? 'searchCovering' : 'searchIndex', { table, index: ix[2] ?? '' });
    return H('index', 'searchIndex', { table, index: how });
  }
  if ((m = /^USE TEMP B-TREE FOR (.*)$/.exec(d))) {
    const what = m[1] ?? '';
    if (/^(RIGHT PART|LAST TERM|LAST \d+ TERMS) OF ORDER BY/.test(what)) return H('sort', 'sortPartOrder');
    if (/^ORDER BY/.test(what)) return H('sort', 'sortOrder');
    if (/^GROUP BY/.test(what)) return H('sort', 'sortGroup');
    if (/^DISTINCT/.test(what)) return H('sort', 'sortDistinct');
    return H('sort', 'sortOrder');
  }
  if (/^CORRELATED (SCALAR|LIST) SUBQUERY/.test(d)) return H('sub', 'subCorrelated');
  if (/^SCALAR SUBQUERY/.test(d)) return H('sub', 'subScalar');
  if (/^LIST SUBQUERY/.test(d)) return H('sub', 'subList');
  if ((m = /^CO-ROUTINE (\S+)/.exec(d))) return H('sub', 'coroutine', { name: m[1] ?? '' });
  if ((m = /^MATERIALIZE (\S+)/.exec(d))) return H('sub', 'materialize', { name: m[1] ?? '' });
  if (/^COMPOUND (QUERY|SUBQUERIES)/.test(d)) return H('sub', 'compound');
  if (/^(LEFT-MOST SUBQUERY|UNION ALL|UNION USING TEMP B-TREE|EXCEPT USING TEMP B-TREE|INTERSECT USING TEMP B-TREE)/.test(d))
    return H('sub', 'compoundPart');
  if (/^MULTI-INDEX OR/.test(d)) return H('index', 'multiIndex');
  if ((m = /^BLOOM FILTER ON (\S+)/.exec(d))) return H('other', 'bloom', { table: m[1] ?? '' });
  if (/^CREATE BLOOM FILTER/.test(d)) return H('other', 'bloomBuild');
  return H('other');
}

/** a table's or a column's name as SQL reads it: as it is when it is a plain word, else in double quotes */
export const ident = (name: string): string => (/^[A-Za-z_][A-Za-z0-9_]*$/.test(name) ? name : '"' + name.replace(/"/g, '""') + '"');
