import assert from 'node:assert/strict';
import { test } from 'node:test';
import { queryProblems, readQueries, sqlProblem } from './tool-sql.ts';

test('sqlProblem: one read-only SELECT', () => {
  for (const ok of [
    'SELECT count(*) AS n FROM main.default.orders',
    'select id, amount from main.sales.orders where amount > 10 order by id limit 5;',
    'WITH t AS (SELECT * FROM main.default.orders) SELECT count(*) AS n FROM t',
    "SELECT 'drop table x; -- not a comment' AS s",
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
    ['SELECT `update` FROM main.default.weird', /no backtick/],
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

test('sqlProblem: the review’s bypasses are refused (T4)', () => {
  const bad: readonly [string, RegExp][] = [
    ["SELECT `secret`('scope','key') AS s", /backtick/],
    ["SELECT `http_request`(conn => 'c', method => 'POST', path => '/x') AS r", /backtick/],
    ["SELECT system.ai.`ai_query`('m','x') AS s", /backtick/],
    ["SELECT IDENTIFIER('secret')('scope','key') AS s", /identifier\(\) is not allowed/],
    ["SELECT IDENTIFIER('http_request')(conn => 'c', method => 'POST', path => '/x') AS r", /identifier\(\) is not allowed/],
    ['SELECT * FROM json.`s3://other-bucket/path`', /backtick/],
    ['SELECT * FROM delta.`/Volumes/main/default/v`', /backtick/],
    ["SELECT r'\\' AS a, read_files('s3://b/') AS f, '\\'' AS z", /backslash/],
    ["SELECT r'\\', 1 AS a; DROP TABLE main.default.orders; SELECT '\\'' AS z", /backslash/],
    ["SELECT r'x' AS a", /prefixed texts/],
    ['SELECT R"x" AS a', /prefixed texts/],
    ["SELECT '''x''' AS a", /triple-quoted/],
    ['SELECT """x""" AS a', /triple-quoted/],
    ["SELECT 'a\\'b' AS a", /backslash/],
    ["SELECT\u00a0secret('a','b')", /only ASCII/],
    ["SELECT secret\u2028('a','b')", /only ASCII|control/],
    ['SELECT * FROM read_eventhub(x => 1)', /read_eventhub\(\) is not allowed/],
    ["SELECT ai_query('m','x') AS s", /ai_query\(\) is not allowed/],
    ["SELECT try_secret('a', 'b') AS s", /try_secret\(\) is not allowed/],
    ['WITH t AS (SELECT 1 AS n) INSERT OVERWRITE main.default.x SELECT * FROM t', /INSERT is not allowed/],
    ['WITH t AS (SELECT 1 AS n) MERGE INTO x USING t ON 1 = 1 WHEN MATCHED THEN DELETE', /MERGE is not allowed/],
    ["SELECT 'x' -- c", /no comments/],
    ['SELECT 1 # c', /no comments/],
    ['SELECT 1 AS a ; ; ', /one statement/],
  ];
  for (const [sql, why] of bad) assert.match(sqlProblem(sql) ?? 'accepted', why, sql);
});

test('sqlProblem: the second review’s leftovers are refused (U8)', () => {
  const bad: readonly [string, RegExp][] = [
    ['SELECT * FROM list_secrets()', /list_secrets\(\) is not allowed/],
    ['SELECT * FROM system.list_secrets ()', /list_secrets\(\) is not allowed/],
    ["SELECT my_secret_reader('a') AS s", /my_secret_reader\(\) is not allowed/],
    ["SELECT \"secret\"('a','b') AS s", /a quoted text is a value/],
    ["SELECT 'secret' ('a','b') AS s", /a quoted text is a value/],
    ['SELECT * FROM json."s3://b/x"', /a quoted text is a value/],
    ['SELECT * FROM "main".default.t', /a quoted text is a value/],
  ];
  for (const [sql, why] of bad) assert.match(sqlProblem(sql) ?? 'accepted', why, sql);
  // a text as a value stays fine, also beside a "(" it does not open
  for (const ok of ["SELECT concat('a', 'b') AS s", "SELECT ('x') AS s", "SELECT name FROM t WHERE name IN ('a', 'b')"])
    assert.equal(sqlProblem(ok), null, ok);
});

test('sqlProblem: common read-only SQL is accepted once tokenised (T21)', () => {
  for (const ok of [
    "SELECT replace(name, 'a', 'b') AS n FROM main.default.t",
    'SELECT comment FROM system.information_schema.tables',
    'SELECT t.comment, t.set, t.use FROM system.information_schema.tables AS t',
    'SELECT \'insert into x; drop table y\' AS words, "call me" AS s',
    'SELECT count(*) AS n FROM main.default.orders WHERE status IN (1, 2) AND amount >= 1.5e3',
    'SELECT transform(array(1, 2), x -> x + 1) AS a',
    'SELECT current_user() AS u',
    'WITH a AS (SELECT 1 AS n) SELECT * FROM a',
    "SELECT data:items[0].price AS p FROM main.default.raw WHERE name LIKE 'a%'",
  ])
    assert.equal(sqlProblem(ok), null, ok);
});
