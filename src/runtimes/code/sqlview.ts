/* code@1, the code workshop: the SQL view (the owner's choice 5 B, docs/INTERACTIVE_CODE.md). One box with three tabs (the ARIA tabs
   pattern): Result (the result sets of a run, drawn like runtime.ts draws them: .code-table), Plan (SQLite's EXPLAIN QUERY PLAN of the
   query's last statement as a foldable tree, each step with a plain-language hint) and Schema (the tables, their columns with type,
   primary key and NOT NULL, their indexes and how many rows they hold). With an insert callback, a table's or a column's name is a
   button that puts the name into the editor at the cursor.

   The pure parts (planTree: the tree from the plan's rows; planHint: what a step means; ident: a name as SQL can read it) live in
   sqlplan.ts (no DOM), tested in sqlview.test.ts; sandbox.ts sqlInfo uses planTree from there, never this view. Every word on screen comes from t() (engine.act.code.sql.* and the
   activity's engine.act.code.rows / rowsShown). */
import { ident, planHint } from './sqlplan.ts';
import type { CodeRunResult, CodeTable, PlanNode, SchemaTable } from './types.ts';
export { ident, planHint, planTree } from './sqlplan.ts';
export type { PlanHint, PlanKind, PlanRow } from './sqlplan.ts';

/* ---------- the view ---------- */

export interface SqlViewData {
  /** the run's answer (missing: nothing has run yet) */
  readonly result?: CodeRunResult | null;
  readonly plan?: readonly PlanNode[];
  readonly schema?: readonly SchemaTable[];
  /** SQLite's message when the plan could not be made (sandbox.ts sqlInfo) */
  readonly planError?: string;
  /** sqlInfo answered { fail } (its code: timeout, setup, offline…): the Plan and Schema tabs say why they are empty */
  readonly infoFail?: string;
}

export interface SqlViewOpts {
  readonly t: (key: string, vars?: Record<string, unknown>) => string;
  readonly num: (n: number) => string;
  /** puts text into the editor at the cursor; when given, names in the schema are buttons */
  readonly insert?: (text: string) => void;
}

export interface SqlView {
  update(data: SqlViewData): void;
  destroy(): void;
}

type Tab = 'result' | 'plan' | 'schema';
const TABS: readonly Tab[] = ['result', 'plan', 'schema'];
let seq = 0;

