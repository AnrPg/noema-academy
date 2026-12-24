import assert from 'node:assert/strict';
import { test } from 'node:test';
import { queryProblems, readQueries, sqlProblem } from './tool-sql.ts';

test('sqlProblem: one read-only SELECT', () => {
  for (const ok of [
    'SELECT count(*) AS n FROM main.default.orders',
    'select id, amount from main.sales.orders where amount > 10 order by id limit 5;',
    'WITH t AS (SELECT * FROM main.default.orders) SELECT count(*) AS n FROM t',
    "SELECT 'drop table x; -- not a comment' AS s",
    'SELECT `update` FROM main.default.weird',
    'SELECT max(amount) AS top, current_date() AS today FROM main.default.orders',
  ])
    assert.equal(sqlProblem(ok), null, ok);
  const bad: readonly [string, RegExp][] = [
    ['DROP TABLE main.default.orders', /starts with SELECT or WITH/],
    ['SELECT 1; DROP TABLE t', /one statement/],
    ['WITH t AS (SELECT 1) INSERT INTO x SELECT * FROM t', /INSERT is not allowed/],
    ['SELECT * FROM t -- hidden', /no comments/],
    ['SELECT * /* x */ FROM t', /no comments/],
    ['SELECT secret("scope", "key") AS s', /secret\(\) is not allowed/],
    ['SELECT system.ai.ai_query("m", "x") AS s', /ai_query\(\) is not allowed/],
    ['SELECT * FROM read_files("s3://bucket/")', /read_files\(\) is not allowed/],
    ['SELECT http_request(conn => "x") AS r', /http_request\(\) is not allowed/],
    ['SELECT reflect("java.lang.Runtime", "getRuntime") AS r', /reflect\(\) is not allowed/],
    ["SELECT 'unclosed", /not closed/],
    ['SELECT * FROM ${table}', /no variables/],
    ['SET spark.sql.ansi.enabled = false', /starts with SELECT/],
    ['SELECT * INTO new_table FROM t', /INTO is not allowed/],
    ['', /a SELECT statement/],
    ['SELECT ' + 'x'.repeat(4000), /at most 4000/],
  ];
  for (const [sql, why] of bad) assert.match(sqlProblem(sql) ?? 'accepted', why, sql);
});

test('queryProblems and readQueries', () => {
  const lim = { max: 2, rows: 50 };
  assert.deepEqual(queryProblems([{ id: 'n', sql: 'SELECT 1 AS n', rows: 1 }], lim), []);
  assert.deepEqual(queryProblems(undefined, lim), []);
  assert.match(queryProblems([{ id: 'n', sql: 'SELECT 1' }], undefined).join(), /runs no queries/);
  assert.match(queryProblems([], lim).join(), /1–2/);
  assert.match(
    queryProblems(
      [
        { id: 'n', sql: 'SELECT 1' },
        { id: 'n', sql: 'SELECT 2' },
      ],
      lim,
    ).join(),
    /used twice/,
  );
  assert.match(queryProblems([{ id: 'n', sql: 'SELECT 1', rows: 51 }], lim).join(), /rows is a whole number in 1–50/);
  assert.match(queryProblems([{ id: 'n', sql: 'SELECT 1', extra: 1 }], lim).join(), /unknown field extra/);
  assert.deepEqual(readQueries([{ id: 'n', sql: 'SELECT 1', rows: 2 }, 'x', null]), [{ id: 'n', sql: 'SELECT 1', rows: 2 }]);
});
