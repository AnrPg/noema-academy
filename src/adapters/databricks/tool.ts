/**
 * The Databricks tool (databricks@1, channel B: the official REST API) for tool-task@1 (docs/adr/057, docs/TOOL_TASKS.md §10).
 * It observes, in the learner's own workspace (Free Edition or a paid one) with their personal access token:
 *   · unity: Unity Catalog's catalogs, their schemas and tables (type, format such as DELTA, columns, properties);
 *   · warehouses: the SQL warehouses (state, size, type, serverless, auto stop);
 *   · jobs: the jobs, their tasks (kind, notebook, dependencies) and schedule;
 *   · clusters: the all-purpose clusters, if the workspace has any (Free Edition has none: serverless only);
 *   · workspace: the files and notebooks of the learner's home folder (two levels), as paths relative to it;
 *   · sql: the results of the task's fixed read-only queries (src/contracts/tool-sql.ts), run ONLY on a warehouse that is
 *     already running (Noema starts nothing that could cost), with a row limit, a byte limit and a wait that cancels.
 * Endpoints (verified against docs.databricks.com/api, December 2026; cited in docs/TOOL_TASKS.md §10):
 *   GET /api/2.1/unity-catalog/catalogs · /schemas · /tables, GET /api/2.0/sql/warehouses, GET /api/2.2/jobs/list,
 *   GET /api/2.1/clusters/list, GET /api/2.0/preview/scim/v2/Me, GET /api/2.0/workspace/list, POST /api/2.0/sql/statements.
 * Noema prepares nothing and removes nothing here (there is no emulator; a learner's workspace is theirs). The snapshot is
 * sorted, bounded and holds no token, owner, e-mail address or id of the workspace.
 */
import { NoemaError } from '../../kernel/errors.ts';
import { err, ok, type AsyncResult } from '../../kernel/result.ts';
import { TOOL_CATALOG, TOOL_LIM, evaluate, type Json, type ToolDescriptor, type ToolSnapshot } from '../../contracts/tool-task.ts';
import { sqlProblem, type ToolQuery } from '../../contracts/tool-sql.ts';
import type { PrepareReceipt, ResetReport, Tool, ToolSession } from '../../ports/tool.ts';
import {
  byKey,
  credentialRefused,
  cut,
  isO,
  learnerHost,
  listOf,
  numOr,
  restClient,
  strOr,
  type Obj,
  type RestCall,
  type ToolFetch,
} from '../tool-http/rest.ts';
import { prepareNothing, resetNothing } from '../tool-http/prepare-nothing.ts';
import { readParts } from '../tool-http/parts.ts';

const DESCRIPTOR = TOOL_CATALOG['databricks@1'] as ToolDescriptor;
const MAX = TOOL_LIM.listItems;
/** catalogues whose schemas and tables are not listed (Databricks's own, and the read-only samples) */
const NOT_DETAILED = new Set(['system', 'samples', '__databricks_internal']);
/** how many catalogues, and how many schemas' table lists, one observation reads (the 25 s deadline) */
const CATALOG_DETAILS = 10;
const TABLE_LISTS = 40;
const FOLDERS = 20;
const PROPERTIES = 50;
/** the columns one table keeps (the snapshot's size: review T7) */
const COLUMNS = 100;
/** what one query may bring back (Statement Execution API byte_limit) and how long it may run before it is cancelled */
const QUERY_BYTES = 65_536;
const QUERY_WAIT_S = 10;

export interface DatabricksToolOptions {
  readonly fetch: ToolFetch;
  readonly now: () => number;
}