/** the SQL view in box: the tabs, and the panel of the chosen tab (the chosen tab stays chosen across update) */
export function mountSqlView(box: HTMLElement, data: SqlViewData, opts: SqlViewOpts): SqlView {
  const { t, num, insert } = opts;
  const k = (key: string, vars?: Record<string, unknown>): string => t('engine.act.code.sql.' + key, vars);
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  };
  const uid = 'code-sql-' + String(++seq);
  let cur: Tab = 'result';
  let now: SqlViewData = data;

  const root = el('div', 'code-sql');
  const list = el('div', 'code-sql-tabs');
  list.setAttribute('role', 'tablist');
  list.setAttribute('aria-label', k('tabs'));
  const panel = el('div', 'code-sql-panel');
  panel.setAttribute('role', 'tabpanel');
  panel.id = uid + '-panel';
  panel.tabIndex = 0;
  const buttons = new Map<Tab, HTMLButtonElement>();
  for (const name of TABS) {
    const b = el('button', 'code-sql-tab', k('tab.' + name));
    b.type = 'button';
    b.id = uid + '-' + name;
    b.setAttribute('role', 'tab');
    b.setAttribute('aria-controls', panel.id);
    b.addEventListener('click', () => {
      choose(name);
    });
    buttons.set(name, b);
    list.append(b);
  }
  list.addEventListener('keydown', (e: KeyboardEvent) => {
    const i = TABS.indexOf(cur);
    const rtl = getComputedStyle(root).direction === 'rtl';
    const next =
      e.key === 'Home'
        ? 0
        : e.key === 'End'
          ? TABS.length - 1
          : e.key === (rtl ? 'ArrowLeft' : 'ArrowRight')
            ? (i + 1) % TABS.length
            : e.key === (rtl ? 'ArrowRight' : 'ArrowLeft')
              ? (i + TABS.length - 1) % TABS.length
              : -1;
    if (next < 0) return;
    e.preventDefault();
    const name = TABS[next] ?? 'result';
    choose(name);
    buttons.get(name)?.focus();
  });
  root.append(list, panel);
  box.append(root);

  function choose(name: Tab): void {
    cur = name;
    paint();
  }

  /** a name in the schema: a button that inserts it (with an insert callback), else plain text */
  function nameOf(name: string, cls: string): HTMLElement {
    if (!insert) return el('span', cls, name);
    const b = el('button', cls + ' code-sql-name', name);
    b.type = 'button';
    b.title = k('schema.insert', { name });
    b.addEventListener('click', () => {
      insert(ident(name));
    });
    return b;
  }

  const cell = (v: unknown): HTMLElement =>
    el('td', v == null ? 'null' : '', v == null ? 'NULL' : typeof v === 'object' ? JSON.stringify(v) : String(v as string | number));

  function table(tb: CodeTable): HTMLElement {
    const wrap = el('div', 'code-table code-sql-result');
    const tbl = el('table');
    const thead = el('thead');
    const head = el('tr');
    for (const c of tb.columns) {
      const th = el('th', '', c);
      th.scope = 'col';
      head.append(th);
    }
    thead.append(head);
    const body = el('tbody');
    for (const row of tb.rows) {
      const tr = el('tr');
      for (const v of row) tr.append(cell(v));
      body.append(tr);
    }
    tbl.append(thead, body);
    const count = typeof tb.rowCount === 'number' ? tb.rowCount : tb.rows.length;
    wrap.append(
      tbl,
      el(
        'div',
        'code-rows',
        count > tb.rows.length
          ? t('engine.act.code.rowsShown', { n: num(count), shown: num(tb.rows.length) })
          : t('engine.act.code.rows', { n: num(count) }),
      ),
    );
    return wrap;
  }

  function resultPanel(): Node[] {
    const r = now.result;
    if (!r) return [el('p', 'code-sql-none', k('result.none'))];
    if (r.fail) return [el('p', 'code-sql-err', k(r.fail === 'stopped' ? 'result.stopped' : 'result.fail'))];
    const out: Node[] = (r.tables ?? []).map(table);
    if (r.truncated) out.push(el('p', 'code-sql-none', t('engine.act.code.outputCut')));
    if (r.timeout) out.push(el('p', 'code-sql-err', k('result.timeout')));
    if (r.error)
      out.push(
        el(
          'p',
          'code-sql-err',
          r.error.type === 'SetupError' ? k('result.setup', { message: r.error.message }) : k('result.error', { message: r.error.message }),
        ),
      );
    if (!out.length) out.push(el('p', 'code-sql-none', k('result.done')));
    return out;
  }

  function step(n: PlanNode): HTMLElement {
    const h = planHint(n.detail);
    const line = el('span', 'code-sql-step');
    const mark = el('span', 'code-sql-kind code-sql-k-' + h.kind, k('kind.' + h.kind));
    const text = el('code', 'code-sql-detail', n.detail);
    line.append(mark, text);
    if (h.key) line.append(el('span', 'code-sql-hint', k('hint.' + h.key, h.vars)));
    if (!n.children.length) {
      const leaf = el('div', 'code-sql-leaf');
      leaf.append(line);
      return leaf;
    }
    const det = el('details', 'code-sql-node');
    det.open = true;
    const sum = el('summary');
    sum.append(line);
    det.append(sum, ...n.children.map(step));
    return det;
  }

  /** why Plan and Schema are empty: sqlInfo failed (infoFail: stopped, timeout, setup, offline…), or it was not asked because the run
      itself ended without a database to read (stopped, could not start, timed out, or the starting tables have an error) */
  function infoFail(): Node[] | null {
    const f = now.infoFail;
    if (f) {
      const key = f === 'stopped' ? 'result.stopped' : f === 'timeout' ? 'info.timeout' : f === 'setup' ? 'info.setup' : 'info.fail';
      return [el('p', f === 'stopped' ? 'code-sql-none' : 'code-sql-err', k(key))];
    }
    const r = now.result;
    if (!r || (now.plan && now.schema)) return null;
    if (r.fail)
      return [el('p', r.fail === 'stopped' ? 'code-sql-none' : 'code-sql-err', k(r.fail === 'stopped' ? 'result.stopped' : 'result.fail'))];
    if (r.timeout) return [el('p', 'code-sql-err', k('result.timeout'))];
    if (r.error?.type === 'SetupError') return [el('p', 'code-sql-err', k('info.setup'))];
    return null;
  }

  function planPanel(): Node[] {
    const f = infoFail();
    if (f) return f;
    if (now.planError != null) return [el('p', 'code-sql-err', k('plan.error', { message: now.planError }))];
    const plan = now.plan;
    if (!plan) return [el('p', 'code-sql-none', k(now.result ? 'plan.wait' : 'plan.none'))];
    if (!plan.length) return [el('p', 'code-sql-none', k('plan.empty'))];
    const tree = el('div', 'code-sql-plan');
    tree.append(...plan.map(step));
    return [el('p', 'code-sql-intro', k('plan.intro')), tree];
  }

  function schemaPanel(): Node[] {
    const f = infoFail();
    if (f) return f;
    const schema = now.schema;
    if (!schema) return [el('p', 'code-sql-none', k(now.result ? 'schema.wait' : 'schema.none'))];
    if (!schema.length) return [el('p', 'code-sql-none', k('schema.empty'))];
    const out = el('div', 'code-sql-schema');
    for (const tb of schema) {
      const sec = el('section', 'code-sql-table');
      const head = el('div', 'code-sql-thead');
      head.append(nameOf(tb.name, 'code-sql-tname'));
      if (tb.kind === 'view') head.append(el('span', 'code-sql-meta', k('schema.view')));
      if (typeof tb.rows === 'number') head.append(el('span', 'code-sql-meta', t('engine.act.code.rows', { n: num(tb.rows) })));
      sec.append(head);
      const cols = el('ul', 'code-sql-cols');
      for (const c of tb.columns) {
        const li = el('li', 'code-sql-col');
        li.append(nameOf(c.name, 'code-sql-cname'));
        const tags: string[] = [];
        if (c.type) tags.push(c.type.toLowerCase());
        if (c.pk) tags.push(k('schema.pk'));
        if (c.notNull) tags.push(k('schema.notNull'));
        if (c.ref) tags.push(k('schema.ref', { ref: c.ref }));
        if (tags.length) li.append(el('span', 'code-sql-meta', tags.join(' · ')));
        cols.append(li);
      }
      sec.append(cols);
      for (const ix of tb.indexes) {
        const columns = ix.columns.join(', ');
        sec.append(
          el(
            'p',
            'code-sql-index',
            ix.auto ? k('schema.autoIndex', { columns }) : k(ix.unique ? 'schema.uniqueIndex' : 'schema.index', { name: ix.name, columns }),
          ),
        );
      }
      out.append(sec);
    }
    return [out];
  }

  function paint(): void {
    for (const [name, b] of buttons) {
      const on = name === cur;
      b.setAttribute('aria-selected', on ? 'true' : 'false');
      b.tabIndex = on ? 0 : -1;
      b.classList.toggle('on', on);
    }
    panel.setAttribute('aria-labelledby', uid + '-' + cur);
    panel.replaceChildren(...(cur === 'result' ? resultPanel() : cur === 'plan' ? planPanel() : schemaPanel()));
  }
  paint();

  return {
    update(d: SqlViewData): void {
      now = d;
      paint();
    },
    destroy(): void {
      root.remove();
    },
  };
}