const TASK_KINDS: readonly (readonly [string, string])[] = [
  ['notebook_task', 'notebook'],
  ['spark_python_task', 'python'],
  ['python_wheel_task', 'wheel'],
  ['sql_task', 'sql'],
  ['pipeline_task', 'pipeline'],
  ['dbt_task', 'dbt'],
  ['run_job_task', 'run_job'],
  ['condition_task', 'condition'],
  ['for_each_task', 'for_each'],
  ['spark_jar_task', 'jar'],
  ['spark_submit_task', 'submit'],
];
/** a path in someone's home folder, without their user name (an e-mail address): "~/etl/ingest" */
const homeless = (p: unknown): string | null => (typeof p === 'string' ? p.replace(/^\/Users\/[^/]+(?=\/|$)/, '~') : null);
const NUMERIC = new Set(['BYTE', 'SHORT', 'INT', 'LONG', 'FLOAT', 'DOUBLE', 'DECIMAL']);

export function databricksTool(o: DatabricksToolOptions): Tool {
  const rest = restClient({ fetch: o.fetch, vendor: 'Databricks', hosts: DESCRIPTOR.apiHosts });

  async function observe(s: ToolSession): AsyncResult<ToolSnapshot> {
    if (s.signal?.aborted) return err(new NoemaError('compute.cancelled', 'the call was stopped'));
    const host = learnerHost(s.host, DESCRIPTOR.apiHosts, 'Databricks');
    if (host instanceof NoemaError) return err(host);
    const c = s.credential;
    if (!c) return err(new NoemaError('tool.credential_missing', 'Databricks needs the learner’s personal access token'));
    if (c.kind !== 'token') return err(new NoemaError('tool.denied', 'the credential is not a Databricks token'));
    for (const q of s.queries ?? []) {
      const why = sqlProblem(q.sql);
      if (why) return err(new NoemaError('input.invalid', `query ${q.id}: ${why}`, { params: { path: '/queries', rule: 'tool.sql' } }));
    }
    /** the calls of one part, stopped by that part's signal (each part has its share of the deadline: review T7) */
    const calls = (signal?: AbortSignal) => {
      const get = (path: string, query?: Readonly<Record<string, string>>): AsyncResult<unknown> =>
        rest.call(host, { method: 'GET', path, ...(query ? { query } : {}) }, c.secret, signal);
      const post = (call: RestCall): AsyncResult<unknown> => rest.call(host, call, c.secret, signal);
      /** the items of a paged list (Databricks: next_page_token / page_token), at most `pages` pages */
      async function pages(path: string, query: Readonly<Record<string, string>>, key: string, pagesMax: number): AsyncResult<Obj[]> {
        const out: Obj[] = [];
        let token: string | null = null;
        for (let p = 0; p < pagesMax && out.length < MAX; p++) {
          const r = await get(path, token ? { ...query, page_token: token } : query);
          if (!r.ok) return r;
          const j = isO(r.value) ? r.value : {};
          out.push(...listOf(j[key]));
          token = typeof j.next_page_token === 'string' && j.next_page_token ? j.next_page_token : null;
          if (!token) break;
        }
        return ok(out.slice(0, MAX));
      }
      return { get, post, pages };
    };

    async function unity(ps: ToolSession): AsyncResult<Json> {
      const { get, pages } = calls(ps.signal);
      const cats = await pages('/api/2.1/unity-catalog/catalogs', { max_results: '0' }, 'catalogs', 3);
      if (!cats.ok) return cats;
      let tableLists = 0;
      const catalogs: Json[] = [];
      const sorted = cats.value.sort(byKey('name'));
      for (const [i, cat] of sorted.entries()) {
        const name = strOr(cat.name, '') ?? '';
        const base = { name, type: strOr(cat.catalog_type), comment: cut(cat.comment) };
        if (NOT_DETAILED.has(name) || i >= CATALOG_DETAILS) {
          catalogs.push(base);
          continue;
        }
        const sch = await pages('/api/2.1/unity-catalog/schemas', { catalog_name: name, max_results: '0' }, 'schemas', 2);
        if (!sch.ok) return sch;
        const schemas: Json[] = [];
        for (const sc of sch.value.sort(byKey('name'))) {
          const sname = strOr(sc.name, '') ?? '';
          const sbase = { name: sname, comment: cut(sc.comment) };
          if (sname === 'information_schema' || tableLists >= TABLE_LISTS) {
            schemas.push(sbase);
            continue;
          }
          tableLists++;
          // one page of at most 50 tables a schema (the API's own maximum page)
          const t = await get('/api/2.1/unity-catalog/tables', {
            catalog_name: name,
            schema_name: sname,
            max_results: '50',
            omit_username: 'true',
          });
          if (!t.ok) return t;
          const tables = listOf(isO(t.value) ? t.value.tables : undefined)
            .sort(byKey('name'))
            .map(tb => ({
              name: strOr(tb.name, '') ?? '',
              type: strOr(tb.table_type),
              format: strOr(tb.data_source_format),
              comment: cut(tb.comment),
              columns: listOf(tb.columns)
                .sort((a, b) => (numOr(a.position) ?? 0) - (numOr(b.position) ?? 0))
                .slice(0, COLUMNS)
                .map(col => ({
                  name: strOr(col.name, '') ?? '',
                  type: strOr(col.type_text) ?? strOr(col.type_name),
                  nullable: col.nullable !== false,
                  position: numOr(col.position),
                })),
              properties: isO(tb.properties)
                ? Object.entries(tb.properties)
                    .filter((e): e is [string, string] => typeof e[1] === 'string')
                    .sort((a, b) => a[0].localeCompare(b[0]))
                    .slice(0, PROPERTIES)
                    .map(([key, value]) => ({ key, value: cut(value) }))
                : [],
            }));
          schemas.push({ ...sbase, tables });
        }
        catalogs.push({ ...base, schemas });
      }
      return ok({ catalogs });
    }

    // one list of the warehouses for the two parts that read it (they may run at once: the promise is shared)
    let warehouseList: AsyncResult<Obj[]> | null = null;
    function warehousesRaw(ps: ToolSession): AsyncResult<Obj[]> {
      warehouseList ??= (async (): AsyncResult<Obj[]> => {
        const r = await calls(ps.signal).get('/api/2.0/sql/warehouses');
        if (!r.ok) return r;
        return ok(
          listOf(isO(r.value) ? r.value.warehouses : undefined)
            .sort(byKey('name'))
            .slice(0, MAX),
        );
      })();
      return warehouseList;
    }
    async function warehouses(ps: ToolSession): AsyncResult<Json> {
      const r = await warehousesRaw(ps);
      if (!r.ok) return r;
      return ok(
        r.value.map(w => ({
          name: strOr(w.name, '') ?? '',
          state: strOr(w.state),
          size: strOr(w.cluster_size),
          type: strOr(w.warehouse_type),
          serverless: w.enable_serverless_compute === true,
          autoStopMins: numOr(w.auto_stop_mins),
        })),
      );
    }

    async function jobs(ps: ToolSession): AsyncResult<Json> {
      const r = await calls(ps.signal).pages('/api/2.2/jobs/list', { limit: '100', expand_tasks: 'true' }, 'jobs', 2);
      if (!r.ok) return r;
      return ok(
        r.value
          .map(j => {
            const st = isO(j.settings) ? j.settings : {};
            const sch = isO(st.schedule) ? st.schedule : null;
            return {
              name: strOr(st.name, '') ?? '',
              tasks: listOf(st.tasks)
                .map(t => {
                  const kind = TASK_KINDS.find(([k]) => isO(t[k]))?.[1] ?? 'other';
                  const nb = isO(t.notebook_task) ? homeless(t.notebook_task.notebook_path) : null;
                  return {
                    key: strOr(t.task_key, '') ?? '',
                    kind,
                    notebook: nb,
                    dependsOn: listOf(t.depends_on)
                      .map(d => strOr(d.task_key, '') ?? '')
                      .filter(Boolean)
                      .sort(),
                  };
                })
                .sort((a, b) => a.key.localeCompare(b.key)),
              schedule: sch
                ? {
                    cron: strOr(sch.quartz_cron_expression),
                    timezone: strOr(sch.timezone_id),
                    paused: sch.pause_status === 'PAUSED',
                  }
                : null,
            };
          })
          .sort((a, b) => a.name.localeCompare(b.name)),
      );
    }

    async function clusters(ps: ToolSession): AsyncResult<Json> {
      const r = await calls(ps.signal).pages('/api/2.1/clusters/list', { page_size: '100' }, 'clusters', 2);
      if (!r.ok) return r;
      return ok(
        r.value
          // a job's own cluster lives as long as its run: only the clusters someone made are the learner's work
          .filter(x => x.cluster_source !== 'JOB')
          .map(x => ({
            name: strOr(x.cluster_name, '') ?? '',
            state: strOr(x.state),
            sparkVersion: strOr(x.spark_version),
            nodeType: strOr(x.node_type_id),
            workers: numOr(x.num_workers),
            autoterminationMinutes: numOr(x.autotermination_minutes),
          }))
          .sort((a, b) => a.name.localeCompare(b.name)),
      );
    }

    async function workspace(ps: ToolSession): AsyncResult<Json> {
      const { get } = calls(ps.signal);
      const me = await get('/api/2.0/preview/scim/v2/Me');
      if (!me.ok) return me;
      const user = isO(me.value) ? strOr(me.value.userName) : null;
      if (!user) return err(new NoemaError('dependency.unavailable', 'Databricks did not say who the token is'));
      const home = `/Users/${user}`;
      const list = async (p: string): AsyncResult<Obj[]> => {
        const r = await get('/api/2.0/workspace/list', { path: p });
        if (!r.ok) {
          // an empty home folder may not exist yet
          if (r.error.params.code === 'RESOURCE_DOES_NOT_EXIST') return ok([]);
          return r;
        }
        return ok(listOf(isO(r.value) ? r.value.objects : undefined));
      };
      const top = await list(home);
      if (!top.ok) return top;
      const all = [...top.value];
      const dirs = top.value
        .filter(x => x.object_type === 'DIRECTORY' && typeof x.path === 'string')
        .sort(byKey('path'))
        .slice(0, FOLDERS);
      for (const d of dirs) {
        const sub = await list(d.path as string);
        if (!sub.ok) return sub;
        all.push(...sub.value);
      }
      const rel = (p: unknown): string => (typeof p === 'string' && p.startsWith(home + '/') ? p.slice(home.length + 1) : '');
      return ok({
        objects: all
          .map(x => ({ path: rel(x.path), type: strOr(x.object_type), language: strOr(x.language) }))
          .filter(x => x.path)
          .sort((a, b) => a.path.localeCompare(b.path))
          .slice(0, MAX),
      });
    }

    /** the results of the queries, or null when no warehouse is running (nothing was run) */
    async function sql(ps: ToolSession, queries: readonly ToolQuery[]): AsyncResult<Json | null> {
      const ws = await warehousesRaw(ps);
      if (!ws.ok) return ws;
      // Noema starts no warehouse (a running warehouse costs; Free Edition has a daily quota): the learner starts it
      const running = ws.value.find(w => w.state === 'RUNNING' && typeof w.id === 'string');
      if (!running) return ok(null);
      const { post } = calls(ps.signal);
      const rowsMax = DESCRIPTOR.queries?.rows ?? 50;
      const results: Json[] = [];
      const sorted = [...queries].sort((a, b) => a.id.localeCompare(b.id));
      /** a query there was no time for: listed, so the results that did finish are kept (review U11) */
      const notRun = (id: string): Json => ({ id, state: 'NOT_RUN', columns: [], rows: [], rowCount: 0, truncated: false });
      for (const [k, q] of sorted.entries()) {
        // the queries share what is left of their part's deadline (ps.until, review U11): the API waits 5–50 s, so a query
        // with less than that left is not run; the ones that finished stay
        const wait = ps.until === undefined ? QUERY_WAIT_S : Math.min(QUERY_WAIT_S, Math.floor((ps.until - o.now()) / 1000) - 2);
        if (wait < 5) {
          if (!results.length) return err(new NoemaError('dependency.timeout', 'no time left for the task’s queries'));
          for (const rest of sorted.slice(k)) results.push(notRun(rest.id));
          break;
        }
        const r = await post({
          method: 'POST',
          path: '/api/2.0/sql/statements',
          json: {
            warehouse_id: running.id,
            statement: q.sql,
            wait_timeout: `${String(wait)}s`,
            on_wait_timeout: 'CANCEL',
            row_limit: Math.min(q.rows ?? rowsMax, rowsMax),
            byte_limit: QUERY_BYTES,
            disposition: 'INLINE',
            format: 'JSON_ARRAY',
          },
        });
        if (!r.ok) {
          // out of time with some results in hand: keep them, the rest is not run
          if (r.error.code === 'dependency.timeout' && results.length && !ps.signal?.aborted) {
            for (const rest of sorted.slice(k)) results.push(notRun(rest.id));
            break;
          }
          return r;
        }
        const j = isO(r.value) ? r.value : {};
        const state = isO(j.status) ? strOr(j.status.state) : null;
        const manifest = isO(j.manifest) ? j.manifest : {};
        const cols = listOf(isO(manifest.schema) ? manifest.schema.columns : undefined).sort(
          (a, b) => (numOr(a.position) ?? 0) - (numOr(b.position) ?? 0),
        );
        const names = cols.map(col => strOr(col.name, '') ?? '');
        const data = state === 'SUCCEEDED' && isO(j.result) && Array.isArray(j.result.data_array) ? (j.result.data_array as unknown[]) : [];
        const rows = data.slice(0, rowsMax).map(row => {
          const out: Record<string, Json> = {};
          (Array.isArray(row) ? (row as unknown[]) : []).forEach((v, i) => {
            const name = names[i];
            if (!name) return;
            const ty = strOr(cols[i]?.type_name) ?? '';
            if (v === null || v === undefined) out[name] = null;
            else if (typeof v === 'string' && NUMERIC.has(ty) && Number.isFinite(Number(v))) out[name] = Number(v);
            else if (typeof v === 'string' && ty === 'BOOLEAN') out[name] = v === 'true';
            else out[name] = typeof v === 'string' ? (cut(v) ?? '') : null;
          });
          return out;
        });
        results.push({
          id: q.id,
          state,
          columns: names,
          rows,
          rowCount: rows.length,
          truncated: manifest.truncated === true || data.length > rows.length,
        });
      }
      return ok({ warehouse: strOr(running.name), results });
    }

    // only the parts the task's assertions name, a few at once, each within its share of the deadline (review T7)
    const read = await readParts(
      s,
      [
        ['unity', unity],
        ['warehouses', warehouses],
        ['jobs', jobs],
        ['clusters', clusters],
        ['workspace', workspace],
        ...(s.queries?.length ? ([['sql', (ps: ToolSession) => sql(ps, s.queries ?? [])]] as const) : []),
      ],
      { now: o.now, refused: credentialRefused },
    );
    if (!read.ok) return read;
    const data = read.value.data;
    const partial = read.value.partial.slice();
    // the queries' part read nothing when no warehouse runs: the learner is told to start it (Noema starts nothing)
    if (data.sql === null) {
      delete data.sql;
      partial.push({ key: 'sql', code: 'warehouse.not_running' });
    }
    if (read.value.tried > 0 && read.value.denied === read.value.tried)
      return err(new NoemaError('tool.denied', 'the token may read none of the parts of the workspace the task needs'));
    return ok({ tool: DESCRIPTOR.id, environment: s.environment, at: o.now(), data, ...(partial.length ? { partial } : {}) });
  }

  return {
    describe: () => DESCRIPTOR,
    prepare: (spec, s) => prepareNothing(DESCRIPTOR, spec, s),
    observe,
    check: (assertions, snapshot, opts = {}) => ok(evaluate(assertions, snapshot, opts)),
    reset: (receipt: PrepareReceipt, s: ToolSession): AsyncResult<ResetReport> => resetNothing(receipt, s),
  };
}
